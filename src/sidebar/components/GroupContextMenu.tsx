import {
  For,
  Show,
  createMemo,
  createSignal,
  onCleanup,
  onMount,
  type JSX,
} from "solid-js";
import { Portal } from "solid-js/web";
import type { GroupNode } from "@/core/types";
import { isGroup } from "@/core/types";
import { getDescendantGroups } from "@/core/tree";
import type { SidebarStore } from "../store";
import {
  CollapseAllIcon,
  CollapseChildrenIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  EditIcon,
  FolderMinusIcon,
  FolderPlusIcon,
  LinkIcon,
  NewTabIcon,
  TrashIcon,
  UnlinkIcon,
} from "./Icons";

interface GroupContextMenuProps {
  store: SidebarStore;
  group: GroupNode;
  x: number;
  y: number;
  onClose: () => void;
}

interface MenuItem {
  id: string;
  label: string;
  icon: (props: { size?: number }) => JSX.Element;
  run: () => void;
  danger?: boolean;
  separatorBefore?: boolean;
}

export default function GroupContextMenu(props: GroupContextMenuProps) {
  let menu: HTMLDivElement | undefined;
  const [position, setPosition] = createSignal({ left: props.x, top: props.y });

  const group = createMemo(() => {
    const current = props.store.tree()?.nodes[props.group.id];
    return current && isGroup(current) ? current : props.group;
  });

  const items = createMemo<MenuItem[]>(() => {
    const current = group();
    const currentTree = props.store.tree();
    const hasChildGroups =
      !!currentTree &&
      isGroup(currentTree.nodes[current.id]) &&
      getDescendantGroups(currentTree, current.id).length > 0;
    const result: MenuItem[] = [
      {
        id: "edit",
        label: "Edit group",
        icon: EditIcon,
        run: () => props.store.editGroup(current.id),
      },
      {
        id: "new-tab",
        label: "New tab in group",
        icon: NewTabIcon,
        run: () => void props.store.createTab(current.id),
      },
      {
        id: "new-subgroup",
        label: "New subgroup",
        icon: FolderPlusIcon,
        run: () => void props.store.createSubgroup(current.id),
      },
      {
        id: "toggle",
        label: current.collapsed ? "Expand group" : "Collapse group",
        icon: current.collapsed ? ChevronDownIcon : ChevronUpIcon,
        run: () => props.store.toggleGroup(current),
      },
    ];
    if (hasChildGroups) {
      result.push({
        id: "collapse-children",
        label: "Collapse all children",
        icon: CollapseChildrenIcon,
        run: () => props.store.collapseGroupChildren(current.id),
      });
    }
    result.push({
      id: "collapse-all",
      label: "Collapse all groups",
      icon: CollapseAllIcon,
      run: () => props.store.collapseAllGroups(current.id),
    });
    if (current.parentId === null) {
      result.push({
        id: "native-sync",
        label: current.detached
          ? "Attach native sync"
          : "Detach native sync",
        icon: current.detached ? LinkIcon : UnlinkIcon,
        run: () => props.store.setGroupDetached(current.id, !current.detached),
      });
    }
    result.push(
      {
        id: "delete-keep-tabs",
        label: "Delete group, keep tabs",
        icon: FolderMinusIcon,
        separatorBefore: true,
        run: () => props.store.requestDeleteGroup(current, false),
      },
      {
        id: "delete-close-tabs",
        label: "Delete group and close tabs",
        icon: TrashIcon,
        danger: true,
        run: () => props.store.requestDeleteGroup(current, true),
      },
    );
    return result;
  });

  function close(): void {
    props.onClose();
  }

  function run(item: MenuItem): void {
    close();
    item.run();
  }

  function focusItem(index: number): void {
    const buttons = [
      ...(menu?.querySelectorAll<HTMLButtonElement>(".tn-context-menu-item") ??
        []),
    ];
    if (buttons.length === 0) return;
    const next = (index + buttons.length) % buttons.length;
    buttons[next]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      const buttons = [
        ...(menu?.querySelectorAll<HTMLButtonElement>(".tn-context-menu-item") ??
          []),
      ];
      focusItem(buttons.indexOf(document.activeElement as HTMLButtonElement) + 1);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const buttons = [
        ...(menu?.querySelectorAll<HTMLButtonElement>(".tn-context-menu-item") ??
          []),
      ];
      focusItem(buttons.indexOf(document.activeElement as HTMLButtonElement) - 1);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focusItem(0);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      const buttons = menu?.querySelectorAll<HTMLButtonElement>(
        ".tn-context-menu-item",
      );
      focusItem((buttons?.length ?? 1) - 1);
    }
  }

  onMount(() => {
    const rect = menu?.getBoundingClientRect();
    if (rect) {
      setPosition({
        left: Math.max(8, Math.min(props.x, window.innerWidth - rect.width - 8)),
        top: Math.max(8, Math.min(props.y, window.innerHeight - rect.height - 8)),
      });
    }
    focusItem(0);
    const handlePointerDown = (event: PointerEvent): void => {
      if (!menu?.contains(event.target as Node)) close();
    };
    const handleEscape = (event: KeyboardEvent): void => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      close();
    };
    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("keydown", handleEscape, true);
    onCleanup(() => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("keydown", handleEscape, true);
    });
  });

  return (
    <Portal>
      <div
        ref={(element) => {
          menu = element;
        }}
        class="tn-context-menu"
        role="menu"
        aria-label={`Actions for ${group().title}`}
        style={`left:${position().left}px;top:${position().top}px`}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        <For each={items()}>
          {(item) => (
            <>
              <Show when={item.separatorBefore}>
                <div class="tn-menu-separator" role="separator" />
              </Show>
              <button
                type="button"
                class="tn-context-menu-item"
                classList={{ "tn-danger": item.danger }}
                role="menuitem"
                onClick={() => run(item)}
              >
                <span class="tn-menu-icon" aria-hidden="true">
                  {item.icon({ size: 14 })}
                </span>
                <span>{item.label}</span>
              </button>
            </>
          )}
        </For>
      </div>
    </Portal>
  );
}
