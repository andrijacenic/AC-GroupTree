import { describe, expect, it } from "vitest";
import {
	clearNativeGroupBindings,
	DEFAULT_RECONCILE_OPTIONS,
	hydrateTreeFromNative,
	reconcileTree,
} from "@/core/native";
import {
	createGroup,
	findTabByTabId,
	getChildren,
	indexOfNode,
	moveNodeToParent,
	setNativeGroupId,
	touchNode,
} from "@/core/tree";
import { diffProjection } from "@/core/projection";
import {
	createInitialState,
	deserializeState,
	serializeState,
} from "@/core/persistence";
import { isGroup } from "@/core/types";
import type { GroupNode, WindowTree } from "@/core/types";
import {
	nativeGroup,
	nativeTab,
	snapshot,
	emptyTree,
	withGroup,
	withTab,
} from "./helpers";

function groupByNativeId(tree: WindowTree, nativeId: number): GroupNode {
	const group = Object.values(tree.nodes).find(
		(node): node is GroupNode =>
			isGroup(node) && node.nativeGroupId === nativeId,
	);
	if (!group) throw new Error(`No group for native id ${nativeId}`);
	return group;
}

function tabNodeId(tree: WindowTree, tabId: number): string {
	const tab = findTabByTabId(tree, tabId);
	if (!tab) throw new Error(`No tab for native id ${tabId}`);
	return tab.id;
}

describe("hydrateTreeFromNative", () => {
	it("builds a tree from native tabs and groups", () => {
		const native = snapshot(
			[
				nativeTab(1, { index: 0, pinned: true, title: "Pinned" }),
				nativeTab(2, { index: 1, groupId: 10, title: "Docs" }),
				nativeTab(3, { index: 2, groupId: 10, title: "Papers" }),
				nativeTab(4, { index: 3, title: "Loose" }),
			],
			[
				nativeGroup(10, {
					title: "Work",
					color: "green",
					collapsed: true,
				}),
			],
		);
		const result = hydrateTreeFromNative("w1", native);
		expect(result.changed).toBe(true);
		expect(result.tree.root).toHaveLength(3);
		const group = groupByNativeId(result.tree, 10);
		expect(group.title).toBe("Work");
		expect(group.color).toBe("green");
		expect(group.collapsed).toBe(true);
		expect(group.children.map((id) => result.tree.nodes[id].kind)).toEqual([
			"tab",
			"tab",
		]);
		const pinned = findTabByTabId(result.tree, 1);
		expect(pinned?.parentId).toBeNull();
		expect(pinned?.pinned).toBe(true);
		expect(result.tree.root[0]).toBe(pinned?.id);
	});

	it("forces pinned tabs out of native groups", () => {
		const native = snapshot(
			[
				nativeTab(1, { index: 0, pinned: true, groupId: 10 }),
				nativeTab(2, { index: 1, groupId: 10 }),
			],
			[nativeGroup(10)],
		);
		const result = hydrateTreeFromNative("w1", native);
		const pinned = findTabByTabId(result.tree, 1);
		const group = groupByNativeId(result.tree, 10);
		expect(pinned?.parentId).toBeNull();
		expect(group.children).toHaveLength(1);
		expect(findTabByTabId(result.tree, 2)?.parentId).toBe(group.id);
	});

	it("uses a fallback title for untitled native groups", () => {
		const native = snapshot(
			[nativeTab(1, { index: 0, groupId: 10 })],
			[nativeGroup(10, { title: "   " })],
		);
		const result = hydrateTreeFromNative("w1", native);
		expect(groupByNativeId(result.tree, 10).title).toBe("Group");
	});

	it("preserves split-view pairs", () => {
		const native = snapshot([
			nativeTab(1, { index: 0, splitViewId: 7 }),
			nativeTab(2, { index: 1, splitViewId: 7 }),
			nativeTab(3, { index: 2 }),
		]);
		const result = hydrateTreeFromNative("w1", native);
		const first = tabNodeId(result.tree, 1);
		const second = tabNodeId(result.tree, 2);
		expect(indexOfNode(result.tree, second)).toBe(
			indexOfNode(result.tree, first) + 1,
		);
	});
});

