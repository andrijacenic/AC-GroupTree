import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import type { WindowTree } from "@/core/types";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";
import { createTestStore } from "./fake-api";

function hiddenTabFixture(): {
	tree: WindowTree;
	initialState: PublicState;
} {
	const visible = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Visible tab",
		url: "https://example.com/visible",
	});
	const group = withGroup(visible.tree, {
		id: "g1",
		title: "Work",
		collapsed: true,
	});
	const hidden = withTab(group.tree, {
		id: "t1",
		tabId: 2,
		title: "Hidden tab",
		url: "https://example.com/hidden",
		parentId: "g1",
	});
	const state = createInitialState();
	state.windows.w1 = hidden.tree;
	return {
		tree: hidden.tree,
		initialState: {
			state,
			windowKey: "w1",
			windowId: 1,
			activeTabId: 1,
		},
	};
}

function nestedGroupFixture(): PublicState {
	const top = withGroup(emptyTree("w1", 1), { id: "g1", title: "Work" });
	const child = withGroup(top.tree, {
		id: "g2",
		title: "Child",
		parentId: "g1",
	});
	const grandchild = withGroup(child.tree, {
		id: "g3",
		title: "Grandchild",
		parentId: "g2",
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

function scrollableTabsFixture(): PublicState {
	let tree = emptyTree("w1", 1);
	for (let index = 0; index < 12; index += 1) {
		tree = withTab(tree, {
			id: `t${index}`,
			tabId: index + 1,
			title: `Tab ${index}`,
			url: `https://example.com/${index}`,
		}).tree;
	}
	const state = createInitialState();
	state.windows.w1 = tree;
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

describe("sidebar store reveal", () => {
	it("expands collapsed ancestors when the active tab changes", async () => {
		const { initialState } = hiddenTabFixture();
		const { store, sent, emitState, cleanup } =
			createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			expect(store.rows().map((row) => row.node.id)).not.toContain("t1");
			expect(store.selectedId()).toBeNull();

			emitState({ ...initialState, activeTabId: 2 });

			await vi.waitFor(() => {
				expect(store.rows().map((row) => row.node.id)).toContain("t1");
				expect(store.scrollTarget()).toEqual({
					nodeId: "t1",
					focus: false,
				});
			});
			expect(
				sent.some(
					(entry) =>
						entry.command === "group:collapse" &&
						entry.args.groupId === "g1" &&
						entry.args.collapsed === false,
				),
			).toBe(true);
			expect(store.selectedId()).toBeNull();
		} finally {
			cleanup();
		}
	});

	it("scrolls to the active tab when it is already in the visible rows", async () => {
		const initialState = scrollableTabsFixture();
		const { store, emitState, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			expect(store.rows().map((row) => row.node.id)).toContain("t9");
			store.clearScrollTarget();
			expect(store.scrollTarget()).toBeNull();

			emitState({ ...initialState, activeTabId: 10 });

			await vi.waitFor(() => {
				expect(store.scrollTarget()).toEqual({
					nodeId: "t9",
					focus: false,
				});
			});
		} finally {
			cleanup();
		}
	});

	it("selects a newly opened tab when it becomes active", async () => {
		const initialState = scrollableTabsFixture();
		const { store, emitState, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			expect(store.selectedId()).toBeNull();
			const added = withTab(initialState.state.windows.w1, {
				id: "t-new",
				tabId: 13,
				title: "New tab",
			});
			const nextState = {
				...initialState,
				state: {
					...initialState.state,
					windows: { ...initialState.state.windows, w1: added.tree },
				},
				activeTabId: added.tab.tabId,
			};

			emitState(nextState);

			await vi.waitFor(() => expect(store.selectedId()).toBe("t-new"));
		} finally {
			cleanup();
		}
	});

	it("selects a new tab that appears before it becomes active", async () => {
		const initialState = scrollableTabsFixture();
		const { store, emitState, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const added = withTab(initialState.state.windows.w1, {
				id: "t-new",
				tabId: 13,
				title: "New tab",
			});
			const withNewTab = {
				...initialState,
				state: {
					...initialState.state,
					windows: { ...initialState.state.windows, w1: added.tree },
				},
			};

			emitState(withNewTab);
			expect(store.selectedId()).toBeNull();
			emitState({ ...withNewTab, activeTabId: added.tab.tabId });

			await vi.waitFor(() => expect(store.selectedId()).toBe("t-new"));
		} finally {
			cleanup();
		}
	});

	it("keeps a manual selection when an existing tab becomes active", async () => {
		const initialState = scrollableTabsFixture();
		const { store, emitState, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			store.select("t0");

			emitState({ ...initialState, activeTabId: 2 });

			expect(store.selectedId()).toBe("t0");
		} finally {
			cleanup();
		}
	});

	it("does not steer a manual selection to an older pending new tab", async () => {
		const initialState = scrollableTabsFixture();
		const { store, emitState, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const added = withTab(initialState.state.windows.w1, {
				id: "t-bg",
				tabId: 20,
				title: "Background tab",
			});
			const withNewTab = {
				...initialState,
				state: {
					...initialState.state,
					windows: { ...initialState.state.windows, w1: added.tree },
				},
			};
			emitState(withNewTab);
			await vi.waitFor(() =>
				expect(store.tree()?.nodes["t-bg"]).toBeDefined(),
			);

			store.select("t0");
			emitState({ ...withNewTab, activeTabId: 20 });

			expect(store.selectedId()).toBe("t0");
		} finally {
			cleanup();
		}
	});

	it("does not auto-select a pending new tab while details are open", async () => {
		const initialState = scrollableTabsFixture();
		const { store, emitState, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const tab = store.tree()?.nodes.t0;
			if (!tab || tab.kind !== "tab") throw new Error("missing tab");
			store.editTab(tab);
			expect(store.detailsOpen()).toBe(true);

			const added = withTab(initialState.state.windows.w1, {
				id: "t-bg",
				tabId: 20,
				title: "Background tab",
			});
			emitState({
				...initialState,
				state: {
					...initialState.state,
					windows: { ...initialState.state.windows, w1: added.tree },
				},
			});
			emitState({
				...initialState,
				state: {
					...initialState.state,
					windows: { ...initialState.state.windows, w1: added.tree },
				},
				activeTabId: 20,
			});

			expect(store.selectedId()).toBe("t0");
		} finally {
			cleanup();
		}
	});
});

describe("sidebar quick search", () => {
	it("opens quick search through the background", async () => {
		const { initialState } = hiddenTabFixture();
		const { store, sent, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());

			store.openQuickSearch();

			await vi.waitFor(() => {
				expect(
					sent.some((entry) => entry.command === "search:open"),
				).toBe(true);
			});
		} finally {
			cleanup();
		}
	});

	it("closes the sidebar directly", async () => {
		const { initialState } = hiddenTabFixture();
		const { store, sidebarClosed, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());

			store.closeSidebar();

			await vi.waitFor(() => {
				expect(sidebarClosed()).toBe(true);
			});
		} finally {
			cleanup();
		}
	});
});

describe("sidebar group actions", () => {
	it("collapses every descendant group without collapsing the parent", async () => {
		const initialState = nestedGroupFixture();
		const { store, sent, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());

			store.collapseGroupChildren("g1");

			await vi.waitFor(() => {
				expect(store.tree()?.nodes.g2).toMatchObject({
					collapsed: true,
				});
				expect(store.tree()?.nodes.g3).toMatchObject({
					collapsed: true,
				});
			});
			expect(store.tree()?.nodes.g1).toMatchObject({ collapsed: false });
			expect(store.tree()?.nodes.g4).toMatchObject({ collapsed: false });
			expect(
				sent.some(
					(entry) =>
						entry.command === "group:collapse" &&
						entry.args.scope === "descendants" &&
						entry.args.groupId === "g1",
				),
			).toBe(true);
		} finally {
			cleanup();
		}
	});

	it("collapses every group in the window", async () => {
		const initialState = nestedGroupFixture();
		const { store, sent, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());

			store.collapseAllGroups("g1");

			await vi.waitFor(() => {
				for (const groupId of ["g1", "g2", "g3", "g4"]) {
					expect(store.tree()?.nodes[groupId]).toMatchObject({
						collapsed: true,
					});
				}
			});
			expect(
				sent.some(
					(entry) =>
						entry.command === "group:collapse" &&
						entry.args.scope === "all" &&
						entry.args.groupId === "g1",
				),
			).toBe(true);
		} finally {
			cleanup();
		}
	});

	it("opens tab details and runs tab context actions", async () => {
		const { initialState } = hiddenTabFixture();
		const { store, sent, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const tab = store.tree()?.nodes.t1;
			if (tab?.kind !== "tab") throw new Error("missing tab");

			store.editTab(tab);
			expect(store.detailsOpen()).toBe(true);
			expect(store.selectedId()).toBe("t1");
			expect(store.scrollTarget()).toEqual({
				nodeId: "t1",
				focus: false,
			});

			store.setTabPinned(tab, true);
			store.setTabMuted(tab, true);
			await vi.waitFor(() => {
				expect(
					sent.some(
						(entry) =>
							entry.command === "tab:setPinned" &&
							entry.args.tabId === 2 &&
							entry.args.pinned === true,
					),
				).toBe(true);
				expect(
					sent.some(
						(entry) =>
							entry.command === "tab:setMuted" &&
							entry.args.tabId === 2 &&
							entry.args.muted === true,
					),
				).toBe(true);
			});

			await expect(store.removeTabFromGroup(tab)).resolves.toBe(true);
			expect(
				sent.some(
					(entry) =>
						entry.command === "node:moveToParent" &&
						entry.args.nodeId === "t1" &&
						entry.args.parentId === null,
				),
			).toBe(true);
			expect(store.selectedId()).toBe("t1");
			expect(store.scrollTarget()).toEqual({ nodeId: "t1", focus: true });
		} finally {
			cleanup();
		}
	});

	it("opens the group details from Edit group", async () => {
		const { initialState } = hiddenTabFixture();
		const { store, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());

			store.editGroup("g1");

			expect(store.selectedId()).toBe("g1");
			expect(store.detailsOpen()).toBe(true);
			expect(store.pendingRenameId()).toBe("g1");
			expect(store.scrollTarget()).toEqual({
				nodeId: "g1",
				focus: false,
			});
		} finally {
			cleanup();
		}
	});

	it("creates a subgroup and opens its details", async () => {
		const { initialState } = hiddenTabFixture();
		const { store, sent, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());

			const id = await store.createSubgroup("g1");

			expect(id).toBe("g-new");
			expect(
				sent.some(
					(entry) =>
						entry.command === "group:create" &&
						entry.args.parentId === "g1",
				),
			).toBe(true);
			expect(store.detailsOpen()).toBe(true);
			expect(store.selectedId()).toBe("g-new");
			expect(store.pendingRenameId()).toBe("g-new");
		} finally {
			cleanup();
		}
	});

	it("asks before deleting a group and can keep its tabs", async () => {
		const { initialState } = hiddenTabFixture();
		const { store, sent, cleanup } = createTestStore(initialState);
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			const group = store.tree()?.nodes.g1;
			if (!group || group.kind !== "group")
				throw new Error("missing group");

			store.requestDeleteGroup(group, false);

			expect(confirm).toHaveBeenCalledWith(
				"Delete “Work” and keep its 1 tab?",
			);
			await vi.waitFor(() => {
				expect(
					sent.some(
						(entry) =>
							entry.command === "group:delete" &&
							entry.args.mode === "reparent" &&
							entry.args.closeTabs === false,
					),
				).toBe(true);
			});
		} finally {
			confirm.mockRestore();
			cleanup();
		}
	});
});

