import { InvalidTargetError } from "./errors";
import { setNodeTags, getAncestorIds, getNode } from "./tree";
import type {
	AppState,
	GroupColor,
	GroupNode,
	NodeId,
	TabNode,
	TagScope,
	TreeNode,
	UrlTagBinding,
	WindowKey,
	WindowTree,
} from "./types";
import { GROUP_COLORS, isGroup, isTab } from "./types";

export interface EffectiveTags {
	direct: string[];
	group: string[];
	url: string[];
	all: string[];
}

export interface EffectiveTagOptions {
	includeGroupTags?: boolean;
	includeUrlTags?: boolean;
}

const TAG_MAX_LENGTH = 32;
const TAG_MAX_COUNT = 20;

export function normalizeTag(raw: string): string | null {
	const normalized = raw
		.normalize("NFKC")
		.trim()
		.toLocaleLowerCase()
		.replace(/\s+/g, "-")
		.replace(/[^\p{L}\p{N}_./-]/gu, "")
		.replace(/-+/g, "-")
		.replace(/\/+/g, "/")
		.replace(/^[-./]+|[-./]+$/g, "");
	if (!normalized) return null;
	return normalized.slice(0, TAG_MAX_LENGTH);
}

export function normalizeTags(raw: string[]): string[] {
	const result: string[] = [];
	for (const value of raw) {
		const tag = normalizeTag(value);
		if (tag && !result.includes(tag)) result.push(tag);
	}
	return result;
}

export function addTag(tags: string[], raw: string): string[] {
	const tag = normalizeTag(raw);
	if (!tag) return tags;
	if (tags.includes(tag)) return tags;
	if (tags.length >= TAG_MAX_COUNT) {
		throw new InvalidTargetError(
			`A node can have at most ${TAG_MAX_COUNT} tags`,
		);
	}
	return [...tags, tag];
}

export function removeTag(tags: string[], raw: string): string[] {
	const tag = normalizeTag(raw);
	if (!tag) return tags;
	return tags.filter((existing) => existing !== tag);
}

export function normalizeUrl(url: string): string {
	if (!url) return "";
	try {
		const parsed = new URL(url);
		parsed.hash = "";
		parsed.hostname = parsed.hostname.toLowerCase();
		return parsed.toString();
	} catch {
		return url.trim();
	}
}

function getUrlTagBindings(
	state: AppState,
	tree: WindowTree,
): Record<string, UrlTagBinding> {
	return tree.isPrivate ? (tree.privateUrlTags ?? {}) : state.urlTags;
}

export function getUrlTagsForTree(
	state: AppState,
	tree: WindowTree | null | undefined,
	url: string,
): string[] {
	if (!tree) return [];
	const urlKey = normalizeUrl(url);
	if (!urlKey) return [];
	return [...(getUrlTagBindings(state, tree)[urlKey]?.tags ?? [])];
}

export function getHostname(url: string): string {
	try {
		return new URL(url).hostname.toLowerCase();
	} catch {
		return "";
	}
}

function unique(values: string[]): string[] {
	return [...new Set(values)];
}

export function getEffectiveTagsForNode(
	state: AppState,
	tree: WindowTree,
	nodeId: NodeId,
	options: EffectiveTagOptions = {},
): EffectiveTags {
	const node = getNode(tree, nodeId);
	if (!node) return { direct: [], group: [], url: [], all: [] };
	const includeGroupTags = options.includeGroupTags ?? true;
	const includeUrlTags = options.includeUrlTags ?? true;
	const ancestors = getAncestorIds(tree, nodeId);
	const groupTags = includeGroupTags
		? unique(
				ancestors
					.map((id) => getNode(tree, id))
					.filter((ancestor): ancestor is GroupNode =>
						isGroup(ancestor),
					)
					.flatMap((group) => group.tags),
			)
		: [];
	const urlTags =
		includeUrlTags && isTab(node)
			? getUrlTagsForTree(state, tree, node.url)
			: [];
	const direct = [...node.tags];
	return {
		direct,
		group: groupTags,
		url: urlTags,
		all: unique([...direct, ...groupTags, ...urlTags]),
	};
}

