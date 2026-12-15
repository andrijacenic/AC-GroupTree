import { afterEach, describe, expect, it, vi } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { syncWindowToNative, takeNativeSnapshot } from "@/background/sync";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import {
	DEFAULT_RECONCILE_OPTIONS,
	hydrateTreeFromNative,
	reconcileTree,
} from "@/core/native";
import {
	createGroup,
	findTabByTabId,
	moveNodeToParent,
	setGroupColor,
	touchNode,
} from "@/core/tree";
import { isGroup, isTab } from "@/core/types";
import type { PublicState, SearchCommandResult } from "@/shared/messages";
import { nativeGroup, nativeTab, snapshot } from "../core/helpers";
import { knownBug } from "./known-bug";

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
	windowId = 1,
): Promise<PublicState> {
	const response = await command(controller, "state:get", { windowId });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

async function searchIds(
	controller: ACGroupTreeController,
	windowKey: string,
	query: string,
): Promise<string[]> {
	const response = await command(controller, "search", {
		windowKey,
		query,
		scope: "window",
	});
	if (!response.ok) throw new Error(response.error);
	const data = response.data as SearchCommandResult;
	return data.results.map((result) => result.doc.id);
}

function controllerFor(api: FakeBrowser): ACGroupTreeController {
	return new ACGroupTreeController({
		api,
		refreshDelayMs: 0,
		persistDelayMs: 0,
	});
}

function failStorageGets(
	api: FakeBrowser,
	failures: number,
	message = "storage failure",
): () => number {
	const originalGet = api.storage.local.get.bind(api.storage.local);
	let attempts = 0;
	api.storage.local.get = async (keys) => {
		if (!isStateStorageGet(keys)) return originalGet(keys);
		attempts += 1;
		if (attempts <= failures) throw new Error(message);
		return originalGet(keys);
	};
	return () => attempts;
}

function isStateStorageGet(keys: unknown): boolean {
	const key = "acgrouptree.state.v1";
	if (typeof keys === "string") return keys === key;
	if (Array.isArray(keys)) return keys.includes(key);
	return typeof keys === "object" && keys !== null && key in keys;
}

function makeGate(): {
	promise: Promise<void>;
	release: () => void;
	started: Promise<void>;
	signal: () => void;
} {
	let release!: () => void;
	const promise = new Promise<void>((resolve) => {
		release = resolve;
	});
	let signal!: () => void;
	const started = new Promise<void>((resolve) => {
		signal = resolve;
	});
	return { promise, release, started, signal };
}

function gateStorage(api: FakeBrowser): {
	wait: Promise<void>;
	release: () => void;
} {
	const gate = makeGate();
	const original = api.storage.local.get.bind(api.storage.local);
	let calls = 0;
	api.storage.local.get = async (keys) => {
		calls += 1;
		if (calls === 1) {
			gate.signal();
			await gate.promise;
		}
		return original(keys);
	};
	return { wait: gate.started, release: gate.release };
}

function gateWindowGets(
	api: FakeBrowser,
	onlyWindowId?: number,
): {
	release: () => void;
	calls: () => number;
	waitForCalls: (count: number) => Promise<void>;
} {
	const gate = makeGate();
	const original = api.windows.get.bind(api.windows);
	let calls = 0;
	const waiters: Array<{ count: number; resolve: () => void }> = [];
	const releaseWaiters = (): void => {
		for (const waiter of [...waiters]) {
			if (calls >= waiter.count) {
				waiters.splice(waiters.indexOf(waiter), 1);
				waiter.resolve();
			}
		}
	};
	api.windows.get = async (windowId) => {
		if (onlyWindowId !== undefined && windowId !== onlyWindowId) {
			return original(windowId);
		}
		calls += 1;
		gate.signal();
		releaseWaiters();
		await gate.promise;
		return original(windowId);
	};
	return {
		release: gate.release,
		calls: () => calls,
		waitForCalls: async (count) => {
			if (calls >= count) return;
			await new Promise<void>((resolve) => {
				waiters.push({ count, resolve });
			});
		},
	};
}

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		await controllers.pop()?.shutdown();
	}
});

function makeWindowFixture(): {
	api: FakeBrowser;
	tab: ReturnType<FakeBrowser["addTab"]>;
} {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	const tab = api.addTab({
		windowId: 1,
		title: "Docs",
		url: "https://example.com/docs",
	});
	return { api, tab };
}

