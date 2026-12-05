import type {
  BrowserApi,
  BrowserCommand,
  BrowserEvent,
  BrowserMessageListener,
  BrowserMessageSender,
  BrowserTab,
  BrowserTabGroup,
  BrowserWindow,
  MenuCreateProperties,
} from "../api";

type Listener = (...args: never[]) => unknown;

export class FakeEvent<T extends Listener> implements BrowserEvent<T> {
  private readonly listeners = new Set<T>();

  addListener(listener: T): void {
    this.listeners.add(listener);
  }

  removeListener(listener: T): void {
    this.listeners.delete(listener);
  }

  hasListener(listener: T): boolean {
    return this.listeners.has(listener);
  }

  emit(...args: Parameters<T>): void {
    for (const listener of [...this.listeners]) {
      listener(...args);
    }
  }

  clear(): void {
    this.listeners.clear();
  }
}

export interface FakeTabInput {
  windowId?: number;
  index?: number;
  groupId?: number;
  pinned?: boolean;
  active?: boolean;
  title?: string;
  url?: string;
  favIconUrl?: string;
  discarded?: boolean;
  audible?: boolean;
  muted?: boolean;
  splitViewId?: number | null;
  cookieStoreId?: string;
}

export interface FakeGroupInput {
  windowId?: number;
  title?: string;
  color?: string;
  collapsed?: boolean;
}

function cloneTab(tab: BrowserTab): BrowserTab {
  return { ...tab };
}

function cloneGroup(group: BrowserTabGroup): BrowserTabGroup {
  return { ...group };
}

function cloneWindow(window: BrowserWindow): BrowserWindow {
  return { ...window };
}

export class FakeBrowser implements BrowserApi {
  private readonly windowsById = new Map<number, BrowserWindow>();
  private readonly tabsById = new Map<number, BrowserTab>();
  private readonly groupsById = new Map<number, BrowserTabGroup>();
  private readonly windowValues = new Map<string, unknown>();
  private readonly tabValues = new Map<string, unknown>();
  private readonly storageValues = new Map<string, unknown>();
  private readonly messageListeners = new Set<BrowserMessageListener>();
  private nextTabId = 1;
  private nextGroupId = 1;
  private nextWindowId = 1;

  readonly windows = {
    getAll: async (options?: {
      populate?: boolean;
      windowTypes?: string[];
    }): Promise<BrowserWindow[]> => {
      const types = options?.windowTypes;
      return [...this.windowsById.values()]
        .filter((window) => !types || types.includes(window.type))
        .map(cloneWindow);
    },
    get: async (windowId: number): Promise<BrowserWindow> => {
      const window = this.windowsById.get(windowId);
      if (!window) throw new Error(`Window ${windowId} not found`);
      return cloneWindow(window);
    },
    getCurrent: async (): Promise<BrowserWindow> => {
      return this.windows.getLastFocused();
    },
    getLastFocused: async (): Promise<BrowserWindow> => {
      const focused = [...this.windowsById.values()].find(
        (window) => window.focused,
      );
      const fallback = [...this.windowsById.values()][0];
      if (!focused && !fallback) throw new Error("No windows");
      return cloneWindow((focused ?? fallback) as BrowserWindow);
    },
    update: async (
      windowId: number,
      props: { focused?: boolean },
    ): Promise<BrowserWindow> => {
      const window = this.windowsById.get(windowId);
      if (!window) throw new Error(`Window ${windowId} not found`);
      if (props.focused) {
        for (const other of this.windowsById.values()) other.focused = false;
        window.focused = true;
        this.windows.onFocusChanged.emit(windowId);
      }
      return cloneWindow(window);
    },
    onCreated: new FakeEvent<(window: BrowserWindow) => void>(),
    onRemoved: new FakeEvent<(windowId: number) => void>(),
    onFocusChanged: new FakeEvent<(windowId: number) => void>(),
  };

