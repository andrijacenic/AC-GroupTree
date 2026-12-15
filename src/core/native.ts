import { newId } from "./ids";
import { assertValidTree } from "./invariants";
import {
	cloneWindowTree,
	createWindowTree,
	deleteNode,
	getChildren,
	getDescendantTabs,
	getTopLevelGroups,
	indexOfNode,
	insertNode,
	isDescendant,
	moveNodeToParent,
	touchNode,
} from "./tree";
import {
	type GroupNode,
	type NativeGroup,
	type NativeSnapshot,
	type NativeTab,
	type NodeId,
	type ReconcileResult,
	type TabNode,
	type WindowKey,
	type WindowTree,
	isGroup,
	isTab,
} from "./types";

export interface ReconcileOptions {
	syncNativeGroups: boolean;
	syncNativeTitles: boolean;
	syncNativeCollapse: boolean;
	keepVirtualGroups: boolean;
	maxGroupDepth: number;
	/**
	 * Identity of the browser session currently running. When set, the numeric
	 * tabId fallback only applies to trees stamped with the same identity, so
	 * a tree restored from a previous session cannot claim an unrelated tab
	 * that Firefox happened to give the same numeric id.
	 */
	sessionId?: string;
}

export const DEFAULT_RECONCILE_OPTIONS: ReconcileOptions = {
	syncNativeGroups: true,
	syncNativeTitles: true,
	syncNativeCollapse: true,
	keepVirtualGroups: true,
	maxGroupDepth: 8,
};

function normalizeSplitViewId(value: number | null): number | null {
	return typeof value === "number" && value >= 0 ? value : null;
}

function nativeTitle(group: NativeGroup): string {
	const title = group.title.trim();
	return title || "Group";
}

function createTabNode(tree: WindowTree, native: NativeTab): TabNode {
	const stableId =
		native.stableId && !tree.nodes[native.stableId]
			? native.stableId
			: newId("t");
	return {
		kind: "tab",
		id: stableId,
		windowKey: tree.windowKey,
		parentId: null,
		tabId: native.id,
		url: native.url,
		title: native.title || native.url || "New tab",
		favIconUrl: native.favIconUrl,
		pinned: native.pinned,
		splitViewId: normalizeSplitViewId(native.splitViewId),
		cookieStoreId: native.cookieStoreId,
		discarded: native.discarded,
		audible: native.audible,
		muted: native.muted,
		tags: [],
		tagScope: "tab",
		createdAt: Date.now(),
		updatedAt: Date.now(),
		revision: 0,
	};
}

function createGroupNode(tree: WindowTree, native: NativeGroup): GroupNode {
	return {
		kind: "group",
		id: newId("g"),
		windowKey: tree.windowKey,
		parentId: null,
		children: [],
		title: nativeTitle(native),
		color: native.color,
		collapsed: native.collapsed,
		tags: [],
		nativeGroupId: native.id,
		detached: false,
		createdAt: Date.now(),
		updatedAt: Date.now(),
		revision: 0,
	};
}

function firstNativeIndex(
	tree: WindowTree,
	nodeId: NodeId,
	indexByTabId: Map<number, number>,
): number {
	const node = tree.nodes[nodeId];
	if (!node) return Number.MAX_SAFE_INTEGER;
	if (isTab(node)) {
		return indexByTabId.get(node.tabId) ?? Number.MAX_SAFE_INTEGER;
	}
	let result = Number.MAX_SAFE_INTEGER;
	for (const tab of getDescendantTabs(tree, node.id)) {
		result = Math.min(
			result,
			indexByTabId.get(tab.tabId) ?? Number.MAX_SAFE_INTEGER,
		);
	}
	return result;
}

function nativeOrderKey(
	tree: WindowTree,
	nodeId: NodeId,
	indexByTabId: Map<number, number>,
): number | null {
	const node = tree.nodes[nodeId];
	if (!node) return null;
	if (isTab(node)) {
		return indexByTabId.get(node.tabId) ?? null;
	}
	if (getDescendantTabs(tree, node.id).length === 0) return null;
	const index = firstNativeIndex(tree, nodeId, indexByTabId);
	return Number.isFinite(index) ? index : null;
}

