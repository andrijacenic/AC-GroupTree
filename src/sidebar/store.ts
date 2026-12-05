import { createEffect, createMemo, createSignal } from "solid-js";
import type {
  AppState,
  GroupColor,
  GroupNode,
  NodeId,
  SearchResult,
  TabNode,
  TagScope,
  TreeNode,
  WindowTree,
} from "@/core/types";
import { DEFAULT_SETTINGS, isGroup, isTab } from "@/core/types";
import {
  findTabByTabId,
  getAncestorIds,
  getGroupPathString,
} from "@/core/tree";
import { normalizeUrl } from "@/core/tags";
import type {
  CommandName,
  PublicState,
  SearchCommandResult,
  Settings,
  WindowKey,
} from "@/shared/messages";
import { TAB_MENU_IDS } from "@/shared/menus";
import type { CommandOutcome, SidebarApi } from "./api";
import {
  countGroupTabs,
  countTreeNodes,
  flattenVisibleTree,
  type TreeRow,
} from "./tree-flatten";

export type SearchScope = "window" | "all-windows";

export interface SidebarStats {
  tabs: number;
  groups: number;
}

function extractNodeId(data: unknown): NodeId | null {
  if (typeof data === "string") return data;
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  for (const key of ["id", "groupId", "nodeId", "tabNodeId"]) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  for (const key of ["group", "tab", "node"]) {
    const value = record[key];
    if (value && typeof value === "object") {
      const id = (value as { id?: unknown }).id;
      if (typeof id === "string") return id;
    }
  }
  return null;
}

function scopeFromSettings(settings: Settings | undefined): SearchScope {
  return settings?.search.scope === "all-windows" ? "all-windows" : "window";
}

