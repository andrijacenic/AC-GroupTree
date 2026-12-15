import { fireEvent, render } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import TreeView from "@/sidebar/components/TreeView";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";
import { createTestStore } from "./fake-api";

function tabFixture(): PublicState {
	const tab = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Visible tab",
		url: "https://example.com/visible",
	});
	const state = createInitialState();
	state.windows.w1 = tab.tree;
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

function nestedFixture(): PublicState {
	const group = withGroup(emptyTree("w1", 1), {
		id: "g1",
		title: "Work",
	});
	const child = withGroup(group.tree, {
		id: "g2",
		title: "Child",
		parentId: "g1",
	});
	const tab = withTab(child.tree, {
		id: "t1",
		tabId: 2,
		title: "Nested tab",
		url: "https://example.com/nested",
		parentId: "g1",
	});
	const state = createInitialState();
	state.windows.w1 = tab.tree;
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 2,
	};
}

function collapsedGroupFixture(): PublicState {
	const tab = withTab(emptyTree("w1", 1), {
		id: "t0",
		tabId: 1,
		title: "Outside tab",
		url: "https://example.com/outside",
	});
	const group = withGroup(tab.tree, {
		id: "g1",
		title: "Collapsed group",
		collapsed: true,
	});
	const state = createInitialState();
	state.windows.w1 = group.tree;
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

function dropOnTree(nodeId: string): void {
	const row = document.getElementById(`tn-node-${nodeId}`);
	const tree = document.querySelector(".tn-tree");
	if (!row || !tree) throw new Error("tree row not found");
	const dataTransfer = new DataTransfer();
	fireEvent.dragStart(row, { dataTransfer });
	fireEvent.dragOver(tree, { dataTransfer });
	fireEvent.drop(tree, { dataTransfer });
}

describe("TreeView tab rows", () => {
	it("closes the tab on middle click", async () => {
		const { store, sent, cleanup } = createTestStore(tabFixture());
		try {
			await vi.waitFor(() => expect(store.rows()).toHaveLength(1));
			render(() => <TreeView store={store} />);

			const row = document.getElementById("tn-node-t0");
			if (!row) throw new Error("tab row not found");
			fireEvent(
				row,
				new MouseEvent("auxclick", {
					bubbles: true,
					cancelable: true,
					button: 1,
				}),
			);

			expect(
				sent.some(
					(entry) =>
						entry.command === "tab:close" &&
						entry.args.nodeId === "t0",
				),
			).toBe(true);
		} finally {
			cleanup();
		}
	});

	it("cancels middle-button mousedown so autoscroll cannot block tab close", async () => {
		const { store, sent, cleanup } = createTestStore(tabFixture());
		try {
			await vi.waitFor(() => expect(store.rows()).toHaveLength(1));
			render(() => <TreeView store={store} />);

			const row = document.getElementById("tn-node-t0");
			if (!row) throw new Error("tab row not found");
			const mousedown = new MouseEvent("mousedown", {
				bubbles: true,
				cancelable: true,
				button: 1,
			});
			row.dispatchEvent(mousedown);
			expect(mousedown.defaultPrevented).toBe(true);

			fireEvent(
				row,
				new MouseEvent("auxclick", {
					bubbles: true,
					cancelable: true,
					button: 1,
				}),
			);

			expect(
				sent.some(
					(entry) =>
						entry.command === "tab:close" &&
						entry.args.nodeId === "t0",
				),
			).toBe(true);
		} finally {
			cleanup();
		}
	});
});

describe("TreeView root drop", () => {
	it("moves a tab to the root when dropped below all rows", async () => {
		const { store, sent, cleanup } = createTestStore(nestedFixture());
		try {
			await vi.waitFor(() =>
				expect(store.rows().length).toBeGreaterThan(0),
			);
			render(() => <TreeView store={store} />);

			dropOnTree("t1");

			await vi.waitFor(() => {
				expect(
					sent.some(
						(entry) =>
							entry.command === "node:moveToParent" &&
							entry.args.nodeId === "t1" &&
							entry.args.parentId === null,
					),
				).toBe(true);
			});
		} finally {
			cleanup();
		}
	});

	it("moves a group to the root when dropped below all rows", async () => {
		const { store, sent, cleanup } = createTestStore(nestedFixture());
		try {
			await vi.waitFor(() =>
				expect(store.rows().length).toBeGreaterThan(0),
			);
			render(() => <TreeView store={store} />);

			dropOnTree("g2");

			await vi.waitFor(() => {
				expect(
					sent.some(
						(entry) =>
							entry.command === "node:moveToParent" &&
							entry.args.nodeId === "g2" &&
							entry.args.parentId === null,
					),
				).toBe(true);
			});
		} finally {
			cleanup();
		}
	});
});

describe("TreeView group drop", () => {
	it("expands a collapsed group when a tab is dropped into it", async () => {
		const { store, sent, cleanup } = createTestStore(
			collapsedGroupFixture(),
		);
		try {
			await vi.waitFor(() => expect(store.rows()).toHaveLength(2));
			render(() => <TreeView store={store} />);

			const tabRow = document.getElementById("tn-node-t0");
			const groupRow = document.getElementById("tn-node-g1");
			if (!tabRow || !groupRow) throw new Error("tree rows not found");
			const dataTransfer = new DataTransfer();
			fireEvent.dragStart(tabRow, { dataTransfer });
			fireEvent.dragOver(groupRow, { dataTransfer, clientY: 0 });
			fireEvent.drop(groupRow, { dataTransfer });

			await vi.waitFor(() => {
				expect(
					sent.some(
						(entry) =>
							entry.command === "node:move" &&
							entry.args.nodeId === "t0" &&
							entry.args.targetId === "g1" &&
							entry.args.position === "into",
					),
				).toBe(true);
				expect(
					sent.some(
						(entry) =>
							entry.command === "group:collapse" &&
							entry.args.groupId === "g1" &&
							entry.args.collapsed === false,
					),
				).toBe(true);
			});
			expect(store.tree()?.nodes.g1).toMatchObject({ collapsed: false });
			expect(store.tree()?.nodes.t0).toMatchObject({ parentId: "g1" });
		} finally {
			cleanup();
		}
	});
});
