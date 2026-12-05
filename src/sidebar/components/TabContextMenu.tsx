import { createMemo } from "solid-js";
import type { TabNode } from "@/core/types";
import { isTab } from "@/core/types";
import { getHostname } from "@/core/tags";
import type { SidebarStore } from "../store";
import ContextMenu, { type ContextMenuItem } from "./ContextMenu";
import {
  CloseIcon,
  FolderIcon,
  FolderMinusIcon,
  FolderPlusIcon,
  InfoIcon,
  MutedIcon,
  NewTabIcon,
  PinIcon,
  SpeakerIcon,
} from "./Icons";

interface TabContextMenuProps {
  store: SidebarStore;
  tab: TabNode;
  x: number;
  y: number;
  onClose: () => void;
}

export default function TabContextMenu(props: TabContextMenuProps) {
  const tab = createMemo(() => {
    const current = props.store.tree()?.nodes[props.tab.id];
    return current && isTab(current) ? current : props.tab;
  });

  const items = createMemo<ContextMenuItem[]>(() => {
    const current = tab();
    const inGroup = current.parentId !== null;
    const canGroup = !current.pinned;
    const result: ContextMenuItem[] = [
      {
        id: "pin",
        label: current.pinned ? "Unpin tab" : "Pin tab",
        icon: PinIcon,
        run: () => props.store.setTabPinned(current, !current.pinned),
      },
      {
        id: "mute",
        label: current.muted ? "Unmute tab" : "Mute tab",
        icon: current.muted ? SpeakerIcon : MutedIcon,
        run: () => props.store.setTabMuted(current, !current.muted),
      },
    ];
    if (canGroup && inGroup) {
      result.push({
        id: "new-tab-in-group",
        label: "New tab in group",
        icon: NewTabIcon,
        separatorBefore: true,
        run: () => void props.store.createTab(current.parentId),
      });
    }
    if (canGroup) {
      result.push(
        {
          id: "add-to-group",
          label: "Add to group",
          icon: FolderIcon,
          separatorBefore: !inGroup,
          run: () => props.store.openGroupPicker(current),
        },
        {
          id: "add-to-new-group",
          label: "Add to new group",
          icon: FolderPlusIcon,
          run: () => void props.store.createGroupFromTab(current),
        },
      );
    }
    if (canGroup && inGroup) {
      result.push({
        id: "remove-from-group",
        label: "Remove from group",
        icon: FolderMinusIcon,
        run: () => void props.store.removeTabFromGroup(current),
      });
    }
    result.push(
      {
        id: "details",
        label: "Tab details",
        icon: InfoIcon,
        separatorBefore: true,
        run: () => props.store.editTab(current),
      },
      {
        id: "close",
        label: "Close tab",
        icon: CloseIcon,
        danger: true,
        separatorBefore: true,
        run: () => props.store.closeTab(current),
      },
    );
    return result;
  });

  const title = () => {
    const current = tab();
    return current.title || getHostname(current.url) || "tab";
  };

  return (
    <ContextMenu
      label={`Actions for ${title()}`}
      x={props.x}
      y={props.y}
      items={items()}
      onClose={props.onClose}
    />
  );
}
