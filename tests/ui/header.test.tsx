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
  const createTab = vi.fn();
  const createGroup = vi.fn();
  const store = {
    settings: () => settings,
    openOptions,
    createTab,
    createGroup,
  } as unknown as SidebarStore;
  return { store, openOptions, createTab, createGroup };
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

  it("creates a tab from the plain plus button", () => {
    const { store, createTab, createGroup } = headerStore(true);
    render(() => <Header store={store} />);

    const plusButton = screen
      .getAllByRole("button")
      .find((button) =>
        [...button.querySelectorAll("path")].some(
          (path) => path.getAttribute("d") === "M8 3.5v9M3.5 8h9",
        ),
      );
    if (!plusButton) throw new Error("plain plus button not found");

    fireEvent.click(plusButton);

    expect(createTab).toHaveBeenCalledOnce();
    expect(createGroup).not.toHaveBeenCalled();
  });
});
