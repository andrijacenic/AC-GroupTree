import { afterEach, describe, expect, it } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { TAB_IDENTITY_KEY, tabIdentityValue } from "@/background/sync";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { isTab } from "@/core/types";
import type { PublicState } from "@/shared/messages";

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

async function publicState(
	controller: ACGroupTreeController,
): Promise<PublicState> {
	const response = await command(controller, "state:get", { windowId: 1 });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

function makeFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	const first = api.addTab({
		windowId: 1,
		title: "Docs",
		url: "https://example.com/docs",
	});
	api.addTab({ windowId: 1, title: "Mail", url: "https://mail.test" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	return { api, controller, firstTabId: first.id };
}

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		await controllers.pop()?.shutdown();
	}
});

async function initializedFixture() {
	const fixture = makeFixture();
	await fixture.controller.initialize();
	controllers.push(fixture.controller);
	return fixture;
}

describe("tab tombstones", () => {
	it("records the group when a tab is closed through the controller", async () => {
		const { controller } = await initializedFixture();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const tab = Object.values(tree.nodes).find(isTab);
		if (!tab) throw new Error("missing tab");
		const created = await command(controller, "group:create", {
			windowKey: before.windowKey,
			title: "Work",
			tabIds: [tab.id],
		});
		if (!created.ok || !created.data)
			throw new Error("group create failed");
		const groupId = (created.data as { groupId: string }).groupId;

		await command(controller, "tab:close", {
			windowKey: before.windowKey,
			nodeId: tab.id,
		});
		const after = await publicState(controller);

		expect(after.state.tombstones[tab.id]).toEqual({
			deletedAt: expect.any(Number),
			groupId,
		});
	});

	it("records a tombstone when a tab disappears natively", async () => {
		const { api, controller, firstTabId } = await initializedFixture();
		const before = await publicState(controller);
		const tab = Object.values(before.state.windows[before.windowKey].nodes)
			.filter(isTab)
			.find((node) => node.tabId === firstTabId);
		if (!tab) throw new Error("missing tab");

		await api.tabs.remove(firstTabId);
		await controller.refreshWindow(1);
		const after = await publicState(controller);

		expect(after.state.tombstones[tab.id]?.groupId).toBeNull();
	});

	it("restores a reopened tab into its former group", async () => {
		const { api, controller } = await initializedFixture();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const tab = Object.values(tree.nodes).find(isTab);
		if (!tab) throw new Error("missing tab");
		const created = await command(controller, "group:create", {
			windowKey: before.windowKey,
			title: "Work",
			tabIds: [tab.id],
		});
		if (!created.ok || !created.data)
			throw new Error("group create failed");
		const groupId = (created.data as { groupId: string }).groupId;
		await command(controller, "tab:close", {
			windowKey: before.windowKey,
			nodeId: tab.id,
		});

		const reopened = api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});
		await api.sessions.setTabValue(
			reopened.id,
			TAB_IDENTITY_KEY,
			tabIdentityValue(tab.id),
		);
		await controller.refreshWindow(1);
		const after = await publicState(controller);
		const restored = after.state.windows[after.windowKey].nodes[tab.id];

		expect(restored?.parentId).toBe(groupId);
		expect(isTab(restored) && restored.tabId).toBe(reopened.id);
		expect(after.state.tombstones[tab.id]).toBeUndefined();
	});
});
