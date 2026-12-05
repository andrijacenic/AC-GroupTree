import { describe, expect, it } from "vitest";
import {
  countDescendantTabs,
  createGroup,
  createTab,
  deleteNode,
  findTabByTabId,
  getAncestorIds,
  getDepth,
  getGroupPathString,
  groupTabs,
  moveNode,
  moveNodeToParent,
  removeTabByTabId,
  sortRootByNativeOrder,
  updateTabRuntime,
} from "@/core/tree";
import { CycleError, PinnedTabGroupedError } from "@/core/errors";
import { emptyTree, withGroup, withTab } from "./helpers";

describe("tree creation", () => {
  it("creates groups and tabs at the root", () => {
    const { tree: withGroupTree, group } = withGroup(emptyTree(), {
      id: "g1",
      title: "Work",
    });
    const { tree, tab } = withTab(withGroupTree, {
      id: "t1",
      tabId: 10,
      title: "Docs",
      url: "https://example.com/docs",
    });
    expect(tree.root).toEqual(["g1", "t1"]);
    expect(group.parentId).toBeNull();
    expect(tab.parentId).toBeNull();
    expect(tab.title).toBe("Docs");
  });

  it("creates nested groups and tabs", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "Work" });
    const child = withGroup(root.tree, {
      id: "g2",
      title: "Research",
      parentId: "g1",
    });
    const tab = withTab(child.tree, {
      id: "t1",
      tabId: 1,
      parentId: "g2",
    });
    expect(tab.tree.root).toEqual(["g1"]);
    expect((tab.tree.nodes.g2 as { parentId: string }).parentId).toBe("g1");
    expect(countDescendantTabs(tab.tree, "g1")).toBe(1);
    expect(getDepth(tab.tree, "t1")).toBe(2);
    expect(getGroupPathString(tab.tree, "g2")).toBe("Work / Research");
  });
});

describe("tree movement", () => {
  it("moves a tab into a group and out again", () => {
    let tree = withGroup(emptyTree(), { id: "g1", title: "Work" }).tree;
    tree = withTab(tree, { id: "t1", tabId: 1 }).tree;
    tree = moveNodeToParent(tree, "t1", "g1", 0);
    expect(tree.root).toEqual(["g1"]);
    expect((tree.nodes.t1 as { parentId: string }).parentId).toBe("g1");
    tree = moveNodeToParent(tree, "t1", null, 1);
    expect(tree.root).toEqual(["g1", "t1"]);
    expect((tree.nodes.t1 as { parentId: null }).parentId).toBeNull();
  });

  it("reorders within the same parent", () => {
    let tree = emptyTree();
    for (const id of ["a", "b", "c"]) {
      tree = withTab(tree, { id, tabId: id.charCodeAt(0) }).tree;
    }
    tree = moveNodeToParent(tree, "a", null, 3);
    expect(tree.root).toEqual(["b", "c", "a"]);
  });

  it("refuses to move a group into itself or a descendant", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "One" });
    const child = withGroup(root.tree, {
      id: "g2",
      title: "Two",
      parentId: "g1",
    });
    expect(() => moveNodeToParent(child.tree, "g1", "g1", 0)).toThrow(
      CycleError,
    );
    expect(() => moveNodeToParent(child.tree, "g1", "g2", 0)).toThrow(
      CycleError,
    );
  });

  it("moves before and after a target", () => {
    let tree = emptyTree();
    for (const id of ["a", "b", "c", "d"]) {
      tree = withTab(tree, { id, tabId: id.charCodeAt(0) }).tree;
    }
    tree = moveNode(tree, { nodeId: "d", targetId: "b", position: "before" });
    expect(tree.root).toEqual(["a", "d", "b", "c"]);
    tree = moveNode(tree, { nodeId: "a", targetId: "c", position: "after" });
    expect(tree.root).toEqual(["d", "b", "c", "a"]);
  });
});

describe("tree deletion", () => {
  it("reparents children when deleting a group", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "One" });
    const child = withGroup(root.tree, {
      id: "g2",
      title: "Two",
      parentId: "g1",
    });
    const withTabTree = withTab(child.tree, {
      id: "t1",
      tabId: 1,
      parentId: "g2",
    }).tree;
    const result = deleteNode(withTabTree, "g1", "reparent");
    expect(result.root).toEqual(["g2"]);
    expect((result.nodes.g2 as { parentId: null }).parentId).toBeNull();
  });

  it("deletes descendants when requested", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "One" });
    const child = withGroup(root.tree, {
      id: "g2",
      title: "Two",
      parentId: "g1",
    });
    const withTabTree = withTab(child.tree, {
      id: "t1",
      tabId: 1,
      parentId: "g2",
    }).tree;
    const result = deleteNode(withTabTree, "g1", "delete");
    expect(result.root).toEqual([]);
    expect(result.nodes).toEqual({});
  });

  it("removes a tab by native id", () => {
    let tree = withTab(emptyTree(), { id: "t1", tabId: 42 }).tree;
    expect(findTabByTabId(tree, 42)?.id).toBe("t1");
    tree = removeTabByTabId(tree, 42);
    expect(tree.root).toEqual([]);
    expect(findTabByTabId(tree, 42)).toBeUndefined();
  });
});

describe("pinned tabs", () => {
  it("refuses to put a pinned tab inside a group", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "One" });
    const tab = withTab(root.tree, {
      id: "t1",
      tabId: 1,
      pinned: true,
    });
    expect(() => moveNodeToParent(tab.tree, "t1", "g1", 0)).toThrow(
      PinnedTabGroupedError,
    );
  });

  it("refuses to group pinned tabs", () => {
    const tab = withTab(emptyTree(), {
      id: "t1",
      tabId: 1,
      pinned: true,
    });
    expect(() => groupTabs(tab.tree, ["t1"])).toThrow(PinnedTabGroupedError);
  });
});

describe("runtime updates and ordering", () => {
  it("updates tab runtime fields immutably", () => {
    const original = withTab(emptyTree(), {
      id: "t1",
      tabId: 1,
      title: "Old",
    }).tree;
    const updated = updateTabRuntime(original, 1, {
      title: "New",
      discarded: true,
    });
    expect(findTabByTabId(original, 1)?.title).toBe("Old");
    expect(findTabByTabId(updated, 1)?.title).toBe("New");
    expect(findTabByTabId(updated, 1)?.discarded).toBe(true);
  });

  it("sorts pinned tabs first and then by native order", () => {
    let tree = emptyTree();
    tree = withTab(tree, { id: "t3", tabId: 3 }).tree;
    tree = withTab(tree, { id: "t1", tabId: 1, pinned: true }).tree;
    tree = withTab(tree, { id: "t2", tabId: 2 }).tree;
    const sorted = sortRootByNativeOrder(tree, (node) =>
      node.kind === "tab" ? node.tabId : 100,
    );
    expect(sorted.root).toEqual(["t1", "t2", "t3"]);
  });

  it("returns ancestors in root-to-parent order", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "One" });
    const child = createGroup(root.tree, { id: "g2", parentId: "g1" });
    const tab = createTab(child.tree, { id: "t1", tabId: 1, parentId: "g2" });
    expect(getAncestorIds(tab.tree, "t1")).toEqual(["g1", "g2"]);
  });
});