export function tagColor(name: string): string {
	let hash = 0;
	for (let i = 0; i < name.length; i += 1) {
		hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
	}
	const hue = hash % 360;
	return `hsl(${hue} 55% 42%)`;
}

function withTagRegistry(state: AppState, tags: string[]): AppState {
	const now = Date.now();
	let changed = false;
	const tagRegistry = { ...state.tagRegistry };
	for (const tag of tags) {
		if (!tagRegistry[tag]) {
			tagRegistry[tag] = {
				name: tag,
				color: tagColor(tag),
				createdAt: now,
				updatedAt: now,
			};
			changed = true;
		}
	}
	return changed ? { ...state, tagRegistry } : state;
}

function withWindowTree(
	state: AppState,
	windowKey: WindowKey,
	tree: WindowTree,
): AppState {
	return {
		...state,
		revision: state.revision + 1,
		windows: { ...state.windows, [windowKey]: tree },
	};
}

export function addTagToNode(
	state: AppState,
	windowKey: WindowKey,
	nodeId: NodeId,
	raw: string,
	scope: TagScope = "tab",
): AppState {
	const tree = state.windows[windowKey];
	if (!tree) throw new InvalidTargetError(`Window ${windowKey} not found`);
	const node = getNode(tree, nodeId);
	if (!node) throw new InvalidTargetError(`Node ${nodeId} not found`);
	const tag = normalizeTag(raw);
	if (!tag) return state;

	if (isTab(node) && scope === "url") {
		const urlKey = normalizeUrl(node.url);
		if (!urlKey) throw new InvalidTargetError("Cannot tag an empty URL");
		const bindings = getUrlTagBindings(state, tree);
		const binding = bindings[urlKey] ?? {
			tags: [],
			updatedAt: Date.now(),
		};
		if (
			!binding.tags.includes(tag) &&
			binding.tags.length >= TAG_MAX_COUNT
		) {
			throw new InvalidTargetError(
				`A URL can have at most ${TAG_MAX_COUNT} tags`,
			);
		}
		const nextTags = binding.tags.includes(tag)
			? binding.tags
			: [...binding.tags, tag];
		const nextBinding = { tags: nextTags, updatedAt: Date.now() };
		if (tree.isPrivate) {
			const nextTree = {
				...tree,
				revision: tree.revision + 1,
				privateUrlTags: {
					...bindings,
					[urlKey]: nextBinding,
				},
			};
			return withWindowTree(state, windowKey, nextTree);
		}
		const next: AppState = {
			...state,
			revision: state.revision + 1,
			urlTags: {
				...state.urlTags,
				[urlKey]: nextBinding,
			},
		};
		return withTagRegistry(next, [tag]);
	}

	const nextTags = addTag(node.tags, tag);
	if (nextTags === node.tags) return state;
	const nextTree = setNodeTags(tree, nodeId, nextTags);
	const next = withWindowTree(state, windowKey, nextTree);
	return tree.isPrivate ? next : withTagRegistry(next, [tag]);
}

export function removeTagFromNode(
	state: AppState,
	windowKey: WindowKey,
	nodeId: NodeId,
	raw: string,
	scope: TagScope = "tab",
): AppState {
	const tree = state.windows[windowKey];
	if (!tree) throw new InvalidTargetError(`Window ${windowKey} not found`);
	const node = getNode(tree, nodeId);
	if (!node) throw new InvalidTargetError(`Node ${nodeId} not found`);
	const tag = normalizeTag(raw);
	if (!tag) return state;

	if (isTab(node) && scope === "url") {
		const urlKey = normalizeUrl(node.url);
		const bindings = getUrlTagBindings(state, tree);
		const binding = bindings[urlKey];
		if (!binding || !binding.tags.includes(tag)) return state;
		const nextBinding = {
			tags: binding.tags.filter((existing) => existing !== tag),
			updatedAt: Date.now(),
		};
		if (tree.isPrivate) {
			const nextTree = {
				...tree,
				revision: tree.revision + 1,
				privateUrlTags: {
					...bindings,
					[urlKey]: nextBinding,
				},
			};
			return withWindowTree(state, windowKey, nextTree);
		}
		return {
			...state,
			revision: state.revision + 1,
			urlTags: {
				...state.urlTags,
				[urlKey]: nextBinding,
			},
		};
	}

	const nextTags = removeTag(node.tags, tag);
	if (nextTags.length === node.tags.length) return state;
	const nextTree = setNodeTags(tree, nodeId, nextTags);
	return withWindowTree(state, windowKey, nextTree);
}

