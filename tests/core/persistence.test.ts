import { describe, expect, it } from "vitest";
import {
  cloneState,
  createInitialState,
  deserializeState,
  serializeState,
} from "@/core/persistence";
import { normalizeSettings, validateSettings } from "@/core/settings";
import { PersistenceError } from "@/core/errors";
import type { AppState } from "@/core/types";
import { emptyTree, withGroup, withTab } from "./helpers";

function populatedState(): AppState {
  const grouped = withGroup(emptyTree("w1", 1), {
    id: "g1",
    title: "Work",
    tags: ["work"],
    nativeGroupId: 10,
  });
  const tab = withTab(grouped.tree, {
    id: "t1",
    tabId: 1,
    parentId: "g1",
    title: "Docs",
    url: "https://example.com/docs",
    tags: ["read"],
  });
  const state = createInitialState();
  state.windows.w1 = tab.tree;
  state.tagRegistry.work = {
    name: "work",
    color: "blue",
    createdAt: 1,
    updatedAt: 1,
  };
  state.tagRegistry.read = {
    name: "read",
    color: "green",
    createdAt: 1,
    updatedAt: 1,
  };
  state.urlTags["https://example.com/docs"] = {
    tags: ["docs"],
    updatedAt: 1,
  };
  state.tombstones.deleted = { deletedAt: Date.now(), groupId: "g1" };
  const privateTree = emptyTree("private", 2);
  privateTree.isPrivate = true;
  state.windows.private = withTab(privateTree, {
    id: "p1",
    tabId: 99,
    title: "Private",
  }).tree;
  return state;
}

describe("persistence", () => {
  it("creates an empty state with defaults", () => {
    const state = createInitialState();
    expect(state.schemaVersion).toBe(1);
    expect(state.windows).toEqual({});
    expect(state.settings.appearance.mode).toBe("nova");
    expect(state.settings.data.persistPrivateWindows).toBe(false);
  });

  it("round-trips a populated state", () => {
    const state = populatedState();
    const raw = serializeState(state);
    expect(raw).not.toContain('"private"');
    const restored = deserializeState(raw);
    expect(restored.windows.w1.root).toEqual(["g1"]);
    expect(restored.windows.w1.nodes.t1).toMatchObject({
      title: "Docs",
      tags: ["read"],
    });
    expect(restored.windows.w1.nativeGroupMap).toEqual({ 10: "g1" });
    expect(restored.urlTags["https://example.com/docs"]?.tags).toEqual([
      "docs",
    ]);
    expect(restored.tagRegistry.work).toBeDefined();
  });

  it("rejects invalid JSON", () => {
    expect(() => deserializeState("{not json")).toThrow(PersistenceError);
  });

  it("rejects a newer schema version", () => {
    const state = populatedState();
    const raw = JSON.parse(serializeState(state)) as Record<string, unknown>;
    raw.schemaVersion = 999;
    expect(() => deserializeState(raw)).toThrow(/newer than supported/);
  });

  it("rejects an invalid tree", () => {
    const state = populatedState();
    const raw = JSON.parse(serializeState(state)) as {
      windows: Record<string, { root: string[] }>;
    };
    raw.windows.w1.root = [];
    expect(() => deserializeState(raw)).toThrow(/invalid/i);
  });

  it("normalizes missing or invalid settings", () => {
    const settings = normalizeSettings({
      appearance: { theme: "dark", density: "huge" },
      behavior: { maxGroupDepth: 99 },
      search: { resultLimit: 1 },
    });
    expect(settings.appearance.theme).toBe("dark");
    expect(settings.appearance.density).toBe("comfortable");
    expect(settings.appearance.tabStripMode).toBe(true);
    expect(settings.appearance.hideNativeTabs).toBe(true);
    expect(settings.onboarding.setupComplete).toBe(false);
    expect(settings.behavior.maxGroupDepth).toBe(8);
    expect(settings.search.resultLimit).toBe(20);
    expect(validateSettings(settings)).toEqual([]);
  });

  it("refuses to persist private windows in settings", () => {
    const settings = normalizeSettings({ data: { persistPrivateWindows: true } });
    expect(settings.data.persistPrivateWindows).toBe(false);
  });

  it("normalizes tab-strip mode as a boolean", () => {
    expect(
      normalizeSettings({ appearance: { tabStripMode: false } }).appearance
        .tabStripMode,
    ).toBe(false);
    expect(
      normalizeSettings({ appearance: { tabStripMode: "yes" } }).appearance
        .tabStripMode,
    ).toBe(true);
  });

  it("normalizes the native-tabs setting as a boolean", () => {
    expect(
      normalizeSettings({ appearance: { hideNativeTabs: false } }).appearance
        .hideNativeTabs,
    ).toBe(false);
    expect(
      normalizeSettings({ appearance: { hideNativeTabs: "no" } }).appearance
        .hideNativeTabs,
    ).toBe(true);
  });

  it("normalizes setup completion as a boolean", () => {
    expect(
      normalizeSettings({ onboarding: { setupComplete: true } }).onboarding
        .setupComplete,
    ).toBe(true);
    expect(
      normalizeSettings({ onboarding: { setupComplete: "yes" } }).onboarding
        .setupComplete,
    ).toBe(false);
  });

  it("clones private windows for in-memory use", () => {
    const state = populatedState();
    const clone = cloneState(state);
    expect(clone.windows.private).toBeDefined();
    expect(clone.windows.private.isPrivate).toBe(true);
    expect(clone.windows.w1).not.toBe(state.windows.w1);
  });

  it("prunes old tombstones on serialize", () => {
    const state = populatedState();
    state.tombstones.ancient = {
      deletedAt: Date.now() - 100 * 24 * 60 * 60 * 1000,
      groupId: null,
    };
    const restored = deserializeState(serializeState(state));
    expect(restored.tombstones.ancient).toBeUndefined();
    expect(restored.tombstones.deleted).toBeDefined();
  });
});
