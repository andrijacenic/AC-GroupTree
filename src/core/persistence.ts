import { PersistenceError } from "./errors";
import { validateTree } from "./invariants";
import { normalizeSettings, validateSettings } from "./settings";
import { normalizeTags, normalizeUrl } from "./tags";
import { createWindowTree } from "./tree";
import {
	SCHEMA_VERSION,
	type AppState,
	type GroupColor,
	type GroupNode,
	type NodeId,
	type Settings,
	type TabNode,
	type TagMeta,
	type TagScope,
	type Tombstone,
	type TreeNode,
	type UrlTagBinding,
	type WindowKey,
	type WindowTree,
} from "./types";
import { DEFAULT_SETTINGS } from "./types";

type UnknownRecord = Record<string, unknown>;

export interface DroppedWindowReport {
	windowKey: WindowKey;
	violations: string[];
}

export interface DeserializeOptions {
	onWindowDropped?: (report: DroppedWindowReport) => void;
}

export interface DeserializePrivateOptions {
	onWindowDropped?: (report: DroppedWindowReport) => void;
}

function isRecord(value: unknown): value is UnknownRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown, fallback = ""): string {
	return typeof value === "string" ? value : fallback;
}

function asNumber(value: unknown, fallback: number): number {
	return typeof value === "number" && Number.isFinite(value)
		? value
		: fallback;
}

function asBoolean(value: unknown, fallback = false): boolean {
	return typeof value === "boolean" ? value : fallback;
}

function asStringArray(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter((item): item is string => typeof item === "string")
		: [];
}

function asTagScope(value: unknown): TagScope {
	return value === "url" ? "url" : "tab";
}

function asGroupColor(value: unknown): GroupColor {
	return typeof value === "string" &&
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
		? (value as GroupColor)
		: "blue";
}

function normalizeNode(
	nodeId: NodeId,
	windowKey: WindowKey,
	raw: unknown,
): TreeNode {
	if (!isRecord(raw)) {
		throw new PersistenceError(`Node ${nodeId} is not an object`);
	}
	const kind = raw.kind;
	const parentId = typeof raw.parentId === "string" ? raw.parentId : null;
	const createdAt = asNumber(raw.createdAt, Date.now());
	const updatedAt = asNumber(raw.updatedAt, createdAt);
	const revision = asNumber(raw.revision, 0);
	const tags = normalizeTags(asStringArray(raw.tags));
	if (kind === "group") {
		const node: GroupNode = {
			kind: "group",
			id: nodeId,
			windowKey,
			parentId,
			children: asStringArray(raw.children),
			title: asString(raw.title, "Group"),
			color: asGroupColor(raw.color),
			collapsed: asBoolean(raw.collapsed),
			tags,
			nativeGroupId:
				typeof raw.nativeGroupId === "number" &&
				Number.isFinite(raw.nativeGroupId)
					? raw.nativeGroupId
					: null,
			detached: asBoolean(raw.detached),
			detachedBy:
				raw.detachedBy === "user" || raw.detachedBy === "native-missing"
					? raw.detachedBy
					: undefined,
			createdAt,
			updatedAt,
			revision,
		};
		return node;
	}
	if (kind === "tab") {
		if (typeof raw.tabId !== "number" || !Number.isFinite(raw.tabId)) {
			throw new PersistenceError(
				`Tab ${nodeId} is missing a numeric tabId`,
			);
		}
		const node: TabNode = {
			kind: "tab",
			id: nodeId,
			windowKey,
			parentId,
			tabId: raw.tabId,
			url: asString(raw.url),
			title: asString(raw.title, raw.url ? asString(raw.url) : "New Tab"),
			favIconUrl: asString(raw.favIconUrl),
			pinned: asBoolean(raw.pinned),
			splitViewId:
				typeof raw.splitViewId === "number" &&
				Number.isFinite(raw.splitViewId)
					? raw.splitViewId
					: null,
			cookieStoreId: asString(raw.cookieStoreId, "firefox-default"),
			discarded: asBoolean(raw.discarded),
			audible: asBoolean(raw.audible),
			muted: asBoolean(raw.muted),
			virtualPlacement: raw.virtualPlacement === true ? true : undefined,
			tags,
			tagScope: asTagScope(raw.tagScope),
			createdAt,
			updatedAt,
			revision,
		};
		return node;
	}
	throw new PersistenceError(
		`Node ${nodeId} has unknown kind ${String(kind)}`,
	);
}