function replaceNodeTags(
	node: TreeNode,
	oldTag: string,
	nextTag: string | null,
): TreeNode {
	if (!node.tags.includes(oldTag)) return node;
	const tags = nextTag
		? unique(node.tags.map((tag) => (tag === oldTag ? nextTag : tag)))
		: node.tags.filter((tag) => tag !== oldTag);
	return {
		...node,
		tags,
		updatedAt: Date.now(),
		revision: node.revision + 1,
	};
}

function remapUrlTagBindings(
	bindings: Record<string, UrlTagBinding>,
	oldTag: string,
	nextTag: string | null,
): { bindings: Record<string, UrlTagBinding>; changed: boolean } {
	let changed = false;
	const result: Record<string, UrlTagBinding> = {};
	for (const [urlKey, binding] of Object.entries(bindings)) {
		if (!binding.tags.includes(oldTag)) {
			result[urlKey] = binding;
			continue;
		}
		changed = true;
		result[urlKey] = {
			tags: nextTag
				? unique(
						binding.tags.map((tag) =>
							tag === oldTag ? nextTag : tag,
						),
					)
				: binding.tags.filter((tag) => tag !== oldTag),
			updatedAt: Date.now(),
		};
	}
	return { bindings: result, changed };
}

function remapWindowTags(
	tree: WindowTree,
	oldTag: string,
	nextTag: string | null,
): { tree: WindowTree; changed: boolean } {
	const nodes: WindowTree["nodes"] = {};
	let changed = false;
	for (const [nodeId, node] of Object.entries(tree.nodes)) {
		const next = replaceNodeTags(node, oldTag, nextTag);
		nodes[nodeId] = next;
		if (next !== node) changed = true;
	}
	let privateUrlTags = tree.privateUrlTags;
	if (privateUrlTags) {
		const remapped = remapUrlTagBindings(privateUrlTags, oldTag, nextTag);
		if (remapped.changed) {
			privateUrlTags = remapped.bindings;
			changed = true;
		}
	}
	if (!changed) return { tree, changed: false };
	return {
		tree: {
			...tree,
			nodes,
			...(privateUrlTags !== tree.privateUrlTags
				? { privateUrlTags }
				: {}),
			revision: tree.revision + 1,
		},
		changed: true,
	};
}

