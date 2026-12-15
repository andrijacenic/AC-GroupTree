import {
	getApiCapabilities,
	isTabMuted,
	type BrowserApi,
	type BrowserCapabilities,
	type BrowserTab,
	type BrowserWindow,
} from "@/browser/api";
import { CommandError } from "@/core/errors";
import { validateTree } from "@/core/invariants";
import {
	clearNativeGroupBindings,
	hydrateTreeFromNative,
	reconcileTree,
	type ReconcileOptions,
} from "@/core/native";
import {
	createInitialState,
	deserializePrivateTrees,
	deserializeState,
	serializePrivateTrees,
	serializeState,
	cloneState,
} from "@/core/persistence";
import {
	createSearchIndex,
	searchIndex,
	type SearchIndexHandle,
	type SearchOptions,
} from "@/core/search";
import { normalizeSettings } from "@/core/settings";
import {
	addTagToNode,
	deleteTag,
	normalizeTags,
	removeTagFromNode,
	renameTag,
} from "@/core/tags";
import {
	cloneWindowTree,
	createGroup,
	createTab,
	deleteNode,
	findTabByTabId,
	getDescendantGroups,
	getDescendantTabs,
	groupTabs,
	indexOfNode,
	moveNode,
	moveNodeToParent,
	renameGroup,
	setGroupCollapsed,
	setGroupColor,
	setNativeGroupId,
	touchNode,
} from "@/core/tree";
import type {
	AppState,
	GroupColor,
	NativeSnapshot,
	NodeId,
	TabNode,
	TagScope,
	TreeNode,
	WindowKey,
	WindowTree,
} from "@/core/types";
import { isGroup, isTab } from "@/core/types";
import {
	isCommandMessage,
	type CommandMessage,
	type CommandResponse,
	type DataBackupInfo,
	type DataExportResult,
	type DataImportMode,
	type DataImportResult,
	type PublicState,
	type SearchCommandResult,
	type StateUpdateMessage,
} from "@/shared/messages";
import {
	attachTabStableIds,
	getTabStableId,
	TAB_IDENTITY_KEY,
	tabIdentityValue,
	takeNativeSnapshot,
	syncWindowToNative,
} from "./sync";

export interface ControllerOptions {
	api: BrowserApi;
	storageKey?: string;
	refreshDelayMs?: number;
	persistDelayMs?: number;
	persistRetryBaseMs?: number;
	persistRetryMaxMs?: number;
}

const WINDOW_KEY = "acgrouptree.windowKey";
const SEARCH_TAB_KEY = "acgrouptree.searchTab.v1";
const SESSION_ID_KEY = "acgrouptree.sessionId.v1";
const PRIVATE_STATE_KEY = "acgrouptree.privateState.v1";
const MOVED_TAB_TTL_MS = 2 * 60 * 1000;
const MOVED_TAB_LIMIT = 100;
const AUTO_BACKUP_INTERVAL_MS = 60 * 60 * 1000;
const AUTO_BACKUP_LIMIT = 3;
const AUTO_BACKUP_SUFFIX = ".autoBackup.";
const RECOVERY_BACKUP_LIMIT = 3;
const RECOVERY_BACKUP_SUFFIX = ".backup.";
const DATA_EXPORT_FORMAT = "acgrouptree-export";
const DATA_EXPORT_VERSION = 1;
const MAX_IMPORT_CHARS = 5_000_000;
const DATA_EXPORT_WARNING =
	"Export files contain tab URLs and titles. Store them securely.";
const PERSIST_RETRY_BASE_MS = 1000;
const PERSIST_RETRY_MAX_MS = 60 * 1000;
const PERSIST_WARNING_THRESHOLD = 2;
const WINDOW_MUTATION_COMMANDS = new Set([
	"group:create",
	"group:rename",
	"group:color",
	"group:collapse",
	"group:delete",
	"group:setDetached",
	"node:move",
	"node:moveToParent",
	"tab:close",
	"tab:create",
	"tag:add",
	"tag:remove",
]);

interface MovedTab {
	node: TabNode;
	at: number;
}

interface PendingNewTabOpener {
	openerTabId: number;
	waitForUrl: boolean;
}

function asArgs(message: CommandMessage): Record<string, unknown> {
	return message.args ?? {};
}

function backupSize(value: unknown): number {
	return typeof value === "string" ? value.length : 0;
}

function requireString(args: Record<string, unknown>, key: string): string {
	const value = args[key];
	if (typeof value !== "string" || !value) {
		throw new CommandError(`Missing string argument "${key}"`);
	}
	return value;
}

function optionalString(
	args: Record<string, unknown>,
	key: string,
): string | undefined {
	const value = args[key];
	return typeof value === "string" ? value : undefined;
}

function requireNumber(args: Record<string, unknown>, key: string): number {
	const value = args[key];
	if (typeof value !== "number" || !Number.isFinite(value)) {
		throw new CommandError(`Missing number argument "${key}"`);
	}
	return value;
}

function optionalNumber(
	args: Record<string, unknown>,
	key: string,
): number | undefined {
	const value = args[key];
	return typeof value === "number" && Number.isFinite(value)
		? value
		: undefined;
}

function windowIdFromSender(sender: unknown): number | undefined {
	if (!sender || typeof sender !== "object") return undefined;
	const tab = (sender as { tab?: unknown }).tab;
	if (tab && typeof tab === "object") {
		const windowId = (tab as { windowId?: unknown }).windowId;
		if (typeof windowId === "number" && Number.isFinite(windowId)) {
			return windowId;
		}
	}
	const windowId = (sender as { windowId?: unknown }).windowId;
	return typeof windowId === "number" && Number.isFinite(windowId)
		? windowId
		: undefined;
}

function optionalStringArray(
	args: Record<string, unknown>,
	key: string,
): string[] | undefined {
	const value = args[key];
	if (!Array.isArray(value)) return undefined;
	return value.filter((item): item is string => typeof item === "string");
}

function asTagScope(value: unknown): TagScope | undefined {
	return value === "tab" || value === "url" ? value : undefined;
}

function isGroupColorValue(value: unknown): value is GroupColor {
	return (
		typeof value === "string" &&
		[
			"blue",
			"cyan",
			"gray",
			"green",
			"orange",
			"pink",
			"purple",
			"red",
			"yellow",
		].includes(value)
	);
}

export class ACGroupTreeController {
	private readonly api: BrowserApi;
	private readonly storageKey: string;
	private readonly refreshDelayMs: number;
	private readonly persistDelayMs: number;
	private readonly persistRetryBaseMs: number;
	private readonly persistRetryMaxMs: number;
	private state: AppState = createInitialState();
	private readonly windowKeys = new Map<number, WindowKey>();
	private readonly refreshTimers = new Map<
		number,
		ReturnType<typeof setTimeout>
	>();
	private readonly busyWindows = new Set<number>();
	private readonly pendingWindows = new Set<number>();
	private readonly windowMutationQueues = new Map<WindowKey, Promise<void>>();
	private persistTimer: ReturnType<typeof setTimeout> | null = null;
	private persistInFlight: Promise<void> | null = null;
	private stateDirty = false;
	private persistFailureCount = 0;
	private persistWarning: string | null = null;
	private searchIndexRevision = -1;
	private readonly searchIndexCache = new Map<string, SearchIndexHandle>();
	private initialized = false;
	private initPromise: Promise<void> | null = null;
	private listenersRegistered = false;
	private readonly startupWindowIds = new Set<number>();
	private searchTabId: number | null = null;
	private searchTabWindowId: number | null = null;
	private searchTabIsPrivate: boolean | null = null;
	private searchOpenPromise: Promise<void> | null = null;
	private readonly movedTabNodes = new Map<string, MovedTab>();
	private readonly lastActiveTabByWindow = new Map<number, number>();
	private focusedWindowId = -1;
	private readonly pendingNewTabOpeners = new Map<
		number,
		PendingNewTabOpener
	>();
	private readonly explicitNewTabIds = new Set<number>();
	private lastAutoBackupAt = 0;
	private sessionId = "";
	private readonly capabilities: BrowserCapabilities;

	constructor(options: ControllerOptions) {
		this.api = options.api;
		this.capabilities = getApiCapabilities(options.api);
		this.storageKey = options.storageKey ?? "acgrouptree.state.v1";
		this.refreshDelayMs = options.refreshDelayMs ?? 180;
		this.persistDelayMs = options.persistDelayMs ?? 250;
		this.persistRetryBaseMs =
			options.persistRetryBaseMs ?? PERSIST_RETRY_BASE_MS;
		this.persistRetryMaxMs =
			options.persistRetryMaxMs ?? PERSIST_RETRY_MAX_MS;
	}

	async initialize(): Promise<void> {
		if (this.initialized) return;
		if (this.initPromise) return this.initPromise;
		this.initPromise = this.doInitialize().catch((error) => {
			this.initPromise = null;
			throw error;
		});
		return this.initPromise;
	}

	private async doInitialize(): Promise<void> {
		this.registerListeners();
		await this.configurePanelAction();
		this.state = await this.loadState();
		this.sessionId = await this.loadSessionId();
		const privateTrees = await this.loadPrivateTrees();
		if (Object.keys(privateTrees).length > 0) {
			this.state = {
				...this.state,
				windows: { ...this.state.windows, ...privateTrees },
			};
		}
		this.lastAutoBackupAt = await this.pruneAutoBackups();
		await this.pruneRecoveryBackups();
		await this.restoreIdentity();
		await this.resolveSearchTab();
		const windows = await this.api.windows.getAll({
			windowTypes: ["normal"],
		});
		const focusedWindow = windows.find((window) => window.focused);
		this.focusedWindowId = focusedWindow ? focusedWindow.id : -1;
		for (const window of windows) {
			await this.ensureWindowKey(window);
			await this.refreshWindow(window.id, {
				broadcast: false,
				persist: false,
			});
		}
		const currentWindows = await this.api.windows.getAll({
			windowTypes: ["normal"],
		});
		for (const window of currentWindows) {
			await this.ensureWindowKey(window);
		}
		const liveWindowIds = new Set(
			currentWindows.map((window) => window.id),
		);
		const activeKeys = new Set(this.windowKeys.values());
		const windowsMap: AppState["windows"] = {};
		for (const [key, tree] of Object.entries(this.state.windows)) {
			if (
				activeKeys.has(key) ||
				liveWindowIds.has(tree.windowId) ||
				this.busyWindows.has(tree.windowId) ||
				this.pendingWindows.has(tree.windowId) ||
				this.startupWindowIds.has(tree.windowId)
			) {
				windowsMap[key] = tree;
			}
		}
		this.state = { ...this.state, windows: windowsMap };
		await this.persistNow();
		this.startupWindowIds.clear();
		this.initialized = true;
	}

