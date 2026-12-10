import { afterEach, describe, expect, it } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { findTabByTabId } from "@/core/tree";
import { isGroup, isTab } from "@/core/types";
import type { GroupColor, GroupNode } from "@/core/types";
import type { PublicState } from "@/shared/messages";

const TAB_IDENTITY_KEY = "acgrouptree.tab";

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

async function restart(
	api: FakeBrowser,
	controller: ACGroupTreeController,
): Promise<ACGroupTreeController> {
	await controller.flush();
	await controller.shutdown();
	const next = controllerFor(api);
	controllers.push(next);
	await next.initialize();
	return next;
}

async function sessionValue(api: FakeBrowser, tabId: number): Promise<unknown> {
	return api.sessions.getTabValue(tabId, TAB_IDENTITY_KEY);
}

function identityId(value: unknown): string {
	const identity = value as { v?: unknown; id?: unknown };
	expect(identity.v).toBe(1);
	expect(typeof identity.id).toBe("string");
	return identity.id as string;
}

describe("CR-1 stable tab identity", () => {
	it("keeps tags, nested placement, and one top-level group after a restart with new native IDs", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const docs = api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});
		const papers = api.addTab({
			windowId: 1,
			title: "Papers",
			url: "https://example.com/papers",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		const before = await publicState(controller);
		const docsNode = findTabByTabId(
			before.state.windows[before.windowKey],
			docs.id,
		);
		const papersNode = findTabByTabId(
			before.state.windows[before.windowKey],
			papers.id,
		);
		if (!docsNode || !papersNode) throw new Error("missing tab nodes");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: docsNode.id,
			tag: "docs",
		});
		const top = await command(controller, "group:create", {
			windowKey: before.windowKey,
			tabIds: [docsNode.id, papersNode.id],
			title: "Work",
		});
		expect(top.ok).toBe(true);
		const topGroupId = top.ok
			? (top.data as { groupId: string }).groupId
			: "";
		const nested = await command(controller, "group:create", {
			windowKey: before.windowKey,
			tabIds: [docsNode.id],
			parentId: topGroupId,
			title: "Nested",
		});
		expect(nested.ok).toBe(true);
		await controller.flush();

		const docsStable = await sessionValue(api, docs.id);
		const papersStable = await sessionValue(api, papers.id);
		const docsStableId = identityId(docsStable);
		const papersStableId = identityId(papersStable);

		await api.tabs.remove([docs.id, papers.id]);
		const newDocs = api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});
		const newPapers = api.addTab({
			windowId: 1,
			title: "Papers",
			url: "https://example.com/papers",
		});
		const newNativeGroup = api.addGroup({
			windowId: 1,
			title: "Work",
			color: "blue" as GroupColor,
		});
		api.assignTabToGroup(newDocs.id, newNativeGroup.id);
		api.assignTabToGroup(newPapers.id, newNativeGroup.id);
		await api.sessions.setTabValue(
			newDocs.id,
			TAB_IDENTITY_KEY,
			docsStable,
		);
		await api.sessions.setTabValue(
			newPapers.id,
			TAB_IDENTITY_KEY,
			papersStable,
		);

		const restarted = await restart(api, controller);
		const after = await publicState(restarted);
		const tree = after.state.windows[after.windowKey];
		const restoredDocs = findTabByTabId(tree, newDocs.id);
		const restoredPapers = findTabByTabId(tree, newPapers.id);
		expect(restoredDocs?.tags).toContain("docs");
		expect(restoredDocs?.id).toBe(docsStableId);
		expect(restoredPapers?.id).toBe(papersStableId);

		const groups = Object.values(tree.nodes).filter(isGroup);
		const topGroups = groups.filter((group) => group.parentId === null);
		expect(topGroups).toHaveLength(1);
		expect(topGroups[0]?.nativeGroupId).toBe(newNativeGroup.id);
		const restoredNested = groups.find((group) => group.title === "Nested");
		expect(restoredNested).toBeDefined();
		expect(restoredDocs?.parentId).toBe(restoredNested?.id);
	});

	it("adopts a cross-window move whose detach event was missed", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addWindow({ id: 2, focused: false });
		const moving = api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});
		api.addTab({
			windowId: 1,
			title: "Stay",
			url: "https://example.com/stay",
		});
		api.addTab({
			windowId: 2,
			title: "Other",
			url: "https://example.com/other",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		const before = await publicState(controller, 1);
		const node = findTabByTabId(
			before.state.windows[before.windowKey],
			moving.id,
		);
		if (!node) throw new Error("missing tab node");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "docs",
		});
		await controller.flush();
		const stable = await sessionValue(api, moving.id);
		const stableId = identityId(stable);

		await api.tabs.remove([moving.id]);
		const attached = api.addTab({
			windowId: 2,
			title: "Docs",
			url: "https://example.com/docs",
		});
		await api.sessions.setTabValue(attached.id, TAB_IDENTITY_KEY, stable);

		await controller.refreshWindow(2, { broadcast: false });
		await controller.refreshWindow(1, { broadcast: false });

		const window2 = await publicState(controller, 2);
		const movedNode = findTabByTabId(
			window2.state.windows[window2.windowKey],
			attached.id,
		);
		expect(movedNode?.tags).toContain("docs");
		expect(movedNode?.id).toBe(stableId);

		const window1 = await publicState(controller, 1);
		const remaining = Object.values(
			window1.state.windows[window1.windowKey].nodes,
		).find((candidate) => candidate.id === stableId);
		expect(remaining).toBeUndefined();
	});

	it("falls back to URL and title when a restart loses session values", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const tab = api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const node = findTabByTabId(
			before.state.windows[before.windowKey],
			tab.id,
		);
		if (!node) throw new Error("missing tab node");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "docs",
		});
		await controller.flush();
		await controller.shutdown();

		await api.tabs.remove([tab.id]);
		const replacement = api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});

		const restarted = controllerFor(api);
		controllers.push(restarted);
		await restarted.initialize();
		const after = await publicState(restarted);
		const restored = findTabByTabId(
			after.state.windows[after.windowKey],
			replacement.id,
		);
		expect(restored?.tags).toContain("docs");
	});

	it("preserves a split view pair across a restart with new native IDs", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const left = api.addTab({
			windowId: 1,
			title: "Left",
			url: "https://example.com/left",
			splitViewId: 7,
		});
		const right = api.addTab({
			windowId: 1,
			title: "Right",
			url: "https://example.com/right",
			splitViewId: 7,
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const leftNode = findTabByTabId(
			before.state.windows[before.windowKey],
			left.id,
		);
		if (!leftNode) throw new Error("missing tab node");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: leftNode.id,
			tag: "split",
		});
		await controller.flush();

		const leftStable = await sessionValue(api, left.id);
		const rightStable = await sessionValue(api, right.id);
		identityId(leftStable);
		identityId(rightStable);

		await api.tabs.remove([left.id, right.id]);
		const newLeft = api.addTab({
			windowId: 1,
			title: "Left",
			url: "https://example.com/left",
			splitViewId: 99,
		});
		const newRight = api.addTab({
			windowId: 1,
			title: "Right",
			url: "https://example.com/right",
			splitViewId: 99,
		});
		await api.sessions.setTabValue(
			newLeft.id,
			TAB_IDENTITY_KEY,
			leftStable,
		);
		await api.sessions.setTabValue(
			newRight.id,
			TAB_IDENTITY_KEY,
			rightStable,
		);

		const restarted = await restart(api, controller);
		const after = await publicState(restarted);
		const tree = after.state.windows[after.windowKey];
		const restoredLeft = findTabByTabId(tree, newLeft.id);
		const restoredRight = findTabByTabId(tree, newRight.id);
		expect(restoredLeft?.tags).toContain("split");
		expect(restoredLeft?.splitViewId).toBe(99);
		expect(restoredRight?.splitViewId).toBe(99);
		const order = tree.root;
		const leftIndex = order.indexOf(restoredLeft?.id ?? "");
		const rightIndex = order.indexOf(restoredRight?.id ?? "");
		expect(Math.abs(leftIndex - rightIndex)).toBe(1);
	});

	it("does not duplicate top-level groups when native group IDs change", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const first = api.addTab({
			windowId: 1,
			title: "One",
			url: "https://example.com/one",
		});
		const second = api.addTab({
			windowId: 1,
			title: "Two",
			url: "https://example.com/two",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const firstNode = findTabByTabId(
			before.state.windows[before.windowKey],
			first.id,
		);
		const secondNode = findTabByTabId(
			before.state.windows[before.windowKey],
			second.id,
		);
		if (!firstNode || !secondNode) throw new Error("missing tab nodes");
		const created = await command(controller, "group:create", {
			windowKey: before.windowKey,
			tabIds: [firstNode.id, secondNode.id],
			title: "Work",
		});
		expect(created.ok).toBe(true);
		await controller.flush();

		const firstStable = await sessionValue(api, first.id);
		const secondStable = await sessionValue(api, second.id);

		await api.tabs.remove([first.id, second.id]);
		const newFirst = api.addTab({
			windowId: 1,
			title: "One",
			url: "https://example.com/one",
		});
		const newSecond = api.addTab({
			windowId: 1,
			title: "Two",
			url: "https://example.com/two",
		});
		const newGroup = api.addGroup({
			windowId: 1,
			title: "Work",
			color: "blue" as GroupColor,
		});
		api.assignTabToGroup(newFirst.id, newGroup.id);
		api.assignTabToGroup(newSecond.id, newGroup.id);
		await api.sessions.setTabValue(
			newFirst.id,
			TAB_IDENTITY_KEY,
			firstStable,
		);
		await api.sessions.setTabValue(
			newSecond.id,
			TAB_IDENTITY_KEY,
			secondStable,
		);

		const restarted = await restart(api, controller);
		const after = await publicState(restarted);
		const tree = after.state.windows[after.windowKey];
		const topGroups = Object.values(tree.nodes).filter(
			(group): group is GroupNode =>
				isGroup(group) && group.parentId === null,
		);
		expect(topGroups).toHaveLength(1);
		expect(topGroups[0]?.nativeGroupId).toBe(newGroup.id);
		expect(
			Object.values(tree.nodes).filter((node) => isGroup(node)),
		).toHaveLength(1);
	});

	it("does not ping-pong between windows when two open tabs share an identity", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addWindow({ id: 2, focused: false });
		const original = api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});
		api.addTab({
			windowId: 2,
			title: "Other",
			url: "https://example.com/other",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller, 1);
		const originalNode = findTabByTabId(
			before.state.windows[before.windowKey],
			original.id,
		);
		if (!originalNode) throw new Error("missing tab node");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: originalNode.id,
			tag: "docs",
		});
		await controller.flush();
		const shared = await sessionValue(api, original.id);
		const sharedId = identityId(shared);

		const duplicate = api.addTab({
			windowId: 2,
			title: "Duplicate",
			url: "https://example.com/duplicate",
		});
		await api.sessions.setTabValue(duplicate.id, TAB_IDENTITY_KEY, shared);

		for (let round = 0; round < 3; round += 1) {
			await controller.refreshWindow(2, { broadcast: false });
			await controller.refreshWindow(1, { broadcast: false });
		}

		const window1 = await publicState(controller, 1);
		const originalAfter = findTabByTabId(
			window1.state.windows[window1.windowKey],
			original.id,
		);
		expect(originalAfter?.id).toBe(sharedId);
		expect(originalAfter?.tags).toContain("docs");

		const window2 = await publicState(controller, 2);
		const duplicateAfter = findTabByTabId(
			window2.state.windows[window2.windowKey],
			duplicate.id,
		);
		expect(duplicateAfter).toBeDefined();
		expect(duplicateAfter?.id).not.toBe(sharedId);
		const duplicateIdentity = await sessionValue(api, duplicate.id);
		expect(identityId(duplicateIdentity)).toBe(duplicateAfter?.id);
	});

	it("P1 limitation: an adopted cross-window tab lands at the target root", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addWindow({ id: 2, focused: false });
		const left = api.addTab({
			windowId: 1,
			title: "Left",
			url: "https://example.com/left",
			splitViewId: 7,
		});
		const right = api.addTab({
			windowId: 1,
			title: "Right",
			url: "https://example.com/right",
			splitViewId: 7,
		});
		api.addTab({
			windowId: 2,
			title: "Other",
			url: "https://example.com/other",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller, 1);
		const leftNode = findTabByTabId(
			before.state.windows[before.windowKey],
			left.id,
		);
		const rightNode = findTabByTabId(
			before.state.windows[before.windowKey],
			right.id,
		);
		if (!leftNode || !rightNode) throw new Error("missing tab nodes");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: leftNode.id,
			tag: "docs",
		});
		const top = await command(controller, "group:create", {
			windowKey: before.windowKey,
			tabIds: [leftNode.id, rightNode.id],
			title: "Work",
		});
		expect(top.ok).toBe(true);
		const topGroupId = top.ok
			? (top.data as { groupId: string }).groupId
			: "";
		const nested = await command(controller, "group:create", {
			windowKey: before.windowKey,
			tabIds: [leftNode.id, rightNode.id],
			parentId: topGroupId,
			title: "Nested",
		});
		expect(nested.ok).toBe(true);
		await controller.flush();
		const leftStable = await sessionValue(api, left.id);
		const rightStable = await sessionValue(api, right.id);

		await api.tabs.remove([left.id, right.id]);
		const newLeft = api.addTab({
			windowId: 2,
			title: "Left",
			url: "https://example.com/left",
			splitViewId: 7,
		});
		const newRight = api.addTab({
			windowId: 2,
			title: "Right",
			url: "https://example.com/right",
			splitViewId: 7,
		});
		await api.sessions.setTabValue(
			newLeft.id,
			TAB_IDENTITY_KEY,
			leftStable,
		);
		await api.sessions.setTabValue(
			newRight.id,
			TAB_IDENTITY_KEY,
			rightStable,
		);

		await controller.refreshWindow(2, { broadcast: false });
		await controller.refreshWindow(1, { broadcast: false });

		const window2 = await publicState(controller, 2);
		const tree = window2.state.windows[window2.windowKey];
		const restoredLeft = findTabByTabId(tree, newLeft.id);
		const restoredRight = findTabByTabId(tree, newRight.id);
		expect(restoredLeft?.tags).toContain("docs");
		expect(restoredLeft?.splitViewId).toBe(7);
		expect(restoredRight?.splitViewId).toBe(7);
		expect(restoredLeft?.parentId).toBeNull();
		expect(restoredRight?.parentId).toBeNull();
		const leftIndex = tree.root.indexOf(restoredLeft?.id ?? "");
		const rightIndex = tree.root.indexOf(restoredRight?.id ?? "");
		expect(leftIndex).toBeGreaterThanOrEqual(0);
		expect(rightIndex).toBe(leftIndex + 1);
		expect(
			Object.values(tree.nodes).filter(
				(node) => isGroup(node) && node.title === "Nested",
			),
		).toHaveLength(0);
	});
});
