import { describe, expect, it } from "vitest";
import { InvalidTargetError, NodeNotFoundError } from "@/core/errors";
import { validateTree } from "@/core/invariants";
import { setNativeGroupId } from "@/core/tree";
import type { GroupNode, WindowTree } from "@/core/types";
import { emptyTree, withGroup, withTab } from "./helpers";

function group(tree: WindowTree, id: string): GroupNode {
	const node = tree.nodes[id];
	if (node?.kind !== "group") throw new Error(`Missing group ${id}`);
	return node;
}

describe("setNativeGroupId", () => {
	it("clears the previous owner when a native ID is rebound", () => {
		const first = withGroup(emptyTree(), {
			id: "g1",
			title: "First",
			nativeGroupId: 10,
		});
		const second = withGroup(first.tree, { id: "g2", title: "Second" });

		const rebound = setNativeGroupId(second.tree, "g2", 10);

		expect(group(rebound, "g1").nativeGroupId).toBeNull();
		expect(group(rebound, "g2").nativeGroupId).toBe(10);
		expect(rebound.nativeGroupMap).toEqual({ 10: "g2" });
		expect(validateTree(rebound)).toEqual([]);
	});

	it("is a no-op when the same group already owns the native ID", () => {
		const first = withGroup(emptyTree(), {
			id: "g1",
			title: "First",
			nativeGroupId: 10,
		});
		const before = group(first.tree, "g1");

		const rebound = setNativeGroupId(first.tree, "g1", 10);

		expect(group(rebound, "g1").nativeGroupId).toBe(10);
		expect(rebound.nativeGroupMap).toEqual({ 10: "g1" });
		expect(rebound.revision).toBe(first.tree.revision);
		expect(group(rebound, "g1").revision).toBe(before.revision);
		expect(group(rebound, "g1").updatedAt).toBe(before.updatedAt);
		expect(validateTree(rebound)).toEqual([]);
	});

	it("does not clear unrelated native group owners", () => {
		const first = withGroup(emptyTree(), {
			id: "g1",
			title: "First",
			nativeGroupId: 10,
		});
		const second = withGroup(first.tree, {
			id: "g2",
			title: "Second",
			nativeGroupId: 20,
		});

		const rebound = setNativeGroupId(second.tree, "g1", 30);

		expect(group(rebound, "g1").nativeGroupId).toBe(30);
		expect(group(rebound, "g2").nativeGroupId).toBe(20);
		expect(rebound.nativeGroupMap).toEqual({ 20: "g2", 30: "g1" });
		expect(validateTree(rebound)).toEqual([]);
	});

	it("throws for missing group IDs", () => {
		const tree = withGroup(emptyTree(), { id: "g1" }).tree;

		expect(() => setNativeGroupId(tree, "missing", 10)).toThrow(
			NodeNotFoundError,
		);
	});

	it("rebinds nested groups and keeps the map consistent", () => {
		const root = withGroup(emptyTree(), {
			id: "g1",
			title: "Root",
			nativeGroupId: 10,
		});
		const nested = withGroup(root.tree, {
			id: "g2",
			title: "Nested",
			parentId: "g1",
			nativeGroupId: 20,
		});

		const rebound = setNativeGroupId(nested.tree, "g2", 10);

		expect(group(rebound, "g1").nativeGroupId).toBeNull();
		expect(group(rebound, "g2").nativeGroupId).toBe(10);
		expect(rebound.nativeGroupMap).toEqual({ 10: "g2" });
		expect(validateTree(rebound)).toEqual([]);
	});

	it("bumps revisions and timestamps for both changed owners", () => {
		const first = withGroup(emptyTree(), {
			id: "g1",
			title: "First",
			nativeGroupId: 10,
		});
		const second = withGroup(first.tree, { id: "g2", title: "Second" });
		const beforeFirst = group(second.tree, "g1");
		const beforeSecond = group(second.tree, "g2");

		const rebound = setNativeGroupId(second.tree, "g2", 10);

		expect(group(rebound, "g1").revision).toBe(beforeFirst.revision + 1);
		expect(group(rebound, "g2").revision).toBe(beforeSecond.revision + 1);
		expect(group(rebound, "g1").updatedAt).toBeGreaterThanOrEqual(
			beforeFirst.updatedAt,
		);
		expect(group(rebound, "g2").updatedAt).toBeGreaterThanOrEqual(
			beforeSecond.updatedAt,
		);
		expect(rebound.revision).toBe(second.tree.revision + 2);
	});

	it("clears its own claim and mapping when rebound to null", () => {
		const first = withGroup(emptyTree(), {
			id: "g1",
			title: "First",
			nativeGroupId: 10,
		});
		const tree = withGroup(first.tree, {
			id: "g2",
			title: "Second",
			nativeGroupId: 20,
		}).tree;

		const cleared = setNativeGroupId(tree, "g1", null);

		expect(group(cleared, "g1").nativeGroupId).toBeNull();
		expect(group(cleared, "g2").nativeGroupId).toBe(20);
		expect(cleared.nativeGroupMap).toEqual({ 20: "g2" });
		expect(validateTree(cleared)).toEqual([]);
	});

	it("repairs an existing duplicate claim when rebinding the same ID", () => {
		const base = withGroup(
			withGroup(emptyTree(), { id: "g1", title: "First" }).tree,
			{ id: "g2", title: "Second" },
		).tree;
		const duplicate: WindowTree = {
			...base,
			nodes: {
				...base.nodes,
				g1: { ...group(base, "g1"), nativeGroupId: 10 },
				g2: { ...group(base, "g2"), nativeGroupId: 10 },
			},
			nativeGroupMap: { 10: "g1" },
		};
		expect(validateTree(duplicate)).not.toEqual([]);

		const repaired = setNativeGroupId(duplicate, "g2", 10);

		expect(group(repaired, "g1").nativeGroupId).toBeNull();
		expect(group(repaired, "g2").nativeGroupId).toBe(10);
		expect(repaired.nativeGroupMap).toEqual({ 10: "g2" });
		expect(validateTree(repaired)).toEqual([]);
	});

	it("rejects a group ID that points at a tab", () => {
		const tree = withTab(emptyTree(), { id: "t1", tabId: 1 }).tree;
		expect(() => setNativeGroupId(tree, "t1", 10)).toThrow(
			InvalidTargetError,
		);
	});
});