	private async restoreIdentity(): Promise<void> {
		const identity = this.api.identity;
		if (!identity) return;
		const publicWindows: AppState["windows"] = {};
		for (const [windowKey, tree] of Object.entries(this.state.windows)) {
			if (!tree.isPrivate) publicWindows[windowKey] = tree;
		}
		const result = await identity.restore(publicWindows);
		if (!result.cold) return;
		for (const match of result.windowMatches ?? []) {
			await this.api.sessions.setWindowValue(
				match.windowId,
				WINDOW_KEY,
				match.windowKey,
			);
		}
		for (const match of result.tabMatches ?? []) {
			await this.api.sessions.setTabValue(
				match.tabId,
				TAB_IDENTITY_KEY,
				tabIdentityValue(match.nodeId),
			);
		}
		let changed = false;
		const windows = { ...this.state.windows };
		for (const [windowKey, tree] of Object.entries(windows)) {
			if (tree.isPrivate) continue;
			const cleared = clearNativeGroupBindings(tree);
			if (cleared !== tree) {
				windows[windowKey] = cleared;
				changed = true;
			}
		}
		if (changed) this.state = { ...this.state, windows };
		await identity.completeRestore();
	}

	private async configurePanelAction(): Promise<void> {
		if (!this.api.panel?.configureAction) return;
		try {
			await this.api.panel.configureAction();
		} catch (error) {
			console.warn(
				"[AC-GroupTree] could not configure the panel action",
				error,
			);
		}
	}

	async refreshWindow(
		windowId: number,
		options: { broadcast?: boolean; persist?: boolean } = {},
	): Promise<void> {
		if (this.busyWindows.has(windowId)) {
			this.pendingWindows.add(windowId);
			return;
		}
		this.busyWindows.add(windowId);
		try {
			const window = await this.api.windows.get(windowId);
			if (window.type !== "normal") return;
			const windowKey = await this.ensureWindowKey(window);
			await this.withWindowMutation(windowKey, () =>
				this.refreshWindowLocked(window, windowKey, options),
			);
		} catch (error) {
			const message =
				error instanceof Error ? error.message : String(error);
			if (message.includes("not found")) {
				this.removeWindow(windowId);
			} else {
				console.error("[AC-GroupTree] refresh failed", error);
			}
		} finally {
			this.busyWindows.delete(windowId);
			if (this.pendingWindows.delete(windowId)) {
				this.scheduleRefresh(windowId, 0);
			}
		}
	}

	private async refreshWindowLocked(
		window: BrowserWindow,
		windowKey: WindowKey,
		options: { broadcast?: boolean; persist?: boolean },
	): Promise<void> {
		const windowId = window.id;
		const snapshot = this.withoutQuickSearchTabs(
			await attachTabStableIds(
				this.api,
				await takeNativeSnapshot(this.api, windowId),
			),
		);
		const activeTab = snapshot.tabs.find((tab) => tab.active);
		if (activeTab) {
			this.lastActiveTabByWindow.set(windowId, activeTab.id);
		}
		const carried = await this.applyMovedTabNodes(windowKey, snapshot);
		const existing = this.state.windows[windowKey];
		const previousTabs = new Map<NodeId, TabNode>();
		if (existing) {
			for (const node of Object.values(existing.nodes)) {
				if (isTab(node)) previousTabs.set(node.id, node);
			}
		}
		const result = existing
			? reconcileTree(existing, snapshot, this.reconcileOptions())
			: hydrateTreeFromNative(windowKey, snapshot, window.incognito);
		const merged = this.mergeCarriedTabNodes(result.tree, carried);
		const restored = this.applyTombstones(
			windowKey,
			merged,
			previousTabs,
			result.removedTabIds,
			result.addedTabIds,
		);
		let tree =
			existing &&
			!result.changed &&
			restored === merged &&
			merged === result.tree
				? existing
				: restored;
		if (this.state.windows[windowKey] !== existing) {
			this.pendingWindows.add(windowId);
			return;
		}
		tree = this.applyNewTabOpenerHints(tree);
		tree.windowId = windowId;
		tree.isPrivate = window.incognito;
		tree.sessionId = this.sessionId;
		if (result.warnings.length > 0) {
			console.warn("[AC-GroupTree] reconcile warnings", result.warnings);
		}
		this.state = {
			...this.state,
			revision: this.state.revision + 1,
			windows: { ...this.state.windows, [windowKey]: tree },
		};
		if (
			this.state.settings.behavior.syncNativeGroups &&
			this.capabilities.nativeTabGroups
		) {
			const synced = await this.projectAndReconcile(tree, windowId, true);
			if (this.state.windows[windowKey] !== tree) {
				this.pendingWindows.add(windowId);
				return;
			}
			tree = synced;
			this.state.windows[windowKey] = tree;
		}
		await this.persistTabStableIds(tree, snapshot);
		if (options.persist !== false) await this.persistNow();
		if (options.broadcast !== false) {
			await this.broadcast(
				await this.buildPublicState(windowKey, windowId),
			);
		}
	}

	private async projectAndReconcile(
		tree: WindowTree,
		windowId: number,
		preferNativeOrder: boolean,
	): Promise<WindowTree> {
		if (tree.isPrivate) return tree;
		try {
			const sync = await syncWindowToNative(this.api, tree, windowId, {
				syncNativeTitles: this.state.settings.behavior.syncNativeTitles,
				syncNativeCollapse:
					this.state.settings.behavior.syncNativeCollapse,
				preferNativeOrder,
			});
			if (sync.applied.warnings.length > 0) {
				console.warn(
					"[AC-GroupTree] native sync warnings",
					sync.applied.warnings,
				);
			}
			let next = tree;
			for (const created of sync.applied.createdGroups) {
				if (next.nodes[created.treeGroupId]) {
					next = setNativeGroupId(
						next,
						created.treeGroupId,
						created.nativeGroupId,
					);
				}
			}
			const reconciled = reconcileTree(
				next,
				this.withoutQuickSearchTabs(
					await attachTabStableIds(this.api, sync.snapshot),
				),
				this.reconcileOptions(),
			);
			return reconciled.changed ? reconciled.tree : next;
		} catch (error) {
			console.error("[AC-GroupTree] native sync failed", error);
			return tree;
		}
	}

	private applyNewTabOpenerHints(tree: WindowTree): WindowTree {
		let next = tree;
		for (const [newTabId, hint] of this.pendingNewTabOpeners) {
			const newTab = findTabByTabId(next, newTabId);
			if (!newTab) continue;
			if (this.explicitNewTabIds.has(newTabId)) {
				this.pendingNewTabOpeners.delete(newTabId);
				continue;
			}
			if (newTab.pinned || newTab.parentId !== null) {
				this.pendingNewTabOpeners.delete(newTabId);
				continue;
			}
			if (hint.waitForUrl) {
				const url = newTab.url.trim();
				if (url === "" || url === "about:blank") continue;
			}
			const opener = findTabByTabId(next, hint.openerTabId);
			if (!opener || opener.pinned || opener.parentId === null) {
				this.pendingNewTabOpeners.delete(newTabId);
				continue;
			}
			const group = next.nodes[opener.parentId];
			if (!group || !isGroup(group)) {
				this.pendingNewTabOpeners.delete(newTabId);
				continue;
			}
			this.pendingNewTabOpeners.delete(newTabId);
			if (next === tree) next = cloneWindowTree(tree);
			moveNodeToParent(
				next,
				newTab.id,
				group.id,
				indexOfNode(next, opener.id) + 1,
			);
			touchNode(next, newTab.id, (node) =>
				isTab(node) ? { ...node, virtualPlacement: true } : node,
			);
		}
		for (const tabId of this.explicitNewTabIds) {
			if (findTabByTabId(next, tabId))
				this.explicitNewTabIds.delete(tabId);
		}
		return next;
	}

	private withoutQuickSearchTabs(snapshot: NativeSnapshot): NativeSnapshot {
		const searchUrl = this.api.runtime.getURL("search.html");
		return {
			...snapshot,
			tabs: snapshot.tabs.filter((tab) => !tab.url.startsWith(searchUrl)),
		};
	}