function normalizeTree(
	windowKey: WindowKey,
	raw: unknown,
	allowPrivate = false,
): WindowTree {
	if (!isRecord(raw)) {
		throw new PersistenceError(`Window ${windowKey} is not an object`);
	}
	const isPrivate = allowPrivate && raw.isPrivate === true;
	if (raw.isPrivate === true && !allowPrivate) {
		throw new PersistenceError("Private windows must not be persisted");
	}
	const tree = createWindowTree(
		windowKey,
		asNumber(raw.windowId, -1),
		isPrivate,
	);
	if (typeof raw.sessionId === "string" && raw.sessionId) {
		tree.sessionId = raw.sessionId;
	}
	tree.root = asStringArray(raw.root);
	tree.revision = asNumber(raw.revision, 0);
	if (!isRecord(raw.nodes)) {
		throw new PersistenceError(`Window ${windowKey} has no nodes object`);
	}
	for (const [nodeId, node] of Object.entries(raw.nodes)) {
		tree.nodes[nodeId] = normalizeNode(nodeId, windowKey, node);
	}
	if (isRecord(raw.nativeGroupMap)) {
		for (const [nativeId, treeGroupId] of Object.entries(
			raw.nativeGroupMap,
		)) {
			const numeric = Number(nativeId);
			if (!Number.isInteger(numeric) || typeof treeGroupId !== "string") {
				throw new PersistenceError(
					`Window ${windowKey} has an invalid native group mapping`,
				);
			}
			tree.nativeGroupMap[numeric] = treeGroupId;
		}
	}
	if (isPrivate && isRecord(raw.privateUrlTags)) {
		tree.privateUrlTags = normalizeUrlTags(raw.privateUrlTags);
	}
	return tree;
}

function normalizeTagRegistry(raw: unknown): Record<string, TagMeta> {
	if (!isRecord(raw)) return {};
	const registry: Record<string, TagMeta> = {};
	const now = Date.now();
	for (const [rawName, rawMeta] of Object.entries(raw)) {
		const name = normalizeTags([rawName])[0];
		if (!name) continue;
		const meta = isRecord(rawMeta) ? rawMeta : {};
		registry[name] = {
			name,
			color: typeof meta.color === "string" ? meta.color : null,
			createdAt: asNumber(meta.createdAt, now),
			updatedAt: asNumber(meta.updatedAt, now),
		};
	}
	return registry;
}

function normalizeUrlTags(raw: unknown): Record<string, UrlTagBinding> {
	if (!isRecord(raw)) return {};
	const bindings: Record<string, UrlTagBinding> = {};
	for (const [rawUrl, rawBinding] of Object.entries(raw)) {
		const url = normalizeUrl(rawUrl);
		if (!url || !isRecord(rawBinding)) continue;
		const tags = normalizeTags(asStringArray(rawBinding.tags));
		if (tags.length === 0) continue;
		const existing = bindings[url];
		bindings[url] = {
			tags: existing ? normalizeTags([...existing.tags, ...tags]) : tags,
			updatedAt: asNumber(rawBinding.updatedAt, Date.now()),
		};
	}
	return bindings;
}

function normalizeTombstones(raw: unknown): Record<string, Tombstone> {
	if (!isRecord(raw)) return {};
	const tombstones: Record<string, Tombstone> = {};
	for (const [id, rawTombstone] of Object.entries(raw)) {
		if (!isRecord(rawTombstone)) continue;
		tombstones[id] = {
			deletedAt: asNumber(rawTombstone.deletedAt, Date.now()),
			groupId:
				typeof rawTombstone.groupId === "string"
					? rawTombstone.groupId
					: null,
		};
	}
	return tombstones;
}

function pruneTombstones(
	tombstones: Record<string, Tombstone>,
	days: number,
): Record<string, Tombstone> {
	const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
	const result: Record<string, Tombstone> = {};
	for (const [id, tombstone] of Object.entries(tombstones)) {
		if (tombstone.deletedAt >= cutoff) result[id] = tombstone;
	}
	return result;
}

export function createInitialState(
	settings: Settings = DEFAULT_SETTINGS,
): AppState {
	return {
		schemaVersion: SCHEMA_VERSION,
		revision: 0,
		windows: {},
		urlTags: {},
		tagRegistry: {},
		settings: normalizeSettings(settings),
		tombstones: {},
	};
}

