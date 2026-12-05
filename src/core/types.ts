export const SCHEMA_VERSION = 1;

export const GROUP_COLORS = [
  "blue",
  "cyan",
  "gray",
  "green",
  "orange",
  "pink",
  "purple",
  "red",
  "yellow",
] as const;

export type GroupColor = (typeof GROUP_COLORS)[number];

export type NodeId = string;
export type WindowKey = string;

export type TagScope = "tab" | "url";

export interface GroupNode {
  kind: "group";
  id: NodeId;
  windowKey: WindowKey;
  parentId: NodeId | null;
  children: NodeId[];
  title: string;
  color: GroupColor;
  collapsed: boolean;
  tags: string[];
  nativeGroupId: number | null;
  detached: boolean;
  createdAt: number;
  updatedAt: number;
  revision: number;
}

export interface TabNode {
  kind: "tab";
  id: NodeId;
  windowKey: WindowKey;
  parentId: NodeId | null;
  tabId: number;
  url: string;
  title: string;
  favIconUrl: string;
  pinned: boolean;
  splitViewId: number | null;
  cookieStoreId: string;
  discarded: boolean;
  audible: boolean;
  muted: boolean;
  tags: string[];
  tagScope: TagScope;
  createdAt: number;
  updatedAt: number;
  revision: number;
}

export type TreeNode = GroupNode | TabNode;

export interface WindowTree {
  windowKey: WindowKey;
  windowId: number;
  isPrivate: boolean;
  root: NodeId[];
  nodes: Record<NodeId, TreeNode>;
  nativeGroupMap: Record<number, NodeId>;
  revision: number;
}

export interface TagMeta {
  name: string;
  color: string | null;
  createdAt: number;
  updatedAt: number;
}

export interface UrlTagBinding {
  tags: string[];
  updatedAt: number;
}

export interface Tombstone {
  deletedAt: number;
  groupId: NodeId | null;
}

export interface Settings {
  onboarding: {
    setupComplete: boolean;
  };
  appearance: {
    mode: "nova" | "classic" | "custom";
    theme: "auto" | "light" | "dark";
    density: "compact" | "comfortable" | "spacious";
    tabStripMode: boolean;
    hideNativeTabs: boolean;
    showFavicons: boolean;
    showUrls: boolean;
    showTagChips: boolean;
    groupLabelStyle: "pill" | "dot" | "folder";
  };
  behavior: {
    syncNativeGroups: boolean;
    syncNativeCollapse: boolean;
    syncNativeTitles: boolean;
    keepVirtualGroups: boolean;
    maxGroupDepth: number;
    closeGroupConfirmThreshold: number;
  };
  tags: {
    includeGroupTagsInSearch: boolean;
    includeUrlTagsInSearch: boolean;
    defaultTabTagScope: TagScope;
  };
  search: {
    scope: "window" | "all-windows";
    fuzzy: boolean;
    resultLimit: number;
    showSearchHistory: boolean;
  };
  data: {
    persistPrivateWindows: false;
    tombstoneDays: number;
    autoBackup: boolean;
  };
}

export interface AppState {
  schemaVersion: number;
  revision: number;
  windows: Record<WindowKey, WindowTree>;
  urlTags: Record<string, UrlTagBinding>;
  tagRegistry: Record<string, TagMeta>;
  settings: Settings;
  tombstones: Record<string, Tombstone>;
}

export interface NativeTab {
  id: number;
  windowId: number;
  index: number;
  groupId: number;
  pinned: boolean;
  active: boolean;
  title: string;
  url: string;
  favIconUrl: string;
  discarded: boolean;
  audible: boolean;
  muted: boolean;
  splitViewId: number | null;
  cookieStoreId: string;
}

export interface NativeGroup {
  id: number;
  windowId: number;
  title: string;
  color: GroupColor;
  collapsed: boolean;
}

export interface NativeSnapshot {
  windowId: number;
  tabs: NativeTab[];
  groups: NativeGroup[];
}

export interface ProjectedGroup {
  treeGroupId: NodeId;
  nativeGroupId: number | null;
  title: string;
  color: GroupColor;
  collapsed: boolean;
  tabIds: number[];
}

export interface Projection {
  windowId: number;
  groups: ProjectedGroup[];
  rootTabIds: number[];
  desiredOrder: number[];
}

export interface SyncPlan {
  createGroups: ProjectedGroup[];
  updateGroups: Array<{
    nativeGroupId: number;
    title: string;
    color: GroupColor;
    collapsed: boolean;
  }>;
  addTabsToGroup: Array<{
    treeGroupId: NodeId;
    nativeGroupId: number;
    tabIds: number[];
  }>;
  ungroupTabIds: number[];
  obsoleteNativeGroupIds: number[];
  desiredOrder: number[];
}

export interface ReconcileResult {
  tree: WindowTree;
  changed: boolean;
  warnings: string[];
  addedTabIds: NodeId[];
  removedTabIds: NodeId[];
}

export type SearchKind = "tab" | "group";

export interface SearchDoc {
  id: NodeId;
  kind: SearchKind;
  windowKey: WindowKey;
  title: string;
  url: string;
  host: string;
  tags: string[];
  groupPath: string;
  groupTitles: string[];
  pinned: boolean;
  collapsed: boolean;
  active: boolean;
  unloaded: boolean;
  tabId: number | null;
  favIconUrl: string;
  updatedAt: number;
}

export interface SearchResult {
  doc: SearchDoc;
  score: number;
}

export const DEFAULT_SETTINGS: Settings = {
  onboarding: {
    setupComplete: false,
  },
  appearance: {
    mode: "nova",
    theme: "auto",
    density: "comfortable",
    tabStripMode: true,
    hideNativeTabs: true,
    showFavicons: true,
    showUrls: false,
    showTagChips: true,
    groupLabelStyle: "pill",
  },
  behavior: {
    syncNativeGroups: true,
    syncNativeCollapse: true,
    syncNativeTitles: true,
    keepVirtualGroups: true,
    maxGroupDepth: 8,
    closeGroupConfirmThreshold: 10,
  },
  tags: {
    includeGroupTagsInSearch: true,
    includeUrlTagsInSearch: true,
    defaultTabTagScope: "tab",
  },
  search: {
    scope: "window",
    fuzzy: true,
    resultLimit: 200,
    showSearchHistory: false,
  },
  data: {
    persistPrivateWindows: false,
    tombstoneDays: 30,
    autoBackup: true,
  },
};

export function cloneSettings(settings: Settings): Settings {
  return {
    onboarding: { ...settings.onboarding },
    appearance: { ...settings.appearance },
    behavior: { ...settings.behavior },
    tags: { ...settings.tags },
    search: { ...settings.search },
    data: { ...settings.data },
  };
}

export function isGroup(node: TreeNode | undefined): node is GroupNode {
  return node?.kind === "group";
}

export function isTab(node: TreeNode | undefined): node is TabNode {
  return node?.kind === "tab";
}
