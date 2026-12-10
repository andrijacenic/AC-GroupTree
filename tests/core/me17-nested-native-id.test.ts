import { describe, expect, it } from "vitest";
import { DEFAULT_RECONCILE_OPTIONS, reconcileTree } from "@/core/native";
import { validateTree } from "@/core/invariants";
import { isGroup } from "@/core/types";
import {
	emptyTree,
	nativeGroup,
	nativeTab,
	snapshot,
	withGroup,
	withTab,
} from "./helpers";

function topLevelGroupsWithNativeId(
	tree: ReturnType<typeof emptyTree>,
	nativeGroupId: number,
) {
	return Object.values(tree.nodes).filter(
		(node) =>
			isGroup(node) &&
			node.nativeGroupId === nativeGroupId &&
			node.parentId === null,
	);
}

function nestedStaleGroupTree() {
	const top = withGroup(emptyTree(), {
		id: "g1",
		title: "Top",
		nativeGroupId: 20,
	});
	const nested = withGroup(top.tree, {
		id: "g2",
		title: "Nested",
		parentId: "g1",
		nativeGroupId: 10,
	});
	const withTabs = withTab(nested.tree, {
		id: "t1",
		tabId: 1,
		parentId: "g2",
		title: "Tab 1",
		url: "https://example.com/1",
	}).tree;
	const tree = withTab(withTabs, {
		id: "t2",
		tabId: 2,
		parentId: "g1",
		title: "Tab 2",
		url: "https://example.com/2",
	}).tree;
	return tree;
}

function nestedStaleGroupSnapshot() {
	return snapshot(
		[nativeTab(1, { groupId: 10 }), nativeTab(2, { groupId: 20 })],
		[
			nativeGroup(10, { title: "Nested" }),
			nativeGroup(20, { title: "Top" }),
		],
	);
}

