import type { WindowTree } from "@/core/types";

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
	mutedInfo?: { muted: boolean };
	splitViewId?: number | null;
	cookieStoreId: string;
	openerTabId?: number;
}

export function isTabMuted(
	tab: Pick<BrowserTab, "muted" | "mutedInfo">,
): boolean {
	return tab.mutedInfo?.muted ?? tab.muted ?? false;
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

export type BrowserTarget = "firefox" | "chromium";
export type BrowserPanelKind = "sidebar" | "side-panel";

export interface BrowserCapabilities {
	target: BrowserTarget;
	nativeTabGroups: boolean;
	panel: BrowserPanelKind;
	panelCommand: string;
	panelClose: boolean;
	userChrome: boolean;
	containers: boolean;
	persistentTabIdentity: boolean;
	serviceWorkerBackground: boolean;
	shortcutSettingsPage: boolean;
	incognitoSearchTab: boolean;
}

export const FIREFOX_CAPABILITIES: BrowserCapabilities = {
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

export const CHROMIUM_CAPABILITIES: BrowserCapabilities = {
	target: "chromium",
	nativeTabGroups: true,
	panel: "side-panel",
	panelCommand: "open-panel",
	panelClose: true,
	userChrome: false,
	containers: false,
	persistentTabIdentity: false,
	serviceWorkerBackground: true,
	shortcutSettingsPage: true,
	incognitoSearchTab: false,
};

export interface BrowserPanelControl {
	kind: BrowserPanelKind;
	commandName: string;
	open(windowId?: number): Promise<void>;
	close(windowId?: number): Promise<void>;
	configureAction?(): Promise<void>;
}

export interface BrowserIdentityRestoreResult {
	cold: boolean;
	windowMatches?: Array<{ windowId: number; windowKey: string }>;
	tabMatches?: Array<{ tabId: number; nodeId: string }>;
}

export interface BrowserIdentityAdapter {
	restore(
		windows: Record<string, WindowTree>,
	): Promise<BrowserIdentityRestoreResult>;
	completeRestore(): Promise<void>;
}

export interface BrowserMessageSender {
	id?: string;
	url?: string;
	tab?: BrowserTab;
}

export type BrowserMessageListener = (
	message: unknown,
	sender: BrowserMessageSender,
	sendResponse: (response?: unknown) => void,
) => boolean | void | Promise<unknown>;

export interface BrowserStorageArea {
	get(
		keys?: string | string[] | Record<string, unknown> | null,
	): Promise<Record<string, unknown>>;
	set(items: Record<string, unknown>): Promise<void>;
	remove(keys: string | string[]): Promise<void>;
	clear?(): Promise<void>;
}

export interface BrowserApi {
	storage: {
		local: BrowserStorageArea;
		session: BrowserStorageArea;
	};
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
			(
				tabId: number,
				removeInfo: { windowId: number; isWindowClosing: boolean },
			) => void
		>;
		onMoved: BrowserEvent<
			(
				tabId: number,
				moveInfo: {
					fromIndex: number;
					toIndex: number;
					windowId: number;
				},
			) => void
		>;
		onActivated: BrowserEvent<
			(activeInfo: { tabId: number; windowId: number }) => void
		>;
		onAttached: BrowserEvent<
			(
				tabId: number,
				attachInfo: { newWindowId: number; newPosition: number },
			) => void
		>;
		onDetached: BrowserEvent<
			(
				tabId: number,
				detachInfo: { oldWindowId: number; oldPosition: number },
			) => void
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
		onCreated: BrowserEvent<(group: BrowserTabGroup) => void>;
		onUpdated: BrowserEvent<(group: BrowserTabGroup) => void>;
		onRemoved: BrowserEvent<(group: BrowserTabGroup) => void>;
		onMoved: BrowserEvent<(group: BrowserTabGroup) => void>;
	};
	sessions: {
		setTabValue(tabId: number, key: string, value: unknown): Promise<void>;
		getTabValue(tabId: number, key: string): Promise<unknown>;
		removeTabValue(tabId: number, key: string): Promise<void>;
		setWindowValue(
			windowId: number,
			key: string,
			value: unknown,
		): Promise<void>;
		getWindowValue(windowId: number, key: string): Promise<unknown>;
		removeWindowValue(windowId: number, key: string): Promise<void>;
	};
	target?: BrowserTarget;
	capabilities?: BrowserCapabilities;
	panel?: BrowserPanelControl;
	identity?: BrowserIdentityAdapter;
	runtime: {
		sendMessage(message: unknown): Promise<unknown>;
		notify?(message: unknown): Promise<void>;
		onMessage: BrowserEvent<BrowserMessageListener>;
		onSuspend: BrowserEvent<() => void>;
		getURL(path: string): string;
		openOptionsPage?(): Promise<void>;
		lastError?: { message?: string };
	};
	action?: {
		onClicked: BrowserEvent<(tab: BrowserTab) => void>;
	};
	sidebarAction?: {
		open(windowId?: number): Promise<void>;
		close(windowId?: number): Promise<void>;
		toggle?(): Promise<void>;
	};
	commands: {
		getAll(): Promise<BrowserCommand[]>;
		openShortcutSettings?(): Promise<void>;
		onCommand: BrowserEvent<(command: string, tab?: BrowserTab) => void>;
	};
}

export function getApiTarget(api: BrowserApi): BrowserTarget {
	return api.target ?? "firefox";
}

export function getApiCapabilities(api: BrowserApi): BrowserCapabilities {
	return api.capabilities ?? FIREFOX_CAPABILITIES;
}

export function getApiPanel(api: BrowserApi): BrowserPanelControl | null {
	if (api.panel) return api.panel;
	if (!api.sidebarAction) return null;
	return {
		kind: "sidebar",
		commandName: "_execute_sidebar_action",
		open: () => api.sidebarAction!.open(),
		close: () => api.sidebarAction!.close(),
	};
}

export function getBrowserApi(): BrowserApi {
	return getBrowserApiInternal();
}

let chromiumApiFactory: ((raw: unknown) => BrowserApi) | null = null;

export function registerChromiumApiFactory(
	factory: (raw: unknown) => BrowserApi,
): void {
	chromiumApiFactory = factory;
}

type BrowserGlobal = {
	browser?: BrowserApi;
	chrome?: {
		runtime?: unknown;
		sidePanel?: unknown;
		browserAction?: unknown;
	};
};

function getBrowserApiInternal(): BrowserApi {
	const globals = globalThis as unknown as BrowserGlobal;
	const rawBrowser = globals.browser;
	const rawChrome = globals.chrome;
	if (rawBrowser?.sidebarAction) return rawBrowser;
	if (
		rawChrome?.runtime &&
		(rawChrome.sidePanel || !rawBrowser?.sidebarAction)
	) {
		const factory = chromiumApiFactory;
		if (!factory) {
			throw new Error(
				"Chromium browser API adapter is not initialized. Import the background entry or browser adapter first.",
			);
		}
		return factory(rawChrome);
	}
	if (rawBrowser) return rawBrowser;
	throw new Error(
		"Browser extension API is unavailable. This build must run as an extension.",
	);
}
