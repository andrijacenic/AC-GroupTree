import { Show } from "solid-js";
import type { SidebarStore } from "../store";
import {
  CloseIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
} from "./Icons";

interface HeaderProps {
  store: SidebarStore;
  setSearchInput: (element: HTMLInputElement | undefined) => void;
}

export default function Header(props: HeaderProps) {
  const store = props.store;

  return (
    <header class="tn-header">
      <div class="tn-header-top">
        <span class="tn-brand">AC-GroupTree</span>
        <button
          type="button"
          class="tn-icon-button"
          aria-label="Create a new group"
          title="New group"
          onClick={() => void store.createGroup()}
        >
          <PlusIcon />
        </button>
        <button
          type="button"
          class="tn-icon-button"
          aria-label="Open AC-GroupTree options"
          title="AC-GroupTree options"
          onClick={() => store.openOptions()}
        >
          <SettingsIcon />
        </button>
      </div>

      <div class="tn-search-row">
        <span class="tn-search-icon" aria-hidden="true">
          <SearchIcon />
        </span>
        <input
          ref={(element) => props.setSearchInput(element)}
          class="tn-search-input"
          type="search"
          placeholder="Search tabs, groups, tags"
          aria-label="Search tabs, groups, and tags"
          value={store.searchQuery()}
          onInput={(event) => store.setSearchQuery(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              store.clearSearch();
            }
            if (event.key === "Enter" && store.activateFirstSearchResult()) {
              event.preventDefault();
            }
          }}
        />
        <Show when={store.searchQuery()}>
          <button
            type="button"
            class="tn-icon-button tn-clear-search"
            aria-label="Clear search"
            title="Clear search"
            onClick={() => store.clearSearch()}
          >
            <CloseIcon size={12} />
          </button>
        </Show>
        <button
          type="button"
          class="tn-scope-toggle"
          aria-pressed={store.searchScope() === "all-windows"}
          aria-label={
            store.searchScope() === "window"
              ? "Search scope: this window. Switch to all windows."
              : "Search scope: all windows. Switch to this window."
          }
          title="Toggle search scope"
          onClick={() => store.toggleSearchScope()}
        >
          {store.searchScope() === "window" ? "This window" : "All windows"}
        </button>
      </div>
    </header>
  );
}
