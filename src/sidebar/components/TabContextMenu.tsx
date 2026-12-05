import { Portal } from "solid-js/web";
import type { TabNode } from "@/core/types";
import { FolderIcon, PlusIcon } from "./Icons";

interface TabContextMenuProps {
  tab: TabNode;
  x: number;
  y: number;
  onAddToGroup: () => void;
  onAddToNewGroup: () => void;
  onClose: () => void;
}

const MENU_WIDTH = 202;
const MENU_HEIGHT = 108;

export default function TabContextMenu(props: TabContextMenuProps) {
  let firstItem: HTMLButtonElement | undefined;

  const left = () =>
    Math.max(4, Math.min(props.x, window.innerWidth - MENU_WIDTH - 4));
  const top = () =>
    Math.max(4, Math.min(props.y, window.innerHeight - MENU_HEIGHT - 4));

  function handleKeyDown(event: KeyboardEvent): void {
    if (event.key === "Escape") {
      event.preventDefault();
      props.onClose();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const items = [
      ...(event.currentTarget as HTMLElement).querySelectorAll<HTMLButtonElement>(
        ".tn-menu-item",
      ),
    ];
    const index = items.findIndex((item) => item === document.activeElement);
    const delta = event.key === "ArrowDown" ? 1 : -1;
    const next = items[(index + delta + items.length) % items.length];
    next?.focus();
  }

  return (
    <Portal>
      <div
        class="tn-menu-backdrop"
        onClick={props.onClose}
        onContextMenu={(event) => {
          event.preventDefault();
          props.onClose();
        }}
      />
      <div
        class="tn-context-menu"
        role="menu"
        aria-label={`Actions for ${props.tab.title || "tab"}`}
        style={{ left: `${left()}px`, top: `${top()}px` }}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
        ref={(element) => {
          window.setTimeout(() => firstItem?.focus(), 0);
          return element;
        }}
      >
        <div class="tn-context-heading">{props.tab.title || "Untitled tab"}</div>
        <button
          ref={(element) => {
            firstItem = element;
          }}
          type="button"
          class="tn-menu-item"
          role="menuitem"
          onClick={props.onAddToGroup}
        >
          <FolderIcon size={13} />
          Add to group
        </button>
        <button
          type="button"
          class="tn-menu-item"
          role="menuitem"
          onClick={props.onAddToNewGroup}
        >
          <PlusIcon size={13} />
          Add to new group
        </button>
      </div>
    </Portal>
  );
}