  readonly tabs = {
    query: async (queryInfo: {
      windowId?: number;
      active?: boolean;
      pinned?: boolean;
      groupId?: number;
    }): Promise<BrowserTab[]> => {
      return [...this.tabsById.values()]
        .filter(
          (tab) =>
            (queryInfo.windowId === undefined ||
              tab.windowId === queryInfo.windowId) &&
            (queryInfo.active === undefined ||
              tab.active === queryInfo.active) &&
            (queryInfo.pinned === undefined ||
              tab.pinned === queryInfo.pinned) &&
            (queryInfo.groupId === undefined ||
              tab.groupId === queryInfo.groupId),
        )
        .sort((a, b) => a.index - b.index)
        .map(cloneTab);
    },
    get: async (tabId: number): Promise<BrowserTab> => {
      const tab = this.tabsById.get(tabId);
      if (!tab) throw new Error(`Tab ${tabId} not found`);
      return cloneTab(tab);
    },
    update: async (
      tabId: number,
      props: {
        active?: boolean;
        url?: string;
        pinned?: boolean;
        muted?: boolean;
      },
    ): Promise<BrowserTab> => {
      const tab = this.requireTab(tabId);
      const changeInfo: Record<string, unknown> = {};
      if (props.active !== undefined && props.active !== tab.active) {
        tab.active = props.active;
        changeInfo.active = props.active;
        if (props.active) {
          for (const other of this.tabsById.values()) {
            if (other.windowId === tab.windowId && other.id !== tab.id) {
              other.active = false;
            }
          }
        }
      }
      if (props.url !== undefined && props.url !== tab.url) {
        tab.url = props.url;
        changeInfo.url = props.url;
      }
      if (props.muted !== undefined && props.muted !== tab.muted) {
        tab.muted = props.muted;
        changeInfo.muted = props.muted;
      }
      if (props.pinned !== undefined && props.pinned !== tab.pinned) {
        tab.pinned = props.pinned;
        changeInfo.pinned = props.pinned;
        if (props.pinned) {
          tab.groupId = -1;
          this.cleanupEmptyGroups();
        }
      }
      this.tabs.onUpdated.emit(tabId, changeInfo, cloneTab(tab));
      return cloneTab(tab);
    },
    move: async (
      tabIds: number | number[],
      moveProperties: { index: number; windowId?: number },
    ): Promise<BrowserTab[]> => {
      const ids = (Array.isArray(tabIds) ? tabIds : [tabIds]).filter((id) =>
        this.tabsById.has(id),
      );
      if (ids.length === 0) return [];
      const windowId =
        moveProperties.windowId ?? this.requireTab(ids[0]).windowId;
      const inWindow = this.tabsInWindow(windowId);
      const moving = ids
        .map((id) => this.requireTab(id))
        .sort((a, b) => a.index - b.index);
      const remaining = inWindow.filter((tab) => !ids.includes(tab.id));
      const index = Math.max(
        0,
        Math.min(moveProperties.index, remaining.length),
      );
      remaining.splice(index, 0, ...moving);
      this.reindexWindow(windowId, remaining);
      for (const tab of moving) {
        const moved = this.requireTab(tab.id);
        this.tabs.onMoved.emit(moved.id, {
          fromIndex: tab.index,
          toIndex: moved.index,
          windowId,
        });
      }
      return ids.map((id) => cloneTab(this.requireTab(id)));
    },
    group: async (options: {
      tabIds: number | number[];
      groupId?: number;
      createProperties?: { windowId?: number };
    }): Promise<number> => {
      const ids = (Array.isArray(options.tabIds)
        ? options.tabIds
        : [options.tabIds]
      ).filter((id) => this.tabsById.has(id));
      if (ids.length === 0) throw new Error("No tabs to group");
      const tabs = ids.map((id) => this.requireTab(id));
      let groupId = options.groupId;
      if (groupId !== undefined && !this.groupsById.has(groupId)) {
        throw new Error(`Group ${groupId} not found`);
      }
      if (groupId === undefined) {
        const windowId =
          options.createProperties?.windowId ?? tabs[0].windowId;
        const group: BrowserTabGroup = {
          id: this.nextGroupId,
          windowId,
          title: "",
          color: "blue",
          collapsed: false,
        };
        this.nextGroupId += 1;
        this.groupsById.set(group.id, group);
        groupId = group.id;
      }
      for (const tab of tabs) {
        if (tab.pinned) {
          tab.pinned = false;
          this.tabs.onUpdated.emit(tab.id, { pinned: false }, cloneTab(tab));
        }
        tab.groupId = groupId;
        this.tabs.onUpdated.emit(tab.id, { groupId }, cloneTab(tab));
      }
      return groupId;
    },
    ungroup: async (tabIds: number | number[]): Promise<void> => {
      const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
      for (const id of ids) {
        const tab = this.tabsById.get(id);
        if (!tab) continue;
        tab.groupId = -1;
        this.tabs.onUpdated.emit(id, { groupId: -1 }, cloneTab(tab));
      }
      this.cleanupEmptyGroups();
    },
    remove: async (tabIds: number | number[]): Promise<void> => {
      const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
      for (const id of ids) {
        const tab = this.tabsById.get(id);
        if (!tab) continue;
        const windowId = tab.windowId;
        this.tabsById.delete(id);
        this.tabs.onRemoved.emit(id, {
          windowId,
          isWindowClosing: false,
        });
        this.reindexWindow(windowId, this.tabsInWindow(windowId));
      }
      this.cleanupEmptyGroups();
    },
    create: async (props: {
      windowId?: number;
      url?: string;
      active?: boolean;
      index?: number;
    }): Promise<BrowserTab> => {
      const windowId =
        props.windowId ??
        (await this.windows.getLastFocused()).id;
      const tab = this.addTab({
        windowId,
        url: props.url,
        active: props.active,
        index: props.index,
      });
      return tab;
    },
    onCreated: new FakeEvent<(tab: BrowserTab) => void>(),
    onUpdated: new FakeEvent<
      (
        tabId: number,
        changeInfo: Record<string, unknown>,
        tab: BrowserTab,
      ) => void
    >(),
    onRemoved: new FakeEvent<
      (
        tabId: number,
        removeInfo: { windowId: number; isWindowClosing: boolean },
      ) => void
    >(),
    onMoved: new FakeEvent<
      (
        tabId: number,
        moveInfo: { fromIndex: number; toIndex: number; windowId: number },
      ) => void
    >(),
    onActivated: new FakeEvent<
      (activeInfo: { tabId: number; windowId: number }) => void
    >(),
    onAttached: new FakeEvent<
      (
        tabId: number,
        attachInfo: { newWindowId: number; newPosition: number },
      ) => void
    >(),
    onDetached: new FakeEvent<
      (
        tabId: number,
        detachInfo: { oldWindowId: number; oldPosition: number },
      ) => void
    >(),
  };

