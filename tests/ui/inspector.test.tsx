import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import Inspector from "@/sidebar/components/Inspector";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";
import { createTestStore } from "./fake-api";

function groupFixture(): PublicState {
  const group = withGroup(emptyTree("w1", 1), {
    id: "g1",
    title: "Work",
  });
  const tab = withTab(group.tree, {
    id: "t0",
    tabId: 1,
    title: "Visible tab",
    url: "https://example.com/visible",
  });
  const state = createInitialState();
  state.windows.w1 = tab.tree;
  return {
    state,
    windowKey: "w1",
    windowId: 1,
    activeTabId: 1,
  };
}

describe("Inspector group editor", () => {
  it("renames a new group created while another group is open", async () => {
    const { store, sent, cleanup } = createTestStore(groupFixture());
    try {
      await vi.waitFor(() => expect(store.tree()).not.toBeNull());
      store.editGroup("g1");
      expect(store.selectedId()).toBe("g1");

      render(() => <Inspector store={store} />);
      expect(screen.getByLabelText("Group name")).toHaveValue("Work");

      await store.createGroup();
      await vi.waitFor(() => expect(store.selectedId()).toBe("g-new"));
      expect(screen.getByLabelText("Group name")).toHaveValue("New group");

      const nameInput = screen.getByLabelText("Group name");
      const form = nameInput.closest("form");
      if (!form) throw new Error("rename form not found");
      fireEvent.input(nameInput, {
        target: { value: "Renamed group" },
      });
      fireEvent.submit(form);

      expect(
        sent.some(
          (entry) =>
            entry.command === "group:rename" &&
            entry.args.groupId === "g-new" &&
            entry.args.title === "Renamed group",
        ),
      ).toBe(true);
      expect(
        sent.some(
          (entry) =>
            entry.command === "group:rename" && entry.args.groupId === "g1",
        ),
      ).toBe(false);
    } finally {
      cleanup();
    }
  });
});