function sortDefinedInPlace(
	ids: NodeId[],
	key: (id: NodeId) => number | null,
): NodeId[] {
	const defined: Array<{ id: NodeId; index: number; key: number }> = [];
	ids.forEach((id, index) => {
		const value = key(id);
		if (value !== null) defined.push({ id, index, key: value });
	});
	if (defined.length < 2) return [...ids];
	const slots = defined.map((entry) => entry.index);
	const sorted = [...defined].sort((a, b) => a.key - b.key);
	const result = [...ids];
	sorted.forEach((entry, slot) => {
		result[slots[slot]] = entry.id;
	});
	return result;
}

function sortChildrenByNativeOrder(
	tree: WindowTree,
	indexByTabId: Map<number, number>,
): boolean {
	let changed = false;
	const key = (id: NodeId): number | null => {
		const node = tree.nodes[id];
		if (!node) return null;
		const pinned = isTab(node) && node.pinned ? 0 : 1;
		const native = nativeOrderKey(tree, id, indexByTabId);
		if (native === null) return null;
		return pinned * 1_000_000_000 + native;
	};
	const sortChildren = (ids: NodeId[]): NodeId[] =>
		sortDefinedInPlace(ids, key);

	const sortedRoot = sortChildren(tree.root);
	const pinnedRoot = sortedRoot.filter((id) => {
		const node = tree.nodes[id];
		return isTab(node) && node.pinned;
	});
	pinnedRoot.push(
		...sortedRoot.filter((id) => {
			const node = tree.nodes[id];
			return !isTab(node) || !node.pinned;
		}),
	);
	sortedRoot.splice(0, sortedRoot.length, ...pinnedRoot);
	if (sortedRoot.some((id, index) => id !== tree.root[index])) {
		tree.root = sortedRoot;
		changed = true;
	}
	for (const node of Object.values(tree.nodes)) {
		if (!isGroup(node) || node.children.length < 2) continue;
		const sorted = sortChildren(node.children);
		if (sorted.some((id, index) => id !== node.children[index])) {
			tree.nodes[node.id] = {
				...node,
				children: sorted,
				updatedAt: Date.now(),
				revision: node.revision + 1,
			};
			changed = true;
		}
	}
	if (changed) tree.revision += 1;
	return changed;
}

function clearSplitView(tree: WindowTree, nodeId: NodeId): void {
	const node = tree.nodes[nodeId];
	if (!isTab(node) || node.splitViewId === null) return;
	touchNode(
		tree,
		nodeId,
		(current) =>
			({
				...current,
				splitViewId: null,
			}) as TabNode,
	);
}

function normalizeSplitViews(
	tree: WindowTree,
	indexByTabId: Map<number, number>,
	warnings: string[],
): boolean {
	let changed = false;
	const groups = new Map<number, TabNode[]>();
	for (const node of Object.values(tree.nodes)) {
		if (!isTab(node) || node.splitViewId === null) continue;
		const tabs = groups.get(node.splitViewId) ?? [];
		tabs.push(node);
		groups.set(node.splitViewId, tabs);
	}
	for (const [splitViewId, tabs] of groups) {
		if (tabs.length === 1) {
			clearSplitView(tree, tabs[0].id);
			warnings.push(
				`Split view ${splitViewId} had only one tab; cleared`,
			);
			changed = true;
			continue;
		}
		if (tabs.length !== 2) {
			for (const tab of tabs) clearSplitView(tree, tab.id);
			warnings.push(
				`Split view ${splitViewId} had ${tabs.length} tabs; cleared`,
			);
			changed = true;
			continue;
		}
		let [first, second] = tabs;
		if (
			(indexByTabId.get(second.tabId) ?? 0) <
			(indexByTabId.get(first.tabId) ?? 0)
		) {
			[first, second] = [second, first];
		}
		if (first.pinned || second.pinned) {
			clearSplitView(tree, first.id);
			clearSplitView(tree, second.id);
			warnings.push(
				`Split view ${splitViewId} involved a pinned tab; cleared`,
			);
			changed = true;
			continue;
		}
		if (first.parentId !== second.parentId) {
			const firstIndex = indexOfNode(tree, first.id);
			moveNodeToParent(tree, second.id, first.parentId, firstIndex + 1);
			changed = true;
		} else {
			const firstIndex = indexOfNode(tree, first.id);
			const secondIndex = indexOfNode(tree, second.id);
			if (secondIndex !== firstIndex + 1) {
				moveNodeToParent(
					tree,
					second.id,
					first.parentId,
					firstIndex + 1,
				);
				changed = true;
			}
		}
	}
	return changed;
}