  readonly tabGroups = {
    query: async (queryInfo: {
      windowId?: number;
    }): Promise<BrowserTabGroup[]> => {
      return [...this.groupsById.values()]
        .filter(
          (group) =>
            queryInfo.windowId === undefined ||
            group.windowId === queryInfo.windowId,
        )
        .map(cloneGroup);
    },
    get: async (groupId: number): Promise<BrowserTabGroup> => {
      const group = this.groupsById.get(groupId);
      if (!group) throw new Error(`Group ${groupId} not found`);
      return cloneGroup(group);
    },
    update: async (
      groupId: number,
      props: { title?: string; color?: string; collapsed?: boolean },
    ): Promise<BrowserTabGroup> => {
      const group = this.groupsById.get(groupId);
      if (!group) throw new Error(`Group ${groupId} not found`);
      if (props.title !== undefined) group.title = props.title;
      if (props.color !== undefined) group.color = props.color;
      if (props.collapsed !== undefined) group.collapsed = props.collapsed;
      return cloneGroup(group);
    },
    move: async (
      groupId: number,
      props: { index: number; windowId?: number },
    ): Promise<BrowserTabGroup> => {
      const group = this.groupsById.get(groupId);
      if (!group) throw new Error(`Group ${groupId} not found`);
      const windowId = props.windowId ?? group.windowId;
      if (windowId !== group.windowId) {
        throw new Error("Moving groups between windows is not supported");
      }
      const inWindow = this.tabsInWindow(windowId);
      const moving = inWindow.filter((tab) => tab.groupId === groupId);
      const remaining = inWindow.filter((tab) => tab.groupId !== groupId);
      const index = Math.max(0, Math.min(props.index, remaining.length));
      remaining.splice(index, 0, ...moving);
      this.reindexWindow(windowId, remaining);
      for (const tab of moving) {
        const moved = this.requireTab(tab.id);
        this.tabs.onMoved.emit(moved.id, {
          fromIndex: tab.index,
          toIndex: moved.index,
          windowId,
        });
      }
      return cloneGroup(group);
    },
  };

