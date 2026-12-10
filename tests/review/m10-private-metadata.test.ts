import { afterEach, describe, expect, it } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { isTab } from "@/core/types";
import type { AppState } from "@/core/types";
import type { PublicState } from "@/shared/messages";

const SEARCH_TAB_KEY = "acgrouptree.searchTab.v1";
const STATE_KEY = "acgrouptree.state.v1";

async function command(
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

async function publicStateFor(
	controller: ACGroupTreeController,
	windowId: number,
): Promise<PublicState> {
	const response = await command(controller, "state:get", { windowId });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

function privateFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "Docs", url: "https://docs.test" });
	api.addWindow({ id: 2, incognito: true });
	const privateTab = api.addTab({
		windowId: 2,
		title: "Secret",
		url: "https://secret.test",
	});
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	return { api, controller, privateTab };
}

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		await controllers.pop()?.shutdown();
	}
});

function storedState(raw: unknown): AppState {
	return JSON.parse(String(raw)) as AppState;
}

describe("M-10 private tombstones and search tab key", () => {
	it("does not persist private tombstones to storage.local or public state", async () => {
		const { api, controller } = privateFixture();
		await controller.initialize();
		controllers.push(controller);
		await controller.refreshWindow(2, { broadcast: false });

		const windowKey = "private-2";
		const tree = controller.getState().windows[windowKey];
		if (!tree) throw new Error("missing private tree");
		const tabs = Object.values(tree.nodes).filter(isTab);
		const closedTab = tabs[0];
		if (!closedTab) throw new Error("missing private tab");

		await command(controller, "tab:close", {
			windowKey,
			nodeId: closedTab.id,
		});

		const nativeTab = api.addTab({
			windowId: 2,
			title: "Native close",
			url: "https://native-close.test",
		});
		await controller.refreshWindow(2, { broadcast: false });
		const afterRefresh = controller.getState().windows[windowKey];
		const nativeNode = afterRefresh
			? Object.values(afterRefresh.nodes).find(
					(node) => isTab(node) && node.tabId === nativeTab.id,
				)
			: undefined;
		if (!nativeNode) throw new Error("missing native private tab");
		await api.tabs.remove(nativeTab.id);
		await controller.refreshWindow(2, { broadcast: false });
		await controller.flush();

		const local = await api.storage.local.get(STATE_KEY);
		const persisted = storedState(local[STATE_KEY]);
		expect(persisted.tombstones[closedTab.id]).toBeUndefined();
		expect(persisted.tombstones[nativeNode.id]).toBeUndefined();

		const normal = await publicStateFor(controller, 1);
		expect(normal.state.tombstones[closedTab.id]).toBeUndefined();
		expect(normal.state.tombstones[nativeNode.id]).toBeUndefined();
	});

	it("keeps a private search tab id in storage.session only", async () => {
		const { api, controller } = privateFixture();
		await controller.initialize();
		controllers.push(controller);
		await api.windows.update(2, { focused: true });

		const opened = await command(controller, "search:open");
		expect(opened.ok).toBe(true);

		const local = await api.storage.local.get(SEARCH_TAB_KEY);
		expect(local[SEARCH_TAB_KEY]).toBeUndefined();
		const session = await api.storage.session.get(SEARCH_TAB_KEY);
		expect(session[SEARCH_TAB_KEY]).toMatchObject({
			tabId: expect.any(Number),
			windowId: 2,
			isPrivate: true,
		});

		await api.windows.update(1, { focused: true });
		const normalOpen = await command(controller, "search:open");
		expect(normalOpen.ok).toBe(true);

		const normalLocal = await api.storage.local.get(SEARCH_TAB_KEY);
		expect(normalLocal[SEARCH_TAB_KEY]).toMatchObject({
			tabId: expect.any(Number),
			windowId: 1,
		});
		const afterNormal = await api.storage.session.get(SEARCH_TAB_KEY);
		expect(afterNormal[SEARCH_TAB_KEY]).toBeUndefined();
	});
});
