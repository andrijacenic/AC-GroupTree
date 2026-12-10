import { describe, expect } from "vitest";
import { NodeNotFoundError } from "@/core/errors";
import { DEFAULT_RECONCILE_OPTIONS, reconcileTree } from "@/core/native";
import {
	createInitialState,
	deserializeState,
	serializeState,
} from "@/core/persistence";
import { isEmptyQuery, parseQuery, querySummary } from "@/core/query-parser";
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
import { isGroup, type GroupNode } from "@/core/types";
import {
	emptyTree,
	nativeGroup,
	nativeTab,
	snapshot,
	withGroup,
	withTab,
} from "../core/helpers";
import { knownBug } from "./known-bug";

function detachedGroupTree(
	options: { tabTitle?: string; tabUrl?: string } = {},
) {
	const grouped = withGroup(emptyTree(), {
		id: "g1",
		title: "Work",
		nativeGroupId: 10,
	});
	const withTabTree = withTab(grouped.tree, {
		id: "t1",
		tabId: 1,
		parentId: "g1",
		title: options.tabTitle,
		url: options.tabUrl,
	}).tree;
	return {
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
}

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
		"CR-4a: delete mode removes every deleted group from nativeGroupMap",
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
			const tree = withTab(nested.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g2",
			}).tree;

			const deleted = deleteNode(tree, "g1", "delete");

			expect(deleted.nativeGroupMap[10]).toBeUndefined();
			expect(deleted.nativeGroupMap[20]).toBeUndefined();
			expect(validateTree(deleted)).toEqual([]);
		},
	);

	knownBug(
		"CR-4b: deleting a group clears the splitViewId of the outside partner",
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
			const grouped = withGroup(tree, { id: "g1", title: "Grouped" });
			const nested = withTab(grouped.tree, {
				id: "t3",
				tabId: 3,
				parentId: "g1",
			}).tree;
			// Move t1 into the group without disturbing the pair relation.
			const moved = {
				...nested,
				nodes: {
					...nested.nodes,
					t1: { ...nested.nodes.t1, parentId: "g1" },
					g1: {
						...(nested.nodes.g1 as GroupNode),
						children: ["t3", "t1"],
					},
				},
				root: nested.root.filter((id) => id !== "t1"),
			};

			const deleted = deleteNode(moved, "g1", "delete");
			const partner = deleted.nodes.t2;

			expect(
				partner && "splitViewId" in partner
					? partner.splitViewId
					: "missing",
			).toBe(null);
			expect(validateTree(deleted)).toEqual([]);
		},
	);

	knownBug("CR-4c: grouped split tabs keep their sibling adjacency", () => {
		let tree = withTab(emptyTree(), {
			id: "a",
			tabId: 1,
			splitViewId: 7,
		}).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 2,
			splitViewId: 7,
		}).tree;
		tree = withTab(tree, { id: "c", tabId: 3 }).tree;

		const result = groupTabs(tree, ["a"]);

		expect(result.group.children).toEqual(["a", "b"]);
		expect(validateTree(result.tree)).toEqual([]);
	});

	knownBug(
		"CR-4d: invalid windows are dropped without losing tags or settings",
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
			state.tagRegistry.read = {
				name: "read",
				color: "green",
				createdAt: 1,
				updatedAt: 1,
			};
			state.urlTags["https://example.com/docs"] = {
				tags: ["docs"],
				updatedAt: 1,
			};
			state.settings.appearance.theme = "dark";

			const raw = JSON.parse(serializeState(state)) as {
				windows: Record<string, { root: string[] }>;
			};
			raw.windows.w2.root = [];

			const restored = deserializeState(raw);

			expect(restored.windows.w1?.nodes.g1).toMatchObject({
				title: "Keep me",
			});
			expect(restored.windows.w2).toBeUndefined();
			expect(restored.tagRegistry.read).toBeDefined();
			expect(restored.urlTags["https://example.com/docs"]?.tags).toEqual([
				"docs",
			]);
			expect(restored.settings.appearance.theme).toBe("dark");
		},
	);

	knownBug("CR-4d: invalid JSON is still rejected", () => {
		expect(() => deserializeState("{not json")).toThrow(/not valid JSON/);
	});

	knownBug("CR-4d: a newer schema is still rejected", () => {
		const raw = JSON.parse(serializeState(createInitialState())) as Record<
			string,
			unknown
		>;
		raw.schemaVersion = 999;

		expect(() => deserializeState(raw)).toThrow(/newer than supported/);
	});

	knownBug(
		"CR-4d: a state with no recoverable windows is still rejected",
		() => {
			const invalid = withTab(emptyTree("w2", 2), {
				id: "t2",
				tabId: 2,
			});
			const state = createInitialState();
			state.windows.w2 = invalid.tree;

			const raw = JSON.parse(serializeState(state)) as {
				windows: Record<string, { root: string[] }>;
			};
			raw.windows.w2.root = [];

			expect(() => deserializeState(raw)).toThrow(/invalid/i);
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
		"CR-5: removing a top-level group preserves tab order, tags, and the native map",
		() => {
			const grouped = withGroup(emptyTree(), {
				id: "g1",
				title: "Work",
				nativeGroupId: 10,
			});
			let tree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g1",
				tags: ["alpha"],
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				parentId: "g1",
				tags: ["beta"],
			}).tree;
			tree = withTab(tree, {
				id: "t3",
				tabId: 3,
				tags: ["tail"],
			}).tree;

			const result = reconcileTree(
				tree,
				snapshot([
					nativeTab(1, { groupId: -1, index: 0 }),
					nativeTab(2, { groupId: -1, index: 1 }),
					nativeTab(3, { groupId: -1, index: 2 }),
				]),
				{ ...DEFAULT_RECONCILE_OPTIONS, keepVirtualGroups: false },
			);

			expect(result.tree.nodes.g1).toBeUndefined();
			expect(result.tree.root).toEqual(["t1", "t2", "t3"]);
			const first = findTabByTabId(result.tree, 1);
			const second = findTabByTabId(result.tree, 2);
			const tail = findTabByTabId(result.tree, 3);
			expect(first?.tags).toEqual(["alpha"]);
			expect(second?.tags).toEqual(["beta"]);
			expect(tail?.tags).toEqual(["tail"]);
			expect(first?.parentId).toBeNull();
			expect(second?.parentId).toBeNull();
			expect(tail?.parentId).toBeNull();
			expect(result.tree.nativeGroupMap[10]).toBeUndefined();
			expect(result.warnings).toEqual([
				"Native group 10 disappeared; removed its AC-GroupTree group",
			]);
			expect(validateTree(result.tree)).toEqual([]);
		},
	);

	knownBug(
		"CR-5: a nested group child survives with its tabs and tags",
		() => {
			const grouped = withGroup(emptyTree(), {
				id: "g1",
				title: "Work",
				nativeGroupId: 10,
			});
			let tree = withGroup(grouped.tree, {
				id: "g2",
				title: "Nested",
				parentId: "g1",
			}).tree;
			tree = withTab(tree, {
				id: "t1",
				tabId: 1,
				parentId: "g2",
				tags: ["deep"],
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				parentId: "g1",
				tags: ["shallow"],
			}).tree;

			const result = reconcileTree(
				tree,
				snapshot([
					nativeTab(1, { groupId: -1, index: 0 }),
					nativeTab(2, { groupId: -1, index: 1 }),
				]),
				{ ...DEFAULT_RECONCILE_OPTIONS, keepVirtualGroups: false },
			);

			expect(result.tree.root).toEqual(["g2", "t2"]);
			const nested = result.tree.nodes.g2 as GroupNode;
			expect(nested.parentId).toBeNull();
			expect(nested.title).toBe("Nested");
			const inner = findTabByTabId(result.tree, 1);
			const outer = findTabByTabId(result.tree, 2);
			expect(inner?.parentId).toBe("g2");
			expect(inner?.tags).toEqual(["deep"]);
			expect(outer?.parentId).toBeNull();
			expect(outer?.tags).toEqual(["shallow"]);
			expect(validateTree(result.tree)).toEqual([]);
		},
	);

	knownBug(
		"CR-5: an obsolete group parented under a surviving group keeps its tabs attached",
		() => {
			let tree = withGroup(emptyTree(), {
				id: "g1",
				title: "Parent",
			}).tree;
			tree = withGroup(tree, {
				id: "g2",
				title: "Nested native",
				parentId: "g1",
				nativeGroupId: 10,
			}).tree;
			tree = withTab(tree, {
				id: "t1",
				tabId: 1,
				parentId: "g2",
				tags: ["keep"],
			}).tree;

			const result = reconcileTree(
				tree,
				snapshot([nativeTab(1, { groupId: -1, index: 0 })]),
				{ ...DEFAULT_RECONCILE_OPTIONS, keepVirtualGroups: false },
			);

			const nested = result.tree.nodes.g2 as GroupNode;
			const tab = findTabByTabId(result.tree, 1);
			expect(nested).toBeDefined();
			expect(nested.parentId).toBe("g1");
			expect(nested.nativeGroupId).toBeNull();
			expect(tab?.parentId).toBe("g2");
			expect(tab?.tags).toEqual(["keep"]);
			expect(validateTree(result.tree)).toEqual([]);
		},
	);

	knownBug(
		"CR-5: removing an empty obsolete group leaves siblings untouched",
		() => {
			const grouped = withGroup(emptyTree(), {
				id: "g1",
				title: "Empty",
				nativeGroupId: 10,
			});
			const tree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				tags: ["sibling"],
			}).tree;

			const result = reconcileTree(
				tree,
				snapshot([nativeTab(1, { groupId: -1, index: 0 })]),
				{ ...DEFAULT_RECONCILE_OPTIONS, keepVirtualGroups: false },
			);

			expect(result.tree.nodes.g1).toBeUndefined();
			expect(result.tree.root).toEqual(["t1"]);
			const tab = findTabByTabId(result.tree, 1);
			expect(tab?.tags).toEqual(["sibling"]);
			expect(tab?.parentId).toBeNull();
			expect(validateTree(result.tree)).toEqual([]);
		},
	);

	knownBug(
		"CR-5: two split-view tabs inside the removed group stay paired",
		() => {
			const grouped = withGroup(emptyTree(), {
				id: "g1",
				title: "Work",
				nativeGroupId: 10,
			});
			let tree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g1",
				splitViewId: 7,
				tags: ["left"],
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				parentId: "g1",
				splitViewId: 7,
				tags: ["right"],
			}).tree;

			const result = reconcileTree(
				tree,
				snapshot([
					nativeTab(1, { groupId: -1, index: 0, splitViewId: 7 }),
					nativeTab(2, { groupId: -1, index: 1, splitViewId: 7 }),
				]),
				{ ...DEFAULT_RECONCILE_OPTIONS, keepVirtualGroups: false },
			);

			const first = findTabByTabId(result.tree, 1);
			const second = findTabByTabId(result.tree, 2);
			expect(first?.splitViewId).toBe(7);
			expect(second?.splitViewId).toBe(7);
			expect(first?.parentId).toBeNull();
			expect(second?.parentId).toBeNull();
			expect(first?.tags).toEqual(["left"]);
			expect(second?.tags).toEqual(["right"]);
			expect(result.tree.root).toEqual(["t1", "t2"]);
			expect(validateTree(result.tree)).toEqual([]);
		},
	);

	knownBug(
		"CR-5: a split-view pair split across the removed group and root stays paired",
		() => {
			const grouped = withGroup(emptyTree(), {
				id: "g1",
				title: "Work",
				nativeGroupId: 10,
			});
			let tree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g1",
				splitViewId: 7,
				tags: ["inside"],
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				splitViewId: 7,
				tags: ["outside"],
			}).tree;

			const result = reconcileTree(
				tree,
				snapshot([
					nativeTab(1, { groupId: -1, index: 0, splitViewId: 7 }),
					nativeTab(2, { groupId: -1, index: 1, splitViewId: 7 }),
				]),
				{ ...DEFAULT_RECONCILE_OPTIONS, keepVirtualGroups: false },
			);

			const first = findTabByTabId(result.tree, 1);
			const second = findTabByTabId(result.tree, 2);
			expect(first?.splitViewId).toBe(7);
			expect(second?.splitViewId).toBe(7);
			expect(first?.parentId).toBeNull();
			expect(second?.parentId).toBeNull();
			expect(first?.tags).toEqual(["inside"]);
			expect(second?.tags).toEqual(["outside"]);
			expect(result.tree.root).toEqual(["t1", "t2"]);
			expect(validateTree(result.tree)).toEqual([]);
		},
	);

	knownBug(
		"CR-5: keepVirtualGroups true keeps the obsolete group and its tabs",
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
				snapshot([nativeTab(1, { groupId: -1, index: 0 })]),
				{ ...DEFAULT_RECONCILE_OPTIONS, keepVirtualGroups: true },
			);

			const group = result.tree.nodes.g1 as GroupNode;
			const tab = findTabByTabId(result.tree, 1);
			expect(group).toBeDefined();
			expect(group.nativeGroupId).toBeNull();
			expect(group.detached).toBe(true);
			expect(tab?.parentId).toBe("g1");
			expect(tab?.tags).toEqual(["keep"]);
			expect(result.tree.nativeGroupMap[10]).toBeUndefined();
			expect(result.warnings).toEqual([
				"Native group 10 disappeared; kept a virtual AC-GroupTree group",
			]);
			expect(validateTree(result.tree)).toEqual([]);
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
		"ME-1: sibling nested groups return their lowest common ancestor",
		() => {
			const top = withGroup(emptyTree(), { id: "g1", title: "Top" });
			const left = withGroup(top.tree, {
				id: "g2",
				title: "Left",
				parentId: "g1",
			});
			const right = withGroup(left.tree, {
				id: "g3",
				title: "Right",
				parentId: "g1",
			});
			let tree = withTab(right.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g2",
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				parentId: "g3",
			}).tree;

			expect(getNearestCommonParent(tree, ["t1", "t2"])).toBe("g1");
		},
	);

	knownBug("ME-1: different top-level branches return null", () => {
		const left = withGroup(emptyTree(), { id: "g1", title: "Left" });
		const right = withGroup(left.tree, {
			id: "g2",
			title: "Right",
		});
		let tree = withTab(right.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g1",
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			parentId: "g2",
		}).tree;

		expect(getNearestCommonParent(tree, ["t1", "t2"])).toBeNull();
	});

	knownBug("ME-1: a single node returns its parent", () => {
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
		tree = withTab(tree, { id: "root", tabId: 2 }).tree;

		expect(getNearestCommonParent(tree, ["t1"])).toBe("g2");
		expect(getNearestCommonParent(tree, ["root"])).toBeNull();
		expect(getNearestCommonParent(tree, ["g2"])).toBe("g1");
	});

	knownBug(
		"ME-1: mixed groups and tabs return the lowest common ancestor",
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
			tree = withGroup(tree, {
				id: "g3",
				title: "Deeper",
				parentId: "g2",
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				parentId: "g3",
			}).tree;

			expect(getNearestCommonParent(tree, ["g2", "t2"])).toBe("g2");
			expect(getNearestCommonParent(tree, ["t2", "g2"])).toBe("g2");
			expect(getNearestCommonParent(tree, ["g1", "g3"])).toBe("g1");
			expect(getNearestCommonParent(tree, ["g3", "g1"])).toBe("g1");
		},
	);

	knownBug("ME-1: deep nesting returns the deepest shared group", () => {
		const g1 = withGroup(emptyTree(), { id: "g1", title: "One" });
		const g2 = withGroup(g1.tree, {
			id: "g2",
			title: "Two",
			parentId: "g1",
		});
		const g3 = withGroup(g2.tree, {
			id: "g3",
			title: "Three",
			parentId: "g2",
		});
		const g4 = withGroup(g3.tree, {
			id: "g4",
			title: "Four",
			parentId: "g3",
		});
		let tree = withTab(g4.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g4",
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			parentId: "g4",
		}).tree;
		tree = withTab(tree, {
			id: "t3",
			tabId: 3,
			parentId: "g3",
		}).tree;

		expect(getNearestCommonParent(tree, ["t1", "t2"])).toBe("g4");
		expect(getNearestCommonParent(tree, ["t1", "t3"])).toBe("g3");
		expect(getNearestCommonParent(tree, ["g4", "t1"])).toBe("g4");
	});

	knownBug(
		"ME-1: an empty selection returns null and missing nodes throw",
		() => {
			const grouped = withGroup(emptyTree(), { id: "g1", title: "Work" });
			const tree = withTab(grouped.tree, {
				id: "t1",
				tabId: 1,
				parentId: "g1",
			}).tree;

			expect(getNearestCommonParent(tree, [])).toBeNull();
			expect(() =>
				getNearestCommonParent(tree, ["t1", "missing"]),
			).toThrowError(NodeNotFoundError);
			expect(() =>
				getNearestCommonParent(tree, ["missing"]),
			).toThrowError(NodeNotFoundError);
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
		"ME-16: a detached group keeps its tabs when the native group is still present",
		() => {
			const result = reconcileTree(
				detachedGroupTree(),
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
			expect(findTabByTabId(result.tree, 1)?.parentId).toBe("g1");
			expect(result.tree.nativeGroupMap[10]).toBeUndefined();
			expect(
				Object.values(result.tree.nodes).filter(isGroup),
			).toHaveLength(1);
			expect(validateTree(result.tree)).toEqual([]);
		},
	);

	knownBug("ME-16: an attached group is still adopted normally", () => {
		const grouped = withGroup(emptyTree(), {
			id: "g1",
			title: "Work",
		});
		const tree = withTab(grouped.tree, {
			id: "t1",
			tabId: 1,
			parentId: "g1",
		}).tree;

		const result = reconcileTree(
			tree,
			snapshot(
				[nativeTab(1, { groupId: 10 })],
				[nativeGroup(10, { title: "Work" })],
			),
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(result.tree.nodes.g1).toMatchObject({
			nativeGroupId: 10,
			detached: false,
		});
		expect(result.tree.nativeGroupMap[10]).toBe("g1");
		expect(findTabByTabId(result.tree, 1)?.parentId).toBe("g1");
	});

	knownBug("ME-16: a detached group can be explicitly re-attached", () => {
		const detached = detachedGroupTree();
		const reattached = {
			...detached,
			nodes: {
				...detached.nodes,
				g1: {
					...(detached.nodes.g1 as GroupNode),
					detached: false,
				},
			},
		};

		const result = reconcileTree(
			reattached,
			snapshot(
				[nativeTab(1, { groupId: 10 })],
				[nativeGroup(10, { title: "Work" })],
			),
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(result.tree.nodes.g1).toMatchObject({
			nativeGroupId: 10,
			detached: false,
		});
		expect(result.tree.nativeGroupMap[10]).toBe("g1");
		expect(findTabByTabId(result.tree, 1)?.parentId).toBe("g1");
	});

	knownBug(
		"ME-16: a detached group stays virtual when its native group disappears",
		() => {
			const result = reconcileTree(
				detachedGroupTree(),
				snapshot([nativeTab(1, { groupId: -1 })]),
				DEFAULT_RECONCILE_OPTIONS,
			);

			expect(result.tree.nodes.g1).toMatchObject({
				detached: true,
				nativeGroupId: null,
			});
			expect(findTabByTabId(result.tree, 1)?.parentId).toBe("g1");
			expect(result.tree.nativeGroupMap).toEqual({});
		},
	);

	knownBug("ME-16: unrelated native groups still reconcile", () => {
		const withSecondTab = withTab(detachedGroupTree(), {
			id: "t2",
			tabId: 2,
			title: "Tab 2",
			url: "https://example.com/2",
		}).tree;

		const result = reconcileTree(
			withSecondTab,
			snapshot(
				[
					nativeTab(1, { index: 0, groupId: 10 }),
					nativeTab(2, { index: 1, groupId: 20 }),
				],
				[
					nativeGroup(10, { title: "Work" }),
					nativeGroup(20, { title: "Other" }),
				],
			),
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(result.tree.nodes.g1).toMatchObject({
			detached: true,
			nativeGroupId: null,
		});
		expect(findTabByTabId(result.tree, 1)?.parentId).toBe("g1");
		const otherGroupId = result.tree.nativeGroupMap[20];
		expect(otherGroupId).toBeDefined();
		expect(findTabByTabId(result.tree, 2)?.parentId).toBe(otherGroupId);
		expect(result.tree.nativeGroupMap[10]).toBeUndefined();
		expect(Object.values(result.tree.nodes).filter(isGroup)).toHaveLength(
			2,
		);
	});

	knownBug("ME-16: repeated refreshes keep a detached group stable", () => {
		const native = snapshot(
			[
				nativeTab(1, {
					index: 0,
					groupId: 10,
					title: "Tab 1",
					url: "https://example.com/1",
				}),
			],
			[nativeGroup(10, { title: "Work" })],
		);
		const first = reconcileTree(
			detachedGroupTree({
				tabTitle: "Tab 1",
				tabUrl: "https://example.com/1",
			}),
			native,
			DEFAULT_RECONCILE_OPTIONS,
		);
		const second = reconcileTree(
			first.tree,
			native,
			DEFAULT_RECONCILE_OPTIONS,
		);

		for (const result of [first, second]) {
			expect(result.tree.nodes.g1).toMatchObject({
				detached: true,
				nativeGroupId: null,
			});
			expect(findTabByTabId(result.tree, 1)?.parentId).toBe("g1");
			expect(result.tree.nativeGroupMap[10]).toBeUndefined();
			expect(validateTree(result.tree)).toEqual([]);
		}
		expect(second.changed).toBe(false);
		expect(second.tree.root).toEqual(first.tree.root);
	});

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

	knownBug("LO-2: an exclusion-only site query returns other sites", () => {
		let tree = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
			title: "Example",
			url: "https://example.com/page",
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			title: "Other",
			url: "https://other.test/page",
		}).tree;
		const state = createInitialState();
		state.windows.w1 = tree;

		const results = searchState(state, "-site:example.com", {
			windowKey: "w1",
			scope: "window",
		});

		expect(results.map((result) => result.doc.id)).toEqual(["t2"]);
	});

	knownBug(
		"LO-2: multiple exclusions remove the union of matching tabs",
		() => {
			let tree = withTab(emptyTree("w1", 1), {
				id: "t1",
				tabId: 1,
				title: "Example done",
				url: "https://example.com/done",
				tags: ["done"],
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 2,
				title: "Other done",
				url: "https://other.test/done",
				tags: ["done"],
			}).tree;
			tree = withTab(tree, {
				id: "t3",
				tabId: 3,
				title: "Other open",
				url: "https://other.test/open",
				tags: ["open"],
			}).tree;
			const state = createInitialState();
			state.windows.w1 = tree;

			const results = searchState(state, "-@done -site:example.com", {
				windowKey: "w1",
				scope: "window",
			});

			expect(results.map((result) => result.doc.id)).toEqual(["t3"]);
		},
	);

	knownBug("LO-2: an exclusion that matches every tab returns empty", () => {
		let tree = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
			title: "One",
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			title: "Two",
		}).tree;
		const state = createInitialState();
		state.windows.w1 = tree;

		expect(
			searchState(state, "-is:tab", {
				windowKey: "w1",
				scope: "window",
			}),
		).toEqual([]);
	});

	knownBug("LO-2: an inclusive query with exclusions still filters", () => {
		let tree = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
			title: "Firefox done",
			tags: ["done"],
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			title: "Firefox open",
			tags: ["open"],
		}).tree;
		tree = withTab(tree, {
			id: "t3",
			tabId: 3,
			title: "Cooking open",
			tags: ["open"],
		}).tree;
		const state = createInitialState();
		state.windows.w1 = tree;

		const results = searchState(state, "firefox -@done", {
			windowKey: "w1",
			scope: "window",
		});

		expect(results.map((result) => result.doc.id)).toEqual(["t2"]);
	});

	knownBug("LO-2: exclusion-only queries respect window scope", () => {
		let first = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
			title: "Done",
			tags: ["done"],
		}).tree;
		first = withTab(first, {
			id: "t2",
			tabId: 2,
			title: "Open",
			tags: ["open"],
		}).tree;
		const second = withTab(emptyTree("w2", 2), {
			id: "t3",
			tabId: 3,
			title: "Other open",
			tags: ["open"],
		}).tree;
		const state = createInitialState();
		state.windows.w1 = first;
		state.windows.w2 = second;

		const scoped = searchState(state, "-@done", {
			windowKey: "w1",
			scope: "window",
		});
		const all = searchState(state, "-@done", {
			windowKey: "w1",
			scope: "all-windows",
		});

		expect(scoped.map((result) => result.doc.id)).toEqual(["t2"]);
		expect(all.map((result) => result.doc.id).sort()).toEqual(["t2", "t3"]);
	});

	knownBug("LO-2: empty and whitespace-only queries stay empty", () => {
		let tree = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
			title: "One",
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			title: "Two",
		}).tree;
		const state = createInitialState();
		state.windows.w1 = tree;

		expect(isEmptyQuery(parseQuery(""))).toBe(true);
		expect(isEmptyQuery(parseQuery("   "))).toBe(true);
		expect(isEmptyQuery(parseQuery("-@done"))).toBe(false);
		expect(
			searchState(state, "", {
				windowKey: "w1",
				scope: "window",
			}),
		).toEqual([]);
		expect(
			searchState(state, "   ", {
				windowKey: "w1",
				scope: "window",
			}),
		).toEqual([]);
	});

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
