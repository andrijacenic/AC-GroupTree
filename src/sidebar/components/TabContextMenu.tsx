import { createMemo } from "solid-js";
import type { TabNode } from "@/core/types";
import { isTab } from "@/core/types";
import { getHostname } from "@/core/tags";
import { t } from "@/shared/i18n";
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
				label: current.pinned ? t("tabMenuUnpin") : t("tabMenuPin"),
				icon: PinIcon,
				run: () => props.store.toggleTabPinned(current),
			},
			{
				id: "mute",
				label: current.muted ? t("tabMenuUnmute") : t("tabMenuMute"),
				icon: current.muted ? SpeakerIcon : MutedIcon,
				run: () => props.store.toggleTabMuted(current),
			},
		];
		if (canGroup && inGroup) {
			result.push({
				id: "new-tab-in-group",
				label: t("tabMenuNewTabInGroup"),
				icon: NewTabIcon,
				separatorBefore: true,
				run: () => void props.store.createTab(current.parentId),
			});
		}
		if (canGroup) {
			result.push(
				{
					id: "add-to-group",
					label: t("tabMenuAddToGroup"),
					icon: FolderIcon,
					separatorBefore: !inGroup,
					run: () => props.store.openGroupPicker(current),
				},
				{
					id: "add-to-new-group",
					label: t("tabMenuAddToNewGroup"),
					icon: FolderPlusIcon,
					run: () => void props.store.createGroupFromTab(current),
				},
			);
		}
		if (canGroup && inGroup) {
			result.push({
				id: "remove-from-group",
				label: t("tabMenuRemoveFromGroup"),
				icon: FolderMinusIcon,
				run: () => void props.store.removeTabFromGroup(current),
			});
		}
		result.push(
			{
				id: "details",
				label: t("tabMenuDetails"),
				icon: InfoIcon,
				separatorBefore: true,
				run: () => props.store.editTab(current),
			},
			{
				id: "close",
				label: t("tabMenuClose"),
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
		return (
			current.title || getHostname(current.url) || t("sidebarTabFallback")
		);
	};

	return (
		<ContextMenu
			label={t("tabMenuActions", [title()])}
			x={props.x}
			y={props.y}
			items={items()}
			onClose={props.onClose}
		/>
	);
}
