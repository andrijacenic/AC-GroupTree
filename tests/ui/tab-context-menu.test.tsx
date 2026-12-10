import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import TabContextMenu from "@/sidebar/components/TabContextMenu";
import type { SidebarStore } from "@/sidebar/store";
import type { TabNode } from "@/core/types";
import { emptyTree, withGroup, withTab } from "../core/helpers";

function menuStore(tree: ReturnType<typeof emptyTree>): SidebarStore {
	return {
		tree: () => tree,
		activateTab: vi.fn(),
		setTabPinned: vi.fn(),
		setTabMuted: vi.fn(),
		toggleTabPinned: vi.fn(),
		toggleTabMuted: vi.fn(),
		createTab: vi.fn(),
		openGroupPicker: vi.fn(),
		createGroupFromTab: vi.fn(),
		removeTabFromGroup: vi.fn(),
		editTab: vi.fn(),
		closeTab: vi.fn(),
	} as unknown as SidebarStore;
}

function renderMenu(tab: TabNode, tree: ReturnType<typeof emptyTree>) {
	const store = menuStore(tree);
	const onClose = vi.fn();
	render(() => (
		<TabContextMenu
			store={store}
			tab={tab}
			x={10}
			y={20}
			onClose={onClose}
		/>
	));
	return { store, onClose };
}

describe("TabContextMenu", () => {
	it("shows root tab actions without group-only actions", () => {
		const created = withTab(emptyTree(), {
			id: "t1",
			tabId: 7,
			title: "Alpha",
			url: "https://example.com/alpha",
		});
		renderMenu(created.tab, created.tree);

		for (const label of [
			"Pin tab",
			"Mute tab",
			"Add to group",
			"Add to new group",
			"Tab details",
			"Close tab",
		]) {
			expect(
				screen.getByRole("menuitem", { name: label }),
			).toBeInTheDocument();
		}
		expect(
			screen.queryByRole("menuitem", { name: "New tab in group" }),
		).not.toBeInTheDocument();
		expect(
			screen.queryByRole("menuitem", { name: "Remove from group" }),
		).not.toBeInTheDocument();
		expect(
			screen
				.getByRole("menuitem", { name: "Close tab" })
				.querySelector("svg"),
		).toBeInTheDocument();
	});

	it("shows grouped tab actions and runs them", () => {
		const group = withGroup(emptyTree(), { id: "g1", title: "Work" });
		const tab = withTab(group.tree, {
			id: "t1",
			tabId: 7,
			title: "Alpha",
			url: "https://example.com/alpha",
			parentId: "g1",
		});
		const { store, onClose } = renderMenu(tab.tab, tab.tree);

		fireEvent.click(
			screen.getByRole("menuitem", { name: "New tab in group" }),
		);
		expect(store.createTab).toHaveBeenCalledWith("g1");

		fireEvent.click(
			screen.getByRole("menuitem", { name: "Remove from group" }),
		);
		expect(store.removeTabFromGroup).toHaveBeenCalledWith(tab.tab);
		expect(onClose).toHaveBeenCalledTimes(2);
	});

	it("reflects pinned and muted state", () => {
		const created = withTab(emptyTree(), {
			id: "t1",
			tabId: 7,
			title: "Alpha",
			url: "https://example.com/alpha",
			pinned: true,
		});
		const mutedTab = { ...created.tab, muted: true };
		const tree = {
			...created.tree,
			nodes: { ...created.tree.nodes, t1: mutedTab },
		};
		const { store } = renderMenu(mutedTab, tree);

		expect(
			screen.getByRole("menuitem", { name: "Unpin tab" }),
		).toBeInTheDocument();
		expect(
			screen.getByRole("menuitem", { name: "Unmute tab" }),
		).toBeInTheDocument();
		expect(
			screen.queryByRole("menuitem", { name: "Add to group" }),
		).not.toBeInTheDocument();

		fireEvent.click(screen.getByRole("menuitem", { name: "Unpin tab" }));
		expect(store.toggleTabPinned).toHaveBeenCalledWith(mutedTab);
		fireEvent.click(screen.getByRole("menuitem", { name: "Unmute tab" }));
		expect(store.toggleTabMuted).toHaveBeenCalledWith(mutedTab);
	});

	it("keeps Tab focus inside the open menu", () => {
		const created = withTab(emptyTree(), {
			id: "t1",
			tabId: 7,
			title: "Alpha",
			url: "https://example.com/alpha",
		});
		renderMenu(created.tab, created.tree);

		const items = screen.getAllByRole("menuitem");
		const first = items[0];
		const second = items[1];
		const last = items[items.length - 1];
		if (!first || !second || !last) {
			throw new Error("Expected menu items");
		}

		expect(first).toHaveFocus();
		fireEvent.keyDown(first, { key: "Tab" });
		expect(second).toHaveFocus();
		fireEvent.keyDown(second, { key: "Tab", shiftKey: true });
		expect(first).toHaveFocus();
		fireEvent.keyDown(first, { key: "Tab", shiftKey: true });
		expect(last).toHaveFocus();
		fireEvent.keyDown(last, { key: "Tab" });
		expect(first).toHaveFocus();
		expect(screen.getByRole("menu")).toBeInTheDocument();
	});
});