describe("issue #6 background regressions", () => {
	it("CR-1: a tab tag survives a restart with new native tab IDs", async () => {
		const { api, tab: oldTab } = makeWindowFixture();
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const node = Object.values(tree.nodes).find(isTab);
		if (!node) throw new Error("missing tab node");

		const tagged = await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "docs",
		});
		expect(tagged.ok).toBe(true);
		await controller.shutdown();

		await api.tabs.remove([oldTab.id]);
		api.addTab({
			windowId: 1,
			title: "Docs",
			url: "https://example.com/docs",
		});

		controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const after = await publicState(controller);
		const restored = Object.values(
			after.state.windows[after.windowKey].nodes,
		).find(isTab);

		expect(restored?.tags).toContain("docs");
	});

	it("CR-3: a private URL tag is not persisted or exposed to normal windows", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addTab({
			windowId: 1,
			title: "Normal",
			url: "https://normal.example/",
		});
		api.addWindow({ id: 2, focused: true, incognito: true });
		const privateTab = api.addTab({
			windowId: 2,
			title: "Secret",
			url: "https://private.example/secret",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		const privateState = await publicState(controller, 2);
		const privateTree = privateState.state.windows[privateState.windowKey];
		const node = findTabByTabId(privateTree, privateTab.id);
		if (!node) throw new Error("missing private tab node");
		const tagged = await command(controller, "tag:add", {
			windowKey: privateState.windowKey,
			nodeId: node.id,
			tag: "secret",
			scope: "url",
		});
		expect(tagged.ok).toBe(true);
		await controller.flush();

		const normal = await publicState(controller, 1);
		expect(
			normal.state.urlTags["https://private.example/secret"],
		).toBeUndefined();
		const privateSearch = await searchIds(
			controller,
			privateState.windowKey,
			"@secret",
		);
		expect(privateSearch).toContain(node.id);
		const normalSearch = await searchIds(
			controller,
			normal.windowKey,
			"@secret",
		);
		expect(normalSearch).not.toContain(node.id);

		const stored = await api.storage.local.get("acgrouptree.state.v1");
		expect(String(stored["acgrouptree.state.v1"])).not.toContain(
			"private.example",
		);
		const saved = JSON.parse(String(stored["acgrouptree.state.v1"])) as {
			tagRegistry: Record<string, unknown>;
		};
		expect(saved.tagRegistry.secret).toBeUndefined();
	});

	it("CR-3: a direct private tab tag is not persisted or exposed to normal windows", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addTab({
			windowId: 1,
			title: "Normal",
			url: "https://normal.example/",
		});
		api.addWindow({ id: 2, focused: true, incognito: true });
		const privateTab = api.addTab({
			windowId: 2,
			title: "Secret",
			url: "https://private.example/secret",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		const privateState = await publicState(controller, 2);
		const privateTree = privateState.state.windows[privateState.windowKey];
		const node = findTabByTabId(privateTree, privateTab.id);
		if (!node) throw new Error("missing private tab node");
		const tagged = await command(controller, "tag:add", {
			windowKey: privateState.windowKey,
			nodeId: node.id,
			tag: "hidden",
		});
		expect(tagged.ok).toBe(true);
		await controller.flush();

		const privateSearch = await searchIds(
			controller,
			privateState.windowKey,
			"@hidden",
		);
		expect(privateSearch).toContain(node.id);
		const normal = await publicState(controller, 1);
		const normalSearch = await searchIds(
			controller,
			normal.windowKey,
			"@hidden",
		);
		expect(normalSearch).not.toContain(node.id);
		expect(normal.state.tagRegistry.hidden).toBeUndefined();

		const stored = await api.storage.local.get("acgrouptree.state.v1");
		const serialized = String(stored["acgrouptree.state.v1"]);
		expect(serialized).not.toContain("hidden");
		const saved = JSON.parse(serialized) as {
			tagRegistry: Record<string, unknown>;
		};
		expect(saved.tagRegistry.hidden).toBeUndefined();
	});

	it("HI-1: a tab event during initialization keeps the persisted window tree", async () => {
		const { api } = makeWindowFixture();
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const node = Object.values(tree.nodes).find(isTab);
		if (!node) throw new Error("missing tab node");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "docs",
		});
		await controller.shutdown();

		let storageStarted!: () => void;
		const storageStartedPromise = new Promise<void>((resolve) => {
			storageStarted = resolve;
		});
		let releaseStorage!: () => void;
		const storageGate = new Promise<void>((resolve) => {
			releaseStorage = resolve;
		});
		let windowStarted!: () => void;
		const windowStartedPromise = new Promise<void>((resolve) => {
			windowStarted = resolve;
		});
		let releaseWindow!: () => void;
		const windowGate = new Promise<void>((resolve) => {
			releaseWindow = resolve;
		});

		const originalStorageGet = api.storage.local.get.bind(
			api.storage.local,
		);
		let storageCalls = 0;
		api.storage.local.get = async (keys) => {
			storageCalls += 1;
			if (storageCalls === 1) {
				storageStarted();
				await storageGate;
			}
			return originalStorageGet(keys);
		};
		const originalWindowGet = api.windows.get.bind(api.windows);
		let windowCalls = 0;
		api.windows.get = async (windowId) => {
			windowCalls += 1;
			if (windowCalls === 1) {
				windowStarted();
				await windowGate;
			}
			return originalWindowGet(windowId);
		};

		controller = controllerFor(api);
		controllers.push(controller);
		const initialization = controller.initialize();
		await storageStartedPromise;
		api.tabs.onUpdated.emit(1, { title: "trigger" }, {
			windowId: 1,
		} as never);
		releaseStorage();
		await windowStartedPromise;
		releaseWindow();
		await initialization;

		await vi.waitFor(() => {
			expect(
				controller.getState().windows[before.windowKey],
			).toBeDefined();
		});
		const restored = controller.getState().windows[before.windowKey];
		const restoredTab = Object.values(restored.nodes).find(isTab);

		expect(restoredTab?.tags).toContain("docs");
	});

	it("HI-1: a window focus event during initialization keeps the persisted tree", async () => {
		const { api } = makeWindowFixture();
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const node = Object.values(tree.nodes).find(isTab);
		if (!node) throw new Error("missing tab node");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "docs",
		});
		await controller.shutdown();

		const storage = gateStorage(api);
		const windowGets = gateWindowGets(api);
		controller = controllerFor(api);
		controllers.push(controller);
		const initialization = controller.initialize();
		await storage.wait;
		api.windows.onFocusChanged.emit(1);
		storage.release();
		await windowGets.waitForCalls(1);
		windowGets.release();
		await initialization;

		await vi.waitFor(() => {
			const restored = controller.getState().windows[before.windowKey];
			const tab = Object.values(restored.nodes).find(isTab);
			expect(tab?.tags).toContain("docs");
		});
	});

	it("HI-1: events for multiple windows during initialization keep both trees", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const tab1 = api.addTab({
			windowId: 1,
			title: "One",
			url: "https://one.example/",
		});
		api.addWindow({ id: 2 });
		const tab2 = api.addTab({
			windowId: 2,
			title: "Two",
			url: "https://two.example/",
		});
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const first = await publicState(controller, 1);
		const second = await publicState(controller, 2);
		for (const [state, nativeTab, tag] of [
			[first, tab1, "first"],
			[second, tab2, "second"],
		] as const) {
			const tree = state.state.windows[state.windowKey];
			const node = findTabByTabId(tree, nativeTab.id);
			if (!node) throw new Error("missing tab node");
			const response = await command(controller, "tag:add", {
				windowKey: state.windowKey,
				nodeId: node.id,
				tag,
			});
			expect(response.ok).toBe(true);
		}
		await controller.shutdown();

		const storage = gateStorage(api);
		const windowGets = gateWindowGets(api);
		controller = controllerFor(api);
		controllers.push(controller);
		const initialization = controller.initialize();
		await storage.wait;
		api.tabs.onUpdated.emit(tab1.id, { title: "race" }, {
			windowId: 1,
		} as never);
		api.tabs.onUpdated.emit(tab2.id, { title: "race" }, {
			windowId: 2,
		} as never);
		storage.release();
		await windowGets.waitForCalls(1);
		windowGets.release();
		await initialization;
		await vi.waitFor(() => {
			expect(windowGets.calls()).toBeGreaterThanOrEqual(2);
		});

		await vi.waitFor(() => {
			const state = controller.getState();
			const restoredFirst = Object.values(
				state.windows[first.windowKey].nodes,
			).find(isTab);
			const restoredSecond = Object.values(
				state.windows[second.windowKey].nodes,
			).find(isTab);
			expect(restoredFirst?.tags).toContain("first");
			expect(restoredSecond?.tags).toContain("second");
		});
	});

	it("HI-1: a virtual group and tab tags survive an initialization race", async () => {
		const { api, tab } = makeWindowFixture();
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const node = findTabByTabId(tree, tab.id);
		if (!node) throw new Error("missing tab node");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "docs",
		});
		const created = await command(controller, "group:create", {
			windowKey: before.windowKey,
			parentId: null,
			title: "Virtual",
		});
		if (!created.ok || !created.data) {
			throw new Error(created.ok ? "missing group id" : created.error);
		}
		const groupId = (created.data as { groupId: string }).groupId;
		await command(controller, "node:moveToParent", {
			windowKey: before.windowKey,
			nodeId: node.id,
			parentId: groupId,
		});
		await controller.shutdown();

		const storage = gateStorage(api);
		const windowGets = gateWindowGets(api);
		controller = controllerFor(api);
		controllers.push(controller);
		const initialization = controller.initialize();
		await storage.wait;
		api.tabs.onUpdated.emit(tab.id, { title: "race" }, {
			windowId: 1,
		} as never);
		storage.release();
		await windowGets.waitForCalls(1);
		windowGets.release();
		await initialization;

		await vi.waitFor(() => {
			const restored = controller.getState().windows[before.windowKey];
			const group = Object.values(restored.nodes).find(
				(candidate) =>
					candidate.kind === "group" && candidate.title === "Virtual",
			);
			const restoredTab = Object.values(restored.nodes).find(isTab);
			expect(group).toBeDefined();
			expect(restoredTab?.parentId).toBe(group?.id);
			expect(restoredTab?.tags).toContain("docs");
		});
	});

	it("HI-1: a refresh queued during initialization is applied after startup", async () => {
		const { api } = makeWindowFixture();
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const tree = before.state.windows[before.windowKey];
		const node = Object.values(tree.nodes).find(isTab);
		if (!node) throw new Error("missing tab node");
		await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "docs",
		});
		await controller.shutdown();

		const persisted: string[] = [];
		const originalSet = api.storage.local.set.bind(api.storage.local);
		api.storage.local.set = async (items) => {
			const raw = items["acgrouptree.state.v1"];
			if (typeof raw === "string") persisted.push(raw);
			return originalSet(items);
		};

		const storage = gateStorage(api);
		const windowGets = gateWindowGets(api);
		controller = controllerFor(api);
		controllers.push(controller);
		const initialization = controller.initialize();
		await storage.wait;
		api.tabs.onUpdated.emit(1, { title: "race" }, {
			windowId: 1,
		} as never);
		storage.release();
		await windowGets.waitForCalls(1);
		windowGets.release();
		await initialization;

		expect(persisted.some((value) => value.includes("docs"))).toBe(true);
		await vi.waitFor(() => {
			expect(windowGets.calls()).toBeGreaterThan(1);
			const restored = controller.getState().windows[before.windowKey];
			const restoredTab = Object.values(restored.nodes).find(isTab);
			expect(restoredTab?.tags).toContain("docs");
		});
	});

	it("HI-1: a window created after windows.getAll keeps its persisted tree", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const firstTab = api.addTab({
			windowId: 1,
			title: "First",
			url: "https://first.example/",
		});
		api.addWindow({ id: 2 });
		const secondTab = api.addTab({
			windowId: 2,
			title: "Second",
			url: "https://second.example/",
		});
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const first = await publicState(controller, 1);
		const second = await publicState(controller, 2);
		for (const [state, nativeTab, tag] of [
			[first, firstTab, "one"],
			[second, secondTab, "two"],
		] as const) {
			const tree = state.state.windows[state.windowKey];
			const node = findTabByTabId(tree, nativeTab.id);
			if (!node) throw new Error("missing tab node");
			expect(
				(
					await command(controller, "tag:add", {
						windowKey: state.windowKey,
						nodeId: node.id,
						tag,
					})
				).ok,
			).toBe(true);
		}
		await controller.shutdown();

		api.removeWindow(2);
		const originalGetAll = api.windows.getAll.bind(api.windows);
		api.windows.getAll = async () =>
			(await originalGetAll()).filter((window) => window.id !== 2);

		const storage = gateStorage(api);
		const windowGets = gateWindowGets(api, 2);
		controller = controllerFor(api);
		controllers.push(controller);
		const initialization = controller.initialize();
		try {
			await storage.wait;
			api.addWindow({ id: 2 });
			storage.release();
			await initialization;
			await windowGets.waitForCalls(1);
			windowGets.release();

			await vi.waitFor(() => {
				const restored =
					controller.getState().windows[second.windowKey];
				if (!restored) {
					throw new Error("persisted window tree was dropped");
				}
				const restoredTab = Object.values(restored.nodes).find(isTab);
				expect(restoredTab?.tags).toContain("two");
			});
		} finally {
			windowGets.release();
		}
	});

	it("HI-1: a window scheduled during the getAll snapshot keeps its persisted tree", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addTab({
			windowId: 1,
			title: "First",
			url: "https://first.example/",
		});
		api.addWindow({ id: 2 });
		const secondTab = api.addTab({
			windowId: 2,
			title: "Second",
			url: "https://second.example/",
		});
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const second = await publicState(controller, 2);
		const secondTree = second.state.windows[second.windowKey];
		const secondNode = findTabByTabId(secondTree, secondTab.id);
		if (!secondNode) throw new Error("missing tab node");
		expect(
			(
				await command(controller, "tag:add", {
					windowKey: second.windowKey,
					nodeId: secondNode.id,
					tag: "two",
				})
			).ok,
		).toBe(true);
		await controller.shutdown();

		api.removeWindow(2);
		const originalGetAll = api.windows.getAll.bind(api.windows);
		let created = false;
		api.windows.getAll = async () => {
			if (!created) {
				created = true;
				api.addWindow({ id: 2 });
			}
			return (await originalGetAll()).filter((window) => window.id !== 2);
		};

		const storage = gateStorage(api);
		const windowGets = gateWindowGets(api, 2);
		controller = controllerFor(api);
		controllers.push(controller);
		const initialization = controller.initialize();
		try {
			await storage.wait;
			storage.release();
			await initialization;

			const restored = controller.getState().windows[second.windowKey];
			if (!restored) throw new Error("persisted window tree was dropped");
			const restoredTab = Object.values(restored.nodes).find(isTab);
			expect(restoredTab?.tags).toContain("two");
		} finally {
			windowGets.release();
		}
	});

	it("HI-1: a persisted window created and closed during startup is removed", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		api.addTab({
			windowId: 1,
			title: "First",
			url: "https://first.example/",
		});
		api.addWindow({ id: 2 });
		const secondTab = api.addTab({
			windowId: 2,
			title: "Second",
			url: "https://second.example/",
		});
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const second = await publicState(controller, 2);
		const secondTree = second.state.windows[second.windowKey];
		const secondNode = findTabByTabId(secondTree, secondTab.id);
		if (!secondNode) throw new Error("missing tab node");
		expect(
			(
				await command(controller, "tag:add", {
					windowKey: second.windowKey,
					nodeId: secondNode.id,
					tag: "two",
				})
			).ok,
		).toBe(true);
		await controller.shutdown();

		api.removeWindow(2);
		const originalGetAll = api.windows.getAll.bind(api.windows);
		let getAllCalls = 0;
		api.windows.getAll = async () => {
			getAllCalls += 1;
			if (getAllCalls === 1) {
				api.addWindow({ id: 2 });
			}
			if (getAllCalls === 2) {
				api.removeWindow(2);
			}
			return (await originalGetAll()).filter((window) => window.id !== 2);
		};

		const storage = gateStorage(api);
		controller = controllerFor(api);
		controllers.push(controller);
		const initialization = controller.initialize();
		await storage.wait;
		storage.release();
		await initialization;

		expect(controller.getState().windows[second.windowKey]).toBeUndefined();
		const stored = await api.storage.local.get("acgrouptree.state.v1");
		const saved = JSON.parse(String(stored["acgrouptree.state.v1"])) as {
			windows: Record<string, { windowId: number }>;
		};
		expect(
			Object.values(saved.windows).some((tree) => tree.windowId === 2),
		).toBe(false);
	});

	it("HI-1: initialization registers each listener once", async () => {
		const { api } = makeWindowFixture();
		let tabListenerAdds = 0;
		const originalTabAdd = api.tabs.onUpdated.addListener.bind(
			api.tabs.onUpdated,
		);
		api.tabs.onUpdated.addListener = (listener) => {
			tabListenerAdds += 1;
			originalTabAdd(listener);
		};
		let windowListenerAdds = 0;
		const originalWindowAdd = api.windows.onCreated.addListener.bind(
			api.windows.onCreated,
		);
		api.windows.onCreated.addListener = (listener) => {
			windowListenerAdds += 1;
			originalWindowAdd(listener);
		};
		const controller = controllerFor(api);
		controllers.push(controller);

		await Promise.all([controller.initialize(), controller.initialize()]);
		await controller.initialize();

		expect(tabListenerAdds).toBe(1);
		expect(windowListenerAdds).toBe(1);
	});

	it("HI-1: listeners stay active after initialization", async () => {
		const { api, tab } = makeWindowFixture();
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		let windowGets = 0;
		const originalGet = api.windows.get.bind(api.windows);
		api.windows.get = async (windowId) => {
			windowGets += 1;
			return originalGet(windowId);
		};
		api.tabs.onUpdated.emit(tab.id, { title: "after startup" }, {
			windowId: 1,
		} as never);

		await vi.waitFor(() => {
			expect(windowGets).toBeGreaterThan(0);
		});
	});

	it("HI-3: a failed initialize is retried by the next command", async () => {
		const { api } = makeWindowFixture();
		const originalGet = api.storage.local.get.bind(api.storage.local);
		let attempts = 0;
		api.storage.local.get = async (keys) => {
			attempts += 1;
			if (attempts === 1) throw new Error("transient storage failure");
			return originalGet(keys);
		};
		const controller = controllerFor(api);
		controllers.push(controller);

		await expect(controller.initialize()).rejects.toThrow(
			"transient storage failure",
		);
		const response = await command(controller, "state:get", {
			windowId: 1,
		});
		expect(response.ok).toBe(true);
	});

	it("HI-3: initialize succeeds after a transient load failure", async () => {
		const { api } = makeWindowFixture();
		const attempts = failStorageGets(api, 1, "transient storage failure");
		const controller = controllerFor(api);
		controllers.push(controller);

		await expect(controller.initialize()).rejects.toThrow(
			"transient storage failure",
		);
		await expect(controller.initialize()).resolves.toBeUndefined();
		expect(attempts()).toBe(2);
	});

	it("HI-3: concurrent initialize calls share one attempt", async () => {
		const { api } = makeWindowFixture();
		const originalGet = api.storage.local.get.bind(api.storage.local);
		let storageCalls = 0;
		let started!: () => void;
		const startedPromise = new Promise<void>((resolve) => {
			started = resolve;
		});
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		api.storage.local.get = async (keys) => {
			if (!isStateStorageGet(keys)) return originalGet(keys);
			storageCalls += 1;
			if (storageCalls === 1) {
				started();
				await gate;
			}
			return originalGet(keys);
		};
		const controller = controllerFor(api);
		controllers.push(controller);

		const first = controller.initialize();
		const second = controller.initialize();
		await startedPromise;
		release();

		await expect(Promise.all([first, second])).resolves.toEqual([
			undefined,
			undefined,
		]);
		expect(storageCalls).toBe(1);
	});

	it("HI-3: a failed retry can itself be retried", async () => {
		const { api } = makeWindowFixture();
		const attempts = failStorageGets(api, 2);
		const controller = controllerFor(api);
		controllers.push(controller);

		await expect(controller.initialize()).rejects.toThrow(
			"storage failure",
		);
		await expect(controller.initialize()).rejects.toThrow(
			"storage failure",
		);
		await expect(controller.initialize()).resolves.toBeUndefined();
		expect(attempts()).toBe(3);
	});

	it("HI-3: handleMessage sends an error response when initialization fails", async () => {
		const { api } = makeWindowFixture();
		failStorageGets(api, 2, "initialize failed");
		const controller = controllerFor(api);
		controllers.push(controller);
		const message = {
			type: "acgrouptree:command",
			command: "state:get",
			args: { windowId: 1 },
		};
		await expect(controller.initialize()).rejects.toThrow(
			"initialize failed",
		);

		const failed = await api.dispatchMessage(message);
		expect(failed.handled).toBe(true);
		expect(failed.response).toMatchObject({
			ok: false,
			error: "initialize failed",
		});

		const retried = await api.dispatchMessage(message);
		expect(retried.handled).toBe(true);
		expect(retried.response).toMatchObject({ ok: true });
	});

	it("HI-3: retries do not duplicate event listeners", async () => {
		const { api } = makeWindowFixture();
		failStorageGets(api, 1);
		const controller = controllerFor(api);
		controllers.push(controller);
		expect(api.windows.onCreated.count).toBe(0);
		expect(api.messageListenerCount).toBe(0);

		await expect(controller.initialize()).rejects.toThrow(
			"storage failure",
		);
		await expect(controller.initialize()).resolves.toBeUndefined();

		expect(api.windows.onCreated.count).toBe(1);
		expect(api.messageListenerCount).toBe(1);
	});

	it("HI-3: a failed initialization does not leak an unhandled rejection", async () => {
		const { api } = makeWindowFixture();
		failStorageGets(api, 2, "initialize failed");
		const controller = controllerFor(api);
		controllers.push(controller);
		await expect(controller.initialize()).rejects.toThrow(
			"initialize failed",
		);
		const unhandled: unknown[] = [];
		const onUnhandled = (reason: unknown): void => {
			unhandled.push(reason);
		};
		process.on("unhandledRejection", onUnhandled);
		try {
			const result = await api.dispatchMessage({
				type: "acgrouptree:command",
				command: "state:get",
				args: { windowId: 1 },
			});
			expect(result.response).toMatchObject({ ok: false });
			await new Promise((resolve) => setTimeout(resolve, 10));
		} finally {
			process.off("unhandledRejection", onUnhandled);
		}
		expect(unhandled).toHaveLength(0);
	});

	it("HI-4a: native grey groups are normalized to the internal gray color", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const group = api.addGroup({
			windowId: 1,
			title: "Grey",
			color: "grey",
		});
		const tab = api.addTab({ windowId: 1 });
		api.assignTabToGroup(tab.id, group.id);

		const snapshot = await takeNativeSnapshot(api, 1);

		expect(snapshot.groups[0]?.color).toBe("gray");
	});

	it("HI-4b: internal gray groups are written to native as grey", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const tab = api.addTab({ windowId: 1 });
		const snapshot = await takeNativeSnapshot(api, 1);
		let tree = hydrateTreeFromNative("w1", snapshot).tree;
		const created = createGroup(tree, {
			id: "g1",
			title: "Gray",
			color: "gray",
		});
		tree = created.tree;
		const tabNode = findTabByTabId(tree, tab.id);
		if (!tabNode) throw new Error("missing tab");
		tree = moveNodeToParent(tree, tabNode.id, "g1", 0);

		const updates: Array<{ color?: unknown }> = [];
		const originalUpdate = api.tabGroups.update;
		api.tabGroups.update = async (groupId, props) => {
			updates.push(props);
			return originalUpdate(groupId, props);
		};

		await syncWindowToNative(api, tree, 1, {
			syncNativeTitles: true,
			syncNativeCollapse: true,
		});

		expect(updates.some((props) => props.color === "grey")).toBe(true);
	});

	it("HI-4c: color changes survive refresh when native sync is off", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const nativeGroup = api.addGroup({
			windowId: 1,
			title: "Work",
			color: "blue",
		});
		const tab = api.addTab({ windowId: 1 });
		api.assignTabToGroup(tab.id, nativeGroup.id);
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		const before = await publicState(controller);
		const group = Object.values(
			before.state.windows[before.windowKey].nodes,
		).find((node) => node.kind === "group");
		if (!group) throw new Error("missing group");

		const settings = structuredClone(before.state.settings);
		settings.behavior.syncNativeGroups = false;
		const updated = await command(controller, "settings:update", {
			settings,
		});
		expect(updated.ok).toBe(true);
		const colored = await command(controller, "group:color", {
			windowKey: before.windowKey,
			groupId: group.id,
			color: "red",
		});
		expect(colored.ok).toBe(true);

		await controller.refreshWindow(1);
		const after = await publicState(controller);

		expect(
			after.state.windows[after.windowKey].nodes[group.id],
		).toMatchObject({
			color: "red",
		});
	});

	it("HI-4: other native colors are preserved on read and write", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const nativeGroupRef = api.addGroup({
			windowId: 1,
			title: "Colors",
			color: "red",
		});
		const tab = api.addTab({ windowId: 1 });
		api.assignTabToGroup(tab.id, nativeGroupRef.id);

		const initial = await takeNativeSnapshot(api, 1);
		expect(initial.groups[0]?.color).toBe("red");
		let tree = hydrateTreeFromNative("w1", initial).tree;
		const group = Object.values(tree.nodes).find(isGroup);
		if (!group) throw new Error("missing group");
		expect(group.color).toBe("red");

		const updates: Array<{ color?: unknown }> = [];
		const originalUpdate = api.tabGroups.update;
		api.tabGroups.update = async (groupId, props) => {
			updates.push(props);
			return originalUpdate(groupId, props);
		};

		tree = setGroupColor(tree, group.id, "green");
		await syncWindowToNative(api, tree, 1, {
			syncNativeTitles: true,
			syncNativeCollapse: true,
		});

		expect(updates.some((props) => props.color === "green")).toBe(true);
		expect((await api.tabGroups.get(nativeGroupRef.id)).color).toBe(
			"green",
		);
	});

	it("HI-4: native grey round-trips as gray without resending the color", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const nativeGroupRef = api.addGroup({
			windowId: 1,
			title: "Grey",
			color: "grey",
		});
		const tab = api.addTab({ windowId: 1 });
		api.assignTabToGroup(tab.id, nativeGroupRef.id);

		const native = await takeNativeSnapshot(api, 1);
		expect(native.groups[0]?.color).toBe("gray");
		const tree = hydrateTreeFromNative("w1", native).tree;

		const updates: Array<{ color?: unknown }> = [];
		const originalUpdate = api.tabGroups.update;
		api.tabGroups.update = async (groupId, props) => {
			updates.push(props);
			return originalUpdate(groupId, props);
		};

		await syncWindowToNative(api, tree, 1, {
			syncNativeTitles: true,
			syncNativeCollapse: true,
		});

		expect(updates.some((props) => props.color !== undefined)).toBe(false);
		expect((await api.tabGroups.get(nativeGroupRef.id)).color).toBe("grey");
	});

	it("HI-4: changing an existing native group to gray writes grey", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const nativeGroupRef = api.addGroup({
			windowId: 1,
			title: "Recolor",
			color: "blue",
		});
		const tab = api.addTab({ windowId: 1 });
		api.assignTabToGroup(tab.id, nativeGroupRef.id);

		const native = await takeNativeSnapshot(api, 1);
		let tree = hydrateTreeFromNative("w1", native).tree;
		const group = Object.values(tree.nodes).find(isGroup);
		if (!group) throw new Error("missing group");
		tree = setGroupColor(tree, group.id, "gray");

		const updates: Array<{ color?: unknown }> = [];
		const originalUpdate = api.tabGroups.update;
		api.tabGroups.update = async (groupId, props) => {
			updates.push(props);
			return originalUpdate(groupId, props);
		};

		await syncWindowToNative(api, tree, 1, {
			syncNativeTitles: true,
			syncNativeCollapse: true,
		});

		expect(updates.some((props) => props.color === "grey")).toBe(true);
		expect((await api.tabGroups.get(nativeGroupRef.id)).color).toBe("grey");
		expect((await takeNativeSnapshot(api, 1)).groups[0]?.color).toBe(
			"gray",
		);
	});

	it("HI-4: native color changes still apply when native sync is on", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const nativeGroupRef = api.addGroup({
			windowId: 1,
			title: "Work",
			color: "blue",
		});
		const tab = api.addTab({ windowId: 1 });
		api.assignTabToGroup(tab.id, nativeGroupRef.id);
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		const before = await publicState(controller);
		const group = Object.values(
			before.state.windows[before.windowKey].nodes,
		).find(isGroup);
		if (!group) throw new Error("missing group");
		expect(group.color).toBe("blue");

		await api.tabGroups.update(nativeGroupRef.id, { color: "grey" });
		await controller.refreshWindow(1);
		const after = await publicState(controller);

		expect(
			after.state.windows[after.windowKey].nodes[group.id],
		).toMatchObject({ color: "gray" });
	});

	it("HI-4: a color chosen while sync is off still syncs after it is re-enabled", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const nativeGroupRef = api.addGroup({
			windowId: 1,
			title: "Work",
			color: "blue",
		});
		const tab = api.addTab({ windowId: 1 });
		api.assignTabToGroup(tab.id, nativeGroupRef.id);
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		const before = await publicState(controller);
		const group = Object.values(
			before.state.windows[before.windowKey].nodes,
		).find(isGroup);
		if (!group) throw new Error("missing group");

		const disabled = structuredClone(before.state.settings);
		disabled.behavior.syncNativeGroups = false;
		expect(
			(
				await command(controller, "settings:update", {
					settings: disabled,
				})
			).ok,
		).toBe(true);
		expect(
			(
				await command(controller, "group:color", {
					windowKey: before.windowKey,
					groupId: group.id,
					color: "red",
				})
			).ok,
		).toBe(true);

		const enabled = structuredClone(disabled);
		enabled.behavior.syncNativeGroups = true;
		expect(
			(
				await command(controller, "settings:update", {
					settings: enabled,
				})
			).ok,
		).toBe(true);
		await controller.refreshWindow(1);
		const after = await publicState(controller);

		expect(
			after.state.windows[after.windowKey].nodes[group.id],
		).toMatchObject({ color: "red" });
		expect((await takeNativeSnapshot(api, 1)).groups[0]?.color).toBe("red");
	});

	it("HI-4: virtual and detached groups keep their color during reconcile", () => {
		const native = snapshot(
			[nativeTab(1, { index: 0, groupId: 10 })],
			[nativeGroup(10, { title: "Native", color: "blue" })],
		);
		let tree = hydrateTreeFromNative("w1", native).tree;
		const virtual = createGroup(tree, {
			id: "g-virtual",
			title: "Virtual",
			color: "red",
		});
		tree = virtual.tree;
		touchNode(tree, "g-virtual", (node) =>
			isGroup(node) ? { ...node, detached: true } : node,
		);

		const result = reconcileTree(
			tree,
			snapshot(
				[nativeTab(1, { index: 0, groupId: 10 })],
				[nativeGroup(10, { title: "Native", color: "green" })],
			),
			DEFAULT_RECONCILE_OPTIONS,
		);

		expect(result.tree.nodes["g-virtual"]).toMatchObject({
			color: "red",
			detached: true,
		});
	});

	it("HI-4: an unrecognized native color falls back to blue", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		api.addGroup({ windowId: 1, title: "Odd", color: "magenta" });

		const native = await takeNativeSnapshot(api, 1);
		expect(native.groups[0]?.color).toBe("blue");
		const tree = hydrateTreeFromNative("w1", native).tree;
		expect(Object.values(tree.nodes).find(isGroup)?.color).toBe("blue");
	});

	it("ME-10: search:close finds the existing search tab after a restart", async () => {
		const { api } = makeWindowFixture();
		let controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		await command(controller, "search:open");
		const searchUrl = api.runtime.getURL("search.html");
		const searchTab = (await api.tabs.query({})).find(
			(tab) => tab.url === searchUrl,
		);
		if (!searchTab) throw new Error("missing search tab");
		await controller.shutdown();

		controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		await command(controller, "search:close");

		const remaining = (await api.tabs.query({})).find(
			(tab) => tab.url === searchUrl,
		);
		expect(remaining).toBeUndefined();
	});

	it("LO-3: closing a tab writes a recovery tombstone", async () => {
		const { api } = makeWindowFixture();
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const node = Object.values(
			before.state.windows[before.windowKey].nodes,
		).find(isTab);
		if (!node) throw new Error("missing tab node");

		await command(controller, "tab:close", {
			windowKey: before.windowKey,
			nodeId: node.id,
		});
		const after = await publicState(controller);

		expect(Object.keys(after.state.tombstones)).toHaveLength(1);
	});

	it("LO-8: creating a private group does not create or update native groups", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true, incognito: true });
		const tab = api.addTab({
			windowId: 1,
			title: "Private",
			url: "https://private.example/",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const groupSpy = vi.spyOn(api.tabs, "group");
		const ungroupSpy = vi.spyOn(api.tabs, "ungroup");
		const tabMoveSpy = vi.spyOn(api.tabs, "move");
		const groupUpdateSpy = vi.spyOn(api.tabGroups, "update");
		const groupMoveSpy = vi.spyOn(api.tabGroups, "move");
		const before = await publicState(controller);
		const node = findTabByTabId(
			before.state.windows[before.windowKey],
			tab.id,
		);
		if (!node) throw new Error("missing private tab node");

		const created = await command(controller, "group:create", {
			windowKey: before.windowKey,
			tabIds: [node.id],
			title: "Private group",
		});
		expect(created.ok).toBe(true);

		const nativeGroups = await api.tabGroups.query({ windowId: 1 });
		expect(nativeGroups).toHaveLength(0);
		expect(groupSpy).not.toHaveBeenCalled();
		expect(ungroupSpy).not.toHaveBeenCalled();
		expect(tabMoveSpy).not.toHaveBeenCalled();
		expect(groupUpdateSpy).not.toHaveBeenCalled();
		expect(groupMoveSpy).not.toHaveBeenCalled();

		const after = await publicState(controller);
		const group = Object.values(
			after.state.windows[after.windowKey].nodes,
		).find(
			(candidate) =>
				isGroup(candidate) && candidate.title === "Private group",
		);
		if (!group || !isGroup(group)) throw new Error("missing private group");
		expect(group.nativeGroupId).toBeNull();
	});

	it("LO-8: private groups and tags still work without native projection", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true, incognito: true });
		const tab = api.addTab({
			windowId: 1,
			title: "Private",
			url: "https://private.example/",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const node = findTabByTabId(
			before.state.windows[before.windowKey],
			tab.id,
		);
		if (!node) throw new Error("missing private tab node");

		const created = await command(controller, "group:create", {
			windowKey: before.windowKey,
			tabIds: [node.id],
			title: "Private group",
		});
		if (!created.ok || !created.data) {
			throw new Error("private group creation failed");
		}
		const groupId = (created.data as { groupId: string }).groupId;
		const renamed = await command(controller, "group:rename", {
			windowKey: before.windowKey,
			groupId,
			title: "Secret folder",
		});
		expect(renamed.ok).toBe(true);
		const groupTag = await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: groupId,
			tag: "secret",
		});
		expect(groupTag.ok).toBe(true);
		const tabTag = await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "hidden",
		});
		expect(tabTag.ok).toBe(true);

		const after = await publicState(controller);
		const tree = after.state.windows[after.windowKey];
		const group = tree.nodes[groupId];
		if (!group || !isGroup(group)) throw new Error("missing private group");
		expect(group.title).toBe("Secret folder");
		expect(group.tags).toContain("secret");
		expect(group.nativeGroupId).toBeNull();
		const tabNode = tree.nodes[node.id];
		if (!tabNode || !isTab(tabNode)) throw new Error("missing private tab");
		expect(tabNode.tags).toContain("hidden");

		const matches = await searchIds(controller, after.windowKey, "@secret");
		expect(matches).toContain(groupId);
		expect(await api.tabGroups.query({ windowId: 1 })).toHaveLength(0);
	});

	it("LO-8: repeated private refreshes and sync toggles do not project", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true, incognito: true });
		const tab = api.addTab({
			windowId: 1,
			title: "Private",
			url: "https://private.example/",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const node = findTabByTabId(
			before.state.windows[before.windowKey],
			tab.id,
		);
		if (!node) throw new Error("missing private tab node");
		const created = await command(controller, "group:create", {
			windowKey: before.windowKey,
			tabIds: [node.id],
			title: "Private group",
		});
		expect(created.ok).toBe(true);

		const groupSpy = vi.spyOn(api.tabs, "group");
		const tabMoveSpy = vi.spyOn(api.tabs, "move");
		const groupUpdateSpy = vi.spyOn(api.tabGroups, "update");
		const groupMoveSpy = vi.spyOn(api.tabGroups, "move");
		const settings = (await publicState(controller)).state.settings;

		await controller.refreshWindow(1, { broadcast: false });
		await controller.refreshWindow(1, { broadcast: false });
		await command(controller, "settings:update", {
			settings: {
				...settings,
				behavior: { ...settings.behavior, syncNativeGroups: false },
			},
		});
		await command(controller, "settings:update", {
			settings: {
				...settings,
				behavior: { ...settings.behavior, syncNativeGroups: true },
			},
		});
		await controller.refreshWindow(1, { broadcast: false });

		expect(groupSpy).not.toHaveBeenCalled();
		expect(tabMoveSpy).not.toHaveBeenCalled();
		expect(groupUpdateSpy).not.toHaveBeenCalled();
		expect(groupMoveSpy).not.toHaveBeenCalled();
		expect(await api.tabGroups.query({ windowId: 1 })).toHaveLength(0);
	});

	it("LO-8: a normal window still projects while a private window is open", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const normalTab = api.addTab({
			windowId: 1,
			title: "Normal",
			url: "https://normal.example/",
		});
		api.addWindow({ id: 2, incognito: true });
		const privateTab = api.addTab({
			windowId: 2,
			title: "Private",
			url: "https://private.example/",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const normalState = await publicState(controller, 1);
		const privateState = await publicState(controller, 2);

		const normalNode = findTabByTabId(
			normalState.state.windows[normalState.windowKey],
			normalTab.id,
		);
		const privateNode = findTabByTabId(
			privateState.state.windows[privateState.windowKey],
			privateTab.id,
		);
		if (!normalNode || !privateNode) throw new Error("missing tab nodes");

		const normalCreated = await command(controller, "group:create", {
			windowKey: normalState.windowKey,
			tabIds: [normalNode.id],
			title: "Normal group",
		});
		expect(normalCreated.ok).toBe(true);
		const privateCreated = await command(controller, "group:create", {
			windowKey: privateState.windowKey,
			tabIds: [privateNode.id],
			title: "Private group",
		});
		expect(privateCreated.ok).toBe(true);

		const normalGroups = await api.tabGroups.query({ windowId: 1 });
		expect(normalGroups).toHaveLength(1);
		expect(normalGroups[0]?.title).toBe("Normal group");
		expect(await api.tabGroups.query({ windowId: 2 })).toHaveLength(0);

		const normalAfter = await publicState(controller, 1);
		const normalGroupNode = Object.values(
			normalAfter.state.windows[normalAfter.windowKey].nodes,
		).find(
			(candidate) =>
				isGroup(candidate) && candidate.title === "Normal group",
		);
		if (!normalGroupNode || !isGroup(normalGroupNode)) {
			throw new Error("missing normal group");
		}
		expect(normalGroupNode.nativeGroupId).toBe(normalGroups[0]?.id);
	});

	it("LO-8: private window state is still broadcast and searchable", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true, incognito: true });
		const tab = api.addTab({
			windowId: 1,
			title: "Private",
			url: "https://private.example/",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const node = findTabByTabId(
			before.state.windows[before.windowKey],
			tab.id,
		);
		if (!node) throw new Error("missing private tab node");
		api.sentMessages.length = 0;

		const tagged = await command(controller, "tag:add", {
			windowKey: before.windowKey,
			nodeId: node.id,
			tag: "private-tag",
		});
		expect(tagged.ok).toBe(true);

		const broadcasts = api.sentMessages.filter(
			(
				message,
			): message is { type: string; publicState: PublicState } => {
				if (!message || typeof message !== "object") return false;
				const candidate = message as {
					type?: unknown;
					publicState?: unknown;
				};
				return (
					candidate.type === "acgrouptree:state" &&
					!!candidate.publicState &&
					typeof candidate.publicState === "object"
				);
			},
		);
		const privateBroadcast = broadcasts.find(
			(message) => message.publicState.windowId === 1,
		);
		expect(privateBroadcast).toBeDefined();
		expect(
			privateBroadcast?.publicState.state.windows[
				privateBroadcast.publicState.windowKey
			]?.isPrivate,
		).toBe(true);

		const matches = await searchIds(
			controller,
			before.windowKey,
			"@private-tag",
		);
		expect(matches).toContain(node.id);
	});

	it("H-2: search prefers the caller window over the last focused window", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const normalTab = api.addTab({
			windowId: 1,
			title: "Normal",
			url: "https://normal.example/",
		});
		api.addWindow({ id: 2, incognito: true });
		const privateTab = api.addTab({
			windowId: 2,
			title: "Private",
			url: "https://private.example/secret",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();

		await publicState(controller, 1);
		await publicState(controller, 2);
		const titles = (response: Awaited<ReturnType<typeof command>>) => {
			if (!response.ok) throw new Error(response.error);
			const data = response.data as SearchCommandResult;
			return data.results.map((result) => result.doc.title);
		};

		const lastFocused = await command(controller, "search", {
			query: "is:tab",
			scope: "window",
		});
		expect(titles(lastFocused)).toContain(normalTab.title);
		expect(titles(lastFocused)).not.toContain(privateTab.title);

		const explicit = await command(controller, "search", {
			query: "is:tab",
			scope: "window",
			windowId: 2,
		});
		if (!explicit.ok) throw new Error(explicit.error);
		expect(explicit.publicState?.windowId).toBe(2);
		expect(titles(explicit)).toContain(privateTab.title);
		expect(titles(explicit)).not.toContain(normalTab.title);

		const fromSender = await controller.handleCommand(
			{
				type: "acgrouptree:command",
				command: "search",
				args: { query: "is:tab", scope: "window" },
			},
			{ tab: { windowId: 2 } },
		);
		if (!fromSender.ok) throw new Error(fromSender.error);
		expect(fromSender.publicState?.windowId).toBe(2);
		expect(titles(fromSender)).toContain(privateTab.title);
		expect(titles(fromSender)).not.toContain(normalTab.title);
	});

	it("ME-15: native drag order inside a mixed nested group is preserved", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const nativeGroup = api.addGroup({
			windowId: 1,
			title: "Mixed",
			color: "blue",
		});
		const first = api.addTab({ windowId: 1, title: "One" });
		const direct = api.addTab({ windowId: 1, title: "Direct" });
		const second = api.addTab({ windowId: 1, title: "Two" });
		api.assignTabToGroup(first.id, nativeGroup.id);
		api.assignTabToGroup(direct.id, nativeGroup.id);
		api.assignTabToGroup(second.id, nativeGroup.id);
		const snapshot = await takeNativeSnapshot(api, 1);
		let tree = hydrateTreeFromNative("w1", snapshot).tree;
		const nativeTop = Object.values(tree.nodes).find(
			(node) =>
				node.kind === "group" && node.nativeGroupId === nativeGroup.id,
		);
		if (!nativeTop) throw new Error("missing hydrated native group");
		const nested = createGroup(tree, {
			id: "g2",
			title: "Nested",
			parentId: nativeTop.id,
		});
		tree = nested.tree;
		const firstNode = findTabByTabId(tree, first.id);
		const secondNode = findTabByTabId(tree, second.id);
		if (!firstNode || !secondNode) throw new Error("missing tabs");
		tree = moveNodeToParent(tree, firstNode.id, "g2", 0);
		tree = moveNodeToParent(tree, secondNode.id, "g2", 1);

		await syncWindowToNative(api, tree, 1, {
			syncNativeTitles: true,
			syncNativeCollapse: true,
		});

		const tabs = await api.tabs.query({ windowId: 1 });
		expect(tabs.map((tab) => tab.id)).toEqual([
			first.id,
			direct.id,
			second.id,
		]);
	});

	it("ME-15: an AC move around a nested group reaches native order", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const nativeGroup = api.addGroup({
			windowId: 1,
			title: "Mixed",
			color: "blue",
		});
		const first = api.addTab({ windowId: 1, title: "One" });
		const direct = api.addTab({ windowId: 1, title: "Direct" });
		const second = api.addTab({ windowId: 1, title: "Two" });
		api.assignTabToGroup(first.id, nativeGroup.id);
		api.assignTabToGroup(direct.id, nativeGroup.id);
		api.assignTabToGroup(second.id, nativeGroup.id);
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const state = await publicState(controller);
		const tree = state.state.windows[state.windowKey];
		const nativeTop = Object.values(tree.nodes).find(
			(node) =>
				node.kind === "group" && node.nativeGroupId === nativeGroup.id,
		);
		if (!nativeTop) throw new Error("missing hydrated native group");
		const firstNode = findTabByTabId(tree, first.id);
		const directNode = findTabByTabId(tree, direct.id);
		const secondNode = findTabByTabId(tree, second.id);
		if (!firstNode || !directNode || !secondNode) {
			throw new Error("missing tabs");
		}

		const created = await command(controller, "group:create", {
			windowKey: state.windowKey,
			parentId: nativeTop.id,
			title: "Nested",
		});
		if (!created.ok || !created.data) {
			throw new Error(created.ok ? "missing group id" : created.error);
		}
		const nestedId = (created.data as { groupId: string }).groupId;
		await command(controller, "node:moveToParent", {
			windowKey: state.windowKey,
			nodeId: firstNode.id,
			parentId: nestedId,
		});
		await command(controller, "node:moveToParent", {
			windowKey: state.windowKey,
			nodeId: secondNode.id,
			parentId: nestedId,
		});
		await command(controller, "node:moveToParent", {
			windowKey: state.windowKey,
			nodeId: directNode.id,
			parentId: nativeTop.id,
			index: 0,
		});

		const tabs = await api.tabs.query({ windowId: 1 });
		expect(tabs.map((tab) => tab.id)).toEqual([
			direct.id,
			first.id,
			second.id,
		]);
	});
});