describe("ME-17 nested group with a stale native id", () => {
	it("virtualizes the nested group on the first reconcile without moving tabs", () => {
		const result = reconcileTree(
			nestedStaleGroupTree(),
			nestedStaleGroupSnapshot(),
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(result.changed).toBe(true);
		expect(result.tree.nodes.g2).toMatchObject({
			parentId: "g1",
			nativeGroupId: null,
			detached: true,
		});
		expect(result.tree.nodes.t1?.parentId).toBe("g2");
		expect(result.tree.nodes.t2?.parentId).toBe("g1");
		expect(result.tree.nativeGroupMap[10]).toBeUndefined();
		expect(result.tree.nativeGroupMap[20]).toBe("g1");
		expect(topLevelGroupsWithNativeId(result.tree, 10)).toEqual([]);
		expect(validateTree(result.tree)).toEqual([]);
	});

	it("is idempotent and does not create a duplicate top-level group", () => {
		const first = reconcileTree(
			nestedStaleGroupTree(),
			nestedStaleGroupSnapshot(),
			DEFAULT_RECONCILE_OPTIONS,
		).tree;
		const second = reconcileTree(
			first,
			nestedStaleGroupSnapshot(),
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(second.changed).toBe(false);
		expect(second.tree.root).toEqual(first.root);
		expect(second.tree.nodes.t1?.parentId).toBe("g2");
		expect(second.tree.nodes.g2).toMatchObject({ parentId: "g1" });
		expect(second.tree.nativeGroupMap[10]).toBeUndefined();
		expect(topLevelGroupsWithNativeId(second.tree, 10)).toEqual([]);
		expect(validateTree(second.tree)).toEqual([]);
	});

	it("keeps sibling tabs nested in their original order", () => {
		const top = withGroup(emptyTree(), {
			id: "g1",
			title: "Top",
			nativeGroupId: 20,
		});
		const nested = withGroup(top.tree, {
			id: "g2",
			title: "Nested",
			parentId: "g1",
			nativeGroupId: 10,
		});
		const withTabs = withTab(nested.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g2",
			title: "Tab 1",
			url: "https://example.com/1",
		}).tree;
		const withSibling = withTab(withTabs, {
			id: "t3",
			tabId: 3,
			parentId: "g2",
			title: "Tab 3",
			url: "https://example.com/3",
		}).tree;
		const tree = withTab(withSibling, {
			id: "t2",
			tabId: 2,
			parentId: "g1",
			title: "Tab 2",
			url: "https://example.com/2",
		}).tree;
		const native = snapshot(
			[
				nativeTab(1, { groupId: 10 }),
				nativeTab(2, { groupId: 20 }),
				nativeTab(3, { groupId: 10 }),
			],
			[
				nativeGroup(10, { title: "Nested" }),
				nativeGroup(20, { title: "Top" }),
			],
		);

		reconcileTree(tree, native, DEFAULT_RECONCILE_OPTIONS);
		const second = reconcileTree(
			reconcileTree(tree, native, DEFAULT_RECONCILE_OPTIONS).tree,
			native,
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(second.changed).toBe(false);
		expect(second.tree.nodes.t1?.parentId).toBe("g2");
		expect(second.tree.nodes.t3?.parentId).toBe("g2");
		expect(second.tree.nodes.t2?.parentId).toBe("g1");
		const nestedGroup = second.tree.nodes.g2;
		if (!isGroup(nestedGroup)) throw new Error("missing nested group");
		expect(nestedGroup.children).toEqual(["t1", "t3"]);
		expect(validateTree(second.tree)).toEqual([]);
	});

	it("leaves a normal nested virtual group in place", () => {
		const top = withGroup(emptyTree(), {
			id: "g1",
			title: "Top",
			nativeGroupId: 20,
		});
		const nested = withGroup(top.tree, {
			id: "g2",
			title: "Nested",
			parentId: "g1",
		});
		const withTabs = withTab(nested.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g2",
			title: "Tab 1",
			url: "https://example.com/1",
		}).tree;
		const tree = withTab(withTabs, {
			id: "t2",
			tabId: 2,
			parentId: "g1",
			title: "Tab 2",
			url: "https://example.com/2",
		}).tree;
		const native = snapshot(
			[nativeTab(1, { groupId: 20 }), nativeTab(2, { groupId: 20 })],
			[nativeGroup(20, { title: "Top" })],
		);

		const second = reconcileTree(
			reconcileTree(tree, native, DEFAULT_RECONCILE_OPTIONS).tree,
			native,
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(second.changed).toBe(false);
		expect(second.tree.nodes.g2).toMatchObject({ parentId: "g1" });
		expect(second.tree.nodes.t1?.parentId).toBe("g2");
		expect(second.tree.nodes.t2?.parentId).toBe("g1");
		expect(validateTree(second.tree)).toEqual([]);
	});

	it("still adopts a top-level group with a matching native id", () => {
		const grouped = withGroup(emptyTree(), { id: "g1", title: "Work" });
		const withTabs = withTab(grouped.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g1",
			title: "Tab 1",
			url: "https://example.com/1",
		}).tree;
		const tree = withTab(withTabs, {
			id: "t2",
			tabId: 2,
			parentId: "g1",
			title: "Tab 2",
			url: "https://example.com/2",
		}).tree;
		const native = snapshot(
			[nativeTab(1, { groupId: 10 }), nativeTab(2, { groupId: 10 })],
			[nativeGroup(10, { title: "Work" })],
		);

		const first = reconcileTree(tree, native, DEFAULT_RECONCILE_OPTIONS);
		const second = reconcileTree(
			first.tree,
			native,
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(first.tree.nodes.g1).toMatchObject({ nativeGroupId: 10 });
		expect(first.tree.nativeGroupMap[10]).toBe("g1");
		expect(first.tree.root).toEqual(["g1"]);
		expect(second.changed).toBe(false);
		expect(second.tree.root).toEqual(["g1"]);
		expect(validateTree(second.tree)).toEqual([]);
	});

	it("does not disturb unrelated groups", () => {
		const top = withGroup(emptyTree(), {
			id: "g1",
			title: "Top",
			nativeGroupId: 20,
		});
		const nested = withGroup(top.tree, {
			id: "g2",
			title: "Nested",
			parentId: "g1",
			nativeGroupId: 10,
		});
		const withNestedTab = withTab(nested.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g2",
			title: "Tab 1",
			url: "https://example.com/1",
		}).tree;
		const withTopTab = withTab(withNestedTab, {
			id: "t2",
			tabId: 2,
			parentId: "g1",
			title: "Tab 2",
			url: "https://example.com/2",
		}).tree;
		const unrelated = withGroup(withTopTab, {
			id: "g3",
			title: "Unrelated",
		});
		const tree = withTab(unrelated.tree, {
			id: "t4",
			tabId: 4,
			parentId: "g3",
			title: "Tab 4",
			url: "https://example.com/4",
		}).tree;
		const native = snapshot(
			[
				nativeTab(1, { groupId: 10 }),
				nativeTab(2, { groupId: 20 }),
				nativeTab(4),
			],
			[
				nativeGroup(10, { title: "Nested" }),
				nativeGroup(20, { title: "Top" }),
			],
		);

		const second = reconcileTree(
			reconcileTree(tree, native, DEFAULT_RECONCILE_OPTIONS).tree,
			native,
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(second.changed).toBe(false);
		expect(second.tree.nodes.g3).toMatchObject({
			parentId: null,
			nativeGroupId: null,
			detached: false,
		});
		expect(second.tree.nodes.t4?.parentId).toBe("g3");
		expect(second.tree.root).toEqual(["g1", "g3"]);
		expect(validateTree(second.tree)).toEqual([]);
	});
});
