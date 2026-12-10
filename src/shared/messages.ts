import type {
	AppState,
	GroupColor,
	NodeId,
	SearchResult,
	Settings,
	TagScope,
	WindowKey,
} from "@/core/types";

export type { Settings, WindowKey } from "@/core/types";

export type CommandName =
	| "state:get"
	| "group:create"
	| "group:rename"
	| "group:color"
	| "group:collapse"
	| "group:delete"
	| "group:setDetached"
	| "node:move"
	| "node:moveToParent"
	| "tab:activate"
	| "tab:close"
	| "tab:create"
	| "tab:setPinned"
	| "tab:setMuted"
	| "tag:add"
	| "tag:remove"
	| "tag:rename"
	| "tag:delete"
	| "settings:update"
	| "search"
	| "search:open"
	| "search:close"
	| "data:export"
	| "data:import"
	| "data:clear"
	| "data:listBackups"
	| "options:open";

export interface CommandMessage {
	type: "acgrouptree:command";
	command: CommandName;
	args?: Record<string, unknown>;
}

export interface PublicState {
	state: AppState;
	windowKey: WindowKey;
	windowId: number;
	activeTabId: number | null;
	persistenceWarning?: string | null;
}

export type CommandResponse =
	| { ok: true; data?: unknown; publicState?: PublicState }
	| { ok: false; error: string; code?: string };

export interface StateUpdateMessage {
	type: "acgrouptree:state";
	publicState: PublicState;
}

export interface CommandErrorInfo {
	message: string;
	code?: string;
}

export function isCommandMessage(value: unknown): value is CommandMessage {
	return (
		typeof value === "object" &&
		value !== null &&
		(value as { type?: unknown }).type === "acgrouptree:command" &&
		typeof (value as { command?: unknown }).command === "string"
	);
}

export interface CreateGroupArgs {
	windowKey: WindowKey;
	parentId?: NodeId | null;
	title?: string;
	color?: GroupColor;
	tabIds?: NodeId[];
}

export interface RenameGroupArgs {
	windowKey: WindowKey;
	groupId: NodeId;
	title: string;
}

export interface SetGroupColorArgs {
	windowKey: WindowKey;
	groupId: NodeId;
	color: GroupColor;
}

export interface SetGroupCollapsedArgs {
	windowKey: WindowKey;
	groupId: NodeId;
	collapsed: boolean;
	scope?: "group" | "descendants" | "all";
}

export interface DeleteGroupArgs {
	windowKey: WindowKey;
	groupId: NodeId;
	mode: "reparent" | "delete";
	closeTabs?: boolean;
}

export interface SetGroupDetachedArgs {
	windowKey: WindowKey;
	groupId: NodeId;
	detached: boolean;
}

export interface MoveNodeArgs {
	windowKey: WindowKey;
	nodeId: NodeId;
	targetId: NodeId;
	position: "before" | "after" | "into";
}

export interface MoveNodeToParentArgs {
	windowKey: WindowKey;
	nodeId: NodeId;
	parentId: NodeId | null;
	index?: number;
}

export interface ActivateTabArgs {
	tabId: number;
}

export interface CloseTabArgs {
	windowKey: WindowKey;
	nodeId: NodeId;
}

export interface SetTabPinnedArgs {
	tabId: number;
	pinned: boolean;
}

export interface SetTabMutedArgs {
	tabId: number;
	muted: boolean;
}

export interface CreateTabArgs {
	windowKey: WindowKey;
	parentId?: NodeId | null;
	url?: string;
	active?: boolean;
}

export interface TagNodeArgs {
	windowKey: WindowKey;
	nodeId: NodeId;
	tag: string;
	scope?: TagScope;
}

export interface RenameTagArgs {
	oldTag: string;
	newTag: string;
	windowKey?: WindowKey;
}

export interface DeleteTagArgs {
	tag: string;
	windowKey?: WindowKey;
}

export interface UpdateSettingsArgs {
	settings: Settings;
}

export interface SearchArgs {
	query: string;
	scope?: "window" | "all-windows";
	windowKey?: WindowKey;
	windowId?: number;
}

export interface SearchCommandResult {
	results: SearchResult[];
	scope: "window" | "all-windows";
}

export type DataImportMode = "merge" | "replace";

export interface DataExportResult {
	format: "acgrouptree-export";
	version: number;
	exportedAt: string;
	filename: string;
	warning: string;
	json: string;
}

export interface DataBackupInfo {
	key: string;
	kind: "automatic" | "recovery";
	timestamp: number;
	sizeBytes: number;
}

export interface DataBackupsResult {
	backups: DataBackupInfo[];
}

export interface DataImportResult {
	mode: DataImportMode;
	windows: number;
}