	async handleCommand(
		message: unknown,
		sender?: unknown,
	): Promise<CommandResponse> {
		await this.initialize();
		if (!isCommandMessage(message)) {
			return { ok: false, error: "Invalid AC-GroupTree command" };
		}
		const args = asArgs(message);
		const senderWindowId = windowIdFromSender(sender);
		const execute = async (): Promise<CommandResponse> => {
			try {
				switch (message.command) {
					case "state:get":
						return {
							ok: true,
							publicState: await this.resolvePublicState(
								optionalNumber(args, "windowId") ??
									senderWindowId,
							),
						};
					case "group:create":
						return await this.commandCreateGroup(args);
					case "group:rename":
						return await this.commandRenameGroup(args);
					case "group:color":
						return await this.commandSetGroupColor(args);
					case "group:collapse":
						return await this.commandSetGroupCollapsed(args);
					case "group:delete":
						return await this.commandDeleteGroup(args);
					case "group:setDetached":
						return await this.commandSetGroupDetached(args);
					case "node:move":
						return await this.commandMoveNode(args);
					case "node:moveToParent":
						return await this.commandMoveNodeToParent(args);
					case "tab:activate":
						return await this.commandActivateTab(args);
					case "tab:close":
						return await this.commandCloseTab(args);
					case "tab:create":
						return await this.commandCreateTab(args);
					case "tab:setPinned":
						return await this.commandSetTabPinned(args);
					case "tab:setMuted":
						return await this.commandSetTabMuted(args);
					case "tag:add":
						return await this.commandAddTag(args);
					case "tag:remove":
						return await this.commandRemoveTag(args);
					case "tag:rename":
						return await this.commandRenameTag(
							args,
							senderWindowId,
						);
					case "tag:delete":
						return await this.commandDeleteTag(
							args,
							senderWindowId,
						);
					case "settings:update":
						return await this.commandUpdateSettings(args);
					case "search":
						return await this.commandSearch(args, senderWindowId);
					case "search:open":
						await this.openSearch();
						return { ok: true };
					case "search:close": {
						const remembered = await this.resolveSearchTab();
						await this.clearSearchTab();
						if (remembered) {
							try {
								// Remove by id even if another window is focused:
								// the caller's search tab can live in a different
								// window after a cross-window activation.
								await this.api.tabs.remove(remembered.tabId);
							} catch {
								// The user may have already closed the search tab.
							}
						}
						return { ok: true };
					}
					case "data:export":
						return await this.commandDataExport();
					case "data:import":
						return await this.commandDataImport(args);
					case "data:clear":
						return await this.commandDataClear(args);
					case "data:listBackups":
						return await this.commandDataListBackups();
					case "options:open":
						await this.api.runtime.openOptionsPage?.();
						return { ok: true };
					default:
						return {
							ok: false,
							error: `Unknown command ${String(message.command)}`,
						};
				}
			} catch (error) {
				return {
					ok: false,
					error:
						error instanceof Error ? error.message : String(error),
					code:
						error instanceof CommandError ? error.code : undefined,
				};
			}
		};
		const windowKey = optionalString(args, "windowKey");
		if (windowKey && WINDOW_MUTATION_COMMANDS.has(message.command)) {
			return this.withWindowMutation(windowKey, execute);
		}
		return execute();
	}

	private async withWindowMutation<T>(
		windowKey: WindowKey,
		run: () => Promise<T>,
	): Promise<T> {
		const previous =
			this.windowMutationQueues.get(windowKey) ?? Promise.resolve();
		let release!: () => void;
		const gate = new Promise<void>((resolve) => {
			release = resolve;
		});
		const tail = previous.then(
			() => gate,
			() => gate,
		);
		this.windowMutationQueues.set(windowKey, tail);
		await previous.catch(() => undefined);
		try {
			return await run();
		} finally {
			release();
			if (this.windowMutationQueues.get(windowKey) === tail) {
				this.windowMutationQueues.delete(windowKey);
			}
		}
	}

	getState(): AppState {
		return cloneState(this.state);
	}

	async flush(): Promise<void> {
		await this.persistNow();
	}

	async shutdown(): Promise<void> {
		this.unregisterListeners();
		for (const timer of this.refreshTimers.values()) clearTimeout(timer);
		this.refreshTimers.clear();
		if (this.persistTimer) clearTimeout(this.persistTimer);
		this.persistTimer = null;
		await this.persistNow();
	}

	private async commandCreateGroup(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const tree = this.requireTree(windowKey);
		const parentId = optionalString(args, "parentId") ?? null;
		const title = optionalString(args, "title");
		const colorValue = args.color;
		const color = isGroupColorValue(colorValue) ? colorValue : undefined;
		const tabIds = optionalStringArray(args, "tabIds") ?? [];
		const maxGroupDepth = this.state.settings.behavior.maxGroupDepth;
		let next: WindowTree;
		let groupId: NodeId;
		if (tabIds.length > 0) {
			const result = groupTabs(
				cloneWindowTree(tree),
				tabIds,
				{
					title,
					parentId,
				},
				maxGroupDepth,
			);
			next = result.tree;
			groupId = result.group.id;
			if (color) next = setGroupColor(next, groupId, color);
		} else {
			const result = createGroup(
				cloneWindowTree(tree),
				{
					title,
					color,
					parentId,
				},
				maxGroupDepth,
			);
			next = result.tree;
			groupId = result.group.id;
		}
		return this.finishMutation(windowKey, next, { groupId });
	}

	private async commandRenameGroup(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const groupId = requireString(args, "groupId");
		const title = requireString(args, "title");
		const tree = renameGroup(this.requireTree(windowKey), groupId, title);
		return this.finishMutation(windowKey, tree, { groupId });
	}

	private async commandSetGroupColor(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const groupId = requireString(args, "groupId");
		const color = args.color;
		if (!isGroupColorValue(color)) {
			throw new CommandError("Invalid group color");
		}
		const tree = setGroupColor(this.requireTree(windowKey), groupId, color);
		return this.finishMutation(windowKey, tree, { groupId, color });
	}

	private async commandSetGroupCollapsed(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const groupId = requireString(args, "groupId");
		const collapsed = args.collapsed;
		if (typeof collapsed !== "boolean") {
			throw new CommandError('Missing boolean argument "collapsed"');
		}
		const rawScope = args.scope;
		if (
			rawScope !== undefined &&
			rawScope !== "group" &&
			rawScope !== "descendants" &&
			rawScope !== "all"
		) {
			throw new CommandError("Invalid collapse scope");
		}
		const scope = rawScope ?? "group";
		let tree = this.requireTree(windowKey);
		const group = tree.nodes[groupId];
		if (!group || !isGroup(group)) {
			throw new CommandError(`Group ${groupId} not found`);
		}
		const targetIds =
			scope === "all"
				? Object.values(tree.nodes)
						.filter(isGroup)
						.map((candidate) => candidate.id)
				: scope === "descendants"
					? getDescendantGroups(tree, groupId).map(
							(candidate) => candidate.id,
						)
					: [groupId];
		for (const targetId of targetIds) {
			const target = tree.nodes[targetId];
			if (isGroup(target) && target.collapsed !== collapsed) {
				tree = setGroupCollapsed(tree, targetId, collapsed);
			}
		}
		return this.finishMutation(windowKey, tree, {
			groupId,
			collapsed,
			scope,
			groupIds: targetIds,
		});
	}

	private async commandDeleteGroup(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const groupId = requireString(args, "groupId");
		const mode = args.mode === "delete" ? "delete" : "reparent";
		const closeTabs = args.closeTabs === true;
		let tree = this.requireTree(windowKey);
		const group = tree.nodes[groupId];
		if (!group || !isGroup(group)) {
			throw new CommandError(`Group ${groupId} not found`);
		}
		const tabIds = getDescendantTabs(tree, groupId).map((tab) => tab.tabId);
		if (closeTabs && tabIds.length > 0) {
			await this.api.tabs.remove(tabIds);
		}
		tree = deleteNode(
			cloneWindowTree(tree),
			groupId,
			mode,
			this.state.settings.behavior.maxGroupDepth,
		);
		return this.finishMutation(windowKey, tree, { closedTabIds: tabIds });
	}

	private async commandSetGroupDetached(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const groupId = requireString(args, "groupId");
		const detached = args.detached === true;
		let tree = this.requireTree(windowKey);
		const group = tree.nodes[groupId];
		if (!group || !isGroup(group)) {
			throw new CommandError(`Group ${groupId} not found`);
		}
		if (detached) {
			tree = setNativeGroupId(tree, groupId, null);
		}
		tree = cloneWindowTree(tree);
		touchNode(tree, groupId, (current) => {
			if (!isGroup(current))
				throw new CommandError("Node is not a group");
			return {
				...current,
				detached,
				detachedBy: detached ? "user" : undefined,
			};
		});
		return this.finishMutation(windowKey, tree, { groupId, detached });
	}

	private async commandMoveNode(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const nodeId = requireString(args, "nodeId");
		const targetId = requireString(args, "targetId");
		const position = args.position;
		if (
			position !== "before" &&
			position !== "after" &&
			position !== "into"
		) {
			throw new CommandError("Invalid drop position");
		}
		const tree = moveNode(
			cloneWindowTree(this.requireTree(windowKey)),
			{
				nodeId,
				targetId,
				position,
			},
			this.state.settings.behavior.maxGroupDepth,
		);
		return this.finishMutation(windowKey, tree, {
			nodeId,
			targetId,
			position,
		});
	}

	private async commandMoveNodeToParent(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const nodeId = requireString(args, "nodeId");
		const parentId = optionalString(args, "parentId") ?? null;
		const tree = this.requireTree(windowKey);
		const index =
			optionalNumber(args, "index") ??
			(parentId === null
				? tree.root.length
				: tree.nodes[parentId] && isGroup(tree.nodes[parentId])
					? tree.nodes[parentId].children.length
					: 0);
		const next = moveNodeToParent(
			cloneWindowTree(tree),
			nodeId,
			parentId,
			index,
			this.state.settings.behavior.maxGroupDepth,
		);
		return this.finishMutation(windowKey, next, { nodeId, parentId });
	}

	private async commandActivateTab(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const tabId = requireNumber(args, "tabId");
		const tab = await this.api.tabs.get(tabId);
		await this.api.windows.update(tab.windowId, { focused: true });
		await this.api.tabs.update(tabId, { active: true });
		return {
			ok: true,
			publicState: await this.resolvePublicState(tab.windowId),
		};
	}

	private async commandCloseTab(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const nodeId = requireString(args, "nodeId");
		const tree = this.requireTree(windowKey);
		const node = tree.nodes[nodeId];
		if (!node || !isTab(node)) {
			throw new CommandError(`Tab ${nodeId} not found`);
		}
		await this.api.tabs.remove(node.tabId);
		this.recordTombstone(node);
		const next = deleteNode(cloneWindowTree(tree), nodeId, "delete");
		return this.finishMutation(windowKey, next, { tabId: node.tabId });
	}

