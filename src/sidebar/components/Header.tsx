import { Show } from "solid-js";
import type { SidebarStore } from "../store";
import {
  CloseIcon,
  NewTabIcon,
  PlusIcon,
  SearchIcon,
  SettingsIcon,
  WarningIcon,
} from "./Icons";

const REPOSITORY_URL = "https://github.com/andrijacenic/AC-GroupTree";

interface HeaderProps {
  store: SidebarStore;
}

export default function Header(props: HeaderProps) {
  const store = props.store;

  return (
    <header class="tn-header">
      <div class="tn-header-top">
        <a
          class="tn-brand-link"
          href={REPOSITORY_URL}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Open AC-GroupTree on GitHub"
          title="AC-GroupTree on GitHub"
        >
          <img
            class="tn-brand-icon"
            src="/icons/icon.svg"
            alt=""
            aria-hidden="true"
          />
        </a>
        <button
          type="button"
          class="tn-icon-button tn-search-button"
          aria-label="Open quick search"
          title="Quick search"
          onClick={() => store.openQuickSearch()}
        >
          <SearchIcon />
        </button>
        <Show when={!store.settings().onboarding.setupComplete}>
          <button
            type="button"
            class="tn-icon-button tn-setup-warning"
            aria-label="Setup incomplete"
            title="Setup incomplete: open options for setup instructions"
            onClick={() => store.openOptions()}
          >
            <WarningIcon />
          </button>
        </Show>
        <span class="tn-header-spacer" />
        <button
          type="button"
          class="tn-icon-button tn-new-tab-button"
          aria-label="Create a new tab"
          title="New tab"
          onClick={() => void store.createTab()}
        >
          <NewTabIcon />
        </button>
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
        <button
          type="button"
          class="tn-icon-button tn-sidebar-close"
          aria-label="Close sidebar"
          title="Close sidebar"
          onClick={() => store.closeSidebar()}
        >
          <CloseIcon />
        </button>
      </div>
    </header>
  );
}
