import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import type { Settings } from "@/core/types";
import App from "@/sidebar/App";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";

function installRuntime(initial: PublicState): void {
	const listeners = new Set<(message: unknown) => void>();
	Object.assign(globalThis, {
		browser: {
			runtime: {
				sendMessage: async () => ({ ok: true, publicState: initial }),
				onMessage: {
					addListener: (listener: (message: unknown) => void) => {
						listeners.add(listener);
					},
					removeListener: (listener: (message: unknown) => void) => {
						listeners.delete(listener);
					},
				},
			},
			windows: {
				getCurrent: async () => ({ id: initial.windowId }),
			},
			sidebarAction: {
				close: async () => undefined,
			},
		},
	});
}

function appearanceFixture(
	appearance: Partial<Settings["appearance"]> = {},
): PublicState {
	let tree = withGroup(emptyTree("w1", 1), {
		id: "g1",
		title: "Work",
		color: "blue",
		tags: ["team"],
	}).tree;
	tree = withTab(tree, {
		id: "t1",
		tabId: 1,
		title: "Inside",
		url: "https://inside.example/",
		parentId: "g1",
	}).tree;
	const state = createInitialState();
	state.windows.w1 = tree;
	state.settings = {
		...state.settings,
		appearance: { ...state.settings.appearance, ...appearance },
	};
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

function root(): HTMLElement {
	const element = document.querySelector<HTMLElement>(".tn-app");
	if (!element) throw new Error("missing app root");
	return element;
}

function groupRow(): HTMLElement {
	const row = document.getElementById("tn-node-g1");
	if (!row) throw new Error("missing group row");
	return row;
}

async function mountApp(initial: PublicState): Promise<void> {
	installRuntime(initial);
	render(() => <App />);
	await vi.waitFor(() =>
		expect(document.querySelectorAll(".tn-row").length).toBeGreaterThan(0),
	);
}

describe("Appearance theme", () => {
	it("keeps the system-following auto theme by default", async () => {
		await mountApp(appearanceFixture());
		expect(root()).toHaveClass("tn-theme-auto");
		expect(root()).not.toHaveClass("tn-theme-light");
		expect(root()).not.toHaveClass("tn-theme-dark");
	});

	it("forces light and dark themes independently of mode", async () => {
		await mountApp(appearanceFixture({ theme: "light", mode: "classic" }));
		expect(root()).toHaveClass("tn-theme-light");
		expect(root()).toHaveClass("tn-mode-classic");
		expect(root()).not.toHaveClass("tn-theme-auto");
		expect(root()).not.toHaveClass("tn-theme-dark");
	});

	it("forces dark without changing the mode label contract", async () => {
		await mountApp(
			appearanceFixture({
				theme: "dark",
				mode: "custom",
				groupLabelStyle: "dot",
			}),
		);
		expect(root()).toHaveClass("tn-theme-dark");
		expect(root()).toHaveClass("tn-mode-custom");
		expect(root()).toHaveClass("tn-label-dot");
		expect(root()).not.toHaveClass("tn-theme-light");
	});
});

describe("Appearance mode", () => {
	it("keeps Nova rows fixed and ignores density", async () => {
		await mountApp(appearanceFixture({ mode: "nova", density: "compact" }));
		expect(root()).toHaveClass("tn-mode-nova");
		expect(root()).not.toHaveClass("tn-density-compact");
		expect(root()).not.toHaveClass("tn-density-spacious");
	});

	it("uses Classic without applying custom density or label style", async () => {
		await mountApp(
			appearanceFixture({
				mode: "classic",
				density: "spacious",
				groupLabelStyle: "folder",
			}),
		);
		expect(root()).toHaveClass("tn-mode-classic");
		expect(root()).not.toHaveClass("tn-density-spacious");
		expect(root()).toHaveClass("tn-label-pill");
		expect(groupRow().querySelector(".tn-group-dot")).not.toBeNull();
		expect(groupRow().querySelector(".tn-group-folder")).toBeNull();
	});

	it("lets Custom apply density", async () => {
		await mountApp(
			appearanceFixture({ mode: "custom", density: "compact" }),
		);
		expect(root()).toHaveClass("tn-mode-custom");
		expect(root()).toHaveClass("tn-density-compact");
		expect(root()).not.toHaveClass("tn-density-spacious");
	});
});

describe("Custom group label style", () => {
	it("renders the pill style with the dot", async () => {
		await mountApp(
			appearanceFixture({
				mode: "custom",
				groupLabelStyle: "pill",
			}),
		);
		expect(root()).toHaveClass("tn-label-pill");
		expect(groupRow().querySelector(".tn-group-dot")).not.toBeNull();
		expect(groupRow().querySelector(".tn-group-folder")).toBeNull();
	});

	it("renders the dot style without the folder icon", async () => {
		await mountApp(
			appearanceFixture({
				mode: "custom",
				groupLabelStyle: "dot",
			}),
		);
		expect(root()).toHaveClass("tn-label-dot");
		expect(groupRow().querySelector(".tn-group-dot")).not.toBeNull();
		expect(groupRow().querySelector(".tn-group-folder")).toBeNull();
		expect(groupRow().querySelector(".tn-group-title")?.textContent).toBe(
			"Work",
		);
		expect(
			groupRow().querySelector(".tn-count")?.getAttribute("aria-label"),
		).toBe("1 tabs");
		expect(groupRow().querySelector(".tn-tag-chip")?.textContent).toBe(
			"team",
		);
		expect(
			groupRow().querySelector(".tn-chevron")?.getAttribute("aria-label"),
		).toBe("Collapse Work");
	});

	it("renders the folder style with the folder icon", async () => {
		await mountApp(
			appearanceFixture({
				mode: "custom",
				groupLabelStyle: "folder",
			}),
		);
		expect(root()).toHaveClass("tn-label-folder");
		expect(groupRow().querySelector(".tn-group-folder")).not.toBeNull();
		expect(groupRow().querySelector(".tn-group-folder svg")).not.toBeNull();
		expect(groupRow().querySelector(".tn-group-dot")).toBeNull();
		expect(groupRow().querySelector(".tn-group-title")?.textContent).toBe(
			"Work",
		);
		expect(
			groupRow().querySelector(".tn-count")?.getAttribute("aria-label"),
		).toBe("1 tabs");
		expect(groupRow().querySelector(".tn-tag-chip")?.textContent).toBe(
			"team",
		);
		expect(
			groupRow().querySelector(".tn-chevron")?.getAttribute("aria-label"),
		).toBe("Collapse Work");
	});
});
