import {
  createGroup,
  createTab,
  createWindowTree,
  setNativeGroupId,
} from "@/core/tree";
import type {
  GroupColor,
  GroupNode,
  NativeGroup,
  NativeSnapshot,
  NativeTab,
  TabNode,
  WindowTree,
} from "@/core/types";

export function emptyTree(windowKey = "w1", windowId = 1): WindowTree {
  return createWindowTree(windowKey, windowId);
}

export function withGroup(
  tree: WindowTree,
  options: {
    id?: string;
    title?: string;
    color?: GroupColor;
    parentId?: string | null;
    collapsed?: boolean;
    tags?: string[];
    nativeGroupId?: number | null;
  } = {},
): { tree: WindowTree; group: GroupNode } {
  const created = createGroup(tree, {
    id: options.id,
    title: options.title,
    color: options.color,
    parentId: options.parentId,
    collapsed: options.collapsed,
    tags: options.tags,
  });
  if (options.nativeGroupId === undefined || options.nativeGroupId === null) {
    return created;
  }
  return {
    tree: setNativeGroupId(created.tree, created.group.id, options.nativeGroupId),
    group: created.tree.nodes[created.group.id] as GroupNode,
  };
}

export function withTab(
  tree: WindowTree,
  options: {
    id?: string;
    tabId: number;
    title?: string;
    url?: string;
    favIconUrl?: string;
    parentId?: string | null;
    pinned?: boolean;
    splitViewId?: number | null;
    discarded?: boolean;
    tags?: string[];
  } = { tabId: 1 },
): { tree: WindowTree; tab: TabNode } {
  return createTab(tree, options);
}

export function nativeTab(
  id: number,
  overrides: Partial<NativeTab> = {},
): NativeTab {
  return {
    id,
    windowId: 1,
    index: id - 1,
    groupId: -1,
    pinned: false,
    active: false,
    title: `Tab ${id}`,
    url: `https://example.com/${id}`,
    favIconUrl: "",
    discarded: false,
    audible: false,
    muted: false,
    splitViewId: null,
    cookieStoreId: "firefox-default",
    ...overrides,
  };
}

export function nativeGroup(
  id: number,
  overrides: Partial<NativeGroup> = {},
): NativeGroup {
  return {
    id,
    windowId: 1,
    title: `Group ${id}`,
    color: "blue",
    collapsed: false,
    ...overrides,
  };
}

export function snapshot(
  tabs: NativeTab[],
  groups: NativeGroup[] = [],
  windowId = 1,
): NativeSnapshot {
  return { windowId, tabs, groups };
}
