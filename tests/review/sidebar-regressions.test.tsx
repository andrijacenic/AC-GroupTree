import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, vi } from "vitest";
import { cloneState, createInitialState } from "@/core/persistence";
import { cloneWindowTree, deleteNode } from "@/core/tree";
import type { GroupNode, TabNode } from "@/core/types";
import App from "@/sidebar/App";
import Inspector from "@/sidebar/components/Inspector";
import TreeView from "@/sidebar/components/TreeView";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";
import { createFakeApi, createTestStore } from "../ui/fake-api";
import { knownBug } from "./known-bug";

function tabFixture(): PublicState {
	const tree = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Tab",
		url: "https://example.com/tab",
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

function groupFixture(): PublicState {
	const grouped = withGroup(emptyTree("w1", 1), {
		id: "g1",
		title: "Work",
	});
	const tree = withTab(grouped.tree, {
		id: "t0",
		tabId: 1,
		title: "Tab",
		url: "https://example.com/tab",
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

function pickerFixture(): PublicState {
	let tree = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Tab",
		url: "https://example.com/tab",
	}).tree;
	tree = withGroup(tree, { id: "g1", title: "Alpha" }).tree;
	tree = withGroup(tree, { id: "g2", title: "Beta" }).tree;
	tree = withGroup(tree, { id: "g3", title: "Gamma" }).tree;
	const state = createInitialState();
	state.windows.w1 = tree;
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

function collapsedNestedFixture(): PublicState {
	const top = withGroup(emptyTree("w1", 1), { id: "g1", title: "Work" });
	const child = withGroup(top.tree, {
		id: "g2",
		title: "Child",
		parentId: "g1",
		collapsed: true,
	});
	const grandchild = withGroup(child.tree, {
		id: "g3",
		title: "Grandchild",
		parentId: "g2",
		collapsed: true,
	});
	const other = withGroup(grandchild.tree, { id: "g4", title: "Other" });
	const state = createInitialState();
	state.windows.w1 = other.tree;
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: null,
	};
}

function withAllGroupsCollapsed(state: PublicState): PublicState {
	const tree = state.state.windows.w1;
	const nodes = { ...tree.nodes };
	for (const [id, node] of Object.entries(nodes)) {
		if (node.kind === "group") {
			nodes[id] = { ...node, collapsed: true };
		}
	}
	return {
		...state,
		state: {
			...state.state,
			windows: {
				...state.state.windows,
				w1: { ...tree, nodes },
			},
		},
	};
}

function openGroupPickerAt(row: HTMLElement): HTMLElement {
	fireEvent.contextMenu(row, { clientX: 20, clientY: 20 });
	fireEvent.click(screen.getByRole("menuitem", { name: "Add to group" }));
	return screen.getByRole("dialog", { name: "Add tab to group" });
}

function foreignNormalFixture(): PublicState {
	const state = createInitialState();
	state.windows.w2 = withTab(emptyTree("w2", 2), {
		id: "t2",
		tabId: 2,
		title: "Other window",
	}).tree;
	return {
		state,
		windowKey: "w2",
		windowId: 2,
		activeTabId: 2,
	};
}

function foreignPrivateFixture(): PublicState {
	const tree = withTab(emptyTree("private-2", 2), {
		id: "t2",
		tabId: 2,
		title: "Private window",
	}).tree;
	const state = createInitialState();
	state.windows["private-2"] = { ...tree, isPrivate: true };
	return {
		state,
		windowKey: "private-2",
		windowId: 2,
		activeTabId: 2,
	};
}

function visibleThenCollapsedFixture(): {
	expanded: PublicState;
	collapsed: PublicState;
} {
	let tree = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Outside",
	}).tree;
	tree = withGroup(tree, { id: "g1", title: "Group" }).tree;
	tree = withTab(tree, {
		id: "t1",
		tabId: 2,
		title: "Inside",
		parentId: "g1",
	}).tree;
	const state = createInitialState();
	state.windows.w1 = tree;
	const expanded: PublicState = {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
	const collapsedState = cloneState(state);
	const collapsedTree = cloneWindowTree(collapsedState.windows.w1);
	const group = collapsedTree.nodes.g1 as GroupNode;
	collapsedTree.nodes.g1 = { ...group, collapsed: true };
	collapsedState.windows.w1 = collapsedTree;
	return {
		expanded,
		collapsed: { ...expanded, state: collapsedState },
	};
}

function collapsedNavigationFixture(): PublicState {
	let tree = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Outside",
	}).tree;
	tree = withGroup(tree, {
		id: "g1",
		title: "Group",
		collapsed: true,
	}).tree;
	tree = withTab(tree, {
		id: "t1",
		tabId: 2,
		title: "First inside",
		parentId: "g1",
	}).tree;
	tree = withTab(tree, {
		id: "t2",
		tabId: 3,
		title: "Last inside",
		parentId: "g1",
	}).tree;
	tree = withTab(tree, {
		id: "t3",
		tabId: 4,
		title: "After",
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

function nestedCollapsedNavigationFixture(): PublicState {
	let tree = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Outside",
	}).tree;
	tree = withGroup(tree, {
		id: "g1",
		title: "Outer",
		collapsed: true,
	}).tree;
	tree = withGroup(tree, {
		id: "g2",
		title: "Inner",
		collapsed: true,
		parentId: "g1",
	}).tree;
	tree = withTab(tree, {
		id: "t1",
		tabId: 2,
		title: "Deep",
		parentId: "g2",
	}).tree;
	tree = withTab(tree, {
		id: "t2",
		tabId: 3,
		title: "After",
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

function twoTabFixture(activeTabId = 1): PublicState {
	let tree = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "First tab",
		url: "https://first.example",
	}).tree;
	tree = withTab(tree, {
		id: "t1",
		tabId: 2,
		title: "Second tab",
		url: "https://second.example",
	}).tree;
	const state = createInitialState();
	state.windows.w1 = tree;
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId,
	};
}