describe("reconcileTree", () => {
	it("adds new native tabs to their group", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10)],
			),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 10 }),
					nativeTab(2, { index: 1, groupId: 10 }),
				],
				[nativeGroup(10)],
			),
		);
		expect(result.changed).toBe(true);
		expect(result.addedTabIds).toHaveLength(1);
		const group = groupByNativeId(result.tree, 10);
		expect(getChildren(result.tree, group.id)).toHaveLength(2);
	});

	it("removes tabs that no longer exist", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot([nativeTab(1), nativeTab(2)]),
		);
		const result = reconcileTree(initial.tree, snapshot([nativeTab(1)]));
		expect(result.removedTabIds).toHaveLength(1);
		expect(findTabByTabId(result.tree, 2)).toBeUndefined();
	});

	it("syncs native group title, color, and collapse", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10, { title: "Before", color: "blue" })],
			),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[
					nativeGroup(10, {
						title: "After",
						color: "red",
						collapsed: true,
					}),
				],
			),
		);
		const group = groupByNativeId(result.tree, 10);
		expect(group.title).toBe("After");
		expect(group.color).toBe("red");
		expect(group.collapsed).toBe(true);
	});

	it("can leave native title and collapse untouched", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10, { title: "Before", color: "blue" })],
			),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[
					nativeGroup(10, {
						title: "After",
						color: "red",
						collapsed: true,
					}),
				],
			),
			{
				...DEFAULT_RECONCILE_OPTIONS,
				syncNativeTitles: false,
				syncNativeCollapse: false,
			},
		);
		const group = groupByNativeId(result.tree, 10);
		expect(group.title).toBe("Before");
		expect(group.color).toBe("red");
		expect(group.collapsed).toBe(false);
	});

	it("keeps nested AC-GroupTree structure when tabs stay in the same native group", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 10 }),
					nativeTab(2, { index: 1, groupId: 10 }),
				],
				[nativeGroup(10)],
			),
		);
		const parent = groupByNativeId(initial.tree, 10);
		const nested = createGroup(initial.tree, {
			id: "nested",
			title: "Nested",
			parentId: parent.id,
		});
		const childTabId = tabNodeId(nested.tree, 2);
		const nestedTree = moveNodeToParent(
			nested.tree,
			childTabId,
			"nested",
			0,
		);
		const result = reconcileTree(
			nestedTree,
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 10 }),
					nativeTab(2, { index: 1, groupId: 10 }),
				],
				[nativeGroup(10)],
			),
		);
		expect(findTabByTabId(result.tree, 2)?.parentId).toBe("nested");
		expect(groupByNativeId(result.tree, 10).children).toContain("nested");
	});

	it("preserves the position of an empty group", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot([nativeTab(1), nativeTab(2), nativeTab(3)]),
		);
		const empty = createGroup(initial.tree, {
			id: "empty",
			title: "Empty",
		});
		const moved = moveNodeToParent(empty.tree, "empty", null, 0);
		const result = reconcileTree(
			moved,
			snapshot([nativeTab(1), nativeTab(2), nativeTab(3)]),
		);
		expect(result.tree.root[0]).toBe("empty");
		expect(result.tree.root.slice(1)).toEqual([
			tabNodeId(result.tree, 1),
			tabNodeId(result.tree, 2),
			tabNodeId(result.tree, 3),
		]);
	});

	it("keeps an empty group between native groups when reordered", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 10 }),
					nativeTab(2, { index: 1, groupId: 10 }),
					nativeTab(3, { index: 2, groupId: 20 }),
				],
				[nativeGroup(10), nativeGroup(20)],
			),
		);
		const first = groupByNativeId(initial.tree, 10);
		const second = groupByNativeId(initial.tree, 20);
		const empty = createGroup(initial.tree, {
			id: "empty",
			title: "Empty",
		});
		const between = moveNodeToParent(
			empty.tree,
			"empty",
			null,
			indexOfNode(empty.tree, second.id),
		);
		const result = reconcileTree(
			between,
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 10 }),
					nativeTab(2, { index: 1, groupId: 10 }),
					nativeTab(3, { index: 2, groupId: 20 }),
				],
				[nativeGroup(10), nativeGroup(20)],
			),
		);
		expect(result.tree.root).toEqual([first.id, "empty", second.id]);
	});

	it("keeps pinned tabs ahead of an empty group", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot([
				nativeTab(1, { index: 0, pinned: true }),
				nativeTab(2, { index: 1 }),
			]),
		);
		const pinned = findTabByTabId(initial.tree, 1);
		if (!pinned) throw new Error("missing pinned tab");
		const empty = createGroup(initial.tree, {
			id: "empty",
			title: "Empty",
		});
		const moved = moveNodeToParent(empty.tree, "empty", null, 0);
		const result = reconcileTree(
			moved,
			snapshot([
				nativeTab(1, { index: 0, pinned: true }),
				nativeTab(2, { index: 1 }),
			]),
		);
		expect(result.tree.root[0]).toBe(pinned.id);
		expect(result.tree.root).toContain("empty");
	});

	it("moves a tab when it changes native groups", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 10 }),
					nativeTab(2, { index: 1, groupId: 10 }),
					nativeTab(3, { index: 2, groupId: 11 }),
				],
				[nativeGroup(10), nativeGroup(11)],
			),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 11 }),
					nativeTab(2, { index: 1, groupId: 10 }),
					nativeTab(3, { index: 2, groupId: 11 }),
				],
				[nativeGroup(10), nativeGroup(11)],
			),
		);
		expect(findTabByTabId(result.tree, 1)?.parentId).toBe(
			groupByNativeId(result.tree, 11).id,
		);
	});

	it("moves a natively ungrouped tab back to the root", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10)],
			),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot(
				[nativeTab(1, { index: 0, groupId: -1 })],
				[nativeGroup(10)],
			),
		);
		expect(findTabByTabId(result.tree, 1)?.parentId).toBeNull();
		expect(result.tree.root).toContain(tabNodeId(result.tree, 1));
	});

	it("keeps a group as virtual when its native group disappears", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10)],
			),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot([nativeTab(1, { index: 0, groupId: -1 })]),
		);
		const group = Object.values(result.tree.nodes).find(
			(node): node is GroupNode => isGroup(node),
		);
		expect(group).toBeDefined();
		expect(group?.nativeGroupId).toBeNull();
		expect(group?.detached).toBe(true);
		expect(group?.detachedBy).toBe("native-missing");
		expect(findTabByTabId(result.tree, 1)?.parentId).toBe(group?.id);
		expect(result.warnings.join(" ")).toContain("kept a virtual");
	});

	it("re-adopts an auto-detached group when its native group returns", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10, { title: "Work" })],
			),
		);
		const groupId = groupByNativeId(initial.tree, 10).id;
		const missing = reconcileTree(
			initial.tree,
			snapshot([nativeTab(1, { index: 0, groupId: -1 })]),
		);
		expect(missing.tree.nodes[groupId]).toMatchObject({
			nativeGroupId: null,
			detached: true,
			detachedBy: "native-missing",
		});

		const returnedNative = snapshot(
			[nativeTab(1, { index: 0, groupId: 10 })],
			[nativeGroup(10, { title: "Work" })],
		);
		const persisted = deserializeState(
			serializeState({
				...createInitialState(),
				windows: { w1: missing.tree },
			}),
		);
		const reloaded = persisted.windows.w1;
		expect(reloaded?.nodes[groupId]).toMatchObject({
			detachedBy: "native-missing",
		});
		if (!reloaded) throw new Error("Reloaded window is missing");
		const returned = reconcileTree(reloaded, returnedNative);
		const group = groupByNativeId(returned.tree, 10);
		expect(group.id).toBe(groupId);
		expect(group.detached).toBe(false);
		expect(group.detachedBy).toBeUndefined();
		expect(returned.tree.nativeGroupMap[10]).toBe(groupId);

		const plan = diffProjection(returned.tree, returnedNative);
		expect(plan.obsoleteNativeGroupIds).toEqual([]);
		expect(plan.ungroupTabIds).toEqual([]);
	});

	it("does not re-adopt a group the user detached", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10, { title: "Work" })],
			),
		);
		const userGroupId = groupByNativeId(initial.tree, 10).id;
		const tree = setNativeGroupId(initial.tree, userGroupId, null);
		touchNode(tree, userGroupId, (node) =>
			isGroup(node)
				? { ...node, detached: true, detachedBy: "user" }
				: node,
		);

		const returned = reconcileTree(
			tree,
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10, { title: "Work" })],
			),
		);
		expect(returned.tree.nodes[userGroupId]).toMatchObject({
			nativeGroupId: null,
			detached: true,
			detachedBy: "user",
		});
		expect(
			Object.values(returned.tree.nodes).some(
				(node) => isGroup(node) && node.nativeGroupId === 10,
			),
		).toBe(false);
		expect(returned.tree.nativeGroupMap[10]).toBeUndefined();
	});

	it("re-adopts an attached group when its native group ID changes", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10)],
			),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot(
				[nativeTab(1, { index: 0, groupId: 20 })],
				[nativeGroup(20)],
			),
		);
		const topGroups = Object.values(result.tree.nodes).filter(
			(node): node is GroupNode =>
				isGroup(node) && node.parentId === null,
		);
		expect(topGroups).toHaveLength(1);
		expect(topGroups[0]?.nativeGroupId).toBe(20);
		expect(topGroups[0]?.detached).toBe(false);
		expect(findTabByTabId(result.tree, 1)?.parentId).toBe(topGroups[0]?.id);
	});

	it("adopts a virtual group instead of creating a duplicate", () => {
		const g = withGroup(emptyTree(), { id: "g1", title: "Work" });
		const t = withTab(g.tree, { id: "t1", tabId: 101, parentId: "g1" });
		const result = reconcileTree(
			t.tree,
			snapshot(
				[nativeTab(101, { index: 0, groupId: 10 })],
				[nativeGroup(10, { title: "Work" })],
			),
		);
		expect(groupByNativeId(result.tree, 10).id).toBe("g1");
		expect(
			Object.values(result.tree.nodes).filter((node) => isGroup(node)),
		).toHaveLength(1);
	});

	it("creates a AC-GroupTree group for a new native group", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot([nativeTab(1), nativeTab(2)]),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 10 }),
					nativeTab(2, { index: 1 }),
				],
				[nativeGroup(10, { title: "New Group" })],
			),
		);
		const group = groupByNativeId(result.tree, 10);
		expect(group.title).toBe("New Group");
		expect(findTabByTabId(result.tree, 1)?.parentId).toBe(group.id);
		expect(findTabByTabId(result.tree, 2)?.parentId).toBeNull();
	});

	it("keeps split-view tabs adjacent", () => {
		const native = snapshot([
			nativeTab(1, { index: 0, splitViewId: 5 }),
			nativeTab(2, { index: 1, splitViewId: 5 }),
			nativeTab(3, { index: 2 }),
		]);
		const initial = hydrateTreeFromNative("w1", native);
		const second = tabNodeId(initial.tree, 2);
		const moved = moveNodeToParent(initial.tree, second, null, 3);
		const result = reconcileTree(moved, native);
		const firstNode = tabNodeId(result.tree, 1);
		const secondNode = tabNodeId(result.tree, 2);
		expect(indexOfNode(result.tree, secondNode)).toBe(
			indexOfNode(result.tree, firstNode) + 1,
		);
	});

	it("pulls pinned tabs out of groups", () => {
		const initial = hydrateTreeFromNative(
			"w1",
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10)],
			),
		);
		const result = reconcileTree(
			initial.tree,
			snapshot(
				[nativeTab(1, { index: 0, pinned: true, groupId: 10 })],
				[nativeGroup(10)],
			),
		);
		expect(findTabByTabId(result.tree, 1)?.parentId).toBeNull();
	});

	it("clears native identity on nested groups", () => {
		const root = withGroup(emptyTree(), {
			id: "root",
			title: "Root",
			nativeGroupId: 10,
		});
		const nested = withGroup(root.tree, {
			id: "nested",
			title: "Nested",
			parentId: "root",
			nativeGroupId: 11,
		});
		const result = reconcileTree(
			nested.tree,
			snapshot([], [nativeGroup(10), nativeGroup(11)]),
		);
		expect(result.tree.nodes.nested).toMatchObject({
			nativeGroupId: null,
			detached: true,
		});
		expect(result.tree.nativeGroupMap[10]).toBe("root");
		expect(result.tree.nativeGroupMap[11]).toBeUndefined();
	});
});

describe("clearNativeGroupBindings", () => {
	it("removes native group IDs and map entries without mutating the input", () => {
		const created = withGroup(emptyTree(), {
			id: "g1",
			title: "Work",
			nativeGroupId: 10,
		});

		const cleared = clearNativeGroupBindings(created.tree);

		expect(cleared).not.toBe(created.tree);
		expect(cleared.nodes.g1).toMatchObject({ nativeGroupId: null });
		expect(cleared.nativeGroupMap).toEqual({});
		expect(created.tree.nodes.g1).toMatchObject({ nativeGroupId: 10 });
		expect(created.tree.nativeGroupMap[10]).toBe("g1");
	});

	it("returns the same tree when no native group bindings exist", () => {
		const tree = withGroup(emptyTree(), { id: "g1", title: "Work" }).tree;

		expect(clearNativeGroupBindings(tree)).toBe(tree);
	});
});
