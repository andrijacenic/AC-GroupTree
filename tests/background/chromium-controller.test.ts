import { afterEach, describe, expect, it, vi } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { TAB_IDENTITY_KEY } from "@/background/sync";
import type { BrowserIdentityAdapter } from "@/browser/api";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { createInitialState, serializeState } from "@/core/persistence";
import { isTab } from "@/core/types";
import { emptyTree, withGroup, withTab } from "../core/helpers";

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		const controller = controllers.pop();
		try {
			await controller?.shutdown();
		} catch {
			// Ignore shutdown persistence failures in this fixture.
		}
	}
	vi.restoreAllMocks();
});

function command(
	controller: ACGroupTreeController,
	name: string,
	args: Record<string, unknown> = {},
) {
	return controller.handleCommand({
		type: "acgrouptree:command",
		command: name,
		args,
	});
}

function chromiumFixture() {
	const api = new FakeBrowser({ profile: "chromium" });
	api.addWindow({ id: 1, focused: true });
	const tab = api.addTab({
		windowId: 1,
		title: "Docs",
		url: "https://docs.example/guide",
	});
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	controllers.push(controller);
	return { api, controller, tab };
}

describe("ACGroupTreeController on Chromium", () => {
	it("registers message and event listeners before the first await", async () => {
		const { api, controller } = chromiumFixture();

		const initialization = controller.initialize();

		expect(api.messageListenerCount).toBeGreaterThan(0);
		expect(api.tabs.onUpdated.count).toBeGreaterThan(0);
		expect(api.windows.onFocusChanged.count).toBeGreaterThan(0);
		await initialization;
	});

	it("configures the action and opens the side panel from the command", async () => {
		const { api, controller, tab } = chromiumFixture();
		await controller.initialize();

		expect(api.panelConfigured).toBe(true);
		api.commands.onCommand.emit("open-panel", tab);
		await vi.waitFor(() => {
			expect(api.panelOpen).toBe(true);
		});
		expect(api.panelWindowId).toBe(1);
	});

	it("persists a command result before returning the response", async () => {
		const { api, controller } = chromiumFixture();
		await controller.initialize();
		const state = controller.getState();
		const windowKey = Object.keys(state.windows)[0];
		if (!windowKey) throw new Error("missing window");
		const tab = Object.values(state.windows[windowKey].nodes).find(isTab);
		if (!tab) throw new Error("missing tab");

		const response = await command(controller, "tag:add", {
			windowKey,
			nodeId: tab.id,
			tag: "urgent",
		});

		expect(response.ok).toBe(true);
		const stored = await api.storage.local.get("acgrouptree.state.v1");
		expect(String(stored["acgrouptree.state.v1"])).toContain("urgent");
	});

	it("refuses to open a quick-search tab in an incognito window", async () => {
		const { api, controller } = chromiumFixture();
		await controller.initialize();
		api.addWindow({ id: 2, focused: true, incognito: true });
		api.addTab({
			windowId: 2,
			title: "Private",
			url: "https://private.example/",
		});

		const response = await command(controller, "search:open");

		expect(response).toMatchObject({
			ok: false,
			code: "incognito_search_unavailable",
		});
	});

	it("restores window and tab identity and clears stale native group bindings", async () => {
		const persisted = withGroup(emptyTree("w1", 1), {
			id: "g1",
			title: "Work",
			nativeGroupId: 10,
		});
		const tree = withTab(persisted.tree, {
			id: "t1",
			tabId: 1,
			title: "Docs",
			url: "https://docs.example/guide",
			parentId: "g1",
		}).tree;
		const state = createInitialState();
		state.windows.w1 = tree;

		let completed = 0;
		let restoredWindows: Record<string, unknown> = {};
		const identity: BrowserIdentityAdapter = {
			restore: async (windows) => {
				restoredWindows = windows;
				return {
					cold: true,
					windowMatches: [{ windowId: 1, windowKey: "w1" }],
					tabMatches: [{ tabId: 1, nodeId: "t1" }],
				};
			},
			completeRestore: async () => {
				completed += 1;
			},
		};
		const api = new FakeBrowser({ profile: "chromium", identity });
		await api.storage.local.set({
			"acgrouptree.state.v1": serializeState(state),
		});
		api.addWindow({ id: 1, focused: true });
		api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://docs.example/guide",
		});
		const controller = new ACGroupTreeController({
			api,
			refreshDelayMs: 1000,
			persistDelayMs: 1000,
		});
		controllers.push(controller);

		await controller.initialize();

		expect(Object.keys(restoredWindows)).toEqual(["w1"]);
		expect(completed).toBe(1);
		expect(
			await api.sessions.getWindowValue(1, "acgrouptree.windowKey"),
		).toBe("w1");
		expect(await api.sessions.getTabValue(1, TAB_IDENTITY_KEY)).toEqual({
			v: 1,
			id: "t1",
		});
		const current = controller.getState().windows.w1;
		if (!current) throw new Error("missing restored window");
		expect(current.nodes.g1).toMatchObject({ nativeGroupId: 1 });
		expect(current.nativeGroupMap[10]).toBeUndefined();
		expect(current.nativeGroupMap[1]).toBe("g1");
		expect(current.nodes.t1).toBeDefined();
	});
});
