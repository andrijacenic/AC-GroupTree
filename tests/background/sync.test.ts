import { describe, expect, it } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import {
  syncWindowToNative,
  takeNativeSnapshot,
} from "@/background/sync";
import { hydrateTreeFromNative, reconcileTree } from "@/core/native";
import { diffProjection } from "@/core/projection";
import {
  createGroup,
  findTabByTabId,
  moveNodeToParent,
} from "@/core/tree";

function syncOptions() {
  return { syncNativeTitles: true, syncNativeCollapse: true };
}

function simpleWindow() {
  const api = new FakeBrowser();
  const window = api.addWindow({ id: 1 });
  const tab1 = api.addTab({ windowId: window.id, title: "One" });
  const tab2 = api.addTab({ windowId: window.id, title: "Two" });
  const tab3 = api.addTab({ windowId: window.id, title: "Three" });
  return { api, window, tab1, tab2, tab3 };
}

describe("takeNativeSnapshot", () => {
  it("maps tabs and groups", async () => {
    const api = new FakeBrowser();
    const window = api.addWindow({ id: 1 });
    const group = api.addGroup({
      windowId: window.id,
      title: "Work",
      color: "red",
      collapsed: true,
    });
    const tab = api.addTab({ windowId: window.id, title: "Docs" });
    api.assignTabToGroup(tab.id, group.id);
    const snapshot = await takeNativeSnapshot(api, window.id);
    expect(snapshot.tabs).toHaveLength(1);
    expect(snapshot.tabs[0]).toMatchObject({
      id: tab.id,
      groupId: group.id,
      title: "Docs",
    });
    expect(snapshot.groups[0]).toMatchObject({
      id: group.id,
      title: "Work",
      color: "red",
      collapsed: true,
    });
  });
});