function collapsedGroupFixture(): PublicState {
	let tree = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Visible",
	}).tree;
	const grouped = withGroup(tree, {
		id: "g1",
		title: "Collapsed",
		collapsed: true,
	});
	tree = withTab(grouped.tree, {
		id: "t1",
		tabId: 2,
		title: "Hidden",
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

function emptyWindowFixture(): PublicState {
	const state = createInitialState();
	state.windows.w1 = emptyTree("w1", 1);
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: null,
	};
}

function installSidebarBrowser(publicState: PublicState): void {
	Object.assign(globalThis, {
		browser: {
			runtime: {
				sendMessage: async () => ({ ok: true, publicState }),
				onMessage: {
					addListener: () => undefined,
					removeListener: () => undefined,
				},
			},
			windows: {
				getCurrent: async () => ({ id: publicState.windowId }),
			},
			sidebarAction: {
				close: async () => undefined,
			},
		},
	});
}

function installCommandBrowser(publicState: PublicState): void {
	const fake = createFakeApi(publicState);
	Object.assign(globalThis, {
		browser: {
			runtime: {
				sendMessage: (message: unknown) => {
					const command = (message as { command: string }).command;
					const args =
						(message as { args?: Record<string, unknown> }).args ??
						{};
					return fake.api.send(
						command as Parameters<typeof fake.api.send>[0],
						args,
					);
				},
				onMessage: {
					addListener: () => undefined,
					removeListener: () => undefined,
				},
			},
			windows: {
				getCurrent: async () => ({ id: publicState.windowId }),
			},
			sidebarAction: {
				close: async () => undefined,
			},
		},
	});
}

async function renderSidebar(
	publicState: PublicState,
	expectedRows: number,
): Promise<HTMLElement> {
	installSidebarBrowser(publicState);
	render(() => <App />);
	await vi.waitFor(() =>
		expect(document.querySelectorAll(".tn-row")).toHaveLength(expectedRows),
	);
	const app = document.querySelector<HTMLElement>(".tn-app");
	if (!app) throw new Error("missing app");
	return app;
}

async function renderCommandSidebar(
	publicState: PublicState,
	expectedRows: number,
): Promise<HTMLElement> {
	installCommandBrowser(publicState);
	render(() => <App />);
	await vi.waitFor(() =>
		expect(document.querySelectorAll(".tn-row")).toHaveLength(expectedRows),
	);
	const app = document.querySelector<HTMLElement>(".tn-app");
	if (!app) throw new Error("missing app");
	return app;
}

function trackScroll(element: HTMLElement): ReturnType<typeof vi.fn> {
	const spy = vi.fn();
	Object.defineProperty(element, "scrollIntoView", {
		configurable: true,
		value: spy,
	});
	return spy;
}

function rowFor(nodeId: string): HTMLElement {
	const row = document.getElementById(`tn-node-${nodeId}`);
	if (!row) throw new Error(`missing row ${nodeId}`);
	return row;
}

function detailsToggle(): HTMLElement {
	return screen.getByLabelText("Toggle tab details");
}

function detailsPanel(): HTMLElement | null {
	return screen.queryByLabelText("Selection details");
}

async function renderApp(initial: PublicState, rowCount: number) {
	installSidebarBrowser(initial);
	render(() => <App />);
	await vi.waitFor(() =>
		expect(document.querySelectorAll(".tn-row").length).toBe(rowCount),
	);
}

describe("issue #6 sidebar regressions", () => {
	knownBug(
		"CR-2: a sidebar ignores broadcasts for another normal window",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				emitState(foreignNormalFixture());

				expect(store.tree()?.windowKey).toBe("w1");
				expect(store.windowId()).toBe(1);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"CR-2: a sidebar ignores broadcasts for a private window",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				emitState(foreignPrivateFixture());

				expect(store.tree()?.windowKey).toBe("w1");
				expect(store.tree()?.isPrivate).toBe(false);
				expect(store.windowId()).toBe(1);
				expect(
					store.publicState()?.state.windows["private-2"],
				).toBeUndefined();
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"CR-2: commands after a foreign broadcast still target the original window",
		async () => {
			const initial = groupFixture();
			const { store, sent, emitState, cleanup } =
				createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.renameGroup("g1", "Renamed");
				emitState(foreignNormalFixture());
				store.renameGroup("g1", "Renamed again");

				const renames = sent.filter(
					(entry) => entry.command === "group:rename",
				);
				expect(renames).toHaveLength(2);
				expect(renames[1]?.args.windowKey).toBe("w1");
				expect(renames[1]?.args.groupId).toBe("g1");
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"CR-2: selection and details survive a foreign broadcast",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				expect(store.detailsOpen()).toBe(true);
				expect(store.selectedId()).toBe("g1");

				emitState(foreignNormalFixture());

				expect(store.selectedId()).toBe("g1");
				expect(store.selectedNode()?.id).toBe("g1");
				expect(store.detailsOpen()).toBe(true);
			} finally {
				cleanup();
			}
		},
	);

	knownBug("CR-2: same-window broadcasts still apply", async () => {
		const initial = groupFixture();
		const { store, emitState, cleanup } = createTestStore(initial);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const nextState = cloneState(initial.state);
			nextState.windows.w1 = withTab(nextState.windows.w1, {
				id: "t3",
				tabId: 3,
				title: "Added in same window",
			}).tree;

			emitState({ ...initial, state: nextState });

			await vi.waitFor(() =>
				expect(store.tree()?.nodes.t3).toBeDefined(),
			);
			expect(store.windowKey()).toBe("w1");
			expect(store.windowId()).toBe(1);
		} finally {
			cleanup();
		}
	});

	knownBug(
		"HI-5: a state broadcast keeps focus on the same row control",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() =>
					expect(store.rows().length).toBeGreaterThan(0),
				);
				render(() => <TreeView store={store} />);
				const chevron =
					document.querySelector<HTMLButtonElement>(".tn-chevron");
				if (!chevron) throw new Error("missing chevron");
				chevron.focus();
				expect(document.activeElement).toBe(chevron);

				emitState({ ...initial, state: cloneState(initial.state) });

				await vi.waitFor(() =>
					expect(document.activeElement).toBe(chevron),
				);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-5: a focused row action survives an identical broadcast",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() =>
					expect(store.rows().length).toBeGreaterThan(0),
				);
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t0");
				const closeButton =
					row?.querySelector<HTMLButtonElement>(".tn-close-tab");
				if (!row || !closeButton) throw new Error("missing row action");
				closeButton.focus();

				emitState({ ...initial, state: cloneState(initial.state) });

				await vi.waitFor(() =>
					expect(document.activeElement).toBe(closeButton),
				);
				expect(document.getElementById("tn-node-t0")).toBe(row);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-5: focus survives a real update to the focused row",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() =>
					expect(store.rows().length).toBeGreaterThan(0),
				);
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-g1");
				const chevron =
					row?.querySelector<HTMLButtonElement>(".tn-chevron");
				if (!row || !chevron) throw new Error("missing group row");
				chevron.focus();

				const nextState = cloneState(initial.state);
				const nextTree = nextState.windows.w1;
				const group = nextTree.nodes.g1 as GroupNode;
				nextTree.nodes.g1 = { ...group, title: "Renamed" };
				emitState({ ...initial, state: nextState });

				await vi.waitFor(() =>
					expect(
						document.querySelector("#tn-node-g1 .tn-group-title")
							?.textContent,
					).toBe("Renamed"),
				);
				expect(document.getElementById("tn-node-g1")).toBe(row);
				expect(document.activeElement).toBe(chevron);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-5: unchanged rows and their controls are reused across a broadcast",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() =>
					expect(store.rows().length).toBeGreaterThan(0),
				);
				render(() => <TreeView store={store} />);
				const groupRow = document.getElementById("tn-node-g1");
				const tabRow = document.getElementById("tn-node-t0");
				const chevron =
					groupRow?.querySelector<HTMLButtonElement>(".tn-chevron");
				if (!groupRow || !tabRow || !chevron)
					throw new Error("missing rows");
				chevron.focus();

				const nextState = cloneState(initial.state);
				nextState.windows.w1 = withTab(nextState.windows.w1, {
					id: "t3",
					tabId: 3,
					title: "Added",
				}).tree;
				emitState({ ...initial, state: nextState });

				await vi.waitFor(() =>
					expect(
						document.getElementById("tn-node-t3"),
					).not.toBeNull(),
				);
				expect(document.getElementById("tn-node-g1")).toBe(groupRow);
				expect(document.getElementById("tn-node-t0")).toBe(tabRow);
				expect(document.querySelector("#tn-node-g1 .tn-chevron")).toBe(
					chevron,
				);
				expect(document.activeElement).toBe(chevron);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-5: focus moves to a neighbouring row when the focused row disappears",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() =>
					expect(store.rows().length).toBeGreaterThan(0),
				);
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t0");
				if (!row) throw new Error("missing tab row");
				row.focus();

				const nextState = cloneState(initial.state);
				nextState.windows.w1 = deleteNode(
					nextState.windows.w1,
					"t0",
					"delete",
				);
				emitState({ ...initial, state: nextState });

				await vi.waitFor(() =>
					expect(document.activeElement?.id).toBe("tn-node-g1"),
				);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-5: focus moves to the following row when a middle row disappears",
		async () => {
			let tree = withTab(emptyTree("w1", 1), {
				id: "t0",
				tabId: 1,
				title: "First",
			}).tree;
			tree = withTab(tree, {
				id: "t1",
				tabId: 2,
				title: "Middle",
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 3,
				title: "Last",
			}).tree;
			const state = createInitialState();
			state.windows.w1 = tree;
			const initial: PublicState = {
				state,
				windowKey: "w1",
				windowId: 1,
				activeTabId: 1,
			};
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.rows().length).toBe(3));
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t1");
				if (!row) throw new Error("missing middle row");
				row.focus();

				const nextState = cloneState(initial.state);
				nextState.windows.w1 = deleteNode(
					nextState.windows.w1,
					"t1",
					"delete",
				);
				emitState({ ...initial, state: nextState });

				await vi.waitFor(() =>
					expect(document.activeElement?.id).toBe("tn-node-t2"),
				);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-5: focus moves to the previous row when the last row disappears",
		async () => {
			let tree = withTab(emptyTree("w1", 1), {
				id: "t0",
				tabId: 1,
				title: "First",
			}).tree;
			tree = withTab(tree, {
				id: "t1",
				tabId: 2,
				title: "Middle",
			}).tree;
			tree = withTab(tree, {
				id: "t2",
				tabId: 3,
				title: "Last",
			}).tree;
			const state = createInitialState();
			state.windows.w1 = tree;
			const initial: PublicState = {
				state,
				windowKey: "w1",
				windowId: 1,
				activeTabId: 1,
			};
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.rows().length).toBe(3));
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t2");
				if (!row) throw new Error("missing last row");
				row.focus();

				const nextState = cloneState(initial.state);
				nextState.windows.w1 = deleteNode(
					nextState.windows.w1,
					"t2",
					"delete",
				);
				emitState({ ...initial, state: nextState });

				await vi.waitFor(() =>
					expect(document.activeElement?.id).toBe("tn-node-t1"),
				);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-5: arrow keys still navigate after a state broadcast",
		async () => {
			const initial = groupFixture();
			let current = initial;
			const listeners = new Set<(message: unknown) => void>();
			const browser = {
				runtime: {
					sendMessage: async () => ({
						ok: true,
						publicState: current,
					}),
					onMessage: {
						addListener: (listener: (message: unknown) => void) => {
							listeners.add(listener);
						},
						removeListener: (
							listener: (message: unknown) => void,
						) => {
							listeners.delete(listener);
						},
					},
				},
				windows: {
					getCurrent: async () => ({ id: 1 }),
				},
				sidebarAction: {
					close: async () => undefined,
				},
			};
			Object.assign(globalThis, { browser });
			try {
				render(() => <App />);
				await vi.waitFor(() => {
					expect(document.querySelectorAll(".tn-row")).toHaveLength(
						2,
					);
				});
				const app = document.querySelector<HTMLElement>(".tn-app");
				if (!app) throw new Error("missing app");
				app.focus();

				fireEvent.keyDown(app, { key: "ArrowDown" });
				await vi.waitFor(() =>
					expect(document.activeElement?.id).toBe("tn-node-g1"),
				);

				current = { ...initial, state: cloneState(initial.state) };
				for (const listener of listeners) {
					listener({
						type: "acgrouptree:state",
						publicState: current,
					});
				}
				await vi.waitFor(() =>
					expect(document.activeElement?.id).toBe("tn-node-g1"),
				);

				fireEvent.keyDown(document.activeElement as HTMLElement, {
					key: "ArrowDown",
				});
				await vi.waitFor(() =>
					expect(document.activeElement?.id).toBe("tn-node-t0"),
				);

				fireEvent.keyDown(document.activeElement as HTMLElement, {
					key: "ArrowUp",
				});
				await vi.waitFor(() =>
					expect(document.activeElement?.id).toBe("tn-node-g1"),
				);
			} finally {
				delete (globalThis as { browser?: unknown }).browser;
			}
		},
	);

	knownBug(
		"H-5: closing details then receiving a broadcast keeps the selection cleared",
		async () => {
			const initial = twoTabFixture(1);
			let current = initial;
			const listeners = new Set<(message: unknown) => void>();
			Object.assign(globalThis, {
				browser: {
					runtime: {
						sendMessage: async () => ({
							ok: true,
							publicState: current,
						}),
						onMessage: {
							addListener: (
								listener: (message: unknown) => void,
							) => {
								listeners.add(listener);
							},
							removeListener: (
								listener: (message: unknown) => void,
							) => {
								listeners.delete(listener);
							},
						},
					},
					windows: {
						getCurrent: async () => ({ id: 1 }),
					},
					sidebarAction: {
						close: async () => undefined,
					},
				},
			});
			try {
				render(() => <App />);
				await vi.waitFor(() =>
					expect(document.querySelectorAll(".tn-row")).toHaveLength(
						2,
					),
				);

				fireEvent.click(rowFor("t0"));
				expect(rowFor("t0").className).toContain("tn-selected");
				fireEvent.click(detailsToggle());

				const close = screen.getByLabelText("Close details");
				close.focus();
				fireEvent.click(close);
				expect(screen.queryByLabelText("Selection details")).toBeNull();
				expect(rowFor("t0").className).not.toContain("tn-selected");

				const nextState = cloneState(initial.state);
				const nextTab = nextState.windows.w1.nodes.t1 as TabNode;
				nextState.windows.w1.nodes.t1 = {
					...nextTab,
					title: "Renamed second",
				};
				current = { ...initial, state: nextState, activeTabId: 2 };
				for (const listener of listeners) {
					listener({
						type: "acgrouptree:state",
						publicState: current,
					});
				}

				await vi.waitFor(() =>
					expect(rowFor("t1").textContent).toContain(
						"Renamed second",
					),
				);
				expect(rowFor("t0").className).not.toContain("tn-selected");
				expect(document.activeElement?.id).not.toBe("tn-node-t0");
			} finally {
				delete (globalThis as { browser?: unknown }).browser;
			}
		},
	);

	knownBug(
		"H-5: focus recovery does not undo new-tab auto-selection",
		async () => {
			const initial = twoTabFixture(1);
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.rows().length).toBe(2));
				render(() => <TreeView store={store} />);
				store.select("t0");
				rowFor("t0").focus();
				rowFor("t0").blur();
				expect(document.activeElement).toBe(document.body);

				const nextState = cloneState(initial.state);
				const added = withTab(nextState.windows.w1, {
					id: "t-new",
					tabId: 3,
					title: "New tab",
					url: "https://new.example",
				});
				nextState.windows.w1 = added.tree;
				emitState({
					...initial,
					state: nextState,
					activeTabId: added.tab.tabId,
				});

				await vi.waitFor(() =>
					expect(store.selectedId()).toBe("t-new"),
				);
				await vi.waitFor(() =>
					expect(
						document.getElementById("tn-node-t-new"),
					).not.toBeNull(),
				);
				expect(rowFor("t-new").className).toContain("tn-selected");
				expect(rowFor("t0").className).not.toContain("tn-selected");
				expect(document.activeElement?.id).not.toBe("tn-node-t0");
			} finally {
				cleanup();
			}
		},
	);

	knownBug("HI-6: a rename draft survives a state broadcast", async () => {
		const initial = groupFixture();
		const { store, emitState, cleanup } = createTestStore(initial);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			store.editGroup("g1");
			render(() => <Inspector store={store} />);
			const input = screen.getByLabelText(
				"Group name",
			) as HTMLInputElement;
			input.focus();
			fireEvent.input(input, { target: { value: "Draft name" } });
			expect(input.value).toBe("Draft name");

			emitState({ ...initial, state: cloneState(initial.state) });

			await vi.waitFor(() => expect(input.value).toBe("Draft name"));
			expect(document.activeElement).toBe(input);
			expect(store.selectedId()).toBe("g1");
		} finally {
			cleanup();
		}
	});

	knownBug(
		"M-5: a new active tab does not discard a focused rename draft",
		async () => {
			const initial = groupFixture();
			const { store, sent, emitState, cleanup } =
				createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				render(() => <Inspector store={store} />);
				const input = screen.getByLabelText(
					"Group name",
				) as HTMLInputElement;
				input.focus();
				fireEvent.input(input, {
					target: { value: "My new group" },
				});

				const nextState = cloneState(initial.state);
				const added = withTab(nextState.windows.w1, {
					id: "t-new",
					tabId: 3,
					title: "New tab",
					url: "https://new.example",
				});
				nextState.windows.w1 = added.tree;
				emitState({
					...initial,
					state: nextState,
					activeTabId: added.tab.tabId,
				});

				await vi.waitFor(() =>
					expect(store.tree()?.nodes["t-new"]).toBeDefined(),
				);
				expect(store.selectedId()).toBe("g1");
				expect(input.value).toBe("My new group");
				expect(document.activeElement).toBe(input);
				expect(
					sent.some((entry) => entry.command === "group:rename"),
				).toBe(false);

				fireEvent.blur(input);
				await vi.waitFor(() => {
					const renames = sent.filter(
						(entry) => entry.command === "group:rename",
					);
					expect(renames).toHaveLength(1);
					expect(renames[0]?.args.title).toBe("My new group");
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-6: a rename draft survives an unrelated-tree broadcast",
		async () => {
			const initial = groupFixture();
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				render(() => <Inspector store={store} />);
				const input = screen.getByLabelText(
					"Group name",
				) as HTMLInputElement;
				fireEvent.input(input, {
					target: { value: "Draft name" },
				});

				const next = cloneState(initial.state);
				next.windows.w2 = withTab(emptyTree("w2", 2), {
					id: "t2",
					tabId: 2,
					title: "Other window",
				}).tree;
				emitState({
					...initial,
					state: next,
					windowId: initial.windowId,
				});

				await vi.waitFor(() => expect(input.value).toBe("Draft name"));
			} finally {
				cleanup();
			}
		},
	);

	knownBug("HI-6: blur saves the exact rename draft", async () => {
		const initial = groupFixture();
		const { store, sent, cleanup } = createTestStore(initial);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			store.editGroup("g1");
			render(() => <Inspector store={store} />);
			const input = screen.getByLabelText("Group name");
			fireEvent.input(input, {
				target: { value: "Draft name" },
			});
			fireEvent.blur(input);

			const renames = sent.filter(
				(entry) => entry.command === "group:rename",
			);
			expect(renames).toHaveLength(1);
			expect(renames[0]?.args).toMatchObject({
				windowKey: "w1",
				groupId: "g1",
				title: "Draft name",
			});
		} finally {
			cleanup();
		}
	});

	knownBug(
		"HI-6: Enter saves the draft and does not bubble to global handling",
		async () => {
			const initial = groupFixture();
			const { store, sent, cleanup } = createTestStore(initial);
			const parentKeyDown = vi.fn();
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				render(() => (
					<div onKeyDown={parentKeyDown}>
						<Inspector store={store} />
					</div>
				));
				const input = screen.getByLabelText("Group name");
				fireEvent.input(input, {
					target: { value: "Draft name" },
				});
				fireEvent.keyDown(input, { key: "Enter" });

				expect(parentKeyDown).not.toHaveBeenCalled();
				expect(
					sent.some(
						(entry) =>
							entry.command === "group:rename" &&
							entry.args.groupId === "g1" &&
							entry.args.title === "Draft name",
					),
				).toBe(true);
				expect(store.selectedId()).toBe("g1");
				expect(store.detailsOpen()).toBe(true);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-6: Escape cancels the draft and keeps the inspector open",
		async () => {
			const initial = groupFixture();
			const { store, sent, cleanup } = createTestStore(initial);
			const parentKeyDown = vi.fn();
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				render(() => (
					<div onKeyDown={parentKeyDown}>
						<Inspector store={store} />
					</div>
				));
				const input = screen.getByLabelText(
					"Group name",
				) as HTMLInputElement;
				fireEvent.input(input, {
					target: { value: "Draft name" },
				});
				fireEvent.keyDown(input, { key: "Escape" });

				expect(parentKeyDown).not.toHaveBeenCalled();
				expect(input.value).toBe("Work");
				expect(store.selectedId()).toBe("g1");
				expect(store.detailsOpen()).toBe(true);
				expect(
					sent.some((entry) => entry.command === "group:rename"),
				).toBe(false);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-6: switching groups resets the draft to the new group title",
		async () => {
			let tree = withGroup(emptyTree("w1", 1), {
				id: "g1",
				title: "Work",
			}).tree;
			tree = withGroup(tree, {
				id: "g2",
				title: "Personal",
			}).tree;
			const state = createInitialState();
			state.windows.w1 = tree;
			const initial: PublicState = {
				state,
				windowKey: "w1",
				windowId: 1,
				activeTabId: null,
			};
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				render(() => <Inspector store={store} />);
				const input = screen.getByLabelText(
					"Group name",
				) as HTMLInputElement;
				fireEvent.input(input, {
					target: { value: "Draft name" },
				});

				store.select("g2");

				await vi.waitFor(() => expect(input.value).toBe("Personal"));

				store.select("g1");

				await vi.waitFor(() => expect(input.value).toBe("Work"));
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-6: whitespace-only and unchanged drafts do not send a rename",
		async () => {
			const initial = groupFixture();
			const { store, sent, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				render(() => <Inspector store={store} />);
				const input = screen.getByLabelText(
					"Group name",
				) as HTMLInputElement;
				fireEvent.input(input, { target: { value: "   " } });
				fireEvent.blur(input);
				expect(input.value).toBe("Work");

				fireEvent.input(input, { target: { value: "Work" } });
				fireEvent.blur(input);
				expect(
					sent.some((entry) => entry.command === "group:rename"),
				).toBe(false);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-6: an external title change updates an idle rename input",
		async () => {
			const initial = groupFixture();
			const { store, sent, emitState, cleanup } =
				createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				render(() => <Inspector store={store} />);
				const input = screen.getByLabelText(
					"Group name",
				) as HTMLInputElement;
				expect(input.value).toBe("Work");

				const next = cloneState(initial.state);
				const nextTree = cloneWindowTree(next.windows.w1);
				const group = nextTree.nodes.g1 as GroupNode;
				nextTree.nodes.g1 = { ...group, title: "External" };
				next.windows.w1 = nextTree;
				emitState({ ...initial, state: next });

				await vi.waitFor(() => expect(input.value).toBe("External"));
				fireEvent.blur(input);
				expect(
					sent.some((entry) => entry.command === "group:rename"),
				).toBe(false);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-6: an external title change keeps an active rename draft",
		async () => {
			const initial = groupFixture();
			const { store, sent, emitState, cleanup } =
				createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.editGroup("g1");
				render(() => <Inspector store={store} />);
				const input = screen.getByLabelText(
					"Group name",
				) as HTMLInputElement;
				fireEvent.input(input, {
					target: { value: "Draft name" },
				});

				const next = cloneState(initial.state);
				const nextTree = cloneWindowTree(next.windows.w1);
				const group = nextTree.nodes.g1 as GroupNode;
				nextTree.nodes.g1 = { ...group, title: "External" };
				next.windows.w1 = nextTree;
				emitState({ ...initial, state: next });

				await vi.waitFor(() =>
					expect(store.selectedNode()?.title).toBe("External"),
				);
				expect(input.value).toBe("Draft name");
				fireEvent.blur(input);
				const renames = sent.filter(
					(entry) => entry.command === "group:rename",
				);
				expect(renames).toHaveLength(1);
				expect(renames[0]?.args.title).toBe("Draft name");
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"HI-6: Escape in the tag input does not close the inspector",
		async () => {
			const initial = groupFixture();
			Object.assign(globalThis, {
				browser: {
					runtime: {
						sendMessage: async () => ({
							ok: true,
							publicState: initial,
						}),
						onMessage: {
							addListener: () => undefined,
							removeListener: () => undefined,
						},
					},
					windows: {
						getCurrent: async () => ({ id: 1 }),
					},
					sidebarAction: {
						close: async () => undefined,
					},
				},
			});

			render(() => <App />);
			await vi.waitFor(() => {
				expect(
					document.querySelectorAll(".tn-row").length,
				).toBeGreaterThan(0);
			});
			const row = document.getElementById("tn-node-g1");
			if (!row) throw new Error("missing group row");
			fireEvent.click(row);
			fireEvent.click(screen.getByLabelText("Toggle tab details"));
			const tagInput = screen.getByLabelText("Add a tag");
			tagInput.focus();
			fireEvent.keyDown(tagInput, { key: "Escape" });

			expect(screen.queryByLabelText("Group name")).not.toBeNull();
			expect(screen.queryByLabelText("Add a tag")).not.toBeNull();
			expect(document.getElementById("tn-node-g1")?.className).toContain(
				"tn-selected",
			);
		},
	);

	knownBug(
		"HI-6: Escape in the rename input does not close the inspector",
		async () => {
			const initial = groupFixture();
			Object.assign(globalThis, {
				browser: {
					runtime: {
						sendMessage: async () => ({
							ok: true,
							publicState: initial,
						}),
						onMessage: {
							addListener: () => undefined,
							removeListener: () => undefined,
						},
					},
					windows: {
						getCurrent: async () => ({ id: 1 }),
					},
					sidebarAction: {
						close: async () => undefined,
					},
				},
			});

			render(() => <App />);
			await vi.waitFor(() => {
				expect(
					document.querySelectorAll(".tn-row").length,
				).toBeGreaterThan(0);
			});
			const row = document.getElementById("tn-node-g1");
			if (!row) throw new Error("missing group row");
			fireEvent.click(row);
			fireEvent.click(screen.getByLabelText("Toggle tab details"));
			const input = screen.getByLabelText(
				"Group name",
			) as HTMLInputElement;
			fireEvent.input(input, { target: { value: "Draft name" } });
			fireEvent.keyDown(input, { key: "Escape" });

			expect(screen.queryByLabelText("Group name")).not.toBeNull();
			expect(input.value).toBe("Work");
		},
	);

	knownBug(
		"ME-2: two quick toggles send different target values",
		async () => {
			const initial = groupFixture();
			const { store, sent, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				const group = store.tree()?.nodes.g1 as GroupNode;
				store.toggleGroup(group);
				store.toggleGroup(group);

				const values = sent
					.filter((entry) => entry.command === "group:collapse")
					.map((entry) => entry.args.collapsed);
				expect(values).toEqual([true, false]);
				await vi.waitFor(() => {
					expect(store.tree()?.nodes.g1).toMatchObject({
						collapsed: false,
					});
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-2: rapid expand then collapse sends alternating values",
		async () => {
			const initial = pickerFixture();
			const tree = initial.state.windows.w1;
			const group = tree.nodes.g1 as GroupNode;
			const collapsed: PublicState = {
				...initial,
				state: {
					...initial.state,
					windows: {
						...initial.state.windows,
						w1: {
							...tree,
							nodes: {
								...tree.nodes,
								g1: { ...group, collapsed: true },
							},
						},
					},
				},
			};
			const { store, sent, cleanup } = createTestStore(collapsed);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				const liveGroup = store.tree()?.nodes.g1 as GroupNode;
				store.toggleGroup(liveGroup);
				store.toggleGroup(liveGroup);

				const values = sent
					.filter((entry) => entry.command === "group:collapse")
					.map((entry) => entry.args.collapsed);
				expect(values).toEqual([false, true]);
				await vi.waitFor(() => {
					expect(store.tree()?.nodes.g1).toMatchObject({
						collapsed: true,
					});
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug("ME-2: double pin sends both target values", async () => {
		const initial = tabFixture();
		const { store, sent, cleanup } = createTestStore(initial);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const tab = store.tree()?.nodes.t0 as TabNode;
			store.toggleTabPinned(tab);
			store.toggleTabPinned(tab);

			const values = sent
				.filter((entry) => entry.command === "tab:setPinned")
				.map((entry) => entry.args.pinned);
			expect(values).toEqual([true, false]);
			await vi.waitFor(() => {
				expect(store.tree()?.nodes.t0).toMatchObject({ pinned: false });
			});
		} finally {
			cleanup();
		}
	});

	knownBug("ME-2: double mute sends both target values", async () => {
		const initial = tabFixture();
		const { store, sent, cleanup } = createTestStore(initial);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const tab = store.tree()?.nodes.t0 as TabNode;
			store.toggleTabMuted(tab);
			store.toggleTabMuted(tab);

			const values = sent
				.filter((entry) => entry.command === "tab:setMuted")
				.map((entry) => entry.args.muted);
			expect(values).toEqual([true, false]);
			await vi.waitFor(() => {
				expect(store.tree()?.nodes.t0).toMatchObject({ muted: false });
			});
		} finally {
			cleanup();
		}
	});

	knownBug("ME-2: double detach sends both target values", async () => {
		const initial = groupFixture();
		const { store, sent, cleanup } = createTestStore(initial);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const group = store.tree()?.nodes.g1 as GroupNode;
			store.toggleGroupDetached(group);
			store.toggleGroupDetached(group);

			const values = sent
				.filter((entry) => entry.command === "group:setDetached")
				.map((entry) => entry.args.detached);
			expect(values).toEqual([true, false]);
			await vi.waitFor(() => {
				expect(store.tree()?.nodes.g1).toMatchObject({
					detached: false,
				});
			});
		} finally {
			cleanup();
		}
	});

	knownBug(
		"ME-2: quick toggles on different nodes stay independent",
		async () => {
			const initial = pickerFixture();
			const { store, sent, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				const first = store.tree()?.nodes.g1 as GroupNode;
				const second = store.tree()?.nodes.g2 as GroupNode;
				store.toggleGroup(first);
				store.toggleGroup(second);

				const entries = sent.filter(
					(entry) => entry.command === "group:collapse",
				);
				expect(
					entries.map((entry) => [
						entry.args.groupId,
						entry.args.collapsed,
					]),
				).toEqual([
					["g1", true],
					["g2", true],
				]);
				expect(store.tree()?.nodes.g1).toMatchObject({
					collapsed: true,
				});
				expect(store.tree()?.nodes.g2).toMatchObject({
					collapsed: true,
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-2: a stale broadcast between clicks does not repeat the target",
		async () => {
			const initial = groupFixture();
			const { store, emitState, sent, cleanup } =
				createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				const group = store.tree()?.nodes.g1 as GroupNode;
				store.toggleGroup(group);
				emitState(initial);
				expect(store.tree()?.nodes.g1).toMatchObject({
					collapsed: true,
				});
				store.toggleGroup(group);

				const values = sent
					.filter((entry) => entry.command === "group:collapse")
					.map((entry) => entry.args.collapsed);
				expect(values).toEqual([true, false]);
				await vi.waitFor(() => {
					expect(store.tree()?.nodes.g1).toMatchObject({
						collapsed: false,
					});
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-2: collapse children clears a pending child collapse overlay",
		async () => {
			const initial = collapsedNestedFixture();
			const { store, emitState, releaseDeferred, cleanup } =
				createTestStore(initial, {
					deferCommand: (command, args) =>
						command === "group:collapse" &&
						args.scope === undefined,
				});
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				const child = store.tree()?.nodes.g2 as GroupNode;
				expect(child.collapsed).toBe(true);

				store.toggleGroup(child);
				expect(store.tree()?.nodes.g2).toMatchObject({
					collapsed: false,
				});

				store.collapseGroupChildren("g1");

				await vi.waitFor(() => {
					expect(store.tree()?.nodes.g2).toMatchObject({
						collapsed: true,
					});
					expect(store.tree()?.nodes.g3).toMatchObject({
						collapsed: true,
					});
				});
				expect(store.tree()?.nodes.g1).toMatchObject({
					collapsed: false,
				});
				expect(store.tree()?.nodes.g4).toMatchObject({
					collapsed: false,
				});

				// Re-emitting the authoritative state must not resurrect the
				// stale overlay.
				emitState(initial);
				expect(store.tree()?.nodes.g2).toMatchObject({
					collapsed: true,
				});

				releaseDeferred();
				await vi.waitFor(() =>
					expect(store.tree()?.nodes.g2).toMatchObject({
						collapsed: false,
					}),
				);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-2: collapse all clears pending collapse overlays for every group",
		async () => {
			const initial = collapsedNestedFixture();
			const { store, emitState, releaseDeferred, cleanup } =
				createTestStore(initial, {
					deferCommand: (command, args) =>
						command === "group:collapse" &&
						args.scope === undefined,
				});
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				const child = store.tree()?.nodes.g2 as GroupNode;
				const grandchild = store.tree()?.nodes.g3 as GroupNode;

				store.toggleGroup(child);
				store.toggleGroup(grandchild);
				expect(store.tree()?.nodes.g2).toMatchObject({
					collapsed: false,
				});
				expect(store.tree()?.nodes.g3).toMatchObject({
					collapsed: false,
				});

				store.collapseAllGroups("g1");

				await vi.waitFor(() => {
					for (const groupId of ["g1", "g2", "g3", "g4"]) {
						expect(store.tree()?.nodes[groupId]).toMatchObject({
							collapsed: true,
						});
					}
				});

				const authoritative = withAllGroupsCollapsed(initial);
				emitState(authoritative);
				for (const groupId of ["g1", "g2", "g3", "g4"]) {
					expect(store.tree()?.nodes[groupId]).toMatchObject({
						collapsed: true,
					});
				}

				releaseDeferred();
				await vi.waitFor(() => {
					expect(store.tree()?.nodes.g2).toMatchObject({
						collapsed: false,
					});
					expect(store.tree()?.nodes.g3).toMatchObject({
						collapsed: false,
					});
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-5: arrow navigation from a hidden selection stays near its group",
		async () => {
			const { expanded, collapsed } = visibleThenCollapsedFixture();
			const { store, emitState, cleanup } = createTestStore(expanded);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.select("t1");
				emitState(collapsed);
				store.selectRelative(1);

				expect(store.selectedId()).toBe("g1");
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-5: ArrowUp from a hidden selection stays near its group",
		async () => {
			const { expanded, collapsed } = visibleThenCollapsedFixture();
			const { store, emitState, cleanup } = createTestStore(expanded);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.select("t1");
				emitState(collapsed);

				store.selectRelative(-1);
				expect(store.selectedId()).toBe("g1");
				store.selectRelative(-1);
				expect(store.selectedId()).toBe("t0");
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-5: nested collapsed ancestors anchor to the nearest visible group",
		async () => {
			const initial = nestedCollapsedNavigationFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.select("t1");
				store.selectRelative(-1);
				expect(store.selectedId()).toBe("g1");

				store.select("t1");
				store.selectRelative(1);
				expect(store.selectedId()).toBe("t2");
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-5: hidden first and last child boundaries stay near the group",
		async () => {
			const initial = collapsedNavigationFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());

				store.select("t1");
				store.selectRelative(-1);
				expect(store.selectedId()).toBe("g1");

				store.select("t1");
				store.selectRelative(1);
				expect(store.selectedId()).toBe("t3");

				store.select("t2");
				store.selectRelative(1);
				expect(store.selectedId()).toBe("t3");

				store.select("t2");
				store.selectRelative(-1);
				expect(store.selectedId()).toBe("g1");
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-5: visible selections keep the existing relative behavior",
		async () => {
			const { expanded } = visibleThenCollapsedFixture();
			const { store, cleanup } = createTestStore(expanded);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.select("g1");
				store.selectRelative(1);
				expect(store.selectedId()).toBe("t1");
				store.selectRelative(-1);
				expect(store.selectedId()).toBe("g1");
				store.selectRelative(-1);
				expect(store.selectedId()).toBe("t0");
				store.selectRelative(-1);
				expect(store.selectedId()).toBe("t0");

				store.select("t1");
				store.selectEdge("first");
				expect(store.selectedId()).toBe("t0");
				store.selectEdge("last");
				expect(store.selectedId()).toBe("t1");
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-6: add to new group scrolls to the created group",
		async () => {
			const initial = tabFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.clearScrollTarget();
				const tab = store.tree()?.nodes.t0 as TabNode;
				await store.createGroupFromTab(tab);

				expect(store.detailsOpen()).toBe(true);
				expect(store.selectedId()).toBe("g-new");
				expect(store.pendingRenameId()).toBe("g-new");
				expect(store.scrollTarget()).toEqual({
					nodeId: "g-new",
					focus: false,
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-6: add to new group scrolls the new row into view and focuses its rename field",
		async () => {
			const scrolled: string[] = [];
			const scrollSpy = vi
				.spyOn(Element.prototype, "scrollIntoView")
				.mockImplementation(function (this: Element) {
					scrolled.push(this.id);
				});
			try {
				await renderCommandSidebar(tabFixture(), 1);
				fireEvent.contextMenu(rowFor("t0"), {
					clientX: 20,
					clientY: 20,
				});
				fireEvent.click(
					screen.getByRole("menuitem", {
						name: "Add to new group",
					}),
				);

				const input = await screen.findByLabelText("Group name");
				await vi.waitFor(() =>
					expect(document.activeElement).toBe(input),
				);
				rowFor("g-new");
				await vi.waitFor(() =>
					expect(scrolled).toContain("tn-node-g-new"),
				);
			} finally {
				scrollSpy.mockRestore();
			}
		},
	);

	knownBug(
		"ME-6: a group created at the top does not move the view",
		async () => {
			const calls: { id: string; options: unknown }[] = [];
			const scrollSpy = vi
				.spyOn(Element.prototype, "scrollIntoView")
				.mockImplementation(function (
					this: Element,
					options?: boolean | ScrollIntoViewOptions,
				) {
					calls.push({ id: this.id, options });
				});
			try {
				const app = await renderCommandSidebar(tabFixture(), 1);
				fireEvent.click(
					screen.getByRole("button", {
						name: "Create a new group",
					}),
				);

				await screen.findByLabelText("Group name");
				await vi.waitFor(() => {
					const call = calls.find(
						(entry) => entry.id === "tn-node-g-new",
					);
					expect(call?.options).toEqual({ block: "nearest" });
				});
				expect(
					app.querySelector<HTMLElement>(".tn-main")?.scrollTop,
				).toBe(0);
			} finally {
				scrollSpy.mockRestore();
			}
		},
	);

	knownBug(
		"ME-6: a group created inside a collapsed parent expands its ancestry and scrolls",
		async () => {
			const scrolled: string[] = [];
			const scrollSpy = vi
				.spyOn(Element.prototype, "scrollIntoView")
				.mockImplementation(function (this: Element) {
					scrolled.push(this.id);
				});
			try {
				await renderCommandSidebar(collapsedGroupFixture(), 2);
				expect(document.getElementById("tn-node-t1")).toBeNull();
				fireEvent.contextMenu(rowFor("g1"), {
					clientX: 20,
					clientY: 20,
				});
				fireEvent.click(
					screen.getByRole("menuitem", { name: "New subgroup" }),
				);

				await vi.waitFor(() =>
					expect(
						document.getElementById("tn-node-g-new"),
					).not.toBeNull(),
				);
				expect(document.getElementById("tn-node-t1")).not.toBeNull();
				await vi.waitFor(() =>
					expect(scrolled).toContain("tn-node-g-new"),
				);
			} finally {
				scrollSpy.mockRestore();
			}
		},
	);

	knownBug(
		"ME-6: a failed group create does not scroll or focus",
		async () => {
			const { store, cleanup } = createTestStore(tabFixture(), {
				failCommands: ["group:create"],
			});
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.clearScrollTarget();
				const tab = store.tree()?.nodes.t0 as TabNode;

				const id = await store.createGroupFromTab(tab);

				expect(id).toBeNull();
				expect(store.scrollTarget()).toBeNull();
				expect(store.pendingRenameId()).toBeNull();
				expect(store.selectedId()).toBeNull();
				expect(store.detailsOpen()).toBe(false);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-6: a second create scrolls and focuses the second group",
		async () => {
			const { store, cleanup } = createTestStore(tabFixture());
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				const tab = store.tree()?.nodes.t0 as TabNode;

				const first = await store.createGroupFromTab(tab);
				const second = await store.createGroupFromTab(tab);

				expect(first).toBe("g-new");
				expect(second).toBe("g-new-2");
				expect(store.selectedId()).toBe("g-new-2");
				expect(store.pendingRenameId()).toBe("g-new-2");
				expect(store.scrollTarget()).toEqual({
					nodeId: "g-new-2",
					focus: false,
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-7: opening details with no selection selects something",
		async () => {
			const initial = tabFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.select("t0");
				store.select(null);
				store.toggleDetails();

				expect(store.detailsOpen()).toBe(true);
				expect(store.selectedNode()).toBeDefined();
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-7: reopening details after closing selects the active tab",
		async () => {
			await renderApp(twoTabFixture(2), 2);

			fireEvent.click(rowFor("t1"));
			fireEvent.click(detailsToggle());
			expect(detailsPanel()?.textContent).toContain("second.example");
			expect(detailsToggle().getAttribute("aria-pressed")).toBe("true");

			fireEvent.click(screen.getByLabelText("Close details"));
			expect(detailsPanel()).toBeNull();
			expect(detailsToggle().getAttribute("aria-pressed")).toBe("false");
			expect(rowFor("t1").className).not.toContain("tn-selected");

			fireEvent.click(detailsToggle());
			expect(detailsPanel()?.textContent).toContain("second.example");
			expect(detailsToggle().getAttribute("aria-pressed")).toBe("true");
			expect(rowFor("t1").className).toContain("tn-selected");
		},
	);

	knownBug(
		"ME-7: reopening details on an empty tree does not open an empty panel",
		async () => {
			await renderApp(emptyWindowFixture(), 0);
			await vi.waitFor(() =>
				expect(
					document.querySelector(".tn-status-counts")?.textContent,
				).toContain("0 tabs"),
			);

			fireEvent.click(detailsToggle());

			expect(detailsToggle().getAttribute("aria-pressed")).toBe("false");
			expect(detailsPanel()).toBeNull();
		},
	);

	knownBug("ME-7: opening details keeps an existing selection", async () => {
		await renderApp(twoTabFixture(1), 2);

		fireEvent.click(rowFor("t0"));
		fireEvent.click(detailsToggle());

		expect(detailsPanel()?.textContent).toContain("first.example");
		expect(rowFor("t0").className).toContain("tn-selected");
	});

	knownBug(
		"ME-7: selecting another row updates the reopened panel",
		async () => {
			await renderApp(twoTabFixture(1), 2);

			fireEvent.click(rowFor("t0"));
			fireEvent.click(detailsToggle());
			expect(detailsPanel()?.textContent).toContain("first.example");

			fireEvent.click(screen.getByLabelText("Close details"));
			expect(detailsPanel()).toBeNull();

			fireEvent.click(rowFor("t1"));
			expect(detailsPanel()).toBeNull();

			fireEvent.click(detailsToggle());
			expect(detailsPanel()?.textContent).toContain("second.example");
			expect(rowFor("t1").className).toContain("tn-selected");
		},
	);

	knownBug(
		"ME-7: Escape and the close button close details the same way",
		async () => {
			await renderApp(twoTabFixture(1), 2);

			fireEvent.click(rowFor("t0"));
			fireEvent.click(detailsToggle());
			expect(detailsPanel()).not.toBeNull();

			fireEvent.keyDown(rowFor("t0"), { key: "Escape" });
			expect(detailsPanel()).toBeNull();
			expect(detailsToggle().getAttribute("aria-pressed")).toBe("false");
			expect(rowFor("t0").className).not.toContain("tn-selected");

			fireEvent.click(detailsToggle());
			expect(detailsPanel()?.textContent).toContain("first.example");
			expect(rowFor("t0").className).toContain("tn-selected");

			fireEvent.click(screen.getByLabelText("Close details"));
			expect(detailsPanel()).toBeNull();
			expect(detailsToggle().getAttribute("aria-pressed")).toBe("false");

			fireEvent.click(detailsToggle());
			expect(detailsPanel()?.textContent).toContain("first.example");
		},
	);

	knownBug(
		"ME-7: toggle after the selected node disappears shows a remaining node",
		async () => {
			const initial = twoTabFixture(1);
			const { store, emitState, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.select("t0");
				store.toggleDetails();
				expect(store.detailsOpen()).toBe(true);

				const nextState = cloneState(initial.state);
				nextState.windows.w1 = withTab(emptyTree("w1", 1), {
					id: "t1",
					tabId: 2,
					title: "Second tab",
					url: "https://second.example",
				}).tree;
				emitState({ ...initial, state: nextState });
				await vi.waitFor(() =>
					expect(store.selectedNode()).toBeUndefined(),
				);

				store.toggleDetails();

				expect(store.detailsOpen()).toBe(true);
				expect(store.selectedNode()?.id).toBe("t1");
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-3: closing the group picker restores focus to the tab row",
		async () => {
			const initial = tabFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() =>
					expect(store.rows().length).toBeGreaterThan(0),
				);
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t0");
				if (!row) throw new Error("missing tab row");

				fireEvent.contextMenu(row, { clientX: 20, clientY: 20 });
				fireEvent.click(
					screen.getByRole("menuitem", { name: "Add to group" }),
				);
				const dialog = screen.getByRole("dialog", {
					name: "Add tab to group",
				});
				fireEvent.keyDown(dialog, { key: "Escape" });

				await vi.waitFor(() =>
					expect(document.activeElement).toBe(row),
				);
			} finally {
				cleanup();
			}
		},
	);

	knownBug("ME-3: opening the picker focuses its search input", async () => {
		const initial = pickerFixture();
		const { store, cleanup } = createTestStore(initial);
		try {
			await vi.waitFor(() => expect(store.rows().length).toBe(4));
			render(() => <TreeView store={store} />);
			const row = document.getElementById("tn-node-t0");
			if (!row) throw new Error("missing tab row");

			openGroupPickerAt(row);

			const input = screen.getByRole("searchbox", {
				name: "Find a group",
			});
			await vi.waitFor(() => expect(document.activeElement).toBe(input));
		} finally {
			cleanup();
		}
	});

	knownBug("M-9: Enter chooses the focused Alpha/Beta option", async () => {
		const initial = pickerFixture();
		const { store, sent, cleanup } = createTestStore(initial);
		try {
			await vi.waitFor(() => expect(store.rows().length).toBe(4));
			render(() => <TreeView store={store} />);
			const row = document.getElementById("tn-node-t0");
			if (!row) throw new Error("missing tab row");

			const dialog = openGroupPickerAt(row);
			const choices = [
				...dialog.querySelectorAll<HTMLButtonElement>(
					".tn-picker-group",
				),
			];
			const alpha = choices.find((choice) =>
				choice.textContent?.includes("Alpha"),
			);
			const beta = choices.find((choice) =>
				choice.textContent?.includes("Beta"),
			);
			if (!alpha || !beta) throw new Error("missing Alpha or Beta");
			expect(alpha.getAttribute("aria-selected")).toBe("true");

			beta.focus();

			expect(beta.getAttribute("aria-selected")).toBe("true");
			expect(alpha.getAttribute("aria-selected")).toBe("false");
			fireEvent.keyDown(dialog, { key: "Enter" });

			expect(screen.queryByRole("dialog")).toBeNull();
			const move = sent.find(
				(entry) => entry.command === "node:moveToParent",
			);
			expect(move?.args).toMatchObject({
				windowKey: "w1",
				nodeId: "t0",
				parentId: "g2",
			});
		} finally {
			cleanup();
		}
	});

	knownBug(
		"ME-3: Tab from the last picker control wraps to the first",
		async () => {
			const initial = pickerFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.rows().length).toBe(4));
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t0");
				if (!row) throw new Error("missing tab row");

				const dialog = openGroupPickerAt(row);
				const input = screen.getByRole("searchbox", {
					name: "Find a group",
				});
				const choices = [
					...dialog.querySelectorAll<HTMLButtonElement>(
						".tn-picker-group",
					),
				];
				const last = choices[choices.length - 1];
				if (!last) throw new Error("missing group choices");
				last.focus();
				expect(document.activeElement).toBe(last);

				fireEvent.keyDown(dialog, { key: "Tab" });

				expect(document.activeElement).toBe(input);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-3: Shift+Tab from the first picker control wraps to the last",
		async () => {
			const initial = pickerFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.rows().length).toBe(4));
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t0");
				if (!row) throw new Error("missing tab row");

				const dialog = openGroupPickerAt(row);
				const input = screen.getByRole("searchbox", {
					name: "Find a group",
				});
				input.focus();

				fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });

				const choices = [
					...dialog.querySelectorAll<HTMLButtonElement>(
						".tn-picker-group",
					),
				];
				expect(document.activeElement).toBe(
					choices[choices.length - 1],
				);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-3: selecting a group moves the tab, closes, and restores focus",
		async () => {
			const initial = pickerFixture();
			const { store, sent, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.rows().length).toBe(4));
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t0");
				if (!row) throw new Error("missing tab row");

				const dialog = openGroupPickerAt(row);
				const choice =
					dialog.querySelector<HTMLButtonElement>(".tn-picker-group");
				if (!choice) throw new Error("missing group choice");

				fireEvent.click(choice);

				expect(screen.queryByRole("dialog")).toBeNull();
				expect(document.activeElement).toBe(row);
				const move = sent.find(
					(entry) => entry.command === "node:moveToParent",
				);
				expect(move?.args).toMatchObject({
					windowKey: "w1",
					nodeId: "t0",
				});
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-3: an empty picker keeps focus inside the dialog",
		async () => {
			const initial = tabFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.rows().length).toBe(1));
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t0");
				if (!row) throw new Error("missing tab row");

				const dialog = openGroupPickerAt(row);
				const input = screen.getByRole("searchbox", {
					name: "Find a group",
				});
				input.focus();

				fireEvent.keyDown(dialog, { key: "Tab" });
				expect(document.activeElement).toBe(input);
				fireEvent.keyDown(dialog, { key: "Tab", shiftKey: true });
				expect(document.activeElement).toBe(input);
				expect(screen.getByRole("dialog")).toBe(dialog);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-3: hidden and disabled entries are skipped by the focus trap",
		async () => {
			const initial = pickerFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.rows().length).toBe(4));
				render(() => <TreeView store={store} />);
				const row = document.getElementById("tn-node-t0");
				if (!row) throw new Error("missing tab row");

				const dialog = openGroupPickerAt(row);
				const input = screen.getByRole("searchbox", {
					name: "Find a group",
				});
				const choices = [
					...dialog.querySelectorAll<HTMLButtonElement>(
						".tn-picker-group",
					),
				];
				const first = choices[0];
				const second = choices[1];
				const third = choices[2];
				if (!first || !second || !third)
					throw new Error("missing group choices");
				second.disabled = true;
				third.hidden = true;
				first.focus();

				fireEvent.keyDown(dialog, { key: "Tab" });

				expect(document.activeElement).toBe(input);
			} finally {
				cleanup();
			}
		},
	);

	knownBug(
		"ME-4: End selects, scrolls, and focuses the last visible row",
		async () => {
			const app = await renderSidebar(twoTabFixture(), 2);
			const last = document.getElementById("tn-node-t1");
			if (!last) throw new Error("missing last row");
			const scroll = trackScroll(last);
			app.focus();

			fireEvent.keyDown(app, { key: "End" });

			await vi.waitFor(() => expect(document.activeElement).toBe(last));
			expect(last.getAttribute("aria-selected")).toBe("true");
			expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
		},
	);

	knownBug(
		"ME-4: Home selects, scrolls, and focuses the first visible row",
		async () => {
			const app = await renderSidebar(twoTabFixture(), 2);
			const first = document.getElementById("tn-node-t0");
			if (!first) throw new Error("missing first row");
			const scroll = trackScroll(first);
			app.focus();

			fireEvent.keyDown(app, { key: "Home" });

			await vi.waitFor(() => expect(document.activeElement).toBe(first));
			expect(first.getAttribute("aria-selected")).toBe("true");
			expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
		},
	);

	knownBug(
		"ME-4: Home and End skip hidden rows in collapsed groups",
		async () => {
			const app = await renderSidebar(collapsedGroupFixture(), 2);
			const group = document.getElementById("tn-node-g1");
			const visible = document.getElementById("tn-node-t0");
			if (!group || !visible) throw new Error("missing visible rows");
			expect(document.getElementById("tn-node-t1")).toBeNull();
			app.focus();

			fireEvent.keyDown(app, { key: "End" });
			await vi.waitFor(() => expect(document.activeElement).toBe(group));

			fireEvent.keyDown(app, { key: "Home" });
			await vi.waitFor(() =>
				expect(document.activeElement).toBe(visible),
			);
		},
	);

	knownBug("ME-4: Home and End do nothing in an empty tree", async () => {
		const app = await renderSidebar(emptyWindowFixture(), 0);
		app.focus();

		fireEvent.keyDown(app, { key: "End" });
		fireEvent.keyDown(app, { key: "Home" });

		await new Promise((resolve) => setTimeout(resolve, 0));
		expect(document.activeElement).toBe(app);
		expect(document.querySelectorAll(".tn-row")).toHaveLength(0);
	});

	knownBug(
		"ME-4: Home and End are ignored in text inputs, textareas, and contenteditable",
		async () => {
			const app = await renderSidebar(twoTabFixture(), 2);
			const last = document.getElementById("tn-node-t1");
			if (!last) throw new Error("missing last row");
			const scroll = trackScroll(last);
			const input = document.createElement("input");
			const textarea = document.createElement("textarea");
			const editable = document.createElement("div");
			editable.setAttribute("contenteditable", "true");
			app.append(input, textarea, editable);

			for (const target of [input, textarea, editable]) {
				fireEvent.keyDown(target, { key: "End" });
				fireEvent.keyDown(target, { key: "Home" });
			}

			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(scroll).not.toHaveBeenCalled();
			expect(last.getAttribute("aria-selected")).toBe("false");
			expect(document.activeElement).not.toBe(last);
		},
	);

	knownBug(
		"ME-4: Home and End are ignored when a modifier is held",
		async () => {
			const app = await renderSidebar(twoTabFixture(), 2);
			const first = document.getElementById("tn-node-t0");
			const last = document.getElementById("tn-node-t1");
			if (!first || !last) throw new Error("missing rows");
			const firstScroll = trackScroll(first);
			const lastScroll = trackScroll(last);
			app.focus();

			for (const modifier of [
				{ ctrlKey: true },
				{ altKey: true },
				{ metaKey: true },
				{ shiftKey: true },
			]) {
				fireEvent.keyDown(app, { key: "End", ...modifier });
				fireEvent.keyDown(app, { key: "Home", ...modifier });
			}

			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(firstScroll).not.toHaveBeenCalled();
			expect(lastScroll).not.toHaveBeenCalled();
			expect(first.getAttribute("aria-selected")).toBe("false");
			expect(last.getAttribute("aria-selected")).toBe("false");
			expect(document.activeElement).toBe(app);
		},
	);

	knownBug("ME-4: modified arrow keys still navigate rows", async () => {
		const app = await renderSidebar(twoTabFixture(), 2);
		const first = document.getElementById("tn-node-t0");
		const last = document.getElementById("tn-node-t1");
		if (!first || !last) throw new Error("missing rows");
		app.focus();

		fireEvent.keyDown(app, { key: "ArrowDown" });
		await vi.waitFor(() => expect(document.activeElement).toBe(first));

		fireEvent.keyDown(first, { key: "ArrowDown", shiftKey: true });
		await vi.waitFor(() => expect(document.activeElement).toBe(last));
		expect(last.getAttribute("aria-selected")).toBe("true");

		fireEvent.keyDown(last, { key: "ArrowUp", ctrlKey: true });
		await vi.waitFor(() => expect(document.activeElement).toBe(first));
		expect(first.getAttribute("aria-selected")).toBe("true");
	});

	knownBug(
		"ME-4: Home and End work when the event starts on a focused row",
		async () => {
			const app = await renderSidebar(twoTabFixture(), 2);
			const first = document.getElementById("tn-node-t0");
			const last = document.getElementById("tn-node-t1");
			if (!first || !last) throw new Error("missing rows");
			first.focus();

			fireEvent.keyDown(first, { key: "End" });
			await vi.waitFor(() => expect(document.activeElement).toBe(last));

			fireEvent.keyDown(last, { key: "Home" });
			await vi.waitFor(() => expect(document.activeElement).toBe(first));
		},
	);

	knownBug(
		"ME-4: End does not scroll or refocus when the last row is already selected",
		async () => {
			const app = await renderSidebar(twoTabFixture(), 2);
			const last = document.getElementById("tn-node-t1");
			if (!last) throw new Error("missing last row");
			app.focus();

			fireEvent.keyDown(app, { key: "End" });
			await vi.waitFor(() => expect(document.activeElement).toBe(last));
			const scroll = trackScroll(last);

			fireEvent.keyDown(last, { key: "End" });
			await new Promise((resolve) => setTimeout(resolve, 0));

			expect(scroll).not.toHaveBeenCalled();
			expect(document.activeElement).toBe(last);
			expect(last.getAttribute("aria-selected")).toBe("true");
		},
	);
});
