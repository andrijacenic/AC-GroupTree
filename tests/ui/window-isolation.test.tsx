import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { cloneState, createInitialState } from "@/core/persistence";
import type { PublicState } from "@/shared/messages";
import App from "@/sidebar/App";
import { emptyTree, withGroup, withTab } from "../core/helpers";

interface SentMessage {
	type?: string;
	command?: string;
	args?: Record<string, unknown>;
}

interface FakeRuntime {
	sent: SentMessage[];
	emit: (publicState: PublicState) => void;
}

function installRuntime(initial: PublicState): FakeRuntime {
	const listeners = new Set<(message: unknown) => void>();
	const sent: SentMessage[] = [];
	Object.assign(globalThis, {
		browser: {
			runtime: {
				sendMessage: async (message: unknown) => {
					sent.push(message as SentMessage);
					return { ok: true, publicState: initial };
				},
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
		sent,
		emit: (publicState) => {
			for (const listener of [...listeners]) {
				listener({ type: "acgrouptree:state", publicState });
			}
		},
	};
}

function windowOneFixture(): PublicState {
	let tree = withGroup(emptyTree("w1", 1), { id: "g1", title: "Work" }).tree;
	tree = withTab(tree, {
		id: "t0",
		tabId: 1,
		title: "First tab",
		url: "https://first.example/",
		parentId: "g1",
	}).tree;
	const state = createInitialState();
	state.windows.w1 = tree;
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

function foreignNormalFixture(): PublicState {
	const state = createInitialState();
	state.windows.w2 = withTab(emptyTree("w2", 2), {
		id: "t2",
		tabId: 2,
		title: "Other window tab",
		url: "https://other.example/",
	}).tree;
	return {
		state,
		windowKey: "w2",
		windowId: 2,
		activeTabId: 2,
	};
}

function foreignPrivateFixture(): PublicState {
	const state = createInitialState();
	state.windows["private-2"] = {
		...withTab(emptyTree("private-2", 2), {
			id: "t2",
			tabId: 2,
			title: "Secret private tab",
			url: "https://secret.example/",
		}).tree,
		isPrivate: true,
	};
	return {
		state,
		windowKey: "private-2",
		windowId: 2,
		activeTabId: 2,
	};
}

function sameWindowFixture(initial: PublicState): PublicState {
	const nextState = cloneState(initial.state);
	nextState.windows.w1 = withTab(nextState.windows.w1, {
		id: "t3",
		tabId: 3,
		title: "Added later",
		url: "https://added.example/",
	}).tree;
	return { ...initial, state: nextState };
}

function rows(): HTMLElement[] {
	return Array.from(document.querySelectorAll<HTMLElement>(".tn-row"));
}

function rowFor(nodeId: string): HTMLElement {
	const row = document.getElementById(`tn-node-${nodeId}`);
	if (!row) throw new Error(`missing row ${nodeId}`);
	return row;
}

function detailsPanel(): HTMLElement {
	return screen.getByLabelText("Selection details");
}

async function mountApp(initial: PublicState): Promise<FakeRuntime> {
	const runtime = installRuntime(initial);
	render(() => <App />);
	await vi.waitFor(() => expect(rows().length).toBeGreaterThan(0));
	return runtime;
}

function selectTabAndOpenDetails(): void {
	fireEvent.click(rowFor("t0"));
	fireEvent.click(screen.getByLabelText("Toggle tab details"));
	expect(detailsPanel().textContent).toContain("first.example");
}

describe("sidebar window isolation", () => {
	it("ignores another normal window's broadcast and keeps commands on its own window", async () => {
		const runtime = await mountApp(windowOneFixture());
		selectTabAndOpenDetails();
		expect(rows()).toHaveLength(2);

		runtime.emit(foreignNormalFixture());

		expect(rows()).toHaveLength(2);
		expect(document.getElementById("tn-node-t2")).toBeNull();
		expect(screen.queryByText("Other window tab")).toBeNull();
		expect(rowFor("t0").className).toContain("tn-selected");
		expect(detailsPanel().textContent).toContain("first.example");

		fireEvent.click(screen.getByLabelText("Close tab"));

		const close = runtime.sent.find(
			(message) =>
				message.type === "acgrouptree:command" &&
				message.command === "tab:close",
		);
		expect(close?.args).toMatchObject({
			windowKey: "w1",
			nodeId: "t0",
		});
	});

	it("ignores another private window's broadcast and never renders its tabs", async () => {
		const runtime = await mountApp(windowOneFixture());
		selectTabAndOpenDetails();

		runtime.emit(foreignPrivateFixture());

		expect(rows()).toHaveLength(2);
		expect(document.getElementById("tn-node-t2")).toBeNull();
		expect(screen.queryByText("Secret private tab")).toBeNull();
		expect(screen.queryByText("secret.example")).toBeNull();
		expect(rowFor("t0").className).toContain("tn-selected");
		expect(detailsPanel().textContent).toContain("first.example");
		expect(
			document.querySelector(".tn-status-counts")?.textContent,
		).toContain("1 tab");
	});

	it("still applies a broadcast for its own window", async () => {
		const initial = windowOneFixture();
		const runtime = await mountApp(initial);
		selectTabAndOpenDetails();

		runtime.emit(sameWindowFixture(initial));

		await vi.waitFor(() =>
			expect(document.getElementById("tn-node-t3")).not.toBeNull(),
		);
		expect(rows()).toHaveLength(3);
		expect(screen.queryByText("Added later")).not.toBeNull();
		expect(rowFor("t0").className).toContain("tn-selected");
		expect(detailsPanel().textContent).toContain("first.example");
	});
});
