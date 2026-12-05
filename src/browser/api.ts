export interface BrowserEvent<T extends (...args: never[]) => unknown> {
  addListener(listener: T): void;
  removeListener(listener: T): void;
  hasListener?(listener: T): boolean;
}

export interface BrowserWindow {
  id: number;
  focused: boolean;
  incognito: boolean;
  type: string;
}

export interface BrowserTab {
  id: number;
  windowId: number;
  index: number;
  groupId: number;
  pinned: boolean;
  active: boolean;
  title: string;
  url: string;
  favIconUrl?: string;
  discarded: boolean;
  audible: boolean;
  muted: boolean;
  splitViewId?: number | null;
  cookieStoreId: string;
}

export interface BrowserTabGroup {
  id: number;
  windowId: number;
  title: string;
  color: string;
  collapsed: boolean;
}

export interface BrowserCommand {
  name: string;
  description?: string;
  shortcut?: string | null;
}

export interface BrowserMessageSender {
  id?: string;
  url?: string;
  tab?: BrowserTab;
}

export interface MenuClickInfo {
  menuItemId: string | number;
}

export interface MenuCreateProperties {
  id?: string;
  title?: string;
  contexts?: string[];
  documentUrlPatterns?: string[];
  viewTypes?: string[];
  type?: "normal" | "separator";
  visible?: boolean;
}

export interface BrowserMenus {
  create(properties: MenuCreateProperties): string | number;
  remove(menuId: string | number): Promise<void>;
  update(
    menuId: string | number,
    properties: Partial<MenuCreateProperties>,
  ): Promise<void>;
  overrideContext(options: {
    showDefaults?: boolean;
    context?: "tab" | "bookmark";
    tabId?: number;
    bookmarkId?: string;
  }): void;
  onClicked: BrowserEvent<
    (info: MenuClickInfo, tab?: BrowserTab) => void
  >;
  onHidden: BrowserEvent<() => void>;
}

export type BrowserMessageListener = (
  message: unknown,
  sender: BrowserMessageSender,
  sendResponse: (response?: unknown) => void,
) => boolean | void | Promise<unknown>;

export interface BrowserApi {
  windows: {
    getAll(options?: {
      populate?: boolean;
      windowTypes?: string[];
    }): Promise<BrowserWindow[]>;
    get(windowId: number): Promise<BrowserWindow>;
    getCurrent(): Promise<BrowserWindow>;
    getLastFocused(options?: {
      windowTypes?: string[];
    }): Promise<BrowserWindow>;
    update(
      windowId: number,
      props: { focused?: boolean },
    ): Promise<BrowserWindow>;
    onCreated: BrowserEvent<(window: BrowserWindow) => void>;
    onRemoved: BrowserEvent<(windowId: number) => void>;
    onFocusChanged: BrowserEvent<(windowId: number) => void>;
  };
  tabs: {
    query(queryInfo: {
      windowId?: number;
      active?: boolean;
      pinned?: boolean;
      groupId?: number;
    }): Promise<BrowserTab[]>;
    get(tabId: number): Promise<BrowserTab>;
    update(
      tabId: number,
      props: {
        active?: boolean;
        url?: string;
        pinned?: boolean;
        muted?: boolean;
      },
    ): Promise<BrowserTab>;
    move(
      tabIds: number | number[],
      moveProperties: { index: number; windowId?: number },
    ): Promise<BrowserTab[]>;
    group(options: {
      tabIds: number | number[];
      groupId?: number;
      createProperties?: { windowId?: number };
    }): Promise<number>;
    ungroup(tabIds: number | number[]): Promise<void>;
    remove(tabIds: number | number[]): Promise<void>;
    create(props: {
      windowId?: number;
      url?: string;
      active?: boolean;
      index?: number;
    }): Promise<BrowserTab>;
    onCreated: BrowserEvent<(tab: BrowserTab) => void>;
    onUpdated: BrowserEvent<
      (
        tabId: number,
        changeInfo: Record<string, unknown>,
        tab: BrowserTab,
      ) => void
    >;
    onRemoved: BrowserEvent<
      (tabId: number, removeInfo: { windowId: number; isWindowClosing: boolean }) => void
    >;
    onMoved: BrowserEvent<
      (tabId: number, moveInfo: { fromIndex: number; toIndex: number; windowId: number }) => void
    >;
    onActivated: BrowserEvent<
      (activeInfo: { tabId: number; windowId: number }) => void
    >;
    onAttached: BrowserEvent<
      (tabId: number, attachInfo: { newWindowId: number; newPosition: number }) => void
    >;
    onDetached: BrowserEvent<
      (tabId: number, detachInfo: { oldWindowId: number; oldPosition: number }) => void
    >;
  };
  tabGroups: {
    query(queryInfo: { windowId?: number }): Promise<BrowserTabGroup[]>;
    get(groupId: number): Promise<BrowserTabGroup>;
    update(
      groupId: number,
      props: {
        title?: string;
        color?: string;
        collapsed?: boolean;
      },
    ): Promise<BrowserTabGroup>;
    move(
      groupId: number,
      props: { index: number; windowId?: number },
    ): Promise<BrowserTabGroup>;
  };
  sessions: {
    setTabValue(tabId: number, key: string, value: unknown): Promise<void>;
    getTabValue(tabId: number, key: string): Promise<unknown>;
    removeTabValue(tabId: number, key: string): Promise<void>;
    setWindowValue(windowId: number, key: string, value: unknown): Promise<void>;
    getWindowValue(windowId: number, key: string): Promise<unknown>;
    removeWindowValue(windowId: number, key: string): Promise<void>;
  };
  storage: {
    local: {
      get(keys?: string | string[] | Record<string, unknown> | null): Promise<
        Record<string, unknown>
      >;
      set(items: Record<string, unknown>): Promise<void>;
      remove(keys: string | string[]): Promise<void>;
    };
  };
  runtime: {
    sendMessage(message: unknown): Promise<unknown>;
    onMessage: BrowserEvent<BrowserMessageListener>;
    getURL(path: string): string;
    openOptionsPage?(): Promise<void>;
    lastError?: { message?: string };
  };
  action?: {
    onClicked: BrowserEvent<(tab: BrowserTab) => void>;
  };
  sidebarAction?: {
    open(): Promise<void>;
    close(): Promise<void>;
    toggle?(): Promise<void>;
  };
  commands: {
    getAll(): Promise<BrowserCommand[]>;
    openShortcutSettings?(): Promise<void>;
    onCommand: BrowserEvent<(command: string, tab?: BrowserTab) => void>;
  };
  menus?: BrowserMenus;
}

export function getBrowserApi(): BrowserApi {
  const api = (globalThis as { browser?: BrowserApi }).browser;
  if (!api) {
    throw new Error(
      "Firefox browser API is unavailable. This build must run as an extension.",
    );
  }
  return api;
}
