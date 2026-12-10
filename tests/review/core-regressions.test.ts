import { describe, expect } from "vitest";
import { DEFAULT_RECONCILE_OPTIONS, reconcileTree } from "@/core/native";
import {
	createInitialState,
	deserializeState,
	serializeState,
} from "@/core/persistence";
import { parseQuery, querySummary } from "@/core/query-parser";
import { searchState } from "@/core/search";
import {
	deleteNode,
	findTabByTabId,
	getNearestCommonParent,
	groupTabs,
	insertNode,
	setNativeGroupId,
	updateTabRuntime,
} from "@/core/tree";
import { validateTree } from "@/core/invariants";
import type { GroupNode } from "@/core/types";
import {
	emptyTree,
	nativeGroup,
	nativeTab,
	snapshot,
	withGroup,
	withTab,
} from "../core/helpers";
import { knownBug } from "./known-bug";

describe("issue #6 core regressions", () => {
	knownBug(
		"CR-4a: deleteNode removes the deleted group from nativeGroupMap",
		() => {
			const grouped = withGroup(emptyTree(), {
				id: "g1",
				title: "Work",
				nativeGroupId: 10,
			});
			const tree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g1",
			}).tree;

			const deleted = deleteNode(tree, "g1", "reparent");

			expect(deleted.nativeGroupMap[10]).toBeUndefined();
			expect(validateTree(deleted)).toEqual([]);
		},
	);

	knownBug(
		"CR-4b: deleting one split-view tab clears the partner splitViewId",
		() => {
			let tree = withTab(emptyTree(), {
				id: "t1",
				tabId: 1,
				splitViewId: 7,
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				splitViewId: 7,
			}).tree;

			const deleted = deleteNode(tree, "t1", "delete");
			const partner = deleted.nodes.t2;

			expect(
				partner && "splitViewId" in partner
					? partner.splitViewId
					: null,
			).toBe(null);
			expect(validateTree(deleted)).toEqual([]);
		},
	);

	knownBug("CR-4c: grouping one split-view tab includes its partner", () => {
		let tree = withTab(emptyTree(), {
			id: "t1",
			tabId: 1,
			splitViewId: 7,
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			splitViewId: 7,
		}).tree;

		const result = groupTabs(tree, ["t1"]);
		const partner = result.tree.nodes.t2;

		expect(partner?.parentId).toBe(result.group.id);
		expect(validateTree(result.tree)).toEqual([]);
	});

	knownBug(
		"CR-4d: an invalid window does not discard valid windows on load",
		() => {
			const valid = withGroup(emptyTree("w1", 1), {
				id: "g1",
				title: "Keep me",
			});
			const invalid = withTab(emptyTree("w2", 2), {
				id: "t2",
				tabId: 2,
				title: "Orphan",
			});
			const state = createInitialState();
			state.windows.w1 = valid.tree;
			state.windows.w2 = invalid.tree;

			const raw = JSON.parse(serializeState(state)) as {
				windows: Record<string, { root: string[] }>;
			};
			raw.windows.w2.root = [];

			const restored = deserializeState(raw);

			expect(restored.windows.w1).toBeDefined();
			expect(restored.windows.w1?.nodes.g1).toMatchObject({
				title: "Keep me",
			});
		},
	);

	knownBug(
		"CR-5: keepVirtualGroups false reparents open tabs instead of deleting them",
		() => {
			const grouped = withGroup(emptyTree(), {
				id: "g1",
				title: "Work",
				nativeGroupId: 10,
			});
			const tree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g1",
				tags: ["keep"],
			}).tree;

			const result = reconcileTree(
				tree,
				snapshot([nativeTab(1, { groupId: -1 })]),
				{ ...DEFAULT_RECONCILE_OPTIONS, keepVirtualGroups: false },
			);
			const tab = findTabByTabId(result.tree, 1);

			expect(tab).toBeDefined();
			expect(tab?.tags).toEqual(["keep"]);
			expect(tab?.parentId).toBeNull();
		},
	);

	knownBug(
		"ME-1: getNearestCommonParent returns the shared nested parent",
		() => {
			const top = withGroup(emptyTree(), { id: "g1", title: "Top" });
			const nested = withGroup(top.tree, {
				id: "g2",
				title: "Nested",
				parentId: "g1",
			});
			let tree = withTab(nested.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g2",
			}).tree;
			tree = withTab(tree, { id: "t2", tabId: 2, parentId: "g2" }).tree;

			expect(getNearestCommonParent(tree, ["t1", "t2"])).toBe("g2");
		},
	);

	knownBug(
		"ME-16: a user-detached group is not re-adopted on refresh",
		() => {
			const grouped = withGroup(emptyTree(), {
				id: "g1",
				title: "Work",
				nativeGroupId: 10,
			});
			const withTabTree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g1",
			}).tree;
			const detached = {
				...withTabTree,
				nativeGroupMap: {},
				nodes: {
					...withTabTree.nodes,
					g1: {
						...(withTabTree.nodes.g1 as GroupNode),
						nativeGroupId: null,
						detached: true,
					},
				},
			};

			const result = reconcileTree(
				detached,
				snapshot(
					[nativeTab(1, { groupId: 10 })],
					[nativeGroup(10, { title: "Work" })],
				),
				DEFAULT_RECONCILE_OPTIONS,
			);

			expect(result.tree.nodes.g1).toMatchObject({
				detached: true,
				nativeGroupId: null,
			});
		},
	);

	knownBug(
		"ME-17: a nested group with a stale native ID keeps its nested tabs",
		() => {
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
			}).tree;
			const tree = withTab(withTabs, {
				id: "t2",
				tabId: 2,
				parentId: "g1",
			}).tree;

			const native = snapshot(
				[nativeTab(1, { groupId: 10 }), nativeTab(2, { groupId: 20 })],
				[
					nativeGroup(10, { title: "Nested" }),
					nativeGroup(20, { title: "Top" }),
				],
			);
			const first = reconcileTree(
				tree,
				native,
				DEFAULT_RECONCILE_OPTIONS,
			).tree;
			const second = reconcileTree(
				first,
				native,
				DEFAULT_RECONCILE_OPTIONS,
			).tree;

			expect(second.nodes.t1?.parentId).toBe("g2");
			expect(second.nodes.g2).toMatchObject({ parentId: "g1" });
			expect(
				Object.values(second.nodes).filter(
					(node) =>
						node.kind === "group" &&
						node.nativeGroupId === 10 &&
						node.parentId === null,
				),
			).toEqual([]);
		},
	);

	knownBug(
		"LO-2: an exclusion-only query returns the tabs that do not match",
		() => {
			let tree = withTab(emptyTree("w1", 1), {
				id: "t1",
				tabId: 1,
				title: "Done",
				tags: ["done"],
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				title: "Open",
				tags: ["open"],
			}).tree;
			const state = createInitialState();
			state.windows.w1 = tree;

			const results = searchState(state, "-@done", {
				windowKey: "w1",
				scope: "window",
			});

			expect(results.map((result) => result.doc.id)).toEqual(["t2"]);
		},
	);

	knownBug("LO-7: querySummary includes excluded terms", () => {
		const summary = querySummary(parseQuery("-@done firefox"));

		expect(summary).toContain("done");
		expect(summary).toContain("firefox");
	});

	knownBug(
		"LO-4: reusing a native group ID clears the previous group claim",
		() => {
			const first = withGroup(emptyTree(), {
				id: "g1",
				title: "First",
				nativeGroupId: 10,
			});
			const second = withGroup(first.tree, { id: "g2", title: "Second" });

			const rebound = setNativeGroupId(second.tree, "g2", 10);

			expect(rebound.nodes.g1).toMatchObject({ nativeGroupId: null });
			expect(validateTree(rebound)).toEqual([]);
		},
	);

	knownBug("LO-5: insertNode validates before detaching the node", () => {
		const top = withGroup(emptyTree(), { id: "g1", title: "Top" });
		const tree = withGroup(top.tree, {
			id: "g2",
			title: "Nested",
			parentId: "g1",
		}).tree;

		expect(() => insertNode(tree, "g2", "g2", 0)).toThrow();
		expect(tree.nodes.g2).toMatchObject({ parentId: "g1" });
	});

	knownBug(
		"LO-6: pinning a grouped tab keeps the tree invariant-safe",
		() => {
			const grouped = withGroup(emptyTree(), { id: "g1", title: "Work" });
			const tree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g1",
			}).tree;

			const updated = updateTabRuntime(tree, 1, { pinned: true });

			expect(validateTree(updated)).toEqual([]);
		},
	);
});
