import { fireEvent, render, screen } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import Header from "@/sidebar/components/Header";
import type { SidebarStore } from "@/sidebar/store";
import { DEFAULT_SETTINGS, type Settings } from "@/core/types";

function headerStore(setupComplete: boolean) {
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    onboarding: { setupComplete },
  };
  const openOptions = vi.fn();
  const store = {
    settings: () => settings,
    openOptions,
  } as unknown as SidebarStore;
  return { store, openOptions };
}

describe("Header", () => {
  it("shows the setup warning until setup is complete", () => {
    const { store, openOptions } = headerStore(false);
    render(() => <Header store={store} />);

    const warning = screen.getByRole("button", { name: "Setup incomplete" });
    expect(warning).toBeInTheDocument();
    fireEvent.click(warning);
    expect(openOptions).toHaveBeenCalledOnce();
  });

  it("hides the setup warning after completion", () => {
    const { store } = headerStore(true);
    render(() => <Header store={store} />);

    expect(
      screen.queryByRole("button", { name: "Setup incomplete" }),
    ).not.toBeInTheDocument();
  });
});
