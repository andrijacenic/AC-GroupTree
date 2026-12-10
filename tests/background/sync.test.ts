import { describe, expect, it } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { syncWindowToNative, takeNativeSnapshot } from "@/background/sync";
import { hydrateTreeFromNative, reconcileTree } from "@/core/native";
import { diffProjection } from "@/core/projection";
import {
	createGroup,
	findTabByTabId,
	groupTabs,
	moveNode,
	moveNodeToParent,
} from "@/core/tree";

function syncOptions() {
	return { syncNativeTitles: true, syncNativeCollapse: true };
}

function simpleWindow() {
	const api = new FakeBrowser();
	const window = api.addWindow({ id: 1 });
	const tab1 = api.addTab({ windowId: window.id, title: "One" });
	const tab2 = api.addTab({ windowId: window.id, title: "Two" });
	const tab3 = api.addTab({ windowId: window.id, title: "Three" });
	return { api, window, tab1, tab2, tab3 };
}

describe("takeNativeSnapshot", () => {
	it("maps tabs and groups", async () => {
		const api = new FakeBrowser();
		const window = api.addWindow({ id: 1 });
		const group = api.addGroup({
			windowId: window.id,
			title: "Work",
			color: "red",
			collapsed: true,
		});
		const tab = api.addTab({ windowId: window.id, title: "Docs" });
		api.assignTabToGroup(tab.id, group.id);
		const snapshot = await takeNativeSnapshot(api, window.id);
		expect(snapshot.tabs).toHaveLength(1);
		expect(snapshot.tabs[0]).toMatchObject({
			id: tab.id,
			groupId: group.id,
			title: "Docs",
		});
		expect(snapshot.groups[0]).toMatchObject({
			id: group.id,
			title: "Work",
			color: "red",
			collapsed: true,
		});
	});
});

