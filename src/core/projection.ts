import { TreeInvariantError } from "./errors";
import {
  getDescendantTabs,
  getTopLevelGroups,
} from "./tree";
import type {
  NativeSnapshot,
  ProjectedGroup,
  Projection,
  SyncPlan,
  TabNode,
  WindowTree,
} from "./types";
import { isGroup, isTab } from "./types";

export function projectWindow(
  tree: WindowTree,
  snapshot?: NativeSnapshot,
): Projection {
  const pinnedTabs: TabNode[] = [];
  const rootTabIds: number[] = [];
  const groups: ProjectedGroup[] = [];
  const desiredOrder: number[] = [];
  const seenTabIds = new Set<number>();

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
    const tabs = getDescendantTabs(tree, node.id).filter((tab) => !tab.pinned);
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
): SyncPlan {
  const projection = projectWindow(tree, snapshot);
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
    if (
      existing.title !== group.title ||
      existing.color !== group.color ||
      existing.collapsed !== group.collapsed
    ) {
      updateGroups.push({
        nativeGroupId: existing.id,
        title: group.title,
        color: group.color,
        collapsed: group.collapsed,
      });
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
