import { describe, expect, it } from "vitest";
import {
	diffProjection,
	getProjectedGroups,
	projectWindow,
} from "@/core/projection";
import {
	moveNodeToParent,
	renameGroup,
	setGroupCollapsed,
	setGroupColor,
} from "@/core/tree";
import {
	nativeGroup,
	nativeTab,
	snapshot,
	emptyTree,
	withGroup,
	withTab,
} from "./helpers";

function buildProjectionTree() {
	const g1 = withGroup(emptyTree(), {
		id: "g1",
		title: "Work",
		nativeGroupId: 10,
	});
	const g2 = withGroup(g1.tree, {
		id: "g2",
		title: "Research",
		parentId: "g1",
	});
	const t1 = withTab(g2.tree, {
		id: "t1",
		tabId: 101,
		parentId: "g2",
	});
	const t2 = withTab(t1.tree, {
		id: "t2",
		tabId: 102,
		parentId: "g1",
	});
	const t3 = withTab(t2.tree, {
		id: "t3",
		tabId: 103,
	});
	const pinned = withTab(t3.tree, {
		id: "p0",
		tabId: 100,
		pinned: true,
	});
	return pinned.tree;
}

describe("projectWindow", () => {
	it("projects top-level groups and includes nested tabs", () => {
		const projection = projectWindow(buildProjectionTree());
		expect(projection.groups).toHaveLength(1);
		expect(projection.groups[0]).toMatchObject({
			treeGroupId: "g1",
			nativeGroupId: 10,
			title: "Work",
			tabIds: [101, 102],
		});
		expect(projection.rootTabIds).toEqual([103]);
		expect(projection.desiredOrder).toEqual([100, 101, 102, 103]);
	});

	it("skips empty top-level groups", () => {
		const tree = withGroup(emptyTree(), {
			id: "g1",
			title: "Empty",
			nativeGroupId: 10,
		}).tree;
		expect(projectWindow(tree).groups).toEqual([]);
	});

	it("treats detached top-level groups as ungrouped", () => {
		const root = withGroup(emptyTree(), {
			id: "g1",
			title: "Detached",
			nativeGroupId: 10,
		});
		const tab = withTab(root.tree, {
			id: "t1",
			tabId: 101,
			parentId: "g1",
		});
		const tree = {
			...tab.tree,
			nodes: {
				...tab.tree.nodes,
				g1: { ...tab.tree.nodes.g1, detached: true },
			},
		};
		const projection = projectWindow(tree);
		expect(projection.groups).toEqual([]);
		expect(projection.rootTabIds).toEqual([101]);
		expect(projection.desiredOrder).toEqual([101]);
	});

	it("supports getProjectedGroups", () => {
		expect(getProjectedGroups(buildProjectionTree())).toHaveLength(1);
	});
});

describe("diffProjection", () => {
	const nativeSnapshot = snapshot(
		[
			nativeTab(100, { index: 0, pinned: true }),
			nativeTab(101, { index: 1, groupId: 10, title: "Docs" }),
			nativeTab(102, { index: 2, groupId: 10, title: "Papers" }),
			nativeTab(103, { index: 3 }),
		],
		[nativeGroup(10, { title: "Work", color: "blue" })],
	);

	it("is empty when the tree already matches native state", () => {
		const plan = diffProjection(buildProjectionTree(), nativeSnapshot);
		expect(plan.createGroups).toEqual([]);
		expect(plan.updateGroups).toEqual([]);
		expect(plan.addTabsToGroup).toEqual([]);
		expect(plan.ungroupTabIds).toEqual([]);
		expect(plan.obsoleteNativeGroupIds).toEqual([]);
		expect(plan.desiredOrder).toEqual([100, 101, 102, 103]);
	});

	it("updates group metadata", () => {
		let tree = buildProjectionTree();
		tree = renameGroup(tree, "g1", "Deep Work");
		tree = setGroupCollapsed(tree, "g1", true);
		const plan = diffProjection(tree, nativeSnapshot);
		expect(plan.updateGroups).toEqual([
			{
				nativeGroupId: 10,
				title: "Deep Work",
				collapsed: true,
			},
		]);
	});

	it("skips updates for disabled sync options", () => {
		let tree = buildProjectionTree();
		tree = renameGroup(tree, "g1", "Deep Work");
		tree = setGroupCollapsed(tree, "g1", true);
		const plan = diffProjection(tree, nativeSnapshot, {
			syncNativeTitles: false,
			syncNativeCollapse: false,
		});
		expect(plan.updateGroups).toEqual([]);
	});

	it("includes only enabled fields that differ from native", () => {
		let tree = buildProjectionTree();
		tree = renameGroup(tree, "g1", "Deep Work");
		tree = setGroupColor(tree, "g1", "green");
		const plan = diffProjection(tree, nativeSnapshot, {
			syncNativeTitles: false,
		});
		expect(plan.updateGroups).toEqual([
			{
				nativeGroupId: 10,
				color: "green",
			},
		]);
	});

	it("adds moved tabs to the native group", () => {
		const tree = moveNodeToParent(buildProjectionTree(), "t3", "g1", 2);
		const plan = diffProjection(tree, nativeSnapshot);
		expect(plan.addTabsToGroup).toEqual([
			{ treeGroupId: "g1", nativeGroupId: 10, tabIds: [103] },
		]);
		expect(plan.ungroupTabIds).toEqual([]);
	});

	it("ungroups tabs that are at the root in AC-GroupTree", () => {
		const tree = moveNodeToParent(buildProjectionTree(), "t2", null, 4);
		const plan = diffProjection(tree, nativeSnapshot);
		expect(plan.ungroupTabIds).toEqual([102]);
	});

	it("creates a native group for a new virtual group", () => {
		const g = withGroup(emptyTree(), { id: "g1", title: "Work" });
		const t = withTab(g.tree, { id: "t1", tabId: 101, parentId: "g1" });
		const plan = diffProjection(t.tree, snapshot([nativeTab(101)]));
		expect(plan.createGroups).toEqual([
			{
				treeGroupId: "g1",
				nativeGroupId: null,
				title: "Work",
				color: "blue",
				collapsed: false,
				tabIds: [101],
			},
		]);
		expect(plan.addTabsToGroup).toEqual([]);
	});

	it("marks native groups obsolete when their AC-GroupTree group is detached", () => {
		const root = withGroup(emptyTree(), {
			id: "g1",
			title: "Work",
			nativeGroupId: 10,
		});
		const t = withTab(root.tree, { id: "t1", tabId: 101, parentId: "g1" });
		const tree = {
			...t.tree,
			nodes: {
				...t.tree.nodes,
				g1: { ...t.tree.nodes.g1, detached: true },
			},
		};
		const plan = diffProjection(tree, nativeSnapshot);
		expect(plan.obsoleteNativeGroupIds).toEqual([10]);
		expect(plan.ungroupTabIds).toEqual([101]);
		expect(plan.createGroups).toEqual([]);
	});
});
