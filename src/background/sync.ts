import {
	isTabMuted,
	type BrowserApi,
	type BrowserTab,
	type BrowserTabGroup,
} from "@/browser/api";
import { diffProjection } from "@/core/projection";
import { normalizeNativeGroupColor } from "@/core/settings";
import type {
	GroupColor,
	NativeGroup,
	NativeSnapshot,
	NativeTab,
	SyncPlan,
	WindowTree,
} from "@/core/types";

export const TAB_IDENTITY_KEY = "acgrouptree.tab";

export interface TabIdentityValue {
	v: 1;
	id: string;
}

export function tabIdentityValue(id: string): TabIdentityValue {
	return { v: 1, id };
}

export interface NativeSyncOptions {
	syncNativeTitles: boolean;
	syncNativeCollapse: boolean;
	preferNativeOrder?: boolean;
}

export interface AppliedSync {
	createdGroups: Array<{ treeGroupId: string; nativeGroupId: number }>;
	warnings: string[];
}

export interface NativeSyncResult {
	snapshot: NativeSnapshot;
	plan: SyncPlan;
	applied: AppliedSync;
}

function toNativeTab(tab: BrowserTab): NativeTab {
	return {
		id: tab.id,
		windowId: tab.windowId,
		index: tab.index,
		groupId: tab.groupId ?? -1,
		pinned: tab.pinned,
		active: tab.active,
		title: tab.title,
		url: tab.url,
		favIconUrl: tab.favIconUrl ?? "",
		discarded: tab.discarded,
		audible: tab.audible,
		muted: isTabMuted(tab),
		splitViewId:
			typeof tab.splitViewId === "number" && tab.splitViewId >= 0
				? tab.splitViewId
				: null,
		cookieStoreId: tab.cookieStoreId || "firefox-default",
	};
}

function toNativeGroup(group: BrowserTabGroup): NativeGroup {
	return {
		id: group.id,
		windowId: group.windowId,
		title: group.title,
		color: normalizeNativeGroupColor(group.color),
		collapsed: group.collapsed,
	};
}

type BrowserGroupColor = GroupColor | "grey";

function toBrowserGroupColor(color: GroupColor): BrowserGroupColor {
	return color === "gray" ? "grey" : color;
}

function parseTabIdentity(value: unknown): string | null {
	if (typeof value === "string" && value) return value;
	if (
		value !== null &&
		typeof value === "object" &&
		((value as { v?: unknown }).v === 1 ||
			(value as { v?: unknown }).v === undefined) &&
		typeof (value as { id?: unknown }).id === "string" &&
		(value as { id: string }).id.length > 0
	) {
		return (value as { id: string }).id;
	}
	return null;
}

export async function getTabStableId(
	api: BrowserApi,
	tabId: number,
): Promise<string | null> {
	try {
		return parseTabIdentity(
			await api.sessions.getTabValue(tabId, TAB_IDENTITY_KEY),
		);
	} catch {
		return null;
	}
}

export async function attachTabStableIds(
	api: BrowserApi,
	snapshot: NativeSnapshot,
): Promise<NativeSnapshot> {
	const tabs = await Promise.all(
		snapshot.tabs.map(async (tab): Promise<NativeTab> => {
			const stableId = await getTabStableId(api, tab.id);
			return stableId ? { ...tab, stableId } : tab;
		}),
	);
	return { ...snapshot, tabs };
}

export async function takeNativeSnapshot(
	api: BrowserApi,
	windowId: number,
): Promise<NativeSnapshot> {
	const [tabs, groups] = await Promise.all([
		api.tabs.query({ windowId }),
		api.tabGroups.query({ windowId }),
	]);
	return {
		windowId,
		tabs: tabs.map(toNativeTab).sort((a, b) => a.index - b.index),
		groups: groups.map(toNativeGroup),
	};
}

function groupTabsInSnapshot(
	snapshot: NativeSnapshot,
	nativeGroupId: number,
): number[] {
	return snapshot.tabs
		.filter((tab) => tab.groupId === nativeGroupId)
		.map((tab) => tab.id);
}

