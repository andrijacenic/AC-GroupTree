import { newId } from "./ids";
import {
	CycleError,
	InvalidTargetError,
	MaxGroupDepthError,
	NodeNotFoundError,
	PinnedTabGroupedError,
} from "./errors";
import {
	GROUP_COLORS,
	type GroupColor,
	type GroupNode,
	type NodeId,
	type TabNode,
	type TagScope,
	type TreeNode,
	type WindowTree,
	isGroup,
	isTab,
} from "./types";

export type DropPosition = "before" | "after" | "into";

export const DEFAULT_MAX_GROUP_DEPTH = 8;

export interface CreateGroupInput {
	id?: NodeId;
	title?: string;
	color?: GroupColor;
	parentId?: NodeId | null;
	collapsed?: boolean;
	tags?: string[];
}

export interface CreateTabInput {
	id?: NodeId;
	tabId: number;
	title?: string;
	url?: string;
	favIconUrl?: string;
	parentId?: NodeId | null;
	pinned?: boolean;
	splitViewId?: number | null;
	cookieStoreId?: string;
	discarded?: boolean;
	audible?: boolean;
	muted?: boolean;
	tags?: string[];
	tagScope?: TagScope;
}

export interface MoveNodeInput {
	nodeId: NodeId;
	targetId: NodeId;
	position: DropPosition;
}

function timestamp(): number {
	return Date.now();
}

export function createWindowTree(
	windowKey: string,
	windowId = -1,
	isPrivate = false,
	sessionId?: string,
): WindowTree {
	return {
		windowKey,
		windowId,
		isPrivate,
		sessionId,
		root: [],
		nodes: {},
		nativeGroupMap: {},
		revision: 0,
	};
}

export function cloneWindowTree(tree: WindowTree): WindowTree {
	return {
		...tree,
		root: [...tree.root],
		nodes: { ...tree.nodes },
		nativeGroupMap: { ...tree.nativeGroupMap },
	};
}

export function requireNode(tree: WindowTree, nodeId: NodeId): TreeNode {
	const node = tree.nodes[nodeId];
	if (!node) throw new NodeNotFoundError(nodeId);
	return node;
}

export function getNode(
	tree: WindowTree,
	nodeId: NodeId | null | undefined,
): TreeNode | undefined {
	if (!nodeId) return undefined;
	return tree.nodes[nodeId];
}

export function getChildren(tree: WindowTree, groupId: NodeId): NodeId[] {
	const node = requireNode(tree, groupId);
	if (!isGroup(node)) {
		throw new InvalidTargetError(`Node ${groupId} is not a group`);
	}
	return node.children;
}

export function getParentId(tree: WindowTree, nodeId: NodeId): NodeId | null {
	return requireNode(tree, nodeId).parentId;
}

export function getSiblings(tree: WindowTree, nodeId: NodeId): NodeId[] {
	const node = requireNode(tree, nodeId);
	return node.parentId === null
		? tree.root
		: getChildren(tree, node.parentId);
}

export function indexOfNode(tree: WindowTree, nodeId: NodeId): number {
	const node = requireNode(tree, nodeId);
	return node.parentId === null
		? tree.root.indexOf(nodeId)
		: getChildren(tree, node.parentId).indexOf(nodeId);
}

export function touchNode(
	tree: WindowTree,
	nodeId: NodeId,
	updater: (node: TreeNode) => TreeNode,
): TreeNode {
	const current = requireNode(tree, nodeId);
	const updated = updater(current);
	tree.nodes[nodeId] = {
		...updated,
		updatedAt: timestamp(),
		revision: current.revision + 1,
	} as TreeNode;
	tree.revision += 1;
	return tree.nodes[nodeId];
}

function cloneGroupWithChildren(
	tree: WindowTree,
	groupId: NodeId,
	children: NodeId[],
): GroupNode {
	const group = requireNode(tree, groupId);
	if (!isGroup(group)) {
		throw new InvalidTargetError(`Node ${groupId} is not a group`);
	}
	const updated: GroupNode = {
		...group,
		children,
		updatedAt: timestamp(),
		revision: group.revision + 1,
	};
	tree.nodes[groupId] = updated;
	tree.revision += 1;
	return updated;
}