export function deserializeState(
	raw: unknown,
	options: DeserializeOptions = {},
): AppState {
	let input: unknown = raw;
	if (typeof raw === "string") {
		try {
			input = JSON.parse(raw);
		} catch (error) {
			throw new PersistenceError(
				`Saved state is not valid JSON: ${error instanceof Error ? error.message : String(error)}`,
			);
		}
	}
	if (!isRecord(input)) {
		throw new PersistenceError("Saved state is not an object");
	}
	const schemaVersion = asNumber(input.schemaVersion, SCHEMA_VERSION);
	if (schemaVersion > SCHEMA_VERSION) {
		throw new PersistenceError(
			`Saved state schema ${schemaVersion} is newer than supported schema ${SCHEMA_VERSION}`,
		);
	}

	const settings = normalizeSettings(input.settings);
	const windows: AppState["windows"] = {};
	const windowFailures: string[] = [];
	let attemptedWindows = 0;
	if (isRecord(input.windows)) {
		for (const [windowKey, rawTree] of Object.entries(input.windows)) {
			if (isRecord(rawTree) && rawTree.isPrivate === true) continue;
			attemptedWindows += 1;
			try {
				const tree = normalizeTree(windowKey, rawTree);
				const violations = validateTree(tree);
				if (violations.length > 0) {
					const prefixed = violations.map(
						(violation) => `Window ${windowKey}: ${violation}`,
					);
					windowFailures.push(...prefixed);
					options.onWindowDropped?.({
						windowKey,
						violations: prefixed,
					});
					continue;
				}
				windows[windowKey] = tree;
			} catch (error) {
				const message =
					error instanceof Error ? error.message : String(error);
				windowFailures.push(message);
				options.onWindowDropped?.({
					windowKey,
					violations: [message],
				});
			}
		}
	}
	const tagRegistry = normalizeTagRegistry(input.tagRegistry);
	const state: AppState = {
		schemaVersion: SCHEMA_VERSION,
		revision: asNumber(input.revision, 0),
		windows,
		urlTags: normalizeUrlTags(input.urlTags),
		tagRegistry,
		settings,
		tombstones: pruneTombstones(
			normalizeTombstones(input.tombstones),
			settings.data.tombstoneDays,
		),
	};

	const settingsViolations = validateSettings(state.settings);
	if (settingsViolations.length > 0) {
		throw new PersistenceError(
			`Saved state is invalid: ${settingsViolations.slice(0, 10).join("; ")}`,
		);
	}
	if (
		attemptedWindows > 0 &&
		Object.keys(windows).length === 0 &&
		windowFailures.length > 0
	) {
		throw new PersistenceError(
			`Saved state is invalid: ${windowFailures.slice(0, 10).join("; ")}`,
		);
	}
	return state;
}

export function serializeState(state: AppState): string {
	const windows: AppState["windows"] = {};
	for (const [windowKey, tree] of Object.entries(state.windows)) {
		if (!tree.isPrivate) windows[windowKey] = tree;
	}
	const payload: AppState = {
		...state,
		schemaVersion: SCHEMA_VERSION,
		windows,
		tombstones: pruneTombstones(
			state.tombstones,
			state.settings.data.tombstoneDays,
		),
	};
	return JSON.stringify(payload);
}

export function serializePrivateTrees(
	windows: Record<WindowKey, WindowTree>,
): string {
	const privateWindows: Record<WindowKey, WindowTree> = {};
	for (const [windowKey, tree] of Object.entries(windows)) {
		if (tree.isPrivate) privateWindows[windowKey] = tree;
	}
	return JSON.stringify(privateWindows);
}

export function deserializePrivateTrees(
	raw: unknown,
	options: DeserializePrivateOptions = {},
): Record<WindowKey, WindowTree> {
	let input: unknown = raw;
	if (typeof raw === "string") {
		try {
			input = JSON.parse(raw);
		} catch {
			return {};
		}
	}
	if (!isRecord(input)) return {};
	const windows: Record<WindowKey, WindowTree> = {};
	for (const [windowKey, rawTree] of Object.entries(input)) {
		if (!isRecord(rawTree) || rawTree.isPrivate !== true) continue;
		try {
			const tree = normalizeTree(windowKey, rawTree, true);
			const violations = validateTree(tree);
			if (violations.length > 0) {
				options.onWindowDropped?.({
					windowKey,
					violations: violations.map(
						(violation) => `Window ${windowKey}: ${violation}`,
					),
				});
				continue;
			}
			windows[windowKey] = tree;
		} catch (error) {
			options.onWindowDropped?.({
				windowKey,
				violations: [
					error instanceof Error ? error.message : String(error),
				],
			});
		}
	}
	return windows;
}

export function cloneState(state: AppState): AppState {
	return JSON.parse(JSON.stringify(state)) as AppState;
}
