import {
	registerChromiumApiFactory,
	CHROMIUM_CAPABILITIES,
	type BrowserApi,
	type BrowserCapabilities,
	type BrowserCommand,
	type BrowserEvent,
	type BrowserIdentityAdapter,
	type BrowserIdentityRestoreResult,
	type BrowserMessageListener,
	type BrowserMessageSender,
	type BrowserPanelControl,
	type BrowserStorageArea,
	type BrowserTab,
	type BrowserTabGroup,
	type BrowserWindow,
} from "./api";
import {
	matchSessionRestore,
	type RestoreLiveTab,
	type RestoreLiveWindow,
} from "@/core/session-restore";
import { isTab, type WindowTree } from "@/core/types";

type AnyListener = (...args: any[]) => any;

interface ChromeEvent {
	addListener(listener: AnyListener): void;
	removeListener(listener: AnyListener): void;
	hasListener?(listener: AnyListener): boolean;
}

interface RawStorageArea {
	get(keys?: unknown): Promise<unknown>;
	set(items: Record<string, unknown>): Promise<void>;
	remove(keys: string | string[]): Promise<void>;
	clear?: () => Promise<void>;
}

interface RawTab {
	id?: number;
	windowId?: number;
	index?: number;
	groupId?: number;
	pinned?: boolean;
	active?: boolean;
	title?: string;
	url?: string;
	pendingUrl?: string;
	favIconUrl?: string;
	discarded?: boolean;
	audible?: boolean;
	muted?: boolean;
	mutedInfo?: { muted?: boolean };
	splitViewId?: number;
	cookieStoreId?: string;
	openerTabId?: number;
}

interface RawTabGroup {
	id: number;
	windowId: number;
	title?: string;
	color: string;
	collapsed?: boolean;
}

interface RawWindow {
	id?: number;
	focused?: boolean;
	incognito?: boolean;
	type?: string;
}

interface RawChromeApi {
	runtime?: {
		sendMessage(message: unknown): Promise<unknown>;
		onMessage?: ChromeEvent;
		onSuspend?: ChromeEvent;
		getURL(path: string): string;
		openOptionsPage?: () => Promise<void>;
		lastError?: { message?: string };
	};
	storage?: {
		local?: RawStorageArea;
		session?: RawStorageArea;
	};
	windows?: {
		getAll(options?: {
			populate?: boolean;
			windowTypes?: string[];
		}): Promise<RawWindow[]>;
		get(windowId: number): Promise<RawWindow>;
		getCurrent(): Promise<RawWindow>;
		getLastFocused(options?: {
			windowTypes?: string[];
		}): Promise<RawWindow>;
		update(
			windowId: number,
			props: { focused?: boolean },
		): Promise<RawWindow>;
		onCreated?: ChromeEvent;
		onRemoved?: ChromeEvent;
		onFocusChanged?: ChromeEvent;
	};
	tabs?: {
		query(queryInfo: Record<string, unknown>): Promise<RawTab[]>;
		get(tabId: number): Promise<RawTab>;
		update(
			tabId: number,
			props: Record<string, unknown>,
		): Promise<RawTab | undefined>;
		move(
			tabIds: number | number[],
			moveProperties: { index: number; windowId?: number },
		): Promise<RawTab | RawTab[]>;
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
		}): Promise<RawTab>;
		onCreated?: ChromeEvent;
		onUpdated?: ChromeEvent;
		onRemoved?: ChromeEvent;
		onMoved?: ChromeEvent;
		onActivated?: ChromeEvent;
		onAttached?: ChromeEvent;
		onDetached?: ChromeEvent;
	};
	tabGroups?: {
		query(queryInfo: { windowId?: number }): Promise<RawTabGroup[]>;
		get(groupId: number): Promise<RawTabGroup>;
		update(
			groupId: number,
			props: { title?: string; color?: string; collapsed?: boolean },
		): Promise<RawTabGroup | undefined>;
		move(
			groupId: number,
			props: { index: number; windowId?: number },
		): Promise<RawTabGroup | undefined>;
		onCreated?: ChromeEvent;
		onUpdated?: ChromeEvent;
		onRemoved?: ChromeEvent;
		onMoved?: ChromeEvent;
	};
	sidePanel?: {
		open(options: { windowId?: number; tabId?: number }): Promise<void>;
		close?(options: { windowId?: number; tabId?: number }): Promise<void>;
		setPanelBehavior?(behavior: {
			openPanelOnActionClick?: boolean;
		}): Promise<void>;
	};
	commands?: {
		getAll(): Promise<
			Array<{ name?: string; description?: string; shortcut?: string }>
		>;
		onCommand?: ChromeEvent;
	};
}

