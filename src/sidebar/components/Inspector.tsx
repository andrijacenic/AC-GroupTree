import {
  For,
  Show,
  createEffect,
  createMemo,
  createSignal,
  on,
} from "solid-js";
import type { GroupNode, TabNode, TagScope, TreeNode } from "@/core/types";
import { GROUP_COLORS } from "@/core/types";
import { getHostname, tagColor } from "@/core/tags";
import type { SidebarStore } from "../store";
import {
  CloseIcon,
  NewTabIcon,
  TagIcon,
  TrashIcon,
} from "./Icons";

interface InspectorProps {
  store: SidebarStore;
}

export default function Inspector(props: InspectorProps) {
  const store = props.store;
  const node = () => store.selectedNode();

  function tagColorFor(tag: string): string {
    return store.tagRegistry()[tag]?.color ?? tagColor(tag);
  }

  function GroupDetails(props: { group: GroupNode }) {
    const group = props.group;
    const tabs = () => store.descendantTabCount(group.id);
    let titleInput: HTMLInputElement | undefined;

    createEffect(() => {
      if (store.pendingRenameId() !== group.id) return;
      window.setTimeout(() => {
        titleInput?.focus();
        titleInput?.select();
        store.clearPendingRename();
      }, 0);
    });

    function requestDelete(closeTabs: boolean): void {
      const count = tabs();
      const threshold =
        store.settings().behavior.closeGroupConfirmThreshold;
      const warning =
        count > 0 && closeTabs
          ? `Delete “${group.title}”? This closes ${count} tab${
              count === 1 ? "" : "s"
            } in the group.`
          : count > 0
            ? `Delete “${group.title}” and keep its ${count} tab${
                count === 1 ? "" : "s"
              }?`
            : `Delete “${group.title}”?`;
      if (!window.confirm(warning)) return;
      if (
        closeTabs &&
        count > 0 &&
        count > threshold &&
        !window.confirm(
          `“${group.title}” contains ${count} tabs. Permanently close all of them?`,
        )
      ) {
        return;
      }
      store.deleteGroup(group.id, closeTabs);
    }

    return (
      <div class="tn-inspector-section">
        <p class="tn-inspector-path">{store.groupPathFor(group.id)}</p>

        <form
          class="tn-rename-form"
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            store.renameGroup(group.id, String(data.get("title") ?? ""));
          }}
        >
          <input
            ref={(element) => {
              titleInput = element;
            }}
            class="tn-input"
            name="title"
            value={group.title}
            aria-label="Group name"
            maxLength={120}
          />
          <button type="submit" class="tn-button">
            Rename
          </button>
        </form>

        <div class="tn-field">
          <span class="tn-field-label">Color</span>
          <div class="tn-color-picker" role="group" aria-label="Group color">
            <For each={GROUP_COLORS}>
              {(color) => (
                <button
                  type="button"
                  class="tn-color-swatch"
                  style={`--tn-swatch:var(--tn-group-${color})`}
                  aria-label={`Set group color to ${color}`}
                  aria-pressed={group.color === color}
                  title={color}
                  onClick={() => store.setGroupColor(group.id, color)}
                />
              )}
            </For>
          </div>
        </div>

        <div class="tn-action-grid">
          <button
            type="button"
            class="tn-button"
            aria-pressed={group.collapsed}
            onClick={() => store.toggleGroup(group)}
          >
            {group.collapsed ? "Expand group" : "Collapse group"}
          </button>
          <Show
            when={group.parentId === null}
            fallback={
              <span class="tn-nested-note">
                Nested groups live only in AC-GroupTree.
              </span>
            }
          >
            <button
              type="button"
              class="tn-button"
              aria-pressed={group.detached}
              onClick={() => store.setGroupDetached(group.id, !group.detached)}
            >
              {group.detached ? "Attach native sync" : "Detach native sync"}
            </button>
          </Show>
          <button
            type="button"
            class="tn-button"
            onClick={() => void store.createTab(group.id)}
          >
            <NewTabIcon size={12} /> New tab in group
          </button>
        </div>

        <button
          type="button"
          class="tn-button tn-button-danger tn-delete-group"
          onClick={() => requestDelete(true)}
        >
          <TrashIcon size={12} /> Delete group and close tabs
        </button>
        <button
          type="button"
          class="tn-button tn-delete-group"
          onClick={() => requestDelete(false)}
        >
          Delete group, keep tabs
        </button>
      </div>
    );
  }

  function TabDetails(props: { tab: TabNode }) {
    const tab = props.tab;
    const host = () => getHostname(tab.url) || tab.url;
    return (
      <div class="tn-inspector-section">
        <p class="tn-inspector-path" title={tab.url}>
          {host()}
        </p>
        <div class="tn-action-grid">
          <button
            type="button"
            class="tn-button tn-button-primary"
            onClick={() => store.activateTab(tab.tabId)}
          >
            Activate tab
          </button>
          <button
            type="button"
            class="tn-button"
            onClick={() => store.closeTab(tab)}
          >
            Close tab
          </button>
          <Show when={tab.parentId}>
            <button
              type="button"
              class="tn-button"
              onClick={() => void store.createTab(tab.parentId)}
            >
              <NewTabIcon size={12} /> New tab in group
            </button>
          </Show>
        </div>
      </div>
    );
  }

  function TagEditor(props: { node: TreeNode }) {
    const [scope, setScope] = createSignal<TagScope>(
      props.node.kind === "tab"
        ? store.settings().tags.defaultTabTagScope
        : "tab",
    );
    const [draft, setDraft] = createSignal("");

    createEffect(
      on(
        () => props.node.id,
        () => {
          setScope(
            props.node.kind === "tab"
              ? store.settings().tags.defaultTabTagScope
              : "tab",
          );
          setDraft("");
      }),
    );

    const tags = () => {
      const current = props.node;
      if (current.kind === "tab" && scope() === "url") {
        return store.urlTagsFor(current.url);
      }
      return current.tags;
    };

    const suggestions = createMemo(() => {
      const prefix = draft().trim().toLowerCase();
      const existing = new Set(tags());
      return Object.keys(store.tagRegistry())
        .filter(
          (tag) =>
            !existing.has(tag) &&
            (!prefix || tag.toLowerCase().includes(prefix)),
        )
        .sort((a, b) => a.localeCompare(b))
        .slice(0, 8);
    });

    function submitTag(raw: string): void {
      const tag = raw.trim();
      if (!tag) return;
      store.addTag(props.node, tag, scope());
      setDraft("");
    }

    return (
      <div class="tn-tag-editor">
        <div class="tn-tag-editor-head">
          <span class="tn-field-label">
            <TagIcon size={12} /> Tags
          </span>
          <Show when={props.node.kind === "tab"}>
            <div
              class="tn-scope-switch"
              role="group"
              aria-label="Tag scope for new tags"
            >
              <button
                type="button"
                aria-pressed={scope() === "tab"}
                onClick={() => setScope("tab")}
              >
                Tab
              </button>
              <button
                type="button"
                aria-pressed={scope() === "url"}
                onClick={() => setScope("url")}
              >
                URL
              </button>
            </div>
          </Show>
        </div>

        <Show when={props.node.kind === "tab"}>
          <p class="tn-scope-hint">
            {scope() === "tab"
              ? "New tags apply to this tab only."
              : "New tags apply to every tab with this URL."}
          </p>
        </Show>

        <div class="tn-tag-list" aria-label="Current tags">
          <For each={tags()}>
            {(tag) => (
              <span
                class="tn-tag-chip tn-tag-chip-removable"
                style={`--tn-tag-color:${tagColorFor(tag)}`}
              >
                {tag}
                <button
                  type="button"
                  class="tn-tag-remove"
                  aria-label={`Remove tag ${tag}`}
                  title={`Remove ${tag}`}
                  onClick={() => store.removeTag(props.node, tag, scope())}
                >
                  <CloseIcon size={9} />
                </button>
              </span>
            )}
          </For>
          <Show when={tags().length === 0}>
            <span class="tn-muted">No tags yet.</span>
          </Show>
        </div>

        <form
          class="tn-tag-form"
          onSubmit={(event) => {
            event.preventDefault();
            submitTag(draft());
          }}
        >
          <input
            class="tn-input"
            value={draft()}
            list="tn-tag-suggestions"
            placeholder="Add a tag…"
            aria-label="Add a tag"
            onInput={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Backspace" && draft() === "") {
                const current = tags();
                if (current.length > 0) {
                  event.preventDefault();
                  store.removeTag(
                    props.node,
                    current[current.length - 1],
                    scope(),
                  );
                }
              }
            }}
          />
          <button type="submit" class="tn-button" aria-label="Add tag">
            Add
          </button>
        </form>
        <datalist id="tn-tag-suggestions">
          <For each={suggestions()}>
            {(tag) => <option value={tag} />}
          </For>
        </datalist>

        <Show when={suggestions().length > 0}>
          <div class="tn-suggestions" aria-label="Tag suggestions">
            <For each={suggestions()}>
              {(tag) => (
                <button
                  type="button"
                  class="tn-suggestion"
                  onClick={() => submitTag(tag)}
                >
                  <span
                    class="tn-suggestion-dot"
                    style={`--tn-tag-color:${tagColorFor(tag)}`}
                    aria-hidden="true"
                  />
                  {tag}
                </button>
              )}
            </For>
          </div>
        </Show>
      </div>
    );
  }

  return (
    <Show when={node()}>
      <aside class="tn-inspector" aria-label="Selection details">
        <div class="tn-inspector-head">
          <span class="tn-inspector-kind">
            {node()?.kind === "group" ? "Group" : "Tab"}
          </span>
          <h2 class="tn-inspector-title">
            {node()?.kind === "group"
              ? (node() as GroupNode).title
              : (node() as TabNode).title ||
                getHostname((node() as TabNode).url) ||
                "Untitled tab"}
          </h2>
          <button
            type="button"
            class="tn-icon-button"
            aria-label="Close details"
            title="Close details"
            onClick={() => store.select(null)}
          >
            <CloseIcon size={12} />
          </button>
        </div>

        <Show
          when={node()?.kind === "group"}
          fallback={<TabDetails tab={node() as TabNode} />}
        >
          <GroupDetails group={node() as GroupNode} />
        </Show>

        <Show when={node()}>
          <TagEditor node={node() as TreeNode} />
        </Show>
      </aside>
    </Show>
  );
}
