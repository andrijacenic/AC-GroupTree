import type { BrowserApi, BrowserWindow, MenuClickInfo } from "@/browser/api";
import { CommandError } from "@/core/errors";
import {
  hydrateTreeFromNative,
  reconcileTree,
  type ReconcileOptions,
} from "@/core/native";
import {
  createInitialState,
  deserializeState,
  serializeState,
  cloneState,
} from "@/core/persistence";
import { searchState } from "@/core/search";
import { normalizeSettings } from "@/core/settings";
import {
  addTagToNode,
  deleteTag,
  removeTagFromNode,
  renameTag,
} from "@/core/tags";
import {
  cloneWindowTree,
  createGroup,
  createTab,
  deleteNode,
  getDescendantGroups,
  getDescendantTabs,
  groupTabs,
  moveNode,
  moveNodeToParent,
  renameGroup,
  setGroupCollapsed,
  setGroupColor,
  setNativeGroupId,
  touchNode,
} from "@/core/tree";
import type {
  AppState,
  GroupColor,
  NativeSnapshot,
  NodeId,
  TagScope,
  WindowKey,
  WindowTree,
} from "@/core/types";
import { isGroup, isTab } from "@/core/types";
import {
  isCommandMessage,
  type CommandMessage,
  type CommandResponse,
  type MenuAction,
  type MenuActionMessage,
  type PublicState,
  type SearchCommandResult,
  type StateUpdateMessage,
} from "@/shared/messages";
import {
  MENU_ADD_TO_GROUP,
  MENU_ADD_TO_NEW_GROUP,
  TAB_MENU_IDS,
} from "@/shared/menus";
import { takeNativeSnapshot, syncWindowToNative } from "./sync";

export interface ControllerOptions {
  api: BrowserApi;
  storageKey?: string;
  refreshDelayMs?: number;
  persistDelayMs?: number;
}

const WINDOW_KEY = "acgrouptree.windowKey";

function asArgs(message: CommandMessage): Record<string, unknown> {
  return message.args ?? {};
}

function requireString(
  args: Record<string, unknown>,
  key: string,
): string {
  const value = args[key];
  if (typeof value !== "string" || !value) {
    throw new CommandError(`Missing string argument "${key}"`);
  }
  return value;
}

function optionalString(
  args: Record<string, unknown>,
  key: string,
): string | undefined {
  const value = args[key];
  return typeof value === "string" ? value : undefined;
}

function requireNumber(
  args: Record<string, unknown>,
  key: string,
): number {
  const value = args[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new CommandError(`Missing number argument "${key}"`);
  }
  return value;
}