describe("syncWindowToNative", () => {
	async function syncAndReconcile(
		api: FakeBrowser,
		windowId: number,
		tree: ReturnType<typeof hydrateTreeFromNative>["tree"],
	) {
		const result = await syncWindowToNative(
			api,
			tree,
			windowId,
			syncOptions(),
		);
		return reconcileTree(tree, result.snapshot).tree;
	}

	it("is a no-op when the tree already matches native state", async () => {
		const { api, window, tab1, tab2, tab3 } = simpleWindow();
		const group = api.addGroup({ windowId: window.id, title: "Work" });
		api.assignTabToGroup(tab1.id, group.id);
		api.assignTabToGroup(tab2.id, group.id);
		const snapshot = await takeNativeSnapshot(api, window.id);
		const hydrated = hydrateTreeFromNative("w1", snapshot);
		const result = await syncWindowToNative(
			api,
			hydrated.tree,
			window.id,
			syncOptions(),
		);
		expect(result.plan.createGroups).toEqual([]);
		expect(result.plan.updateGroups).toEqual([]);
		expect(result.plan.addTabsToGroup).toEqual([]);
		expect(result.plan.ungroupTabIds).toEqual([]);
		expect(result.applied.warnings).toEqual([]);
		expect((await api.tabs.get(tab3.id)).groupId).toBe(-1);
	});

	it("creates a native group for a virtual AC-GroupTree group", async () => {
		const { api, window, tab1, tab2, tab3 } = simpleWindow();
		const snapshot = await takeNativeSnapshot(api, window.id);
		let tree = hydrateTreeFromNative("w1", snapshot).tree;
		const group = createGroup(tree, {
			id: "g1",
			title: "Read",
			color: "red",
		});
		tree = group.tree;
		const tab3Node = findTabByTabId(tree, tab3.id);
		if (!tab3Node) throw new Error("missing tab");
		tree = moveNodeToParent(tree, tab3Node.id, "g1", 0);

		const result = await syncWindowToNative(
			api,
			tree,
			window.id,
			syncOptions(),
		);
		expect(result.plan.createGroups).toHaveLength(1);
		expect(result.applied.createdGroups).toHaveLength(1);
		const nativeId = result.applied.createdGroups[0].nativeGroupId;
		expect((await api.tabs.get(tab3.id)).groupId).toBe(nativeId);
		expect(await api.tabGroups.get(nativeId)).toMatchObject({
			title: "Read",
			color: "red",
		});
		const remaining = await api.tabs.get(tab1.id);
		const other = await api.tabs.get(tab2.id);
		expect(remaining.groupId).toBe(-1);
		expect(other.groupId).toBe(-1);
	});

	it("does not move mixed grouped and ungrouped tabs during group creation", async () => {
		const { api, window, tab3 } = simpleWindow();
		const moved: number[] = [];
		api.tabs.onMoved.addListener((tabId) => {
			moved.push(tabId);
		});
		const snapshot = await takeNativeSnapshot(api, window.id);
		let tree = hydrateTreeFromNative("w1", snapshot).tree;
		const group = createGroup(tree, { id: "g1", title: "Read" });
		tree = group.tree;
		const tab3Node = findTabByTabId(tree, tab3.id);
		if (!tab3Node) throw new Error("missing tab");
		tree = moveNodeToParent(tree, tab3Node.id, "g1", 0);
		await syncWindowToNative(api, tree, window.id, syncOptions());
		expect(moved).toEqual([]);
	});

	it("reorders tabs inside a native group", async () => {
		const { api, window, tab1, tab2, tab3 } = simpleWindow();
		const snapshot = await takeNativeSnapshot(api, window.id);
		const hydrated = hydrateTreeFromNative("w1", snapshot).tree;
		const alpha = findTabByTabId(hydrated, tab1.id);
		const beta = findTabByTabId(hydrated, tab2.id);
		const gamma = findTabByTabId(hydrated, tab3.id);
		if (!alpha || !beta || !gamma) throw new Error("missing tabs");
		const grouped = groupTabs(hydrated, [alpha.id, beta.id], {
			title: "Work",
		});
		let tree = await syncAndReconcile(api, window.id, grouped.tree);
		const group = Object.values(tree.nodes).find(
			(node) => node.kind === "group" && node.title === "Work",
		);
		if (!group || group.kind !== "group") throw new Error("missing group");
		expect(group.children).toEqual([alpha.id, beta.id]);

		tree = await syncAndReconcile(
			api,
			window.id,
			moveNode(tree, {
				nodeId: gamma.id,
				targetId: group.id,
				position: "into",
			}),
		);
		expect((tree.nodes[group.id] as typeof group).children).toEqual([
			alpha.id,
			beta.id,
			gamma.id,
		]);

		tree = await syncAndReconcile(
			api,
			window.id,
			moveNode(tree, {
				nodeId: gamma.id,
				targetId: alpha.id,
				position: "before",
			}),
		);
		expect((tree.nodes[group.id] as typeof group).children).toEqual([
			gamma.id,
			alpha.id,
			beta.id,
		]);
		const ordered = await api.tabs.query({ windowId: window.id });
		expect(ordered.map((tab) => tab.id)).toEqual([
			tab3.id,
			tab1.id,
			tab2.id,
		]);
	});

	it("reorders top-level groups without absorbing root tabs", async () => {
		const { api, window, tab1, tab2, tab3 } = simpleWindow();
		const snapshot = await takeNativeSnapshot(api, window.id);
		const hydrated = hydrateTreeFromNative("w1", snapshot).tree;
		const alpha = findTabByTabId(hydrated, tab1.id);
		const beta = findTabByTabId(hydrated, tab2.id);
		if (!alpha || !beta) throw new Error("missing tabs");
		const grouped = groupTabs(hydrated, [alpha.id, beta.id], {
			title: "Work",
		});
		const group = grouped.group;
		let tree = await syncAndReconcile(api, window.id, grouped.tree);
		const gamma = findTabByTabId(tree, tab3.id);
		if (!gamma) throw new Error("missing gamma");
		expect(tree.root).toEqual([gamma.id, group.id]);

		const beforeGamma = moveNode(tree, {
			nodeId: group.id,
			targetId: gamma.id,
			position: "before",
		});
		tree = await syncAndReconcile(api, window.id, beforeGamma);
		expect(tree.root[0]).toBe(group.id);
		expect(
			(await api.tabs.query({ windowId: window.id })).map(
				(tab) => tab.id,
			),
		).toEqual([tab1.id, tab2.id, tab3.id]);

		const afterGamma = moveNode(tree, {
			nodeId: group.id,
			targetId: gamma.id,
			position: "after",
		});
		tree = await syncAndReconcile(api, window.id, afterGamma);
		expect(tree.root[1]).toBe(group.id);
		const nativeTabs = await api.tabs.query({ windowId: window.id });
		expect(nativeTabs.map((tab) => tab.id)).toEqual([
			tab3.id,
			tab1.id,
			tab2.id,
		]);
		expect(nativeTabs.map((tab) => tab.groupId)).toEqual([
			-1,
			nativeTabs[1].groupId,
			nativeTabs[1].groupId,
		]);
	});

	it("keeps the quick search tab in place while normal tabs reorder", async () => {
		const { api, window, tab1, tab2, tab3 } = simpleWindow();
		const search = api.addTab({
			windowId: window.id,
			url: api.runtime.getURL("search.html"),
		});
		await api.tabs.move(search.id, { index: 1, windowId: window.id });
		await api.tabs.move(tab3.id, { index: 0, windowId: window.id });
		const snapshot = await takeNativeSnapshot(api, window.id);
		const tree = hydrateTreeFromNative("w1", {
			...snapshot,
			tabs: snapshot.tabs.filter((tab) => tab.id !== search.id),
		}).tree;

		const before = (await api.tabs.query({ windowId: window.id }))
			.sort((a, b) => a.index - b.index)
			.map((tab) => tab.id);
		expect(before).toEqual([tab3.id, tab1.id, search.id, tab2.id]);

		await syncWindowToNative(api, tree, window.id, syncOptions());

		const after = (await api.tabs.query({ windowId: window.id }))
			.sort((a, b) => a.index - b.index)
			.map((tab) => tab.id);
		expect(after).toEqual(before);
		expect((await api.tabs.get(search.id)).index).toBe(2);
		expect(after.filter((tabId) => tabId === search.id)).toHaveLength(1);
	});

	it("keeps group parking and normal order with the quick search tab present", async () => {
		const { api, window, tab1, tab2, tab3 } = simpleWindow();
		const group = api.addGroup({ windowId: window.id, title: "Work" });
		api.assignTabToGroup(tab1.id, group.id);
		api.assignTabToGroup(tab2.id, group.id);
		const search = api.addTab({
			windowId: window.id,
			url: api.runtime.getURL("search.html"),
		});
		await api.tabs.move(search.id, { index: 0, windowId: window.id });

		const snapshot = await takeNativeSnapshot(api, window.id);
		let tree = hydrateTreeFromNative("w1", {
			...snapshot,
			tabs: snapshot.tabs.filter((tab) => tab.id !== search.id),
		}).tree;
		const gamma = findTabByTabId(tree, tab3.id);
		if (!gamma) throw new Error("missing gamma");
		tree = moveNodeToParent(tree, gamma.id, null, 0);

		await syncWindowToNative(api, tree, window.id, syncOptions());

		const after = (await api.tabs.query({ windowId: window.id })).sort(
			(a, b) => a.index - b.index,
		);
		expect(after.map((tab) => tab.id)).toEqual([
			search.id,
			tab3.id,
			tab1.id,
			tab2.id,
		]);
		expect(after[0].groupId).toBe(-1);
		expect(after[1].groupId).toBe(-1);
		expect(after[2].groupId).toBe(group.id);
		expect(after[3].groupId).toBe(group.id);
	});

	it("updates native group title, color, and collapse", async () => {
		const { api, window, tab1 } = simpleWindow();
		const group = api.addGroup({
			windowId: window.id,
			title: "Before",
			color: "blue",
		});
		api.assignTabToGroup(tab1.id, group.id);
		const snapshot = await takeNativeSnapshot(api, window.id);
		let tree = hydrateTreeFromNative("w1", snapshot).tree;
		const groupNode = findTabByTabId(tree, tab1.id);
		expect(groupNode).toBeDefined();
		const treeGroup = Object.values(tree.nodes).find(
			(node) => node.kind === "group",
		);
		if (!treeGroup) throw new Error("missing group");
		tree.nodes[treeGroup.id] = {
			...treeGroup,
			title: "After",
			color: "green",
			collapsed: true,
		};
		const result = await syncWindowToNative(
			api,
			tree,
			window.id,
			syncOptions(),
		);
		expect(result.plan.updateGroups).toHaveLength(1);
		expect(await api.tabGroups.get(group.id)).toMatchObject({
			title: "After",
			color: "green",
			collapsed: true,
		});
	});

	it("ungroups tabs when a group becomes detached", async () => {
		const { api, window, tab1, tab2 } = simpleWindow();
		const group = api.addGroup({ windowId: window.id, title: "Work" });
		api.assignTabToGroup(tab1.id, group.id);
		api.assignTabToGroup(tab2.id, group.id);
		const snapshot = await takeNativeSnapshot(api, window.id);
		const hydrated = hydrateTreeFromNative("w1", snapshot).tree;
		const treeGroup = Object.values(hydrated.nodes).find(
			(node) => node.kind === "group",
		);
		if (!treeGroup) throw new Error("missing group");
		const detachedTree = {
			...hydrated,
			nodes: {
				...hydrated.nodes,
				[treeGroup.id]: {
					...treeGroup,
					detached: true,
					nativeGroupId: null,
				},
			},
			nativeGroupMap: {},
		};
		const result = await syncWindowToNative(
			api,
			detachedTree,
			window.id,
			syncOptions(),
		);
		expect(result.plan.obsoleteNativeGroupIds).toEqual([group.id]);
		expect((await api.tabs.get(tab1.id)).groupId).toBe(-1);
		expect((await api.tabs.get(tab2.id)).groupId).toBe(-1);
	});

	it("lets a reconcile adopt a group that sync just created", async () => {
		const { api, window, tab3 } = simpleWindow();
		const snapshot = await takeNativeSnapshot(api, window.id);
		let tree = hydrateTreeFromNative("w1", snapshot).tree;
		const group = createGroup(tree, {
			id: "g1",
			title: "Read",
			color: "red",
		});
		tree = group.tree;
		const tab3Node = findTabByTabId(tree, tab3.id);
		if (!tab3Node) throw new Error("missing tab");
		tree = moveNodeToParent(tree, tab3Node.id, "g1", 0);

		const result = await syncWindowToNative(
			api,
			tree,
			window.id,
			syncOptions(),
		);
		const reconciled = reconcileTree(tree, result.snapshot);
		expect(reconciled.tree.nodes.g1).toMatchObject({
			nativeGroupId: result.applied.createdGroups[0].nativeGroupId,
			detached: false,
		});
	});

	it("does not project pinned tabs into groups", async () => {
		const api = new FakeBrowser();
		const window = api.addWindow({ id: 1 });
		const pinned = api.addTab({
			windowId: window.id,
			title: "Pinned",
			pinned: true,
		});
		const normal = api.addTab({ windowId: window.id, title: "Normal" });
		const snapshot = await takeNativeSnapshot(api, window.id);
		let tree = hydrateTreeFromNative("w1", snapshot).tree;
		const group = createGroup(tree, { id: "g1", title: "Work" });
		tree = group.tree;
		const normalNode = findTabByTabId(tree, normal.id);
		if (!normalNode) throw new Error("missing normal tab");
		tree = moveNodeToParent(tree, normalNode.id, "g1", 0);
		const plan = diffProjection(tree, snapshot);
		expect(plan.createGroups[0]?.tabIds ?? []).not.toContain(pinned.id);
		expect(plan.createGroups[0]?.tabIds).toEqual([normal.id]);
		expect(plan.ungroupTabIds).not.toContain(pinned.id);
		expect(plan.desiredOrder[0]).toBe(pinned.id);
		void normal;
	});
});