export function detachNode(tree: WindowTree, nodeId: NodeId): TreeNode {
	const node = requireNode(tree, nodeId);
	if (node.parentId === null) {
		tree.root = tree.root.filter((id) => id !== nodeId);
	} else {
		const parent = requireNode(tree, node.parentId);
		if (!isGroup(parent)) {
			throw new InvalidTargetError(
				`Parent ${node.parentId} of ${nodeId} is not a group`,
			);
		}
		cloneGroupWithChildren(
			tree,
			parent.id,
			parent.children.filter((id) => id !== nodeId),
		);
	}
	const detached = { ...node, parentId: null } as TreeNode;
	tree.nodes[nodeId] = detached;
	tree.revision += 1;
	return detached;
}

function assertCanInsert(
	tree: WindowTree,
	nodeId: NodeId,
	parentId: NodeId | null,
	maxGroupDepth = DEFAULT_MAX_GROUP_DEPTH,
): void {
	const node = requireNode(tree, nodeId);
	if (node.windowKey !== tree.windowKey) {
		throw new InvalidTargetError(
			`Node ${nodeId} belongs to another window`,
		);
	}
	if (isTab(node) && node.pinned && parentId !== null) {
		throw new PinnedTabGroupedError();
	}
	if (isGroup(node) && parentId !== null) {
		if (parentId === nodeId || isDescendant(tree, nodeId, parentId)) {
			throw new CycleError();
		}
	}
	if (parentId !== null) {
		const parent = requireNode(tree, parentId);
		if (!isGroup(parent)) {
			throw new InvalidTargetError(`Node ${parentId} is not a group`);
		}
		if (parent.windowKey !== tree.windowKey) {
			throw new InvalidTargetError(
				`Parent ${parentId} belongs to another window`,
			);
		}
		if (isGroup(node)) {
			const parentDepth = getDepth(tree, parentId) + 1;
			const subtreeHeight = getGroupSubtreeHeight(tree, nodeId);
			const nextBottom = parentDepth + subtreeHeight;
			if (nextBottom > maxGroupDepth) {
				const attached = isAttachedToParent(tree, node);
				const currentBottom = getDepth(tree, nodeId) + subtreeHeight;
				if (!attached || nextBottom > currentBottom) {
					throw new MaxGroupDepthError(maxGroupDepth);
				}
			}
		}
	}
}

function isAttachedToParent(tree: WindowTree, node: TreeNode): boolean {
	if (node.parentId === null) return tree.root.includes(node.id);
	const parent = tree.nodes[node.parentId];
	return isGroup(parent) && parent.children.includes(node.id);
}

function getGroupSubtreeHeight(tree: WindowTree, nodeId: NodeId): number {
	const node = requireNode(tree, nodeId);
	if (!isGroup(node)) return 0;
	let deepestChild = 0;
	for (const childId of node.children) {
		const child = tree.nodes[childId];
		if (child && isGroup(child)) {
			deepestChild = Math.max(
				deepestChild,
				getGroupSubtreeHeight(tree, childId),
			);
		}
	}
	return 1 + deepestChild;
}

function clampIndex(index: number, length: number): number {
	if (!Number.isFinite(index)) return length;
	return Math.max(0, Math.min(index, length));
}

export function insertNode(
	tree: WindowTree,
	nodeId: NodeId,
	parentId: NodeId | null,
	index: number,
	maxGroupDepth = DEFAULT_MAX_GROUP_DEPTH,
): WindowTree {
	assertCanInsert(tree, nodeId, parentId, maxGroupDepth);
	const node = requireNode(tree, nodeId);
	const siblings =
		parentId === null ? tree.root : getChildren(tree, parentId);
	const currentIndex = indexOfNode(tree, nodeId);
	const sameParent = currentIndex !== -1 && node.parentId === parentId;
	const targetIndex = clampIndex(
		index,
		siblings.length - (sameParent ? 1 : 0),
	);
	if (currentIndex !== -1) {
		detachNode(tree, nodeId);
	}
	const next: TreeNode = {
		...node,
		parentId,
		updatedAt: timestamp(),
		revision: node.revision + 1,
	} as TreeNode;
	tree.nodes[nodeId] = next;
	if (parentId === null) {
		tree.root.splice(targetIndex, 0, nodeId);
	} else {
		const children = [...getChildren(tree, parentId)];
		children.splice(targetIndex, 0, nodeId);
		cloneGroupWithChildren(tree, parentId, children);
	}
	tree.revision += 1;
	return tree;
}

