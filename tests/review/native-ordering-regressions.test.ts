import { describe, expect, it } from "vitest";
import { reconcileTree } from "@/core/native";
import { diffProjection, projectWindow } from "@/core/projection";
import { moveNodeToParent } from "@/core/tree";
import type { GroupNode, WindowTree } from "@/core/types";
import {
	emptyTree,
	nativeGroup,
	nativeTab,
	snapshot,
	withGroup,
	withTab,
} from "../core/helpers";

function mixedTree(): WindowTree {
	const g1 = withGroup(emptyTree("w1", 1), {
		id: "g1",
		title: "Work",
		nativeGroupId: 10,
	});
	const g2 = withGroup(g1.tree, {
		id: "g2",
		title: "Nested",
		parentId: "g1",
	});
	let tree = withTab(g2.tree, {
		id: "a",
		tabId: 101,
		title: "A",
		parentId: "g2",
	}).tree;
	tree = withTab(tree, {
		id: "b",
		tabId: 102,
		title: "B",
		parentId: "g1",
	}).tree;
	tree = withTab(tree, {
		id: "c",
		tabId: 103,
		title: "C",
		parentId: "g2",
	}).tree;
	return tree;
}

function mixedSnapshot() {
	return snapshot(
		[
			nativeTab(101, { index: 0, groupId: 10 }),
			nativeTab(102, { index: 1, groupId: 10 }),
			nativeTab(103, { index: 2, groupId: 10 }),
		],
		[nativeGroup(10, { title: "Work" })],
	);
}

describe("issue #6 native ordering regressions", () => {
	it("ME-15: a flat tab between nested tabs is not moved back", () => {
		const tree = mixedTree();
		const native = mixedSnapshot();
		const result = reconcileTree(tree, native);

		expect(projectWindow(result.tree, native).desiredOrder).toEqual([
			101, 102, 103,
		]);
		expect(diffProjection(result.tree, native).desiredOrder).toEqual([
			101, 102, 103,
		]);
	});

	it("ME-15: a nested tab after a flat sibling keeps its native position", () => {
		const g1 = withGroup(emptyTree("w1", 1), {
			id: "g1",
			title: "Work",
			nativeGroupId: 10,
		});
		const g2 = withGroup(g1.tree, {
			id: "g2",
			title: "Nested",
			parentId: "g1",
		});
		let tree = withTab(g2.tree, {
			id: "a",
			tabId: 101,
			parentId: "g2",
		}).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 102,
			parentId: "g2",
		}).tree;
		tree = withTab(tree, {
			id: "c",
			tabId: 103,
			parentId: "g1",
		}).tree;
		const native = snapshot(
			[
				nativeTab(101, { index: 0, groupId: 10 }),
				nativeTab(103, { index: 1, groupId: 10 }),
				nativeTab(102, { index: 2, groupId: 10 }),
			],
			[nativeGroup(10, { title: "Work" })],
		);
		const result = reconcileTree(tree, native);

		expect(projectWindow(result.tree, native).desiredOrder).toEqual([
			101, 103, 102,
		]);
	});

	it("ME-15: a nested group among flat siblings keeps native order", () => {
		const g1 = withGroup(emptyTree("w1", 1), {
			id: "g1",
			title: "Work",
			nativeGroupId: 10,
		});
		const g2 = withGroup(g1.tree, {
			id: "g2",
			title: "First nested",
			parentId: "g1",
		});
		const g3 = withGroup(g2.tree, {
			id: "g3",
			title: "Second nested",
			parentId: "g1",
		});
		let tree = withTab(g3.tree, {
			id: "a",
			tabId: 101,
			parentId: "g2",
		}).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 102,
			parentId: "g2",
		}).tree;
		tree = withTab(tree, {
			id: "c",
			tabId: 103,
			parentId: "g3",
		}).tree;
		const native = snapshot(
			[
				nativeTab(101, { index: 0, groupId: 10 }),
				nativeTab(103, { index: 1, groupId: 10 }),
				nativeTab(102, { index: 2, groupId: 10 }),
			],
			[nativeGroup(10, { title: "Work" })],
		);
		const result = reconcileTree(tree, native);

		expect(projectWindow(result.tree, native).desiredOrder).toEqual([
			101, 103, 102,
		]);
	});

	it("ME-15: order is stable across a second reconcile", () => {
		const first = reconcileTree(mixedTree(), mixedSnapshot());
		const second = reconcileTree(first.tree, mixedSnapshot());

		expect(second.tree.root).toEqual(first.tree.root);
		expect(projectWindow(first.tree, mixedSnapshot()).desiredOrder).toEqual(
			[101, 102, 103],
		);
		expect(
			projectWindow(second.tree, mixedSnapshot()).desiredOrder,
		).toEqual([101, 102, 103]);
	});

	it("ME-15: native index collisions stay deterministic", () => {
		const tree = mixedTree();
		const native = snapshot(
			[
				nativeTab(101, { index: 0, groupId: 10 }),
				nativeTab(102, { index: 0, groupId: 10 }),
				nativeTab(103, { index: 1, groupId: 10 }),
			],
			[nativeGroup(10, { title: "Work" })],
		);
		const nativeOrder = [...native.tabs]
			.sort((left, right) => left.index - right.index)
			.map((tab) => tab.id);
		const result = reconcileTree(tree, native);

		expect(projectWindow(result.tree, native).desiredOrder).toEqual(
			nativeOrder,
		);
	});

	it("ME-15: an already correct native order is not changed", () => {
		const tree = mixedTree();
		const native = snapshot(
			[
				nativeTab(101, { index: 0, groupId: 10 }),
				nativeTab(103, { index: 1, groupId: 10 }),
				nativeTab(102, { index: 2, groupId: 10 }),
			],
			[nativeGroup(10, { title: "Work" })],
		);
		const result = reconcileTree(tree, native);

		expect(projectWindow(result.tree, native).desiredOrder).toEqual([
			101, 103, 102,
		]);
		expect(diffProjection(result.tree, native).desiredOrder).toEqual([
			101, 103, 102,
		]);
	});

	it("ME-15: an AC move around a nested group is propagated to native", () => {
		const tree = moveNodeToParent(mixedTree(), "b", "g1", 0);
		const native = mixedSnapshot();
		const options = { preferNativeOrder: false };

		expect(projectWindow(tree, native, options).desiredOrder).toEqual([
			102, 101, 103,
		]);
		expect(diffProjection(tree, native, options).desiredOrder).toEqual([
			102, 101, 103,
		]);

		const reorderedNative = snapshot(
			[
				nativeTab(102, { index: 0, groupId: 10 }),
				nativeTab(101, { index: 1, groupId: 10 }),
				nativeTab(103, { index: 2, groupId: 10 }),
			],
			[nativeGroup(10, { title: "Work" })],
		);
		const result = reconcileTree(tree, reorderedNative);
		expect((result.tree.nodes.g1 as GroupNode).children).toEqual([
			"b",
			"g2",
		]);
		expect(
			projectWindow(result.tree, reorderedNative, options).desiredOrder,
		).toEqual([102, 101, 103]);
	});
});