describe("sidebar node creation", () => {
	it("scrolls to a newly created group", async () => {
		const initialState = scrollableTabsFixture();
		const { store, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			store.clearScrollTarget();

			const createdId = await store.createGroup();

			expect(createdId).toBe("g-new");
			expect(store.scrollTarget()).toEqual({
				nodeId: "g-new",
				focus: false,
			});
		} finally {
			cleanup();
		}
	});

	it("scrolls to a newly created tab", async () => {
		const initialState = scrollableTabsFixture();
		const { store, cleanup } = createTestStore(initialState);
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());
			store.clearScrollTarget();

			await store.createTab();

			expect(store.selectedId()).toBe("t-new");
			expect(store.scrollTarget()).toEqual({
				nodeId: "t-new",
				focus: false,
			});
		} finally {
			cleanup();
		}
	});
});

describe("sidebar state refresh ordering", () => {
	it("ignores an older state:get response after a newer broadcast", async () => {
		const initialState = scrollableTabsFixture();
		const { store, emitState, releaseDeferred, stateGetCount, cleanup } =
			createTestStore(initialState, { deferStateGet: true });
		try {
			await vi.waitFor(() => expect(stateGetCount()).toBe(1));
			const added = withTab(initialState.state.windows.w1, {
				id: "t-new",
				tabId: 20,
				title: "Newer tab",
			});
			const newer = {
				...initialState,
				state: {
					...initialState.state,
					revision: initialState.state.revision + 1,
					windows: { ...initialState.state.windows, w1: added.tree },
				},
			};

			emitState(newer);
			await vi.waitFor(() =>
				expect(store.tree()?.nodes["t-new"]).toBeDefined(),
			);

			releaseDeferred();
			await vi.waitFor(() => expect(store.loading()).toBe(false));

			expect(store.tree()?.nodes["t-new"]).toBeDefined();
		} finally {
			cleanup();
		}
	});
});

describe("sidebar command errors", () => {
	it("keeps a command error through an unrelated broadcast", async () => {
		const { initialState } = hiddenTabFixture();
		const { store, emitState, cleanup } = createTestStore(initialState, {
			failCommands: ["group:collapse"],
		});
		try {
			await vi.waitFor(() => expect(store.tree()).not.toBeNull());

			store.collapseGroupChildren("g1");
			await vi.waitFor(() => expect(store.error()).toContain("failed"));

			emitState(initialState);
			expect(store.error()).toContain("failed");

			await store.refresh();
			await vi.waitFor(() => expect(store.error()).toBeNull());
		} finally {
			cleanup();
		}
	});
});