describe("syncWindowToNative", () => {
  it("is a no-op when the tree already matches native state", async () => {
    const { api, window, tab1, tab2, tab3 } = simpleWindow();
    const group = api.addGroup({ windowId: window.id, title: "Work" });
    api.assignTabToGroup(tab1.id, group.id);
    api.assignTabToGroup(tab2.id, group.id);
    const snapshot = await takeNativeSnapshot(api, window.id);
    const hydrated = hydrateTreeFromNative("w1", snapshot);
    const result = await syncWindowToNative(
      api,
      hydrated.tree,
      window.id,
      syncOptions(),
    );
    expect(result.plan.createGroups).toEqual([]);
    expect(result.plan.updateGroups).toEqual([]);
    expect(result.plan.addTabsToGroup).toEqual([]);
    expect(result.plan.ungroupTabIds).toEqual([]);
    expect(result.applied.warnings).toEqual([]);
    expect((await api.tabs.get(tab3.id)).groupId).toBe(-1);
  });

  it("creates a native group for a virtual AC-GroupTree group", async () => {
    const { api, window, tab1, tab2, tab3 } = simpleWindow();
    const snapshot = await takeNativeSnapshot(api, window.id);
    let tree = hydrateTreeFromNative("w1", snapshot).tree;
    const group = createGroup(tree, { id: "g1", title: "Read", color: "red" });
    tree = group.tree;
    const tab3Node = findTabByTabId(tree, tab3.id);
    if (!tab3Node) throw new Error("missing tab");
    tree = moveNodeToParent(tree, tab3Node.id, "g1", 0);

    const result = await syncWindowToNative(api, tree, window.id, syncOptions());
    expect(result.plan.createGroups).toHaveLength(1);
    expect(result.applied.createdGroups).toHaveLength(1);
    const nativeId = result.applied.createdGroups[0].nativeGroupId;
    expect((await api.tabs.get(tab3.id)).groupId).toBe(nativeId);
    expect(await api.tabGroups.get(nativeId)).toMatchObject({
      title: "Read",
      color: "red",
    });
    const remaining = await api.tabs.get(tab1.id);
    const other = await api.tabs.get(tab2.id);
    expect(remaining.groupId).toBe(-1);
    expect(other.groupId).toBe(-1);
  });

  it("does not move mixed grouped and ungrouped tabs during group creation", async () => {
    const { api, window, tab3 } = simpleWindow();
    const moved: number[] = [];
    api.tabs.onMoved.addListener((tabId) => {
      moved.push(tabId);
    });
    const snapshot = await takeNativeSnapshot(api, window.id);
    let tree = hydrateTreeFromNative("w1", snapshot).tree;
    const group = createGroup(tree, { id: "g1", title: "Read" });
    tree = group.tree;
    const tab3Node = findTabByTabId(tree, tab3.id);
    if (!tab3Node) throw new Error("missing tab");
    tree = moveNodeToParent(tree, tab3Node.id, "g1", 0);
    await syncWindowToNative(api, tree, window.id, syncOptions());
    expect(moved).toEqual([]);
  });

  it("updates native group title, color, and collapse", async () => {
    const { api, window, tab1 } = simpleWindow();
    const group = api.addGroup({
      windowId: window.id,
      title: "Before",
      color: "blue",
    });
    api.assignTabToGroup(tab1.id, group.id);
    const snapshot = await takeNativeSnapshot(api, window.id);
    let tree = hydrateTreeFromNative("w1", snapshot).tree;
    const groupNode = findTabByTabId(tree, tab1.id);
    expect(groupNode).toBeDefined();
    const treeGroup = Object.values(tree.nodes).find(
      (node) => node.kind === "group",
    );
    if (!treeGroup) throw new Error("missing group");
    tree.nodes[treeGroup.id] = {
      ...treeGroup,
      title: "After",
      color: "green",
      collapsed: true,
    };
    const result = await syncWindowToNative(api, tree, window.id, syncOptions());
    expect(result.plan.updateGroups).toHaveLength(1);
    expect(await api.tabGroups.get(group.id)).toMatchObject({
      title: "After",
      color: "green",
      collapsed: true,
    });
  });

  it("ungroups tabs when a group becomes detached", async () => {
    const { api, window, tab1, tab2 } = simpleWindow();
    const group = api.addGroup({ windowId: window.id, title: "Work" });
    api.assignTabToGroup(tab1.id, group.id);
    api.assignTabToGroup(tab2.id, group.id);
    const snapshot = await takeNativeSnapshot(api, window.id);
    const hydrated = hydrateTreeFromNative("w1", snapshot).tree;
    const treeGroup = Object.values(hydrated.nodes).find(
      (node) => node.kind === "group",
    );
    if (!treeGroup) throw new Error("missing group");
    const detachedTree = {
      ...hydrated,
      nodes: {
        ...hydrated.nodes,
        [treeGroup.id]: {
          ...treeGroup,
          detached: true,
          nativeGroupId: null,
        },
      },
      nativeGroupMap: {},
    };
    const result = await syncWindowToNative(
      api,
      detachedTree,
      window.id,
      syncOptions(),
    );
    expect(result.plan.obsoleteNativeGroupIds).toEqual([group.id]);
    expect((await api.tabs.get(tab1.id)).groupId).toBe(-1);
    expect((await api.tabs.get(tab2.id)).groupId).toBe(-1);
  });

  it("lets a reconcile adopt a group that sync just created", async () => {
    const { api, window, tab3 } = simpleWindow();
    const snapshot = await takeNativeSnapshot(api, window.id);
    let tree = hydrateTreeFromNative("w1", snapshot).tree;
    const group = createGroup(tree, { id: "g1", title: "Read", color: "red" });
    tree = group.tree;
    const tab3Node = findTabByTabId(tree, tab3.id);
    if (!tab3Node) throw new Error("missing tab");
    tree = moveNodeToParent(tree, tab3Node.id, "g1", 0);

    const result = await syncWindowToNative(api, tree, window.id, syncOptions());
    const reconciled = reconcileTree(tree, result.snapshot);
    expect(reconciled.tree.nodes.g1).toMatchObject({
      nativeGroupId: result.applied.createdGroups[0].nativeGroupId,
      detached: false,
    });
  });

  it("does not project pinned tabs into groups", async () => {
    const api = new FakeBrowser();
    const window = api.addWindow({ id: 1 });
    const pinned = api.addTab({
      windowId: window.id,
      title: "Pinned",
      pinned: true,
    });
    const normal = api.addTab({ windowId: window.id, title: "Normal" });
    const snapshot = await takeNativeSnapshot(api, window.id);
    let tree = hydrateTreeFromNative("w1", snapshot).tree;
    const group = createGroup(tree, { id: "g1", title: "Work" });
    tree = group.tree;
    const normalNode = findTabByTabId(tree, normal.id);
    if (!normalNode) throw new Error("missing normal tab");
    tree = moveNodeToParent(tree, normalNode.id, "g1", 0);
    const plan = diffProjection(tree, snapshot);
    expect(plan.createGroups[0]?.tabIds ?? []).not.toContain(pinned.id);
    expect(plan.createGroups[0]?.tabIds).toEqual([normal.id]);
    expect(plan.ungroupTabIds).not.toContain(pinned.id);
    expect(plan.desiredOrder[0]).toBe(pinned.id);
    void normal;
  });
});
