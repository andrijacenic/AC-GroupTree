import { render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { cloneState, createInitialState } from "@/core/persistence";
import type { Settings } from "@/core/types";
import App from "@/sidebar/App";
import ContextMenu from "@/sidebar/components/ContextMenu";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";

interface TestRuntime {
	emit: (next: PublicState) => void;
}

function installRuntime(initial: PublicState): TestRuntime {
	const listeners = new Set<(message: unknown) => void>();
	let current = initial;
	Object.assign(globalThis, {
		browser: {
			runtime: {
				sendMessage: async () => ({ ok: true, publicState: current }),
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
	return {
		emit: (next) => {
			current = next;
			for (const listener of [...listeners]) {
				listener({ type: "acgrouptree:state", publicState: next });
			}
		},
	};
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

async function mountApp(initial: PublicState): Promise<TestRuntime> {
	const runtime = installRuntime(initial);
	render(() => <App />);
	await vi.waitFor(() =>
		expect(document.querySelectorAll(".tn-row").length).toBeGreaterThan(0),
	);
	return runtime;
}

describe("Appearance theme", () => {
	it("keeps the system-following auto theme by default", async () => {
		await mountApp(appearanceFixture());
		expect(document.documentElement).toHaveClass("tn-theme-auto");
		expect(document.documentElement).not.toHaveClass("tn-theme-light");
		expect(document.documentElement).not.toHaveClass("tn-theme-dark");
	});

	it("forces light and dark themes independently of mode", async () => {
		await mountApp(appearanceFixture({ theme: "light", mode: "classic" }));
		expect(document.documentElement).toHaveClass("tn-theme-light");
		expect(root()).toHaveClass("tn-mode-classic");
		expect(document.documentElement).not.toHaveClass("tn-theme-auto");
		expect(document.documentElement).not.toHaveClass("tn-theme-dark");
		expect(root()).not.toHaveClass("tn-theme-light");
	});

	it("forces dark without changing the mode label contract", async () => {
		await mountApp(
			appearanceFixture({
				theme: "dark",
				mode: "custom",
				groupLabelStyle: "dot",
			}),
		);
		expect(document.documentElement).toHaveClass("tn-theme-dark");
		expect(root()).toHaveClass("tn-mode-custom");
		expect(root()).toHaveClass("tn-label-dot");
		expect(document.documentElement).not.toHaveClass("tn-theme-light");
	});

	it("replaces the document theme when the setting changes", async () => {
		const initial = appearanceFixture({ theme: "light" });
		const runtime = await mountApp(initial);
		expect(document.documentElement).toHaveClass("tn-theme-light");

		const nextState = cloneState(initial.state);
		nextState.settings = {
			...nextState.settings,
			appearance: {
				...nextState.settings.appearance,
				theme: "dark",
			},
		};
		runtime.emit({ ...initial, state: nextState });

		await vi.waitFor(() =>
			expect(document.documentElement).toHaveClass("tn-theme-dark"),
		);
		expect(document.documentElement).not.toHaveClass("tn-theme-light");
	});

	it("clears the document theme on unmount", async () => {
		installRuntime(appearanceFixture({ theme: "dark" }));
		const rendered = render(() => <App />);
		await vi.waitFor(() =>
			expect(document.querySelectorAll(".tn-row").length).toBeGreaterThan(
				0,
			),
		);
		expect(document.documentElement).toHaveClass("tn-theme-dark");

		rendered.unmount();
		expect(document.documentElement).not.toHaveClass("tn-theme-dark");
	});

	it("places portaled menus under the themed document root", async () => {
		await mountApp(appearanceFixture({ theme: "dark" }));

		render(() => (
			<ContextMenu
				label="Group actions"
				x={0}
				y={0}
				items={[]}
				onClose={() => undefined}
			/>
		));
		const menu = document.querySelector(".tn-context-menu");
		expect(menu).not.toBeNull();
		expect(menu?.closest(".tn-app")).toBeNull();
		expect(document.documentElement).toContainElement(menu as HTMLElement);
		expect(document.documentElement).toHaveClass("tn-theme-dark");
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