const IDENTITY_STORAGE_KEY = "acgrouptree.identity.v1";
const IDENTITY_STORE_VERSION = 1;
const TAB_EDIT_RETRY_DELAY_MS = 60;
const TAB_EDIT_RETRY_ATTEMPTS = 4;

function noopEvent<T extends (...args: any[]) => any>(): BrowserEvent<T> {
	return {
		addListener: () => undefined,
		removeListener: () => undefined,
		hasListener: () => false,
	};
}

function mappedEvent<T extends (...args: any[]) => any>(
	raw: ChromeEvent | undefined,
	transform: (args: any[]) => any[] = (args) => args,
): BrowserEvent<T> {
	if (!raw) return noopEvent<T>();
	const wrappers = new Map<T, AnyListener>();
	return {
		addListener(listener: T) {
			if (wrappers.has(listener)) return;
			const wrapped: AnyListener = (...args: any[]) => {
				listener(...(transform(args) as Parameters<T>));
			};
			wrappers.set(listener, wrapped);
			raw.addListener(wrapped);
		},
		removeListener(listener: T) {
			const wrapped = wrappers.get(listener);
			if (!wrapped) return;
			wrappers.delete(listener);
			raw.removeListener(wrapped);
		},
		hasListener(listener: T) {
			return wrappers.has(listener);
		},
	};
}

function messageEvent(
	raw: ChromeEvent | undefined,
): BrowserEvent<BrowserMessageListener> {
	if (!raw) return noopEvent<BrowserMessageListener>();
	const wrappers = new Map<BrowserMessageListener, AnyListener>();
	return {
		addListener(listener: BrowserMessageListener) {
			if (wrappers.has(listener)) return;
			const wrapped: AnyListener = (
				message: unknown,
				sender: BrowserMessageSender,
				sendResponse: (response?: unknown) => void,
			) => {
				const result = listener(message, sender, sendResponse);
				if (
					result &&
					typeof (result as PromiseLike<unknown>).then === "function"
				) {
					void Promise.resolve(result).then(
						(response) => sendResponse(response),
						(error) =>
							sendResponse({
								ok: false,
								error:
									error instanceof Error
										? error.message
										: String(error),
							}),
					);
					return true;
				}
				return result === true;
			};
			wrappers.set(listener, wrapped);
			raw.addListener(wrapped);
		},
		removeListener(listener: BrowserMessageListener) {
			const wrapped = wrappers.get(listener);
			if (!wrapped) return;
			wrappers.delete(listener);
			raw.removeListener(wrapped);
		},
		hasListener(listener: BrowserMessageListener) {
			return wrappers.has(listener);
		},
	};
}

function normalizeWindow(raw: RawWindow): BrowserWindow {
	return {
		id: typeof raw.id === "number" ? raw.id : -1,
		focused: raw.focused === true,
		incognito: raw.incognito === true,
		type: raw.type ?? "normal",
	};
}