export function moveNodeToParent(
	tree: WindowTree,
	nodeId: NodeId,
	parentId: NodeId | null,
	index: number,
	maxGroupDepth = DEFAULT_MAX_GROUP_DEPTH,
): WindowTree {
	const node = requireNode(tree, nodeId);
	if (isTab(node) && node.splitViewId !== null) {
		return moveSplitPairToParent(
			tree,
			node,
			parentId,
			index,
			maxGroupDepth,
		);
	}
	assertDoesNotSplitPair(tree, nodeId, parentId, index);
	const oldParent = node.parentId;
	const oldIndex = indexOfNode(tree, nodeId);
	if (oldParent === parentId) {
		const targetIndex = clampIndex(index, getSiblings(tree, nodeId).length);
		if (oldIndex === targetIndex) return tree;
		assertCanInsert(tree, nodeId, parentId, maxGroupDepth);
		const adjusted = oldIndex < targetIndex ? targetIndex - 1 : targetIndex;
		insertNode(tree, nodeId, parentId, adjusted, maxGroupDepth);
		return tree;
	}
	assertCanInsert(tree, nodeId, parentId, maxGroupDepth);
	insertNode(tree, nodeId, parentId, index, maxGroupDepth);
	return tree;
}

function findSplitPartner(tree: WindowTree, tab: TabNode): TabNode | undefined {
	if (tab.splitViewId === null) return undefined;
	return Object.values(tree.nodes).find(
		(candidate): candidate is TabNode =>
			isTab(candidate) &&
			candidate.id !== tab.id &&
			candidate.splitViewId === tab.splitViewId,
	);
}

function assertDoesNotSplitPair(
	tree: WindowTree,
	nodeId: NodeId,
	parentId: NodeId | null,
	index: number,
): void {
	const siblings =
		parentId === null ? tree.root : getChildren(tree, parentId);
	const node = requireNode(tree, nodeId);
	let list = siblings;
	let insertAt: number;
	if (node.parentId === parentId) {
		const oldIndex = indexOfNode(tree, nodeId);
		const targetIndex = clampIndex(index, siblings.length);
		insertAt = oldIndex < targetIndex ? targetIndex - 1 : targetIndex;
		list = siblings.filter((id) => id !== nodeId);
	} else {
		insertAt = clampIndex(index, siblings.length);
	}
	if (insertAt <= 0 || insertAt >= list.length) return;
	const left = tree.nodes[list[insertAt - 1]];
	const right = tree.nodes[list[insertAt]];
	if (
		isTab(left) &&
		isTab(right) &&
		left.splitViewId !== null &&
		left.splitViewId === right.splitViewId
	) {
		throw new InvalidTargetError(
			`Cannot insert between split view ${left.splitViewId} tabs`,
		);
	}
}

function moveSplitPairToParent(
	tree: WindowTree,
	dragged: TabNode,
	parentId: NodeId | null,
	index: number,
	maxGroupDepth: number,
): WindowTree {
	const partner = findSplitPartner(tree, dragged);
	if (!partner) {
		clearSplitViewPartners(tree, [dragged]);
		return moveNodeToParent(
			tree,
			dragged.id,
			parentId,
			index,
			maxGroupDepth,
		);
	}
	const siblings =
		parentId === null ? tree.root : getChildren(tree, parentId);
	const draggedInside = dragged.parentId === parentId;
	const partnerInside = partner.parentId === parentId;
	if (draggedInside !== partnerInside) {
		const anchor = draggedInside ? dragged : partner;
		const mover = draggedInside ? partner : dragged;
		const anchorIndex = siblings.indexOf(anchor.id);
		const insertAt = index > anchorIndex ? anchorIndex + 1 : anchorIndex;
		assertCanInsert(tree, mover.id, parentId, maxGroupDepth);
		detachNode(tree, mover.id);
		insertNode(tree, mover.id, parentId, insertAt, maxGroupDepth);
		return tree;
	}
	const currentSiblings =
		dragged.parentId === null
			? tree.root
			: getChildren(tree, dragged.parentId);
	const draggedIndex = currentSiblings.indexOf(dragged.id);
	const partnerIndex = currentSiblings.indexOf(partner.id);
	const first = draggedIndex < partnerIndex ? dragged : partner;
	const second = first === dragged ? partner : dragged;
	const clamped = clampIndex(index, siblings.length);
	let list = siblings;
	let insertAt = clamped;
	if (dragged.parentId === parentId) {
		let removedBefore = 0;
		for (let i = 0; i < clamped; i += 1) {
			if (siblings[i] === first.id || siblings[i] === second.id) {
				removedBefore += 1;
			}
		}
		list = siblings.filter((id) => id !== first.id && id !== second.id);
		insertAt = clamped - removedBefore;
	}
	if (insertAt > 0 && insertAt < list.length) {
		const left = tree.nodes[list[insertAt - 1]];
		const right = tree.nodes[list[insertAt]];
		if (
			isTab(left) &&
			isTab(right) &&
			left.splitViewId !== null &&
			left.splitViewId === right.splitViewId
		) {
			throw new InvalidTargetError(
				`Cannot insert between split view ${left.splitViewId} tabs`,
			);
		}
	}
	if (dragged.parentId === parentId) {
		const currentInsert = siblings.indexOf(first.id);
		if (currentInsert === insertAt) return tree;
	}
	assertCanInsert(tree, first.id, parentId, maxGroupDepth);
	assertCanInsert(tree, second.id, parentId, maxGroupDepth);
	detachNode(tree, first.id);
	detachNode(tree, second.id);
	insertNode(tree, first.id, parentId, insertAt, maxGroupDepth);
	insertNode(tree, second.id, parentId, insertAt + 1, maxGroupDepth);
	return tree;
}

