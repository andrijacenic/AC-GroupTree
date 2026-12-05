import { createRoot } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import { createSidebarStore } from "@/sidebar/store";
import type { SidebarApi } from "@/sidebar/api";
import { createInitialState } from "@/core/persistence";
import { cloneWindowTree } from "@/core/tree";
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
    menus: null,
    send: async (command: string, args: Record<string, unknown> = {}) => {
      sent.push({ command, args });
      if (command === "group:collapse") {
        const groupId = String(args.groupId);
        const collapsed = args.collapsed === true;
        const tree = cloneWindowTree(current.state.windows.w1);
        const group = tree.nodes[groupId];
        if (group && group.kind === "group") {
          tree.nodes[groupId] = { ...group, collapsed };
        }
        current = {
          ...current,
          state: {
            ...current.state,
            windows: { ...current.state.windows, w1: tree },
          },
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
    subscribeMenuActions: () => () => {},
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
