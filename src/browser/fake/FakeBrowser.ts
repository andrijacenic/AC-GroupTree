import {
	CHROMIUM_CAPABILITIES,
	type BrowserApi,
	type BrowserCapabilities,
	type BrowserIdentityAdapter,
	type BrowserCommand,
	type BrowserEvent,
	type BrowserMessageListener,
	type BrowserMessageSender,
	type BrowserPanelControl,
	type BrowserTab,
	type BrowserTabGroup,
	type BrowserWindow,
	type BrowserTarget,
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

	get count(): number {
		return this.listeners.size;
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
	openerTabId?: number;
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

function resolveMoveIndex(index: number, length: number): number {
	if (index === -1) return length;
	if (index < -1) throw new Error("Index must be -1 or greater");
	return Math.min(index, length);
}

function createStorageArea(values: Map<string, unknown>) {
	return {
		get: async (
			keys?: string | string[] | Record<string, unknown> | null,
		): Promise<Record<string, unknown>> => {
			if (keys === null || keys === undefined) {
				return Object.fromEntries(values);
			}
			if (typeof keys === "string") {
				return values.has(keys) ? { [keys]: values.get(keys) } : {};
			}
			if (Array.isArray(keys)) {
				const result: Record<string, unknown> = {};
				for (const key of keys) {
					if (values.has(key)) result[key] = values.get(key);
				}
				return result;
			}
			const result: Record<string, unknown> = {};
			for (const [key, fallback] of Object.entries(keys)) {
				result[key] = values.has(key) ? values.get(key) : fallback;
			}
			return result;
		},
		set: async (items: Record<string, unknown>): Promise<void> => {
			for (const [key, value] of Object.entries(items)) {
				values.set(key, value);
			}
		},
		remove: async (keys: string | string[]): Promise<void> => {
			for (const key of Array.isArray(keys) ? keys : [keys]) {
				values.delete(key);
			}
		},
		clear: async (): Promise<void> => {
			values.clear();
		},
	};
}

export type FakeBrowserProfile = "firefox" | "chromium";

export interface FakeBrowserOptions {
	profile?: FakeBrowserProfile;
	identity?: BrowserIdentityAdapter;
}

export class FakeBrowser implements BrowserApi {
	readonly profile: FakeBrowserProfile;
	readonly target: BrowserTarget;
	readonly capabilities: BrowserCapabilities;
	readonly panel: BrowserPanelControl;
	readonly identity?: BrowserIdentityAdapter;
	private readonly windowsById = new Map<number, BrowserWindow>();
	private readonly tabsById = new Map<number, BrowserTab>();
	private readonly groupsById = new Map<number, BrowserTabGroup>();
	private readonly windowValues = new Map<string, unknown>();
	private readonly tabValues = new Map<string, unknown>();
	private readonly storageValues = new Map<string, unknown>();
	private readonly sessionStorageValues = new Map<string, unknown>();
	private readonly messageListeners = new Set<BrowserMessageListener>();
	private nextTabId = 1;
	private nextGroupId = 1;
	private nextWindowId = 1;

	constructor(options: FakeBrowserOptions = {}) {
		this.profile = options.profile ?? "firefox";
		const chromium = this.profile === "chromium";
		this.target = chromium ? "chromium" : "firefox";
		this.capabilities = chromium
			? { ...CHROMIUM_CAPABILITIES }
			: {
					target: "firefox",
					nativeTabGroups: true,
					panel: "sidebar",
					panelCommand: "_execute_sidebar_action",
					panelClose: true,
					userChrome: true,
					containers: true,
					persistentTabIdentity: true,
					serviceWorkerBackground: false,
					shortcutSettingsPage: true,
					incognitoSearchTab: true,
				};
		this.identity = options.identity;
		const panel = (this.panel = {
			kind: chromium ? "side-panel" : "sidebar",
			commandName: chromium ? "open-panel" : "_execute_sidebar_action",
			open: async (windowId?: number): Promise<void> => {
				const targetWindow =
					windowId ?? (await this.windows.getLastFocused()).id;
				this.panelOpen = true;
				this.panelWindowId = targetWindow;
			},
			close: async (windowId?: number): Promise<void> => {
				this.panelOpen = false;
				this.panelWindowId = windowId ?? null;
			},
		});
		if (chromium) {
			this.panel.configureAction = async (): Promise<void> => {
				this.panelConfigured = true;
			};
		}
	}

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
				for (const other of this.windowsById.values())
					other.focused = false;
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
						if (
							other.windowId === tab.windowId &&
							other.id !== tab.id
						) {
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
			const ids = (Array.isArray(tabIds) ? tabIds : [tabIds]).filter(
				(id) => this.tabsById.has(id),
			);
			if (ids.length === 0) return [];
			const windowId =
				moveProperties.windowId ?? this.requireTab(ids[0]).windowId;
			const inWindow = this.tabsInWindow(windowId);
			const moving = ids
				.map((id) => this.requireTab(id))
				.sort((a, b) => a.index - b.index);
			const remaining = inWindow.filter((tab) => !ids.includes(tab.id));
			const index = resolveMoveIndex(
				moveProperties.index,
				remaining.length,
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
			const ids = (
				Array.isArray(options.tabIds)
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
				this.tabGroups.onCreated.emit(cloneGroup(group));
			}
			for (const tab of tabs) {
				if (tab.pinned) {
					tab.pinned = false;
					this.tabs.onUpdated.emit(
						tab.id,
						{ pinned: false },
						cloneTab(tab),
					);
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
			openerTabId?: number;
		}): Promise<BrowserTab> => {
			const windowId =
				props.windowId ?? (await this.windows.getLastFocused()).id;
			const tab = this.addTab({
				windowId,
				url: props.url,
				active: props.active,
				index: props.index,
				openerTabId: props.openerTabId,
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
				moveInfo: {
					fromIndex: number;
					toIndex: number;
					windowId: number;
				},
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
			if (props.collapsed !== undefined)
				group.collapsed = props.collapsed;
			const updated = cloneGroup(group);
			this.tabGroups.onUpdated.emit(updated);
			return updated;
		},
		move: async (
			groupId: number,
			props: { index: number; windowId?: number },
		): Promise<BrowserTabGroup> => {
			const group = this.groupsById.get(groupId);
			if (!group) throw new Error(`Group ${groupId} not found`);
			const windowId = props.windowId ?? group.windowId;
			if (windowId !== group.windowId) {
				throw new Error(
					"Moving groups between windows is not supported",
				);
			}
			const inWindow = this.tabsInWindow(windowId);
			const moving = inWindow.filter((tab) => tab.groupId === groupId);
			const remaining = inWindow.filter((tab) => tab.groupId !== groupId);
			const index = resolveMoveIndex(props.index, remaining.length);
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
			const moved = cloneGroup(group);
			this.tabGroups.onMoved.emit(moved);
			return moved;
		},
		onCreated: new FakeEvent<(group: BrowserTabGroup) => void>(),
		onUpdated: new FakeEvent<(group: BrowserTabGroup) => void>(),
		onRemoved: new FakeEvent<(group: BrowserTabGroup) => void>(),
		onMoved: new FakeEvent<(group: BrowserTabGroup) => void>(),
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
		local: createStorageArea(this.storageValues),
		session: createStorageArea(this.sessionStorageValues),
	};

	readonly runtime = {
		onSuspend: new FakeEvent<() => void>(),
		sendMessage: async (message: unknown): Promise<unknown> => {
			this.sentMessages.push(message);
			let responded = false;
			let pendingAsync = false;
			let resolveResponse: (value: unknown) => void = () => undefined;
			let rejectResponse: (reason: unknown) => void = () => undefined;
			const response = new Promise<unknown>((resolve, reject) => {
				resolveResponse = resolve;
				rejectResponse = reject;
			});
			const sendResponse = (value?: unknown): void => {
				if (responded) return;
				responded = true;
				resolveResponse(value);
			};

			try {
				for (const listener of [...this.messageListeners]) {
					const result = listener(
						message,
						{ id: "fake-extension" } satisfies BrowserMessageSender,
						sendResponse,
					);
					if (result instanceof Promise) {
						if (responded) {
							void result.catch(() => undefined);
						} else {
							responded = true;
							void result.then(resolveResponse, rejectResponse);
						}
						continue;
					}
					if (result === true) {
						pendingAsync = true;
						continue;
					}
				}
			} catch (error) {
				if (responded) {
					console.warn(
						"[FakeBrowser] onMessage listener threw after responding",
						error,
					);
				} else {
					responded = true;
					rejectResponse(error);
				}
			}

			if (responded || pendingAsync) return response;
			if (this.profile === "chromium") {
				throw new Error(
					"The message port closed before a response was received.",
				);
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
		notify: async (message: unknown): Promise<void> => {
			this.sentMessages.push(message);
		},
		getURL: (path: string): string =>
			this.profile === "chromium"
				? `chrome-extension://fake/${path}`
				: `moz-extension://fake/${path}`,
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
		getAll: async (): Promise<BrowserCommand[]> =>
			this.profile === "chromium"
				? [
						{
							name: "open-panel",
							description: "Open the AC-GroupTree panel",
							shortcut: "Alt+Shift+T",
						},
						{
							name: "search-tabs",
							description: "Search open tabs across windows",
							shortcut: "Ctrl+Shift+F",
						},
					]
				: [
						{
							name: "_execute_sidebar_action",
							description: "Open the AC-GroupTree panel",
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

	optionsPageOpened = false;
	sidebarOpen = false;
	shortcutSettingsOpened = false;
	panelOpen = false;
	panelWindowId: number | null = null;
	panelConfigured = false;

	addWindow(
		overrides: Partial<
			Pick<BrowserWindow, "id" | "incognito" | "focused" | "type">
		> = {},
	): BrowserWindow {
		const id = overrides.id ?? this.nextWindowId;
		this.nextWindowId = Math.max(this.nextWindowId, id + 1);
		if (overrides.focused) {
			for (const other of this.windowsById.values()) {
				other.focused = false;
			}
		}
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
			input.windowId ??
			[...this.windowsById.keys()][0] ??
			this.addWindow().id;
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
			openerTabId: input.openerTabId,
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
			input.windowId ??
			[...this.windowsById.keys()][0] ??
			this.addWindow().id;
		const group: BrowserTabGroup = {
			id: this.nextGroupId,
			windowId,
			title: input.title ?? `Group ${this.nextGroupId}`,
			color: input.color ?? "blue",
			collapsed: input.collapsed ?? false,
		};
		this.nextGroupId += 1;
		this.groupsById.set(group.id, group);
		const created = cloneGroup(group);
		this.tabGroups.onCreated.emit(created);
		return created;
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
			if (group.windowId === windowId) {
				this.groupsById.delete(group.id);
				this.tabGroups.onRemoved.emit(cloneGroup(group));
			}
		}
		this.windowsById.delete(windowId);
		this.windows.onRemoved.emit(windowId);
	}

	emitMessage(message: unknown, sender: BrowserMessageSender = {}): void {
		for (const listener of this.messageListeners) {
			void listener(message, sender, () => undefined);
		}
	}

	get messageListenerCount(): number {
		return this.messageListeners.size;
	}

	dispatchMessage(
		message: unknown,
		sender: BrowserMessageSender = {},
	): Promise<{ handled: boolean; response?: unknown }> {
		return new Promise((resolve) => {
			let pending = false;
			for (const listener of this.messageListeners) {
				let handled = false;
				let responded = false;
				const sendResponse = (response?: unknown): void => {
					if (responded) return;
					responded = true;
					resolve({ handled, response });
				};
				const result = listener(message, sender, sendResponse);
				if (result === true) {
					handled = true;
					pending = true;
					continue;
				}
				if (result !== false && result !== undefined) {
					resolve({ handled: true, response: result });
					return;
				}
			}
			if (!pending) resolve({ handled: false });
		});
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
			if (!used.has(groupId)) {
				const group = this.groupsById.get(groupId);
				this.groupsById.delete(groupId);
				if (group) this.tabGroups.onRemoved.emit(cloneGroup(group));
			}
		}
	}
}