async function reorderNativeTabs(
	api: BrowserApi,
	desiredOrder: number[],
	snapshot: NativeSnapshot,
	warnings: string[],
): Promise<void> {
	const tabsById = new Map(snapshot.tabs.map((tab) => [tab.id, tab]));
	const orderedIds = desiredOrder.filter((tabId) => tabsById.has(tabId));
	const tracked = new Set(orderedIds);
	const searchUrl = api.runtime.getURL("search.html");
	const preservedSearchTabs: number[] = [];
	for (const tab of [...snapshot.tabs].sort((a, b) => a.index - b.index)) {
		if (tracked.has(tab.id)) continue;
		if (tab.url.startsWith(searchUrl)) {
			preservedSearchTabs.push(tab.id);
			continue;
		}
		orderedIds.push(tab.id);
	}
	const preservedSearchTabIds = new Set(preservedSearchTabs);
	for (const tab of preservedSearchTabs) {
		const index = Math.min(
			tabsById.get(tab)?.index ?? orderedIds.length,
			orderedIds.length,
		);
		orderedIds.splice(index, 0, tab);
	}

	const groupBlocks: Array<{ groupId: number; tabIds: number[] }> = [];
	for (const tabId of orderedIds) {
		const groupId = tabsById.get(tabId)?.groupId ?? -1;
		if (groupId === -1) continue;
		const last = groupBlocks.at(-1);
		if (last && last.groupId === groupId) {
			last.tabIds.push(tabId);
		} else {
			groupBlocks.push({ groupId, tabIds: [tabId] });
		}
	}

	const currentIds = [...snapshot.tabs]
		.sort((a, b) => a.index - b.index)
		.map((tab) => tab.id);
	const refreshCurrentIds = async (): Promise<void> => {
		const tabs = await api.tabs.query({ windowId: snapshot.windowId });
		currentIds.length = 0;
		currentIds.push(
			...tabs.sort((a, b) => a.index - b.index).map((tab) => tab.id),
		);
	};
	const removeAndInsert = (tabIds: number[], index: number): void => {
		const moving = new Set(tabIds);
		for (let cursor = currentIds.length - 1; cursor >= 0; cursor -= 1) {
			if (moving.has(currentIds[cursor])) currentIds.splice(cursor, 1);
		}
		currentIds.splice(index, 0, ...tabIds);
	};

	const moveTab = async (tabId: number, index: number): Promise<void> => {
		await api.tabs.move(tabId, { index, windowId: snapshot.windowId });
		removeAndInsert([tabId], index);
	};
	const groupStartIndex = (tabIds: number[]): number => {
		let start = -1;
		for (const tabId of tabIds) {
			const index = currentIds.indexOf(tabId);
			if (index >= 0 && (start < 0 || index < start)) start = index;
		}
		return start;
	};

	if (
		currentIds.length === orderedIds.length &&
		currentIds.every((tabId, index) => tabId === orderedIds[index])
	) {
		return;
	}

	try {
		// A loose tab dropped into a group's range is absorbed by Firefox. Groups
		// can be moved safely with tabGroups.move, so park every group at the end
		// before touching individual tabs.
		for (const block of groupBlocks) {
			if (block.tabIds.some((tabId) => !currentIds.includes(tabId)))
				continue;
			const start = groupStartIndex(block.tabIds);
			if (start !== currentIds.length - block.tabIds.length) {
				await api.tabGroups.move(block.groupId, {
					index: -1,
					windowId: snapshot.windowId,
				});
				await refreshCurrentIds();
			}
		}

		// With every group parked at the end, loose tabs form one contiguous run
		// and can be reordered without ever crossing a group boundary.
		const looseIds = orderedIds.filter(
			(tabId) => (tabsById.get(tabId)?.groupId ?? -1) === -1,
		);
		for (let index = 0; index < looseIds.length; index += 1) {
			const tabId = looseIds[index];
			if (preservedSearchTabIds.has(tabId)) continue;
			if (currentIds[index] !== tabId) await moveTab(tabId, index);
		}

		// Move each whole group from the end into its final gap between loose tabs.
		for (const block of groupBlocks) {
			if (block.tabIds.some((tabId) => !currentIds.includes(tabId)))
				continue;
			const targetIndex = orderedIds.indexOf(block.tabIds[0]);
			const alreadyPlaced = groupStartIndex(block.tabIds) === targetIndex;
			if (!alreadyPlaced) {
				await api.tabGroups.move(block.groupId, {
					index: targetIndex,
					windowId: snapshot.windowId,
				});
				await refreshCurrentIds();
			}
		}

		// Finally restore the order inside each group. Each move stays inside the
		// group's own contiguous range, so Firefox keeps the group membership.
		await refreshCurrentIds();
		for (const block of groupBlocks) {
			const start = groupStartIndex(block.tabIds);
			if (start < 0) continue;
			for (let offset = 0; offset < block.tabIds.length; offset += 1) {
				const tabId = block.tabIds[offset];
				if (currentIds[start + offset] === tabId) continue;
				await moveTab(tabId, start + offset);
			}
		}
	} catch (error) {
		warnings.push(
			`Could not reorder native tabs: ${error instanceof Error ? error.message : String(error)}`,
		);
	}
}