  readonly sessions = {
    setTabValue: async (
      tabId: number,
      key: string,
      value: unknown,
    ): Promise<void> => {
      this.tabValues.set(`${tabId}:${key}`, value);
    },
    getTabValue: async (tabId: number, key: string): Promise<unknown> => {
      return this.tabValues.get(`${tabId}:${key}`);
    },
    removeTabValue: async (tabId: number, key: string): Promise<void> => {
      this.tabValues.delete(`${tabId}:${key}`);
    },
    setWindowValue: async (
      windowId: number,
      key: string,
      value: unknown,
    ): Promise<void> => {
      this.windowValues.set(`${windowId}:${key}`, value);
    },
    getWindowValue: async (
      windowId: number,
      key: string,
    ): Promise<unknown> => {
      return this.windowValues.get(`${windowId}:${key}`);
    },
    removeWindowValue: async (
      windowId: number,
      key: string,
    ): Promise<void> => {
      this.windowValues.delete(`${windowId}:${key}`);
    },
  };

  readonly storage = {
    local: {
      get: async (
        keys?: string | string[] | Record<string, unknown> | null,
      ): Promise<Record<string, unknown>> => {
        if (keys === null || keys === undefined) {
          return Object.fromEntries(this.storageValues);
        }
        if (typeof keys === "string") {
          return this.storageValues.has(keys)
            ? { [keys]: this.storageValues.get(keys) }
            : {};
        }
        if (Array.isArray(keys)) {
          const result: Record<string, unknown> = {};
          for (const key of keys) {
            if (this.storageValues.has(key)) {
              result[key] = this.storageValues.get(key);
            }
          }
          return result;
        }
        const result: Record<string, unknown> = {};
        for (const [key, fallback] of Object.entries(keys)) {
          result[key] = this.storageValues.has(key)
            ? this.storageValues.get(key)
            : fallback;
        }
        return result;
      },
      set: async (items: Record<string, unknown>): Promise<void> => {
        for (const [key, value] of Object.entries(items)) {
          this.storageValues.set(key, value);
        }
      },
      remove: async (keys: string | string[]): Promise<void> => {
        for (const key of Array.isArray(keys) ? keys : [keys]) {
          this.storageValues.delete(key);
        }
      },
    },
  };