	private applyTombstones(
		windowKey: WindowKey,
		tree: WindowTree,
		previousTabs: Map<NodeId, TabNode>,
		removedTabIds: NodeId[],
		addedTabIds: NodeId[],
	): WindowTree {
		if (tree.isPrivate) return tree;
		for (const nodeId of removedTabIds) {
			const node = previousTabs.get(nodeId);
			if (
				node &&
				!this.movedTabNodes.has(node.id) &&
				!this.findTabNodeInOtherWindows(windowKey, node.id)
			) {
				this.recordTombstone(node);
			}
		}

		let next = tree;
		for (const nodeId of addedTabIds) {
			const added = next.nodes[nodeId];
			if (!isTab(added)) continue;
			const node = added;
			const tombstone = this.state.tombstones[node.id];
			if (!tombstone) continue;
			const group = tombstone.groupId
				? next.nodes[tombstone.groupId]
				: undefined;
			if (group && isGroup(group)) {
				next = cloneWindowTree(next);
				moveNodeToParent(
					next,
					node.id,
					group.id,
					group.children.length,
				);
			}
			const tombstones = { ...this.state.tombstones };
			delete tombstones[node.id];
			this.state = { ...this.state, tombstones };
		}
		return next;
	}

	private recordTombstone(node: TabNode): void {
		if (this.state.windows[node.windowKey]?.isPrivate) return;
		const tombstones = {
			...this.state.tombstones,
			[node.id]: {
				deletedAt: Date.now(),
				groupId: this.findAncestorGroupId(node),
			},
		};
		this.state = { ...this.state, tombstones };
	}

	private findAncestorGroupId(node: TabNode): NodeId | null {
		const seen = new Set<NodeId>();
		let parentId = node.parentId;
		while (parentId && !seen.has(parentId)) {
			seen.add(parentId);
			const parent = this.state.windows[node.windowKey]?.nodes[parentId];
			if (!parent) return null;
			if (isGroup(parent)) return parent.id;
			parentId = parent.parentId;
		}
		return null;
	}

	private async commandSetTabPinned(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const tabId = requireNumber(args, "tabId");
		const pinned = args.pinned;
		if (typeof pinned !== "boolean") {
			throw new CommandError('Missing boolean argument "pinned"');
		}
		const tab = await this.api.tabs.get(tabId);
		const window = await this.api.windows.get(tab.windowId);
		const windowKey = await this.ensureWindowKey(window);
		await this.withWindowMutation(windowKey, async () => {
			await this.api.tabs.update(tabId, { pinned });
			await this.refreshWindowLocked(window, windowKey, {
				broadcast: false,
			});
		});
		return {
			ok: true,
			publicState: await this.resolvePublicState(tab.windowId),
		};
	}

	private async commandSetTabMuted(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const tabId = requireNumber(args, "tabId");
		const muted = args.muted;
		if (typeof muted !== "boolean") {
			throw new CommandError('Missing boolean argument "muted"');
		}
		const tab = await this.api.tabs.get(tabId);
		const window = await this.api.windows.get(tab.windowId);
		const windowKey = await this.ensureWindowKey(window);
		await this.withWindowMutation(windowKey, async () => {
			await this.api.tabs.update(tabId, { muted });
			await this.refreshWindowLocked(window, windowKey, {
				broadcast: false,
			});
		});
		return {
			ok: true,
			publicState: await this.resolvePublicState(tab.windowId),
		};
	}

	private async commandCreateTab(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const tree = this.requireTree(windowKey);
		const parentId = optionalString(args, "parentId") ?? null;
		const url = optionalString(args, "url");
		const created = await this.api.tabs.create({
			windowId: tree.windowId,
			...(url ? { url } : {}),
			active: args.active !== false,
		});
		this.explicitNewTabIds.add(created.id);
		this.pendingNewTabOpeners.delete(created.id);
		const result = createTab(cloneWindowTree(tree), {
			tabId: created.id,
			title: created.title,
			url: created.url,
			favIconUrl: created.favIconUrl,
			parentId,
			pinned: created.pinned,
			splitViewId: created.splitViewId ?? null,
			cookieStoreId: created.cookieStoreId,
			discarded: created.discarded,
			audible: created.audible,
			muted: isTabMuted(created),
		});
		return this.finishMutation(windowKey, result.tree, {
			tabId: created.id,
			nodeId: result.tab.id,
		});
	}

	private async commandAddTag(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const nodeId = requireString(args, "nodeId");
		const tag = requireString(args, "tag");
		const scope =
			asTagScope(args.scope) ??
			this.state.settings.tags.defaultTabTagScope;
		this.state = addTagToNode(this.state, windowKey, nodeId, tag, scope);
		return this.finishStateMutation(windowKey);
	}

	private async commandRemoveTag(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const windowKey = requireString(args, "windowKey");
		const nodeId = requireString(args, "nodeId");
		const tag = requireString(args, "tag");
		const scope =
			asTagScope(args.scope) ??
			this.state.settings.tags.defaultTabTagScope;
		this.state = removeTagFromNode(
			this.state,
			windowKey,
			nodeId,
			tag,
			scope,
		);
		return this.finishStateMutation(windowKey);
	}

	private async commandRenameTag(
		args: Record<string, unknown>,
		senderWindowId?: number,
	): Promise<CommandResponse> {
		const oldTag = requireString(args, "oldTag");
		const newTag = requireString(args, "newTag");
		const windowKey = await this.resolveCommandWindowKey(
			args,
			senderWindowId,
		);
		this.state = renameTag(this.state, oldTag, newTag, windowKey);
		return this.finishStateMutation(windowKey);
	}

	private async commandDeleteTag(
		args: Record<string, unknown>,
		senderWindowId?: number,
	): Promise<CommandResponse> {
		const tag = requireString(args, "tag");
		const windowKey = await this.resolveCommandWindowKey(
			args,
			senderWindowId,
		);
		this.state = deleteTag(this.state, tag, windowKey);
		return this.finishStateMutation(windowKey);
	}

	private async commandUpdateSettings(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const settings = normalizeSettings(args.settings);
		this.state = {
			...this.state,
			revision: this.state.revision + 1,
			settings,
		};
		if (
			settings.behavior.syncNativeGroups &&
			this.capabilities.nativeTabGroups
		) {
			for (const windowKey of Object.keys(this.state.windows)) {
				await this.withWindowMutation(windowKey, () =>
					this.syncAfterTreeChangeLocked(windowKey),
				);
			}
		}
		await this.persistNow();
		const windowKey = await this.currentWindowKey();
		const publicState = await this.buildPublicStateForKey(windowKey);
		await this.broadcast(publicState);
		return { ok: true, publicState };
	}

	private async commandSearch(
		args: Record<string, unknown>,
		senderWindowId?: number,
	): Promise<CommandResponse> {
		const query = requireString(args, "query");
		const requestedWindowKey = optionalString(args, "windowKey");
		const requestedWindowId =
			optionalNumber(args, "windowId") ?? senderWindowId;
		let publicState: PublicState;
		if (requestedWindowKey) {
			publicState = await this.buildPublicStateForKey(requestedWindowKey);
		} else if (requestedWindowId !== undefined) {
			publicState = await this.resolvePublicState(requestedWindowId);
		} else {
			publicState = await this.buildPublicStateForKey(
				await this.currentWindowKey(),
			);
		}
		const windowKey = publicState.windowKey;
		const scope =
			args.scope === "all-windows" || args.scope === "window"
				? args.scope
				: this.state.settings.search.scope;
		const options: SearchOptions = {
			windowKey,
			scope,
			activeTabId: publicState.activeTabId,
			fuzzy: this.state.settings.search.fuzzy,
			limit: this.state.settings.search.resultLimit,
			includeGroupTags: this.state.settings.tags.includeGroupTagsInSearch,
			includeUrlTags: this.state.settings.tags.includeUrlTagsInSearch,
		};
		const results = searchIndex(
			this.searchIndexFor(options),
			query,
			options,
		);
		const data: SearchCommandResult = { results, scope };
		return { ok: true, data, publicState };
	}

	private searchIndexFor(options: SearchOptions): SearchIndexHandle {
		if (this.searchIndexRevision !== this.state.revision) {
			this.searchIndexCache.clear();
			this.searchIndexRevision = this.state.revision;
		}
		const key = [
			options.windowKey ?? "",
			options.scope ?? "window",
			options.activeTabId ?? "",
			options.fuzzy === false ? "0" : "1",
			options.includeGroupTags === false ? "0" : "1",
			options.includeUrlTags === false ? "0" : "1",
			options.includePrivate === true ? "1" : "0",
		].join("|");
		let handle = this.searchIndexCache.get(key);
		if (!handle) {
			handle = createSearchIndex(this.state, options);
			this.searchIndexCache.set(key, handle);
		}
		return handle;
	}

	private async finishMutation(
		windowKey: WindowKey,
		tree: WindowTree,
		data?: unknown,
	): Promise<CommandResponse> {
		this.state = {
			...this.state,
			revision: this.state.revision + 1,
			windows: { ...this.state.windows, [windowKey]: tree },
		};
		await this.syncAfterTreeChangeLocked(windowKey);
		await this.persistNow();
		const publicState = await this.buildPublicStateForKey(windowKey);
		await this.broadcast(publicState);
		return { ok: true, data, publicState };
	}

	private async finishStateMutation(
		windowKey: WindowKey,
	): Promise<CommandResponse> {
		await this.persistNow();
		const publicState = await this.buildPublicStateForKey(windowKey);
		await this.broadcast(publicState);
		return { ok: true, publicState };
	}

	private async commandDataExport(): Promise<CommandResponse> {
		const state = JSON.parse(serializeState(this.state)) as AppState;
		const exportedAt = new Date().toISOString();
		const data: DataExportResult = {
			format: DATA_EXPORT_FORMAT,
			version: DATA_EXPORT_VERSION,
			exportedAt,
			filename: `acgrouptree-export-${exportedAt.slice(0, 10)}.json`,
			warning: DATA_EXPORT_WARNING,
			json: JSON.stringify({
				format: DATA_EXPORT_FORMAT,
				version: DATA_EXPORT_VERSION,
				exportedAt,
				state,
			}),
		};
		return { ok: true, data };
	}

