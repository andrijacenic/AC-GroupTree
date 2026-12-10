import { createMemo } from "solid-js";
import type { GroupNode } from "@/core/types";
import { isGroup } from "@/core/types";
import { getDescendantGroups } from "@/core/tree";
import { t } from "@/shared/i18n";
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
				label: t("groupMenuEdit"),
				icon: EditIcon,
				run: () => props.store.editGroup(current.id),
			},
			{
				id: "new-tab",
				label: t("groupMenuNewTab"),
				icon: NewTabIcon,
				run: () => void props.store.createTab(current.id),
			},
			{
				id: "new-subgroup",
				label: t("groupMenuNewSubgroup"),
				icon: FolderPlusIcon,
				run: () => void props.store.createSubgroup(current.id),
			},
			{
				id: "toggle",
				label: current.collapsed
					? t("groupMenuExpand")
					: t("groupMenuCollapse"),
				icon: current.collapsed ? ChevronDownIcon : ChevronUpIcon,
				run: () => props.store.toggleGroup(current),
			},
		];
		if (hasChildGroups) {
			result.push({
				id: "collapse-children",
				label: t("groupMenuCollapseChildren"),
				icon: CollapseChildrenIcon,
				run: () => props.store.collapseGroupChildren(current.id),
			});
		}
		result.push({
			id: "collapse-all",
			label: t("groupMenuCollapseAll"),
			icon: CollapseAllIcon,
			run: () => props.store.collapseAllGroups(current.id),
		});
		if (current.parentId === null) {
			result.push({
				id: "native-sync",
				label: current.detached
					? t("groupMenuAttachNative")
					: t("groupMenuDetachNative"),
				icon: current.detached ? LinkIcon : UnlinkIcon,
				run: () => props.store.toggleGroupDetached(current),
			});
		}
		result.push(
			{
				id: "delete-keep-tabs",
				label: t("groupMenuDeleteKeep"),
				icon: FolderMinusIcon,
				separatorBefore: true,
				run: () => props.store.requestDeleteGroup(current, false),
			},
			{
				id: "delete-close-tabs",
				label: t("groupMenuDeleteClose"),
				icon: TrashIcon,
				danger: true,
				run: () => props.store.requestDeleteGroup(current, true),
			},
		);
		return result;
	});

	return (
		<ContextMenu
			label={t("groupMenuActions", [group().title])}
			x={props.x}
			y={props.y}
			items={items()}
			onClose={props.onClose}
		/>
	);
}
