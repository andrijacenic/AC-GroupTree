import type { BrowserApi, BrowserTab, BrowserTabGroup } from "@/browser/api";
import { diffProjection } from "@/core/projection";
import { isGroupColor } from "@/core/settings";
import type {
  GroupColor,
  NativeGroup,
  NativeSnapshot,
  NativeTab,
  SyncPlan,
  WindowTree,
} from "@/core/types";

export interface NativeSyncOptions {
  syncNativeTitles: boolean;
  syncNativeCollapse: boolean;
}

export interface AppliedSync {
  createdGroups: Array<{ treeGroupId: string; nativeGroupId: number }>;
  warnings: string[];
}

export interface NativeSyncResult {
  snapshot: NativeSnapshot;
  plan: SyncPlan;
  applied: AppliedSync;
}

function toNativeTab(tab: BrowserTab): NativeTab {
  return {
    id: tab.id,
    windowId: tab.windowId,
    index: tab.index,
    groupId: tab.groupId ?? -1,
    pinned: tab.pinned,
    active: tab.active,
    title: tab.title,
    url: tab.url,
    favIconUrl: tab.favIconUrl ?? "",
    discarded: tab.discarded,
    audible: tab.audible,
    muted: tab.muted,
    splitViewId:
      typeof tab.splitViewId === "number" && tab.splitViewId >= 0
        ? tab.splitViewId
        : null,
    cookieStoreId: tab.cookieStoreId || "firefox-default",
  };
}

function toNativeGroup(group: BrowserTabGroup): NativeGroup {
  return {
    id: group.id,
    windowId: group.windowId,
    title: group.title,
    color: isGroupColor(group.color) ? group.color : "blue",
    collapsed: group.collapsed,
  };
}

export async function takeNativeSnapshot(
  api: BrowserApi,
  windowId: number,
): Promise<NativeSnapshot> {
  const [tabs, groups] = await Promise.all([
    api.tabs.query({ windowId }),
    api.tabGroups.query({ windowId }),
  ]);
  return {
    windowId,
    tabs: tabs.map(toNativeTab).sort((a, b) => a.index - b.index),
    groups: groups.map(toNativeGroup),
  };
}

function groupTabsInSnapshot(
  snapshot: NativeSnapshot,
  nativeGroupId: number,
): number[] {
  return snapshot.tabs
    .filter((tab) => tab.groupId === nativeGroupId)
    .map((tab) => tab.id);
}

export async function applySyncPlan(
  api: BrowserApi,
  plan: SyncPlan,
  snapshot: NativeSnapshot,
  options: NativeSyncOptions,
): Promise<AppliedSync> {
  const warnings: string[] = [];
  const createdGroups: AppliedSync["createdGroups"] = [];

  for (const nativeGroupId of plan.obsoleteNativeGroupIds) {
    const tabIds = groupTabsInSnapshot(snapshot, nativeGroupId);
    if (tabIds.length > 0) {
      try {
        await api.tabs.ungroup(tabIds);
      } catch (error) {
        warnings.push(
          `Could not dissolve native group ${nativeGroupId}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  }

  for (const group of plan.createGroups) {
    if (group.tabIds.length === 0) {
      warnings.push(`Skipped empty native group "${group.title}"`);
      continue;
    }
    try {
      const nativeGroupId = await api.tabs.group({
        tabIds: group.tabIds,
        createProperties: { windowId: snapshot.windowId },
      });
      const update: {
        title: string;
        color: GroupColor;
        collapsed?: boolean;
      } = {
        title: group.title,
        color: group.color,
      };
      if (options.syncNativeCollapse) update.collapsed = group.collapsed;
      await api.tabGroups.update(nativeGroupId, update);
      createdGroups.push({
        treeGroupId: group.treeGroupId,
        nativeGroupId,
      });
    } catch (error) {
      warnings.push(
        `Could not create native group "${group.title}": ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  for (const update of plan.updateGroups) {
    const props: { title?: string; color?: GroupColor; collapsed?: boolean } =
      {};
    if (options.syncNativeTitles) props.title = update.title;
    props.color = update.color;
    if (options.syncNativeCollapse) props.collapsed = update.collapsed;
    if (Object.keys(props).length === 0) continue;
    try {
      await api.tabGroups.update(update.nativeGroupId, props);
    } catch (error) {
      warnings.push(
        `Could not update native group ${update.nativeGroupId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  for (const addition of plan.addTabsToGroup) {
    if (addition.tabIds.length === 0) continue;
    try {
      await api.tabs.group({
        tabIds: addition.tabIds,
        groupId: addition.nativeGroupId,
      });
    } catch (error) {
      warnings.push(
        `Could not add tabs to native group ${addition.nativeGroupId}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  const ungroupIds = [...new Set(plan.ungroupTabIds)];
  if (ungroupIds.length > 0) {
    try {
      await api.tabs.ungroup(ungroupIds);
    } catch (error) {
      warnings.push(
        `Could not ungroup tabs: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  const pinned = new Set(
    snapshot.tabs.filter((tab) => tab.pinned).map((tab) => tab.id),
  );
  const unpinnedOrder = plan.desiredOrder.filter((tabId) => !pinned.has(tabId));
  const currentOrder = snapshot.tabs
    .filter((tab) => !tab.pinned)
    .sort((a, b) => a.index - b.index)
    .map((tab) => tab.id);
  const orderChanged =
    unpinnedOrder.length !== currentOrder.length ||
    unpinnedOrder.some((tabId, index) => tabId !== currentOrder[index]);
  if (unpinnedOrder.length > 0 && orderChanged) {
    try {
      await api.tabs.move(unpinnedOrder, {
        index: plan.desiredOrder.length - unpinnedOrder.length,
        windowId: snapshot.windowId,
      });
    } catch (error) {
      warnings.push(
        `Could not reorder native tabs: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  return { createdGroups, warnings };
}

export async function syncWindowToNative(
  api: BrowserApi,
  tree: WindowTree,
  windowId: number,
  options: NativeSyncOptions,
): Promise<NativeSyncResult> {
  const snapshot = await takeNativeSnapshot(api, windowId);
  const plan = diffProjection(tree, snapshot);
  const applied = await applySyncPlan(api, plan, snapshot, options);
  const finalSnapshot = await takeNativeSnapshot(api, windowId);
  return { snapshot: finalSnapshot, plan, applied };
}
