import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, vi } from "vitest";
import { cloneState, createInitialState } from "@/core/persistence";
import { cloneWindowTree } from "@/core/tree";
import type { GroupNode, TabNode } from "@/core/types";
import App from "@/sidebar/App";
import Inspector from "@/sidebar/components/Inspector";
import TreeView from "@/sidebar/components/TreeView";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";
import { createTestStore } from "../ui/fake-api";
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
			fireEvent.input(input, { target: { value: "Draft name" } });
			expect(input.value).toBe("Draft name");

			emitState({ ...initial, state: cloneState(initial.state) });

			await vi.waitFor(() => expect(input.value).toBe("Draft name"));
		} finally {
			cleanup();
		}
	});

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
		"ME-6: add to new group scrolls to the created group",
		async () => {
			const initial = tabFixture();
			const { store, cleanup } = createTestStore(initial);
			try {
				await vi.waitFor(() => expect(store.tree()).not.toBeNull());
				store.clearScrollTarget();
				const tab = store.tree()?.nodes.t0 as TabNode;
				await store.createGroupFromTab(tab);

				expect(store.scrollTarget()).not.toBeNull();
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

	knownBug("ME-4: End selects and focuses the last visible row", async () => {
		let tree = withTab(emptyTree("w1", 1), {
			id: "t0",
			tabId: 1,
			title: "First",
		}).tree;
		tree = withTab(tree, {
			id: "t1",
			tabId: 2,
			title: "Last",
		}).tree;
		const state = createInitialState();
		state.windows.w1 = tree;
		const publicState: PublicState = {
			state,
			windowKey: "w1",
			windowId: 1,
			activeTabId: 1,
		};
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
					getCurrent: async () => ({ id: 1 }),
				},
				sidebarAction: {
					close: async () => undefined,
				},
			},
		});

		render(() => <App />);
		await vi.waitFor(() => {
			expect(document.querySelectorAll(".tn-row")).toHaveLength(2);
		});
		const app = document.querySelector<HTMLElement>(".tn-app");
		if (!app) throw new Error("missing app");
		app.focus();

		fireEvent.keyDown(app, { key: "End" });

		await vi.waitFor(() => {
			expect(document.activeElement?.id).toBe("tn-node-t1");
		});
	});
});
