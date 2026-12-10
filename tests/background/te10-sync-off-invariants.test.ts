import { afterEach, describe, expect, it } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { validateTree } from "@/core/invariants";
import { findTabByTabId } from "@/core/tree";
import { isGroup, isTab } from "@/core/types";
import type { GroupNode, TreeNode, WindowTree } from "@/core/types";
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
	windowId = 1,
): Promise<PublicState> {
	const response = await command(controller, "state:get", { windowId });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

function controllerFor(api: FakeBrowser): ACGroupTreeController {
	return new ACGroupTreeController({
		api,
		refreshDelayMs: 0,
		persistDelayMs: 0,
	});
}

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		await controllers.pop()?.shutdown();
	}
});

async function start(
	api: FakeBrowser,
	windowId = 1,
): Promise<{ controller: ACGroupTreeController; state: PublicState }> {
	const controller = controllerFor(api);
	controllers.push(controller);
	await controller.initialize();
	return { controller, state: await publicState(controller, windowId) };
}

async function setNativeSync(
	controller: ACGroupTreeController,
	enabled: boolean,
): Promise<void> {
	const state = await publicState(controller);
	const settings = structuredClone(state.state.settings);
	settings.behavior.syncNativeGroups = enabled;
	const response = await command(controller, "settings:update", {
		settings,
	});
	expect(response.ok).toBe(true);
}

function treeOf(state: PublicState): WindowTree {
	return state.state.windows[state.windowKey];
}

function groupId(response: Awaited<ReturnType<typeof command>>): string {
	if (!response.ok || !response.data) {
		throw new Error(response.ok ? "missing group id" : response.error);
	}
	return (response.data as { groupId: string }).groupId;
}

function groups(tree: WindowTree): GroupNode[] {
	return Object.values(tree.nodes).filter(isGroup);
}

function topGroups(tree: WindowTree): GroupNode[] {
	return groups(tree).filter((group) => group.parentId === null);
}

function node(tree: WindowTree, id: string): TreeNode {
	const found = tree.nodes[id];
	if (!found) throw new Error(`missing node ${id}`);
	return found;
}

function tab(tree: WindowTree, tabId: number) {
	const found = findTabByTabId(tree, tabId);
	if (!found) throw new Error(`missing tab ${tabId}`);
	return found;
}

