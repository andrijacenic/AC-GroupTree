import { For, Show, createSignal, onCleanup, onMount } from "solid-js";
import type {
  GroupColor,
  GroupNode,
  TabNode,
  TreeNode,
} from "@/core/types";
import { getHostname, tagColor } from "@/core/tags";
import type { SidebarStore } from "../store";
import {
  ChevronIcon,
  CloseIcon,
  MutedIcon,
  PageIcon,
  PinIcon,
  NewTabIcon,
  SpeakerIcon,
  UnloadedIcon,
} from "./Icons";
import GroupPicker from "./GroupPicker";
import GroupContextMenu from "./GroupContextMenu";
import TabContextMenu from "./TabContextMenu";

type DropPosition = "before" | "after" | "into";
type RowDragEvent = DragEvent & { currentTarget: HTMLDivElement };

interface TreeViewProps {
  store: SidebarStore;
}

function dropPositionFor(event: RowDragEvent, node: TreeNode): DropPosition {
  const rect = event.currentTarget.getBoundingClientRect();
  const ratio = rect.height
    ? (event.clientY - rect.top) / rect.height
    : 0.5;
  if (node.kind === "group") {
    if (ratio < 0.28) return "before";
    if (ratio > 0.72) return "after";
    return "into";
  }
  return ratio < 0.5 ? "before" : "after";
}