function topLevelGroupForNode(
	tree: WindowTree,
	nodeId: NodeId,
): GroupNode | null {
	let current = tree.nodes[nodeId];
	if (!current) return null;
	while (current.parentId !== null) {
		const parent = tree.nodes[current.parentId];
		if (!parent) return null;
		current = parent;
	}
	return isGroup(current) ? current : null;
}

function bindNativeGroup(
	tree: WindowTree,
	groupId: NodeId,
	nativeGroupId: number | null,
	detached: boolean,
	detachedBy?: GroupNode["detachedBy"],
): boolean {
	const group = tree.nodes[groupId];
	if (!isGroup(group)) return false;
	if (
		group.nativeGroupId === nativeGroupId &&
		group.detached === detached &&
		group.detachedBy === (detached ? detachedBy : undefined)
	) {
		return false;
	}
	if (group.nativeGroupId !== null) {
		delete tree.nativeGroupMap[group.nativeGroupId];
	}
	tree.nodes[groupId] = {
		...group,
		nativeGroupId,
		detached,
		detachedBy: detached ? detachedBy : undefined,
		updatedAt: Date.now(),
		revision: group.revision + 1,
	};
	if (nativeGroupId !== null) {
		tree.nativeGroupMap[nativeGroupId] = groupId;
	}
	tree.revision += 1;
	return true;
}

function rebuildNativeGroupMap(tree: WindowTree): boolean {
	const map: Record<number, NodeId> = {};
	let changed = false;
	for (const node of Object.values(tree.nodes)) {
		if (!isGroup(node) || node.nativeGroupId === null) continue;
		if (node.parentId === null && !node.detached) {
			map[node.nativeGroupId] = node.id;
		} else {
			tree.nodes[node.id] = {
				...node,
				nativeGroupId: null,
				detached: true,
				updatedAt: Date.now(),
				revision: node.revision + 1,
			};
			changed = true;
		}
	}
	const before = JSON.stringify(tree.nativeGroupMap);
	const after = JSON.stringify(map);
	tree.nativeGroupMap = map;
	return changed || before !== after;
}

/**
 * Drops session-scoped native group IDs so a cold browser session cannot rebind
 * a persisted group to an unrelated native group that reused the same ID.
 * Reconciliation re-adopts live groups by member tabs and title afterward.
 */
export function clearNativeGroupBindings(tree: WindowTree): WindowTree {
	let hasBinding = Object.keys(tree.nativeGroupMap).length > 0;
	if (!hasBinding) {
		for (const node of Object.values(tree.nodes)) {
			if (isGroup(node) && node.nativeGroupId !== null) {
				hasBinding = true;
				break;
			}
		}
	}
	if (!hasBinding) return tree;
	const next = cloneWindowTree(tree);
	let changed = Object.keys(next.nativeGroupMap).length > 0;
	next.nativeGroupMap = {};
	for (const node of Object.values(next.nodes)) {
		if (!isGroup(node) || node.nativeGroupId === null) continue;
		next.nodes[node.id] = {
			...node,
			nativeGroupId: null,
			updatedAt: Date.now(),
			revision: node.revision + 1,
		};
		changed = true;
	}
	if (!changed) return tree;
	next.revision += 1;
	return next;
}