function normalizeTab(raw: RawTab): BrowserTab {
	return {
		id: typeof raw.id === "number" ? raw.id : -1,
		windowId: typeof raw.windowId === "number" ? raw.windowId : -1,
		index: typeof raw.index === "number" ? raw.index : 0,
		groupId: typeof raw.groupId === "number" ? raw.groupId : -1,
		pinned: raw.pinned === true,
		active: raw.active === true,
		title: raw.title ?? "",
		url: raw.url ?? raw.pendingUrl ?? "",
		favIconUrl: raw.favIconUrl ?? "",
		discarded: raw.discarded === true,
		audible: raw.audible === true,
		muted: raw.mutedInfo?.muted ?? raw.muted ?? false,
		mutedInfo:
			raw.mutedInfo && typeof raw.mutedInfo.muted === "boolean"
				? { muted: raw.mutedInfo.muted }
				: undefined,
		splitViewId:
			typeof raw.splitViewId === "number" && raw.splitViewId >= 0
				? raw.splitViewId
				: null,
		cookieStoreId: raw.cookieStoreId || "default",
		openerTabId: raw.openerTabId,
	};
}

function normalizeTabGroup(raw: RawTabGroup): BrowserTabGroup {
	return {
		id: raw.id,
		windowId: raw.windowId,
		title: raw.title ?? "",
		color: raw.color,
		collapsed: raw.collapsed === true,
	};
}

function isTabEditBusyError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return /cannot be edited right now|dragging (?:a )?tab|tab.*dragging/i.test(
		message,
	);
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function retryTabEdit<T>(operation: () => Promise<T>): Promise<T> {
	let lastError: unknown;
	for (let attempt = 0; attempt < TAB_EDIT_RETRY_ATTEMPTS; attempt += 1) {
		try {
			return await operation();
		} catch (error) {
			lastError = error;
			if (
				!isTabEditBusyError(error) ||
				attempt === TAB_EDIT_RETRY_ATTEMPTS - 1
			) {
				throw error;
			}
			await delay(TAB_EDIT_RETRY_DELAY_MS * (attempt + 1));
		}
	}
	throw lastError;
}

function isIgnorableNotifyError(error: unknown): boolean {
	const message = error instanceof Error ? error.message : String(error);
	return /receiving end does not exist|message port closed|message channel closed|could not establish connection/i.test(
		message,
	);
}

function normalizeStorageArea(raw: RawStorageArea): BrowserStorageArea {
	return {
		async get(keys) {
			const value = await raw.get(keys ?? null);
			return value && typeof value === "object"
				? (value as Record<string, unknown>)
				: {};
		},
		async set(items) {
			await raw.set(items);
		},
		async remove(keys) {
			await raw.remove(keys);
		},
		async clear() {
			if (raw.clear) {
				await raw.clear();
				return;
			}
			const stored = await raw.get(null);
			const keys =
				stored && typeof stored === "object" ? Object.keys(stored) : [];
			if (keys.length > 0) await raw.remove(keys);
		},
	};
}

interface IdentityMaps {
	restored: boolean;
	tabs: Record<string, Record<string, unknown>>;
	windows: Record<string, Record<string, unknown>>;
}