	private async commandDataImport(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		const mode: DataImportMode | null =
			args.mode === "merge" || args.mode === "replace" ? args.mode : null;
		if (!mode) {
			throw new CommandError(
				'Import mode must be "merge" or "replace"',
				"invalid_import_mode",
			);
		}
		if (mode === "replace" && args.confirm !== true) {
			throw new CommandError(
				"Replacing all data requires confirmation",
				"confirmation_required",
			);
		}
		const raw = args.data;
		const text =
			typeof raw === "string"
				? raw
				: raw && typeof raw === "object"
					? JSON.stringify(raw)
					: "";
		if (!text.trim()) {
			throw new CommandError("Import data is missing", "invalid_import");
		}
		if (text.length > MAX_IMPORT_CHARS) {
			throw new CommandError(
				`Import file is larger than ${MAX_IMPORT_CHARS} characters`,
				"import_too_large",
			);
		}
		let parsed: unknown;
		try {
			parsed = JSON.parse(text);
		} catch {
			throw new CommandError(
				"Import file is not valid JSON",
				"invalid_import",
			);
		}
		let imported: AppState;
		try {
			imported = deserializeState(this.importStatePayload(parsed));
		} catch (error) {
			throw new CommandError(
				`Import rejected: ${error instanceof Error ? error.message : String(error)}`,
				"invalid_import",
			);
		}
		imported = {
			...imported,
			windows: this.withoutPrivateWindows(imported.windows),
		};
		this.state =
			mode === "replace"
				? { ...imported, revision: this.state.revision + 1 }
				: this.mergeImportedState(imported, this.state);
		await this.persistNow();
		await this.broadcastAllWindows();
		const data: DataImportResult = {
			mode,
			windows: Object.keys(imported.windows).length,
		};
		return { ok: true, data };
	}

	private async commandDataClear(
		args: Record<string, unknown>,
	): Promise<CommandResponse> {
		if (args.confirm !== true) {
			throw new CommandError(
				"Clearing all data requires confirmation",
				"confirmation_required",
			);
		}
		await this.flush();
		await this.clearSearchTab();
		if (this.api.storage.local.clear) {
			await this.api.storage.local.clear();
		} else {
			const stored = await this.api.storage.local.get(null);
			await this.api.storage.local.remove([
				this.storageKey,
				WINDOW_KEY,
				SEARCH_TAB_KEY,
				...this.autoBackupKeys(stored).map((entry) => entry.key),
				...this.recoveryBackupKeys(stored).map((entry) => entry.key),
			]);
		}
		await this.api.storage.session.remove([
			SEARCH_TAB_KEY,
			PRIVATE_STATE_KEY,
		]);
		this.state = {
			...createInitialState(),
			revision: this.state.revision + 1,
		};
		await this.persistNow();
		await this.broadcastAllWindows();
		return { ok: true };
	}

	private async commandDataListBackups(): Promise<CommandResponse> {
		const stored = await this.api.storage.local.get(null);
		const backups: DataBackupInfo[] = [
			...this.autoBackupKeys(stored).map((entry) => ({
				key: entry.key,
				kind: "automatic" as const,
				timestamp: entry.timestamp,
				sizeBytes: backupSize(stored[entry.key]),
			})),
			...this.recoveryBackupKeys(stored).map((entry) => ({
				key: entry.key,
				kind: "recovery" as const,
				timestamp: entry.timestamp,
				sizeBytes: backupSize(stored[entry.key]),
			})),
		].sort((left, right) => right.timestamp - left.timestamp);
		return { ok: true, data: { backups: backups.slice(0, 50) } };
	}

	private importStatePayload(parsed: unknown): unknown {
		if (
			parsed &&
			typeof parsed === "object" &&
			!Array.isArray(parsed) &&
			(parsed as { format?: unknown }).format === DATA_EXPORT_FORMAT
		) {
			const version = (parsed as { version?: unknown }).version;
			if (typeof version !== "number" || version > DATA_EXPORT_VERSION) {
				throw new CommandError(
					`Export version ${String(version)} is not supported`,
					"unsupported_import_version",
				);
			}
			return (parsed as { state?: unknown }).state;
		}
		return parsed;
	}

	private withoutPrivateWindows(
		windows: AppState["windows"],
	): AppState["windows"] {
		const publicWindows: AppState["windows"] = {};
		for (const [windowKey, tree] of Object.entries(windows)) {
			if (tree.isPrivate || windowKey.startsWith("private-")) continue;
			publicWindows[windowKey] = tree;
		}
		return publicWindows;
	}

	private mergeImportedState(
		imported: AppState,
		current: AppState,
	): AppState {
		const windows = { ...current.windows };
		for (const [windowKey, tree] of Object.entries(imported.windows)) {
			if (tree.isPrivate || windowKey.startsWith("private-")) continue;
			const existing = windows[windowKey];
			if (!existing) {
				windows[windowKey] = cloneWindowTree(tree);
				continue;
			}
			const merged = this.mergeImportedTree(existing, tree);
			if (merged) windows[windowKey] = merged;
		}
		const urlTags = { ...current.urlTags };
		for (const [url, binding] of Object.entries(imported.urlTags)) {
			const existing = urlTags[url];
			urlTags[url] = existing
				? {
						tags: normalizeTags([
							...existing.tags,
							...binding.tags,
						]),
						updatedAt: Math.max(
							existing.updatedAt,
							binding.updatedAt,
						),
					}
				: binding;
		}
		return {
			...current,
			revision: current.revision + 1,
			windows,
			urlTags,
			tagRegistry: { ...imported.tagRegistry, ...current.tagRegistry },
			tombstones: { ...imported.tombstones, ...current.tombstones },
		};
	}

	private mergeImportedTree(
		current: WindowTree,
		imported: WindowTree,
	): WindowTree | null {
		const next = cloneWindowTree(current);
		let pending = Object.values(imported.nodes)
			.filter((node) => !next.nodes[node.id])
			.map((node) => JSON.parse(JSON.stringify(node)) as TreeNode);
		let changed = true;
		while (pending.length > 0 && changed) {
			changed = false;
			const remaining: TreeNode[] = [];
			for (const node of pending) {
				if (node.parentId !== null && !next.nodes[node.parentId]) {
					remaining.push(node);
					continue;
				}
				if (
					node.kind === "tab" &&
					Object.values(next.nodes).some(
						(existing) =>
							isTab(existing) && existing.tabId === node.tabId,
					)
				) {
					continue;
				}
				const copy = { ...node, windowKey: next.windowKey };
				next.nodes[copy.id] = copy;
				const parent = copy.parentId ? next.nodes[copy.parentId] : null;
				if (parent && isGroup(parent)) {
					if (!parent.children.includes(copy.id)) {
						parent.children.push(copy.id);
					}
				} else {
					next.root.push(copy.id);
				}
				changed = true;
			}
			pending = remaining;
		}
		return validateTree(next).length > 0 ? null : next;
	}

	private async broadcastAllWindows(): Promise<void> {
		for (const [windowKey, tree] of Object.entries(this.state.windows)) {
			await this.broadcast(
				await this.buildPublicState(windowKey, tree.windowId),
			);
		}
	}

	private async syncAfterTreeChangeLocked(
		windowKey: WindowKey,
	): Promise<void> {
		const tree = this.state.windows[windowKey];
		if (!tree || tree.windowId < 0) return;
		if (
			!this.state.settings.behavior.syncNativeGroups ||
			!this.capabilities.nativeTabGroups
		) {
			return;
		}
		const next = await this.projectAndReconcile(tree, tree.windowId, false);
		if (this.state.windows[windowKey] === tree) {
			this.state.windows[windowKey] = next;
		} else {
			this.scheduleRefresh(tree.windowId, 0);
		}
	}

	private requireTree(windowKey: WindowKey): WindowTree {
		const tree = this.state.windows[windowKey];
		if (!tree) throw new CommandError(`Window ${windowKey} is not tracked`);
		return tree;
	}

	private reconcileOptions(): ReconcileOptions {
		return {
			syncNativeGroups: this.state.settings.behavior.syncNativeGroups,
			syncNativeTitles: this.state.settings.behavior.syncNativeTitles,
			syncNativeCollapse: this.state.settings.behavior.syncNativeCollapse,
			keepVirtualGroups: this.state.settings.behavior.keepVirtualGroups,
			maxGroupDepth: this.state.settings.behavior.maxGroupDepth,
			sessionId: this.sessionId,
		};
	}

	private async loadSessionId(): Promise<string> {
		try {
			const stored = await this.api.storage.session.get({
				[SESSION_ID_KEY]: null,
			});
			const existing = stored[SESSION_ID_KEY];
			if (typeof existing === "string" && existing) return existing;
		} catch (error) {
			console.warn(
				"[AC-GroupTree] could not read the session identity",
				error,
			);
		}
		const generated = `sess-${crypto.randomUUID()}`;
		try {
			await this.api.storage.session.set({
				[SESSION_ID_KEY]: generated,
			});
		} catch (error) {
			console.warn(
				"[AC-GroupTree] could not store the session identity",
				error,
			);
		}
		return generated;
	}

	private async loadState(): Promise<AppState> {
		const stored = await this.api.storage.local.get({
			[this.storageKey]: null,
		});
		const raw = stored[this.storageKey];
		if (raw === null || raw === undefined) {
			return createInitialState();
		}
		try {
			let droppedWindows = false;
			const state = deserializeState(raw, {
				onWindowDropped: ({ windowKey, violations }) => {
					droppedWindows = true;
					console.warn(
						`[AC-GroupTree] dropped invalid saved window ${windowKey}`,
						violations,
					);
				},
			});
			if (droppedWindows) {
				await this.writeRecoveryBackup(raw);
			}
			return state;
		} catch (error) {
			console.error("[AC-GroupTree] saved state is invalid", error);
			await this.writeRecoveryBackup(raw);
			return createInitialState();
		}
	}

	private async writeRecoveryBackup(raw: unknown): Promise<void> {
		try {
			await this.api.storage.local.set({
				[`${this.storageKey}${RECOVERY_BACKUP_SUFFIX}${Date.now()}`]:
					raw,
			});
			await this.pruneRecoveryBackups();
		} catch (error) {
			console.warn(
				"[AC-GroupTree] failed to write recovery backup",
				error,
			);
		}
	}