export function createSidebarStore(api: SidebarApi) {
  const [publicState, setPublicState] = createSignal<PublicState | null>(null);
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal<string | null>(null);
  const [selectedId, setSelectedId] = createSignal<NodeId | null>(null);
  const [searchQuery, setSearchQuerySignal] = createSignal("");
  const [searchScope, setSearchScopeSignal] = createSignal<SearchScope>(
    scopeFromSettings(DEFAULT_SETTINGS),
  );
  const [searchResults, setSearchResults] = createSignal<SearchResult[]>([]);
  const [searchLoading, setSearchLoading] = createSignal(false);
  const [scrollTarget, setScrollTarget] = createSignal<{
    nodeId: NodeId;
    focus: boolean;
  } | null>(null);
  const [detailsOpen, setDetailsOpen] = createSignal(false);
  const [pendingRenameId, setPendingRenameId] = createSignal<NodeId | null>(
    null,
  );
  const [groupPickerTabId, setGroupPickerTabId] = createSignal<NodeId | null>(
    null,
  );
  let menuContextTabId: number | null = null;
  let lastActiveTabId: number | null = null;

  const tree = createMemo<WindowTree | null>(() => {
    const current = publicState();
    if (!current) return null;
    return (
      current.state.windows[current.windowKey] ??
      Object.values(current.state.windows)[0] ??
      null
    );
  });

  const windowKey = createMemo<WindowKey | null>(
    () => tree()?.windowKey ?? publicState()?.windowKey ?? null,
  );
  const windowId = createMemo<number | null>(
    () => publicState()?.windowId ?? null,
  );
  const activeTabId = createMemo<number | null>(
    () => publicState()?.activeTabId ?? null,
  );
  const settings = createMemo<Settings>(
    () => publicState()?.state.settings ?? DEFAULT_SETTINGS,
  );
  const tagRegistry = createMemo(
    () => publicState()?.state.tagRegistry ?? {},
  );
  const rows = createMemo<TreeRow[]>(() => {
    const current = tree();
    return current ? flattenVisibleTree(current) : [];
  });
  const selectedNode = createMemo<TreeNode | undefined>(() => {
    const id = selectedId();
    const current = tree();
    if (!id || !current) return undefined;
    return current.nodes[id];
  });
  const groupPickerTab = createMemo<TabNode | undefined>(() => {
    const id = groupPickerTabId();
    const current = tree();
    if (!id || !current) return undefined;
    const node = current.nodes[id];
    return isTab(node) ? node : undefined;
  });
  const stats = createMemo<SidebarStats>(() => {
    const current = tree();
    return current ? countTreeNodes(current) : { tabs: 0, groups: 0 };
  });

  function applyPublicState(next: PublicState): void {
    const previous = publicState();
    setPublicState(next);
    setError(null);
    setLoading(false);
    setSelectedId((current) => {
      if (!current) return current;
      const nextTree = next.state.windows[next.windowKey];
      return nextTree?.nodes[current] ? current : null;
    });
    if (!previous) {
      setSearchScopeSignal(scopeFromSettings(next.state.settings));
    }
  }

  async function refresh(): Promise<void> {
    setLoading(true);
    const currentWindowId = await api.currentWindowId();
    const result = await api.getState(currentWindowId);
    if (result.ok) {
      const next = result.publicState;
      if (next) {
        applyPublicState(next);
      } else {
        setError("AC-GroupTree did not return window state.");
      }
    } else {
      setError(result.error);
    }
    setLoading(false);
  }

  function setMenuItemsVisible(visible: boolean): void {
    const menus = api.menus;
    if (!menus) return;
    for (const id of TAB_MENU_IDS) {
      void menus.update(id, { visible }).catch(() => {});
    }
  }

  function prepareTabMenu(tabId: number): void {
    menuContextTabId = tabId;
    setMenuItemsVisible(true);
    void api.send("menu:context", { tabId });
  }

  function handleMenuShown(): void {
    if (menuContextTabId === null) {
      setMenuItemsVisible(false);
      api.menus?.refresh?.();
      return;
    }
    setMenuItemsVisible(true);
    api.menus?.refresh?.();
  }

  function handleMenuHidden(): void {
    menuContextTabId = null;
    setMenuItemsVisible(false);
  }

  function start(): () => void {
    const unsubscribeState = api.subscribe(applyPublicState);
    const unsubscribeMenu = api.subscribeMenuActions((message) => {
      if (message.windowKey !== windowKey()) return;
      const node = tree()?.nodes[message.nodeId];
      if (!isTab(node)) return;
      if (message.action === "add-to-new-group") {
        void createGroupFromTab(node);
        return;
      }
      openGroupPicker(node);
    });
    api.menus?.onShown.addListener(handleMenuShown);
    api.menus?.onHidden.addListener(handleMenuHidden);
    void refresh();
    return () => {
      unsubscribeState();
      unsubscribeMenu();
      api.menus?.onShown.removeListener(handleMenuShown);
      api.menus?.onHidden.removeListener(handleMenuHidden);
    };
  }

  async function runCommand<T = unknown>(
    command: CommandName,
    args: Record<string, unknown>,
  ): Promise<CommandOutcome<T>> {
    const result = await api.send<T>(command, args);
    if (result.ok) {
      if (result.publicState) applyPublicState(result.publicState);
      setError(null);
    } else {
      setError(result.error);
    }
    return result;
  }

  function select(nodeId: NodeId | null): void {
    setSelectedId(nodeId);
  }

  function selectRelative(delta: number): void {
    const currentRows = rows();
    if (currentRows.length === 0) return;
    const current = selectedId();
    const index = current
      ? currentRows.findIndex((row) => row.node.id === current)
      : -1;
    const fallback = delta > 0 ? 0 : currentRows.length - 1;
    const nextIndex =
      index === -1
        ? fallback
        : Math.max(0, Math.min(currentRows.length - 1, index + delta));
    const row = currentRows[nextIndex];
    if (row) {
      setSelectedId(row.node.id);
      setScrollTarget({ nodeId: row.node.id, focus: true });
    }
  }

  function toggleGroup(group: GroupNode): void {
    const key = windowKey();
    if (!key) return;
    void runCommand("group:collapse", {
      windowKey: key,
      groupId: group.id,
      collapsed: !group.collapsed,
    });
  }

  async function createGroup(parentId: NodeId | null = null): Promise<void> {
    const key = windowKey();
    if (!key) return;
    const result = await runCommand("group:create", {
      windowKey: key,
      parentId,
    });
    const id = result.ok ? extractNodeId(result.data) : null;
    if (id) setSelectedId(id);
  }

  async function createTab(parentId: NodeId | null = null): Promise<void> {
    const key = windowKey();
    if (!key) return;
    const result = await runCommand("tab:create", {
      windowKey: key,
      parentId,
      active: true,
    });
    const id = result.ok ? extractNodeId(result.data) : null;
    if (id) setSelectedId(id);
  }

  function renameGroup(groupId: NodeId, title: string): void {
    const key = windowKey();
    if (!key || !title.trim()) return;
    void runCommand("group:rename", {
      windowKey: key,
      groupId,
      title: title.trim(),
    });
  }

  function setGroupColor(groupId: NodeId, color: GroupColor): void {
    const key = windowKey();
    if (!key) return;
    void runCommand("group:color", { windowKey: key, groupId, color });
  }

  function setGroupDetached(groupId: NodeId, detached: boolean): void {
    const key = windowKey();
    if (!key) return;
    void runCommand("group:setDetached", {
      windowKey: key,
      groupId,
      detached,
    });
  }

  function deleteGroup(groupId: NodeId, closeTabs = true): void {
    const key = windowKey();
    if (!key) return;
    void runCommand("group:delete", {
      windowKey: key,
      groupId,
      mode: closeTabs ? "delete" : "reparent",
      closeTabs,
    });
  }

  function moveNode(
    nodeId: NodeId,
    targetId: NodeId,
    position: "before" | "after" | "into",
  ): void {
    const key = windowKey();
    if (!key) return;
    void runCommand("node:move", {
      windowKey: key,
      nodeId,
      targetId,
      position,
    });
  }

  function activateTab(tabId: number): void {
    void runCommand("tab:activate", { tabId });
  }

  function closeTab(tab: TabNode): void {
    const key = windowKey();
    if (!key) return;
    void runCommand("tab:close", { windowKey: key, nodeId: tab.id });
  }

  function addTag(node: TreeNode, tag: string, scope: TagScope): void {
    const key = windowKey();
    if (!key) return;
    void runCommand("tag:add", {
      windowKey: key,
      nodeId: node.id,
      tag,
      scope: isTab(node) ? scope : "tab",
    });
  }

  function removeTag(node: TreeNode, tag: string, scope: TagScope): void {
    const key = windowKey();
    if (!key) return;
    void runCommand("tag:remove", {
      windowKey: key,
      nodeId: node.id,
      tag,
      scope: isTab(node) ? scope : "tab",
    });
  }

  function openOptions(): void {
    void runCommand("options:open", {});
  }

  function setSearchQuery(query: string): void {
    setSearchQuerySignal(query);
  }

  function clearSearch(): void {
    setSearchQuerySignal("");
    setSearchResults([]);
    setSearchLoading(false);
  }

  function activateSearchResult(result: SearchResult): void {
    const doc = result.doc;
    if (doc.kind === "tab") {
      setSelectedId(doc.id);
      if (doc.tabId !== null) activateTab(doc.tabId);
      void revealNode(doc.id, {
        clearSearch: true,
        select: true,
        focus: true,
      });
      return;
    }
    void revealGroup(doc.id);
  }

  function activateFirstSearchResult(): boolean {
    const first = searchResults()[0];
    if (!first) return false;
    activateSearchResult(first);
    return true;
  }

  function setSearchScope(scope: SearchScope): void {
    setSearchScopeSignal(scope);
  }

  function toggleSearchScope(): void {
    setSearchScopeSignal((current) =>
      current === "window" ? "all-windows" : "window",
    );
  }

  function dismissError(): void {
    setError(null);
  }

  function toggleDetails(): void {
    setDetailsOpen((current) => !current);
  }

  function clearPendingRename(): void {
    setPendingRenameId(null);
  }

  function openGroupPicker(tab: TabNode): void {
    setGroupPickerTabId(tab.id);
  }

  function closeGroupPicker(): void {
    setGroupPickerTabId(null);
  }

  async function moveTabToGroup(
    tab: TabNode,
    groupId: NodeId,
  ): Promise<boolean> {
    const key = windowKey();
    if (!key) return false;
    const result = await runCommand("node:moveToParent", {
      windowKey: key,
      nodeId: tab.id,
      parentId: groupId,
    });
    if (!result.ok) return false;
    await revealGroup(groupId);
    setSelectedId(tab.id);
    setScrollTarget({ nodeId: tab.id, focus: true });
    return true;
  }

  async function createGroupFromTab(tab: TabNode): Promise<NodeId | null> {
    const key = windowKey();
    if (!key) return null;
    const result = await runCommand("group:create", {
      windowKey: key,
      parentId: tab.parentId,
      tabIds: [tab.id],
    });
    const id = result.ok ? extractNodeId(result.data) : null;
    if (!id) return null;
    setDetailsOpen(true);
    setSelectedId(id);
    setPendingRenameId(id);
    return id;
  }

  function clearScrollTarget(): void {
    setScrollTarget(null);
  }

  function urlTagsFor(url: string): string[] {
    const state = publicState()?.state;
    if (!state) return [];
    return state.urlTags[normalizeUrl(url)]?.tags ?? [];
  }

  function groupPathFor(groupId: NodeId): string {
    const current = tree();
    if (!current) return "";
    try {
      return getGroupPathString(current, groupId);
    } catch {
      return "";
    }
  }

  function descendantTabCount(groupId: NodeId): number {
    const current = tree();
    return current ? countGroupTabs(current, groupId) : 0;
  }

  async function revealNode(
    nodeId: NodeId,
    options: {
      clearSearch?: boolean;
      select?: boolean;
      focus?: boolean;
    } = {},
  ): Promise<void> {
    if (options.clearSearch) clearSearch();
    const current = tree();
    if (!current || !current.nodes[nodeId]) return;

    let chain: NodeId[] = [];
    try {
      chain = [...getAncestorIds(current, nodeId), nodeId];
    } catch {
      chain = [nodeId];
    }

    for (const id of chain) {
      const node = current.nodes[id];
      if (node && isGroup(node) && node.collapsed) {
        await runCommand("group:collapse", {
          windowKey: current.windowKey,
          groupId: id,
          collapsed: false,
        });
      }
    }
    if (options.select) setSelectedId(nodeId);
    setScrollTarget({ nodeId, focus: options.focus ?? true });
  }

  async function revealGroup(groupId: NodeId): Promise<void> {
    const current = tree();
    if (!current || !isGroup(current.nodes[groupId])) return;
    await revealNode(groupId, {
      clearSearch: true,
      select: true,
      focus: true,
    });
  }

  createEffect(() => {
    const tabId = activeTabId();
    if (tabId === null) {
      lastActiveTabId = null;
      return;
    }
    if (tabId === lastActiveTabId) return;
    const current = tree();
    if (!current) return;
    const tab = findTabByTabId(current, tabId);
    if (!tab) return;
    lastActiveTabId = tabId;
    const visible = rows().some((row) => row.node.id === tab.id);
    if (!visible) {
      void revealNode(tab.id, { select: false, focus: false });
    }
  });

  // Search is intentionally driven by the background so ranking, filters, and
  // tag inheritance stay in one place.
  let searchSequence = 0;
  createEffect(() => {
    const query = searchQuery().trim();
    const scope = searchScope();
    if (!query) {
      searchSequence += 1;
      setSearchResults([]);
      setSearchLoading(false);
      return;
    }
    const sequence = ++searchSequence;
    setSearchLoading(true);
    void api
      .send<SearchCommandResult | SearchResult[]>("search", { query, scope })
      .then((result) => {
        if (sequence !== searchSequence) return;
        setSearchLoading(false);
        if (!result.ok) {
          setSearchResults([]);
          setError(result.error);
          return;
        }
        if (result.publicState) applyPublicState(result.publicState);
        const data = result.data;
        const results = Array.isArray(data)
          ? data
          : data && Array.isArray(data.results)
            ? data.results
            : [];
        setSearchResults(results);
      });
  });

  return {
    api,
    publicState,
    loading,
    error,
    tree,
    windowKey,
    windowId,
    activeTabId,
    settings,
    tagRegistry,
    rows,
    stats,
    selectedId,
    selectedNode,
    searchQuery,
    searchScope,
    searchResults,
    searchLoading,
    scrollTarget,
    detailsOpen,
    pendingRenameId,
    groupPickerTab,
    start,
    refresh,
    select,
    selectRelative,
    toggleGroup,
    createGroup,
    createTab,
    renameGroup,
    setGroupColor,
    setGroupDetached,
    deleteGroup,
    moveNode,
    activateTab,
    closeTab,
    addTag,
    removeTag,
    openOptions,
    setSearchQuery,
    activateSearchResult,
    activateFirstSearchResult,
    clearSearch,
    setSearchScope,
    toggleSearchScope,
    dismissError,
    toggleDetails,
    clearPendingRename,
    openGroupPicker,
    closeGroupPicker,
    moveTabToGroup,
    createGroupFromTab,
    clearScrollTarget,
    prepareTabMenu,
    urlTagsFor,
    groupPathFor,
    descendantTabCount,
    revealGroup,
  };
}

export type SidebarStore = ReturnType<typeof createSidebarStore>;

export type { AppState, GroupNode, TabNode, TreeNode };