export function moveNode(
	tree: WindowTree,
	input: MoveNodeInput,
	maxGroupDepth = DEFAULT_MAX_GROUP_DEPTH,
): WindowTree {
	const target = requireNode(tree, input.targetId);
	if (input.position === "into") {
		if (!isGroup(target)) {
			throw new InvalidTargetError(
				`Cannot drop into non-group node ${input.targetId}`,
			);
		}
		return moveNodeToParent(
			tree,
			input.nodeId,
			target.id,
			target.children.length,
			maxGroupDepth,
		);
	}
	const parentId = target.parentId;
	const targetIndex = indexOfNode(tree, target.id);
	const index = input.position === "after" ? targetIndex + 1 : targetIndex;
	const node = requireNode(tree, input.nodeId);
	if (node.parentId === parentId) {
		const current = indexOfNode(tree, input.nodeId);
		if (current === index || current + 1 === index) {
			return tree;
		}
	}
	return moveNodeToParent(tree, input.nodeId, parentId, index, maxGroupDepth);
}

export function createGroup(
	tree: WindowTree,
	input: CreateGroupInput = {},
	maxGroupDepth = DEFAULT_MAX_GROUP_DEPTH,
): { tree: WindowTree; group: GroupNode } {
	const next = cloneWindowTree(tree);
	const id = input.id ?? newId("g");
	if (next.nodes[id]) {
		throw new InvalidTargetError(`Node ${id} already exists`);
	}
	const parentId = input.parentId ?? null;
	if (parentId !== null) {
		const parent = requireNode(next, parentId);
		if (!isGroup(parent)) {
			throw new InvalidTargetError(`Node ${parentId} is not a group`);
		}
	}
	const siblings =
		parentId === null ? next.root : getChildren(next, parentId);
	const group: GroupNode = {
		kind: "group",
		id,
		windowKey: next.windowKey,
		parentId,
		children: [],
		title: input.title?.trim() || `Group ${siblings.length + 1}`,
		color:
			input.color ?? GROUP_COLORS[siblings.length % GROUP_COLORS.length],
		collapsed: input.collapsed ?? false,
		tags: input.tags ? [...input.tags] : [],
		nativeGroupId: null,
		detached: false,
		createdAt: timestamp(),
		updatedAt: timestamp(),
		revision: 0,
	};
	next.nodes[id] = group;
	insertNode(next, id, parentId, siblings.length, maxGroupDepth);
	return { tree: next, group: next.nodes[id] as GroupNode };
}

export function createTab(
	tree: WindowTree,
	input: CreateTabInput,
): { tree: WindowTree; tab: TabNode } {
	const next = cloneWindowTree(tree);
	const id = input.id ?? newId("t");
	if (next.nodes[id]) {
		throw new InvalidTargetError(`Node ${id} already exists`);
	}
	const parentId = input.pinned ? null : (input.parentId ?? null);
	if (parentId !== null) {
		const parent = requireNode(next, parentId);
		if (!isGroup(parent)) {
			throw new InvalidTargetError(`Node ${parentId} is not a group`);
		}
	}
	const tab: TabNode = {
		kind: "tab",
		id,
		windowKey: next.windowKey,
		parentId,
		tabId: input.tabId,
		url: input.url ?? "",
		title: input.title?.trim() || input.url || "New tab",
		favIconUrl: input.favIconUrl ?? "",
		pinned: input.pinned ?? false,
		splitViewId: input.splitViewId ?? null,
		cookieStoreId: input.cookieStoreId ?? "firefox-default",
		discarded: input.discarded ?? false,
		audible: input.audible ?? false,
		muted: input.muted ?? false,
		tags: input.tags ? [...input.tags] : [],
		tagScope: input.tagScope ?? "tab",
		createdAt: timestamp(),
		updatedAt: timestamp(),
		revision: 0,
	};
	next.nodes[id] = tab;
	const siblings =
		parentId === null ? next.root : getChildren(next, parentId);
	insertNode(next, id, parentId, siblings.length);
	return { tree: next, tab: next.nodes[id] as TabNode };
}

