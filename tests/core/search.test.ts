import { describe, expect, it } from "vitest";
import { createInitialState } from "@/core/persistence";
import { searchState, buildSearchDocs } from "@/core/search";
import { addTagToNode } from "@/core/tags";
import type { AppState } from "@/core/types";
import { emptyTree, withGroup, withTab } from "./helpers";

function searchFixture(): AppState {
  let tree = emptyTree("w1", 1);
  const g1 = withGroup(tree, {
    id: "g1",
    title: "Work",
    tags: ["work"],
  });
  const g2 = withGroup(g1.tree, {
    id: "g2",
    title: "Research",
    tags: ["research"],
    parentId: "g1",
  });
  const t1 = withTab(g2.tree, {
    id: "t1",
    tabId: 1,
    title: "Firefox Tab Groups",
    url: "https://example.com/firefox",
    favIconUrl: "https://example.com/favicon.ico",
    tags: ["read"],
    parentId: "g2",
  });
  const t2 = withTab(t1.tree, {
    id: "t2",
    tabId: 2,
    title: "Cooking Pasta",
    url: "https://recipes.test/pasta",
    parentId: "g1",
    discarded: true,
  });
  const t3 = withTab(t2.tree, {
    id: "t3",
    tabId: 3,
    title: "Firefox Tips",
    url: "https://mozilla.org/firefox",
    pinned: true,
  });
  let state = createInitialState();
  state.windows.w1 = t3.tree;
  state = addTagToNode(state, "w1", "t1", "docs", "url");

  const other = withTab(emptyTree("w2", 2), {
    id: "t4",
    tabId: 4,
    title: "Firefox Other Window",
    url: "https://other.test/firefox",
  });
  state.windows.w2 = other.tree;
  return state;
}

const options: {
  windowKey: string;
  activeTabId: number;
  scope: "window" | "all-windows";
} = { windowKey: "w1", activeTabId: 1, scope: "window" };

function ids(query: string, overrides: Partial<typeof options> = {}): string[] {
  return searchState(searchFixture(), query, {
    ...options,
    ...overrides,
  }).map((result) => result.doc.id);
}

describe("buildSearchDocs", () => {
  it("builds tab and group documents for the current window", () => {
    const docs = buildSearchDocs(searchFixture(), options);
    expect(docs).toHaveLength(5);
    expect(docs.find((doc) => doc.id === "t1")).toMatchObject({
      kind: "tab",
      groupPath: "Work / Research",
      tags: ["read", "work", "research", "docs"],
      active: true,
      favIconUrl: "https://example.com/favicon.ico",
    });
    expect(docs.find((doc) => doc.id === "g2")).toMatchObject({
      kind: "group",
      groupPath: "Work / Research",
      favIconUrl: "",
    });
  });
});

describe("searchState", () => {
  it("finds tabs by title", () => {
    expect(ids("firefox")).toEqual(expect.arrayContaining(["t1", "t3"]));
    expect(ids("firefox")).not.toContain("t4");
    const result = searchState(searchFixture(), "firefox", options).find(
      (candidate) => candidate.doc.id === "t1",
    );
    expect(result?.doc.favIconUrl).toBe("https://example.com/favicon.ico");
  });

  it("finds nodes by inherited tags", () => {
    expect(ids("@work")).toEqual(
      expect.arrayContaining(["g1", "g2", "t1", "t2"]),
    );
    expect(ids("@work")).not.toContain("t3");
    expect(ids("@research")).toEqual(expect.arrayContaining(["g2", "t1"]));
  });

  it("finds URL-scoped tags", () => {
    expect(ids("@docs")).toEqual(["t1"]);
  });

  it("filters by site and URL", () => {
    expect(ids("site:recipes.test")).toEqual(["t2"]);
    expect(ids("site:example.com")).toEqual(["t1"]);
    expect(ids("url:mozilla.org")).toEqual(["t3"]);
  });

  it("filters by group", () => {
    expect(ids("group:research")).toEqual(expect.arrayContaining(["g2", "t1"]));
  });

  it("filters by kind and state flags", () => {
    expect(ids("is:group")).toEqual(expect.arrayContaining(["g1", "g2"]));
    expect(ids("is:tab firefox")).toEqual(expect.arrayContaining(["t1", "t3"]));
    expect(ids("is:pinned")).toEqual(["t3"]);
    expect(ids("is:unloaded")).toEqual(["t2"]);
    expect(ids("is:tab", { scope: "all-windows" })).toHaveLength(4);
  });

  it("applies exclusions", () => {
    expect(ids("firefox -site:mozilla.org")).toEqual(["t1"]);
    expect(ids("firefox -is:tab")).toEqual([]);
  });

  it("searches all windows when requested", () => {
    const all = ids("firefox", { scope: "all-windows" });
    expect(all).toContain("t4");
  });

  it("returns nothing for an empty query", () => {
    expect(ids("   ")).toEqual([]);
  });

  it("boosts the active tab", () => {
    expect(ids("firefox")[0]).toBe("t1");
  });

  it("finds groups by title", () => {
    expect(ids("research")).toEqual(expect.arrayContaining(["g2", "t1"]));
  });
});