  readonly runtime = {
    sendMessage: async (message: unknown): Promise<unknown> => {
      this.sentMessages.push(message);
      for (const listener of this.messageListeners) {
        const response = listener(
          message,
          { id: "fake-extension" } satisfies BrowserMessageSender,
          () => undefined,
        );
        if (response instanceof Promise) return response;
        if (response !== undefined) return response;
      }
      return undefined;
    },
    onMessage: {
      addListener: (listener: BrowserMessageListener): void => {
        this.messageListeners.add(listener);
      },
      removeListener: (listener: BrowserMessageListener): void => {
        this.messageListeners.delete(listener);
      },
      hasListener: (listener: BrowserMessageListener): boolean =>
        this.messageListeners.has(listener),
    },
    getURL: (path: string): string => `moz-extension://fake/${path}`,
    openOptionsPage: async (): Promise<void> => {
      this.optionsPageOpened = true;
    },
  };

  readonly sentMessages: unknown[] = [];

  readonly action = {
    onClicked: new FakeEvent<(tab: BrowserTab) => void>(),
  };

  readonly sidebarAction = {
    open: async (): Promise<void> => {
      this.sidebarOpen = true;
    },
    close: async (): Promise<void> => {
      this.sidebarOpen = false;
    },
    toggle: async (): Promise<void> => {
      this.sidebarOpen = !this.sidebarOpen;
    },
  };

  readonly commands = {
    getAll: async (): Promise<BrowserCommand[]> => [
      {
        name: "_execute_sidebar_action",
        description: "Open the AC-GroupTree tab strip",
        shortcut: "Alt+Shift+T",
      },
      {
        name: "search-tabs",
        description: "Search open tabs across windows",
        shortcut: "Ctrl+Alt+F",
      },
    ],
    openShortcutSettings: async (): Promise<void> => {
      this.shortcutSettingsOpened = true;
    },
    onCommand: new FakeEvent<(command: string, tab?: BrowserTab) => void>(),
  };

  readonly menus = {
    create: (properties: MenuCreateProperties): string => {
      const id = String(properties.id ?? this.nextMenuId);
      this.nextMenuId += 1;
      this.menuItems.set(id, { ...properties, id });
      return id;
    },
    remove: async (menuId: string | number): Promise<void> => {
      this.menuItems.delete(String(menuId));
    },
    update: async (
      menuId: string | number,
      properties: Partial<MenuCreateProperties>,
    ): Promise<void> => {
      const id = String(menuId);
      const existing = this.menuItems.get(id);
      if (existing) this.menuItems.set(id, { ...existing, ...properties });
    },
    overrideContext: (options: {
      showDefaults?: boolean;
      context?: "tab" | "bookmark";
      tabId?: number;
      bookmarkId?: string;
    }): void => {
      this.lastMenuContext = options;
    },
    onClicked: new FakeEvent<
      (info: { menuItemId: string | number }, tab?: BrowserTab) => void
    >(),
    onHidden: new FakeEvent<() => void>(),
  };

  readonly menuItems = new Map<string, MenuCreateProperties>();
  lastMenuContext: {
    showDefaults?: boolean;
    context?: "tab" | "bookmark";
    tabId?: number;
    bookmarkId?: string;
  } | null = null;
  private nextMenuId = 1;

  optionsPageOpened = false;
  sidebarOpen = false;
  shortcutSettingsOpened = false;

  addWindow(
    overrides: Partial<Pick<BrowserWindow, "id" | "incognito" | "focused" | "type">> = {},
  ): BrowserWindow {
    const id = overrides.id ?? this.nextWindowId;
    this.nextWindowId = Math.max(this.nextWindowId, id + 1);
    const window: BrowserWindow = {
      id,
      focused: overrides.focused ?? this.windowsById.size === 0,
      incognito: overrides.incognito ?? false,
      type: overrides.type ?? "normal",
    };
    this.windowsById.set(id, window);
    this.windows.onCreated.emit(cloneWindow(window));
    if (window.focused) this.windows.onFocusChanged.emit(id);
    return cloneWindow(window);
  }

