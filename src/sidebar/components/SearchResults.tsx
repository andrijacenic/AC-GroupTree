import { For, Show, createMemo } from "solid-js";
import type { SearchResult } from "@/core/types";
import { tagColor } from "@/core/tags";
import type { SidebarStore } from "../store";
import { FolderIcon, PageIcon, PinIcon } from "./Icons";

interface SearchResultsProps {
  store: SidebarStore;
}

function highlight(text: string, query: string) {
  const terms = query
    .split(/\s+/)
    .map((token) =>
      token
        .replace(/^-/, "")
        .replace(/^[#@]/, "")
        .replace(/^(?:site|group|type|is):.*$/i, ""),
    )
    .filter((token) => token.length > 1);
  if (terms.length === 0) return text;
  const lower = text.toLocaleLowerCase();
  const term = terms.find((candidate) =>
    lower.includes(candidate.toLocaleLowerCase()),
  );
  if (!term) return text;
  const index = lower.indexOf(term.toLocaleLowerCase());
  return (
    <>
      {text.slice(0, index)}
      <mark>{text.slice(index, index + term.length)}</mark>
      {text.slice(index + term.length)}
    </>
  );
}

export default function SearchResults(props: SearchResultsProps) {
  const store = props.store;
  const groupResults = createMemo(() =>
    store
      .searchResults()
      .filter(
        (result) =>
          result.doc.kind === "group" &&
          result.doc.windowKey === store.windowKey(),
      ),
  );
  const tabResults = createMemo(() =>
    store.searchResults().filter((result) => result.doc.kind === "tab"),
  );

  function tagColorFor(tag: string): string {
    return store.tagRegistry()[tag]?.color ?? tagColor(tag);
  }

  function openResult(result: SearchResult): void {
    const doc = result.doc;
    if (doc.kind === "tab") {
      store.select(doc.id);
      if (doc.tabId !== null) store.activateTab(doc.tabId);
    } else {
      void store.revealGroup(doc.id);
    }
  }

  function ResultRow(props: { result: SearchResult }) {
    const doc = props.result.doc;
    const isGroup = doc.kind === "group";
    return (
      <button
        type="button"
        class="tn-result-row"
        onClick={() => openResult(props.result)}
      >
        <span class="tn-result-icon" aria-hidden="true">
          <Show when={isGroup} fallback={<PageIcon size={15} />}>
            <FolderIcon size={15} />
          </Show>
        </span>
        <span class="tn-result-body">
          <span class="tn-result-title">
            {highlight(doc.title || doc.url || "Untitled", store.searchQuery())}
          </span>
          <span class="tn-result-meta">
            <Show
              when={isGroup}
              fallback={
                <>
                  <Show when={doc.groupPath}>
                    <span class="tn-result-path">{doc.groupPath}</span>
                  </Show>
                  <Show when={!doc.groupPath && (doc.host || doc.url)}>
                    <span class="tn-result-path">{doc.host || doc.url}</span>
                  </Show>
                </>
              }
            >
              <span>
                Group · {store.descendantTabCount(doc.id)} tab
                {store.descendantTabCount(doc.id) === 1 ? "" : "s"}
              </span>
            </Show>
            <For each={doc.tags.slice(0, 3)}>
              {(tag) => (
                <span
                  class="tn-tag-chip tn-tag-chip-static"
                  style={`--tn-tag-color:${tagColorFor(tag)}`}
                >
                  {tag}
                </span>
              )}
            </For>
          </span>
        </span>
        <Show when={doc.pinned}>
          <span class="tn-result-pin" title="Pinned" aria-label="Pinned">
            <PinIcon size={12} />
          </span>
        </Show>
      </button>
    );
  }

  return (
    <div class="tn-search-results" aria-label="Search results">
      <Show
        when={!store.searchLoading()}
        fallback={<div class="tn-search-status">Searching…</div>}
      >
        <Show
          when={store.searchResults().length > 0}
          fallback={
            <div class="tn-empty tn-search-empty">
              <h2>No matches for “{store.searchQuery().trim()}”</h2>
              <p>
                Try a title, URL, <code>#tag</code>, <code>group:name</code>,{" "}
                <code>site:example.com</code>, or <code>is:pinned</code>.
              </p>
              <button
                type="button"
                class="tn-button"
                onClick={() => store.clearSearch()}
              >
                Clear search
              </button>
            </div>
          }
        >
          <Show when={groupResults().length > 0}>
            <h2 class="tn-search-section">Groups</h2>
            <For each={groupResults()}>
              {(result) => <ResultRow result={result} />}
            </For>
          </Show>
          <Show when={tabResults().length > 0}>
            <h2 class="tn-search-section">Tabs</h2>
            <For each={tabResults()}>
              {(result) => <ResultRow result={result} />}
            </For>
          </Show>
        </Show>
      </Show>
      <footer class="tn-search-footer">
        <span>
          {store.searchResults().length} result
          {store.searchResults().length === 1 ? "" : "s"}
        </span>
        <span aria-hidden="true">·</span>
        <span>
          {store.searchScope() === "window" ? "This window" : "All windows"}
        </span>
      </footer>
    </div>
  );
}