	private persistNow(): Promise<void> {
		if (this.persistTimer) {
			clearTimeout(this.persistTimer);
			this.persistTimer = null;
		}
		const run = (this.persistInFlight ?? Promise.resolve()).then(
			() => this.writePersistedState(),
			() => this.writePersistedState(),
		);
		const tracked = run.then(
			() => undefined,
			() => undefined,
		);
		this.persistInFlight = tracked;
		void tracked.finally(() => {
			if (this.persistInFlight === tracked) this.persistInFlight = null;
		});
		return run;
	}

	private async writePersistedState(): Promise<void> {
		const revision = this.state.revision;
		const serialized = serializeState(this.state);
		try {
			await this.api.storage.local.set({
				[this.storageKey]: serialized,
			});
		} catch (error) {
			this.handlePersistFailure(error);
			throw error;
		}
		this.stateDirty = revision !== this.state.revision;
		this.persistFailureCount = 0;
		if (this.persistWarning) {
			this.persistWarning = null;
			await this.broadcastPersistWarning();
		}
		if (this.stateDirty) this.schedulePersist();
		await this.writeAutoBackup(serialized);
		await this.writePrivateTrees();
	}

	private async loadPrivateTrees(): Promise<AppState["windows"]> {
		try {
			const stored = await this.api.storage.session.get({
				[PRIVATE_STATE_KEY]: null,
			});
			const raw = stored[PRIVATE_STATE_KEY];
			if (raw === null || raw === undefined) return {};
			return deserializePrivateTrees(raw, {
				onWindowDropped: ({ windowKey, violations }) => {
					console.warn(
						`[AC-GroupTree] dropped invalid saved private window ${windowKey}`,
						violations,
					);
				},
			});
		} catch (error) {
			console.warn(
				"[AC-GroupTree] failed to restore private windows",
				error,
			);
			return {};
		}
	}

	private async writePrivateTrees(): Promise<void> {
		const privateTrees: AppState["windows"] = {};
		for (const [windowKey, tree] of Object.entries(this.state.windows)) {
			if (tree.isPrivate) privateTrees[windowKey] = tree;
		}
		try {
			if (Object.keys(privateTrees).length === 0) {
				await this.api.storage.session.remove(PRIVATE_STATE_KEY);
				return;
			}
			await this.api.storage.session.set({
				[PRIVATE_STATE_KEY]: serializePrivateTrees(privateTrees),
			});
		} catch (error) {
			console.warn(
				"[AC-GroupTree] failed to persist private windows",
				error,
			);
		}
	}

	private handlePersistFailure(error: unknown): void {
		this.stateDirty = true;
		this.persistFailureCount += 1;
		const message = error instanceof Error ? error.message : String(error);
		console.error("[AC-GroupTree] failed to persist state", error);
		if (
			this.persistFailureCount >= PERSIST_WARNING_THRESHOLD &&
			!this.persistWarning
		) {
			this.persistWarning = `Changes are not being saved (${message}). Retrying automatically.`;
			void this.broadcastPersistWarning();
		}
		this.schedulePersist(
			Math.min(
				this.persistRetryBaseMs *
					2 ** Math.max(0, this.persistFailureCount - 1),
				this.persistRetryMaxMs,
			),
		);
	}

	private async broadcastPersistWarning(): Promise<void> {
		for (const [windowKey, tree] of Object.entries(this.state.windows)) {
			await this.broadcast(
				await this.buildPublicState(windowKey, tree.windowId),
			);
		}
	}

	private autoBackupKeys(
		stored: Record<string, unknown>,
	): Array<{ key: string; timestamp: number }> {
		const prefix = `${this.storageKey}${AUTO_BACKUP_SUFFIX}`;
		return this.timestampedKeys(stored, prefix);
	}

	private recoveryBackupKeys(
		stored: Record<string, unknown>,
	): Array<{ key: string; timestamp: number }> {
		const prefix = `${this.storageKey}${RECOVERY_BACKUP_SUFFIX}`;
		return this.timestampedKeys(stored, prefix);
	}

	private timestampedKeys(
		stored: Record<string, unknown>,
		prefix: string,
	): Array<{ key: string; timestamp: number }> {
		return Object.keys(stored)
			.filter((key) => key.startsWith(prefix))
			.map((key) => ({
				key,
				timestamp: Number(key.slice(prefix.length)),
			}))
			.filter((entry) => Number.isFinite(entry.timestamp));
	}

	private async pruneAutoBackups(): Promise<number> {
		try {
			const stored = await this.api.storage.local.get(null);
			const backups = this.autoBackupKeys(stored).sort(
				(left, right) => right.timestamp - left.timestamp,
			);
			const stale = backups
				.slice(AUTO_BACKUP_LIMIT)
				.map((entry) => entry.key);
			if (stale.length > 0) {
				await this.api.storage.local.remove(stale);
			}
			return backups[0]?.timestamp ?? 0;
		} catch (error) {
			console.warn(
				"[AC-GroupTree] automatic backup pruning failed",
				error,
			);
			return 0;
		}
	}

	private async pruneRecoveryBackups(): Promise<void> {
		try {
			const stored = await this.api.storage.local.get(null);
			const backups = this.recoveryBackupKeys(stored).sort(
				(left, right) => right.timestamp - left.timestamp,
			);
			const stale = backups
				.slice(RECOVERY_BACKUP_LIMIT)
				.map((entry) => entry.key);
			if (stale.length > 0) {
				await this.api.storage.local.remove(stale);
			}
		} catch (error) {
			console.warn(
				"[AC-GroupTree] recovery backup pruning failed",
				error,
			);
		}
	}

	private async writeAutoBackup(serialized: string): Promise<void> {
		if (!this.state.settings.data.autoBackup) return;
		const now = Date.now();
		if (now - this.lastAutoBackupAt < AUTO_BACKUP_INTERVAL_MS) return;
		try {
			await this.api.storage.local.set({
				[`${this.storageKey}${AUTO_BACKUP_SUFFIX}${now}`]: serialized,
			});
			this.lastAutoBackupAt = now;
			await this.pruneAutoBackups();
		} catch (error) {
			console.warn("[AC-GroupTree] automatic backup failed", error);
		}
	}

	private schedulePersist(delayMs = this.persistDelayMs): void {
		if (this.persistTimer) clearTimeout(this.persistTimer);
		this.persistTimer = setTimeout(() => {
			this.persistTimer = null;
			void this.persistNow().catch(() => undefined);
		}, delayMs);
		this.stateDirty = true;
	}

	private scheduleRefresh(
		windowId: number,
		delay = this.refreshDelayMs,
	): void {
		if (windowId < 0) return;
		const existing = this.refreshTimers.get(windowId);
		if (existing) clearTimeout(existing);
		this.refreshTimers.set(
			windowId,
			setTimeout(() => {
				this.refreshTimers.delete(windowId);
				void this.refreshWindow(windowId);
			}, delay),
		);
	}

	private scheduleRefreshAfterReady(
		windowId: number,
		delay = this.refreshDelayMs,
	): void {
		if (windowId < 0) return;
		if (this.initialized) {
			this.scheduleRefresh(windowId, delay);
			return;
		}
		void this.initialize()
			.then(() => this.scheduleRefresh(windowId, delay))
			.catch((error) => {
				console.error(
					"[AC-GroupTree] could not queue window refresh",
					error,
				);
			});
	}

	private async ensureWindowKey(window: BrowserWindow): Promise<WindowKey> {
		const cached = this.windowKeys.get(window.id);
		if (cached) return cached;
		if (window.incognito) {
			const key = `private-${window.id}`;
			this.windowKeys.set(window.id, key);
			return key;
		}
		const stored = await this.api.sessions.getWindowValue(
			window.id,
			WINDOW_KEY,
		);
		if (typeof stored === "string" && stored) {
			this.windowKeys.set(window.id, stored);
			return stored;
		}
		const key = `w-${crypto.randomUUID()}`;
		await this.api.sessions.setWindowValue(window.id, WINDOW_KEY, key);
		this.windowKeys.set(window.id, key);
		return key;
	}

	private async currentWindowKey(): Promise<WindowKey> {
		const window = await this.api.windows.getLastFocused({
			windowTypes: ["normal"],
		});
		const key = await this.ensureWindowKey(window);
		if (!this.state.windows[key]) await this.refreshWindow(window.id);
		return key;
	}

	private async resolveCommandWindowKey(
		args: Record<string, unknown>,
		senderWindowId?: number,
	): Promise<WindowKey> {
		const requested = optionalString(args, "windowKey");
		if (requested) return requested;
		if (senderWindowId !== undefined) {
			const window = await this.api.windows.get(senderWindowId);
			const key = await this.ensureWindowKey(window);
			if (!this.state.windows[key]) await this.refreshWindow(window.id);
			return key;
		}
		return this.currentWindowKey();
	}

	private async resolvePublicState(windowId?: number): Promise<PublicState> {
		const window =
			windowId === undefined
				? await this.api.windows.getLastFocused({
						windowTypes: ["normal"],
					})
				: await this.api.windows.get(windowId);
		const key = await this.ensureWindowKey(window);
		if (!this.state.windows[key]) {
			await this.refreshWindow(window.id);
		}
		return this.buildPublicState(key, window.id);
	}

	private async buildPublicState(
		windowKey: WindowKey,
		windowId: number,
	): Promise<PublicState> {
		const activeTabs = await this.api.tabs
			.query({ windowId, active: true })
			.catch(() => []);
		const state = cloneState(this.state);
		if (!state.windows[windowKey]?.isPrivate) {
			for (const [key, tree] of Object.entries(state.windows)) {
				if (tree.isPrivate) delete state.windows[key];
			}
		} else {
			for (const [key, tree] of Object.entries(state.windows)) {
				if (tree.isPrivate && key !== windowKey)
					delete state.windows[key];
			}
		}
		return {
			state,
			windowKey,
			windowId,
			activeTabId: activeTabs[0]?.id ?? null,
			persistenceWarning: this.persistWarning,
		};
	}