  addTab(input: FakeTabInput = {}): BrowserTab {
    const windowId =
      input.windowId ?? [...this.windowsById.keys()][0] ?? this.addWindow().id;
    if (!this.windowsById.has(windowId)) this.addWindow({ id: windowId });
    const existing = this.tabsInWindow(windowId);
    const index =
      input.index === undefined
        ? existing.length
        : Math.max(0, Math.min(input.index, existing.length));
    const tab: BrowserTab = {
      id: this.nextTabId,
      windowId,
      index,
      groupId: input.groupId ?? -1,
      pinned: input.pinned ?? false,
      active: input.active ?? existing.length === 0,
      title: input.title ?? `Tab ${this.nextTabId}`,
      url: input.url ?? `https://example.com/${this.nextTabId}`,
      favIconUrl: input.favIconUrl ?? "",
      discarded: input.discarded ?? false,
      audible: input.audible ?? false,
      muted: input.muted ?? false,
      splitViewId: input.splitViewId ?? null,
      cookieStoreId: input.cookieStoreId ?? "firefox-default",
    };
    this.nextTabId += 1;
    this.tabsById.set(tab.id, tab);
    existing.splice(index, 0, tab);
    this.reindexWindow(windowId, existing);
    if (tab.active) {
      for (const other of this.tabsById.values()) {
        if (other.windowId === windowId && other.id !== tab.id) {
          other.active = false;
        }
      }
    }
    this.tabs.onCreated.emit(cloneTab(tab));
    if (tab.active) {
      this.tabs.onActivated.emit({ tabId: tab.id, windowId });
    }
    return cloneTab(tab);
  }

  addGroup(input: FakeGroupInput = {}): BrowserTabGroup {
    const windowId =
      input.windowId ?? [...this.windowsById.keys()][0] ?? this.addWindow().id;
    const group: BrowserTabGroup = {
      id: this.nextGroupId,
      windowId,
      title: input.title ?? `Group ${this.nextGroupId}`,
      color: input.color ?? "blue",
      collapsed: input.collapsed ?? false,
    };
    this.nextGroupId += 1;
    this.groupsById.set(group.id, group);
    return cloneGroup(group);
  }

  assignTabToGroup(tabId: number, groupId: number): void {
    const tab = this.requireTab(tabId);
    if (!this.groupsById.has(groupId)) {
      throw new Error(`Group ${groupId} not found`);
    }
    tab.groupId = groupId;
    this.tabs.onUpdated.emit(tabId, { groupId }, cloneTab(tab));
  }

  removeWindow(windowId: number): void {
    const tabs = this.tabsInWindow(windowId);
    for (const tab of tabs) this.tabsById.delete(tab.id);
    for (const group of [...this.groupsById.values()]) {
      if (group.windowId === windowId) this.groupsById.delete(group.id);
    }
    this.windowsById.delete(windowId);
    this.windows.onRemoved.emit(windowId);
  }

  emitMessage(message: unknown, sender: BrowserMessageSender = {}): void {
    for (const listener of this.messageListeners) {
      void listener(message, sender, () => undefined);
    }
  }

  private requireTab(tabId: number): BrowserTab {
    const tab = this.tabsById.get(tabId);
    if (!tab) throw new Error(`Tab ${tabId} not found`);
    return tab;
  }

  private tabsInWindow(windowId: number): BrowserTab[] {
    return [...this.tabsById.values()]
      .filter((tab) => tab.windowId === windowId)
      .sort((a, b) => a.index - b.index);
  }

  private reindexWindow(windowId: number, tabs: BrowserTab[]): void {
    tabs.forEach((tab, index) => {
      tab.index = index;
      tab.windowId = windowId;
    });
  }

  private cleanupEmptyGroups(): void {
    const used = new Set(
      [...this.tabsById.values()]
        .map((tab) => tab.groupId)
        .filter((groupId) => groupId !== -1),
    );
    for (const groupId of [...this.groupsById.keys()]) {
      if (!used.has(groupId)) this.groupsById.delete(groupId);
    }
  }
}
