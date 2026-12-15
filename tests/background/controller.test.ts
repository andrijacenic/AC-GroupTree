import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { ACGroupTreeController } from "@/background/controller";
import { TAB_IDENTITY_KEY } from "@/background/sync";
import { createInitialState, serializeState } from "@/core/persistence";
import { validateTree } from "@/core/invariants";
import { findTabByTabId, getTopLevelGroups } from "@/core/tree";
import { isGroup, isTab } from "@/core/types";
import type { AppState, GroupNode } from "@/core/types";
import type { PublicState, SearchCommandResult } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";

async function command(
	controller: ACGroupTreeController,
	name: string,
	args: Record<string, unknown> = {},
) {
	return controller.handleCommand({
		type: "acgrouptree:command",
		command: name,
		args,
	});
}

async function publicState(
	controller: ACGroupTreeController,
): Promise<PublicState> {
	const response = await command(controller, "state:get", { windowId: 1 });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

async function publicStateFor(
	controller: ACGroupTreeController,
	windowId: number,
): Promise<PublicState> {
	const response = await command(controller, "state:get", { windowId });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

function makeFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "Docs", url: "https://example.com/docs" });
	api.addTab({ windowId: 1, title: "Mail", url: "https://mail.test" });
	api.addTab({ windowId: 1, title: "News", url: "https://news.test" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	return { api, controller };
}

function makeTwoWindowFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "One", url: "https://one.test" });
	api.addTab({ windowId: 1, title: "Two", url: "https://two.test" });
	api.addWindow({ id: 2 });
	api.addTab({ windowId: 2, title: "Three", url: "https://three.test" });
	api.addTab({ windowId: 2, title: "Four", url: "https://four.test" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	return { api, controller };
}

function makeFastFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "Docs", url: "https://example.com/docs" });
	api.addTab({ windowId: 1, title: "Mail", url: "https://mail.test" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 5,
		persistDelayMs: 1000,
	});
	return { api, controller };
}

async function createGroupForTab(
	controller: ACGroupTreeController,
	windowKey: string,
	tabNodeId: string,
): Promise<string> {
	const created = await command(controller, "group:create", {
		windowKey,
		title: "Work",
		tabIds: [tabNodeId],
	});
	if (!created.ok || !created.data) throw new Error("group create failed");
	return (created.data as { groupId: string }).groupId;
}

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		await controllers.pop()?.shutdown();
	}
});

async function initializedFixture() {
	const fixture = makeFixture();
	await fixture.controller.initialize();
	controllers.push(fixture.controller);
	return fixture;
}

async function restartController(api: FakeBrowser) {
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	await controller.initialize();
	controllers.push(controller);
	return controller;
}

interface RestartTabSnapshot {
	title: string;
	url: string;
	index: number;
	active: boolean;
	groupTitle: string | null;
	identity: unknown;
}

interface RestartSnapshot {
	tabs: RestartTabSnapshot[];
	groups: Array<{
		title: string;
		color: string;
		collapsed: boolean;
	}>;
	oldTabIds: number[];
	oldGroupIds: number[];
}

async function captureRestartSnapshot(
	api: FakeBrowser,
): Promise<RestartSnapshot> {
	const tabs = await api.tabs.query({ windowId: 1 });
	const groups = await api.tabGroups.query({ windowId: 1 });
	const groupTitleById = new Map(
		groups.map((group) => [group.id, group.title]),
	);
	return {
		tabs: await Promise.all(
			tabs.map(async (tab) => ({
				title: tab.title,
				url: tab.url,
				index: tab.index,
				active: tab.active,
				groupTitle: groupTitleById.get(tab.groupId) ?? null,
				identity: await api.sessions.getTabValue(
					tab.id,
					TAB_IDENTITY_KEY,
				),
			})),
		),
		groups: groups.map((group) => ({
			title: group.title,
			color: group.color,
			collapsed: group.collapsed,
		})),
		oldTabIds: tabs.map((tab) => tab.id),
		oldGroupIds: groups.map((group) => group.id),
	};
}

async function restoreWithNewIds(
	api: FakeBrowser,
	snapshot: RestartSnapshot,
	options: { preserveIdentity: boolean },
) {
	await api.tabs.remove(snapshot.oldTabIds);
	const newGroupIdByTitle = new Map<string, number>();
	for (const group of snapshot.groups) {
		const created = api.addGroup({
			windowId: 1,
			title: group.title,
			color: group.color,
			collapsed: group.collapsed,
		});
		newGroupIdByTitle.set(group.title, created.id);
	}
	const newTabIdByUrl = new Map<string, number>();
	for (const tab of snapshot.tabs) {
		const created = api.addTab({
			windowId: 1,
			index: tab.index,
			title: tab.title,
			url: tab.url,
			active: tab.active,
			groupId: tab.groupTitle
				? (newGroupIdByTitle.get(tab.groupTitle) ?? -1)
				: -1,
		});
		newTabIdByUrl.set(tab.url, created.id);
		if (options.preserveIdentity && tab.identity !== undefined) {
			await api.sessions.setTabValue(
				created.id,
				TAB_IDENTITY_KEY,
				tab.identity,
			);
		}
	}
	return { newGroupIdByTitle, newTabIdByUrl };
}

function makeTwoWindowSearchFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "One", url: "https://one.test" });
	api.addWindow({ id: 2 });
	api.addTab({ windowId: 2, title: "Two", url: "https://two.test" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	return { api, controller };
}

async function searchTabs(api: FakeBrowser) {
	return (await api.tabs.query({})).filter((tab) =>
		tab.url.endsWith("/search.html"),
	);
}

function requestsStorageKey(keys: unknown, key: string): boolean {
	if (typeof keys === "string") return keys === key;
	if (Array.isArray(keys)) return keys.includes(key);
	if (keys && typeof keys === "object") {
		return Object.prototype.hasOwnProperty.call(keys, key);
	}
	return false;
}

describe("ACGroupTreeController", () => {
	it("hydrates open windows and persists state", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		expect(state.windowId).toBe(1);
		expect(state.windowKey).toMatch(/^w-/);
		const tree = state.state.windows[state.windowKey];
		expect(tree.isPrivate).toBe(false);
		expect(tree.root).toHaveLength(3);
		const stored = await api.storage.local.get("acgrouptree.state.v1");
		expect(typeof stored["acgrouptree.state.v1"]).toBe("string");
	});

	it("keeps the previous tree revision when refresh has no changes", async () => {
		const { controller } = await initializedFixture();
		const before = await publicState(controller);
		const beforeTree = before.state.windows[before.windowKey];
		const beforeRevision = beforeTree.revision;

		await controller.refreshWindow(1, {
			broadcast: false,
			persist: false,
		});

		const after = await publicState(controller);
		expect(after.state.windows[after.windowKey].revision).toBe(
			beforeRevision,
		);
		expect(after.state.windows[after.windowKey].root).toEqual(
			beforeTree.root,
		);
	});

	it("backs up the raw state when a saved window is dropped", async () => {
		const valid = withGroup(emptyTree("w1", 1), {
			id: "g1",
			title: "Keep me",
		});
		const invalid = withTab(emptyTree("w2", 2), {
			id: "t2",
			tabId: 2,
		});
		const state = createInitialState();
		state.windows.w1 = valid.tree;
		state.windows.w2 = invalid.tree;
		const raw = JSON.parse(serializeState(state)) as {
			windows: Record<string, { root: string[] }>;
		};
		raw.windows.w2.root = [];
		const storedRaw = JSON.stringify(raw);

		const api = new FakeBrowser();
		await api.storage.local.set({ "acgrouptree.state.v1": storedRaw });
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const controller = new ACGroupTreeController({
				api,
				refreshDelayMs: 1000,
				persistDelayMs: 1000,
			});
			await controller.initialize();
			controllers.push(controller);

			const stored = await api.storage.local.get(null);
			const backupKey = Object.keys(stored).find((key) =>
				key.startsWith("acgrouptree.state.v1.backup."),
			);
			expect(backupKey).toBeDefined();
			expect(stored[backupKey as string]).toBe(storedRaw);
			expect(warn).toHaveBeenCalledWith(
				expect.stringContaining("dropped invalid saved window w2"),
				expect.any(Array),
			);
		} finally {
			warn.mockRestore();
		}
	});

	it("toggles the sidebar from the toolbar action", async () => {
		const { api } = await initializedFixture();
		api.sidebarOpen = false;
		api.action.onClicked.emit({} as never);
		expect(api.sidebarOpen).toBe(true);
		api.action.onClicked.emit({} as never);
		expect(api.sidebarOpen).toBe(false);
	});

	it("opens quick search in an active tab from the keyboard command", async () => {
		const { api } = await initializedFixture();
		api.commands.onCommand.emit("search-tabs");

		await vi.waitFor(async () => {
			const searchTabs = (await api.tabs.query({})).filter(
				(tab) => tab.url === "moz-extension://fake/search.html",
			);
			expect(searchTabs).toHaveLength(1);
			expect(searchTabs[0]?.active).toBe(true);
		});
	});

	it("opens quick search from the sidebar command", async () => {
		const { api, controller } = await initializedFixture();
		const response = await command(controller, "search:open");
		expect(response.ok).toBe(true);

		await vi.waitFor(async () => {
			const searchTabs = (await api.tabs.query({})).filter(
				(tab) => tab.url === "moz-extension://fake/search.html",
			);
			expect(searchTabs).toHaveLength(1);
			expect(searchTabs[0]?.active).toBe(true);
		});
	});

	it("reuses the existing quick search tab", async () => {
		const { api, controller } = await initializedFixture();
		api.commands.onCommand.emit("search-tabs");
		await vi.waitFor(async () => {
			expect(
				(await api.tabs.query({})).filter(
					(tab) => tab.url === "moz-extension://fake/search.html",
				),
			).toHaveLength(1);
		});

		await command(controller, "tab:activate", { tabId: 1 });
		api.commands.onCommand.emit("search-tabs");
		await vi.waitFor(async () => {
			const searchTabs = (await api.tabs.query({})).filter(
				(tab) => tab.url === "moz-extension://fake/search.html",
			);
			expect(searchTabs).toHaveLength(1);
			expect(searchTabs[0]?.active).toBe(true);
		});
	});

	it("keeps the quick search tab out of the sidebar tree", async () => {
		const { api, controller } = await initializedFixture();
		api.commands.onCommand.emit("search-tabs");
		let searchTabId: number | undefined;
		await vi.waitFor(async () => {
			searchTabId = (await api.tabs.query({})).find((tab) =>
				tab.url?.endsWith("/search.html"),
			)?.id;
			expect(searchTabId).toBeTypeOf("number");
		});

		await vi.waitFor(
			async () => {
				await controller.refreshWindow(1);
				const state = await publicState(controller);
				const tree = state.state.windows[state.windowKey];
				const treeTabIds = Object.values(tree.nodes)
					.filter(isTab)
					.map((node) => node.tabId);
				expect(treeTabIds).not.toContain(searchTabId);
			},
			{ timeout: 3000, interval: 50 },
		);
	});

	it("LO-10: keeps the quick search tab in place when normal tabs reorder", async () => {
		const { api, controller } = await initializedFixture();
		const opened = await command(controller, "search:open");
		expect(opened.ok).toBe(true);
		let searchTabId: number | undefined;
		await vi.waitFor(async () => {
			searchTabId = (await searchTabs(api))[0]?.id;
			expect(searchTabId).toBeTypeOf("number");
		});
		if (searchTabId === undefined) throw new Error("missing search tab");

		await api.tabs.move(searchTabId, { index: 1, windowId: 1 });
		await api.tabs.move(3, { index: 0, windowId: 1 });
		const before = (await api.tabs.query({ windowId: 1 }))
			.sort((a, b) => a.index - b.index)
			.map((tab) => tab.id);
		expect((await api.tabs.get(searchTabId)).index).toBe(2);

		await controller.refreshWindow(1, {
			broadcast: false,
			persist: false,
		});

		const after = (await api.tabs.query({ windowId: 1 }))
			.sort((a, b) => a.index - b.index)
			.map((tab) => tab.id);
		expect(after).toEqual(before);
		expect((await api.tabs.get(searchTabId)).index).toBe(2);
		expect(await searchTabs(api)).toHaveLength(1);

		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const treeTabIds = Object.values(tree.nodes)
			.filter(isTab)
			.map((node) => node.tabId);
		expect(treeTabIds).not.toContain(searchTabId);
	});

	it("LO-10: opens and closes the search tab across a sync refresh", async () => {
		const { api, controller } = await initializedFixture();
		expect((await command(controller, "search:open")).ok).toBe(true);
		await vi.waitFor(async () => {
			expect(await searchTabs(api)).toHaveLength(1);
		});

		await controller.refreshWindow(1, {
			broadcast: false,
			persist: false,
		});
		expect(await searchTabs(api)).toHaveLength(1);

		expect((await command(controller, "search:close")).ok).toBe(true);
		await vi.waitFor(async () => {
			expect(await searchTabs(api)).toHaveLength(0);
		});
		expect((await api.tabs.query({ windowId: 1 })).length).toBe(3);
	});

	it("ME-10: Esc after recreation closes the remembered search tab", async () => {
		const { api, controller } = await initializedFixture();
		const opened = await command(controller, "search:open");
		expect(opened.ok).toBe(true);
		const [searchTab] = await searchTabs(api);
		if (!searchTab) throw new Error("missing search tab");

		await controller.shutdown();
		controllers.length = 0;
		const next = await restartController(api);

		const closed = await command(next, "search:close");
		expect(closed.ok).toBe(true);
		await vi.waitFor(async () => {
			expect(await searchTabs(api)).toHaveLength(0);
		});
	});

	it("ME-10: the shortcut after recreation reuses the remembered tab", async () => {
		const { api, controller } = await initializedFixture();
		expect((await command(controller, "search:open")).ok).toBe(true);
		const [searchTab] = await searchTabs(api);
		if (!searchTab) throw new Error("missing search tab");

		await controller.shutdown();
		controllers.length = 0;
		await restartController(api);

		api.commands.onCommand.emit("search-tabs");
		await vi.waitFor(async () => {
			const tabs = await searchTabs(api);
			expect(tabs).toHaveLength(1);
			expect(tabs[0]?.id).toBe(searchTab.id);
			expect((await api.tabs.get(searchTab.id)).active).toBe(true);
		});
	});

	it("ME-10: a remembered tab closed while suspended is replaced", async () => {
		const { api, controller } = await initializedFixture();
		expect((await command(controller, "search:open")).ok).toBe(true);
		const [searchTab] = await searchTabs(api);
		if (!searchTab) throw new Error("missing search tab");

		await controller.shutdown();
		controllers.length = 0;
		await api.tabs.remove(searchTab.id);
		await restartController(api);

		api.commands.onCommand.emit("search-tabs");
		await vi.waitFor(async () => {
			const tabs = await searchTabs(api);
			expect(tabs).toHaveLength(1);
			expect(tabs[0]?.id).not.toBe(searchTab.id);
		});
	});

	it("ME-10: a remembered tab in another window is left alone", async () => {
		const fixture = makeTwoWindowSearchFixture();
		await fixture.controller.initialize();
		controllers.push(fixture.controller);
		const { api, controller } = fixture;

		await api.windows.update(2, { focused: true });
		expect((await command(controller, "search:open")).ok).toBe(true);
		const [remembered] = await searchTabs(api);
		if (!remembered) throw new Error("missing search tab");
		expect(remembered.windowId).toBe(2);

		await controller.shutdown();
		controllers.length = 0;
		await api.windows.update(1, { focused: true });
		const next = await restartController(api);

		api.commands.onCommand.emit("search-tabs");
		await vi.waitFor(async () => {
			const tabs = await searchTabs(api);
			expect(tabs).toHaveLength(2);
			expect(tabs.some((tab) => tab.id === remembered.id)).toBe(true);
			expect(tabs.some((tab) => tab.windowId === 1)).toBe(true);
		});
		expect((await api.tabs.get(remembered.id)).windowId).toBe(2);

		expect((await command(next, "search:close")).ok).toBe(true);
		await vi.waitFor(async () => {
			const tabs = await searchTabs(api);
			expect(tabs).toHaveLength(1);
			expect(tabs[0]?.id).toBe(remembered.id);
		});
	});

	it("M-8: search:close removes the remembered tab after cross-window activation", async () => {
		const fixture = makeTwoWindowSearchFixture();
		await fixture.controller.initialize();
		controllers.push(fixture.controller);
		const { api, controller } = fixture;

		expect((await command(controller, "search:open")).ok).toBe(true);
		const [searchTab] = await searchTabs(api);
		if (!searchTab) throw new Error("missing search tab");
		expect(searchTab.windowId).toBe(1);

		const [otherWindowTab] = await api.tabs.query({ windowId: 2 });
		if (!otherWindowTab) throw new Error("missing tab in window 2");
		expect(
			(
				await command(controller, "tab:activate", {
					tabId: otherWindowTab.id,
				})
			).ok,
		).toBe(true);
		expect((await api.windows.getLastFocused()).id).toBe(2);

		expect((await command(controller, "search:close")).ok).toBe(true);
		await vi.waitFor(async () => {
			expect(await searchTabs(api)).toHaveLength(0);
		});
		const stored = await api.storage.local.get("acgrouptree.searchTab.v1");
		expect(stored["acgrouptree.searchTab.v1"]).toBeUndefined();

		expect((await command(controller, "search:open")).ok).toBe(true);
		await vi.waitFor(async () => {
			expect(await searchTabs(api)).toHaveLength(1);
		});
	});

	it("ME-10: an unreadable search id does not break initialization", async () => {
		const { api, controller } = makeFixture();
		const originalGet = api.storage.local.get;
		api.storage.local.get = async (keys) => {
			if (requestsStorageKey(keys, "acgrouptree.searchTab.v1")) {
				throw new Error("storage read failed");
			}
			return originalGet(keys);
		};
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			await expect(controller.initialize()).resolves.toBeUndefined();
			controllers.push(controller);
			expect(controller.getState()).toBeDefined();

			api.commands.onCommand.emit("search-tabs");
			await vi.waitFor(async () => {
				expect(await searchTabs(api)).toHaveLength(1);
			});
		} finally {
			warn.mockRestore();
		}
	});

	it("ME-10: a search id write failure still reuses the in-memory tab", async () => {
		const { api, controller } = await initializedFixture();
		const originalSet = api.storage.local.set;
		api.storage.local.set = async (items) => {
			if (requestsStorageKey(items, "acgrouptree.searchTab.v1")) {
				throw new Error("storage write failed");
			}
			return originalSet(items);
		};
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			expect((await command(controller, "search:open")).ok).toBe(true);
			expect((await command(controller, "search:open")).ok).toBe(true);
			expect(await searchTabs(api)).toHaveLength(1);
		} finally {
			warn.mockRestore();
		}
	});

	it("ME-10: a clear failure still closes the search tab", async () => {
		const { api, controller } = await initializedFixture();
		expect((await command(controller, "search:open")).ok).toBe(true);
		expect(await searchTabs(api)).toHaveLength(1);
		const originalRemove = api.storage.local.remove;
		api.storage.local.remove = async (keys) => {
			if (requestsStorageKey(keys, "acgrouptree.searchTab.v1")) {
				throw new Error("storage clear failed");
			}
			return originalRemove(keys);
		};
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			const closed = await command(controller, "search:close");
			expect(closed.ok).toBe(true);
			await vi.waitFor(async () => {
				expect(await searchTabs(api)).toHaveLength(0);
			});
		} finally {
			warn.mockRestore();
		}
	});

	it("ME-10: a clear failure on tab removal is not an unhandled rejection", async () => {
		const { api, controller } = await initializedFixture();
		expect((await command(controller, "search:open")).ok).toBe(true);
		const [searchTab] = await searchTabs(api);
		if (!searchTab) throw new Error("missing search tab");
		const originalRemove = api.storage.local.remove;
		api.storage.local.remove = async (keys) => {
			if (requestsStorageKey(keys, "acgrouptree.searchTab.v1")) {
				throw new Error("storage clear failed");
			}
			return originalRemove(keys);
		};
		const unhandled: unknown[] = [];
		const onUnhandled = (reason: unknown): void => {
			unhandled.push(reason);
		};
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		process.on("unhandledRejection", onUnhandled);
		try {
			await api.tabs.remove(searchTab.id);
			await new Promise((resolve) => setTimeout(resolve, 20));
			expect(unhandled).toHaveLength(0);
		} finally {
			process.off("unhandledRejection", onUnhandled);
			warn.mockRestore();
		}
	});

	it("ME-10: normal close clears the persisted search tab id", async () => {
		const { api, controller } = await initializedFixture();
		expect((await command(controller, "search:open")).ok).toBe(true);
		const [searchTab] = await searchTabs(api);
		if (!searchTab) throw new Error("missing search tab");
		const key = "acgrouptree.searchTab.v1";
		expect((await api.storage.local.get(key))[key]).toMatchObject({
			tabId: searchTab.id,
			windowId: searchTab.windowId,
		});

		expect((await command(controller, "search:close")).ok).toBe(true);
		await vi.waitFor(async () => {
			expect(await searchTabs(api)).toHaveLength(0);
		});
		expect((await api.storage.local.get(key))[key]).toBeUndefined();

		await controller.shutdown();
		controllers.length = 0;
		await restartController(api);
		api.commands.onCommand.emit("search-tabs");
		await vi.waitFor(async () => {
			expect(await searchTabs(api)).toHaveLength(1);
		});
	});

	it("ME-10: a stale non-search tab id is ignored", async () => {
		const { api, controller } = await initializedFixture();
		const normalTab = (await api.tabs.query({}))[0];
		if (!normalTab) throw new Error("missing normal tab");
		await api.storage.local.set({
			"acgrouptree.searchTab.v1": {
				tabId: normalTab.id,
				windowId: normalTab.windowId,
			},
		});

		await controller.shutdown();
		controllers.length = 0;
		await restartController(api);
		api.commands.onCommand.emit("search-tabs");
		await vi.waitFor(async () => {
			expect(await searchTabs(api)).toHaveLength(1);
		});
		expect((await api.tabs.get(normalTab.id)).url).toBe(normalTab.url);
	});

	it("ME-10: concurrent opens create one search tab", async () => {
		const { api, controller } = await initializedFixture();
		const [first, second] = await Promise.all([
			command(controller, "search:open"),
			command(controller, "search:open"),
		]);
		expect(first.ok).toBe(true);
		expect(second.ok).toBe(true);
		expect(await searchTabs(api)).toHaveLength(1);
	});

	it("does not let an in-flight refresh overwrite a newer mutation", async () => {
		const { api, controller } = await initializedFixture();
		const before = await publicState(controller);
		const tab = Object.values(
			before.state.windows[before.windowKey].nodes,
		).find((node) => isTab(node));
		if (!tab) throw new Error("missing tab");

		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let groupQueries = 0;
		const originalQuery = api.tabGroups.query;
		api.tabGroups.query = async (queryInfo) => {
			groupQueries += 1;
			if (groupQueries === 2) await gate;
			return originalQuery(queryInfo);
		};

		const refresh = controller.refreshWindow(1, {
			broadcast: false,
			persist: false,
		});
		await vi.waitFor(() => {
			expect(groupQueries).toBeGreaterThanOrEqual(2);
		});

		const taggedPromise = command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: tab.id,
			tag: "race-safe",
		});
		// The mutation queues behind the in-flight refresh instead of racing it.
		await new Promise((resolve) => setTimeout(resolve, 0));
		release();
		await refresh;
		const tagged = await taggedPromise;
		expect(tagged.ok).toBe(true);

		await vi.waitFor(async () => {
			const after = await publicState(controller);
			const node = after.state.windows[after.windowKey].nodes[tab.id];
			expect(node?.kind === "tab" ? node.tags : []).toContain(
				"race-safe",
			);
		});
	});

	it("resolves pinned public state without re-entering the window lock", async () => {
		const { api, controller } = await initializedFixture();
		const before = await publicState(controller);
		const tab = Object.values(
			before.state.windows[before.windowKey].nodes,
		).find((node) => isTab(node));
		if (!tab) throw new Error("missing tab");

		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let queryCalls = 0;
		const originalQuery = api.tabs.query.bind(api.tabs);
		api.tabs.query = async (queryInfo) => {
			queryCalls += 1;
			if (queryCalls === 2) await gate;
			return originalQuery(queryInfo);
		};

		const pinned = command(controller, "tab:setPinned", {
			tabId: tab.tabId,
			pinned: true,
		});
		await vi.waitFor(() => {
			expect(queryCalls).toBeGreaterThanOrEqual(2);
		});

		// Drop the tracked tree while the locked refresh is parked, then bring
		// the native window back. The refresh bails out, leaving no tree for
		// the public-state lookup.
		api.removeWindow(1);
		api.addWindow({ id: 1, focused: true });
		api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});
		release();

		const result = await Promise.race([
			pinned,
			new Promise<never>((_, reject) =>
				setTimeout(
					() => reject(new Error("window lock deadlocked")),
					500,
				),
			),
		]);
		expect(result.ok).toBe(true);
	});

	it("HI-2: overlapping rename and color keep the newest state", async () => {
		const { api, controller } = await initializedFixture();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const tab = Object.values(tree.nodes).find((node) => isTab(node));
		if (!tab) throw new Error("missing tab");
		const groupId = await createGroupForTab(
			controller,
			before.windowKey,
			tab.id,
		);

		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let updates = 0;
		const originalUpdate = api.tabGroups.update;
		api.tabGroups.update = async (nativeGroupId, props) => {
			updates += 1;
			if (updates === 1) await gate;
			return originalUpdate(nativeGroupId, props);
		};

		const rename = command(controller, "group:rename", {
			windowKey: before.windowKey,
			groupId,
			title: "Renamed",
		});
		await vi.waitFor(() => expect(updates).toBeGreaterThanOrEqual(1));
		const recolor = command(controller, "group:color", {
			windowKey: before.windowKey,
			groupId,
			color: "red",
		});
		await new Promise<void>((resolve) => {
			const timer = setTimeout(finish, 60);
			const interval = setInterval(() => {
				if (updates >= 2) finish();
			}, 5);
			function finish(): void {
				clearTimeout(timer);
				clearInterval(interval);
				resolve();
			}
		});
		release();

		const [renamed, recolored] = await Promise.all([rename, recolor]);
		expect(renamed.ok).toBe(true);
		expect(recolored.ok).toBe(true);
		await new Promise((resolve) => setTimeout(resolve, 50));

		const after = await publicState(controller);
		const group = after.state.windows[after.windowKey].nodes[groupId];
		expect(group).toMatchObject({ title: "Renamed", color: "red" });

		const nativeGroups = await api.tabGroups.query({ windowId: 1 });
		expect(nativeGroups).toHaveLength(1);
		expect(nativeGroups[0]).toMatchObject({
			title: "Renamed",
			color: "red",
		});

		const broadcasts = api.sentMessages.filter(
			(message): message is { type: string; publicState: PublicState } =>
				!!message &&
				typeof message === "object" &&
				(message as { type?: string }).type === "acgrouptree:state",
		);
		const last = broadcasts.at(-1);
		if (!last) throw new Error("missing broadcast");
		expect(
			last.publicState.state.windows[last.publicState.windowKey].nodes[
				groupId
			],
		).toMatchObject({ title: "Renamed", color: "red" });
	});

	it("HI-2: mutations in different windows proceed independently", async () => {
		const fixture = makeTwoWindowFixture();
		await fixture.controller.initialize();
		controllers.push(fixture.controller);
		const { api, controller } = fixture;

		const state = controller.getState();
		const treeOne = Object.values(state.windows).find(
			(tree) => tree.windowId === 1,
		);
		const treeTwo = Object.values(state.windows).find(
			(tree) => tree.windowId === 2,
		);
		if (!treeOne || !treeTwo) throw new Error("missing window trees");
		const tabOne = Object.values(treeOne.nodes).find((node) => isTab(node));
		const tabTwo = Object.values(treeTwo.nodes).find((node) => isTab(node));
		if (!tabOne || !tabTwo) throw new Error("missing tabs");
		const groupOne = await createGroupForTab(
			controller,
			treeOne.windowKey,
			tabOne.id,
		);
		const groupTwo = await createGroupForTab(
			controller,
			treeTwo.windowKey,
			tabTwo.id,
		);
		const nativeGroupOne = (
			controller.getState().windows[treeOne.windowKey].nodes[
				groupOne
			] as GroupNode
		).nativeGroupId;
		if (nativeGroupOne === null) throw new Error("missing native group");

		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let blocked = false;
		const originalUpdate = api.tabGroups.update;
		api.tabGroups.update = async (nativeGroupId, props) => {
			if (nativeGroupId === nativeGroupOne && props.title !== undefined) {
				blocked = true;
				await gate;
			}
			return originalUpdate(nativeGroupId, props);
		};

		const rename = command(controller, "group:rename", {
			windowKey: treeOne.windowKey,
			groupId: groupOne,
			title: "Blocked",
		});
		await vi.waitFor(() => expect(blocked).toBe(true));

		let secondWindowDone = false;
		const recolor = command(controller, "group:color", {
			windowKey: treeTwo.windowKey,
			groupId: groupTwo,
			color: "red",
		}).then((response) => {
			secondWindowDone = true;
			return response;
		});
		await vi.waitFor(() => expect(secondWindowDone).toBe(true));
		release();
		const [renamed, recolored] = await Promise.all([rename, recolor]);

		expect(renamed.ok).toBe(true);
		expect(recolored.ok).toBe(true);
		expect(
			recolored.ok &&
				recolored.publicState?.state.windows[treeTwo.windowKey].nodes[
					groupTwo
				],
		).toMatchObject({ color: "red" });
	});

	it("HI-2: a failed command releases the window queue", async () => {
		const { controller } = await initializedFixture();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const tab = Object.values(tree.nodes).find((node) => isTab(node));
		if (!tab) throw new Error("missing tab");
		const groupId = await createGroupForTab(
			controller,
			before.windowKey,
			tab.id,
		);

		const failed = await command(controller, "group:rename", {
			windowKey: before.windowKey,
			groupId: "missing-group",
			title: "Nope",
		});
		expect(failed.ok).toBe(false);

		const result = await Promise.race([
			command(controller, "group:color", {
				windowKey: before.windowKey,
				groupId,
				color: "red",
			}),
			new Promise<never>((_, reject) =>
				setTimeout(
					() => reject(new Error("window queue deadlocked")),
					500,
				),
			),
		]);
		expect(result.ok).toBe(true);
		const after = await publicState(controller);
		expect(
			after.state.windows[after.windowKey].nodes[groupId],
		).toMatchObject({ color: "red" });
	});

	it("keeps a group created while a refresh is in flight", async () => {
		const { api, controller } = await initializedFixture();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const beta = findTabByTabId(tree, 2);
		if (!beta) throw new Error("missing beta");

		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		let groupQueries = 0;
		const originalQuery = api.tabGroups.query;
		api.tabGroups.query = async (queryInfo) => {
			groupQueries += 1;
			if (groupQueries === 2) await gate;
			return originalQuery(queryInfo);
		};

		const refresh = controller.refreshWindow(1, {
			broadcast: false,
			persist: false,
		});
		await vi.waitFor(() => {
			expect(groupQueries).toBeGreaterThanOrEqual(2);
		});
		const createdPromise = command(controller, "group:create", {
			windowKey: before.windowKey,
			title: "Reveal test",
			tabIds: [beta.id],
		});
		// The mutation queues behind the in-flight refresh instead of racing it.
		await new Promise((resolve) => setTimeout(resolve, 0));
		release();
		await refresh;
		const created = await createdPromise;
		expect(created.ok).toBe(true);
		if (!created.ok || !created.data)
			throw new Error("group create failed");
		const groupId = (created.data as { groupId: string }).groupId;
		const collapsed = await command(controller, "group:collapse", {
			windowKey: before.windowKey,
			groupId,
			collapsed: true,
		});
		expect(collapsed.ok).toBe(true);

		await vi.waitFor(async () => {
			const after = await publicState(controller);
			const groups = Object.values(
				after.state.windows[after.windowKey].nodes,
			)
				.filter(isGroup)
				.map((group) => group.title);
			expect(groups).toContain("Reveal test");
			expect((await api.tabs.get(2)).groupId).not.toBe(-1);
		});
	});

	it("closes quick search without changing the selected result", async () => {
		const { api, controller } = await initializedFixture();
		api.commands.onCommand.emit("search-tabs");
		await vi.waitFor(async () => {
			expect(
				(await api.tabs.query({})).filter(
					(tab) => tab.url === "moz-extension://fake/search.html",
				),
			).toHaveLength(1);
		});

		await command(controller, "tab:activate", { tabId: 2 });
		const response = await command(controller, "search:close");
		expect(response.ok).toBe(true);
		await vi.waitFor(async () => {
			expect((await api.tabs.get(2)).active).toBe(true);
			expect(
				(await api.tabs.query({})).filter(
					(tab) => tab.url === "moz-extension://fake/search.html",
				),
			).toHaveLength(0);
		});
	});

	it("lets Firefox choose the new-tab URL", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const create = vi.spyOn(api.tabs, "create");
		const response = await command(controller, "tab:create", {
			windowKey: state.windowKey,
			active: false,
		});
		expect(response.ok).toBe(true);
		expect(create).toHaveBeenCalledTimes(1);
		expect(create.mock.calls[0][0]).not.toHaveProperty("url");
		create.mockRestore();
	});

	it("opens an active new tab inside the active tab's group", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		const groupId = await createGroupForTab(
			controller,
			state.windowKey,
			groupedTab.id,
		);

		const created = api.addTab({
			windowId: 1,
			title: "New tab",
			url: "about:newtab",
			active: true,
		});
		await controller.refreshWindow(1);

		const next = await publicState(controller);
		const node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBe(groupId);
	});

	it("opens a background new tab inside the opener's group", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		const groupId = await createGroupForTab(
			controller,
			state.windowKey,
			groupedTab.id,
		);
		await command(controller, "tab:activate", { tabId: 2 });

		const created = api.addTab({
			windowId: 1,
			title: "Opened from a grouped tab",
			url: "https://example.com/new",
			active: false,
			openerTabId: groupedTab.tabId,
		});
		await controller.refreshWindow(1);

		const next = await publicState(controller);
		const node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBe(groupId);
	});

	it("keeps an opener-hint group placement when native sync is off", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		const groupId = await createGroupForTab(
			controller,
			state.windowKey,
			groupedTab.id,
		);

		const updated = await command(controller, "settings:update", {
			settings: {
				...state.state.settings,
				behavior: {
					...state.state.settings.behavior,
					syncNativeGroups: false,
				},
			},
		});
		expect(updated.ok).toBe(true);

		await command(controller, "tab:activate", {
			tabId: groupedTab.tabId,
		});
		const created = api.addTab({
			windowId: 1,
			title: "New tab",
			url: "about:newtab",
			active: true,
		});
		await controller.refreshWindow(1);

		let next = await publicState(controller);
		let node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBe(groupId);

		await controller.refreshWindow(1);
		next = await publicState(controller);
		node = findTabByTabId(next.state.windows[next.windowKey], created.id);
		expect(node?.parentId).toBe(groupId);

		await controller.flush();
		const stored = await api.storage.local.get("acgrouptree.state.v1");
		const saved = JSON.parse(
			String(stored["acgrouptree.state.v1"]),
		) as AppState;
		const savedNode = findTabByTabId(
			saved.windows[next.windowKey],
			created.id,
		);
		expect(savedNode?.parentId).toBe(groupId);
	});

	it("keeps an external link at the root when the browser is not focused", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		await createGroupForTab(controller, state.windowKey, groupedTab.id);
		api.windows.onFocusChanged.emit(-1);

		const created = api.addTab({
			windowId: 1,
			title: "External article",
			url: "https://external.example/article",
			active: true,
		});
		await controller.refreshWindow(1);

		const next = await publicState(controller);
		const node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBeNull();
	});

	it("keeps an external link at the root when it starts on about:blank unfocused", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		await createGroupForTab(controller, state.windowKey, groupedTab.id);
		api.windows.onFocusChanged.emit(-1);

		const created = api.addTab({
			windowId: 1,
			title: "External article",
			url: "about:blank",
			active: true,
		});
		await controller.refreshWindow(1);
		await api.tabs.update(created.id, {
			url: "https://external.example/article",
		});
		await controller.refreshWindow(1);

		const next = await publicState(controller);
		const node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBeNull();
	});

	it("inherits the group when a new tab page resolves from about:blank", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		const groupId = await createGroupForTab(
			controller,
			state.windowKey,
			groupedTab.id,
		);

		const created = api.addTab({
			windowId: 1,
			title: "New tab",
			url: "about:blank",
			active: true,
		});
		await controller.refreshWindow(1);
		await api.tabs.update(created.id, { url: "about:newtab" });
		await controller.refreshWindow(1);

		const next = await publicState(controller);
		const node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBe(groupId);
	});

	it("inherits the group for a custom new-tab page", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		const groupId = await createGroupForTab(
			controller,
			state.windowKey,
			groupedTab.id,
		);

		const created = api.addTab({
			windowId: 1,
			title: "Custom new tab",
			url: "https://custom-newtab.example/home",
			active: true,
		});
		await controller.refreshWindow(1);

		const next = await publicState(controller);
		const node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBe(groupId);
	});

	it("inherits the group when a custom new-tab page resolves from about:blank", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		const groupId = await createGroupForTab(
			controller,
			state.windowKey,
			groupedTab.id,
		);

		const created = api.addTab({
			windowId: 1,
			title: "Custom new tab",
			url: "about:blank",
			active: true,
		});
		await controller.refreshWindow(1);
		await api.tabs.update(created.id, {
			url: "https://custom-newtab.example/home",
		});
		await controller.refreshWindow(1);

		const next = await publicState(controller);
		const node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBe(groupId);
	});

	it("opens a new tab inside a nested group without flattening it", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		const outer = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Outer",
		});
		if (!outer.ok || !outer.data) throw new Error("outer create failed");
		const outerId = (outer.data as { groupId: string }).groupId;
		const inner = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Inner",
			parentId: outerId,
			tabIds: [groupedTab.id],
		});
		if (!inner.ok || !inner.data) throw new Error("inner create failed");
		const innerId = (inner.data as { groupId: string }).groupId;

		const created = api.addTab({
			windowId: 1,
			title: "Nested new tab",
			url: "about:newtab",
			active: true,
		});
		await controller.refreshWindow(1);

		const next = await publicState(controller);
		const node = findTabByTabId(
			next.state.windows[next.windowKey],
			created.id,
		);
		expect(node?.parentId).toBe(innerId);
	});

	it("keeps a new tab at the root when the active tab is ungrouped", async () => {
		const { api, controller } = await initializedFixture();
		const created = api.addTab({
			windowId: 1,
			title: "New tab",
			url: "about:newtab",
			active: true,
		});
		await controller.refreshWindow(1);

		const state = await publicState(controller);
		const node = findTabByTabId(
			state.state.windows[state.windowKey],
			created.id,
		);
		expect(node?.parentId).toBeNull();
	});

	it("keeps an explicit root tab at the root while a grouped tab is active", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupedTab = findTabByTabId(tree, 1);
		if (!groupedTab) throw new Error("missing first tab");
		await createGroupForTab(controller, state.windowKey, groupedTab.id);

		const response = await command(controller, "tab:create", {
			windowKey: state.windowKey,
			parentId: null,
			active: true,
		});
		expect(response.ok).toBe(true);
		if (!response.ok) throw new Error("failed");
		const nodeId = (response.data as { nodeId?: string }).nodeId;
		if (!nodeId) throw new Error("missing created node id");
		await controller.refreshWindow(1);
		const next = await publicState(controller);
		expect(
			next.state.windows[next.windowKey].nodes[nodeId]?.parentId,
		).toBeNull();
	});

	it("pins and mutes tabs through the native tab API", async () => {
		const { api, controller } = await initializedFixture();

		const pinned = await command(controller, "tab:setPinned", {
			tabId: 1,
			pinned: true,
		});
		expect(pinned.ok).toBe(true);
		expect((await api.tabs.get(1)).pinned).toBe(true);

		const muted = await command(controller, "tab:setMuted", {
			tabId: 2,
			muted: true,
		});
		expect(muted.ok).toBe(true);
		expect((await api.tabs.get(2)).muted).toBe(true);
	});

	it("creates a group from selected tabs and projects it natively", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const tab1 = findTabByTabId(tree, 1);
		const tab2 = findTabByTabId(tree, 2);
		if (!tab1 || !tab2) throw new Error("missing tabs");
		const response = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Work",
			tabIds: [tab1.id, tab2.id],
		});
		expect(response.ok).toBe(true);
		if (!response.ok || !response.publicState) throw new Error("failed");
		const nextTree = response.publicState.state.windows[state.windowKey];
		const group = Object.values(nextTree.nodes).find((node) =>
			isGroup(node),
		);
		expect(group).toBeDefined();
		expect(group?.children).toHaveLength(2);
		expect(group?.nativeGroupId).not.toBeNull();
		expect((await api.tabs.get(1)).groupId).not.toBe(-1);
		expect((await api.tabs.get(2)).groupId).not.toBe(-1);
		const nativeGroups = await api.tabGroups.query({ windowId: 1 });
		expect(nativeGroups[0]?.title).toBe("Work");
	});

	it("collapses descendant groups or every group on request", async () => {
		const { controller } = await initializedFixture();
		const state = await publicState(controller);
		const parent = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Parent",
		});
		if (!parent.ok || !parent.data) throw new Error("parent create failed");
		const parentId = (parent.data as { groupId: string }).groupId;
		const child = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Child",
			parentId,
		});
		if (!child.ok || !child.data) throw new Error("child create failed");
		const childId = (child.data as { groupId: string }).groupId;
		const grandchild = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Grandchild",
			parentId: childId,
		});
		if (!grandchild.ok || !grandchild.data) {
			throw new Error("grandchild create failed");
		}
		const grandchildId = (grandchild.data as { groupId: string }).groupId;
		const other = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Other",
		});
		if (!other.ok || !other.data) throw new Error("other create failed");
		const otherId = (other.data as { groupId: string }).groupId;

		const descendants = await command(controller, "group:collapse", {
			windowKey: state.windowKey,
			groupId: parentId,
			collapsed: true,
			scope: "descendants",
		});
		expect(descendants.ok).toBe(true);
		if (!descendants.ok || !descendants.publicState) {
			throw new Error("descendant collapse failed");
		}
		let tree = descendants.publicState.state.windows[state.windowKey];
		expect(tree.nodes[parentId]).toMatchObject({ collapsed: false });
		expect(tree.nodes[childId]).toMatchObject({ collapsed: true });
		expect(tree.nodes[grandchildId]).toMatchObject({ collapsed: true });
		expect(tree.nodes[otherId]).toMatchObject({ collapsed: false });

		const all = await command(controller, "group:collapse", {
			windowKey: state.windowKey,
			groupId: parentId,
			collapsed: true,
			scope: "all",
		});
		expect(all.ok).toBe(true);
		if (!all.ok || !all.publicState) throw new Error("collapse all failed");
		tree = all.publicState.state.windows[state.windowKey];
		for (const groupId of [parentId, childId, grandchildId, otherId]) {
			expect(tree.nodes[groupId]).toMatchObject({ collapsed: true });
		}
	});

	it("renames a group and updates the native title", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const tab = findTabByTabId(tree, 1);
		if (!tab) throw new Error("missing tab");
		const created = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Before",
			tabIds: [tab.id],
		});
		if (!created.ok || !created.publicState) throw new Error("failed");
		const groupId = (created.data as { groupId: string }).groupId;
		const renamed = await command(controller, "group:rename", {
			windowKey: state.windowKey,
			groupId,
			title: "After",
		});
		expect(renamed.ok).toBe(true);
		const nativeGroups = await api.tabGroups.query({ windowId: 1 });
		expect(nativeGroups[0]?.title).toBe("After");
	});

	it("moves a tab into an existing group", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const tab = findTabByTabId(tree, 1);
		if (!tab) throw new Error("missing tab");
		const created = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Work",
			tabIds: [tab.id],
		});
		if (!created.ok || !created.publicState) throw new Error("failed");
		const groupId = (created.data as { groupId: string }).groupId;
		const nextTree = created.publicState.state.windows[state.windowKey];
		const tab3 = findTabByTabId(nextTree, 3);
		if (!tab3) throw new Error("missing tab 3");
		const moved = await command(controller, "node:move", {
			windowKey: state.windowKey,
			nodeId: tab3.id,
			targetId: groupId,
			position: "into",
		});
		expect(moved.ok).toBe(true);
		expect((await api.tabs.get(3)).groupId).not.toBe(-1);
	});

	it("enforces the configured maximum group depth", async () => {
		const { controller } = await initializedFixture();
		const state = await publicState(controller);
		const settings = state.state.settings;
		const updated = await command(controller, "settings:update", {
			settings: {
				...settings,
				behavior: { ...settings.behavior, maxGroupDepth: 2 },
			},
		});
		expect(updated.ok).toBe(true);

		const parent = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Parent",
		});
		if (!parent.ok || !parent.data) throw new Error("parent create failed");
		const parentId = (parent.data as { groupId: string }).groupId;

		const child = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Child",
			parentId,
		});
		expect(child.ok).toBe(true);
		if (!child.ok || !child.data) throw new Error("child create failed");
		const childId = (child.data as { groupId: string }).groupId;

		const rejected = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Grandchild",
			parentId: childId,
		});
		expect(rejected.ok).toBe(false);
		if (rejected.ok) throw new Error("grandchild was accepted");
		expect(rejected.error).toMatch(/2 levels/);

		const other = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Other",
		});
		if (!other.ok || !other.data) throw new Error("other create failed");
		const otherId = (other.data as { groupId: string }).groupId;

		const moveRejected = await command(controller, "node:move", {
			windowKey: state.windowKey,
			nodeId: parentId,
			targetId: otherId,
			position: "into",
		});
		expect(moveRejected.ok).toBe(false);

		const after = await publicState(controller);
		const tree = after.state.windows[after.windowKey];
		expect(Object.values(tree.nodes).filter(isGroup)).toHaveLength(3);
		expect(tree.nodes[childId]).toMatchObject({ parentId });
		expect(tree.nodes[parentId]).toMatchObject({ parentId: null });
		expect(validateTree(tree)).toEqual([]);
	});

	it("adds tags and finds them through search", async () => {
		const { controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const tab = findTabByTabId(tree, 1);
		if (!tab) throw new Error("missing tab");
		const tagged = await command(controller, "tag:add", {
			windowKey: state.windowKey,
			nodeId: tab.id,
			tag: "Read Later",
		});
		expect(tagged.ok).toBe(true);
		if (!tagged.ok || !tagged.publicState) throw new Error("failed");
		expect(
			tagged.publicState.state.windows[state.windowKey].nodes[tab.id]
				.tags,
		).toContain("read-later");

		const search = await command(controller, "search", {
			windowKey: state.windowKey,
			query: "@read-later",
			scope: "window",
		});
		expect(search.ok).toBe(true);
		if (!search.ok) throw new Error("failed");
		const data = search.data as SearchCommandResult;
		expect(data.results.map((result) => result.doc.id)).toContain(tab.id);
	});

	it("activates and focuses a tab", async () => {
		const { api, controller } = await initializedFixture();
		const response = await command(controller, "tab:activate", {
			tabId: 2,
		});
		expect(response.ok).toBe(true);
		expect((await api.tabs.get(2)).active).toBe(true);
		expect((await api.windows.get(1)).focused).toBe(true);
	});

	it("detaches a group and ungroups its native tabs", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const tab = findTabByTabId(tree, 1);
		if (!tab) throw new Error("missing tab");
		const created = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Work",
			tabIds: [tab.id],
		});
		if (!created.ok || !created.publicState) throw new Error("failed");
		const groupId = (created.data as { groupId: string }).groupId;
		const detached = await command(controller, "group:setDetached", {
			windowKey: state.windowKey,
			groupId,
			detached: true,
		});
		expect(detached.ok).toBe(true);
		if (!detached.ok || !detached.publicState) throw new Error("failed");
		const group =
			detached.publicState.state.windows[state.windowKey].nodes[groupId];
		expect(group).toMatchObject({ nativeGroupId: null, detached: true });
		expect((await api.tabs.get(1)).groupId).toBe(-1);
	});

	it("keeps a durably persisted command result across runtime suspend", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const tab = findTabByTabId(tree, 1);
		if (!tab) throw new Error("missing tab");
		const created = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Suspended",
			tabIds: [tab.id],
		});
		expect(created.ok).toBe(true);

		const key = "acgrouptree.state.v1";
		const before = await api.storage.local.get(key);
		expect(String(before[key])).toContain("Suspended");

		api.runtime.onSuspend.emit();
		await vi.waitFor(async () => {
			const after = await api.storage.local.get(key);
			expect(String(after[key])).toContain("Suspended");
		});
	});

	it("runtime suspend is safe when nothing is pending", async () => {
		const { api, controller } = await initializedFixture();
		await controller.flush();
		const key = "acgrouptree.state.v1";
		const before = await api.storage.local.get(key);

		api.runtime.onSuspend.emit();
		api.runtime.onSuspend.emit();
		await new Promise((resolve) => setTimeout(resolve, 20));

		const after = await api.storage.local.get(key);
		expect(after[key]).toBe(before[key]);
	});

	it("refreshes the affected window on tabGroups events", async () => {
		const { api, controller } = makeFastFixture();
		await controller.initialize();
		controllers.push(controller);
		const group = api.addGroup({ windowId: 1, title: "Native" });
		await new Promise((resolve) => setTimeout(resolve, 20));

		const refresh = vi.spyOn(controller, "refreshWindow");
		for (const event of [
			api.tabGroups.onCreated,
			api.tabGroups.onUpdated,
			api.tabGroups.onRemoved,
			api.tabGroups.onMoved,
		]) {
			refresh.mockClear();
			event.emit(group);
			await vi.waitFor(() => expect(refresh).toHaveBeenCalledWith(1));
		}
		refresh.mockRestore();
	});

	it("emits FakeBrowser tabGroups events for native group changes", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const seen: string[] = [];
		api.tabGroups.onCreated.addListener(() => seen.push("created"));
		api.tabGroups.onUpdated.addListener(() => seen.push("updated"));
		api.tabGroups.onRemoved.addListener(() => seen.push("removed"));
		api.tabGroups.onMoved.addListener(() => seen.push("moved"));

		const group = api.addGroup({ windowId: 1, title: "Native" });
		const tab = api.addTab({ windowId: 1, groupId: group.id });
		await api.tabGroups.update(group.id, { title: "Renamed" });
		await api.tabGroups.move(group.id, { index: 0 });
		await api.tabs.ungroup(tab.id);

		expect(seen).toEqual(["created", "updated", "moved", "removed"]);
	});

	it("own sync writes do not cause a refresh loop", async () => {
		const { api, controller } = makeFastFixture();
		await controller.initialize();
		controllers.push(controller);
		const state = await publicState(controller);
		const tab = findTabByTabId(state.state.windows[state.windowKey], 1);
		if (!tab) throw new Error("missing tab");
		const groupId = await createGroupForTab(
			controller,
			state.windowKey,
			tab.id,
		);
		await new Promise((resolve) => setTimeout(resolve, 30));

		const update = vi.spyOn(api.tabGroups, "update");
		const refresh = vi.spyOn(controller, "refreshWindow");
		const renamed = await command(controller, "group:rename", {
			windowKey: state.windowKey,
			groupId,
			title: "Renamed",
		});
		expect(renamed.ok).toBe(true);

		await new Promise((resolve) => setTimeout(resolve, 30));
		const updates = update.mock.calls.length;
		const refreshes = refresh.mock.calls.length;
		await new Promise((resolve) => setTimeout(resolve, 60));

		expect(update.mock.calls.length).toBe(updates);
		expect(refresh.mock.calls.length).toBe(refreshes);
		expect(updates).toBeLessThanOrEqual(2);
		expect(refreshes).toBeLessThanOrEqual(2);
		update.mockRestore();
		refresh.mockRestore();
	});

	it("handles tabGroups events for untracked and private windows safely", async () => {
		const { api, controller } = makeFastFixture();
		await controller.initialize();
		controllers.push(controller);
		const initial = await publicState(controller);
		const error = vi.spyOn(console, "error").mockImplementation(() => {});

		api.tabGroups.onUpdated.emit({
			id: 99,
			windowId: 99,
			title: "Ghost",
			color: "blue",
			collapsed: false,
		});
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect((await publicState(controller)).windowKey).toBe(
			initial.windowKey,
		);

		api.addWindow({ id: 2, incognito: true });
		api.tabGroups.onCreated.emit({
			id: 50,
			windowId: 2,
			title: "Private",
			color: "blue",
			collapsed: false,
		});
		await new Promise((resolve) => setTimeout(resolve, 20));
		const normal = await publicState(controller);
		expect(normal.windowKey).toBe(initial.windowKey);
		expect(
			Object.values(normal.state.windows).some((tree) => tree.isPrivate),
		).toBe(false);
		error.mockRestore();
	});

	it("registers suspend and tabGroups listeners once and removes them on shutdown", async () => {
		const { api, controller } = await initializedFixture();

		expect(api.runtime.onSuspend.count).toBe(1);
		expect(api.tabGroups.onCreated.count).toBe(1);
		expect(api.tabGroups.onUpdated.count).toBe(1);
		expect(api.tabGroups.onRemoved.count).toBe(1);
		expect(api.tabGroups.onMoved.count).toBe(1);

		await controller.initialize();
		expect(api.runtime.onSuspend.count).toBe(1);
		expect(api.tabGroups.onCreated.count).toBe(1);

		await controller.shutdown();
		expect(api.runtime.onSuspend.count).toBe(0);
		expect(api.tabGroups.onCreated.count).toBe(0);
		expect(api.tabGroups.onUpdated.count).toBe(0);
		expect(api.tabGroups.onRemoved.count).toBe(0);
		expect(api.tabGroups.onMoved.count).toBe(0);
	});

	it("deletes a group while keeping its tabs", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const tab = findTabByTabId(tree, 1);
		if (!tab) throw new Error("missing tab");
		const created = await command(controller, "group:create", {
			windowKey: state.windowKey,
			title: "Work",
			tabIds: [tab.id],
		});
		if (!created.ok) throw new Error("failed");
		const groupId = (created.data as { groupId: string }).groupId;
		const deleted = await command(controller, "group:delete", {
			windowKey: state.windowKey,
			groupId,
			mode: "reparent",
			closeTabs: false,
		});
		expect(deleted.ok).toBe(true);
		if (!deleted.ok || !deleted.publicState) throw new Error("failed");
		const nextTree = deleted.publicState.state.windows[state.windowKey];
		expect(nextTree.nodes[groupId]).toBeUndefined();
		const kept = findTabByTabId(nextTree, 1);
		expect(kept).toBeDefined();
		expect((await api.tabs.get(1)).groupId).toBe(-1);
	});

	it("keeps tags and nested placement when a restart assigns new tab and group ids", async () => {
		const { api, controller } = await initializedFixture();
		const initial = await publicState(controller);
		const initialTree = initial.state.windows[initial.windowKey];
		const docs = findTabByTabId(initialTree, 1);
		const mail = findTabByTabId(initialTree, 2);
		if (!docs || !mail) throw new Error("missing tabs");

		const outer = await command(controller, "group:create", {
			windowKey: initial.windowKey,
			title: "Outer",
			tabIds: [docs.id],
		});
		if (!outer.ok || !outer.data) throw new Error("outer create failed");
		const outerId = (outer.data as { groupId: string }).groupId;
		const inner = await command(controller, "group:create", {
			windowKey: initial.windowKey,
			title: "Inner",
			parentId: outerId,
			tabIds: [mail.id],
		});
		if (!inner.ok || !inner.data) throw new Error("inner create failed");
		const innerId = (inner.data as { groupId: string }).groupId;

		expect(
			(
				await command(controller, "tag:add", {
					windowKey: initial.windowKey,
					nodeId: docs.id,
					tag: "docs-tag",
				})
			).ok,
		).toBe(true);
		expect(
			(
				await command(controller, "tag:add", {
					windowKey: initial.windowKey,
					nodeId: mail.id,
					tag: "mail-tag",
				})
			).ok,
		).toBe(true);

		// The sidebar selects rows by node id, so the selected node must keep the
		// same id across the restart.
		const selectedNodeId = mail.id;
		const before = await publicState(controller);
		const beforeTree = before.state.windows[before.windowKey];
		expect(beforeTree.nodes[selectedNodeId]).toMatchObject({
			kind: "tab",
			title: "Mail",
			parentId: innerId,
		});
		expect(getTopLevelGroups(beforeTree)).toHaveLength(1);

		const snapshot = await captureRestartSnapshot(api);
		const oldDocsTabId = docs.tabId;
		const activeUrl = snapshot.tabs.find((tab) => tab.active)?.url;
		await controller.shutdown();
		controllers.length = 0;

		const restored = await restoreWithNewIds(api, snapshot, {
			preserveIdentity: true,
		});
		const next = await restartController(api);
		const state = await publicState(next);
		const tree = state.state.windows[state.windowKey];

		if (activeUrl === undefined) {
			throw new Error("no active tab before restart");
		}
		const newDocsTabId = restored.newTabIdByUrl.get(
			"https://example.com/docs",
		);
		if (newDocsTabId === undefined) {
			throw new Error("missing restored Docs tab");
		}
		expect(newDocsTabId).not.toBe(oldDocsTabId);

		const outerNode = tree.nodes[outerId];
		if (!isGroup(outerNode)) throw new Error("missing outer group");
		expect(outerNode.parentId).toBeNull();
		expect(outerNode.nativeGroupId).not.toBeNull();
		expect(snapshot.oldGroupIds).not.toContain(outerNode.nativeGroupId);

		expect(tree.nodes[docs.id]).toMatchObject({
			kind: "tab",
			title: "Docs",
			tabId: newDocsTabId,
			tags: ["docs-tag"],
		});
		expect(tree.nodes[selectedNodeId]).toMatchObject({
			kind: "tab",
			title: "Mail",
			parentId: innerId,
			tags: ["mail-tag"],
		});
		expect(tree.nodes[innerId]).toMatchObject({
			kind: "group",
			title: "Inner",
			parentId: outerId,
		});
		expect(getTopLevelGroups(tree).map((group) => group.title)).toEqual([
			"Outer",
		]);
		expect(state.activeTabId).toBe(restored.newTabIdByUrl.get(activeUrl));
		expect(state.state.tagRegistry["docs-tag"]).toBeDefined();
		expect(state.state.tagRegistry["mail-tag"]).toBeDefined();
	});

	it("falls back to URL and title matching when a restart has no stable identity", async () => {
		const { api, controller } = await initializedFixture();
		const initial = await publicState(controller);
		const initialTree = initial.state.windows[initial.windowKey];
		const docs = findTabByTabId(initialTree, 1);
		if (!docs) throw new Error("missing tab");

		const group = await command(controller, "group:create", {
			windowKey: initial.windowKey,
			title: "Work",
			tabIds: [docs.id],
		});
		if (!group.ok || !group.data) throw new Error("group create failed");
		const groupId = (group.data as { groupId: string }).groupId;
		expect(
			(
				await command(controller, "tag:add", {
					windowKey: initial.windowKey,
					nodeId: docs.id,
					tag: "keep",
				})
			).ok,
		).toBe(true);

		const snapshot = await captureRestartSnapshot(api);
		const oldDocsTabId = docs.tabId;
		await controller.shutdown();
		controllers.length = 0;

		// No session identity is copied onto the new tab ids, so the controller
		// must fall back to the URL and title fingerprint to restore the node.
		const restored = await restoreWithNewIds(api, snapshot, {
			preserveIdentity: false,
		});
		const next = await restartController(api);
		const state = await publicState(next);
		const tree = state.state.windows[state.windowKey];
		const newDocsTabId = restored.newTabIdByUrl.get(docs.url);
		if (newDocsTabId === undefined) {
			throw new Error("missing restored Docs tab");
		}
		expect(newDocsTabId).not.toBe(oldDocsTabId);
		expect(tree.nodes[docs.id]).toMatchObject({
			kind: "tab",
			title: "Docs",
			tabId: newDocsTabId,
			tags: ["keep"],
		});
		expect(tree.nodes[groupId]).toMatchObject({
			kind: "group",
			title: "Work",
		});
		expect(getTopLevelGroups(tree).map((group) => group.title)).toEqual([
			"Work",
		]);
	});

	it("removes a closed window from state", async () => {
		const { api, controller } = await initializedFixture();
		const state = await publicState(controller);
		api.removeWindow(1);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(controller.getState().windows[state.windowKey]).toBeUndefined();
	});

	it("LO-9: closing one window drops its tree and tags without touching the other window", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const one = api.addTab({
			windowId: 1,
			title: "One tab",
			url: "https://one.test/",
		});
		api.addWindow({ id: 2 });
		const two = api.addTab({
			windowId: 2,
			title: "Two tab",
			url: "https://two.test/",
		});
		const controller = new ACGroupTreeController({
			api,
			refreshDelayMs: 1000,
			persistDelayMs: 1000,
		});
		controllers.push(controller);
		await controller.initialize();

		const stateOne = await publicStateFor(controller, 1);
		const stateTwo = await publicStateFor(controller, 2);
		const keyOne = stateOne.windowKey;
		const keyTwo = stateTwo.windowKey;
		const tabOne = findTabByTabId(stateOne.state.windows[keyOne], one.id);
		const tabTwo = findTabByTabId(stateTwo.state.windows[keyTwo], two.id);
		if (!tabOne || !tabTwo) throw new Error("missing tab nodes");

		const createdOne = await command(controller, "group:create", {
			windowKey: keyOne,
			tabIds: [tabOne.id],
			title: "One group",
		});
		if (!createdOne.ok || !createdOne.data) {
			throw new Error("window one group creation failed");
		}
		const groupOneId = (createdOne.data as { groupId: string }).groupId;
		const createdTwo = await command(controller, "group:create", {
			windowKey: keyTwo,
			tabIds: [tabTwo.id],
			title: "Two group",
		});
		if (!createdTwo.ok || !createdTwo.data) {
			throw new Error("window two group creation failed");
		}
		const groupTwoId = (createdTwo.data as { groupId: string }).groupId;
		for (const [windowKey, groupId, tag] of [
			[keyOne, groupOneId, "one-tag"],
			[keyTwo, groupTwoId, "two-tag"],
		] as const) {
			const tagged = await command(controller, "tag:add", {
				windowKey,
				nodeId: groupId,
				tag,
			});
			expect(tagged.ok).toBe(true);
		}
		await controller.flush();

		const stateKey = "acgrouptree.state.v1";
		const before = JSON.parse(
			String((await api.storage.local.get(stateKey))[stateKey]),
		) as AppState;
		expect(before.windows[keyOne].nodes[groupOneId]).toBeDefined();
		expect(before.windows[keyTwo].nodes[groupTwoId]).toBeDefined();

		api.removeWindow(1);
		await vi.waitFor(() =>
			expect(controller.getState().windows[keyOne]).toBeUndefined(),
		);
		await controller.flush();

		const after = controller.getState();
		expect(after.windows[keyOne]).toBeUndefined();
		const otherGroup = Object.values(after.windows[keyTwo].nodes).find(
			(node) => isGroup(node) && node.title === "Two group",
		);
		expect(otherGroup?.tags).toContain("two-tag");

		const raw = String((await api.storage.local.get(stateKey))[stateKey]);
		const saved = JSON.parse(raw) as AppState;
		expect(saved.windows[keyOne]).toBeUndefined();
		expect(saved.windows[keyTwo]).toBeDefined();
		expect(raw).not.toContain("one.test");
		expect(raw).not.toContain("One group");
		expect(raw).not.toContain("One tab");
		expect(raw).toContain("two.test");
		for (const tree of Object.values(saved.windows)) {
			for (const node of Object.values(tree.nodes)) {
				expect(node.tags).not.toContain("one-tag");
			}
		}

		const closedGet = await command(controller, "state:get", {
			windowId: 1,
		});
		expect(closedGet.ok).toBe(false);
		await controller.refreshWindow(1, { broadcast: false });
		const surviving = await publicStateFor(controller, 2);
		expect(surviving.state.windows[keyOne]).toBeUndefined();

		await controller.shutdown();
		const restarted = new ACGroupTreeController({
			api,
			refreshDelayMs: 1000,
			persistDelayMs: 1000,
		});
		controllers.push(restarted);
		await restarted.initialize();

		const restored = restarted.getState();
		expect(restored.windows[keyOne]).toBeUndefined();
		const restoredOther = restored.windows[keyTwo];
		expect(restoredOther).toBeDefined();
		const restoredGroup = Object.values(restoredOther.nodes).find(
			(node) => isGroup(node) && node.title === "Two group",
		);
		expect(restoredGroup?.tags).toContain("two-tag");
	});

	it("keeps private windows in memory only and out of normal-window state", async () => {
		const { api, controller } = await initializedFixture();
		api.addWindow({ id: 2, incognito: true });
		api.addTab({
			windowId: 2,
			title: "Secret",
			url: "https://secret.test",
		});
		await controller.refreshWindow(2, { broadcast: false });

		const normal = await publicState(controller);
		expect(
			Object.values(normal.state.windows).some((tree) => tree.isPrivate),
		).toBe(false);

		const stored = await api.storage.local.get("acgrouptree.state.v1");
		expect(String(stored["acgrouptree.state.v1"])).not.toContain(
			"secret.test",
		);

		const search = await command(controller, "search", {
			windowKey: normal.windowKey,
			query: "Secret",
			scope: "all-windows",
		});
		expect(search.ok).toBe(true);
		if (!search.ok) throw new Error("failed");
		const data = search.data as SearchCommandResult;
		expect(data.results).toEqual([]);
	});

	it("M-2: scopes a private tag rename to the private window", async () => {
		const { api, controller } = await initializedFixture();
		const normal = await publicState(controller);
		const normalTab = Object.values(
			normal.state.windows[normal.windowKey].nodes,
		).find((node) => isTab(node));
		if (!normalTab) throw new Error("missing normal tab");
		const normalTagged = await command(controller, "tag:add", {
			windowKey: normal.windowKey,
			nodeId: normalTab.id,
			tag: "alpha",
		});
		expect(normalTagged.ok).toBe(true);

		api.addWindow({ id: 2, incognito: true });
		api.addTab({
			windowId: 2,
			title: "Secret",
			url: "https://secret.test",
		});
		await controller.refreshWindow(2, { broadcast: false });
		const privateState = await publicStateFor(controller, 2);
		const privateTree = privateState.state.windows[privateState.windowKey];
		const privateTab = Object.values(privateTree.nodes).find((node) =>
			isTab(node),
		);
		if (!privateTab) throw new Error("missing private tab");
		const privateTagged = await command(controller, "tag:add", {
			windowKey: privateState.windowKey,
			nodeId: privateTab.id,
			tag: "alpha",
		});
		expect(privateTagged.ok).toBe(true);

		const response = await controller.handleCommand(
			{
				type: "acgrouptree:command",
				command: "tag:rename",
				args: { oldTag: "alpha", newTag: "private-name" },
			},
			{ windowId: 2 },
		);
		expect(response.ok).toBe(true);

		const afterNormal = await publicState(controller);
		const normalNode =
			afterNormal.state.windows[afterNormal.windowKey].nodes[
				normalTab.id
			];
		expect(normalNode?.kind === "tab" ? normalNode.tags : []).toEqual([
			"alpha",
		]);
		const afterPrivate =
			controller.getState().windows[privateState.windowKey];
		const privateNode = afterPrivate.nodes[privateTab.id];
		expect(privateNode?.kind === "tab" ? privateNode.tags : []).toEqual([
			"private-name",
		]);
		expect(controller.getState().tagRegistry.alpha).toBeDefined();
		expect(
			controller.getState().tagRegistry["private-name"],
		).toBeUndefined();

		await controller.flush();
		const raw = String(
			(await api.storage.local.get("acgrouptree.state.v1"))[
				"acgrouptree.state.v1"
			],
		);
		expect(raw).not.toContain("private-name");
	});

	it("M-2: scopes a private tag delete to the private window", async () => {
		const { api, controller } = await initializedFixture();
		const normal = await publicState(controller);
		const normalTab = Object.values(
			normal.state.windows[normal.windowKey].nodes,
		).find((node) => isTab(node));
		if (!normalTab) throw new Error("missing normal tab");
		const normalTagged = await command(controller, "tag:add", {
			windowKey: normal.windowKey,
			nodeId: normalTab.id,
			tag: "alpha",
		});
		expect(normalTagged.ok).toBe(true);

		api.addWindow({ id: 2, incognito: true });
		api.addTab({
			windowId: 2,
			title: "Secret",
			url: "https://secret.test",
		});
		await controller.refreshWindow(2, { broadcast: false });
		const privateState = await publicStateFor(controller, 2);
		const privateTree = privateState.state.windows[privateState.windowKey];
		const privateTab = Object.values(privateTree.nodes).find((node) =>
			isTab(node),
		);
		if (!privateTab) throw new Error("missing private tab");
		const privateTagged = await command(controller, "tag:add", {
			windowKey: privateState.windowKey,
			nodeId: privateTab.id,
			tag: "alpha",
		});
		expect(privateTagged.ok).toBe(true);

		const response = await controller.handleCommand(
			{
				type: "acgrouptree:command",
				command: "tag:delete",
				args: { tag: "alpha" },
			},
			{ windowId: 2 },
		);
		expect(response.ok).toBe(true);

		const afterNormal = await publicState(controller);
		const normalNode =
			afterNormal.state.windows[afterNormal.windowKey].nodes[
				normalTab.id
			];
		expect(normalNode?.kind === "tab" ? normalNode.tags : []).toEqual([
			"alpha",
		]);
		const afterPrivate =
			controller.getState().windows[privateState.windowKey];
		const privateNode = afterPrivate.nodes[privateTab.id];
		expect(privateNode?.kind === "tab" ? privateNode.tags : []).toEqual([]);
		expect(controller.getState().tagRegistry.alpha).toBeDefined();
	});
});

