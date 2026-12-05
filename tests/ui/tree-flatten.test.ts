import { describe, expect, it } from "vitest";
import {
  createGroup,
  createTab,
  createWindowTree,
  setGroupCollapsed,
} from "@/core/tree";
import type { WindowTree } from "@/core/types";
import {
  countGroupTabs,
  countTreeNodes,
  flattenVisibleTree,
} from "@/sidebar/tree-flatten";

function buildTree(): WindowTree {
  let tree = createWindowTree("w1", 1);

  const rootTab = createTab(tree, {
    id: "t1",
    tabId: 1,
    title: "Root tab",
    url: "https://root.test/",
  });
  tree = rootTab.tree;

  const work = createGroup(tree, { id: "g1", title: "Work", color: "blue" });
  tree = work.tree;

  const childTab = createTab(tree, {
    id: "t2",
    tabId: 2,
    parentId: "g1",
    title: "Child tab",
    url: "https://child.test/",
  });
  tree = childTab.tree;

  const nested = createGroup(tree, {
    id: "g2",
    title: "Nested",
    color: "green",
    parentId: "g1",
  });
  tree = nested.tree;

  const deepTab = createTab(tree, {
    id: "t3",
    tabId: 3,
    parentId: "g2",
    title: "Deep tab",
    url: "https://deep.test/",
  });
  tree = deepTab.tree;

  // Pinned tabs are root-level in Firefox, but should render first.
  const pinned = createTab(tree, {
    id: "p1",
    tabId: 4,
    pinned: true,
    title: "Pinned tab",
    url: "https://pinned.test/",
  });
  tree = pinned.tree;

  return tree;
}

function ids(tree: WindowTree): string[] {
  return flattenVisibleTree(tree).map((row) => row.node.id);
}

describe("flattenVisibleTree", () => {
  it("renders pinned tabs first and then root order, recursively", () => {
    const tree = buildTree();
    expect(ids(tree)).toEqual(["p1", "t1", "g1", "t2", "g2", "t3"]);
  });

  it("tracks depth through nested groups", () => {
    const tree = buildTree();
    const rows = flattenVisibleTree(tree);
    expect(rows.map((row) => [row.node.id, row.depth])).toEqual([
      ["p1", 0],
      ["t1", 0],
      ["g1", 0],
      ["t2", 1],
      ["g2", 1],
      ["t3", 2],
    ]);
    expect(rows[0].pinned).toBe(true);
    expect(rows.filter((row) => row.pinned).map((row) => row.node.id)).toEqual([
      "p1",
    ]);
    const byId = new Map(rows.map((row) => [row.node.id, row]));
    expect(byId.get("p1")?.isLast).toBe(true);
    expect(byId.get("t1")?.isLast).toBe(false);
    expect(byId.get("g1")?.isLast).toBe(true);
    expect(byId.get("t2")?.isLast).toBe(false);
    expect(byId.get("g2")?.isLast).toBe(true);
    expect(byId.get("t3")?.isLast).toBe(true);
    expect(byId.get("g1")?.guideColors).toEqual([]);
    expect(byId.get("g1")?.childColor).toBe("blue");
    expect(byId.get("t2")?.guideColors).toEqual(["blue"]);
    expect(byId.get("g2")?.guideColors).toEqual(["blue"]);
    expect(byId.get("g2")?.childColor).toBe("green");
    expect(byId.get("t3")?.guideColors).toEqual(["blue", "green"]);
  });

  it("omits children of collapsed groups", () => {
    const tree = setGroupCollapsed(buildTree(), "g1", true);
    expect(ids(tree)).toEqual(["p1", "t1", "g1"]);
    const work = flattenVisibleTree(tree).find((row) => row.node.id === "g1");
    expect(work?.childColor).toBeNull();
  });

  it("omits only the collapsed nested group's children", () => {
    const tree = setGroupCollapsed(buildTree(), "g2", true);
    expect(ids(tree)).toEqual(["p1", "t1", "g1", "t2", "g2"]);
  });

  it("honours a custom expansion predicate", () => {
    const tree = setGroupCollapsed(buildTree(), "g1", true);
    const rows = flattenVisibleTree(tree, { isExpanded: () => true });
    expect(rows.map((row) => row.node.id)).toEqual([
      "p1",
      "t1",
      "g1",
      "t2",
      "g2",
      "t3",
    ]);
  });

  it("ignores missing node references and cycles", () => {
    const tree = buildTree();
    tree.root.unshift("missing");
    expect(() => flattenVisibleTree(tree)).not.toThrow();
    expect(ids(tree)).toEqual(["p1", "t1", "g1", "t2", "g2", "t3"]);

    // A malformed tree that points a group at itself must terminate.
    const group = tree.nodes.g1;
    if (group?.kind === "group") {
      group.children = ["g1", ...group.children];
    }
    expect(ids(tree)).toEqual(["p1", "t1", "g1", "t2", "g2", "t3"]);
  });
});

describe("countGroupTabs", () => {
  it("counts descendant tabs through nested groups", () => {
    const tree = buildTree();
    expect(countGroupTabs(tree, "g1")).toBe(2);
    expect(countGroupTabs(tree, "g2")).toBe(1);
    expect(countGroupTabs(tree, "t1")).toBe(0);
    expect(countGroupTabs(tree, "missing")).toBe(0);
  });

  it("counts tabs and groups in a tree", () => {
    const tree = buildTree();
    expect(countTreeNodes(tree)).toEqual({ tabs: 4, groups: 2 });
  });
});