	private async buildPublicStateForKey(
		windowKey: WindowKey,
	): Promise<PublicState> {
		const tree = this.state.windows[windowKey];
		const windowId = tree?.windowId ?? -1;
		return this.buildPublicState(windowKey, windowId);
	}

	private async broadcast(publicState: PublicState): Promise<void> {
		const message: StateUpdateMessage = {
			type: "acgrouptree:state",
			publicState,
		};
		try {
			if (this.api.runtime.notify) {
				await this.api.runtime.notify(message);
			} else {
				await this.api.runtime.sendMessage(message);
			}
		} catch (error) {
			console.warn("[AC-GroupTree] state broadcast failed", error);
		}
	}

	private async applyMovedTabNodes(
		windowKey: WindowKey,
		snapshot: NativeSnapshot,
	): Promise<Map<number, TabNode>> {
		const carried = new Map<number, TabNode>();
		this.pruneMovedTabs();
		for (const nativeTab of snapshot.tabs) {
			const stableId = nativeTab.stableId;
			if (!stableId) continue;
			const current = this.state.windows[windowKey];
			const existingNode = current?.nodes[stableId];
			if (existingNode && isTab(existingNode)) continue;

			let source: TabNode | null = null;
			const cached = this.movedTabNodes.get(stableId);
			if (cached) {
				source = { ...cached.node };
				this.movedTabNodes.delete(stableId);
			} else {
				const found = this.findTabNodeInOtherWindows(
					windowKey,
					stableId,
				);
				if (found) {
					if (
						await this.sourceWindowClaimsIdentity(
							found.key,
							stableId,
						)
					) {
						// Another open tab still owns this identity. Give the
						// duplicate a fresh one instead of stealing the node.
						delete nativeTab.stableId;
						continue;
					}
					this.removeTabNodeFromTree(found.key, found.node.id);
					source = { ...found.node };
				}
			}
			if (!source) continue;

			if (current) {
				const target = cloneWindowTree(current);
				const node: TabNode = {
					...source,
					windowKey,
					tabId: nativeTab.id,
					parentId: null,
				};
				target.nodes[node.id] = node;
				target.root.push(node.id);
				target.revision += 1;
				this.state.windows[windowKey] = target;
			} else {
				carried.set(nativeTab.id, source);
			}
		}
		return carried;
	}

	private findTabNodeInOtherWindows(
		windowKey: WindowKey,
		stableId: string,
	): { key: WindowKey; node: TabNode } | null {
		for (const [key, tree] of Object.entries(this.state.windows)) {
			if (key === windowKey) continue;
			const node = tree.nodes[stableId];
			if (node && isTab(node)) return { key, node };
		}
		return null;
	}

	private async sourceWindowClaimsIdentity(
		sourceKey: WindowKey,
		stableId: string,
	): Promise<boolean> {
		const sourceTree = this.state.windows[sourceKey];
		if (!sourceTree) return false;
		try {
			const tabs = await this.api.tabs.query({
				windowId: sourceTree.windowId,
			});
			for (const tab of tabs) {
				if ((await getTabStableId(this.api, tab.id)) === stableId) {
					return true;
				}
			}
		} catch {
			return false;
		}
		return false;
	}

	private removeTabNodeFromTree(windowKey: WindowKey, nodeId: NodeId): void {
		const tree = this.state.windows[windowKey];
		if (!tree) return;
		const remaining = deleteNode(cloneWindowTree(tree), nodeId, "delete");
		this.state = {
			...this.state,
			windows: { ...this.state.windows, [windowKey]: remaining },
		};
		this.schedulePersist();
	}

	private mergeCarriedTabNodes(
		tree: WindowTree,
		carried: Map<number, TabNode>,
	): WindowTree {
		if (carried.size === 0) return tree;
		const next = cloneWindowTree(tree);
		for (const [nativeId, source] of carried) {
			const node = Object.values(next.nodes).find(
				(candidate) => isTab(candidate) && candidate.tabId === nativeId,
			);
			if (!node || !isTab(node)) continue;
			next.nodes[node.id] = {
				...node,
				tags: [...source.tags],
				tagScope: source.tagScope,
				createdAt: Math.min(node.createdAt, source.createdAt),
				updatedAt: Date.now(),
			};
		}
		return next;
	}

	private async persistTabStableIds(
		tree: WindowTree,
		snapshot: NativeSnapshot,
	): Promise<void> {
		await Promise.all(
			snapshot.tabs.map(async (nativeTab) => {
				const node = Object.values(tree.nodes).find(
					(candidate) =>
						isTab(candidate) && candidate.tabId === nativeTab.id,
				);
				if (!node) return;
				if (nativeTab.stableId === node.id) return;
				try {
					await this.api.sessions.setTabValue(
						nativeTab.id,
						TAB_IDENTITY_KEY,
						tabIdentityValue(node.id),
					);
				} catch (error) {
					console.warn(
						"[AC-GroupTree] could not store tab identity",
						error,
					);
				}
			}),
		);
	}

	private cacheMovedTab(node: TabNode): void {
		this.pruneMovedTabs();
		if (this.movedTabNodes.size >= MOVED_TAB_LIMIT) {
			let oldestId: string | null = null;
			let oldestAt = Number.POSITIVE_INFINITY;
			for (const [id, entry] of this.movedTabNodes) {
				if (entry.at < oldestAt) {
					oldestAt = entry.at;
					oldestId = id;
				}
			}
			if (oldestId !== null) this.movedTabNodes.delete(oldestId);
		}
		this.movedTabNodes.set(node.id, {
			node: { ...node },
			at: Date.now(),
		});
	}

	private pruneMovedTabs(): void {
		const cutoff = Date.now() - MOVED_TAB_TTL_MS;
		for (const [id, entry] of this.movedTabNodes) {
			if (entry.at < cutoff) this.movedTabNodes.delete(id);
		}
	}

	private removeWindow(windowId: number): void {
		const key = this.windowKeys.get(windowId);
		const windows = { ...this.state.windows };
		let changed = false;
		if (key) {
			this.windowKeys.delete(windowId);
			if (windows[key]) {
				delete windows[key];
				changed = true;
			}
		}
		for (const [candidateKey, tree] of Object.entries(windows)) {
			if (tree.windowId === windowId) {
				delete windows[candidateKey];
				changed = true;
			}
		}
		if (changed) {
			this.state = { ...this.state, windows };
			this.schedulePersist();
		}
	}

	private readonly handleWindowCreated = (window: BrowserWindow): void => {
		if (window.type !== "normal") return;
		if (!this.initialized) this.startupWindowIds.add(window.id);
		this.scheduleRefreshAfterReady(window.id);
	};

	private readonly handleWindowRemoved = (windowId: number): void => {
		this.startupWindowIds.delete(windowId);
		if (this.focusedWindowId === windowId) this.focusedWindowId = -1;
		this.removeWindow(windowId);
	};

	private readonly handleWindowFocus = (windowId: number): void => {
		this.focusedWindowId = windowId;
		if (windowId >= 0) this.scheduleRefreshAfterReady(windowId, 0);
	};

	private readonly handleTabCreated = (tab: BrowserTab): void => {
		if (this.explicitNewTabIds.has(tab.id)) {
			this.scheduleRefreshAfterReady(tab.windowId);
			return;
		}
		if (!this.isSearchTab(tab)) {
			// Ctrl+T has no openerTabId, so use the tab that was active
			// before the new tab took over. External links also have no
			// opener, but they are created while the browser is not focused.
			const fallback = this.lastActiveTabByWindow.get(tab.windowId);
			let opener: PendingNewTabOpener | undefined;
			if (tab.openerTabId !== undefined) {
				opener = {
					openerTabId: tab.openerTabId,
					waitForUrl: false,
				};
			} else if (
				tab.active &&
				fallback !== undefined &&
				this.focusedWindowId === tab.windowId
			) {
				opener = {
					openerTabId: fallback,
					waitForUrl: true,
				};
			}
			if (opener && opener.openerTabId !== tab.id) {
				this.pendingNewTabOpeners.set(tab.id, opener);
			}
		}
		this.scheduleRefreshAfterReady(tab.windowId);
	};

	private readonly handleTabUpdated = (
		_tabId: number,
		_changeInfo: Record<string, unknown>,
		tab: { windowId: number },
	): void => {
		this.scheduleRefreshAfterReady(tab.windowId);
	};

	private readonly handleTabRemoved = (
		tabId: number,
		info: { windowId: number },
	): void => {
		this.pendingNewTabOpeners.delete(tabId);
		this.explicitNewTabIds.delete(tabId);
		if (this.searchTabId === tabId) {
			this.searchTabId = null;
			this.searchTabWindowId = null;
			void this.clearSearchTab();
		}
		this.scheduleRefreshAfterReady(info.windowId);
	};

	private readonly handleTabMoved = (
		_tabId: number,
		info: { windowId: number },
	): void => {
		this.scheduleRefreshAfterReady(info.windowId);
	};

	private readonly handleTabActivated = (info: {
		windowId: number;
		tabId: number;
	}): void => {
		this.lastActiveTabByWindow.set(info.windowId, info.tabId);
		this.scheduleRefreshAfterReady(info.windowId, 0);
	};

	private readonly handleTabAttached = (
		_tabId: number,
		info: { newWindowId: number },
	): void => {
		this.scheduleRefreshAfterReady(info.newWindowId, 0);
	};

	private readonly handleTabDetached = (
		tabId: number,
		info: { oldWindowId: number },
	): void => {
		const key = this.windowKeys.get(info.oldWindowId);
		const tree = key ? this.state.windows[key] : undefined;
		if (tree) {
			const node = Object.values(tree.nodes).find(
				(candidate) => isTab(candidate) && candidate.tabId === tabId,
			);
			if (node && isTab(node)) this.cacheMovedTab(node);
		}
		this.scheduleRefreshAfterReady(info.oldWindowId, 0);
	};