const AUTO_BACKUP_INTERVAL_MS = 60 * 60 * 1000;
const AUTO_BACKUP_PREFIX = "acgrouptree.state.v1.autoBackup.";
const RECOVERY_BACKUP_PREFIX = "acgrouptree.state.v1.backup.";

async function autoBackupKeys(api: FakeBrowser): Promise<string[]> {
	const stored = await api.storage.local.get(null);
	return Object.keys(stored)
		.filter((key) => key.startsWith(AUTO_BACKUP_PREFIX))
		.sort();
}

async function recoveryBackupKeys(api: FakeBrowser): Promise<string[]> {
	const stored = await api.storage.local.get(null);
	return Object.keys(stored)
		.filter((key) => key.startsWith(RECOVERY_BACKUP_PREFIX))
		.sort(
			(left, right) =>
				Number(left.slice(RECOVERY_BACKUP_PREFIX.length)) -
				Number(right.slice(RECOVERY_BACKUP_PREFIX.length)),
		);
}

function stateWithAutoBackup(enabled: boolean): string {
	const state = createInitialState();
	state.settings.data.autoBackup = enabled;
	return serializeState(state);
}

function backupFixture(): {
	api: FakeBrowser;
	controller: ACGroupTreeController;
} {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "Docs", url: "https://example.com/docs" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	controllers.push(controller);
	return { api, controller };
}

