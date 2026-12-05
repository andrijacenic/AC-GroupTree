import { createMemo } from "solid-js";
import type { GroupNode } from "@/core/types";
import { isGroup } from "@/core/types";
import { getDescendantGroups } from "@/core/tree";
import type { SidebarStore } from "../store";
import ContextMenu, { type ContextMenuItem } from "./ContextMenu";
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

export default function GroupContextMenu(props: GroupContextMenuProps) {
  const group = createMemo(() => {
    const current = props.store.tree()?.nodes[props.group.id];
    return current && isGroup(current) ? current : props.group;
  });

  const items = createMemo<ContextMenuItem[]>(() => {
    const current = group();
    const currentTree = props.store.tree();
    const hasChildGroups =
      !!currentTree &&
      isGroup(currentTree.nodes[current.id]) &&
      getDescendantGroups(currentTree, current.id).length > 0;
    const result: ContextMenuItem[] = [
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

  return (
    <ContextMenu
      label={`Actions for ${group().title}`}
      x={props.x}
      y={props.y}
      items={items()}
      onClose={props.onClose}
    />
  );
}
