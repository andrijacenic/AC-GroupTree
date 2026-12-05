import { describe, expect, it } from "vitest";
import { isTabMuted, type BrowserTab } from "@/browser/api";

describe("isTabMuted", () => {
  it("reads Firefox mutedInfo before the legacy muted field", () => {
    const tab = {
      muted: false,
      mutedInfo: { muted: true },
    } as BrowserTab;

    expect(isTabMuted(tab)).toBe(true);
  });

  it("falls back to the legacy field and defaults to unmuted", () => {
    expect(isTabMuted({ muted: true } as BrowserTab)).toBe(true);
    expect(isTabMuted({ muted: false } as BrowserTab)).toBe(false);
    expect(isTabMuted({} as BrowserTab)).toBe(false);
  });
});