	private readonly handleTabGroupChanged = (group: {
		windowId: number;
	}): void => {
		this.scheduleRefreshAfterReady(group.windowId);
	};

	private readonly handleRuntimeSuspend = (): void => {
		void this.flush().catch((error) => {
			console.warn("[AC-GroupTree] suspend flush failed", error);
		});
	};

	private readonly handleActionClicked = (): void => {
		const action = this.api.sidebarAction;
		if (!action) return;
		const opening = action.toggle ? action.toggle() : action.open();
		void opening.catch((error) => {
			console.warn("[AC-GroupTree] could not open sidebar", error);
		});
	};

	private readonly handleCommandShortcut = (
		command: string,
		tab?: BrowserTab,
	): void => {
		if (command === "search-tabs") {
			void this.openSearch().catch((error) => {
				console.warn(
					"[AC-GroupTree] could not open quick search",
					error,
				);
			});
			return;
		}
		if (
			command === this.capabilities.panelCommand &&
			command !== "_execute_sidebar_action"
		) {
			void this.openPanel(tab?.windowId).catch((error) => {
				console.warn("[AC-GroupTree] could not open panel", error);
			});
		}
	};

	private async openPanel(windowId?: number): Promise<void> {
		let target = windowId;
		if (target === undefined && this.focusedWindowId >= 0) {
			target = this.focusedWindowId;
		}
		if (this.api.panel) {
			await this.api.panel.open(target);
			return;
		}
		if (!this.api.sidebarAction) return;
		if (this.api.sidebarAction.toggle) {
			await this.api.sidebarAction.toggle();
		} else {
			await this.api.sidebarAction.open();
		}
	}

	private async openSearch(): Promise<void> {
		if (this.searchOpenPromise) return this.searchOpenPromise;
		this.searchOpenPromise = this.doOpenSearch().finally(() => {
			this.searchOpenPromise = null;
		});
		return this.searchOpenPromise;
	}

	private isSearchTab(tab: { url: string }): boolean {
		return tab.url.startsWith(this.api.runtime.getURL("search.html"));
	}

	private async readSearchTab(): Promise<{
		tabId: number;
		windowId: number;
		isPrivate: boolean;
	} | null> {
		let stored: Record<string, unknown>;
		let sessionStored: Record<string, unknown> = {};
		try {
			sessionStored = await this.api.storage.session.get({
				[SEARCH_TAB_KEY]: null,
			});
			stored = await this.api.storage.local.get({
				[SEARCH_TAB_KEY]: null,
			});
		} catch (error) {
			console.warn(
				"[AC-GroupTree] could not read the search tab id",
				error,
			);
			return null;
		}
		const fromSession = sessionStored[SEARCH_TAB_KEY] ?? null;
		const raw = fromSession ?? stored[SEARCH_TAB_KEY];
		if (!raw || typeof raw !== "object") return null;
		const record = raw as {
			tabId?: unknown;
			windowId?: unknown;
			isPrivate?: unknown;
		};
		if (
			!Number.isInteger(record.tabId) ||
			!Number.isInteger(record.windowId)
		) {
			await this.clearSearchTab();
			return null;
		}
		return {
			tabId: record.tabId as number,
			windowId: record.windowId as number,
			isPrivate: fromSession !== null || record.isPrivate === true,
		};
	}

	private async saveSearchTab(
		tabId: number,
		windowId: number,
		isPrivate: boolean,
	): Promise<void> {
		this.searchTabId = tabId;
		this.searchTabWindowId = windowId;
		this.searchTabIsPrivate = isPrivate;
		try {
			if (isPrivate) {
				await this.api.storage.session.set({
					[SEARCH_TAB_KEY]: { tabId, windowId, isPrivate },
				});
				await this.api.storage.local.remove(SEARCH_TAB_KEY);
			} else {
				await this.api.storage.local.set({
					[SEARCH_TAB_KEY]: { tabId, windowId },
				});
				await this.api.storage.session.remove(SEARCH_TAB_KEY);
			}
		} catch (error) {
			console.warn(
				"[AC-GroupTree] could not persist the search tab id",
				error,
			);
		}
	}

	private async clearSearchTab(): Promise<void> {
		this.searchTabId = null;
		this.searchTabWindowId = null;
		this.searchTabIsPrivate = null;
		try {
			await this.api.storage.local.remove(SEARCH_TAB_KEY);
			await this.api.storage.session.remove(SEARCH_TAB_KEY);
		} catch (error) {
			console.warn(
				"[AC-GroupTree] could not clear the search tab id",
				error,
			);
		}
	}

	private async resolveSearchTab(): Promise<{
		tabId: number;
		windowId: number;
	} | null> {
		const candidate =
			this.searchTabId !== null
				? {
						tabId: this.searchTabId,
						windowId: this.searchTabWindowId,
						isPrivate: this.searchTabIsPrivate === true,
					}
				: await this.readSearchTab();
		if (!candidate) return null;
		try {
			const tab = await this.api.tabs.get(candidate.tabId);
			if (!this.isSearchTab(tab)) {
				await this.clearSearchTab();
				return null;
			}
			const window = await this.api.windows.get(tab.windowId);
			if (window.incognito !== candidate.isPrivate) {
				await this.clearSearchTab();
				return null;
			}
			this.searchTabId = tab.id;
			this.searchTabWindowId = tab.windowId;
			this.searchTabIsPrivate = window.incognito;
			return { tabId: tab.id, windowId: tab.windowId };
		} catch {
			await this.clearSearchTab();
			return null;
		}
	}

	private async doOpenSearch(): Promise<void> {
		const currentWindow = await this.api.windows.getLastFocused({
			windowTypes: ["normal"],
		});
		if (currentWindow.incognito && !this.capabilities.incognitoSearchTab) {
			throw new CommandError(
				"Quick search is not available in private windows in this browser.",
				"incognito_search_unavailable",
			);
		}
		const remembered = await this.resolveSearchTab();
		if (remembered) {
			if (remembered.windowId === currentWindow.id) {
				try {
					await this.api.tabs.update(remembered.tabId, {
						active: true,
					});
					await this.api.windows.update(remembered.windowId, {
						focused: true,
					});
					return;
				} catch {
					await this.clearSearchTab();
				}
			} else {
				// Never reuse or close a search tab that belongs to another
				// window; open a fresh one in the current window instead.
				await this.clearSearchTab();
			}
		}
		const created = await this.api.tabs.create({
			windowId: currentWindow.id,
			url: this.api.runtime.getURL("search.html"),
			active: true,
		});
		await this.saveSearchTab(
			created.id,
			created.windowId,
			currentWindow.incognito,
		);
		await this.api.windows.update(created.windowId, { focused: true });
	}

	private readonly handleMessage = (
		message: unknown,
		sender: unknown,
		sendResponse: (response?: unknown) => void,
	): boolean => {
		if (!isCommandMessage(message)) return false;
		void this.handleCommand(message, sender)
			.then(sendResponse)
			.catch((error) => {
				sendResponse({
					ok: false,
					error:
						error instanceof Error ? error.message : String(error),
				});
			});
		return true;
	};

	private registerListeners(): void {
		if (this.listenersRegistered) return;
		this.listenersRegistered = true;
		this.api.windows.onCreated.addListener(this.handleWindowCreated);
		this.api.windows.onRemoved.addListener(this.handleWindowRemoved);
		this.api.windows.onFocusChanged.addListener(this.handleWindowFocus);
		this.api.tabs.onCreated.addListener(this.handleTabCreated);
		this.api.tabs.onUpdated.addListener(this.handleTabUpdated);
		this.api.tabs.onRemoved.addListener(this.handleTabRemoved);
		this.api.tabs.onMoved.addListener(this.handleTabMoved);
		this.api.tabs.onActivated.addListener(this.handleTabActivated);
		this.api.tabs.onAttached.addListener(this.handleTabAttached);
		this.api.tabs.onDetached.addListener(this.handleTabDetached);
		this.api.tabGroups.onCreated.addListener(this.handleTabGroupChanged);
		this.api.tabGroups.onUpdated.addListener(this.handleTabGroupChanged);
		this.api.tabGroups.onRemoved.addListener(this.handleTabGroupChanged);
		this.api.tabGroups.onMoved.addListener(this.handleTabGroupChanged);
		this.api.runtime.onSuspend.addListener(this.handleRuntimeSuspend);
		this.api.action?.onClicked.addListener(this.handleActionClicked);
		this.api.commands.onCommand.addListener(this.handleCommandShortcut);
		this.api.runtime.onMessage.addListener(this.handleMessage);
	}

	private unregisterListeners(): void {
		if (!this.listenersRegistered) return;
		this.listenersRegistered = false;
		this.api.windows.onCreated.removeListener(this.handleWindowCreated);
		this.api.windows.onRemoved.removeListener(this.handleWindowRemoved);
		this.api.windows.onFocusChanged.removeListener(this.handleWindowFocus);
		this.api.tabs.onCreated.removeListener(this.handleTabCreated);
		this.api.tabs.onUpdated.removeListener(this.handleTabUpdated);
		this.api.tabs.onRemoved.removeListener(this.handleTabRemoved);
		this.api.tabs.onMoved.removeListener(this.handleTabMoved);
		this.api.tabs.onActivated.removeListener(this.handleTabActivated);
		this.api.tabs.onAttached.removeListener(this.handleTabAttached);
		this.api.tabs.onDetached.removeListener(this.handleTabDetached);
		this.api.tabGroups.onCreated.removeListener(this.handleTabGroupChanged);
		this.api.tabGroups.onUpdated.removeListener(this.handleTabGroupChanged);
		this.api.tabGroups.onRemoved.removeListener(this.handleTabGroupChanged);
		this.api.tabGroups.onMoved.removeListener(this.handleTabGroupChanged);
		this.api.runtime.onSuspend.removeListener(this.handleRuntimeSuspend);
		this.api.action?.onClicked.removeListener(this.handleActionClicked);
		this.api.commands.onCommand.removeListener(this.handleCommandShortcut);
		this.api.runtime.onMessage.removeListener(this.handleMessage);
	}
}