export function hydrateTreeFromNative(
	windowKey: WindowKey,
	snapshot: NativeSnapshot,
	isPrivate = false,
): ReconcileResult {
	const tree = createWindowTree(windowKey, snapshot.windowId, isPrivate);
	const warnings: string[] = [];
	const sortedTabs = [...snapshot.tabs].sort((a, b) => a.index - b.index);
	const indexByTabId = new Map(sortedTabs.map((tab) => [tab.id, tab.index]));
	const tabNodeIdByNativeId = new Map<number, NodeId>();
	const groupNodeIdByNativeId = new Map<number, NodeId>();

	for (const nativeTab of sortedTabs) {
		const node = createTabNode(tree, nativeTab);
		tree.nodes[node.id] = node;
		tabNodeIdByNativeId.set(nativeTab.id, node.id);
	}
	for (const nativeGroup of snapshot.groups) {
		const node = createGroupNode(tree, nativeGroup);
		tree.nodes[node.id] = node;
		groupNodeIdByNativeId.set(nativeGroup.id, node.id);
		tree.nativeGroupMap[nativeGroup.id] = node.id;
		tree.root.push(node.id);
	}

	for (const nativeTab of sortedTabs) {
		const nodeId = tabNodeIdByNativeId.get(nativeTab.id);
		if (!nodeId) continue;
		const node = tree.nodes[nodeId] as TabNode;
		const groupId = groupNodeIdByNativeId.get(nativeTab.groupId);
		if (!nativeTab.pinned && groupId) {
			const group = tree.nodes[groupId] as GroupNode;
			node.parentId = group.id;
			group.children.push(node.id);
		} else {
			node.parentId = null;
			tree.root.push(node.id);
		}
	}

	sortChildrenByNativeOrder(tree, indexByTabId);
	normalizeSplitViews(tree, indexByTabId, warnings);
	sortChildrenByNativeOrder(tree, indexByTabId);
	tree.revision += 1;
	assertValidTree(tree);
	return {
		tree,
		changed: true,
		warnings,
		addedTabIds: [...tabNodeIdByNativeId.values()],
		removedTabIds: [],
	};
}

function findMatchingGroup(
	tree: WindowTree,
	nativeGroup: NativeGroup,
	nativeTabIds: Set<number>,
	detached: boolean,
	allowDetached?: ReadonlySet<NodeId>,
	skipAutoDetached = false,
): GroupNode | null {
	const nativeTitleLower = nativeTitle(nativeGroup).toLocaleLowerCase();
	let best: GroupNode | null = null;
	let bestScore = 0;
	for (const group of getTopLevelGroups(tree)) {
		if (
			group.detached !== detached &&
			!(
				detached === false &&
				group.detached &&
				allowDetached?.has(group.id)
			)
		) {
			continue;
		}
		if (group.nativeGroupId !== null) continue;
		if (skipAutoDetached && group.detachedBy === "native-missing") continue;
		const tabIds = new Set(
			getDescendantTabs(tree, group.id).map((tab) => tab.tabId),
		);
		let overlap = 0;
		for (const tabId of nativeTabIds) {
			if (tabIds.has(tabId)) overlap += 1;
		}
		const titleMatch =
			group.title.trim().toLocaleLowerCase() === nativeTitleLower;
		if (overlap === 0 && !(titleMatch && nativeTabIds.size === 0)) continue;
		const score = overlap * 10 + (titleMatch ? 5 : 0);
		if (score > bestScore) {
			best = group;
			bestScore = score;
		}
	}
	return best;
}

function findAdoptableGroup(
	tree: WindowTree,
	nativeGroup: NativeGroup,
	nativeTabIds: Set<number>,
	allowDetached?: ReadonlySet<NodeId>,
): GroupNode | null {
	return findMatchingGroup(
		tree,
		nativeGroup,
		nativeTabIds,
		false,
		allowDetached,
	);
}

