import { createRoot } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { createSidebarStore } from "@/sidebar/store";
import type { SidebarApi } from "@/sidebar/api";
import { createInitialState } from "@/core/persistence";
import {
  cloneWindowTree,
  createGroup as createTreeGroup,
  getDescendantGroups,
} from "@/core/tree";
import type { WindowTree } from "@/core/types";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";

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

function createFakeApi(initialState: PublicState): {
  api: SidebarApi;
  emitState: (next: PublicState) => void;
  sent: Array<{ command: string; args: Record<string, unknown> }>;
  sidebarClosed: () => boolean;
} {
  let current = initialState;
  let sidebarClosed = false;
  const listeners = new Set<(state: PublicState) => void>();
  const sent: Array<{ command: string; args: Record<string, unknown> }> = [];
  const api = {
    available: true,
    send: async (command: string, args: Record<string, unknown> = {}) => {
      sent.push({ command, args });
      if (command === "group:collapse") {
        const groupId = String(args.groupId);
        const collapsed = args.collapsed === true;
        const tree = cloneWindowTree(current.state.windows.w1);
        const group = tree.nodes[groupId];
        if (group && group.kind === "group") {
          const targetIds =
            args.scope === "all"
              ? Object.values(tree.nodes)
                  .filter((node) => node.kind === "group")
                  .map((node) => node.id)
              : args.scope === "descendants"
                ? getDescendantGroups(tree, groupId).map((node) => node.id)
                : [groupId];
          for (const targetId of targetIds) {
            const target = tree.nodes[targetId];
            if (target && target.kind === "group") {
              tree.nodes[targetId] = { ...target, collapsed };
            }
          }
        }
        current = {
          ...current,
          state: {
            ...current.state,
            windows: { ...current.state.windows, w1: tree },
          },
        };
      } else if (command === "group:create") {
        const tree = cloneWindowTree(current.state.windows.w1);
        const created = createTreeGroup(tree, {
          id: "g-new",
          title: "New group",
          parentId: typeof args.parentId === "string" ? args.parentId : null,
        });
        current = {
          ...current,
          state: {
            ...current.state,
            windows: { ...current.state.windows, w1: created.tree },
          },
        };
        return {
          ok: true,
          data: { groupId: created.group.id },
          publicState: current,
        };
      }
      return { ok: true, publicState: current };
    },
    currentWindowId: async () => 1,
    closeSidebar: async () => {
      sidebarClosed = true;
    },
    getState: async () => ({ ok: true, publicState: current }),
    subscribe: (listener: (state: PublicState) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  } as unknown as SidebarApi;
  return {
    api,
    emitState: (next) => {
      current = next;
      for (const listener of listeners) listener(next);
    },
    sent,
    sidebarClosed: () => sidebarClosed,
  };
}

function createTestStore(initialState: PublicState) {
  const fake = createFakeApi(initialState);
  let dispose!: () => void;
  const store = createRoot((cleanup) => {
    dispose = cleanup;
    return createSidebarStore(fake.api);
  });
  const stop = store.start();
  return {
    store,
    sent: fake.sent,
    emitState: fake.emitState,
    sidebarClosed: fake.sidebarClosed,
    cleanup: () => {
      stop();
      dispose();
    },
  };
}

describe("sidebar store reveal", () => {
  it("expands collapsed ancestors when the active tab changes", async () => {
    const { initialState } = hiddenTabFixture();
    const { store, sent, emitState, cleanup } = createTestStore(initialState);
    try {
      await vi.waitFor(() => expect(store.tree()).not.toBeNull());
      expect(store.rows().map((row) => row.node.id)).not.toContain("t1");
      expect(store.selectedId()).toBeNull();

      emitState({ ...initialState, activeTabId: 2 });

      await vi.waitFor(() => {
        expect(store.rows().map((row) => row.node.id)).toContain("t1");
        expect(store.scrollTarget()).toEqual({ nodeId: "t1", focus: false });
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
        expect(store.tree()?.nodes.g2).toMatchObject({ collapsed: true });
        expect(store.tree()?.nodes.g3).toMatchObject({ collapsed: true });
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
      expect(store.scrollTarget()).toEqual({ nodeId: "t1", focus: false });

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
      expect(store.scrollTarget()).toEqual({ nodeId: "g1", focus: false });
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
            entry.command === "group:create" && entry.args.parentId === "g1",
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
      if (!group || group.kind !== "group") throw new Error("missing group");

      store.requestDeleteGroup(group, false);

      expect(confirm).toHaveBeenCalledWith(
        'Delete “Work” and keep its 1 tab?',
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
