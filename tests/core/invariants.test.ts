import { describe, expect, it } from "vitest";
import { assertValidTree, validateTree } from "@/core/invariants";
import { TreeInvariantError } from "@/core/errors";
import { setNativeGroupId } from "@/core/tree";
import { emptyTree, withGroup, withTab } from "./helpers";

describe("tree invariants", () => {
  it("accepts a well-formed nested tree", () => {
    const root = withGroup(emptyTree(), {
      id: "g1",
      title: "Work",
      nativeGroupId: 7,
    });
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
    expect(validateTree(tab.tree)).toEqual([]);
    expect(() => assertValidTree(tab.tree)).not.toThrow();
  });

  it("detects orphaned nodes", () => {
    const tab = withTab(emptyTree(), { id: "t1", tabId: 1 }).tree;
    const withOrphan = {
      ...tab,
      nodes: {
        ...tab.nodes,
        orphan: {
          ...tab.nodes.t1,
          id: "orphan",
          tabId: 2,
        },
      },
    };
    expect(validateTree(withOrphan)).toContain("Node orphan is orphaned");
  });

  it("detects parent mismatches", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "One" });
    const tab = withTab(root.tree, {
      id: "t1",
      tabId: 1,
      parentId: "g1",
    });
    const broken = {
      ...tab.tree,
      nodes: {
        ...tab.tree.nodes,
        t1: { ...tab.tree.nodes.t1, parentId: null },
      },
    };
    expect(
      validateTree(broken).some((violation) =>
        violation.includes("has parentId null"),
      ),
    ).toBe(true);
  });

  it("detects duplicate references", () => {
    const tab = withTab(emptyTree(), { id: "t1", tabId: 1 }).tree;
    const broken = { ...tab, root: ["t1", "t1"] };
    expect(validateTree(broken)).toContain("Root lists node t1 more than once");
  });

  it("detects pinned tabs inside groups", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "One" });
    const tab = withTab(root.tree, {
      id: "t1",
      tabId: 1,
      parentId: "g1",
    });
    const broken = {
      ...tab.tree,
      nodes: {
        ...tab.tree.nodes,
        t1: { ...tab.tree.nodes.t1, pinned: true },
      },
    };
    expect(validateTree(broken)).toContain("Pinned tab t1 is inside group g1");
  });

  it("detects split-view pairs that are not adjacent", () => {
    let tree = emptyTree();
    tree = withTab(tree, { id: "a", tabId: 1, splitViewId: 4 }).tree;
    tree = withTab(tree, { id: "b", tabId: 2 }).tree;
    tree = withTab(tree, { id: "c", tabId: 3, splitViewId: 4 }).tree;
    expect(
      validateTree(tree).some((violation) =>
        violation.includes("Split view 4 tabs are not adjacent"),
      ),
    ).toBe(true);
  });

  it("throws with all violations", () => {
    const tree = withTab(emptyTree(), { id: "t1", tabId: 1 }).tree;
    const broken = { ...tree, root: [] };
    try {
      assertValidTree(broken);
      throw new Error("expected assertion to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(TreeInvariantError);
      expect((error as TreeInvariantError).violations).toContain(
        "Node t1 is orphaned",
      );
    }
  });

  it("checks native group map consistency", () => {
    const root = withGroup(emptyTree(), { id: "g1", title: "One" });
    const withNative = setNativeGroupId(root.tree, "g1", 9);
    expect(validateTree(withNative)).toEqual([]);
    const broken = { ...withNative, nativeGroupMap: { 9: "missing" } };
    expect(
      validateTree(broken).some((violation) =>
        violation.includes("points to missing tree group"),
      ),
    ).toBe(true);
  });
});
