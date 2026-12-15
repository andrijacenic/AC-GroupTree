import { describe, expect, it, vi } from "vitest";
import { createChromiumApi } from "@/browser/chromium";
import { matchSessionRestore } from "@/core/session-restore";
import type { WindowTree } from "@/core/types";
import { emptyTree, withGroup, withTab } from "../core/helpers";

type Listener = (...args: any[]) => unknown;

function createRawEvent() {
	const listeners = new Set<Listener>();
	return {
		addListener(listener: Listener) {
			listeners.add(listener);
		},
		removeListener(listener: Listener) {
			listeners.delete(listener);
		},
		emit(...args: unknown[]) {
			for (const listener of [...listeners]) listener(...args);
		},
	};
}

function createStorageArea(values: Map<string, unknown>) {
	return {
		get: async (keys?: unknown): Promise<unknown> => {
			if (keys === null || keys === undefined) {
				return Object.fromEntries(values);
			}
			if (typeof keys === "string") {
				return values.has(keys) ? { [keys]: values.get(keys) } : {};
			}
			if (Array.isArray(keys)) {
				const result: Record<string, unknown> = {};
				for (const key of keys) {
					if (typeof key === "string" && values.has(key)) {
						result[key] = values.get(key);
					}
				}
				return result;
			}
			if (keys && typeof keys === "object") {
				const result: Record<string, unknown> = {};
				for (const [key, fallback] of Object.entries(keys)) {
					result[key] = values.has(key) ? values.get(key) : fallback;
				}
				return result;
			}
			return {};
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

interface RawTabFixture {
	id: number;
	windowId: number;
	index: number;
	groupId?: number;
	pinned?: boolean;
	active?: boolean;
	title?: string;
	url?: string;
	muted?: boolean;
	mutedInfo?: { muted?: boolean };
}

interface RawWindowFixture {
	id: number;
	focused?: boolean;
	incognito?: boolean;
	type?: string;
}

interface RawChromeFixture {
	local: Map<string, unknown>;
	session: Map<string, unknown>;
	tabs: RawTabFixture[];
	windows: RawWindowFixture[];
	groups: Array<{
		id: number;
		windowId: number;
		title: string;
		color: string;
		collapsed?: boolean;
	}>;
	searchUrl: string;
}

function persistedDocsTree(): WindowTree {
	const grouped = withGroup(emptyTree("w1", 1), {
		id: "g1",
		title: "Work",
		nativeGroupId: 4,
	});
	let tree = withTab(grouped.tree, {
		id: "t1",
		tabId: 10,
		title: "Docs",
		url: "https://docs.example/guide",
		parentId: "g1",
	}).tree;
	tree = withTab(tree, {
		id: "t2",
		tabId: 11,
		title: "Mail",
		url: "https://mail.example/inbox",
	}).tree;
	return tree;
}

function rawFixture(overrides: Partial<RawChromeFixture> = {}) {
	const fixture: RawChromeFixture = {
		local: new Map<string, unknown>(),
		session: new Map<string, unknown>(),
		windows: [
			{ id: 1, focused: true, incognito: false, type: "normal" },
			{ id: 2, focused: false, incognito: true, type: "normal" },
		],
		tabs: [
			{
				id: 10,
				windowId: 1,
				index: 0,
				groupId: 5,
				title: "Docs",
				url: "https://docs.example/guide",
			},
			{
				id: 11,
				windowId: 1,
				index: 1,
				title: "Mail",
				url: "https://mail.example/inbox",
				mutedInfo: { muted: true },
			},
			{
				id: 12,
				windowId: 1,
				index: 2,
				title: "Search",
				url: "chrome-extension://fake/search.html",
			},
			{
				id: 20,
				windowId: 2,
				index: 0,
				title: "Secret",
				url: "https://secret.example/",
			},
		],
		groups: [
			{
				id: 5,
				windowId: 1,
				title: "Native",
				color: "blue",
				collapsed: false,
			},
		],
		searchUrl: "chrome-extension://fake/search.html",
		...overrides,
	};
	const { local, session, tabs, windows, groups, searchUrl } = fixture;
	const raw = {
		runtime: {
			sendMessage: vi.fn(async () => undefined),
			onMessage: createRawEvent(),
			onSuspend: createRawEvent(),
			getURL: (path: string) => `chrome-extension://fake/${path}`,
			openOptionsPage: vi.fn(async () => undefined),
		},
		storage: {
			local: createStorageArea(local),
			session: createStorageArea(session),
		},
		windows: {
			getAll: async (options?: { windowTypes?: string[] }) =>
				windows.filter((window) => {
					if (
						options?.windowTypes &&
						!options.windowTypes.includes(window.type ?? "normal")
					) {
						return false;
					}
					return true;
				}),
			get: async (windowId: number) => {
				const window = windows.find(
					(candidate) => candidate.id === windowId,
				);
				if (!window) throw new Error(`Window ${windowId} not found`);
				return window;
			},
			getCurrent: async () => windows[0],
			getLastFocused: async () =>
				windows.find((window) => window.focused) ?? windows[0],
			update: async (windowId: number, props: { focused?: boolean }) => {
				const window = windows.find(
					(candidate) => candidate.id === windowId,
				);
				if (!window) throw new Error(`Window ${windowId} not found`);
				if (props.focused) {
					for (const other of windows) other.focused = false;
					window.focused = true;
				}
				return window;
			},
			onCreated: createRawEvent(),
			onRemoved: createRawEvent(),
			onFocusChanged: createRawEvent(),
		},
		tabs: {
			query: async (queryInfo: {
				windowId?: number;
				active?: boolean;
				pinned?: boolean;
				groupId?: number;
			}) =>
				tabs.filter(
					(tab) =>
						(queryInfo.windowId === undefined ||
							tab.windowId === queryInfo.windowId) &&
						(queryInfo.active === undefined ||
							(tab.active === true) === queryInfo.active) &&
						(queryInfo.pinned === undefined ||
							(tab.pinned === true) === queryInfo.pinned) &&
						(queryInfo.groupId === undefined ||
							(tab.groupId ?? -1) === queryInfo.groupId),
				),
			get: async (tabId: number) => {
				const tab = tabs.find((candidate) => candidate.id === tabId);
				if (!tab) throw new Error(`Tab ${tabId} not found`);
				return tab;
			},
			update: async (tabId: number, props: Record<string, unknown>) => {
				const tab = tabs.find((candidate) => candidate.id === tabId);
				if (!tab) return undefined;
				Object.assign(tab, props);
				return tab;
			},
			move: async (
				tabIds: number | number[],
				props: { index: number; windowId?: number },
			) => {
				const ids = Array.isArray(tabIds) ? tabIds : [tabIds];
				const moved = tabs.filter((tab) => ids.includes(tab.id));
				const remaining = tabs.filter((tab) => !ids.includes(tab.id));
				(moved[0] as { index?: number }).index = props.index;
				return moved.length > 0 ? moved : remaining;
			},
			group: vi.fn(async () => 5),
			ungroup: vi.fn(async () => undefined),
			remove: vi.fn(async () => undefined),
			create: vi.fn(async (props: { url?: string }) => {
				const tab = {
					id: 99,
					windowId: 1,
					index: tabs.length,
					title: "New",
					url: props.url,
				};
				tabs.push(tab);
				return tab;
			}),
			onCreated: createRawEvent(),
			onUpdated: createRawEvent(),
			onRemoved: createRawEvent(),
			onMoved: createRawEvent(),
			onActivated: createRawEvent(),
			onAttached: createRawEvent(),
			onDetached: createRawEvent(),
		},
		tabGroups: {
			query: async (queryInfo: { windowId?: number }) =>
				groups.filter(
					(group) =>
						queryInfo.windowId === undefined ||
						group.windowId === queryInfo.windowId,
				),
			get: async (groupId: number) => {
				const group = groups.find(
					(candidate) => candidate.id === groupId,
				);
				if (!group) throw new Error(`Group ${groupId} not found`);
				return group;
			},
			update: async (
				groupId: number,
				props: {
					title?: string;
					color?: string;
					collapsed?: boolean;
				},
			) => {
				const group = groups.find(
					(candidate) => candidate.id === groupId,
				);
				if (!group) return undefined;
				Object.assign(group, props);
				return group;
			},
			move: async (
				groupId: number,
				props: { index: number; windowId?: number },
			) => {
				const group = groups.find(
					(candidate) => candidate.id === groupId,
				);
				if (!group) return undefined;
				return { ...group, ...props };
			},
			onCreated: createRawEvent(),
			onUpdated: createRawEvent(),
			onRemoved: createRawEvent(),
			onMoved: createRawEvent(),
		},
		sidePanel: {
			open: vi.fn(async () => undefined),
			close: vi.fn(async () => undefined),
			setPanelBehavior: vi.fn(async () => undefined),
		},
		commands: {
			getAll: async () => [
				{
					name: "open-panel",
					description: "Open panel",
					shortcut: "Alt+Shift+T",
				},
			],
			onCommand: createRawEvent(),
		},
	};
	return { raw, fixture, searchUrl };
}

describe("createChromiumApi", () => {
	it("normalizes tab, window, and group shapes from chrome.* values", async () => {
		const { raw } = rawFixture();
		const api = createChromiumApi(raw);

		expect(api.target).toBe("chromium");
		expect(api.capabilities).toMatchObject({
			target: "chromium",
			panel: "side-panel",
			panelCommand: "open-panel",
			userChrome: false,
			containers: false,
			persistentTabIdentity: false,
			serviceWorkerBackground: true,
			incognitoSearchTab: false,
		});
		const tabs = await api.tabs.query({ windowId: 1 });
		expect(tabs[0]).toMatchObject({
			id: 10,
			groupId: 5,
			pinned: false,
			active: false,
			discarded: false,
			audible: false,
			muted: false,
			splitViewId: null,
			cookieStoreId: "default",
		});
		expect(tabs[1]).toMatchObject({ id: 11, muted: true });
		expect(tabs[2]).toMatchObject({ id: 12, groupId: -1 });
		expect(await api.windows.getAll({ windowTypes: ["normal"] })).toEqual([
			{
				id: 1,
				focused: true,
				incognito: false,
				type: "normal",
			},
			{
				id: 2,
				focused: false,
				incognito: true,
				type: "normal",
			},
		]);
		expect(await api.tabGroups.query({ windowId: 1 })).toEqual([
			{
				id: 5,
				windowId: 1,
				title: "Native",
				color: "blue",
				collapsed: false,
			},
		]);
	});

	it("opens and closes the side panel for the requested window", async () => {
		const { raw } = rawFixture();
		const api = createChromiumApi(raw);
		if (!api.panel) throw new Error("missing panel control");

		await api.panel.open(2);
		expect(raw.sidePanel.open).toHaveBeenCalledWith({ windowId: 2 });
		await api.panel.open();
		expect(raw.sidePanel.open).toHaveBeenLastCalledWith({ windowId: 1 });
		await api.panel.close(1);
		expect(raw.sidePanel.close).toHaveBeenCalledWith({ windowId: 1 });
		await api.panel.configureAction?.();
		expect(raw.sidePanel.setPanelBehavior).toHaveBeenCalledWith({
			openPanelOnActionClick: true,
		});
	});

	it("retries tab edits when Chromium reports a dragging tab", async () => {
		const { raw, fixture } = rawFixture();
		let attempts = 0;
		raw.tabs.update = async (tabId, props) => {
			attempts += 1;
			if (attempts < 3) {
				throw new Error(
					"Tabs cannot be edited right now (user may be dragging a tab).",
				);
			}
			const tab = fixture.tabs.find(
				(candidate) => candidate.id === tabId,
			);
			if (!tab) return undefined;
			Object.assign(tab, props);
			return tab;
		};
		const api = createChromiumApi(raw);

		const updated = await api.tabs.update(10, { pinned: true });

		expect(attempts).toBe(3);
		expect(updated.pinned).toBe(true);
	});

	it("keeps tab group capabilities when tabGroups is unavailable", async () => {
		const { raw } = rawFixture();
		const withoutGroups = { ...raw, tabGroups: undefined };
		const api = createChromiumApi(withoutGroups);

		expect(api.capabilities?.nativeTabGroups).toBe(false);
		expect(await api.tabGroups.query({ windowId: 1 })).toEqual([]);
		await expect(api.tabGroups.get(5)).rejects.toThrow(
			"Tab groups are not supported.",
		);
	});

	it("restores cold-session identities through storage.session and matches live tabs", async () => {
		const { raw, fixture } = rawFixture();
		const api = createChromiumApi(raw);
		const identity = api.identity;
		if (!identity) throw new Error("missing identity adapter");

		const restored = await identity.restore({ w1: persistedDocsTree() });

		expect(restored.cold).toBe(true);
		expect(restored.windowMatches).toEqual([
			{ windowId: 1, windowKey: "w1" },
		]);
		expect(restored.tabMatches).toContainEqual({
			tabId: 10,
			nodeId: "t1",
		});
		expect(restored.tabMatches).toContainEqual({
			tabId: 11,
			nodeId: "t2",
		});
		expect(restored.tabMatches?.some((match) => match.tabId === 12)).toBe(
			false,
		);
		expect(restored.tabMatches?.some((match) => match.tabId === 20)).toBe(
			false,
		);
		expect(
			restored.windowMatches?.some((match) => match.windowId === 2),
		).toBe(false);

		await api.sessions.setTabValue(10, "acgrouptree.tab", "t1");
		expect(fixture.session.has("acgrouptree.identity.v1")).toBe(true);
		expect(fixture.local.has("acgrouptree.identity.v1")).toBe(false);

		await identity.completeRestore();
		expect(await identity.restore({ w1: persistedDocsTree() })).toEqual({
			cold: false,
		});

		const sameSession = createChromiumApi(
			rawFixture({
				local: fixture.local,
				session: fixture.session,
			}).raw,
		);
		expect(
			await sameSession.identity?.restore({ w1: persistedDocsTree() }),
		).toEqual({ cold: false });

		const restarted = createChromiumApi(
			rawFixture({
				local: fixture.local,
				session: new Map<string, unknown>(),
			}).raw,
		);
		const restoredAgain = await restarted.identity?.restore({
			w1: persistedDocsTree(),
		});
		expect(restoredAgain?.cold).toBe(true);
		expect(restoredAgain?.windowMatches).toEqual([
			{ windowId: 1, windowKey: "w1" },
		]);
	});

	it("opens the browser-specific extension shortcuts page", async () => {
		const { raw } = rawFixture();
		const api = createChromiumApi(raw);

		await api.commands.openShortcutSettings?.();

		expect(raw.tabs.create).toHaveBeenCalledWith({
			url: "chrome://extensions/shortcuts",
		});
	});

	it("ignores missing-receiver errors when broadcasting state", async () => {
		const { raw } = rawFixture();
		raw.runtime.sendMessage = vi.fn(async () => {
			throw new Error(
				"Could not establish connection. Receiving end does not exist.",
			);
		});
		const api = createChromiumApi(raw);

		await expect(
			api.runtime.notify?.({ type: "acgrouptree:state" }),
		).resolves.toBeUndefined();
	});

	it("rejects incomplete Chromium APIs without storage.session", () => {
		const { raw } = rawFixture();
		const incomplete = {
			...raw,
			storage: { local: raw.storage.local },
		};

		expect(() => createChromiumApi(incomplete)).toThrow(
			"Chromium browser API is incomplete",
		);
	});

	it("matches session restore directly without adapter state", () => {
		const result = matchSessionRestore({ w1: persistedDocsTree() }, [
			{
				id: 1,
				tabs: [
					{
						id: 10,
						index: 0,
						url: "https://docs.example/guide",
						title: "Docs",
						pinned: false,
					},
				],
			},
		]);
		expect(result.windowMatches).toHaveLength(1);
	});
});
