import { createEffect, createMemo, createSignal } from "solid-js";
import type {
	AppState,
	GroupColor,
	GroupNode,
	NodeId,
	TabNode,
	TagScope,
	TreeNode,
	WindowTree,
} from "@/core/types";
import { DEFAULT_SETTINGS, isGroup, isTab } from "@/core/types";
import {
	findTabByTabId,
	getAncestorIds,
	getDescendantGroups,
	getGroupPathString,
} from "@/core/tree";
import { getUrlTagsForTree } from "@/core/tags";
import type {
	CommandName,
	PublicState,
	Settings,
	WindowKey,
} from "@/shared/messages";
import { t } from "@/shared/i18n";
import type { CommandOutcome, SidebarApi } from "./api";
import {
	countGroupTabs,
	countTreeNodes,
	flattenVisibleTree,
	type TreeRow,
} from "./tree-flatten";

export interface SidebarStats {
	tabs: number;
	groups: number;
}

type ToggleField = "collapsed" | "detached" | "pinned" | "muted";

function toggleKey(nodeId: NodeId, field: ToggleField): string {
	return `${nodeId}:${field}`;
}

function parseToggleKey(key: string): {
	nodeId: NodeId;
	field: ToggleField;
} {
	const separator = key.lastIndexOf(":");
	return {
		nodeId: key.slice(0, separator),
		field: key.slice(separator + 1) as ToggleField,
	};
}

function toggleFieldValue(node: TreeNode, field: ToggleField): boolean | null {
	if (isGroup(node)) {
		if (field === "collapsed") return node.collapsed;
		if (field === "detached") return node.detached;
		return null;
	}
	if (isTab(node)) {
		if (field === "pinned") return node.pinned;
		if (field === "muted") return node.muted;
		return null;
	}
	return null;
}

function withToggleValue(
	node: TreeNode,
	field: ToggleField,
	value: boolean,
): TreeNode {
	if (isGroup(node)) {
		if (field === "collapsed") return { ...node, collapsed: value };
		if (field === "detached") return { ...node, detached: value };
		return node;
	}
	if (isTab(node)) {
		if (field === "pinned") return { ...node, pinned: value };
		if (field === "muted") return { ...node, muted: value };
		return node;
	}
	return node;
}

function extractNodeId(data: unknown): NodeId | null {
	if (typeof data === "string") return data;
	if (!data || typeof data !== "object") return null;
	const record = data as Record<string, unknown>;
	for (const key of ["id", "groupId", "nodeId", "tabNodeId"]) {
		const value = record[key];
		if (typeof value === "string") return value;
	}
	for (const key of ["group", "tab", "node"]) {
		const value = record[key];
		if (value && typeof value === "object") {
			const id = (value as { id?: unknown }).id;
			if (typeof id === "string") return id;
		}
	}
	return null;
}

