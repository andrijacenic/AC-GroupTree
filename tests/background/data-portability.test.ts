import { afterEach, describe, expect, it } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { ACGroupTreeController } from "@/background/controller";
import { createInitialState } from "@/core/persistence";
import { isTab } from "@/core/types";
import type { AppState, WindowTree } from "@/core/types";
import type {
	CommandResponse,
	DataBackupsResult,
	DataExportResult,
	DataImportResult,
} from "@/shared/messages";

const STATE_KEY = "acgrouptree.state.v1";
const AUTO_BACKUP_KEY = `${STATE_KEY}.autoBackup.1000`;
const RECOVERY_BACKUP_KEY = `${STATE_KEY}.backup.900`;
const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		try {
			await controllers.pop()?.shutdown();
		} catch {
			// Ignore persistence failures from the test fixture.
		}
	}
});

function makeFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "Docs", url: "https://docs.example/a" });
	api.addTab({ windowId: 1, title: "Mail", url: "https://mail.example/b" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	controllers.push(controller);
	return { api, controller };
}

function command(
	controller: ACGroupTreeController,
	name: string,
	args: Record<string, unknown> = {},
): Promise<CommandResponse> {
	return controller.handleCommand({
		type: "acgrouptree:command",
		command: name,
		args,
	});
}

async function initializedFixture() {
	const fixture = makeFixture();
	await fixture.controller.initialize();
	return fixture;
}

function publicWindowKeys(state: AppState): string[] {
	return Object.keys(state.windows).filter(
		(key) => !key.startsWith("private-") && !state.windows[key].isPrivate,
	);
}

function exportState(controller: ACGroupTreeController): AppState {
	return controller.getState();
}

function withExtraTab(state: AppState, windowKey: string): AppState {
	const tree = structuredClone(state.windows[windowKey]) as WindowTree;
	tree.nodes["t-imported"] = {
		kind: "tab",
		id: "t-imported",
		windowKey,
		parentId: null,
		tabId: 999,
		url: "https://imported.example/page",
		title: "Imported",
		favIconUrl: "",
		pinned: false,
		splitViewId: null,
		cookieStoreId: "firefox-default",
		discarded: false,
		audible: false,
		muted: false,
		tags: ["imported"],
		tagScope: "tab",
		createdAt: 1,
		updatedAt: 1,
		revision: 0,
	};
	tree.root.push("t-imported");
	return { ...state, windows: { ...state.windows, [windowKey]: tree } };
}

describe("data portability commands", () => {
	it("exports versioned JSON with a URL warning and no private windows", async () => {
		const { api, controller } = makeFixture();
		await api.storage.local.set({
			[STATE_KEY]: JSON.stringify(createInitialState()),
		});
		api.addWindow({ id: 2, incognito: true, focused: false });
		api.addTab({
			windowId: 2,
			title: "Secret",
			url: "https://secret.example/hidden",
		});
		await controller.initialize();

		const response = await command(controller, "data:export");
		expect(response.ok).toBe(true);
		const data = response.ok ? (response.data as DataExportResult) : null;
		if (!data) throw new Error("missing export data");
		expect(data.format).toBe("acgrouptree-export");
		expect(data.version).toBe(1);
		expect(data.warning).toContain("URLs and titles");
		expect(data.json).toContain("https://docs.example/a");
		expect(data.json).not.toContain("secret.example");
		const payload = JSON.parse(data.json) as {
			format: string;
			state: AppState;
		};
		expect(payload.format).toBe("acgrouptree-export");
		expect(
			Object.keys(payload.state.windows).some((key) =>
				key.startsWith("private-"),
			),
		).toBe(false);
	});

	it("requires confirmation before replacing all data", async () => {
		const { controller } = await initializedFixture();
		const response = await command(controller, "data:import", {
			data: JSON.stringify(createInitialState()),
			mode: "replace",
		});
		expect(response.ok).toBe(false);
		if (!response.ok) expect(response.code).toBe("confirmation_required");

		const clear = await command(controller, "data:clear");
		expect(clear.ok).toBe(false);
		if (!clear.ok) expect(clear.code).toBe("confirmation_required");
	});

	it("clears backups, search keys, window mappings, and private state", async () => {
		const { api, controller } = await initializedFixture();
		await api.storage.local.set({
			[AUTO_BACKUP_KEY]: "{}",
			[RECOVERY_BACKUP_KEY]: '{"old":true}',
			"acgrouptree.searchTab.v1": { tabId: 7, windowId: 1 },
			"acgrouptree.windowKey": { w1: 1 },
		});
		await api.storage.session.set({
			"acgrouptree.searchTab.v1": { tabId: 8, windowId: 1 },
			"acgrouptree.privateState.v1": "{}",
		});

		const cleared = await command(controller, "data:clear", {
			confirm: true,
		});
		expect(cleared.ok).toBe(true);

		const local = await api.storage.local.get(null);
		const resetState = JSON.parse(String(local[STATE_KEY])) as {
			windows: Record<string, unknown>;
		};
		expect(resetState.windows).toEqual({});
		expect(local[AUTO_BACKUP_KEY]).toBeUndefined();
		expect(local[RECOVERY_BACKUP_KEY]).toBeUndefined();
		expect(local["acgrouptree.searchTab.v1"]).toBeUndefined();
		expect(local["acgrouptree.windowKey"]).toBeUndefined();
		const session = await api.storage.session.get(null);
		expect(session["acgrouptree.searchTab.v1"]).toBeUndefined();
		expect(session["acgrouptree.privateState.v1"]).toBeUndefined();
	});

	it("exports, clears, and replaces data after confirmation", async () => {
		const { api, controller } = await initializedFixture();
		const state = exportState(controller);
		const windowKey = publicWindowKeys(state)[0];
		if (!windowKey) throw new Error("missing window");
		const tab = Object.values(state.windows[windowKey].nodes).find(isTab);
		if (!tab) throw new Error("missing tab");
		await command(controller, "tag:add", {
			windowKey,
			nodeId: tab.id,
			tag: "keep-me",
		});
		const exported = await command(controller, "data:export");
		if (!exported.ok) throw new Error(exported.error);
		const json = (exported.data as DataExportResult).json;

		const cleared = await command(controller, "data:clear", {
			confirm: true,
		});
		expect(cleared.ok).toBe(true);
		expect(controller.getState().windows).toEqual({});

		const imported = await command(controller, "data:import", {
			data: json,
			mode: "replace",
			confirm: true,
		});
		expect(imported.ok).toBe(true);
		if (imported.ok) {
			expect((imported.data as DataImportResult).mode).toBe("replace");
		}
		const restored = controller.getState().windows[windowKey];
		const restoredTab = restored?.nodes[tab.id];
		expect(
			restoredTab && isTab(restoredTab) ? restoredTab.tags : [],
		).toContain("keep-me");

		await controller.flush();
		const stored = await api.storage.local.get(STATE_KEY);
		expect(String(stored[STATE_KEY])).toContain("keep-me");
	});

	it("merges imported nodes without dropping existing state", async () => {
		const { controller } = await initializedFixture();
		const state = exportState(controller);
		const windowKey = publicWindowKeys(state)[0];
		if (!windowKey) throw new Error("missing window");
		const before = Object.keys(state.windows[windowKey].nodes).sort();

		const imported = await command(controller, "data:import", {
			data: withExtraTab(state, windowKey),
			mode: "merge",
		});
		expect(imported.ok).toBe(true);
		const merged = controller.getState().windows[windowKey];
		for (const nodeId of before) expect(merged.nodes[nodeId]).toBeDefined();
		const added = merged.nodes["t-imported"];
		expect(added && isTab(added) ? added.url : null).toBe(
			"https://imported.example/page",
		);
	});

	it("rejects invalid, unsupported, and oversized import files", async () => {
		const { controller } = await initializedFixture();
		const invalidJson = await command(controller, "data:import", {
			data: "{",
			mode: "merge",
		});
		expect(invalidJson.ok).toBe(false);
		if (!invalidJson.ok) expect(invalidJson.code).toBe("invalid_import");

		const futureSchema = createInitialState();
		futureSchema.schemaVersion = 999;
		const future = await command(controller, "data:import", {
			data: futureSchema,
			mode: "merge",
		});
		expect(future.ok).toBe(false);
		if (!future.ok) expect(future.code).toBe("invalid_import");

		const oversized = await command(controller, "data:import", {
			data: "x".repeat(5_000_001),
			mode: "merge",
		});
		expect(oversized.ok).toBe(false);
		if (!oversized.ok) expect(oversized.code).toBe("import_too_large");
	});

	it("lists automatic and recovery backups without contents", async () => {
		const { api, controller } = makeFixture();
		await api.storage.local.set({
			[STATE_KEY]: JSON.stringify(createInitialState()),
			[AUTO_BACKUP_KEY]: "{}",
			[RECOVERY_BACKUP_KEY]: '{"old":true}',
		});
		await controller.initialize();

		const response = await command(controller, "data:listBackups");
		expect(response.ok).toBe(true);
		if (!response.ok) throw new Error(response.error);
		const result = response.data as DataBackupsResult;
		const kinds = result.backups.map((backup) => backup.kind).sort();
		expect(kinds).toContain("automatic");
		expect(kinds).toContain("recovery");
		expect(
			result.backups.some((backup) => backup.key === AUTO_BACKUP_KEY),
		).toBe(true);
		expect(Object.keys(result.backups[0])).not.toContain("contents");
	});
});