export default function TreeView(props: TreeViewProps) {
  const store = props.store;
  let dragId: string | null = null;
  const [overId, setOverId] = createSignal<string | null>(null);
  const [dropPosition, setDropPosition] = createSignal<DropPosition>("before");
  const [rootDrop, setRootDrop] = createSignal(false);
  const [groupMenu, setGroupMenu] = createSignal<{
    group: GroupNode;
    x: number;
    y: number;
  } | null>(null);
  const [tabMenu, setTabMenu] = createSignal<{
    tab: TabNode;
    x: number;
    y: number;
  } | null>(null);

  function tagColorFor(tag: string): string {
    return store.tagRegistry()[tag]?.color ?? tagColor(tag);
  }

  function handleDragStart(event: RowDragEvent, node: TreeNode): void {
    event.stopPropagation();
    dragId = node.id;
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = "move";
      event.dataTransfer.setData("text/plain", node.id);
    }
  }

  function handleDragOver(event: RowDragEvent, node: TreeNode): void {
    event.stopPropagation();
    event.preventDefault();
    if (!dragId) return;
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    setRootDrop(false);
    if (overId() !== node.id) setOverId(node.id);
    setDropPosition(dropPositionFor(event, node));
  }

  function handleDragLeave(event: RowDragEvent, node: TreeNode): void {
    event.stopPropagation();
    const related = event.relatedTarget as Node | null;
    if (related && event.currentTarget.contains(related)) return;
    if (overId() === node.id) setOverId(null);
  }

  function handleDrop(event: RowDragEvent, node: TreeNode): void {
    event.stopPropagation();
    event.preventDefault();
    const source =
      dragId ??
      event.dataTransfer?.getData("text/plain") ??
      null;
    const position =
      overId() === node.id ? dropPosition() : dropPositionFor(event, node);
    resetDrag();
    if (!source || source === node.id) return;
    if (position === "into" && node.kind !== "group") return;
    void store.moveNode(source, node.id, position);
  }

  function resetDrag(): void {
    dragId = null;
    setOverId(null);
    setDropPosition("before");
    setRootDrop(false);
  }

  function handleTreeDragOver(event: DragEvent): void {
    if (!dragId) return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
    setOverId(null);
    setRootDrop(true);
  }

  function handleTreeDragLeave(event: DragEvent): void {
    const related = event.relatedTarget as Node | null;
    const current = event.currentTarget;
    if (related && current instanceof Node && current.contains(related)) {
      return;
    }
    setRootDrop(false);
  }

  function handleTreeDrop(event: DragEvent): void {
    event.preventDefault();
    const source = dragId;
    resetDrag();
    if (!source) return;
    void store.moveNodeToRoot(source);
  }

  function handleContextMenu(event: MouseEvent): void {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest(".tn-context-menu")) {
      event.preventDefault();
      return;
    }
    const groupRow = target.closest<HTMLElement>(".tn-group-row");
    if (groupRow) {
      event.preventDefault();
      event.stopPropagation();
      const nodeId = groupRow.id.startsWith("tn-node-")
        ? groupRow.id.slice("tn-node-".length)
        : "";
      const node = store.tree()?.nodes[nodeId];
      if (!node || node.kind !== "group") return;
      const rect = groupRow.getBoundingClientRect();
      const x = event.clientX || rect.left + 24;
      const y = event.clientY || rect.top + rect.height / 2;
      store.select(node.id);
      setTabMenu(null);
      setGroupMenu({ group: node, x, y });
      return;
    }
    const row = target.closest<HTMLElement>(".tn-tab-row");
    if (!row) return;
    const nodeId = row.id.startsWith("tn-node-")
      ? row.id.slice("tn-node-".length)
      : "";
    const node = store.tree()?.nodes[nodeId];
    if (!node || node.kind !== "tab") return;
    event.preventDefault();
    event.stopPropagation();
    const rect = row.getBoundingClientRect();
    const x = event.clientX || rect.left + 24;
    const y = event.clientY || rect.top + rect.height / 2;
    store.select(node.id);
    setGroupMenu(null);
    setTabMenu({ tab: node, x, y });
  }

  onMount(() => {
    document.addEventListener("contextmenu", handleContextMenu, {
      capture: true,
    });
  });
  onCleanup(() => {
    document.removeEventListener("contextmenu", handleContextMenu, {
      capture: true,
    });
  });

  function TagChips(props: { tags: string[]; limit: number }) {
    const visible = () => props.tags.slice(0, props.limit);
    const overflow = () => props.tags.length - visible().length;
    return (
      <Show when={store.settings().appearance.showTagChips && props.tags.length > 0}>
        <span class="tn-row-tags">
          <For each={visible()}>
            {(tag) => (
              <span
                class="tn-tag-chip"
                style={`--tn-tag-color:${tagColorFor(tag)}`}
              >
                {tag}
              </span>
            )}
          </For>
          <Show when={overflow() > 0}>
            <span class="tn-tag-more">+{overflow()}</span>
          </Show>
        </span>
      </Show>
    );
  }

  function TreeGuides(props: {
    depth: number;
    isLast: boolean;
    colors: GroupColor[];
    childColor: GroupColor | null;
  }) {
    return (
      <>
        <Show when={props.depth > 0}>
          <span class="tn-guides" aria-hidden="true">
            <For
              each={Array.from({ length: props.depth }, (_, index) => index)}
            >
              {(index) => (
                <span
                  class="tn-guide"
                  classList={{
                    "tn-guide-last":
                      props.isLast && index === props.depth - 1,
                  }}
                  style={`--tn-guide-index:${index};--tn-guide-color:var(--tn-group-${props.colors[index] ?? "gray"})`}
                />
              )}
            </For>
          </span>
        </Show>
        <Show when={props.childColor}>
          {(color) => (
            <span
              class="tn-guide tn-guide-children"
              aria-hidden="true"
              style={`--tn-guide-index:${props.depth};--tn-guide-color:var(--tn-group-${color()})`}
            />
          )}
        </Show>
      </>
    );
  }

  function GroupRow(props: {
    group: GroupNode;
    depth: number;
    isLast: boolean;
    guideColors: GroupColor[];
    childColor: GroupColor | null;
  }) {
    const group = props.group;
    const count = () => store.descendantTabCount(group.id);
    const rowStyle = () =>
      `--tn-depth:${props.depth};--tn-row-color:var(--tn-group-${group.color})`;

    return (
      <div
        id={`tn-node-${group.id}`}
        class="tn-row tn-group-row"
        classList={{
          "tn-selected": store.selectedId() === group.id,
          "tn-drop-before":
            overId() === group.id && dropPosition() === "before",
          "tn-drop-after":
            overId() === group.id && dropPosition() === "after",
          "tn-drop-into": overId() === group.id && dropPosition() === "into",
        }}
        style={rowStyle()}
        role="treeitem"
        aria-haspopup="menu"
        aria-level={props.depth + 1}
        aria-selected={store.selectedId() === group.id}
        aria-expanded={!group.collapsed}
        tabIndex={store.selectedId() === group.id ? 0 : -1}
        draggable={true}
        onClick={(event) => {
          store.select(group.id);
          if (store.settings().appearance.tabStripMode) {
            store.toggleGroup(group);
          }
          event.currentTarget.focus();
        }}
        onDblClick={() => {
          if (!store.settings().appearance.tabStripMode) {
            store.toggleGroup(group);
          }
        }}
        onDragStart={(event) => handleDragStart(event, group)}
        onDragOver={(event) => handleDragOver(event, group)}
        onDragLeave={(event) => handleDragLeave(event, group)}
        onDrop={(event) => handleDrop(event, group)}
        onDragEnd={(event) => {
          event.stopPropagation();
          resetDrag();
        }}
      >
        <TreeGuides
          depth={props.depth}
          isLast={props.isLast}
          colors={props.guideColors}
          childColor={props.childColor}
        />
        <button
          type="button"
          class="tn-chevron"
          aria-label={
            group.collapsed
              ? `Expand ${group.title}`
              : `Collapse ${group.title}`
          }
          aria-expanded={!group.collapsed}
          onClick={(event) => {
            event.stopPropagation();
            store.toggleGroup(group);
          }}
        >
          <ChevronIcon size={14} />
        </button>
        <span class="tn-group-pill">
          <span class="tn-group-dot" aria-hidden="true" />
          <span class="tn-group-title">{group.title}</span>
          <span class="tn-count" aria-label={`${count()} tabs`}>
            {count()}
          </span>
        </span>
        <TagChips tags={group.tags} limit={2} />
      </div>
    );
  }

  function TabRow(props: {
    tab: TabNode;
    depth: number;
    isLast: boolean;
    guideColors: GroupColor[];
    childColor: GroupColor | null;
  }) {
    const tab = props.tab;
    const host = () => getHostname(tab.url) || tab.url;
    const active = () => store.activeTabId() === tab.tabId;

    return (
      <div
        id={`tn-node-${tab.id}`}
        class="tn-row tn-tab-row"
        classList={{
          "tn-selected": store.selectedId() === tab.id,
          "tn-active": active(),
          "tn-pinned": tab.pinned,
          "tn-unloaded": tab.discarded,
          "tn-drop-before":
            overId() === tab.id && dropPosition() === "before",
          "tn-drop-after":
            overId() === tab.id && dropPosition() === "after",
        }}
        style={`--tn-depth:${props.depth}`}
        role="treeitem"
        aria-haspopup="menu"
        aria-level={props.depth + 1}
        aria-selected={store.selectedId() === tab.id}
        aria-current={active() ? "page" : undefined}
        tabIndex={store.selectedId() === tab.id ? 0 : -1}
        title={tab.url || tab.title}
        draggable={true}
        onClick={(event) => {
          store.select(tab.id);
          if (store.settings().appearance.tabStripMode) {
            store.activateTab(tab.tabId);
          }
          event.currentTarget.focus();
        }}
        onDblClick={() => store.activateTab(tab.tabId)}
        onAuxClick={(event) => {
          if (event.button !== 1) return;
          event.preventDefault();
          event.stopPropagation();
          store.closeTab(tab);
        }}
        onDragStart={(event) => handleDragStart(event, tab)}
        onDragOver={(event) => handleDragOver(event, tab)}
        onDragLeave={(event) => handleDragLeave(event, tab)}
        onDrop={(event) => handleDrop(event, tab)}
        onDragEnd={(event) => {
          event.stopPropagation();
          resetDrag();
        }}
      >
        <TreeGuides
          depth={props.depth}
          isLast={props.isLast}
          colors={props.guideColors}
          childColor={props.childColor}
        />
        <Show when={store.settings().appearance.showFavicons}>
          <Show
            when={tab.favIconUrl}
            fallback={
              <span class="tn-favicon-fallback" aria-hidden="true">
                <PageIcon size={14} />
              </span>
            }
          >
            <img
              class="tn-favicon"
              src={tab.favIconUrl}
              alt=""
              loading="lazy"
              onError={(event) => {
                event.currentTarget.style.visibility = "hidden";
              }}
            />
          </Show>
        </Show>
        <span class="tn-title-wrap">
          <span class="tn-row-title">{tab.title || host() || "Untitled"}</span>
          <Show when={store.settings().appearance.showUrls && tab.url}>
            <span class="tn-url">{host()}</span>
          </Show>
        </span>
        <TagChips tags={tab.tags} limit={2} />
        <span class="tn-badges">
          <Show when={tab.pinned}>
            <span class="tn-badge" title="Pinned" aria-label="Pinned">
              <PinIcon size={12} />
            </span>
          </Show>
          <Show when={tab.discarded}>
            <span class="tn-badge" title="Unloaded" aria-label="Unloaded">
              <UnloadedIcon size={12} />
            </span>
          </Show>
          <Show when={tab.muted}>
            <span class="tn-badge" title="Muted" aria-label="Muted">
              <MutedIcon size={12} />
            </span>
          </Show>
          <Show when={tab.audible && !tab.muted}>
            <span
              class="tn-badge"
              title="Playing audio"
              aria-label="Playing audio"
            >
              <SpeakerIcon size={12} />
            </span>
          </Show>
          <Show when={!tab.pinned}>
            <button
              type="button"
              class="tn-close-tab"
              aria-label={`Close ${tab.title || "tab"}`}
              title="Close tab"
              onClick={(event) => {
                event.stopPropagation();
                store.closeTab(tab);
              }}
            >
              <CloseIcon size={11} />
            </button>
          </Show>
        </span>
      </div>
    );
  }

  return (
    <div
      class="tn-tree"
      classList={{ "tn-drop-root": rootDrop() }}
      role="tree"
      aria-label="Tab tree"
      tabIndex={0}
      onDragOver={handleTreeDragOver}
      onDragLeave={handleTreeDragLeave}
      onDrop={handleTreeDrop}
    >
      <Show
        when={store.rows().length > 0}
        fallback={
          <div class="tn-empty">
            <h2>No tabs in this window</h2>
            <p>
              Open a tab, or create a group to start organizing. Drag tabs
              onto a group to nest them.
            </p>
            <div class="tn-empty-actions">
              <button
                type="button"
                class="tn-button tn-button-primary"
                onClick={() => void store.createTab()}
              >
                <NewTabIcon size={12} /> New tab
              </button>
              <button
                type="button"
                class="tn-button"
                onClick={() => void store.createGroup()}
              >
                New group
              </button>
            </div>
          </div>
        }
      >
        <For each={store.rows()}>
          {(row) =>
            row.node.kind === "group" ? (
              <GroupRow
                group={row.node}
                depth={row.depth}
                isLast={row.isLast}
                guideColors={row.guideColors}
                childColor={row.childColor}
              />
            ) : (
              <TabRow
                tab={row.node}
                depth={row.depth}
                isLast={row.isLast}
                guideColors={row.guideColors}
                childColor={row.childColor}
              />
            )
          }
        </For>
        <Show when={store.stats().groups === 0 && store.stats().tabs > 0}>
          <p class="tn-tree-hint">
            Create a group to start organizing. Drag a tab onto a group to nest
            it, or drop above or below a row to reorder.
          </p>
        </Show>
      </Show>
      <Show when={store.groupPickerTab()}>
        {(tab) => (
          <GroupPicker
            store={store}
            tab={tab()}
            onClose={() => store.closeGroupPicker()}
          />
        )}
      </Show>
      <Show when={groupMenu()}>
        {(menu) => (
          <GroupContextMenu
            store={store}
            group={menu().group}
            x={menu().x}
            y={menu().y}
            onClose={() => {
              const groupId = menu().group.id;
              setGroupMenu(null);
              document.getElementById(`tn-node-${groupId}`)?.focus();
            }}
          />
        )}
      </Show>
      <Show when={tabMenu()}>
        {(menu) => (
          <TabContextMenu
            store={store}
            tab={menu().tab}
            x={menu().x}
            y={menu().y}
            onClose={() => {
              const tabId = menu().tab.id;
              setTabMenu(null);
              document.getElementById(`tn-node-${tabId}`)?.focus();
            }}
          />
        )}
      </Show>
    </div>
  );
}
