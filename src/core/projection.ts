import { TreeInvariantError } from "./errors";
import { getDescendantTabs, getTopLevelGroups } from "./tree";
import type {
	NativeSnapshot,
	ProjectedGroup,
	Projection,
	SyncPlan,
	TabNode,
	WindowTree,
} from "./types";
import { isGroup, isTab } from "./types";

export interface ProjectionOptions {
	preferNativeOrder?: boolean;
	syncNativeTitles?: boolean;
	syncNativeCollapse?: boolean;
}

export function projectWindow(
	tree: WindowTree,
	snapshot?: NativeSnapshot,
	options: ProjectionOptions = {},
): Projection {
	const preferNativeOrder = options.preferNativeOrder ?? true;
	const pinnedTabs: TabNode[] = [];
	const rootTabIds: number[] = [];
	const groups: ProjectedGroup[] = [];
	const desiredOrder: number[] = [];
	const seenTabIds = new Set<number>();
	const indexByTabId = snapshot
		? new Map(snapshot.tabs.map((tab) => [tab.id, tab.index]))
		: null;

	const hasNestedGroup = (groupId: string): boolean => {
		const group = tree.nodes[groupId];
		if (!isGroup(group)) return false;
		return group.children.some((childId) => isGroup(tree.nodes[childId]));
	};

	const inNativeOrder = (tabs: TabNode[]): TabNode[] => {
		if (!indexByTabId) return tabs;
		return [...tabs].sort((left, right) => {
			const leftIndex =
				indexByTabId.get(left.tabId) ?? Number.MAX_SAFE_INTEGER;
			const rightIndex =
				indexByTabId.get(right.tabId) ?? Number.MAX_SAFE_INTEGER;
			return leftIndex - rightIndex;
		});
	};

	const addTabId = (tab: TabNode): void => {
		if (seenTabIds.has(tab.tabId)) {
			throw new TreeInvariantError([
				`Tab ${tab.id} with native id ${tab.tabId} appears more than once in the projection`,
			]);
		}
		seenTabIds.add(tab.tabId);
		desiredOrder.push(tab.tabId);
	};

	for (const rootId of tree.root) {
		const node = tree.nodes[rootId];
		if (isTab(node) && node.pinned) {
			pinnedTabs.push(node);
		}
	}
	for (const tab of pinnedTabs) {
		addTabId(tab);
	}

	for (const rootId of tree.root) {
		const node = tree.nodes[rootId];
		if (!node) continue;
		if (isTab(node)) {
			if (node.pinned) continue;
			rootTabIds.push(node.tabId);
			addTabId(node);
			continue;
		}
		if (!isGroup(node)) continue;
		const descendantTabs = getDescendantTabs(tree, node.id).filter(
			(tab) => !tab.pinned,
		);
		const tabs =
			preferNativeOrder && !node.detached && hasNestedGroup(node.id)
				? inNativeOrder(descendantTabs)
				: descendantTabs;
		if (node.detached) {
			for (const tab of tabs) {
				rootTabIds.push(tab.tabId);
				addTabId(tab);
			}
			continue;
		}
		if (tabs.length === 0) continue;
		groups.push({
			treeGroupId: node.id,
			nativeGroupId: node.nativeGroupId,
			title: node.title,
			color: node.color,
			collapsed: node.collapsed,
			tabIds: tabs.map((tab) => tab.tabId),
		});
		for (const tab of tabs) addTabId(tab);
	}

	return {
		windowId: snapshot?.windowId ?? tree.windowId,
		groups,
		rootTabIds,
		desiredOrder,
	};
}

export function diffProjection(
	tree: WindowTree,
	snapshot: NativeSnapshot,
	options: ProjectionOptions = {},
): SyncPlan {
	const projection = projectWindow(tree, snapshot, options);
	const nativeGroupIds = new Set(snapshot.groups.map((group) => group.id));
	const nativeGroupById = new Map(
		snapshot.groups.map((group) => [group.id, group]),
	);
	const nativeTabById = new Map(snapshot.tabs.map((tab) => [tab.id, tab]));

	const createGroups: ProjectedGroup[] = [];
	const updateGroups: SyncPlan["updateGroups"] = [];
	const addTabsToGroup: SyncPlan["addTabsToGroup"] = [];
	const mappedNativeIds = new Set<number>();

	for (const group of projection.groups) {
		const existing =
			group.nativeGroupId !== null
				? nativeGroupById.get(group.nativeGroupId)
				: undefined;
		if (!existing) {
			createGroups.push(group);
			continue;
		}
		mappedNativeIds.add(existing.id);
		const update: SyncPlan["updateGroups"][number] = {
			nativeGroupId: existing.id,
		};
		if (
			(options.syncNativeTitles ?? true) &&
			existing.title !== group.title
		) {
			update.title = group.title;
		}
		if (existing.color !== group.color) {
			update.color = group.color;
		}
		if (
			(options.syncNativeCollapse ?? true) &&
			existing.collapsed !== group.collapsed
		) {
			update.collapsed = group.collapsed;
		}
		if (Object.keys(update).length > 1) {
			updateGroups.push(update);
		}
		const missing = group.tabIds.filter(
			(tabId) => nativeTabById.get(tabId)?.groupId !== existing.id,
		);
		if (missing.length > 0) {
			addTabsToGroup.push({
				treeGroupId: group.treeGroupId,
				nativeGroupId: existing.id,
				tabIds: missing,
			});
		}
	}

	const ungroupTabIds = projection.rootTabIds.filter((tabId) => {
		const tab = nativeTabById.get(tabId);
		return tab !== undefined && tab.groupId !== -1;
	});

	const obsoleteNativeGroupIds = snapshot.groups
		.map((group) => group.id)
		.filter((id) => !mappedNativeIds.has(id) && nativeGroupIds.has(id));

	return {
		createGroups,
		updateGroups,
		addTabsToGroup,
		ungroupTabIds,
		obsoleteNativeGroupIds,
		desiredOrder: projection.desiredOrder,
	};
}

export function isProjectionEmpty(tree: WindowTree): boolean {
	return Object.values(tree.nodes).length === 0;
}

export function getProjectedGroups(tree: WindowTree): ProjectedGroup[] {
	return getTopLevelGroups(tree)
		.map((group) => {
			if (group.detached) return null;
			const tabs = getDescendantTabs(tree, group.id).filter(
				(tab) => !tab.pinned,
			);
			if (tabs.length === 0) return null;
			return {
				treeGroupId: group.id,
				nativeGroupId: group.nativeGroupId,
				title: group.title,
				color: group.color,
				collapsed: group.collapsed,
				tabIds: tabs.map((tab) => tab.tabId),
			} satisfies ProjectedGroup;
		})
		.filter((group): group is ProjectedGroup => group !== null);
}