export function renameGroup(
	tree: WindowTree,
	groupId: NodeId,
	title: string,
): WindowTree {
	const next = cloneWindowTree(tree);
	const trimmed = title.trim();
	if (!trimmed) throw new InvalidTargetError("Group title cannot be empty");
	touchNode(next, groupId, (node) => {
		if (!isGroup(node)) throw new InvalidTargetError("Node is not a group");
		return { ...node, title: trimmed.slice(0, 120) };
	});
	return next;
}

export function setGroupColor(
	tree: WindowTree,
	groupId: NodeId,
	color: GroupColor,
): WindowTree {
	const next = cloneWindowTree(tree);
	touchNode(next, groupId, (node) => {
		if (!isGroup(node)) throw new InvalidTargetError("Node is not a group");
		return { ...node, color };
	});
	return next;
}

export function setGroupCollapsed(
	tree: WindowTree,
	groupId: NodeId,
	collapsed: boolean,
): WindowTree {
	const next = cloneWindowTree(tree);
	touchNode(next, groupId, (node) => {
		if (!isGroup(node)) throw new InvalidTargetError("Node is not a group");
		return { ...node, collapsed };
	});
	return next;
}

export function setNodeTags(
	tree: WindowTree,
	nodeId: NodeId,
	tags: string[],
): WindowTree {
	const next = cloneWindowTree(tree);
	touchNode(
		next,
		nodeId,
		(node) => ({ ...node, tags: [...tags] }) as TreeNode,
	);
	return next;
}

export function deleteNode(
	tree: WindowTree,
	nodeId: NodeId,
	mode: "reparent" | "delete" = "delete",
	maxGroupDepth = DEFAULT_MAX_GROUP_DEPTH,
): WindowTree {
	const next = cloneWindowTree(tree);
	const node = requireNode(next, nodeId);
	if (isTab(node)) {
		detachNode(next, nodeId);
		delete next.nodes[nodeId];
		clearSplitViewPartners(next, [node]);
		next.revision += 1;
		return next;
	}
	const parentId = node.parentId;
	const index = indexOfNode(next, nodeId);
	const children = [...node.children];
	const removedIdSet =
		mode === "delete"
			? new Set([nodeId, ...collectDescendantIds(next, nodeId)])
			: new Set([nodeId]);
	const removedNodes = [...removedIdSet].map((id) => next.nodes[id]);
	if (mode === "reparent") {
		let insertIndex = index;
		for (const childId of children) {
			insertNode(next, childId, parentId, insertIndex, maxGroupDepth);
			insertIndex += 1;
		}
		detachNode(next, nodeId);
		delete next.nodes[nodeId];
	} else {
		detachNode(next, nodeId);
		for (const id of removedIdSet) delete next.nodes[id];
	}
	purgeNativeGroupMap(next, removedNodes);
	clearSplitViewPartners(next, removedNodes.filter(isTab));
	next.revision += 1;
	return next;
}

function purgeNativeGroupMap(tree: WindowTree, removedNodes: TreeNode[]): void {
	const removedIds = new Set(removedNodes.map((node) => node.id));
	for (const [nativeId, treeGroupId] of Object.entries(tree.nativeGroupMap)) {
		if (removedIds.has(treeGroupId) || !tree.nodes[treeGroupId]) {
			delete tree.nativeGroupMap[Number(nativeId)];
		}
	}
}

function clearSplitViewPartners(
	tree: WindowTree,
	removedTabs: TabNode[],
): void {
	const splitViewIds = new Set(
		removedTabs
			.map((tab) => tab.splitViewId)
			.filter((id): id is number => id !== null),
	);
	if (splitViewIds.size === 0) return;
	for (const node of Object.values(tree.nodes)) {
		if (
			isTab(node) &&
			node.splitViewId !== null &&
			splitViewIds.has(node.splitViewId)
		) {
			touchNode(
				tree,
				node.id,
				(current) =>
					({
						...current,
						splitViewId: null,
					}) as TabNode,
			);
		}
	}
}