export function createSidebarStore(api: SidebarApi) {
	const [publicState, setPublicState] = createSignal<PublicState | null>(
		null,
	);
	const [loading, setLoading] = createSignal(true);
	const [error, setError] = createSignal<string | null>(null);
	const [selectedId, setSelectedId] = createSignal<NodeId | null>(null);
	const [scrollTarget, setScrollTarget] = createSignal<{
		nodeId: NodeId;
		focus: boolean;
	} | null>(null);
	const [detailsOpen, setDetailsOpen] = createSignal(false);
	const [pendingRenameId, setPendingRenameId] = createSignal<NodeId | null>(
		null,
	);
	const [groupPickerTabId, setGroupPickerTabId] = createSignal<NodeId | null>(
		null,
	);
	let lastActiveTabId: number | null = null;
	let boundWindowId: number | null = null;
	let latestAuthoritative: PublicState | null = null;
	const pendingNewTabIds = new Set<NodeId>();
	const pendingToggles = new Map<string, boolean>();

	const tree = createMemo<WindowTree | null>(() => {
		const current = publicState();
		if (!current) return null;
		return (
			current.state.windows[current.windowKey] ??
			Object.values(current.state.windows)[0] ??
			null
		);
	});

	const windowKey = createMemo<WindowKey | null>(
		() => tree()?.windowKey ?? publicState()?.windowKey ?? null,
	);
	const windowId = createMemo<number | null>(
		() => publicState()?.windowId ?? null,
	);
	const activeTabId = createMemo<number | null>(
		() => publicState()?.activeTabId ?? null,
	);
	const persistenceWarning = createMemo<string | null>(
		() => publicState()?.persistenceWarning ?? null,
	);
	const settings = createMemo<Settings>(
		() => publicState()?.state.settings ?? DEFAULT_SETTINGS,
	);
	const tagRegistry = createMemo(
		() => publicState()?.state.tagRegistry ?? {},
	);
	const visibleRows = createMemo<TreeRow[]>(() => {
		const current = tree();
		return current ? flattenVisibleTree(current) : [];
	});
	const rowIndex = createMemo(() => {
		const index = new Map<NodeId, TreeRow>();
		for (const row of visibleRows()) index.set(row.node.id, row);
		return index;
	});
	const rowCache = new Map<NodeId, TreeRow>();

	function createLiveRow(id: NodeId, initial: TreeRow): TreeRow {
		let last = initial;
		const current = (): TreeRow => {
			const row = rowIndex().get(id);
			if (row) last = row;
			return last;
		};
		return {
			get node() {
				return current().node;
			},
			get depth() {
				return current().depth;
			},
			get pinned() {
				return current().pinned;
			},
			get isLast() {
				return current().isLast;
			},
			get guideColors() {
				return current().guideColors;
			},
			get childColor() {
				return current().childColor;
			},
		};
	}

	const rows = createMemo<TreeRow[]>(() => {
		const index = rowIndex();
		const result: TreeRow[] = [];
		for (const row of index.values()) {
			const id = row.node.id;
			let cached = rowCache.get(id);
			if (!cached) {
				cached = createLiveRow(id, row);
				rowCache.set(id, cached);
			}
			result.push(cached);
		}
		for (const id of [...rowCache.keys()]) {
			if (!index.has(id)) rowCache.delete(id);
		}
		return result;
	});
	const selectedNode = createMemo<TreeNode | undefined>(() => {
		const id = selectedId();
		const current = tree();
		if (!id || !current) return undefined;
		return current.nodes[id];
	});
	const groupPickerTab = createMemo<TabNode | undefined>(() => {
		const id = groupPickerTabId();
		const current = tree();
		if (!id || !current) return undefined;
		const node = current.nodes[id];
		return isTab(node) ? node : undefined;
	});
	const stats = createMemo<SidebarStats>(() => {
		const current = tree();
		return current ? countTreeNodes(current) : { tabs: 0, groups: 0 };
	});

	function prunePendingToggles(next: PublicState): void {
		if (pendingToggles.size === 0) return;
		const nextTree = next.state.windows[next.windowKey];
		for (const [key, desired] of [...pendingToggles]) {
			const { nodeId, field } = parseToggleKey(key);
			const node = nextTree?.nodes[nodeId];
			if (!node || toggleFieldValue(node, field) === desired) {
				pendingToggles.delete(key);
			}
		}
	}

	function overlayPendingToggles(next: PublicState): PublicState {
		if (pendingToggles.size === 0) return next;
		const nextTree = next.state.windows[next.windowKey];
		if (!nextTree) return next;
		let nodes = nextTree.nodes;
		let changed = false;
		for (const [key, desired] of pendingToggles) {
			const { nodeId, field } = parseToggleKey(key);
			const node = nodes[nodeId];
			if (!node) continue;
			if (toggleFieldValue(node, field) === desired) continue;
			nodes = {
				...nodes,
				[nodeId]: withToggleValue(node, field, desired),
			};
			changed = true;
		}
		if (!changed) return next;
		return {
			...next,
			state: {
				...next.state,
				windows: {
					...next.state.windows,
					[next.windowKey]: { ...nextTree, nodes },
				},
			},
		};
	}

	function beginToggle(
		nodeId: NodeId,
		field: ToggleField,
		fallback: boolean,
	): { key: string; desired: boolean } {
		const node = tree()?.nodes[nodeId];
		const current = node ? toggleFieldValue(node, field) : null;
		const key = toggleKey(nodeId, field);
		const desired = !(pendingToggles.get(key) ?? current ?? fallback);
		pendingToggles.set(key, desired);
		const displayed = publicState();
		if (displayed) setPublicState(overlayPendingToggles(displayed));
		return { key, desired };
	}

	function finishToggle(
		key: string,
		command: CommandName,
		args: Record<string, unknown>,
	): void {
		void runCommand(command, args).then((result) => {
			if (result.ok) return;
			pendingToggles.delete(key);
			if (latestAuthoritative) {
				setPublicState(overlayPendingToggles(latestAuthoritative));
			}
			void refresh();
		});
	}

	function inspectorOwnsEditableFocus(): boolean {
		const active = document.activeElement;
		if (!(active instanceof HTMLElement)) return false;
		if (!active.closest(".tn-inspector")) return false;
		return (
			active.tagName === "INPUT" ||
			active.tagName === "TEXTAREA" ||
			active.isContentEditable
		);
	}

	type ApplyResult = "applied" | "stale" | "other-window";

	function applyPublicState(next: PublicState): ApplyResult {
		if (next.windowId !== boundWindowId) return "other-window";
		if (
			latestAuthoritative &&
			next.state.revision < latestAuthoritative.state.revision
		) {
			return "stale";
		}
		const previousTree = latestAuthoritative
			? latestAuthoritative.state.windows[next.windowKey]
			: undefined;
		const nextTree = next.state.windows[next.windowKey];
		if (previousTree && nextTree) {
			for (const node of Object.values(nextTree.nodes)) {
				if (isTab(node) && !previousTree.nodes[node.id]) {
					pendingNewTabIds.add(node.id);
				}
			}
			for (const id of pendingNewTabIds) {
				if (!nextTree.nodes[id]) pendingNewTabIds.delete(id);
			}
		} else {
			pendingNewTabIds.clear();
		}
		latestAuthoritative = next;
		prunePendingToggles(next);
		setPublicState(overlayPendingToggles(next));
		setLoading(false);
		setSelectedId((current) => {
			if (!current) return current;
			const nextTree = next.state.windows[next.windowKey];
			return nextTree?.nodes[current] ? current : null;
		});
		const activeTab =
			nextTree && next.activeTabId !== null
				? findTabByTabId(nextTree, next.activeTabId)
				: undefined;
		if (
			activeTab &&
			pendingNewTabIds.delete(activeTab.id) &&
			!detailsOpen() &&
			!inspectorOwnsEditableFocus()
		) {
			setSelectedId(activeTab.id);
		}
		return "applied";
	}

	function clearPendingNewTabIds(): void {
		pendingNewTabIds.clear();
	}

	async function refresh(): Promise<void> {
		setLoading(true);
		const currentWindowId = await api.currentWindowId();
		if (boundWindowId === null && currentWindowId !== null) {
			boundWindowId = currentWindowId;
		}
		const result = await api.getState(currentWindowId);
		if (result.ok) {
			const next = result.publicState;
			if (next) {
				if (boundWindowId === null) boundWindowId = next.windowId;
				if (applyPublicState(next) === "other-window") {
					setError(t("sidebarErrorDifferentWindow"));
				} else {
					setError(null);
				}
			} else {
				setError(t("sidebarErrorNoWindowState"));
			}
		} else {
			setError(result.error);
		}
		setLoading(false);
	}

	function start(): () => void {
		const unsubscribeState = api.subscribe(applyPublicState);
		void refresh();
		return () => {
			unsubscribeState();
		};
	}

	async function runCommand<T = unknown>(
		command: CommandName,
		args: Record<string, unknown>,
	): Promise<CommandOutcome<T>> {
		const result = await api.send<T>(command, args);
		if (result.ok) {
			if (result.publicState) {
				applyPublicState(result.publicState);
			}
			setError(null);
		} else {
			setError(result.error);
		}
		return result;
	}

	function select(nodeId: NodeId | null): void {
		clearPendingNewTabIds();
		if (nodeId === null) setDetailsOpen(false);
		setSelectedId(nodeId);
	}

	function selectRelative(delta: number): void {
		clearPendingNewTabIds();
		const currentRows = rows();
		if (currentRows.length === 0) return;
		const current = selectedId();
		const visibleIndex = current
			? currentRows.findIndex((row) => row.node.id === current)
			: -1;
		if (current && visibleIndex !== -1) {
			const nextIndex = Math.max(
				0,
				Math.min(currentRows.length - 1, visibleIndex + delta),
			);
			const row = currentRows[nextIndex];
			if (row) {
				setSelectedId(row.node.id);
				setScrollTarget({ nodeId: row.node.id, focus: true });
			}
			return;
		}
		if (!current) {
			const row =
				delta > 0
					? currentRows[0]
					: currentRows[currentRows.length - 1];
			if (row) {
				setSelectedId(row.node.id);
				setScrollTarget({ nodeId: row.node.id, focus: true });
			}
			return;
		}

		const currentTree = tree();
		const fullRows = currentTree
			? flattenVisibleTree(currentTree, { isExpanded: () => true })
			: [];
		const fullIndex = fullRows.findIndex((row) => row.node.id === current);
		const visibleIds = new Set(currentRows.map((row) => row.node.id));
		const direction = delta > 0 ? 1 : -1;
		let row: TreeRow | undefined;
		for (
			let index = fullIndex + direction;
			fullIndex !== -1 && index >= 0 && index < fullRows.length;
			index += direction
		) {
			if (visibleIds.has(fullRows[index].node.id)) {
				row = fullRows[index];
				break;
			}
		}
		if (!row && fullIndex !== -1) {
			for (
				let index = fullIndex - direction;
				index >= 0 && index < fullRows.length;
				index -= direction
			) {
				if (visibleIds.has(fullRows[index].node.id)) {
					row = fullRows[index];
					break;
				}
			}
		}
		if (!row) {
			row =
				delta > 0
					? currentRows[0]
					: currentRows[currentRows.length - 1];
		}
		if (row) {
			setSelectedId(row.node.id);
			setScrollTarget({ nodeId: row.node.id, focus: true });
		}
	}

	function selectEdge(edge: "first" | "last"): void {
		clearPendingNewTabIds();
		const currentRows = rows();
		if (currentRows.length === 0) return;
		const row =
			edge === "first"
				? currentRows[0]
				: currentRows[currentRows.length - 1];
		if (!row || row.node.id === selectedId()) return;
		setSelectedId(row.node.id);
		setScrollTarget({ nodeId: row.node.id, focus: true });
	}

	function toggleGroup(group: GroupNode): void {
		const key = windowKey();
		if (!key) return;
		const toggle = beginToggle(group.id, "collapsed", group.collapsed);
		finishToggle(toggle.key, "group:collapse", {
			windowKey: key,
			groupId: group.id,
			collapsed: toggle.desired,
		});
	}

	function clearPendingCollapsedToggles(nodeIds: Iterable<NodeId>): void {
		for (const nodeId of nodeIds) {
			pendingToggles.delete(toggleKey(nodeId, "collapsed"));
		}
	}

	function clearAllPendingCollapsedToggles(): void {
		for (const key of [...pendingToggles.keys()]) {
			if (parseToggleKey(key).field === "collapsed") {
				pendingToggles.delete(key);
			}
		}
	}

	function collapseGroupChildren(groupId: NodeId): void {
		const key = windowKey();
		if (!key) return;
		const current = tree();
		// The command collapses this group's descendants, not the group itself,
		// so clear pending collapse overlays only for the groups it changes.
		clearPendingCollapsedToggles(
			current
				? getDescendantGroups(current, groupId).map((group) => group.id)
				: [],
		);
		void runCommand("group:collapse", {
			windowKey: key,
			groupId,
			collapsed: true,
			scope: "descendants",
		});
	}

	function collapseAllGroups(groupId: NodeId): void {
		const key = windowKey();
		if (!key) return;
		// A pending collapse overlay must not mask the new authoritative state
		// for any group in the window.
		clearAllPendingCollapsedToggles();
		void runCommand("group:collapse", {
			windowKey: key,
			groupId,
			collapsed: true,
			scope: "all",
		});
	}

	async function createGroup(
		parentId: NodeId | null = null,
	): Promise<NodeId | null> {
		const key = windowKey();
		if (!key) return null;
		const result = await runCommand("group:create", {
			windowKey: key,
			parentId,
		});
		const id = result.ok ? extractNodeId(result.data) : null;
		if (id) {
			setDetailsOpen(true);
			setSelectedId(id);
			setPendingRenameId(id);
			await revealNode(id, { focus: false });
		}
		return id;
	}

	async function createSubgroup(parentId: NodeId): Promise<NodeId | null> {
		return createGroup(parentId);
	}

	async function createTab(parentId?: NodeId | null): Promise<void> {
		const key = windowKey();
		if (!key) return;
		const current = tree();
		const activeId = activeTabId();
		const activeTab =
			current && activeId !== null
				? findTabByTabId(current, activeId)
				: undefined;
		const targetParent =
			parentId === undefined ? (activeTab?.parentId ?? null) : parentId;
		const result = await runCommand("tab:create", {
			windowKey: key,
			parentId: targetParent,
			active: true,
		});
		const id = result.ok ? extractNodeId(result.data) : null;
		if (id) {
			setSelectedId(id);
			setScrollTarget({ nodeId: id, focus: false });
		}
	}

	function renameGroup(groupId: NodeId, title: string): void {
		const key = windowKey();
		if (!key || !title.trim()) return;
		void runCommand("group:rename", {
			windowKey: key,
			groupId,
			title: title.trim(),
		});
	}

	function setGroupColor(groupId: NodeId, color: GroupColor): void {
		const key = windowKey();
		if (!key) return;
		void runCommand("group:color", { windowKey: key, groupId, color });
	}

	function setGroupDetached(groupId: NodeId, detached: boolean): void {
		pendingToggles.delete(toggleKey(groupId, "detached"));
		const key = windowKey();
		if (!key) return;
		void runCommand("group:setDetached", {
			windowKey: key,
			groupId,
			detached,
		});
	}

	function toggleGroupDetached(group: GroupNode): void {
		const key = windowKey();
		if (!key) return;
		const toggle = beginToggle(group.id, "detached", group.detached);
		finishToggle(toggle.key, "group:setDetached", {
			windowKey: key,
			groupId: group.id,
			detached: toggle.desired,
		});
	}

	function deleteGroup(groupId: NodeId, closeTabs = true): void {
		const key = windowKey();
		if (!key) return;
		void runCommand("group:delete", {
			windowKey: key,
			groupId,
			mode: closeTabs ? "delete" : "reparent",
			closeTabs,
		});
	}

	function requestDeleteGroup(group: GroupNode, closeTabs: boolean): void {
		const count = descendantTabCount(group.id);
		const threshold = settings().behavior.closeGroupConfirmThreshold;
		const warning =
			count > 0 && closeTabs
				? count === 1
					? t("sidebarConfirmDeleteCloseOne", [
							group.title,
							String(count),
						])
					: t("sidebarConfirmDeleteCloseMany", [
							group.title,
							String(count),
						])
				: count > 0
					? count === 1
						? t("sidebarConfirmDeleteKeepOne", [
								group.title,
								String(count),
							])
						: t("sidebarConfirmDeleteKeepMany", [
								group.title,
								String(count),
							])
					: t("sidebarConfirmDelete", [group.title]);
		if (!window.confirm(warning)) return;
		if (
			closeTabs &&
			count > 0 &&
			count > threshold &&
			!window.confirm(
				t("sidebarConfirmDeleteThreshold", [
					group.title,
					String(count),
				]),
			)
		) {
			return;
		}
		deleteGroup(group.id, closeTabs);
	}

	function editGroup(groupId: NodeId): void {
		const group = tree()?.nodes[groupId];
		if (!group || !isGroup(group)) return;
		clearPendingNewTabIds();
		setDetailsOpen(true);
		setSelectedId(groupId);
		setPendingRenameId(groupId);
		setScrollTarget({ nodeId: groupId, focus: false });
	}

	async function moveNode(
		nodeId: NodeId,
		targetId: NodeId,
		position: "before" | "after" | "into",
	): Promise<void> {
		const key = windowKey();
		if (!key) return;
		const result = await runCommand("node:move", {
			windowKey: key,
			nodeId,
			targetId,
			position,
		});
		if (!result.ok || position !== "into") return;
		const target = tree()?.nodes[targetId];
		if (target && isGroup(target) && target.collapsed) {
			await runCommand("group:collapse", {
				windowKey: key,
				groupId: targetId,
				collapsed: false,
			});
		}
	}

	async function moveNodeToRoot(nodeId: NodeId): Promise<void> {
		const key = windowKey();
		if (!key) return;
		await runCommand("node:moveToParent", {
			windowKey: key,
			nodeId,
			parentId: null,
		});
	}

	function activateTab(tabId: number): void {
		void runCommand("tab:activate", { tabId });
	}

	function editTab(tab: TabNode): void {
		clearPendingNewTabIds();
		setDetailsOpen(true);
		setSelectedId(tab.id);
		setScrollTarget({ nodeId: tab.id, focus: false });
	}

	function closeTab(tab: TabNode): void {
		const key = windowKey();
		if (!key) return;
		void runCommand("tab:close", { windowKey: key, nodeId: tab.id });
	}

	function setTabPinned(tab: TabNode, pinned: boolean): void {
		pendingToggles.delete(toggleKey(tab.id, "pinned"));
		void runCommand("tab:setPinned", { tabId: tab.tabId, pinned });
	}

	function toggleTabPinned(tab: TabNode): void {
		const toggle = beginToggle(tab.id, "pinned", tab.pinned);
		finishToggle(toggle.key, "tab:setPinned", {
			tabId: tab.tabId,
			pinned: toggle.desired,
		});
	}

	function setTabMuted(tab: TabNode, muted: boolean): void {
		pendingToggles.delete(toggleKey(tab.id, "muted"));
		void runCommand("tab:setMuted", { tabId: tab.tabId, muted });
	}

	function toggleTabMuted(tab: TabNode): void {
		const toggle = beginToggle(tab.id, "muted", tab.muted);
		finishToggle(toggle.key, "tab:setMuted", {
			tabId: tab.tabId,
			muted: toggle.desired,
		});
	}

	async function removeTabFromGroup(tab: TabNode): Promise<boolean> {
		const key = windowKey();
		if (!key || tab.parentId === null) return false;
		const result = await runCommand("node:moveToParent", {
			windowKey: key,
			nodeId: tab.id,
			parentId: null,
		});
		if (!result.ok) return false;
		setSelectedId(tab.id);
		setScrollTarget({ nodeId: tab.id, focus: true });
		return true;
	}

	function addTag(node: TreeNode, tag: string, scope: TagScope): void {
		const key = windowKey();
		if (!key) return;
		void runCommand("tag:add", {
			windowKey: key,
			nodeId: node.id,
			tag,
			scope: isTab(node) ? scope : "tab",
		});
	}

	function removeTag(node: TreeNode, tag: string, scope: TagScope): void {
		const key = windowKey();
		if (!key) return;
		void runCommand("tag:remove", {
			windowKey: key,
			nodeId: node.id,
			tag,
			scope: isTab(node) ? scope : "tab",
		});
	}

	function openOptions(): void {
		void runCommand("options:open", {});
	}

	function openQuickSearch(): void {
		void runCommand("search:open", {});
	}

	function closeSidebar(): void {
		void api.closeSidebar(boundWindowId ?? undefined).catch((error) => {
			setError(error instanceof Error ? error.message : String(error));
		});
	}

	function dismissError(): void {
		setError(null);
	}

	function selectDetailsFallback(): void {
		const current = tree();
		if (!current) return;
		const activeId = activeTabId();
		const activeTab =
			activeId === null ? undefined : findTabByTabId(current, activeId);
		const visibleRows = rows();
		const visibleActive = activeTab
			? visibleRows.find((row) => row.node.id === activeTab.id)
			: undefined;
		const target = visibleActive?.node ?? visibleRows[0]?.node;
		if (target) setSelectedId(target.id);
	}

	function toggleDetails(): void {
		if (detailsOpen() && selectedNode()) {
			setDetailsOpen(false);
			return;
		}
		if (!selectedNode()) selectDetailsFallback();
		if (!selectedNode()) {
			setDetailsOpen(false);
			return;
		}
		setDetailsOpen(true);
	}

	function clearPendingRename(): void {
		setPendingRenameId(null);
	}

	function openGroupPicker(tab: TabNode): void {
		setGroupPickerTabId(tab.id);
	}

	function closeGroupPicker(): void {
		setGroupPickerTabId(null);
	}

	async function moveTabToGroup(
		tab: TabNode,
		groupId: NodeId,
	): Promise<boolean> {
		const key = windowKey();
		if (!key) return false;
		const result = await runCommand("node:moveToParent", {
			windowKey: key,
			nodeId: tab.id,
			parentId: groupId,
		});
		if (!result.ok) return false;
		await revealGroup(groupId);
		setSelectedId(tab.id);
		setScrollTarget({ nodeId: tab.id, focus: true });
		return true;
	}

	async function createGroupFromTab(tab: TabNode): Promise<NodeId | null> {
		const key = windowKey();
		if (!key) return null;
		const result = await runCommand("group:create", {
			windowKey: key,
			parentId: tab.parentId,
			tabIds: [tab.id],
		});
		const id = result.ok ? extractNodeId(result.data) : null;
		if (!id) return null;
		setDetailsOpen(true);
		setSelectedId(id);
		setPendingRenameId(id);
		await revealNode(id, { focus: false });
		return id;
	}

	function clearScrollTarget(): void {
		setScrollTarget(null);
	}

	function urlTagsFor(url: string): string[] {
		const state = publicState()?.state;
		if (!state) return [];
		const key = windowKey();
		return getUrlTagsForTree(
			state,
			key ? state.windows[key] : undefined,
			url,
		);
	}

	function groupPathFor(groupId: NodeId): string {
		const current = tree();
		if (!current) return "";
		try {
			return getGroupPathString(current, groupId);
		} catch {
			return "";
		}
	}

	function descendantTabCount(groupId: NodeId): number {
		const current = tree();
		return current ? countGroupTabs(current, groupId) : 0;
	}

	async function revealNode(
		nodeId: NodeId,
		options: {
			select?: boolean;
			focus?: boolean;
		} = {},
	): Promise<void> {
		const current = tree();
		if (!current || !current.nodes[nodeId]) return;

		let chain: NodeId[] = [];
		try {
			chain = [...getAncestorIds(current, nodeId), nodeId];
		} catch {
			chain = [nodeId];
		}

		for (const id of chain) {
			const node = current.nodes[id];
			if (node && isGroup(node) && node.collapsed) {
				await runCommand("group:collapse", {
					windowKey: current.windowKey,
					groupId: id,
					collapsed: false,
				});
			}
		}
		if (options.select) setSelectedId(nodeId);
		setScrollTarget({ nodeId, focus: options.focus ?? true });
	}

	async function revealGroup(groupId: NodeId): Promise<void> {
		const current = tree();
		if (!current || !isGroup(current.nodes[groupId])) return;
		await revealNode(groupId, {
			select: true,
			focus: true,
		});
	}

	createEffect(() => {
		const tabId = activeTabId();
		if (tabId === null) {
			lastActiveTabId = null;
			return;
		}
		if (tabId === lastActiveTabId) return;
		const current = tree();
		if (!current) return;
		const tab = findTabByTabId(current, tabId);
		if (!tab) return;
		lastActiveTabId = tabId;
		const visible = rows().some((row) => row.node.id === tab.id);
		if (visible) {
			setScrollTarget({ nodeId: tab.id, focus: false });
			return;
		}
		void revealNode(tab.id, { select: false, focus: false });
	});

	return {
		api,
		capabilities: api.capabilities,
		publicState,
		loading,
		error,
		tree,
		windowKey,
		windowId,
		activeTabId,
		persistenceWarning,
		settings,
		tagRegistry,
		rows,
		stats,
		selectedId,
		selectedNode,
		scrollTarget,
		detailsOpen,
		pendingRenameId,
		groupPickerTab,
		start,
		refresh,
		select,
		selectRelative,
		selectEdge,
		toggleGroup,
		toggleGroupDetached,
		collapseGroupChildren,
		collapseAllGroups,
		createGroup,
		createSubgroup,
		createTab,
		renameGroup,
		setGroupColor,
		setGroupDetached,
		deleteGroup,
		requestDeleteGroup,
		editGroup,
		moveNode,
		moveNodeToRoot,
		activateTab,
		editTab,
		closeTab,
		setTabPinned,
		setTabMuted,
		toggleTabPinned,
		toggleTabMuted,
		removeTabFromGroup,
		addTag,
		removeTag,
		openOptions,
		openQuickSearch,
		closeSidebar,
		dismissError,
		toggleDetails,
		clearPendingRename,
		openGroupPicker,
		closeGroupPicker,
		moveTabToGroup,
		createGroupFromTab,
		clearScrollTarget,
		urlTagsFor,
		groupPathFor,
		descendantTabCount,
		revealGroup,
	};
}

export type SidebarStore = ReturnType<typeof createSidebarStore>;

export type { AppState, GroupNode, TabNode, TreeNode };
