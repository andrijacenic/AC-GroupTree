import { describe, expect, it } from "vitest";
import {
	CycleError,
	InvalidTargetError,
	NodeNotFoundError,
} from "@/core/errors";
import { validateTree } from "@/core/invariants";
import { insertNode } from "@/core/tree";
import type { WindowTree } from "@/core/types";
import { emptyTree, withGroup, withTab } from "./helpers";

function expectRejectedUnchanged(
	tree: WindowTree,
	action: () => void,
	error?: new (...args: never[]) => Error,
): void {
	const before = structuredClone(tree);
	if (error) {
		expect(action).toThrow(error);
	} else {
		expect(action).toThrow();
	}
	expect(tree).toEqual(before);
}

describe("insertNode validation", () => {
	it("leaves the tree unchanged when the parent is missing", () => {
		const tree = withTab(emptyTree(), { id: "t1", tabId: 1 }).tree;

		expectRejectedUnchanged(
			tree,
			() => insertNode(tree, "t1", "missing", 0),
			NodeNotFoundError,
		);
		expect(tree.root).toEqual(["t1"]);
		expect(validateTree(tree)).toEqual([]);
	});

	it("leaves the tree unchanged when inserting a group under itself", () => {
		const top = withGroup(emptyTree(), { id: "g1", title: "Top" });
		const tree = withGroup(top.tree, {
			id: "g2",
			title: "Nested",
			parentId: "g1",
		}).tree;

		expectRejectedUnchanged(
			tree,
			() => insertNode(tree, "g2", "g2", 0),
			CycleError,
		);
		expect(tree.nodes.g2).toMatchObject({ parentId: "g1" });
	});

	it("leaves the tree unchanged when moving a group into its descendant", () => {
		const top = withGroup(emptyTree(), { id: "g1", title: "Top" });
		const child = withGroup(top.tree, {
			id: "g2",
			title: "Child",
			parentId: "g1",
		});
		const tree = withGroup(child.tree, {
			id: "g3",
			title: "Grandchild",
			parentId: "g2",
		}).tree;

		expectRejectedUnchanged(
			tree,
			() => insertNode(tree, "g1", "g3", 0),
			CycleError,
		);
		expect(tree.root).toEqual(["g1"]);
		expect(tree.nodes.g1).toMatchObject({ parentId: null });
	});

	it("leaves the tree unchanged for a cross-window parent", () => {
		const tree = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
		}).tree;
		const other = withGroup(emptyTree("w2", 2), {
			id: "g-other",
			title: "Other",
		});

		expectRejectedUnchanged(
			tree,
			() => insertNode(tree, "t1", "g-other", 0),
			NodeNotFoundError,
		);
		expect(tree.root).toEqual(["t1"]);
		expect(other.tree.nodes["g-other"]).toBeDefined();
	});

	it("rejects a parent owned by another window", () => {
		const tree = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
		}).tree;
		const group = withGroup(tree, { id: "g1", title: "Foreign" });
		const foreign: WindowTree = {
			...group.tree,
			nodes: {
				...group.tree.nodes,
				g1: { ...group.tree.nodes.g1, windowKey: "w2" },
			},
		};

		expectRejectedUnchanged(
			foreign,
			() => insertNode(foreign, "t1", "g1", 0),
			InvalidTargetError,
		);
	});

	it("leaves the tree unchanged when the node is missing", () => {
		const tree = withGroup(emptyTree(), { id: "g1", title: "Top" }).tree;

		expectRejectedUnchanged(
			tree,
			() => insertNode(tree, "missing", "g1", 0),
			NodeNotFoundError,
		);
	});

	it("preserves tags, children, split context, and native mapping on a valid move", () => {
		let tree = withGroup(emptyTree(), {
			id: "g1",
			title: "Work",
			tags: ["work"],
			nativeGroupId: 10,
		}).tree;
		tree = withGroup(tree, { id: "g2", title: "Nested" }).tree;
		tree = withTab(tree, {
			id: "t1",
			tabId: 1,
			parentId: "g1",
			tags: ["one"],
			splitViewId: 7,
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			parentId: "g1",
			splitViewId: 7,
		}).tree;

		insertNode(tree, "g1", "g2", 0);

		expect(tree.root).toEqual(["g2"]);
		expect(tree.nodes.g1).toMatchObject({
			parentId: "g2",
			tags: ["work"],
			children: ["t1", "t2"],
			nativeGroupId: 10,
		});
		expect(tree.nodes.t1).toMatchObject({
			parentId: "g1",
			tags: ["one"],
			splitViewId: 7,
		});
		expect(tree.nodes.t2).toMatchObject({
			parentId: "g1",
			splitViewId: 7,
		});
		expect(tree.nativeGroupMap).toEqual({ 10: "g1" });
		expect(validateTree(tree)).toEqual([]);
	});

	it("keeps a same-parent reposition valid", () => {
		let tree = emptyTree();
		for (const id of ["a", "b", "c"]) {
			tree = withTab(tree, {
				id,
				tabId: id.charCodeAt(0),
			}).tree;
		}

		insertNode(tree, "a", null, 3);

		expect(tree.root).toEqual(["b", "c", "a"]);
		expect(validateTree(tree)).toEqual([]);
	});

	it("clamps invalid indexes without corrupting the tree", () => {
		let tree = emptyTree();
		for (const id of ["a", "b", "c"]) {
			tree = withTab(tree, {
				id,
				tabId: id.charCodeAt(0),
			}).tree;
		}

		insertNode(tree, "b", null, Number.NaN);
		expect(tree.root).toEqual(["a", "c", "b"]);
		expect(validateTree(tree)).toEqual([]);

		insertNode(tree, "b", null, -1);
		expect(tree.root).toEqual(["b", "a", "c"]);
		expect(validateTree(tree)).toEqual([]);

		insertNode(tree, "b", null, Number.POSITIVE_INFINITY);
		expect(tree.root).toEqual(["a", "c", "b"]);
		expect(validateTree(tree)).toEqual([]);
	});

	it("leaves native map entries unchanged on rejected moves", () => {
		const top = withGroup(emptyTree(), {
			id: "g1",
			title: "Top",
			nativeGroupId: 10,
		});
		const tree = withGroup(top.tree, {
			id: "g2",
			title: "Child",
			parentId: "g1",
		}).tree;

		expectRejectedUnchanged(
			tree,
			() => insertNode(tree, "g1", "g2", 0),
			CycleError,
		);
		expect(tree.nativeGroupMap).toEqual({ 10: "g1" });
	});
});