export function renameTag(
	state: AppState,
	oldRaw: string,
	newRaw: string,
	windowKey?: WindowKey,
): AppState {
	const oldTag = normalizeTag(oldRaw);
	const newTag = normalizeTag(newRaw);
	if (!oldTag || !newTag || oldTag === newTag) return state;

	const scopedTree =
		windowKey === undefined ? undefined : state.windows[windowKey];
	if (windowKey !== undefined && scopedTree?.isPrivate) {
		const remapped = remapWindowTags(scopedTree, oldTag, newTag);
		if (!remapped.changed) return state;
		return {
			...state,
			revision: state.revision + 1,
			windows: { ...state.windows, [windowKey]: remapped.tree },
		};
	}

	let changed = false;
	let publicChanged = false;
	const windows: AppState["windows"] = {};
	for (const [windowKey, tree] of Object.entries(state.windows)) {
		const remapped = remapWindowTags(tree, oldTag, newTag);
		windows[windowKey] = remapped.tree;
		if (remapped.changed) {
			changed = true;
			if (!tree.isPrivate) publicChanged = true;
		}
	}

	const urlTags: AppState["urlTags"] = {};
	const remappedUrlTags = remapUrlTagBindings(state.urlTags, oldTag, newTag);
	Object.assign(urlTags, remappedUrlTags.bindings);
	if (remappedUrlTags.changed) {
		changed = true;
		publicChanged = true;
	}

	if (!changed) return state;
	const tagRegistry = { ...state.tagRegistry };
	const oldMeta = tagRegistry[oldTag];
	delete tagRegistry[oldTag];
	if (oldMeta || publicChanged) {
		if (tagRegistry[newTag]) {
			tagRegistry[newTag] = {
				...tagRegistry[newTag],
				updatedAt: Date.now(),
			};
		} else {
			tagRegistry[newTag] = {
				name: newTag,
				color: oldMeta?.color ?? tagColor(newTag),
				createdAt: oldMeta?.createdAt ?? Date.now(),
				updatedAt: Date.now(),
			};
		}
	}
	return {
		...state,
		revision: state.revision + 1,
		windows,
		urlTags,
		tagRegistry,
	};
}

export function mergeTags(
	state: AppState,
	sourceRaw: string,
	targetRaw: string,
	windowKey?: WindowKey,
): AppState {
	return renameTag(state, sourceRaw, targetRaw, windowKey);
}

export function deleteTag(
	state: AppState,
	raw: string,
	windowKey?: WindowKey,
): AppState {
	const tag = normalizeTag(raw);
	if (!tag) return state;

	const scopedTree =
		windowKey === undefined ? undefined : state.windows[windowKey];
	if (windowKey !== undefined && scopedTree?.isPrivate) {
		const remapped = remapWindowTags(scopedTree, tag, null);
		if (!remapped.changed) return state;
		return {
			...state,
			revision: state.revision + 1,
			windows: { ...state.windows, [windowKey]: remapped.tree },
		};
	}

	let changed = false;
	const windows: AppState["windows"] = {};
	for (const [windowKey, tree] of Object.entries(state.windows)) {
		const remapped = remapWindowTags(tree, tag, null);
		windows[windowKey] = remapped.tree;
		if (remapped.changed) changed = true;
	}

	const urlTags: AppState["urlTags"] = {};
	const remappedUrlTags = remapUrlTagBindings(state.urlTags, tag, null);
	Object.assign(urlTags, remappedUrlTags.bindings);
	if (remappedUrlTags.changed) changed = true;

	const tagRegistry = { ...state.tagRegistry };
	delete tagRegistry[tag];
	return changed
		? {
				...state,
				revision: state.revision + 1,
				windows,
				urlTags,
				tagRegistry,
			}
		: { ...state, tagRegistry };
}

export function getTagSuggestions(
	state: AppState,
	prefixRaw: string,
	limit = 20,
): string[] {
	const prefix = normalizeTag(prefixRaw) ?? "";
	return Object.keys(state.tagRegistry)
		.filter((tag) => tag.startsWith(prefix))
		.sort((a, b) => a.localeCompare(b))
		.slice(0, limit);
}

export function collectTags(state: AppState): string[] {
	const tags = new Set<string>(Object.keys(state.tagRegistry));
	for (const tree of Object.values(state.windows)) {
		for (const node of Object.values(tree.nodes)) {
			for (const tag of node.tags) tags.add(tag);
		}
	}
	for (const binding of Object.values(state.urlTags)) {
		for (const tag of binding.tags) tags.add(tag);
	}
	return [...tags].sort((a, b) => a.localeCompare(b));
}

export function tagSwatchColor(name: string): GroupColor {
	let hash = 0;
	for (let i = 0; i < name.length; i += 1) {
		hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
	}
	return GROUP_COLORS[hash % GROUP_COLORS.length];
}

export function isTabScope(value: unknown): value is TagScope {
	return value === "tab" || value === "url";
}

export function isTabNode(node: TreeNode): node is TabNode {
	return isTab(node);
}