function findDetachedGroup(
	tree: WindowTree,
	nativeGroup: NativeGroup,
	nativeTabIds: Set<number>,
): GroupNode | null {
	return findMatchingGroup(
		tree,
		nativeGroup,
		nativeTabIds,
		true,
		undefined,
		true,
	);
}

function findNestedOwnerGroup(
	tree: WindowTree,
	nativeTabIds: Set<number>,
): GroupNode | null {
	if (nativeTabIds.size === 0) return null;
	let best: GroupNode | null = null;
	let bestOverlap = 0;
	for (const group of Object.values(tree.nodes)) {
		if (!isGroup(group) || group.parentId === null || !group.detached)
			continue;
		const tabIds = new Set(
			getDescendantTabs(tree, group.id).map((tab) => tab.tabId),
		);
		let overlap = 0;
		for (const tabId of nativeTabIds) {
			if (tabIds.has(tabId)) overlap += 1;
		}
		if (overlap > bestOverlap) {
			best = group;
			bestOverlap = overlap;
		}
	}
	return best;
}

function nearestNativeGroupTab(
	tree: WindowTree,
	nativeTab: NativeTab,
	sortedTabs: NativeTab[],
	tabNodeIdByNativeId: Map<number, NodeId>,
	excluded: Set<NodeId>,
): { tab: TabNode; before: boolean } | null {
	const index = sortedTabs.findIndex((tab) => tab.id === nativeTab.id);
	if (index === -1) return null;
	const candidateNode = (tab: NativeTab): TabNode | null => {
		if (tab.id === nativeTab.id) return null;
		if (tab.groupId !== nativeTab.groupId) return null;
		if (tab.pinned !== nativeTab.pinned) return null;
		const nodeId = tabNodeIdByNativeId.get(tab.id);
		if (!nodeId || excluded.has(nodeId)) return null;
		const node = tree.nodes[nodeId];
		return node && isTab(node) ? node : null;
	};
	for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
		const tab = candidateNode(sortedTabs[cursor]);
		if (tab) return { tab, before: false };
	}
	for (let cursor = index + 1; cursor < sortedTabs.length; cursor += 1) {
		const tab = candidateNode(sortedTabs[cursor]);
		if (tab) return { tab, before: true };
	}
	return null;
}

/**
 * Best-effort match for a tab that has no session identity yet (for example a
 * legacy persisted tree restored after Firefox cleared session values). The
 * score favours an exact URL and then an exact title; a tie is treated as
 * ambiguous and left unmatched so unrelated tabs are not merged.
 */
function fingerprintScore(node: TabNode, native: NativeTab): number {
	const urlMatch = node.url !== "" && node.url === native.url;
	const titleMatch =
		node.title !== "" && node.title === (native.title || native.url);
	if (!urlMatch && !titleMatch) return 0;
	let score = 0;
	if (urlMatch) score += 100;
	if (titleMatch) score += 20;
	if (node.pinned === native.pinned) score += 2;
	return score;
}