function optionalNumber(
  args: Record<string, unknown>,
  key: string,
): number | undefined {
  const value = args[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function optionalStringArray(
  args: Record<string, unknown>,
  key: string,
): string[] | undefined {
  const value = args[key];
  if (!Array.isArray(value)) return undefined;
  return value.filter((item): item is string => typeof item === "string");
}

function asTagScope(value: unknown): TagScope | undefined {
  return value === "tab" || value === "url" ? value : undefined;
}

function isGroupColorValue(value: unknown): value is GroupColor {
  return (
    typeof value === "string" &&
    [
      "blue",
      "cyan",
      "gray",
      "green",
      "orange",
      "pink",
      "purple",
      "red",
      "yellow",
    ].includes(value)
  );
}

export class ACGroupTreeController {
  private readonly api: BrowserApi;
  private readonly storageKey: string;
  private readonly refreshDelayMs: number;
  private readonly persistDelayMs: number;
  private state: AppState = createInitialState();
  private readonly windowKeys = new Map<number, WindowKey>();
  private readonly refreshTimers = new Map<number, ReturnType<typeof setTimeout>>();
  private readonly busyWindows = new Set<number>();
  private readonly pendingWindows = new Set<number>();
  private persistTimer: ReturnType<typeof setTimeout> | null = null;
  private initialized = false;
  private initPromise: Promise<void> | null = null;
  private listenersRegistered = false;
  private menusRegistered = false;
  private searchTabId: number | null = null;
  /**
   * The tab that was right-clicked most recently. The sidebar sets this just
   * before opening the native menu, because the menu's click event does not
   * carry a reliable tab when the menu is invoked from an extension page.
   */
  private menuContextTabId: number | null = null;

  constructor(options: ControllerOptions) {
    this.api = options.api;
    this.storageKey = options.storageKey ?? "acgrouptree.state.v1";
    this.refreshDelayMs = options.refreshDelayMs ?? 180;
    this.persistDelayMs = options.persistDelayMs ?? 250;
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = this.doInitialize();
    return this.initPromise;
  }

  private async doInitialize(): Promise<void> {
    this.state = await this.loadState();
    this.registerListeners();
    const windows = await this.api.windows.getAll({ windowTypes: ["normal"] });
    for (const window of windows) {
      await this.refreshWindow(window.id, { broadcast: false, persist: false });
    }
    const activeKeys = new Set(this.windowKeys.values());
    const windowsMap: AppState["windows"] = {};
    for (const [key, tree] of Object.entries(this.state.windows)) {
      if (activeKeys.has(key)) windowsMap[key] = tree;
    }
    this.state = { ...this.state, windows: windowsMap };
    await this.persistNow();
    this.initialized = true;
  }

  async refreshWindow(
    windowId: number,
    options: { broadcast?: boolean; persist?: boolean } = {},
  ): Promise<void> {
    if (this.busyWindows.has(windowId)) {
      this.pendingWindows.add(windowId);
      return;
    }
    this.busyWindows.add(windowId);
    try {
      const window = await this.api.windows.get(windowId);
      if (window.type !== "normal") return;
      const windowKey = await this.ensureWindowKey(window);
      const snapshot = this.withoutQuickSearchTabs(
        await takeNativeSnapshot(this.api, windowId),
      );
      const existing = this.state.windows[windowKey];
      const result = existing
        ? reconcileTree(existing, snapshot, this.reconcileOptions())
        : hydrateTreeFromNative(windowKey, snapshot, window.incognito);
      let tree = result.tree;
      if (this.state.windows[windowKey] !== existing) {
        this.pendingWindows.add(windowId);
        return;
      }
      tree.windowId = windowId;
      tree.isPrivate = window.incognito;
      if (result.warnings.length > 0) {
        console.warn("[AC-GroupTree] reconcile warnings", result.warnings);
      }
      this.state = {
        ...this.state,
        revision: this.state.revision + 1,
        windows: { ...this.state.windows, [windowKey]: tree },
      };
      if (this.state.settings.behavior.syncNativeGroups) {
        const synced = await this.projectAndReconcile(tree, windowId);
        if (this.state.windows[windowKey] !== tree) {
          this.pendingWindows.add(windowId);
          return;
        }
        tree = synced;
        this.state.windows[windowKey] = tree;
      }
      if (options.persist !== false) this.schedulePersist();
      if (options.broadcast !== false) {
        await this.broadcast(await this.buildPublicState(windowKey, windowId));
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      if (message.includes("not found")) {
        this.removeWindow(windowId);
      } else {
        console.error("[AC-GroupTree] refresh failed", error);
      }
    } finally {
      this.busyWindows.delete(windowId);
      if (this.pendingWindows.delete(windowId)) {
        this.scheduleRefresh(windowId, 0);
      }
    }
  }

  private async projectAndReconcile(
    tree: WindowTree,
    windowId: number,
  ): Promise<WindowTree> {
    try {
      const sync = await syncWindowToNative(
        this.api,
        tree,
        windowId,
        {
          syncNativeTitles: this.state.settings.behavior.syncNativeTitles,
          syncNativeCollapse: this.state.settings.behavior.syncNativeCollapse,
        },
      );
      if (sync.applied.warnings.length > 0) {
        console.warn("[AC-GroupTree] native sync warnings", sync.applied.warnings);
      }
      let next = tree;
      for (const created of sync.applied.createdGroups) {
        if (next.nodes[created.treeGroupId]) {
          next = setNativeGroupId(
            next,
            created.treeGroupId,
            created.nativeGroupId,
          );
        }
      }
      return reconcileTree(
        next,
        this.withoutQuickSearchTabs(sync.snapshot),
        this.reconcileOptions(),
      ).tree;
    } catch (error) {
      console.error("[AC-GroupTree] native sync failed", error);
      return tree;
    }
  }

  private withoutQuickSearchTabs(snapshot: NativeSnapshot): NativeSnapshot {
    const searchUrl = this.api.runtime.getURL("search.html");
    return {
      ...snapshot,
      tabs: snapshot.tabs.filter((tab) => !tab.url.startsWith(searchUrl)),
    };
  }

  async handleCommand(message: unknown): Promise<CommandResponse> {
    await this.initialize();
    if (!isCommandMessage(message)) {
      return { ok: false, error: "Invalid AC-GroupTree command" };
    }
    const args = asArgs(message);
    try {
      switch (message.command) {
        case "state:get":
          return {
            ok: true,
            publicState: await this.resolvePublicState(
              optionalNumber(args, "windowId"),
            ),
          };
        case "group:create":
          return await this.commandCreateGroup(args);
        case "group:rename":
          return await this.commandRenameGroup(args);
        case "group:color":
          return await this.commandSetGroupColor(args);
        case "group:collapse":
          return await this.commandSetGroupCollapsed(args);
        case "group:delete":
          return await this.commandDeleteGroup(args);
        case "group:setDetached":
          return await this.commandSetGroupDetached(args);
        case "node:move":
          return await this.commandMoveNode(args);
        case "node:moveToParent":
          return await this.commandMoveNodeToParent(args);
        case "tab:activate":
          return await this.commandActivateTab(args);
        case "tab:close":
          return await this.commandCloseTab(args);
        case "tab:create":
          return await this.commandCreateTab(args);
        case "tag:add":
          return await this.commandAddTag(args);
        case "tag:remove":
          return await this.commandRemoveTag(args);
        case "tag:rename":
          return await this.commandRenameTag(args);
        case "tag:delete":
          return await this.commandDeleteTag(args);
        case "settings:update":
          return await this.commandUpdateSettings(args);
        case "search":
          return await this.commandSearch(args);
        case "search:open":
          await this.openSearch();
          return { ok: true };
        case "search:close": {
          const tabId = this.searchTabId;
          this.searchTabId = null;
          if (tabId !== null) {
            try {
              await this.api.tabs.remove(tabId);
            } catch {
              // The user may have already closed the search tab.
            }
          }
          return { ok: true };
        }
        case "menu:context": {
          const tabId = requireNumber(args, "tabId");
          this.menuContextTabId = tabId;
          return { ok: true };
        }
        case "options:open":
          await this.api.runtime.openOptionsPage?.();
          return { ok: true };
        default:
          return {
            ok: false,
            error: `Unknown command ${String(message.command)}`,
          };
      }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        code: error instanceof CommandError ? error.code : undefined,
      };
    }
  }

  getState(): AppState {
    return cloneState(this.state);
  }

  async flush(): Promise<void> {
    await this.persistNow();
  }

  async shutdown(): Promise<void> {
    this.unregisterListeners();
    for (const timer of this.refreshTimers.values()) clearTimeout(timer);
    this.refreshTimers.clear();
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = null;
    await this.persistNow();
  }

  private async commandCreateGroup(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const tree = this.requireTree(windowKey);
    const parentId = optionalString(args, "parentId") ?? null;
    const title = optionalString(args, "title");
    const colorValue = args.color;
    const color = isGroupColorValue(colorValue) ? colorValue : undefined;
    const tabIds = optionalStringArray(args, "tabIds") ?? [];
    let next: WindowTree;
    let groupId: NodeId;
    if (tabIds.length > 0) {
      const result = groupTabs(cloneWindowTree(tree), tabIds, {
        title,
        parentId,
      });
      next = result.tree;
      groupId = result.group.id;
      if (color) next = setGroupColor(next, groupId, color);
    } else {
      const result = createGroup(cloneWindowTree(tree), {
        title,
        color,
        parentId,
      });
      next = result.tree;
      groupId = result.group.id;
    }
    return this.finishMutation(windowKey, next, { groupId });
  }

  private async commandRenameGroup(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const groupId = requireString(args, "groupId");
    const title = requireString(args, "title");
    const tree = renameGroup(this.requireTree(windowKey), groupId, title);
    return this.finishMutation(windowKey, tree, { groupId });
  }

  private async commandSetGroupColor(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const groupId = requireString(args, "groupId");
    const color = args.color;
    if (!isGroupColorValue(color)) {
      throw new CommandError("Invalid group color");
    }
    const tree = setGroupColor(this.requireTree(windowKey), groupId, color);
    return this.finishMutation(windowKey, tree, { groupId, color });
  }

  private async commandSetGroupCollapsed(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const groupId = requireString(args, "groupId");
    const collapsed = args.collapsed;
    if (typeof collapsed !== "boolean") {
      throw new CommandError("Missing boolean argument \"collapsed\"");
    }
    const rawScope = args.scope;
    if (
      rawScope !== undefined &&
      rawScope !== "group" &&
      rawScope !== "descendants" &&
      rawScope !== "all"
    ) {
      throw new CommandError("Invalid collapse scope");
    }
    const scope = rawScope ?? "group";
    let tree = this.requireTree(windowKey);
    const group = tree.nodes[groupId];
    if (!group || !isGroup(group)) {
      throw new CommandError(`Group ${groupId} not found`);
    }
    const targetIds =
      scope === "all"
        ? Object.values(tree.nodes)
            .filter(isGroup)
            .map((candidate) => candidate.id)
        : scope === "descendants"
          ? getDescendantGroups(tree, groupId).map((candidate) => candidate.id)
          : [groupId];
    for (const targetId of targetIds) {
      const target = tree.nodes[targetId];
      if (isGroup(target) && target.collapsed !== collapsed) {
        tree = setGroupCollapsed(tree, targetId, collapsed);
      }
    }
    return this.finishMutation(windowKey, tree, {
      groupId,
      collapsed,
      scope,
      groupIds: targetIds,
    });
  }

  private async commandDeleteGroup(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const groupId = requireString(args, "groupId");
    const mode = args.mode === "delete" ? "delete" : "reparent";
    const closeTabs = args.closeTabs === true;
    let tree = this.requireTree(windowKey);
    const group = tree.nodes[groupId];
    if (!group || !isGroup(group)) {
      throw new CommandError(`Group ${groupId} not found`);
    }
    const tabIds = getDescendantTabs(tree, groupId).map((tab) => tab.tabId);
    if (closeTabs && tabIds.length > 0) {
      await this.api.tabs.remove(tabIds);
    }
    tree = deleteNode(
      cloneWindowTree(tree),
      groupId,
      mode === "delete" ? "delete" : "reparent",
    );
    return this.finishMutation(windowKey, tree, { closedTabIds: tabIds });
  }

  private async commandSetGroupDetached(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const groupId = requireString(args, "groupId");
    const detached = args.detached === true;
    let tree = this.requireTree(windowKey);
    const group = tree.nodes[groupId];
    if (!group || !isGroup(group)) {
      throw new CommandError(`Group ${groupId} not found`);
    }
    if (detached) {
      tree = setNativeGroupId(tree, groupId, null);
    }
    tree = cloneWindowTree(tree);
    touchNode(tree, groupId, (current) => {
      if (!isGroup(current)) throw new CommandError("Node is not a group");
      return { ...current, detached };
    });
    return this.finishMutation(windowKey, tree, { groupId, detached });
  }

  private async commandMoveNode(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const nodeId = requireString(args, "nodeId");
    const targetId = requireString(args, "targetId");
    const position = args.position;
    if (
      position !== "before" &&
      position !== "after" &&
      position !== "into"
    ) {
      throw new CommandError("Invalid drop position");
    }
    const tree = moveNode(cloneWindowTree(this.requireTree(windowKey)), {
      nodeId,
      targetId,
      position,
    });
    return this.finishMutation(windowKey, tree, { nodeId, targetId, position });
  }

  private async commandMoveNodeToParent(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const nodeId = requireString(args, "nodeId");
    const parentId = optionalString(args, "parentId") ?? null;
    const tree = this.requireTree(windowKey);
    const index =
      optionalNumber(args, "index") ??
      (parentId === null
        ? tree.root.length
        : (tree.nodes[parentId] && isGroup(tree.nodes[parentId])
            ? tree.nodes[parentId].children.length
            : 0));
    const next = moveNodeToParent(
      cloneWindowTree(tree),
      nodeId,
      parentId,
      index,
    );
    return this.finishMutation(windowKey, next, { nodeId, parentId });
  }

  private async commandActivateTab(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const tabId = requireNumber(args, "tabId");
    const tab = await this.api.tabs.get(tabId);
    await this.api.windows.update(tab.windowId, { focused: true });
    await this.api.tabs.update(tabId, { active: true });
    return {
      ok: true,
      publicState: await this.resolvePublicState(tab.windowId),
    };
  }

  private async commandCloseTab(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const nodeId = requireString(args, "nodeId");
    const tree = this.requireTree(windowKey);
    const node = tree.nodes[nodeId];
    if (!node || !isTab(node)) {
      throw new CommandError(`Tab ${nodeId} not found`);
    }
    await this.api.tabs.remove(node.tabId);
    const next = deleteNode(cloneWindowTree(tree), nodeId, "delete");
    return this.finishMutation(windowKey, next, { tabId: node.tabId });
  }

  private async commandCreateTab(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const tree = this.requireTree(windowKey);
    const parentId = optionalString(args, "parentId") ?? null;
    const url = optionalString(args, "url");
    const created = await this.api.tabs.create({
      windowId: tree.windowId,
      ...(url ? { url } : {}),
      active: args.active !== false,
    });
    const result = createTab(cloneWindowTree(tree), {
      tabId: created.id,
      title: created.title,
      url: created.url,
      favIconUrl: created.favIconUrl,
      parentId,
      pinned: created.pinned,
      splitViewId: created.splitViewId ?? null,
      cookieStoreId: created.cookieStoreId,
      discarded: created.discarded,
      audible: created.audible,
      muted: created.muted,
    });
    return this.finishMutation(windowKey, result.tree, {
      tabId: created.id,
      nodeId: result.tab.id,
    });
  }

  private async commandAddTag(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const nodeId = requireString(args, "nodeId");
    const tag = requireString(args, "tag");
    const scope =
      asTagScope(args.scope) ?? this.state.settings.tags.defaultTabTagScope;
    this.state = addTagToNode(this.state, windowKey, nodeId, tag, scope);
    return this.finishStateMutation(windowKey);
  }

  private async commandRemoveTag(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const windowKey = requireString(args, "windowKey");
    const nodeId = requireString(args, "nodeId");
    const tag = requireString(args, "tag");
    const scope =
      asTagScope(args.scope) ?? this.state.settings.tags.defaultTabTagScope;
    this.state = removeTagFromNode(this.state, windowKey, nodeId, tag, scope);
    return this.finishStateMutation(windowKey);
  }

  private async commandRenameTag(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const oldTag = requireString(args, "oldTag");
    const newTag = requireString(args, "newTag");
    this.state = renameTag(this.state, oldTag, newTag);
    return this.finishStateMutation(
      optionalString(args, "windowKey") ?? (await this.currentWindowKey()),
    );
  }

  private async commandDeleteTag(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const tag = requireString(args, "tag");
    this.state = deleteTag(this.state, tag);
    return this.finishStateMutation(
      optionalString(args, "windowKey") ?? (await this.currentWindowKey()),
    );
  }

  private async commandUpdateSettings(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const settings = normalizeSettings(args.settings);
    this.state = {
      ...this.state,
      revision: this.state.revision + 1,
      settings,
    };
    this.schedulePersist();
    if (settings.behavior.syncNativeGroups) {
      for (const windowKey of Object.keys(this.state.windows)) {
        await this.syncAfterTreeChange(windowKey);
      }
    }
    const windowKey = await this.currentWindowKey();
    const publicState = await this.buildPublicStateForKey(windowKey);
    await this.broadcast(publicState);
    return { ok: true, publicState };
  }

  private async commandSearch(
    args: Record<string, unknown>,
  ): Promise<CommandResponse> {
    const query = requireString(args, "query");
    const windowKey =
      optionalString(args, "windowKey") ?? (await this.currentWindowKey());
    const publicState = await this.buildPublicStateForKey(windowKey);
    const scope =
      args.scope === "all-windows" || args.scope === "window"
        ? args.scope
        : this.state.settings.search.scope;
    const results = searchState(this.state, query, {
      windowKey,
      scope,
      activeTabId: publicState.activeTabId,
      fuzzy: this.state.settings.search.fuzzy,
      limit: this.state.settings.search.resultLimit,
      includeGroupTags: this.state.settings.tags.includeGroupTagsInSearch,
      includeUrlTags: this.state.settings.tags.includeUrlTagsInSearch,
    });
    const data: SearchCommandResult = { results, scope };
    return { ok: true, data, publicState };
  }

  private async finishMutation(
    windowKey: WindowKey,
    tree: WindowTree,
    data?: unknown,
  ): Promise<CommandResponse> {
    this.state = {
      ...this.state,
      revision: this.state.revision + 1,
      windows: { ...this.state.windows, [windowKey]: tree },
    };
    this.schedulePersist();
    await this.syncAfterTreeChange(windowKey);
    const publicState = await this.buildPublicStateForKey(windowKey);
    await this.broadcast(publicState);
    return { ok: true, data, publicState };
  }

  private async finishStateMutation(
    windowKey: WindowKey,
  ): Promise<CommandResponse> {
    this.schedulePersist();
    const publicState = await this.buildPublicStateForKey(windowKey);
    await this.broadcast(publicState);
    return { ok: true, publicState };
  }

  private async syncAfterTreeChange(windowKey: WindowKey): Promise<void> {
    const tree = this.state.windows[windowKey];
    if (!tree || tree.windowId < 0) return;
    if (!this.state.settings.behavior.syncNativeGroups) return;
    const next = await this.projectAndReconcile(tree, tree.windowId);
    if (this.state.windows[windowKey] === tree) {
      this.state.windows[windowKey] = next;
    } else {
      this.scheduleRefresh(tree.windowId, 0);
    }
  }

  private requireTree(windowKey: WindowKey): WindowTree {
    const tree = this.state.windows[windowKey];
    if (!tree) throw new CommandError(`Window ${windowKey} is not tracked`);
    return tree;
  }

  private reconcileOptions(): ReconcileOptions {
    return {
      syncNativeTitles: this.state.settings.behavior.syncNativeTitles,
      syncNativeCollapse: this.state.settings.behavior.syncNativeCollapse,
      keepVirtualGroups: this.state.settings.behavior.keepVirtualGroups,
      maxGroupDepth: this.state.settings.behavior.maxGroupDepth,
    };
  }

  private async loadState(): Promise<AppState> {
    const stored = await this.api.storage.local.get({
      [this.storageKey]: null,
    });
    const raw = stored[this.storageKey];
    if (raw === null || raw === undefined) {
      return createInitialState();
    }
    try {
      return deserializeState(raw);
    } catch (error) {
      console.error("[AC-GroupTree] saved state is invalid", error);
      await this.api.storage.local.set({
        [`${this.storageKey}.backup.${Date.now()}`]: raw,
      });
      return createInitialState();
    }
  }

  private async persistNow(): Promise<void> {
    if (this.persistTimer) {
      clearTimeout(this.persistTimer);
      this.persistTimer = null;
    }
    await this.api.storage.local.set({
      [this.storageKey]: serializeState(this.state),
    });
  }

  private schedulePersist(): void {
    if (this.persistTimer) clearTimeout(this.persistTimer);
    this.persistTimer = setTimeout(() => {
      this.persistTimer = null;
      void this.persistNow();
    }, this.persistDelayMs);
  }

  private scheduleRefresh(windowId: number, delay = this.refreshDelayMs): void {
    if (windowId < 0) return;
    const existing = this.refreshTimers.get(windowId);
    if (existing) clearTimeout(existing);
    this.refreshTimers.set(
      windowId,
      setTimeout(() => {
        this.refreshTimers.delete(windowId);
        void this.refreshWindow(windowId);
      }, delay),
    );
  }

  private async ensureWindowKey(window: BrowserWindow): Promise<WindowKey> {
    const cached = this.windowKeys.get(window.id);
    if (cached) return cached;
    if (window.incognito) {
      const key = `private-${window.id}`;
      this.windowKeys.set(window.id, key);
      return key;
    }
    const stored = await this.api.sessions.getWindowValue(window.id, WINDOW_KEY);
    if (typeof stored === "string" && stored) {
      this.windowKeys.set(window.id, stored);
      return stored;
    }
    const key = `w-${crypto.randomUUID()}`;
    await this.api.sessions.setWindowValue(window.id, WINDOW_KEY, key);
    this.windowKeys.set(window.id, key);
    return key;
  }

  private async currentWindowKey(): Promise<WindowKey> {
    const window = await this.api.windows.getLastFocused({
      windowTypes: ["normal"],
    });
    const key = await this.ensureWindowKey(window);
    if (!this.state.windows[key]) await this.refreshWindow(window.id);
    return key;
  }

  private async resolvePublicState(
    windowId?: number,
  ): Promise<PublicState> {
    const window =
      windowId === undefined
        ? await this.api.windows.getLastFocused({ windowTypes: ["normal"] })
        : await this.api.windows.get(windowId);
    const key = await this.ensureWindowKey(window);
    if (!this.state.windows[key]) {
      await this.refreshWindow(window.id);
    }
    return this.buildPublicState(key, window.id);
  }

  private async buildPublicState(
    windowKey: WindowKey,
    windowId: number,
  ): Promise<PublicState> {
    const activeTabs = await this.api.tabs
      .query({ windowId, active: true })
      .catch(() => []);
    const state = cloneState(this.state);
    if (!state.windows[windowKey]?.isPrivate) {
      for (const [key, tree] of Object.entries(state.windows)) {
        if (tree.isPrivate) delete state.windows[key];
      }
    } else {
      for (const [key, tree] of Object.entries(state.windows)) {
        if (tree.isPrivate && key !== windowKey) delete state.windows[key];
      }
    }
    return {
      state,
      windowKey,
      windowId,
      activeTabId: activeTabs[0]?.id ?? null,
    };
  }

  private async buildPublicStateForKey(
    windowKey: WindowKey,
  ): Promise<PublicState> {
    const tree = this.state.windows[windowKey];
    const windowId = tree?.windowId ?? -1;
    return this.buildPublicState(windowKey, windowId);
  }

  private async broadcast(publicState: PublicState): Promise<void> {
    const message: StateUpdateMessage = {
      type: "acgrouptree:state",
      publicState,
    };
    try {
      await this.api.runtime.sendMessage(message);
    } catch (error) {
      console.warn("[AC-GroupTree] state broadcast failed", error);
    }
  }

  private removeWindow(windowId: number): void {
    const key = this.windowKeys.get(windowId);
    if (!key) return;
    this.windowKeys.delete(windowId);
    if (this.state.windows[key]) {
      const windows = { ...this.state.windows };
      delete windows[key];
      this.state = { ...this.state, windows };
      this.schedulePersist();
    }
  }

  private readonly handleWindowCreated = (window: BrowserWindow): void => {
    if (window.type !== "normal") return;
    this.scheduleRefresh(window.id);
  };

  private readonly handleWindowRemoved = (windowId: number): void => {
    this.removeWindow(windowId);
  };

  private readonly handleWindowFocus = (windowId: number): void => {
    if (windowId >= 0) this.scheduleRefresh(windowId, 0);
  };

  private readonly handleTabCreated = (tab: { windowId: number }): void => {
    this.scheduleRefresh(tab.windowId);
  };

  private readonly handleTabUpdated = (
    _tabId: number,
    _changeInfo: Record<string, unknown>,
    tab: { windowId: number },
  ): void => {
    this.scheduleRefresh(tab.windowId);
  };

  private readonly handleTabRemoved = (
    tabId: number,
    info: { windowId: number },
  ): void => {
    if (this.searchTabId === tabId) this.searchTabId = null;
    this.scheduleRefresh(info.windowId);
  };

  private readonly handleTabMoved = (
    _tabId: number,
    info: { windowId: number },
  ): void => {
    this.scheduleRefresh(info.windowId);
  };

  private readonly handleTabActivated = (info: { windowId: number }): void => {
    this.scheduleRefresh(info.windowId, 0);
  };

  private readonly handleTabAttached = (
    _tabId: number,
    info: { newWindowId: number },
  ): void => {
    this.scheduleRefresh(info.newWindowId, 0);
  };

  private readonly handleTabDetached = (
    _tabId: number,
    info: { oldWindowId: number },
  ): void => {
    this.scheduleRefresh(info.oldWindowId, 0);
  };

  private readonly handleActionClicked = (): void => {
    const action = this.api.sidebarAction;
    if (!action) return;
    const opening = action.toggle ? action.toggle() : action.open();
    void opening.catch((error) => {
      console.warn("[AC-GroupTree] could not open sidebar", error);
    });
  };

  private readonly handleCommandShortcut = (command: string): void => {
    if (command !== "search-tabs") return;
    void this.openSearch().catch((error) => {
      console.warn("[AC-GroupTree] could not open quick search", error);
    });
  };

  private async openSearch(): Promise<void> {
    if (this.searchTabId !== null) {
      try {
        const tab = await this.api.tabs.get(this.searchTabId);
        await this.api.tabs.update(this.searchTabId, { active: true });
        await this.api.windows.update(tab.windowId, { focused: true });
        return;
      } catch {
        this.searchTabId = null;
      }
    }
    const created = await this.api.tabs.create({
      url: this.api.runtime.getURL("search.html"),
      active: true,
    });
    this.searchTabId = created.id;
    await this.api.windows.update(created.windowId, { focused: true });
  }

  private readonly handleMenuClicked = (
    info: MenuClickInfo,
    tab?: { id: number },
  ): void => {
    const action: MenuAction | null =
      info.menuItemId === MENU_ADD_TO_GROUP
        ? "add-to-group"
        : info.menuItemId === MENU_ADD_TO_NEW_GROUP
          ? "add-to-new-group"
          : null;
    const tabId = this.menuContextTabId ?? tab?.id;
    if (!action || tabId === undefined) return;
    this.menuContextTabId = null;
    void this.dispatchMenuAction(action, tabId);
  };

  private readonly handleMenuHidden = (): void => {
    const menus = this.api.menus;
    if (!menus) return;
    for (const id of TAB_MENU_IDS) {
      void menus.update(id, { visible: false }).catch(() => {});
    }
  };

  private readonly handleMessage = (
    message: unknown,
    _sender: unknown,
    sendResponse: (response?: unknown) => void,
  ): boolean => {
    if (!isCommandMessage(message)) return false;
    void this.handleCommand(message).then(sendResponse);
    return true;
  };

  private registerListeners(): void {
    if (this.listenersRegistered) return;
    this.listenersRegistered = true;
    this.api.windows.onCreated.addListener(this.handleWindowCreated);
    this.api.windows.onRemoved.addListener(this.handleWindowRemoved);
    this.api.windows.onFocusChanged.addListener(this.handleWindowFocus);
    this.api.tabs.onCreated.addListener(this.handleTabCreated);
    this.api.tabs.onUpdated.addListener(this.handleTabUpdated);
    this.api.tabs.onRemoved.addListener(this.handleTabRemoved);
    this.api.tabs.onMoved.addListener(this.handleTabMoved);
    this.api.tabs.onActivated.addListener(this.handleTabActivated);
    this.api.tabs.onAttached.addListener(this.handleTabAttached);
    this.api.tabs.onDetached.addListener(this.handleTabDetached);
    this.api.action?.onClicked.addListener(this.handleActionClicked);
    this.api.commands.onCommand.addListener(this.handleCommandShortcut);
    this.api.runtime.onMessage.addListener(this.handleMessage);
    this.registerMenus();
  }

  private registerMenus(): void {
    const menus = this.api.menus;
    if (!menus || this.menusRegistered) return;
    this.menusRegistered = true;
    const sidebarUrl = this.api.runtime.getURL("sidebar.html");
    const sidebarUrlPattern = `${sidebarUrl}*`;
    const viewTypes = ["sidebar", "tab", "popup"];
    try {
      menus.create({
        id: MENU_ADD_TO_GROUP,
        title: "Add to group",
        contexts: ["page"],
        documentUrlPatterns: [sidebarUrlPattern],
        viewTypes,
        visible: false,
      });
      menus.create({
        id: MENU_ADD_TO_NEW_GROUP,
        title: "Add to new group",
        contexts: ["page"],
        documentUrlPatterns: [sidebarUrlPattern],
        viewTypes,
        visible: false,
      });
    } catch (error) {
      console.warn("[AC-GroupTree] could not create context menu items", error);
    }
    menus.onClicked.addListener(this.handleMenuClicked);
    menus.onHidden.addListener(this.handleMenuHidden);
  }

  private async dispatchMenuAction(
    action: MenuAction,
    tabId: number,
  ): Promise<void> {
    try {
      const tab = await this.api.tabs.get(tabId);
      const window = await this.api.windows.get(tab.windowId);
      const windowKey = await this.ensureWindowKey(window);
      const tree = this.state.windows[windowKey];
      const node = tree
        ? Object.values(tree.nodes).find(
            (candidate) =>
              candidate.kind === "tab" && candidate.tabId === tabId,
          )
        : undefined;
      if (!node) return;
      const message: MenuActionMessage = {
        type: "acgrouptree:menu-action",
        action,
        windowKey,
        windowId: tab.windowId,
        tabId,
        nodeId: node.id,
      };
      await this.api.runtime.sendMessage(message);
    } catch (error) {
      console.warn("[AC-GroupTree] menu action failed", error);
    }
  }

  private unregisterListeners(): void {
    if (!this.listenersRegistered) return;
    this.listenersRegistered = false;
    this.api.windows.onCreated.removeListener(this.handleWindowCreated);
    this.api.windows.onRemoved.removeListener(this.handleWindowRemoved);
    this.api.windows.onFocusChanged.removeListener(this.handleWindowFocus);
    this.api.tabs.onCreated.removeListener(this.handleTabCreated);
    this.api.tabs.onUpdated.removeListener(this.handleTabUpdated);
    this.api.tabs.onRemoved.removeListener(this.handleTabRemoved);
    this.api.tabs.onMoved.removeListener(this.handleTabMoved);
    this.api.tabs.onActivated.removeListener(this.handleTabActivated);
    this.api.tabs.onAttached.removeListener(this.handleTabAttached);
    this.api.tabs.onDetached.removeListener(this.handleTabDetached);
    this.api.action?.onClicked.removeListener(this.handleActionClicked);
    this.api.commands.onCommand.removeListener(this.handleCommandShortcut);
    this.api.runtime.onMessage.removeListener(this.handleMessage);
    const menus = this.api.menus;
    if (menus) {
      menus.onClicked.removeListener(this.handleMenuClicked);
      menus.onHidden.removeListener(this.handleMenuHidden);
      if (this.menusRegistered) {
        for (const id of TAB_MENU_IDS) {
          void menus.remove(id).catch(() => {});
        }
      }
    }
    this.menusRegistered = false;
  }
}
