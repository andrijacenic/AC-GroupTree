import { describe, expect, it } from "vitest";
import { InvalidTargetError } from "@/core/errors";
import { validateTree } from "@/core/invariants";
import { updateTabRuntime, updateTabRuntimeById } from "@/core/tree";
import type { TabNode, WindowTree } from "@/core/types";
import { emptyTree, withGroup, withTab } from "./helpers";

function tabAt(tree: WindowTree, nodeId: string): TabNode {
	const node = tree.nodes[nodeId];
	if (!node || node.kind !== "tab") throw new Error(`Missing tab ${nodeId}`);
	return node;
}

function expectRejectedUnchanged(tree: WindowTree, action: () => void): void {
	const before = structuredClone(tree);
	expect(action).toThrow();
	expect(tree).toEqual(before);
	expect(validateTree(tree)).toEqual([]);
}

function expectRejectedTreeUnchanged(
	tree: WindowTree,
	action: () => void,
): void {
	const before = structuredClone(tree);
	expect(action).toThrow(InvalidTargetError);
	expect(tree).toEqual(before);
}

describe("updateTabRuntime", () => {
	it("documents pinning a grouped tab by detaching it to the root level", () => {
		const grouped = withGroup(emptyTree(), { id: "g1", title: "Work" });
		const tree = withTab(grouped.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g1",
		}).tree;

		const updated = updateTabRuntime(tree, 1, { pinned: true });

		expect(tabAt(updated, "t1")).toMatchObject({
			pinned: true,
			parentId: null,
		});
		expect(updated.root).toContain("t1");
		expect(validateTree(updated)).toEqual([]);
	});

	it("documents pinning a split pair by detaching the tab and clearing the pair", () => {
		let tree = withGroup(emptyTree(), { id: "g1", title: "Work" }).tree;
		tree = withTab(tree, {
			id: "a",
			tabId: 1,
			parentId: "g1",
			splitViewId: 7,
		}).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 2,
			parentId: "g1",
			splitViewId: 7,
		}).tree;

		const updated = updateTabRuntime(tree, 1, { pinned: true });

		expect(tabAt(updated, "a")).toMatchObject({
			pinned: true,
			parentId: null,
			splitViewId: null,
		});
		expect(tabAt(updated, "b")).toMatchObject({
			parentId: "g1",
			splitViewId: null,
		});
		expect(validateTree(updated)).toEqual([]);
	});

	it("rejects a split view whose only tab has no partner", () => {
		const tree = withTab(emptyTree(), { id: "t1", tabId: 1 }).tree;

		expectRejectedUnchanged(tree, () =>
			updateTabRuntime(tree, 1, { splitViewId: 9 }),
		);
	});

	it("rejects a split view that points at the tab itself", () => {
		const tree = withTab(emptyTree(), { id: "t1", tabId: 1 }).tree;

		expectRejectedUnchanged(tree, () =>
			updateTabRuntime(tree, 1, { splitViewId: 1 }),
		);
	});

	it("rejects assigning a split view to a pinned tab", () => {
		const tree = withTab(emptyTree(), {
			id: "t1",
			tabId: 1,
			pinned: true,
		}).tree;

		expectRejectedUnchanged(tree, () =>
			updateTabRuntime(tree, 1, { splitViewId: 9 }),
		);
	});

	it("rejects the same split id on tabs in different windows", () => {
		const first = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
		}).tree;
		const second = withTab(emptyTree("w2", 2), {
			id: "t2",
			tabId: 2,
		}).tree;

		expectRejectedUnchanged(first, () =>
			updateTabRuntime(first, 1, { splitViewId: 9 }),
		);
		expectRejectedUnchanged(second, () =>
			updateTabRuntime(second, 2, { splitViewId: 9 }),
		);
	});

	it("rejects a partner tab owned by another window in the same tree", () => {
		let tree = withTab(emptyTree("w1", 1), {
			id: "a",
			tabId: 1,
			splitViewId: 9,
		}).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 2,
			splitViewId: 9,
		}).tree;
		const foreign = {
			...tree,
			nodes: {
				...tree.nodes,
				b: { ...tabAt(tree, "b"), windowKey: "w2" },
			},
		};

		expectRejectedTreeUnchanged(foreign, () =>
			updateTabRuntime(foreign, 1, { splitViewId: 9 }),
		);
	});

	it("rejects a split pair whose partner is in a different parent", () => {
		let tree = withGroup(emptyTree(), { id: "g1", title: "One" }).tree;
		tree = withTab(tree, {
			id: "a",
			tabId: 1,
			parentId: "g1",
			splitViewId: 9,
		}).tree;
		tree = withGroup(tree, { id: "g2", title: "Two" }).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 2,
			parentId: "g2",
			splitViewId: 9,
		}).tree;

		expectRejectedTreeUnchanged(tree, () =>
			updateTabRuntime(tree, 1, { splitViewId: 9 }),
		);
	});

	it("rejects a split pair whose partner is not adjacent", () => {
		let tree = withTab(emptyTree(), {
			id: "a",
			tabId: 1,
			splitViewId: 9,
		}).tree;
		tree = withTab(tree, { id: "middle", tabId: 3 }).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 2,
			splitViewId: 9,
		}).tree;

		expectRejectedTreeUnchanged(tree, () =>
			updateTabRuntime(tree, 1, { splitViewId: 9 }),
		);
	});

	it("accepts a valid split pair", () => {
		let tree = withTab(emptyTree(), {
			id: "a",
			tabId: 1,
			splitViewId: 5,
		}).tree;
		tree = withTab(tree, { id: "b", tabId: 2 }).tree;

		const updated = updateTabRuntime(tree, 2, { splitViewId: 5 });

		expect(tabAt(updated, "a").splitViewId).toBe(5);
		expect(tabAt(updated, "b").splitViewId).toBe(5);
		expect(validateTree(updated)).toEqual([]);
	});

	it("clears both tabs when one side of a split pair is cleared", () => {
		let tree = withTab(emptyTree(), {
			id: "a",
			tabId: 1,
			splitViewId: 5,
		}).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 2,
			splitViewId: 5,
		}).tree;

		const updated = updateTabRuntime(tree, 1, { splitViewId: null });

		expect(tabAt(updated, "a").splitViewId).toBeNull();
		expect(tabAt(updated, "b").splitViewId).toBeNull();
		expect(validateTree(updated)).toEqual([]);
	});

	it("keeps pin and mute updates on an ungrouped tab", () => {
		const tree = withTab(emptyTree(), { id: "t1", tabId: 1 }).tree;

		const pinned = updateTabRuntime(tree, 1, { pinned: true });
		const muted = updateTabRuntime(pinned, 1, { muted: true });

		expect(tabAt(muted, "t1")).toMatchObject({
			pinned: true,
			muted: true,
			parentId: null,
			splitViewId: null,
		});
		expect(validateTree(muted)).toEqual([]);
	});

	it("applies the same safety rules through updateTabRuntimeById", () => {
		const grouped = withGroup(emptyTree(), { id: "g1", title: "Work" });
		const tree = withTab(grouped.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g1",
		}).tree;

		const pinned = updateTabRuntimeById(tree, "t1", { pinned: true });
		expect(tabAt(pinned, "t1").parentId).toBeNull();
		expect(validateTree(pinned)).toEqual([]);
		expectRejectedUnchanged(pinned, () =>
			updateTabRuntimeById(pinned, "t1", { splitViewId: 9 }),
		);
	});
});