function matchTabsToNodes(
	tree: WindowTree,
	sortedTabs: NativeTab[],
	allowNumericTabIds: boolean,
): {
	nodeIdByNativeId: Map<number, NodeId>;
	matchedNodeIds: Set<NodeId>;
} {
	const nodeIdByNativeId = new Map<number, NodeId>();
	const matchedNodeIds = new Set<NodeId>();
	const tabNodes = Object.values(tree.nodes).filter(isTab);

	const match = (nativeId: number, node: TabNode): void => {
		nodeIdByNativeId.set(nativeId, node.id);
		matchedNodeIds.add(node.id);
	};

	for (const nativeTab of sortedTabs) {
		if (!nativeTab.stableId) continue;
		const node = tree.nodes[nativeTab.stableId];
		if (node && isTab(node) && !matchedNodeIds.has(node.id)) {
			match(nativeTab.id, node);
		}
	}

	const nodeByTabId = new Map<number, TabNode>();
	for (const node of tabNodes) {
		if (!nodeByTabId.has(node.tabId)) nodeByTabId.set(node.tabId, node);
	}
	if (allowNumericTabIds) {
		for (const nativeTab of sortedTabs) {
			if (nodeIdByNativeId.has(nativeTab.id)) continue;
			const node = nodeByTabId.get(nativeTab.id);
			if (node && !matchedNodeIds.has(node.id)) {
				match(nativeTab.id, node);
			}
		}
	}

	for (const nativeTab of sortedTabs) {
		if (nodeIdByNativeId.has(nativeTab.id)) continue;
		let best: { node: TabNode; score: number } | null = null;
		let tied = false;
		for (const node of tabNodes) {
			if (matchedNodeIds.has(node.id)) continue;
			const score = fingerprintScore(node, nativeTab);
			if (score === 0) continue;
			if (!best || score > best.score) {
				best = { node, score };
				tied = false;
			} else if (score === best.score) {
				tied = true;
			}
		}
		if (best && !tied) match(nativeTab.id, best.node);
	}

	return { nodeIdByNativeId, matchedNodeIds };
}