function emptyIdentityMaps(): IdentityMaps {
	return { restored: false, tabs: {}, windows: {} };
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeNestedMap(
	value: unknown,
): Record<string, Record<string, unknown>> {
	if (!isRecord(value)) return {};
	const result: Record<string, Record<string, unknown>> = {};
	for (const [id, entry] of Object.entries(value)) {
		if (isRecord(entry)) result[id] = { ...entry };
	}
	return result;
}

class ChromiumSessionIdentity implements BrowserIdentityAdapter {
	private loaded: Promise<void> | null = null;
	private maps: IdentityMaps = emptyIdentityMaps();
	private dirty = false;
	private flushQueue: Promise<void> | null = null;

	constructor(
		private readonly raw: RawChromeApi,
		private readonly storage: BrowserStorageArea,
	) {}

	private ensureLoaded(): Promise<void> {
		if (!this.loaded) {
			this.loaded = this.load().catch((error) => {
				this.loaded = null;
				throw error;
			});
		}
		return this.loaded;
	}

	private async load(): Promise<void> {
		const stored = await this.storage.get({ [IDENTITY_STORAGE_KEY]: null });
		const raw = stored[IDENTITY_STORAGE_KEY];
		if (
			isRecord(raw) &&
			raw.version === IDENTITY_STORE_VERSION &&
			typeof raw.restored === "boolean"
		) {
			this.maps = {
				restored: raw.restored,
				tabs: normalizeNestedMap(raw.tabs),
				windows: normalizeNestedMap(raw.windows),
			};
			return;
		}
		this.maps = emptyIdentityMaps();
	}

	private async writeSnapshot(): Promise<void> {
		await this.storage.set({
			[IDENTITY_STORAGE_KEY]: {
				version: IDENTITY_STORE_VERSION,
				restored: this.maps.restored,
				tabs: this.maps.tabs,
				windows: this.maps.windows,
			},
		});
	}

	private scheduleFlush(): Promise<void> {
		this.dirty = true;
		if (!this.flushQueue) {
			let queue: Promise<void>;
			queue = Promise.resolve().then(async () => {
				try {
					while (this.dirty) {
						this.dirty = false;
						await this.writeSnapshot();
					}
				} finally {
					if (this.flushQueue === queue) this.flushQueue = null;
				}
			});
			this.flushQueue = queue;
		}
		return this.flushQueue.then(() =>
			this.dirty ? this.scheduleFlush() : undefined,
		);
	}

	async getTabValue(tabId: number, key: string): Promise<unknown> {
		await this.ensureLoaded();
		return this.maps.tabs[String(tabId)]?.[key];
	}

	async setTabValue(
		tabId: number,
		key: string,
		value: unknown,
	): Promise<void> {
		await this.ensureLoaded();
		const id = String(tabId);
		this.maps = {
			...this.maps,
			tabs: {
				...this.maps.tabs,
				[id]: { ...(this.maps.tabs[id] ?? {}), [key]: value },
			},
		};
		await this.scheduleFlush();
	}

	async removeTabValue(tabId: number, key: string): Promise<void> {
		await this.ensureLoaded();
		const id = String(tabId);
		const existing = this.maps.tabs[id];
		if (!existing) return;
		const next = { ...existing };
		delete next[key];
		const tabs = { ...this.maps.tabs };
		if (Object.keys(next).length > 0) tabs[id] = next;
		else delete tabs[id];
		this.maps = { ...this.maps, tabs };
		await this.scheduleFlush();
	}

	async getWindowValue(windowId: number, key: string): Promise<unknown> {
		await this.ensureLoaded();
		return this.maps.windows[String(windowId)]?.[key];
	}

	async setWindowValue(
		windowId: number,
		key: string,
		value: unknown,
	): Promise<void> {
		await this.ensureLoaded();
		const id = String(windowId);
		this.maps = {
			...this.maps,
			windows: {
				...this.maps.windows,
				[id]: { ...(this.maps.windows[id] ?? {}), [key]: value },
			},
		};
		await this.scheduleFlush();
	}

	async removeWindowValue(windowId: number, key: string): Promise<void> {
		await this.ensureLoaded();
		const id = String(windowId);
		const existing = this.maps.windows[id];
		if (!existing) return;
		const next = { ...existing };
		delete next[key];
		const windows = { ...this.maps.windows };
		if (Object.keys(next).length > 0) windows[id] = next;
		else delete windows[id];
		this.maps = { ...this.maps, windows };
		await this.scheduleFlush();
	}

	async restore(
		windows: Record<string, WindowTree>,
	): Promise<BrowserIdentityRestoreResult> {
		await this.ensureLoaded();
		if (this.maps.restored) return { cold: false };
		const match = await this.matchLiveWindows(windows);
		return {
			cold: true,
			windowMatches: match.windowMatches,
			tabMatches: match.tabMatches,
		};
	}

	async completeRestore(): Promise<void> {
		await this.ensureLoaded();
		this.maps = { ...this.maps, restored: true };
		await this.scheduleFlush();
	}

	private async matchLiveWindows(
		windows: Record<string, WindowTree>,
	): Promise<{
		windowMatches: Array<{ windowId: number; windowKey: string }>;
		tabMatches: Array<{ tabId: number; nodeId: string }>;
	}> {
		const rawWindows = this.raw.windows;
		const rawTabs = this.raw.tabs;
		if (!rawWindows || !rawTabs)
			return { windowMatches: [], tabMatches: [] };
		const [allWindows, allTabs] = await Promise.all([
			rawWindows.getAll({ windowTypes: ["normal"] }),
			rawTabs.query({}),
		]);
		const searchUrl = this.raw.runtime?.getURL("search.html") ?? "";
		const normalWindows = allWindows.filter(
			(window) =>
				typeof window.id === "number" &&
				window.type === "normal" &&
				window.incognito !== true,
		);
		const tabsByWindow = new Map<number, RestoreLiveTab[]>();
		for (const rawTab of allTabs) {
			if (
				typeof rawTab.id !== "number" ||
				typeof rawTab.windowId !== "number"
			) {
				continue;
			}
			const url = rawTab.url ?? rawTab.pendingUrl ?? "";
			if (searchUrl && url.startsWith(searchUrl)) continue;
			const list = tabsByWindow.get(rawTab.windowId) ?? [];
			list.push({
				id: rawTab.id,
				index: typeof rawTab.index === "number" ? rawTab.index : 0,
				url,
				title: rawTab.title ?? "",
				pinned: rawTab.pinned === true,
			});
			tabsByWindow.set(rawTab.windowId, list);
		}
		const liveWindows: RestoreLiveWindow[] = normalWindows.map(
			(window) => ({
				id: window.id as number,
				tabs: (tabsByWindow.get(window.id as number) ?? []).sort(
					(left, right) => left.index - right.index,
				),
			}),
		);
		return matchSessionRestore(windows, liveWindows);
	}
}

export function createChromiumApi(rawValue: unknown): BrowserApi {
	const raw = rawValue as RawChromeApi;
	const runtimeApi = raw.runtime;
	const tabsApi = raw.tabs;
	const windowsApi = raw.windows;
	const localArea = raw.storage?.local;
	const sessionArea = raw.storage?.session;
	if (!runtimeApi || !tabsApi || !windowsApi || !localArea || !sessionArea) {
		throw new Error(
			"Chromium browser API is incomplete. This build must run as an extension.",
		);
	}
	const chrome = raw;
	const storageLocal = normalizeStorageArea(localArea);
	const storageSession = normalizeStorageArea(sessionArea);
	const identityStore = new ChromiumSessionIdentity(chrome, storageSession);

	const capabilities: BrowserCapabilities = {
		...CHROMIUM_CAPABILITIES,
		nativeTabGroups: !!chrome.tabGroups,
		panelClose: typeof chrome.sidePanel?.close === "function",
	};

	const panel: BrowserPanelControl = {
		kind: "side-panel",
		commandName: "open-panel",
		async open(windowId?: number) {
			const sidePanel = chrome.sidePanel;
			if (!sidePanel) {
				throw new Error(
					"The side panel API is unavailable in this browser.",
				);
			}
			let targetWindowId = windowId;
			if (targetWindowId === undefined) {
				const current = await windowsApi.getCurrent();
				targetWindowId = current.id;
			}
			if (typeof targetWindowId !== "number") {
				throw new Error(
					"Could not determine the current window for the panel.",
				);
			}
			await sidePanel.open({ windowId: targetWindowId });
		},
		async close(windowId?: number) {
			const sidePanel = chrome.sidePanel;
			if (!sidePanel?.close) {
				throw new Error(
					"This browser version cannot close the side panel.",
				);
			}
			let targetWindowId = windowId;
			if (targetWindowId === undefined) {
				const current = await windowsApi.getCurrent();
				targetWindowId = current.id;
			}
			if (typeof targetWindowId !== "number") {
				throw new Error(
					"Could not determine the current window for the panel.",
				);
			}
			await sidePanel.close({ windowId: targetWindowId });
		},
		async configureAction() {
			await chrome.sidePanel?.setPanelBehavior?.({
				openPanelOnActionClick: true,
			});
		},
	};

	const tabGroupsApi = chrome.tabGroups;

	const tabs: BrowserApi["tabs"] = {
		async query(queryInfo) {
			const tabs = await tabsApi.query(
				queryInfo as Record<string, unknown>,
			);
			return tabs
				.filter((tab) => typeof tab.id === "number")
				.map(normalizeTab);
		},
		async get(tabId) {
			return normalizeTab(await tabsApi.get(tabId));
		},
		async update(tabId, props) {
			const updated = await retryTabEdit(() =>
				tabsApi.update(tabId, props as Record<string, unknown>),
			);
			if (!updated) throw new Error(`Tab ${tabId} not found`);
			return normalizeTab(updated);
		},
		async move(tabIds, moveProperties) {
			const moved = await retryTabEdit(() =>
				tabsApi.move(tabIds, moveProperties),
			);
			const list = Array.isArray(moved) ? moved : moved ? [moved] : [];
			return list.map(normalizeTab);
		},
		async group(options) {
			return retryTabEdit(() => tabsApi.group(options));
		},
		async ungroup(tabIds) {
			await retryTabEdit(() => tabsApi.ungroup(tabIds));
		},
		async remove(tabIds) {
			await retryTabEdit(() => tabsApi.remove(tabIds));
		},
		async create(props) {
			return normalizeTab(
				await retryTabEdit(() => tabsApi.create(props)),
			);
		},
		onCreated: mappedEvent(tabsApi.onCreated, (args) => [
			normalizeTab(args[0] as RawTab),
		]),
		onUpdated: mappedEvent(tabsApi.onUpdated, (args) => [
			args[0],
			args[1] ?? {},
			normalizeTab(args[2] as RawTab),
		]),
		onRemoved: mappedEvent(tabsApi.onRemoved),
		onMoved: mappedEvent(tabsApi.onMoved),
		onActivated: mappedEvent(tabsApi.onActivated),
		onAttached: mappedEvent(tabsApi.onAttached),
		onDetached: mappedEvent(tabsApi.onDetached),
	};

	const windows: BrowserApi["windows"] = {
		async getAll(options) {
			const windows = await windowsApi.getAll(options);
			return windows
				.filter((window) => typeof window.id === "number")
				.map(normalizeWindow);
		},
		async get(windowId) {
			return normalizeWindow(await windowsApi.get(windowId));
		},
		async getCurrent() {
			return normalizeWindow(await windowsApi.getCurrent());
		},
		async getLastFocused(options) {
			return normalizeWindow(await windowsApi.getLastFocused(options));
		},
		async update(windowId, props) {
			return normalizeWindow(await windowsApi.update(windowId, props));
		},
		onCreated: mappedEvent(windowsApi.onCreated, (args) => [
			normalizeWindow(args[0] as RawWindow),
		]),
		onRemoved: mappedEvent(windowsApi.onRemoved),
		onFocusChanged: mappedEvent(windowsApi.onFocusChanged),
	};

	const tabGroups: BrowserApi["tabGroups"] = {
		async query(queryInfo) {
			if (!tabGroupsApi) return [];
			const groups = await tabGroupsApi.query(queryInfo);
			return groups.map(normalizeTabGroup);
		},
		async get(groupId) {
			if (!tabGroupsApi) throw new Error("Tab groups are not supported.");
			return normalizeTabGroup(await tabGroupsApi.get(groupId));
		},
		async update(groupId, props) {
			if (!tabGroupsApi) throw new Error("Tab groups are not supported.");
			const updated = await retryTabEdit(() =>
				tabGroupsApi.update(groupId, props),
			);
			if (!updated) {
				return normalizeTabGroup(await tabGroupsApi.get(groupId));
			}
			return normalizeTabGroup(updated);
		},
		async move(groupId, props) {
			if (!tabGroupsApi) throw new Error("Tab groups are not supported.");
			const moved = await retryTabEdit(() =>
				tabGroupsApi.move(groupId, props),
			);
			if (!moved)
				return normalizeTabGroup(await tabGroupsApi.get(groupId));
			return normalizeTabGroup(moved);
		},
		onCreated: mappedEvent(tabGroupsApi?.onCreated, (args) => [
			normalizeTabGroup(args[0] as RawTabGroup),
		]),
		onUpdated: mappedEvent(tabGroupsApi?.onUpdated, (args) => [
			normalizeTabGroup(args[0] as RawTabGroup),
		]),
		onRemoved: mappedEvent(tabGroupsApi?.onRemoved, (args) => [
			normalizeTabGroup(args[0] as RawTabGroup),
		]),
		onMoved: mappedEvent(tabGroupsApi?.onMoved, (args) => [
			normalizeTabGroup(args[0] as RawTabGroup),
		]),
	};

	const runtime: BrowserApi["runtime"] = {
		sendMessage: (message) => runtimeApi.sendMessage(message),
		async notify(message) {
			try {
				await runtimeApi.sendMessage(message);
			} catch (error) {
				if (!isIgnorableNotifyError(error)) throw error;
			}
		},
		onMessage: messageEvent(runtimeApi.onMessage),
		onSuspend: mappedEvent(runtimeApi.onSuspend),
		getURL: (path) => runtimeApi.getURL(path),
		openOptionsPage: runtimeApi.openOptionsPage
			? () => runtimeApi.openOptionsPage!()
			: undefined,
		lastError: runtimeApi.lastError,
	};

	const commands: BrowserApi["commands"] = {
		async getAll(): Promise<BrowserCommand[]> {
			const commands = chrome.commands?.getAll
				? await chrome.commands.getAll()
				: [];
			return commands
				.filter((command) => typeof command.name === "string")
				.map((command) => ({
					name: command.name as string,
					description: command.description,
					shortcut: command.shortcut ?? null,
				}));
		},
		async openShortcutSettings(): Promise<void> {
			const userAgent = globalThis.navigator?.userAgent ?? "";
			const url = /\bEdg\//.test(userAgent)
				? "edge://extensions/shortcuts"
				: "chrome://extensions/shortcuts";
			await tabsApi.create({ url });
		},
		onCommand: mappedEvent(chrome.commands?.onCommand, (args) => [
			args[0],
			args[1] ? normalizeTab(args[1] as RawTab) : undefined,
		]),
	};

	const api: BrowserApi = {
		target: "chromium",
		capabilities,
		panel,
		identity: identityStore,
		storage: {
			local: storageLocal,
			session: storageSession,
		},
		windows,
		tabs,
		tabGroups,
		sessions: {
			setTabValue: (tabId, key, value) =>
				identityStore.setTabValue(tabId, key, value),
			getTabValue: (tabId, key) => identityStore.getTabValue(tabId, key),
			removeTabValue: (tabId, key) =>
				identityStore.removeTabValue(tabId, key),
			setWindowValue: (windowId, key, value) =>
				identityStore.setWindowValue(windowId, key, value),
			getWindowValue: (windowId, key) =>
				identityStore.getWindowValue(windowId, key),
			removeWindowValue: (windowId, key) =>
				identityStore.removeWindowValue(windowId, key),
		},
		runtime,
		sidebarAction: {
			open: (windowId?: number) => panel.open(windowId),
			close: (windowId?: number) => panel.close(windowId),
		},
		commands,
	};

	return api;
}

registerChromiumApiFactory(createChromiumApi);

export type { AnyListener };