export function groupTabs(
	tree: WindowTree,
	tabNodeIds: NodeId[],
	options: { id?: NodeId; title?: string; parentId?: NodeId | null } = {},
	maxGroupDepth = DEFAULT_MAX_GROUP_DEPTH,
): { tree: WindowTree; group: GroupNode } {
	const unique = [...new Set(tabNodeIds)];
	if (unique.length === 0) {
		throw new InvalidTargetError("No tabs selected");
	}
	const selected = [...unique];
	for (const id of unique) {
		const node = requireNode(tree, id);
		if (!isTab(node))
			throw new InvalidTargetError(`Node ${id} is not a tab`);
		if (node.splitViewId !== null) {
			const partner = Object.values(tree.nodes).find(
				(candidate): candidate is TabNode =>
					isTab(candidate) &&
					candidate.id !== node.id &&
					candidate.splitViewId === node.splitViewId,
			);
			if (partner && !selected.includes(partner.id)) {
				selected.push(partner.id);
			}
		}
	}
	for (const id of selected) {
		const node = requireNode(tree, id);
		if (isTab(node) && node.pinned) throw new PinnedTabGroupedError();
	}
	const parentId =
		options.parentId !== undefined
			? options.parentId
			: getNearestCommonParent(tree, selected);
	const order = flattenNodeIds(tree);
	const ordered = selected
		.slice()
		.sort((a, b) => order.indexOf(a) - order.indexOf(b));
	let next = tree;
	const { tree: withGroup, group } = createGroup(
		next,
		{
			id: options.id,
			title: options.title,
			parentId,
		},
		maxGroupDepth,
	);
	next = withGroup;
	for (const tabId of ordered) {
		const groupNode = next.nodes[group.id];
		const length = isGroup(groupNode) ? groupNode.children.length : 0;
		next = moveNodeToParent(next, tabId, group.id, length, maxGroupDepth);
	}
	return { tree: next, group: next.nodes[group.id] as GroupNode };
}

export function getAncestorIds(tree: WindowTree, nodeId: NodeId): NodeId[] {
	const result: NodeId[] = [];
	let current = requireNode(tree, nodeId).parentId;
	while (current !== null) {
		result.unshift(current);
		current = requireNode(tree, current).parentId;
	}
	return result;
}

export function getGroupPath(tree: WindowTree, groupId: NodeId): GroupNode[] {
	const ancestors = getAncestorIds(tree, groupId);
	return [...ancestors, groupId].map((id) => {
		const node = requireNode(tree, id);
		if (!isGroup(node))
			throw new InvalidTargetError(`Node ${id} is not a group`);
		return node;
	});
}

export function getGroupPathString(tree: WindowTree, groupId: NodeId): string {
	return getGroupPath(tree, groupId)
		.map((group) => group.title)
		.join(" / ");
}

export function getDepth(tree: WindowTree, nodeId: NodeId): number {
	return getAncestorIds(tree, nodeId).length;
}

export function isDescendant(
	tree: WindowTree,
	ancestorId: NodeId,
	nodeId: NodeId,
): boolean {
	let current: NodeId | null = requireNode(tree, nodeId).parentId;
	while (current !== null) {
		if (current === ancestorId) return true;
		current = requireNode(tree, current).parentId;
	}
	return false;
}

export function getDescendantTabs(
	tree: WindowTree,
	groupId: NodeId,
): TabNode[] {
	const result: TabNode[] = [];
	const walk = (id: NodeId): void => {
		const node = requireNode(tree, id);
		if (isTab(node)) {
			result.push(node);
			return;
		}
		for (const childId of node.children) walk(childId);
	};
	for (const childId of getChildren(tree, groupId)) walk(childId);
	return result;
}

export function getDescendantGroups(
	tree: WindowTree,
	groupId: NodeId,
): GroupNode[] {
	const result: GroupNode[] = [];
	const walk = (id: NodeId): void => {
		const node = requireNode(tree, id);
		if (!isGroup(node)) return;
		result.push(node);
		for (const childId of node.children) walk(childId);
	};
	for (const childId of getChildren(tree, groupId)) walk(childId);
	return result;
}

export function countDescendantTabs(tree: WindowTree, groupId: NodeId): number {
	return getDescendantTabs(tree, groupId).length;
}

export function collectDescendantIds(
	tree: WindowTree,
	nodeId: NodeId,
): NodeId[] {
	const result: NodeId[] = [];
	const walk = (id: NodeId): void => {
		result.push(id);
		const node = requireNode(tree, id);
		if (isGroup(node)) {
			for (const childId of node.children) walk(childId);
		}
	};
	const node = requireNode(tree, nodeId);
	if (isGroup(node)) {
		for (const childId of node.children) walk(childId);
	}
	return result;
}