describe("TE-10 native sync off invariants", () => {
	it("delete mode leaves no dangling native map entries", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const first = api.addTab({ windowId: 1, title: "One" });
		const second = api.addTab({ windowId: 1, title: "Two" });
		const { controller, state } = await start(api);
		const tree = treeOf(state);
		const one = tab(tree, first.id);
		const two = tab(tree, second.id);
		const firstGroup = groupId(
			await command(controller, "group:create", {
				windowKey: state.windowKey,
				tabIds: [one.id],
				title: "First",
			}),
		);
		const secondGroup = groupId(
			await command(controller, "group:create", {
				windowKey: state.windowKey,
				tabIds: [two.id],
				title: "Second",
			}),
		);
		await setNativeSync(controller, false);

		const before = treeOf(await publicState(controller));
		expect(Object.keys(before.nativeGroupMap)).toHaveLength(2);
		const deleted = await command(controller, "group:delete", {
			windowKey: state.windowKey,
			groupId: firstGroup,
			mode: "delete",
		});
		expect(deleted.ok).toBe(true);
		await controller.flush();

		const after = treeOf(await publicState(controller));
		expect(after.nodes[firstGroup]).toBeUndefined();
		expect(after.nodes[secondGroup]).toBeDefined();
		expect(Object.values(after.nativeGroupMap).includes(firstGroup)).toBe(
			false,
		);
		expect(Object.values(after.nativeGroupMap)).toContain(secondGroup);
		expect(findTabByTabId(after, first.id)).toBeUndefined();
		expect(validateTree(after)).toEqual([]);
	});

	it("reparent mode leaves no dangling native map entries", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const nativeTab = api.addTab({ windowId: 1, title: "One" });
		const { controller, state } = await start(api);
		const tree = treeOf(state);
		const tabNode = tab(tree, nativeTab.id);
		const group = groupId(
			await command(controller, "group:create", {
				windowKey: state.windowKey,
				tabIds: [tabNode.id],
				title: "Work",
			}),
		);
		await setNativeSync(controller, false);

		const deleted = await command(controller, "group:delete", {
			windowKey: state.windowKey,
			groupId: group,
			mode: "reparent",
		});
		expect(deleted.ok).toBe(true);
		await controller.flush();

		const after = treeOf(await publicState(controller));
		expect(after.nodes[group]).toBeUndefined();
		expect(tab(after, nativeTab.id).parentId).toBeNull();
		expect(Object.values(after.nativeGroupMap)).not.toContain(group);
		expect(validateTree(after)).toEqual([]);
	});

	it("deleting one split-view tab clears both sides with sync off", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const left = api.addTab({
			windowId: 1,
			title: "Left",
			splitViewId: 7,
		});
		api.addTab({ windowId: 1, title: "Right", splitViewId: 7 });
		const { controller, state } = await start(api);
		const tree = treeOf(state);
		const leftNode = tab(tree, left.id);
		await setNativeSync(controller, false);

		const closed = await command(controller, "tab:close", {
			windowKey: state.windowKey,
			nodeId: leftNode.id,
		});
		expect(closed.ok).toBe(true);
		await controller.flush();

		const after = treeOf(await publicState(controller));
		const partner = Object.values(after.nodes).find(
			(candidate) => isTab(candidate) && candidate.tabId !== left.id,
		);
		expect(partner).toBeDefined();
		expect(
			partner && isTab(partner) ? partner.splitViewId : "missing",
		).toBe(null);
		expect(validateTree(after)).toEqual([]);
	});

	it("grouping a split tab includes the partner and keeps order", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const first = api.addTab({
			windowId: 1,
			title: "First",
			splitViewId: 9,
		});
		api.addTab({ windowId: 1, title: "Second", splitViewId: 9 });
		api.addTab({ windowId: 1, title: "Loose" });
		const { controller, state } = await start(api);
		const tree = treeOf(state);
		const firstNode = tab(tree, first.id);
		await setNativeSync(controller, false);

		const created = await command(controller, "group:create", {
			windowKey: state.windowKey,
			tabIds: [firstNode.id],
			title: "Split",
		});
		const group = groupId(created);
		await controller.flush();

		const after = treeOf(await publicState(controller));
		const groupNode = node(after, group);
		expect(groupNode.kind).toBe("group");
		if (groupNode.kind !== "group") throw new Error("not a group");
		expect(groupNode.children).toHaveLength(2);
		expect(groupNode.children[0]).toBe(firstNode.id);
		for (const childId of groupNode.children) {
			expect(node(after, childId).parentId).toBe(group);
		}
		expect(validateTree(after)).toEqual([]);
	});

	it("virtual and detached groups are not projected while sync is off", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const one = api.addTab({ windowId: 1, title: "One" });
		const two = api.addTab({ windowId: 1, title: "Two" });
		const { controller, state } = await start(api);
		const tree = treeOf(state);
		await setNativeSync(controller, false);
		const virtualGroup = groupId(
			await command(controller, "group:create", {
				windowKey: state.windowKey,
				tabIds: [tab(tree, one.id).id, tab(tree, two.id).id],
				title: "Virtual",
			}),
		);
		const detachedGroup = groupId(
			await command(controller, "group:create", {
				windowKey: state.windowKey,
				title: "Detached",
			}),
		);
		const detached = await command(controller, "group:setDetached", {
			windowKey: state.windowKey,
			groupId: detachedGroup,
			detached: true,
		});
		expect(detached.ok).toBe(true);
		await controller.refreshWindow(1, { broadcast: false });

		const after = treeOf(await publicState(controller));
		expect(node(after, virtualGroup).kind).toBe("group");
		expect(node(after, detachedGroup)).toMatchObject({
			detached: true,
		});
		expect(await api.tabGroups.query({ windowId: 1 })).toHaveLength(0);
		expect(validateTree(after)).toEqual([]);
	});

	it("re-enabling sync creates one native group without duplicates", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const first = api.addTab({ windowId: 1, title: "One" });
		const second = api.addTab({ windowId: 1, title: "Two" });
		const { controller, state } = await start(api);
		const tree = treeOf(state);
		await setNativeSync(controller, false);
		const group = groupId(
			await command(controller, "group:create", {
				windowKey: state.windowKey,
				tabIds: [tab(tree, first.id).id, tab(tree, second.id).id],
				title: "Work",
			}),
		);
		expect(await api.tabGroups.query({ windowId: 1 })).toHaveLength(0);

		await setNativeSync(controller, true);
		await controller.refreshWindow(1, { broadcast: false });

		const after = treeOf(await publicState(controller));
		const nativeGroups = await api.tabGroups.query({ windowId: 1 });
		expect(nativeGroups).toHaveLength(1);
		expect(node(after, group)).toMatchObject({
			nativeGroupId: nativeGroups[0]?.id,
		});
		expect(Object.keys(after.nativeGroupMap)).toHaveLength(1);
		expect(topGroups(after)).toHaveLength(1);
		expect(validateTree(after)).toEqual([]);
	});

	it("re-enabling sync does not project a detached group", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const only = api.addTab({ windowId: 1, title: "One" });
		const { controller, state } = await start(api);
		const tree = treeOf(state);
		await setNativeSync(controller, false);
		const group = groupId(
			await command(controller, "group:create", {
				windowKey: state.windowKey,
				tabIds: [tab(tree, only.id).id],
				title: "Keep virtual",
			}),
		);
		await command(controller, "group:setDetached", {
			windowKey: state.windowKey,
			groupId: group,
			detached: true,
		});

		await setNativeSync(controller, true);
		await controller.refreshWindow(1, { broadcast: false });

		const after = treeOf(await publicState(controller));
		expect(node(after, group)).toMatchObject({ detached: true });
		expect(await api.tabGroups.query({ windowId: 1 })).toHaveLength(0);
		expect(validateTree(after)).toEqual([]);
	});
});
