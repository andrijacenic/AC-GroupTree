import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import { mountOptions } from "@/options";
import type { PublicState } from "@/shared/messages";

type Listener = (...args: any[]) => unknown;

function rawEvent() {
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

function storageArea(values: Map<string, unknown>) {
	return {
		get: async (keys?: unknown) => {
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
			const result: Record<string, unknown> = {};
			if (keys && typeof keys === "object") {
				for (const [key, fallback] of Object.entries(keys)) {
					result[key] = values.has(key) ? values.get(key) : fallback;
				}
			}
			return result;
		},
		set: async (items: Record<string, unknown>) => {
			for (const [key, value] of Object.entries(items)) {
				values.set(key, value);
			}
		},
		remove: async (keys: string | string[]) => {
			for (const key of Array.isArray(keys) ? keys : [keys]) {
				values.delete(key);
			}
		},
		clear: async () => {
			values.clear();
		},
	};
}

function publicState(): PublicState {
	return {
		state: createInitialState(),
		windowKey: "w1",
		windowId: 1,
		activeTabId: null,
	};
}

function installChromium(): {
	sidePanelOpen: ReturnType<typeof vi.fn>;
	tabsCreate: ReturnType<typeof vi.fn>;
} {
	const sidePanelOpen = vi.fn(async () => undefined);
	const tabsCreate = vi.fn(async () => ({
		id: 99,
		windowId: 1,
		index: 0,
		title: "New",
		url: "chrome://extensions/shortcuts",
	}));
	const local = new Map<string, unknown>();
	const session = new Map<string, unknown>();
	const window = { id: 1, focused: true, incognito: false, type: "normal" };
	const rawChrome = {
		runtime: {
			sendMessage: async () => ({ ok: true, publicState: publicState() }),
			onMessage: rawEvent(),
			onSuspend: rawEvent(),
			getURL: (path: string) => `chrome-extension://fake/${path}`,
			openOptionsPage: async () => undefined,
		},
		storage: {
			local: storageArea(local),
			session: storageArea(session),
		},
		windows: {
			getAll: async () => [window],
			get: async () => window,
			getCurrent: async () => window,
			getLastFocused: async () => window,
			update: async () => window,
			onCreated: rawEvent(),
			onRemoved: rawEvent(),
			onFocusChanged: rawEvent(),
		},
		tabs: {
			query: async () => [],
			get: async () => ({
				id: 1,
				windowId: 1,
				index: 0,
				title: "Tab",
				url: "https://example.com/",
			}),
			update: async () => ({
				id: 1,
				windowId: 1,
				index: 0,
				title: "Tab",
				url: "https://example.com/",
			}),
			move: async () => [],
			group: async () => 1,
			ungroup: async () => undefined,
			remove: async () => undefined,
			create: tabsCreate,
			onCreated: rawEvent(),
			onUpdated: rawEvent(),
			onRemoved: rawEvent(),
			onMoved: rawEvent(),
			onActivated: rawEvent(),
			onAttached: rawEvent(),
			onDetached: rawEvent(),
		},
		tabGroups: {
			query: async () => [],
			get: async () => ({
				id: 1,
				windowId: 1,
				title: "",
				color: "blue",
			}),
			update: async () => ({
				id: 1,
				windowId: 1,
				title: "",
				color: "blue",
			}),
			move: async () => ({
				id: 1,
				windowId: 1,
				title: "",
				color: "blue",
			}),
			onCreated: rawEvent(),
			onUpdated: rawEvent(),
			onRemoved: rawEvent(),
			onMoved: rawEvent(),
		},
		sidePanel: {
			open: sidePanelOpen,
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
				{
					name: "search-tabs",
					description: "Search",
					shortcut: "Ctrl+Shift+F",
				},
			],
			onCommand: rawEvent(),
		},
	};
	Object.assign(globalThis, { chrome: rawChrome });
	return { sidePanelOpen, tabsCreate };
}

let disposeOptions: (() => void) | undefined;

afterEach(() => {
	disposeOptions?.();
	disposeOptions = undefined;
	delete (globalThis as { chrome?: unknown }).chrome;
	delete (globalThis as { browser?: unknown }).browser;
});

async function renderChromiumOptions(): Promise<{
	sidePanelOpen: ReturnType<typeof vi.fn>;
	tabsCreate: ReturnType<typeof vi.fn>;
}> {
	const spies = installChromium();
	document.body.innerHTML = '<div id="root"></div>';
	const root = document.getElementById("root");
	if (!root) throw new Error("missing options root");
	disposeOptions = mountOptions(root);
	await vi.waitFor(() => {
		expect(document.body.textContent).toContain("Native tab groups");
	});
	return spies;
}

function buttonNamed(name: string): HTMLButtonElement | undefined {
	return Array.from(document.querySelectorAll("button")).find((button) =>
		new RegExp(name, "i").test(button.textContent ?? ""),
	);
}

describe("options on Chromium", () => {
	it("hides Firefox-only setup and userChrome sections", async () => {
		await renderChromiumOptions();

		expect(document.getElementById("setup")).toBeNull();
		expect(
			document.getElementById("chromium-setup")?.textContent,
		).toContain("Quick start");
		expect(document.body.textContent).toContain("Allow in Incognito");
		expect(document.body.textContent).not.toContain("Firefox userChrome");
		expect(document.body.textContent).toContain(
			"browser side panel and works alongside the native tab strip",
		);
		expect(document.body.textContent).toContain(
			"projected to browser tab groups",
		);
	});

	it("opens the side panel and Chromium shortcut settings", async () => {
		const { sidePanelOpen, tabsCreate } = await renderChromiumOptions();
		const openPanel = buttonNamed("Open panel");
		if (!openPanel) throw new Error("missing Open panel button");
		openPanel.click();
		await vi.waitFor(() => {
			expect(sidePanelOpen).toHaveBeenCalledWith({ windowId: 1 });
		});

		const changeShortcuts = buttonNamed("Change shortcuts");
		if (!changeShortcuts) throw new Error("missing shortcuts button");
		changeShortcuts.click();
		await vi.waitFor(() => {
			expect(tabsCreate).toHaveBeenCalledWith({
				url: "chrome://extensions/shortcuts",
			});
		});
	});
});
