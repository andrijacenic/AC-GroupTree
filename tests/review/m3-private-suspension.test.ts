import { afterEach, describe, expect, it } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { isTab } from "@/core/types";

const PRIVATE_STATE_KEY = "acgrouptree.privateState.v1";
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

describe("M-3 private window suspension recovery", () => {
	it("restores private tags and groups from storage.session after reload", async () => {
		const { api, controller, privateTab } = privateFixture();
		await controller.initialize();
		controllers.push(controller);
		await controller.refreshWindow(2, { broadcast: false });

		const windowKey = "private-2";
		const tree = controller.getState().windows[windowKey];
		if (!tree) throw new Error("missing private tree");
		const node = Object.values(tree.nodes).find(isTab);
		if (!node) throw new Error("missing private tab");

		const created = await command(controller, "group:create", {
			windowKey,
			title: "Private group",
			tabIds: [node.id],
		});
		if (!created.ok || !created.data)
			throw new Error("group create failed");
		const groupId = (created.data as { groupId: string }).groupId;
		const tagged = await command(controller, "tag:add", {
			windowKey,
			nodeId: node.id,
			tag: "secret-tag",
		});
		expect(tagged.ok).toBe(true);

		await controller.shutdown();
		controllers.pop();

		const local = await api.storage.local.get(STATE_KEY);
		expect(String(local[STATE_KEY])).not.toContain("Private group");
		expect(String(local[STATE_KEY])).not.toContain("secret-tag");
		const session = await api.storage.session.get(PRIVATE_STATE_KEY);
		expect(session[PRIVATE_STATE_KEY]).toBeTruthy();

		const restarted = new ACGroupTreeController({
			api,
			refreshDelayMs: 1000,
			persistDelayMs: 1000,
		});
		controllers.push(restarted);
		await restarted.initialize();

		const restored = restarted.getState().windows[windowKey];
		if (!restored) throw new Error("private tree was not restored");
		expect(restored.isPrivate).toBe(true);
		const restoredTab = Object.values(restored.nodes).find(
			(candidate) =>
				isTab(candidate) && candidate.tabId === privateTab.id,
		);
		if (!restoredTab || !isTab(restoredTab))
			throw new Error("restored tab is missing");
		expect(restoredTab.tags).toContain("secret-tag");
		expect(restoredTab.parentId).toBe(groupId);
		const restoredGroup = restored.nodes[groupId];
		expect(restoredGroup?.kind).toBe("group");
		expect(restoredGroup?.kind === "group" && restoredGroup.title).toBe(
			"Private group",
		);
	});
});
