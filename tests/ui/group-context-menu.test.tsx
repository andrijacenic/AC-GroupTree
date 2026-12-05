import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import GroupContextMenu from "@/sidebar/components/GroupContextMenu";
import type { SidebarStore } from "@/sidebar/store";
import { emptyTree, withGroup } from "../core/helpers";

function menuStore(tree: ReturnType<typeof emptyTree>) {
  return {
    tree: () => tree,
    editGroup: vi.fn(),
    createTab: vi.fn(),
    createSubgroup: vi.fn(),
    toggleGroup: vi.fn(),
    collapseGroupChildren: vi.fn(),
    collapseAllGroups: vi.fn(),
    setGroupDetached: vi.fn(),
    requestDeleteGroup: vi.fn(),
  } as unknown as SidebarStore;
}

describe("GroupContextMenu", () => {
  it("opens group details from Edit group", () => {
    const top = withGroup(emptyTree(), { id: "g1", title: "Work" });
    const store = menuStore(top.tree);
    const onClose = vi.fn();
    render(() => (
      <GroupContextMenu
        store={store}
        group={top.group}
        x={10}
        y={20}
        onClose={onClose}
      />
    ));

    const edit = screen.getByRole("menuitem", { name: "Edit group" });
    expect(edit.querySelector("svg")).toBeInTheDocument();
    fireEvent.click(edit);

    expect(store.editGroup).toHaveBeenCalledWith("g1");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("shows top-level group actions and tooltip labels", () => {
    const top = withGroup(emptyTree(), { id: "g1", title: "Work" });
    const store = menuStore(top.tree);
    render(() => (
      <GroupContextMenu
        store={store}
        group={top.group}
        x={10}
        y={20}
        onClose={() => {}}
      />
    ));

    expect(
      screen.getByRole("menuitem", { name: "New tab in group" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "New subgroup" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Collapse group" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Collapse all groups" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Collapse all children" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Detach native sync" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Delete group, keep tabs" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("menuitem", { name: "Delete group and close tabs" }),
    ).toBeInTheDocument();
  });

  it("collapses descendants or every group from the menu", () => {
    const parent = withGroup(emptyTree(), { id: "g1", title: "Work" });
    const nested = withGroup(parent.tree, {
      id: "g2",
      title: "Nested",
      parentId: "g1",
    });
    const store = menuStore(nested.tree);
    const onClose = vi.fn();
    render(() => (
      <GroupContextMenu
        store={store}
        group={parent.group}
        x={10}
        y={20}
        onClose={onClose}
      />
    ));

    const children = screen.getByRole("menuitem", {
      name: "Collapse all children",
    });
    expect(children.querySelector("svg")).toBeInTheDocument();
    fireEvent.click(children);
    expect(store.collapseGroupChildren).toHaveBeenCalledWith("g1");

    fireEvent.click(
      screen.getByRole("menuitem", { name: "Collapse all groups" }),
    );
    expect(store.collapseAllGroups).toHaveBeenCalledWith("g1");
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("offers expand for collapsed nested groups without native sync actions", () => {
    const parent = withGroup(emptyTree(), { id: "parent", title: "Parent" });
    const nested = withGroup(parent.tree, {
      id: "nested",
      title: "Nested",
      parentId: "parent",
      collapsed: true,
    });
    const store = menuStore(nested.tree);
    render(() => (
      <GroupContextMenu
        store={store}
        group={nested.group}
        x={10}
        y={20}
        onClose={() => {}}
      />
    ));

    expect(
      screen.getByRole("menuitem", { name: "Expand group" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Detach native sync" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("menuitem", { name: "Attach native sync" }),
    ).not.toBeInTheDocument();
  });

  it("runs the selected action and closes the menu", () => {
    const top = withGroup(emptyTree(), { id: "g1", title: "Work" });
    const store = menuStore(top.tree);
    const onClose = vi.fn();
    render(() => (
      <GroupContextMenu
        store={store}
        group={top.group}
        x={10}
        y={20}
        onClose={onClose}
      />
    ));

    fireEvent.click(screen.getByRole("menuitem", { name: "New subgroup" }));

    expect(store.createSubgroup).toHaveBeenCalledWith("g1");
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