export function reconcileTree(
	tree: WindowTree,
	snapshot: NativeSnapshot,
	options: ReconcileOptions = DEFAULT_RECONCILE_OPTIONS,
): ReconcileResult {
	let next = cloneWindowTree(tree);
	const warnings: string[] = [];
	const addedTabIds: NodeId[] = [];
	const removedTabIds: NodeId[] = [];
	let changed = false;

	const sortedTabs = [...snapshot.tabs].sort((a, b) => a.index - b.index);
	const indexByTabId = new Map(sortedTabs.map((tab) => [tab.id, tab.index]));
	const nativeGroupById = new Map(
		snapshot.groups.map((group) => [group.id, group]),
	);
	const allowNumericTabIds =
		options.sessionId === undefined || tree.sessionId === options.sessionId;
	const { nodeIdByNativeId: tabNodeIdByNativeId, matchedNodeIds } =
		matchTabsToNodes(next, sortedTabs, allowNumericTabIds);
	if (options.sessionId !== undefined) {
		next.sessionId = options.sessionId;
	}

	for (const node of Object.values(next.nodes)) {
		if (!isTab(node)) continue;
		if (matchedNodeIds.has(node.id)) continue;
		next = deleteNode(next, node.id, "delete");
		removedTabIds.push(node.id);
		changed = true;
	}

	for (const nativeTab of sortedTabs) {
		const nodeId = tabNodeIdByNativeId.get(nativeTab.id);
		if (!nodeId) continue;
		const node = next.nodes[nodeId];
		if (!isTab(node)) continue;
		const patch: Partial<TabNode> = {};
		if (node.tabId !== nativeTab.id) patch.tabId = nativeTab.id;
		if (node.title !== (nativeTab.title || nativeTab.url || "New tab")) {
			patch.title = nativeTab.title || nativeTab.url || "New tab";
		}
		if (node.url !== nativeTab.url) patch.url = nativeTab.url;
		if (node.favIconUrl !== nativeTab.favIconUrl) {
			patch.favIconUrl = nativeTab.favIconUrl;
		}
		if (node.pinned !== nativeTab.pinned) patch.pinned = nativeTab.pinned;
		const splitViewId = normalizeSplitViewId(nativeTab.splitViewId);
		if (node.splitViewId !== splitViewId) patch.splitViewId = splitViewId;
		if (node.cookieStoreId !== nativeTab.cookieStoreId) {
			patch.cookieStoreId = nativeTab.cookieStoreId;
		}
		if (node.discarded !== nativeTab.discarded) {
			patch.discarded = nativeTab.discarded;
		}
		if (node.audible !== nativeTab.audible)
			patch.audible = nativeTab.audible;
		if (node.muted !== nativeTab.muted) patch.muted = nativeTab.muted;
		if (node.virtualPlacement && nativeTab.groupId !== -1) {
			patch.virtualPlacement = false;
		}
		if (Object.keys(patch).length > 0) {
			touchNode(
				next,
				nodeId,
				(current) => ({ ...current, ...patch }) as TabNode,
			);
			changed = true;
		}
	}

	for (const nativeTab of sortedTabs) {
		if (tabNodeIdByNativeId.has(nativeTab.id)) continue;
		const node = createTabNode(next, nativeTab);
		next.nodes[node.id] = node;
		insertNode(next, node.id, null, next.root.length);
		tabNodeIdByNativeId.set(nativeTab.id, node.id);
		addedTabIds.push(node.id);
		changed = true;
	}

	const addedTabNodeIds = new Set(addedTabIds);

	const ignoredNativeGroupTreeIds = new Map<number, NodeId>();
	const autoDetachedGroupIds = new Set<NodeId>();
	for (const node of Object.values(next.nodes)) {
		if (isGroup(node) && node.detachedBy === "native-missing") {
			autoDetachedGroupIds.add(node.id);
		}
	}
	for (const node of Object.values(next.nodes)) {
		if (!isGroup(node) || node.nativeGroupId === null) continue;
		if (node.parentId !== null) {
			ignoredNativeGroupTreeIds.set(node.nativeGroupId, node.id);
			if (bindNativeGroup(next, node.id, null, true)) changed = true;
		}
	}

	for (const node of Object.values(next.nodes)) {
		if (!isGroup(node) || node.nativeGroupId === null) continue;
		if (!nativeGroupById.has(node.nativeGroupId)) {
			const nativeId = node.nativeGroupId;
			if (!node.detached) autoDetachedGroupIds.add(node.id);
			if (bindNativeGroup(next, node.id, null, true, "native-missing")) {
				changed = true;
			}
			if (!options.keepVirtualGroups) {
				next = deleteNode(
					next,
					node.id,
					"reparent",
					options.maxGroupDepth,
				);
				warnings.push(
					`Native group ${nativeId} disappeared; removed its AC-GroupTree group`,
				);
			} else {
				warnings.push(
					`Native group ${nativeId} disappeared; kept a virtual AC-GroupTree group`,
				);
			}
			changed = true;
			continue;
		}
		const nativeGroup = nativeGroupById.get(node.nativeGroupId);
		if (!nativeGroup) continue;
		const patch: Partial<GroupNode> = {};
		if (
			options.syncNativeTitles &&
			node.title !== nativeTitle(nativeGroup)
		) {
			patch.title = nativeTitle(nativeGroup);
		}
		if (options.syncNativeGroups && node.color !== nativeGroup.color) {
			patch.color = nativeGroup.color;
		}
		if (
			options.syncNativeCollapse &&
			node.collapsed !== nativeGroup.collapsed
		) {
			patch.collapsed = nativeGroup.collapsed;
		}
		if (node.detached) patch.detached = false;
		if (Object.keys(patch).length > 0) {
			touchNode(
				next,
				node.id,
				(current) =>
					({
						...current,
						...patch,
					}) as GroupNode,
			);
			changed = true;
		}
	}

	const mappedNativeIds = new Set(
		Object.keys(next.nativeGroupMap).map((id) => Number(id)),
	);

	for (const nativeGroup of snapshot.groups) {
		if (mappedNativeIds.has(nativeGroup.id)) continue;
		if (ignoredNativeGroupTreeIds.has(nativeGroup.id)) continue;
		const nativeTabIds = new Set(
			sortedTabs
				.filter((tab) => tab.groupId === nativeGroup.id)
				.map((tab) => tab.id),
		);
		const detached = findDetachedGroup(next, nativeGroup, nativeTabIds);
		if (detached && !autoDetachedGroupIds.has(detached.id)) {
			ignoredNativeGroupTreeIds.set(nativeGroup.id, detached.id);
			continue;
		}
		const nested = findNestedOwnerGroup(next, nativeTabIds);
		if (nested) {
			ignoredNativeGroupTreeIds.set(nativeGroup.id, nested.id);
			continue;
		}
		const adoptable = findAdoptableGroup(
			next,
			nativeGroup,
			nativeTabIds,
			autoDetachedGroupIds,
		);
		if (adoptable) {
			if (bindNativeGroup(next, adoptable.id, nativeGroup.id, false)) {
				changed = true;
			}
			mappedNativeIds.add(nativeGroup.id);
			continue;
		}
		const node = createGroupNode(next, nativeGroup);
		next.nodes[node.id] = node;
		insertNode(next, node.id, null, next.root.length);
		bindNativeGroup(next, node.id, nativeGroup.id, false);
		mappedNativeIds.add(nativeGroup.id);
		changed = true;
	}

	if (rebuildNativeGroupMap(next)) changed = true;

	for (const nativeTab of sortedTabs) {
		const nodeId = tabNodeIdByNativeId.get(nativeTab.id);
		if (!nodeId) continue;
		const node = next.nodes[nodeId];
		if (!isTab(node)) continue;
		let desiredParent: NodeId | null | undefined;

		if (nativeTab.pinned) {
			desiredParent = null;
		} else if (nativeTab.groupId !== -1) {
			const mappedGroupId = next.nativeGroupMap[nativeTab.groupId];
			if (mappedGroupId) {
				if (
					node.parentId !== mappedGroupId &&
					!isDescendant(next, mappedGroupId, node.id)
				) {
					desiredParent = mappedGroupId;
				}
			} else if (ignoredNativeGroupTreeIds.has(nativeTab.groupId)) {
				const nestedGroupId = ignoredNativeGroupTreeIds.get(
					nativeTab.groupId,
				);
				if (
					nestedGroupId &&
					node.parentId !== nestedGroupId &&
					!isDescendant(next, nestedGroupId, node.id)
				) {
					const top = topLevelGroupForNode(next, nestedGroupId);
					desiredParent =
						top && top.nativeGroupId !== null && !top.detached
							? top.id
							: null;
				}
			} else {
				desiredParent = null;
			}
		} else {
			const top = topLevelGroupForNode(next, node.id);
			if (
				!node.virtualPlacement &&
				top &&
				top.nativeGroupId !== null &&
				!top.detached
			) {
				desiredParent = null;
			}
		}

		if (desiredParent !== undefined && desiredParent !== node.parentId) {
			const index =
				desiredParent === null
					? next.root.length
					: getChildren(next, desiredParent).length;
			moveNodeToParent(
				next,
				node.id,
				desiredParent,
				index,
				options.maxGroupDepth,
			);
			changed = true;
		}
	}

	for (const nativeTab of sortedTabs) {
		const nodeId = tabNodeIdByNativeId.get(nativeTab.id);
		if (!nodeId || !addedTabNodeIds.has(nodeId)) continue;
		if (nativeTab.pinned || nativeTab.groupId === -1) continue;
		const node = next.nodes[nodeId];
		if (!isTab(node)) continue;
		const neighbor = nearestNativeGroupTab(
			next,
			nativeTab,
			sortedTabs,
			tabNodeIdByNativeId,
			addedTabNodeIds,
		);
		if (!neighbor || neighbor.tab.parentId === null) continue;
		if (node.parentId === neighbor.tab.parentId) continue;
		const index =
			indexOfNode(next, neighbor.tab.id) + (neighbor.before ? 0 : 1);
		moveNodeToParent(
			next,
			node.id,
			neighbor.tab.parentId,
			index,
			options.maxGroupDepth,
		);
		changed = true;
	}

	if (sortChildrenByNativeOrder(next, indexByTabId)) changed = true;
	if (normalizeSplitViews(next, indexByTabId, warnings)) changed = true;
	if (sortChildrenByNativeOrder(next, indexByTabId)) changed = true;
	if (rebuildNativeGroupMap(next)) changed = true;

	if (changed && next.revision === tree.revision) next.revision += 1;
	assertValidTree(next);
	return {
		tree: next,
		changed,
		warnings,
		addedTabIds,
		removedTabIds,
	};
}