export function getNearestCommonParent(
	tree: WindowTree,
	nodeIds: NodeId[],
): NodeId | null {
	if (nodeIds.length === 0) return null;
	const nodes = nodeIds.map((id) => requireNode(tree, id));
	if (nodes.length === 1) return nodes[0].parentId;
	const firstChain = [
		nodes[0].id,
		...getAncestorIds(tree, nodes[0].id).reverse(),
	];
	for (const candidate of firstChain) {
		const allMatch = nodes.every(
			(node) =>
				node.id === candidate || isDescendant(tree, candidate, node.id),
		);
		if (allMatch) return candidate;
	}
	return null;
}

export function flattenNodeIds(tree: WindowTree): NodeId[] {
	const result: NodeId[] = [];
	const walk = (id: NodeId): void => {
		result.push(id);
		const node = requireNode(tree, id);
		if (isGroup(node)) {
			for (const childId of node.children) walk(childId);
		}
	};
	for (const id of tree.root) walk(id);
	return result;
}

export function getAllNodes(tree: WindowTree): TreeNode[] {
	return Object.values(tree.nodes);
}

export function findTabByTabId(
	tree: WindowTree,
	tabId: number,
): TabNode | undefined {
	return Object.values(tree.nodes).find(
		(node): node is TabNode => isTab(node) && node.tabId === tabId,
	);
}

export function findTabByUrl(
	tree: WindowTree,
	url: string,
): TabNode | undefined {
	return Object.values(tree.nodes).find(
		(node): node is TabNode => isTab(node) && node.url === url,
	);
}

type TabRuntimePatch = Partial<
	Pick<
		TabNode,
		| "url"
		| "title"
		| "favIconUrl"
		| "pinned"
		| "splitViewId"
		| "cookieStoreId"
		| "discarded"
		| "audible"
		| "muted"
		| "tabId"
	>
>;

export function updateTabRuntime(
	tree: WindowTree,
	tabId: number,
	patch: TabRuntimePatch,
): WindowTree {
	const node = findTabByTabId(tree, tabId);
	if (!node) return tree;
	return applyTabRuntimePatch(tree, node, patch);
}

export function updateTabRuntimeById(
	tree: WindowTree,
	nodeId: NodeId,
	patch: TabRuntimePatch,
): WindowTree {
	const node = requireNode(tree, nodeId);
	if (!isTab(node)) return tree;
	return applyTabRuntimePatch(tree, node, patch);
}

function applyTabRuntimePatch(
	tree: WindowTree,
	node: TabNode,
	patch: TabRuntimePatch,
): WindowTree {
	if (node.windowKey !== tree.windowKey) {
		throw new InvalidTargetError(
			`Tab ${node.id} belongs to another window`,
		);
	}
	const oldSplitViewId = node.splitViewId;
	const next = cloneWindowTree(tree);
	touchNode(
		next,
		node.id,
		(current) => ({ ...current, ...patch }) as TreeNode,
	);

	const splitChanged = Object.hasOwn(patch, "splitViewId");
	let tab = next.nodes[node.id] as TabNode;

	if (tab.pinned) {
		if (splitChanged && patch.splitViewId !== null) {
			throw new InvalidTargetError(
				"Pinned tabs cannot be in a split view",
			);
		}
		if (oldSplitViewId !== null) {
			clearSplitViewPartners(next, [node]);
		}
		tab = next.nodes[node.id] as TabNode;
		if (tab.parentId !== null) {
			moveNodeToParent(next, node.id, null, next.root.length);
		}
		return next;
	}

	if (!splitChanged) return next;

	if (tab.splitViewId !== null && tab.splitViewId < 0) {
		touchNode(
			next,
			node.id,
			(current) =>
				({
					...current,
					splitViewId: null,
				}) as TabNode,
		);
	}
	tab = next.nodes[node.id] as TabNode;

	if (tab.splitViewId === null) {
		if (oldSplitViewId !== null) {
			clearSplitViewPartners(next, [node]);
		}
		return next;
	}

	if (tab.splitViewId === tab.tabId) {
		throw new InvalidTargetError(
			"A split view cannot pair a tab with itself",
		);
	}
	if (oldSplitViewId !== null && oldSplitViewId !== tab.splitViewId) {
		clearSplitViewPartners(next, [node]);
	}

	const partners = Object.values(next.nodes).filter(
		(candidate): candidate is TabNode =>
			isTab(candidate) &&
			candidate.id !== node.id &&
			candidate.splitViewId === tab.splitViewId,
	);
	if (partners.length !== 1) {
		throw new InvalidTargetError(
			`Split view ${tab.splitViewId} needs exactly one partner tab`,
		);
	}
	const partner = partners[0];
	if (partner.pinned) {
		throw new InvalidTargetError(
			`Split view partner ${partner.id} is pinned`,
		);
	}
	if (partner.windowKey !== tab.windowKey) {
		throw new InvalidTargetError(
			`Split view partner ${partner.id} belongs to another window`,
		);
	}
	if (partner.parentId !== tab.parentId) {
		throw new InvalidTargetError(
			`Split view partner ${partner.id} is in a different parent`,
		);
	}
	const tabIndex = indexOfNode(next, tab.id);
	const partnerIndex = indexOfNode(next, partner.id);
	if (Math.abs(tabIndex - partnerIndex) !== 1) {
		throw new InvalidTargetError(
			`Split view partner ${partner.id} is not adjacent`,
		);
	}
	return next;
}