export async function applySyncPlan(
	api: BrowserApi,
	plan: SyncPlan,
	snapshot: NativeSnapshot,
	options: NativeSyncOptions,
): Promise<AppliedSync> {
	const warnings: string[] = [];
	const createdGroups: AppliedSync["createdGroups"] = [];

	for (const nativeGroupId of plan.obsoleteNativeGroupIds) {
		const tabIds = groupTabsInSnapshot(snapshot, nativeGroupId);
		if (tabIds.length > 0) {
			try {
				await api.tabs.ungroup(tabIds);
			} catch (error) {
				warnings.push(
					`Could not dissolve native group ${nativeGroupId}: ${error instanceof Error ? error.message : String(error)}`,
				);
			}
		}
	}

	for (const group of plan.createGroups) {
		if (group.tabIds.length === 0) {
			warnings.push(`Skipped empty native group "${group.title}"`);
			continue;
		}
		try {
			const nativeGroupId = await api.tabs.group({
				tabIds: group.tabIds,
				createProperties: { windowId: snapshot.windowId },
			});
			const update: {
				title: string;
				color: BrowserGroupColor;
				collapsed?: boolean;
			} = {
				title: group.title,
				color: toBrowserGroupColor(group.color),
			};
			if (options.syncNativeCollapse) update.collapsed = group.collapsed;
			await api.tabGroups.update(nativeGroupId, update);
			createdGroups.push({
				treeGroupId: group.treeGroupId,
				nativeGroupId,
			});
		} catch (error) {
			warnings.push(
				`Could not create native group "${group.title}": ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	for (const update of plan.updateGroups) {
		const props: {
			title?: string;
			color?: BrowserGroupColor;
			collapsed?: boolean;
		} = {};
		if (options.syncNativeTitles && update.title !== undefined) {
			props.title = update.title;
		}
		if (update.color !== undefined) {
			props.color = toBrowserGroupColor(update.color);
		}
		if (options.syncNativeCollapse && update.collapsed !== undefined) {
			props.collapsed = update.collapsed;
		}
		if (Object.keys(props).length === 0) continue;
		try {
			await api.tabGroups.update(update.nativeGroupId, props);
		} catch (error) {
			warnings.push(
				`Could not update native group ${update.nativeGroupId}: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	for (const addition of plan.addTabsToGroup) {
		if (addition.tabIds.length === 0) continue;
		try {
			await api.tabs.group({
				tabIds: addition.tabIds,
				groupId: addition.nativeGroupId,
			});
		} catch (error) {
			warnings.push(
				`Could not add tabs to native group ${addition.nativeGroupId}: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	const ungroupIds = [...new Set(plan.ungroupTabIds)];
	if (ungroupIds.length > 0) {
		try {
			await api.tabs.ungroup(ungroupIds);
		} catch (error) {
			warnings.push(
				`Could not ungroup tabs: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}

	// Firefox keeps native groups contiguous. Reorder whole group blocks rather
	// than mixing grouped and ungrouped tabs in one move, which can make Firefox
	// absorb the ungrouped tabs into the group.
	await reorderNativeTabs(
		api,
		plan.desiredOrder,
		await takeNativeSnapshot(api, snapshot.windowId),
		warnings,
	);

	return { createdGroups, warnings };
}

export async function syncWindowToNative(
	api: BrowserApi,
	tree: WindowTree,
	windowId: number,
	options: NativeSyncOptions,
): Promise<NativeSyncResult> {
	const snapshot = await takeNativeSnapshot(api, windowId);
	const plan = diffProjection(tree, snapshot, {
		preferNativeOrder: options.preferNativeOrder,
		syncNativeTitles: options.syncNativeTitles,
		syncNativeCollapse: options.syncNativeCollapse,
	});
	const applied = await applySyncPlan(api, plan, snapshot, options);
	const finalSnapshot = await takeNativeSnapshot(api, windowId);
	return { snapshot: finalSnapshot, plan, applied };
}
