import { describe, expect, it } from "vitest";
import { createInitialState } from "@/core/persistence";
import {
  addTag,
  addTagToNode,
  collectTags,
  deleteTag,
  getEffectiveTagsForNode,
  getTagSuggestions,
  normalizeTag,
  removeTag,
  removeTagFromNode,
  renameTag,
} from "@/core/tags";
import type { AppState } from "@/core/types";
import { emptyTree, withGroup, withTab } from "./helpers";

function stateWithTree(tree: ReturnType<typeof emptyTree>): AppState {
  const state = createInitialState();
  state.windows[tree.windowKey] = tree;
  return state;
}

function nodeTags(state: AppState, nodeId: string): string[] {
  for (const tree of Object.values(state.windows)) {
    const node = tree.nodes[nodeId];
    if (node) return node.tags;
  }
  return [];
}

describe("tag normalization", () => {
  it("normalizes whitespace, case, and punctuation", () => {
    expect(normalizeTag("  Hello World  ")).toBe("hello-world");
    expect(normalizeTag("C++")).toBe("c");
    expect(normalizeTag("#Project/Alpha")).toBe("project/alpha");
    expect(normalizeTag("!!!")).toBeNull();
    expect(normalizeTag("UPPER_case")).toBe("upper_case");
  });

  it("caps tag length", () => {
    expect(normalizeTag("a".repeat(80))?.length).toBe(32);
  });

  it("adds and removes tags without duplicates", () => {
    expect(addTag([], "Work")).toEqual(["work"]);
    expect(addTag(["work"], "work")).toEqual(["work"]);
    expect(addTag(["work"], "  ")).toEqual(["work"]);
    expect(removeTag(["work", "read"], "WORK")).toEqual(["read"]);
  });
});

describe("node tags", () => {
  it("adds direct tags to tabs and groups", () => {
    let tree = withGroup(emptyTree(), { id: "g1", title: "Work" }).tree;
    tree = withTab(tree, { id: "t1", tabId: 1, parentId: "g1" }).tree;
    let state = stateWithTree(tree);
    state = addTagToNode(state, "w1", "t1", "Read Later");
    state = addTagToNode(state, "w1", "g1", "Work");
    expect(nodeTags(state, "t1")).toEqual(["read-later"]);
    expect(nodeTags(state, "g1")).toEqual(["work"]);
    expect(state.tagRegistry["read-later"]).toBeDefined();
    expect(state.tagRegistry.work).toBeDefined();
  });

  it("inherits tags from ancestor groups", () => {
    const root = withGroup(emptyTree(), {
      id: "g1",
      title: "Work",
      tags: ["work"],
    });
    const child = withGroup(root.tree, {
      id: "g2",
      title: "Research",
      parentId: "g1",
      tags: ["research"],
    });
    const tab = withTab(child.tree, {
      id: "t1",
      tabId: 1,
      parentId: "g2",
      tags: ["read"],
    });
    const state = stateWithTree(tab.tree);
    const effective = getEffectiveTagsForNode(state, tab.tree, "t1");
    expect(effective.direct).toEqual(["read"]);
    expect(effective.group).toEqual(["work", "research"]);
    expect(effective.all).toEqual(["read", "work", "research"]);
  });

  it("supports URL-scoped tags", () => {
    const tree = withTab(emptyTree(), {
      id: "t1",
      tabId: 1,
      url: "https://example.com/docs#intro",
    }).tree;
    let state = stateWithTree(tree);
    state = addTagToNode(state, "w1", "t1", "Docs", "url");
    expect(nodeTags(state, "t1")).toEqual([]);
    expect(state.urlTags["https://example.com/docs"]?.tags).toEqual(["docs"]);
    expect(
      getEffectiveTagsForNode(state, state.windows.w1, "t1").all,
    ).toContain("docs");
    state = removeTagFromNode(state, "w1", "t1", "docs", "url");
    expect(state.urlTags["https://example.com/docs"]?.tags).toEqual([]);
  });

  it("removes direct tags", () => {
    const tree = withTab(emptyTree(), {
      id: "t1",
      tabId: 1,
      tags: ["read", "later"],
    }).tree;
    let state = stateWithTree(tree);
    state = removeTagFromNode(state, "w1", "t1", "read");
    expect(nodeTags(state, "t1")).toEqual(["later"]);
  });
});

describe("tag registry operations", () => {
  function taggedState(): AppState {
    let tree = withGroup(emptyTree(), {
      id: "g1",
      title: "Work",
      tags: ["work"],
    }).tree;
    tree = withTab(tree, {
      id: "t1",
      tabId: 1,
      parentId: "g1",
      tags: ["read"],
      url: "https://example.com/a",
    }).tree;
    let state = stateWithTree(tree);
    state = addTagToNode(state, "w1", "t1", "later", "url");
    return state;
  }

  it("renames tags across nodes, URLs, and the registry", () => {
    const state = renameTag(taggedState(), "work", "job");
    expect(nodeTags(state, "g1")).toEqual(["job"]);
    expect(state.tagRegistry.work).toBeUndefined();
    expect(state.tagRegistry.job).toBeDefined();
  });

  it("merges duplicate tags on rename", () => {
    let state = taggedState();
    state = addTagToNode(state, "w1", "g1", "job");
    state = renameTag(state, "work", "job");
    expect(nodeTags(state, "g1")).toEqual(["job"]);
  });

  it("deletes a tag everywhere", () => {
    const state = deleteTag(taggedState(), "work");
    expect(nodeTags(state, "g1")).toEqual([]);
    expect(state.tagRegistry.work).toBeUndefined();
  });

  it("suggests tags by prefix", () => {
    const state = renameTag(taggedState(), "work", "workflow");
    const suggestions = getTagSuggestions(state, "wor");
    expect(suggestions).toContain("workflow");
    expect(collectTags(state)).toContain("workflow");
  });
});