describe("review H-1 native projection serialization", () => {
	it("does not duplicate a group when refresh is parked in tabs.group", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const first = api.addTab({
			windowId: 1,
			title: "One",
			url: "https://example.com/one",
		});
		const second = api.addTab({
			windowId: 1,
			title: "Two",
			url: "https://example.com/two",
		});
		const third = api.addTab({
			windowId: 1,
			title: "Three",
			url: "https://example.com/three",
		});
		const controller = controllerFor(api);
		controllers.push(controller);
		await controller.initialize();
		const before = await publicState(controller);
		const windowKey = before.windowKey;
		const tree = before.state.windows[windowKey];
		const firstNode = findTabByTabId(tree, first.id);
		const secondNode = findTabByTabId(tree, second.id);
		const thirdNode = findTabByTabId(tree, third.id);
		if (!firstNode || !secondNode || !thirdNode) {
			throw new Error("missing tab nodes");
		}

		const originalGroup = api.tabs.group.bind(api.tabs);
		let failNext = true;
		api.tabs.group = async (options) => {
			if (failNext) {
				failNext = false;
				throw new Error("native group refused");
			}
			return originalGroup(options);
		};
		const createdA = await command(controller, "group:create", {
			windowKey,
			tabIds: [firstNode.id, secondNode.id],
			title: "Group A",
		});
		expect(createdA.ok).toBe(true);

		const gate = makeGate();
		let armed = true;
		api.tabs.group = async (options) => {
			if (armed) {
				armed = false;
				gate.signal();
				await gate.promise;
			}
			return originalGroup(options);
		};
		const refresh = controller.refreshWindow(1);
		await gate.started;

		const createdBPromise = command(controller, "group:create", {
			windowKey,
			tabIds: [thirdNode.id],
			title: "Group B",
		});
		// Commands must queue behind the in-flight refresh instead of mutating
		// the same window's native groups concurrently.
		await new Promise((resolve) => setTimeout(resolve, 0));

		gate.release();
		const createdB = await createdBPromise;
		expect(createdB.ok).toBe(true);
		await refresh;
		await controller.refreshWindow(1);
		await controller.refreshWindow(1);
		await controller.flush();

		const nativeGroups = await api.tabGroups.query({ windowId: 1 });
		const titles = nativeGroups.map((group) => group.title);
		expect(titles.filter((title) => title === "Group A")).toHaveLength(1);
		expect(titles.filter((title) => title === "Group B")).toHaveLength(1);

		const after = await publicState(controller);
		const afterTree = after.state.windows[after.windowKey];
		const nativeIds = Object.values(afterTree.nodes)
			.filter(isGroup)
			.map((group) => group.nativeGroupId)
			.filter((id): id is number => id !== null);
		expect(new Set(nativeIds).size).toBe(nativeIds.length);
	});
});