describe("automatic backups", () => {
	it("writes one backup and throttles further writes", async () => {
		const nowSpy = vi.spyOn(Date, "now");
		let now = 10_000_000;
		nowSpy.mockImplementation(() => now);
		try {
			const { api, controller } = backupFixture();
			await controller.initialize();

			let keys = await autoBackupKeys(api);
			expect(keys).toEqual([`${AUTO_BACKUP_PREFIX}${now}`]);
			const stored = await api.storage.local.get(null);
			expect(stored[keys[0]]).toBe(stored["acgrouptree.state.v1"]);

			now += AUTO_BACKUP_INTERVAL_MS - 1;
			await controller.flush();
			keys = await autoBackupKeys(api);
			expect(keys).toHaveLength(1);

			now += 2;
			await controller.flush();
			keys = await autoBackupKeys(api);
			expect(keys).toHaveLength(2);
		} finally {
			nowSpy.mockRestore();
		}
	});

	it("keeps only the three newest backups", async () => {
		const nowSpy = vi.spyOn(Date, "now");
		let now = 20_000_000;
		nowSpy.mockImplementation(() => now);
		try {
			const { api, controller } = backupFixture();
			await controller.initialize();
			const first = `${AUTO_BACKUP_PREFIX}${now}`;

			for (let index = 0; index < 4; index += 1) {
				now += AUTO_BACKUP_INTERVAL_MS + 1;
				await controller.flush();
			}

			const keys = await autoBackupKeys(api);
			expect(keys).toHaveLength(3);
			expect(keys).not.toContain(first);
			expect(
				keys.map((key) => Number(key.slice(AUTO_BACKUP_PREFIX.length))),
			).toEqual([
				now - 2 * (AUTO_BACKUP_INTERVAL_MS + 1),
				now - (AUTO_BACKUP_INTERVAL_MS + 1),
				now,
			]);
		} finally {
			nowSpy.mockRestore();
		}
	});

	it("prunes stale backups on startup when enabled", async () => {
		const nowSpy = vi.spyOn(Date, "now");
		const now = 6_000;
		nowSpy.mockReturnValue(now);
		try {
			const api = new FakeBrowser();
			api.addWindow({ id: 1, focused: true });
			api.addTab({ windowId: 1, title: "Docs" });
			await api.storage.local.set({
				"acgrouptree.state.v1": stateWithAutoBackup(true),
			});
			for (let timestamp = 1; timestamp <= 5; timestamp += 1) {
				await api.storage.local.set({
					[`${AUTO_BACKUP_PREFIX}${timestamp}`]: `{"old":${timestamp}}`,
				});
			}
			const controller = new ACGroupTreeController({
				api,
				refreshDelayMs: 1000,
				persistDelayMs: 1000,
			});
			controllers.push(controller);
			await controller.initialize();

			expect(await autoBackupKeys(api)).toEqual([
				`${AUTO_BACKUP_PREFIX}3`,
				`${AUTO_BACKUP_PREFIX}4`,
				`${AUTO_BACKUP_PREFIX}5`,
			]);
		} finally {
			nowSpy.mockRestore();
		}
	});

	it("keeps bounded existing backups on startup when disabled and writes none", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addTab({ windowId: 1, title: "Docs" });
		await api.storage.local.set({
			"acgrouptree.state.v1": stateWithAutoBackup(false),
		});
		for (let timestamp = 1; timestamp <= 5; timestamp += 1) {
			await api.storage.local.set({
				[`${AUTO_BACKUP_PREFIX}${timestamp}`]: `{"old":${timestamp}}`,
			});
		}
		const controller = new ACGroupTreeController({
			api,
			refreshDelayMs: 1000,
			persistDelayMs: 1000,
		});
		controllers.push(controller);
		await controller.initialize();
		await controller.flush();

		expect(await autoBackupKeys(api)).toEqual([
			`${AUTO_BACKUP_PREFIX}3`,
			`${AUTO_BACKUP_PREFIX}4`,
			`${AUTO_BACKUP_PREFIX}5`,
		]);
	});

	it("tolerates backup write failures without breaking persist or commands", async () => {
		const { api, controller } = backupFixture();
		const originalSet = api.storage.local.set.bind(api.storage.local);
		api.storage.local.set = async (items) => {
			if (
				Object.keys(items).some((key) => key.includes(".autoBackup."))
			) {
				throw new Error("backup storage is full");
			}
			return originalSet(items);
		};
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		try {
			await controller.initialize();
			await controller.flush();

			const state = await publicState(controller);
			const tab = Object.values(
				state.state.windows[state.windowKey].nodes,
			).find(isTab);
			if (!tab) throw new Error("missing tab");
			const created = await command(controller, "group:create", {
				windowKey: state.windowKey,
				title: "Work",
				tabIds: [tab.id],
			});

			expect(created.ok).toBe(true);
			expect(await autoBackupKeys(api)).toEqual([]);
			const stored = await api.storage.local.get("acgrouptree.state.v1");
			expect(stored["acgrouptree.state.v1"]).toBeDefined();
			expect(warn).toHaveBeenCalledWith(
				expect.stringContaining("automatic backup failed"),
				expect.any(Error),
			);
		} finally {
			api.storage.local.set = originalSet;
			warn.mockRestore();
		}
	});

	it("stops writing new backups when the setting is turned off", async () => {
		const nowSpy = vi.spyOn(Date, "now");
		let now = 30_000_000;
		nowSpy.mockImplementation(() => now);
		try {
			const { api, controller } = backupFixture();
			await controller.initialize();
			now += AUTO_BACKUP_INTERVAL_MS + 1;
			await controller.flush();
			const before = await autoBackupKeys(api);
			expect(before).toHaveLength(2);

			const state = await publicState(controller);
			const settings = structuredClone(state.state.settings);
			settings.data.autoBackup = false;
			expect(
				(
					await command(controller, "settings:update", {
						settings,
					})
				).ok,
			).toBe(true);

			now += AUTO_BACKUP_INTERVAL_MS + 1;
			await controller.flush();
			expect(await autoBackupKeys(api)).toEqual(before);
		} finally {
			nowSpy.mockRestore();
		}
	});

	it("prunes corrupt-state backups on startup and keeps the newest three", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addTab({ windowId: 1, title: "Docs" });
		await api.storage.local.set({
			"acgrouptree.state.v1": serializeState(createInitialState()),
		});
		for (let timestamp = 1; timestamp <= 5; timestamp += 1) {
			await api.storage.local.set({
				[`${RECOVERY_BACKUP_PREFIX}${timestamp}`]: `{"old":${timestamp}}`,
			});
		}
		const controller = new ACGroupTreeController({
			api,
			refreshDelayMs: 1000,
			persistDelayMs: 1000,
		});
		controllers.push(controller);
		await controller.initialize();

		expect(await recoveryBackupKeys(api)).toEqual([
			`${RECOVERY_BACKUP_PREFIX}3`,
			`${RECOVERY_BACKUP_PREFIX}4`,
			`${RECOVERY_BACKUP_PREFIX}5`,
		]);
	});

	it("caps corrupt-state backups when a new one is written", async () => {
		const nowSpy = vi.spyOn(Date, "now");
		nowSpy.mockReturnValue(500);
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});
		try {
			const api = new FakeBrowser();
			api.addWindow({ id: 1, focused: true });
			api.addTab({ windowId: 1, title: "Docs" });
			await api.storage.local.set({
				"acgrouptree.state.v1": "not json",
			});
			for (let timestamp = 1; timestamp <= 4; timestamp += 1) {
				await api.storage.local.set({
					[`${RECOVERY_BACKUP_PREFIX}${timestamp}`]: `{"old":${timestamp}}`,
				});
			}
			const controller = new ACGroupTreeController({
				api,
				refreshDelayMs: 1000,
				persistDelayMs: 1000,
			});
			controllers.push(controller);
			await controller.initialize();

			expect(await recoveryBackupKeys(api)).toEqual([
				`${RECOVERY_BACKUP_PREFIX}3`,
				`${RECOVERY_BACKUP_PREFIX}4`,
				`${RECOVERY_BACKUP_PREFIX}500`,
			]);
		} finally {
			errorSpy.mockRestore();
			nowSpy.mockRestore();
		}
	});
});