export function removeTabByTabId(tree: WindowTree, tabId: number): WindowTree {
	const node = findTabByTabId(tree, tabId);
	if (!node) return tree;
	return deleteNode(tree, node.id, "delete");
}

export function setNativeGroupId(
	tree: WindowTree,
	groupId: NodeId,
	nativeGroupId: number | null,
): WindowTree {
	const next = cloneWindowTree(tree);
	const target = requireNode(next, groupId);
	if (!isGroup(target)) throw new InvalidTargetError("Node is not a group");

	const conflictingGroups =
		nativeGroupId === null
			? []
			: Object.values(next.nodes).filter(
					(node): node is GroupNode =>
						isGroup(node) &&
						node.id !== groupId &&
						node.nativeGroupId === nativeGroupId,
				);
	const staleMapKeys = Object.entries(next.nativeGroupMap)
		.filter(([, treeId]) => treeId === groupId)
		.map(([nativeId]) => Number(nativeId));
	const hasStaleMap = staleMapKeys.some((key) => key !== nativeGroupId);
	const targetNeedsUpdate =
		target.nativeGroupId !== nativeGroupId ||
		(nativeGroupId !== null && target.detached);
	const mapNeedsUpdate =
		(nativeGroupId !== null &&
			next.nativeGroupMap[nativeGroupId] !== groupId) ||
		hasStaleMap;

	if (
		conflictingGroups.length === 0 &&
		!targetNeedsUpdate &&
		!mapNeedsUpdate
	) {
		return next;
	}

	for (const conflict of conflictingGroups) {
		for (const [nativeId, treeId] of Object.entries(next.nativeGroupMap)) {
			if (treeId === conflict.id) {
				delete next.nativeGroupMap[Number(nativeId)];
			}
		}
		touchNode(next, conflict.id, (node) => {
			if (!isGroup(node))
				throw new InvalidTargetError("Node is not a group");
			return { ...node, nativeGroupId: null };
		});
	}
	for (const nativeId of staleMapKeys) {
		if (nativeId !== nativeGroupId) {
			delete next.nativeGroupMap[nativeId];
		}
	}
	if (targetNeedsUpdate) {
		touchNode(next, groupId, (node) => {
			if (!isGroup(node))
				throw new InvalidTargetError("Node is not a group");
			return {
				...node,
				nativeGroupId,
				detached: nativeGroupId === null ? node.detached : false,
				detachedBy:
					nativeGroupId === null ? node.detachedBy : undefined,
			};
		});
	}
	if (nativeGroupId !== null) {
		next.nativeGroupMap[nativeGroupId] = groupId;
	}
	return next;
}

export function getTopLevelGroups(tree: WindowTree): GroupNode[] {
	return tree.root
		.map((id) => tree.nodes[id])
		.filter((node): node is GroupNode => isGroup(node));
}

export function getRootTabs(tree: WindowTree): TabNode[] {
	return tree.root
		.map((id) => tree.nodes[id])
		.filter((node): node is TabNode => isTab(node));
}

export function sortRootByNativeOrder(
	tree: WindowTree,
	priority: (node: TreeNode) => number,
): WindowTree {
	const next = cloneWindowTree(tree);
	next.root.sort((a, b) => {
		const nodeA = next.nodes[a];
		const nodeB = next.nodes[b];
		const pinnedA = isTab(nodeA) && nodeA.pinned ? 0 : 1;
		const pinnedB = isTab(nodeB) && nodeB.pinned ? 0 : 1;
		if (pinnedA !== pinnedB) return pinnedA - pinnedB;
		return priority(nodeA) - priority(nodeB);
	});
	next.revision += 1;
	return next;
}
