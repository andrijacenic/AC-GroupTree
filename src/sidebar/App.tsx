import { Show, createEffect, onCleanup, onMount } from "solid-js";
import { createApi } from "./api";
import { createSidebarStore } from "./store";
import Header from "./components/Header";
import TreeView from "./components/TreeView";
import SearchResults from "./components/SearchResults";
import Inspector from "./components/Inspector";
import { CloseIcon, InfoIcon, PlusIcon } from "./components/Icons";

export default function App() {
  const store = createSidebarStore(createApi());
  let searchInput: HTMLInputElement | undefined;
  let appElement: HTMLDivElement | undefined;
  let stopListening = () => {};

  onMount(() => {
    stopListening = store.start();
    appElement?.focus();
  });
  onCleanup(() => stopListening());

  createEffect(() => {
    const target = store.scrollTarget();
    if (!target) return;
    window.setTimeout(() => {
      const element = document.getElementById(`tn-node-${target.nodeId}`);
      element?.scrollIntoView({ block: "nearest" });
      if (target.focus) {
        element?.focus({ preventScroll: true });
      }
      store.clearScrollTarget();
    }, 0);
  });

  function isInteractiveTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
      target.tagName === "INPUT" ||
      target.tagName === "TEXTAREA" ||
      target.tagName === "SELECT" ||
      target.tagName === "BUTTON" ||
      target.tagName === "A" ||
      target.isContentEditable
    );
  }

  function handleKeyDown(event: KeyboardEvent): void {
    const interactiveTarget = isInteractiveTarget(event.target);
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
      event.preventDefault();
      searchInput?.focus();
      searchInput?.select();
      return;
    }
    if (event.key === "Escape") {
      if (store.searchQuery()) {
        store.clearSearch();
      } else {
        store.select(null);
      }
      return;
    }
    if (interactiveTarget) return;
    if (event.key === "/") {
      event.preventDefault();
      searchInput?.focus();
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      store.selectRelative(1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      store.selectRelative(-1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      const first = store.rows()[0];
      if (first) store.select(first.node.id);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      const rows = store.rows();
      const last = rows[rows.length - 1];
      if (last) store.select(last.node.id);
      return;
    }
    if (event.key === "Enter") {
      const selected = store.selectedNode();
      if (!selected) return;
      event.preventDefault();
      if (selected.kind === "tab") {
        store.activateTab(selected.tabId);
      } else {
        store.toggleGroup(selected);
      }
    }
  }

  return (
    <div
      ref={(element) => {
        appElement = element;
      }}
      class="tn-app"
      classList={{
        "tn-tabstrip": store.settings().appearance.tabStripMode,
        "tn-density-compact":
          store.settings().appearance.density === "compact",
        "tn-density-spacious":
          store.settings().appearance.density === "spacious",
      }}
      tabIndex={-1}
      onKeyDown={(event) => handleKeyDown(event)}
    >
      <Header
        store={store}
        setSearchInput={(element) => {
          searchInput = element;
        }}
      />

      <Show when={store.error()}>
        <div class="tn-toast" role="alert">
          <span class="tn-toast-message">{store.error()}</span>
          <button
            type="button"
            class="tn-icon-button"
            aria-label="Dismiss error"
            title="Dismiss"
            onClick={() => store.dismissError()}
          >
            <CloseIcon size={12} />
          </button>
        </div>
      </Show>

      <main class="tn-main">
        <Show
          when={store.tree()}
          fallback={
            <div class="tn-loading" role="status">
              {store.loading()
                ? "Connecting to AC-GroupTree…"
                : "No window state available."}
            </div>
          }
        >
          <Show
            when={store.searchQuery().trim()}
            fallback={<TreeView store={store} />}
          >
            <SearchResults store={store} />
          </Show>
        </Show>
      </main>

      <Show
        when={
          !store.settings().appearance.tabStripMode || store.detailsOpen()
        }
      >
        <Inspector store={store} />
      </Show>

      <footer class="tn-status-bar">
        <span class="tn-status-counts">
          {store.stats().tabs} tab{store.stats().tabs === 1 ? "" : "s"}
          <span aria-hidden="true"> · </span>
          {store.stats().groups} group{store.stats().groups === 1 ? "" : "s"}
        </span>
        <span class="tn-spacer" />
        <Show when={store.settings().appearance.tabStripMode}>
          <button
            type="button"
            class="tn-icon-button"
            aria-label="Toggle tab details"
            aria-pressed={store.detailsOpen()}
            title="Details"
            onClick={() => store.toggleDetails()}
          >
            <InfoIcon size={13} />
          </button>
        </Show>
        <button
          type="button"
          class="tn-icon-button"
          aria-label="Create a new tab"
          title="New tab"
          onClick={() => void store.createTab()}
        >
          <PlusIcon size={13} />
        </button>
      </footer>
    </div>
  );
}
