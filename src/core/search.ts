import MiniSearch from "minisearch";
import {
	isGroup,
	isTab,
	type SearchDoc,
	type SearchResult,
	type AppState,
	type TabNode,
	type WindowTree,
} from "./types";
import { countDescendantTabs, getGroupPath } from "./tree";
import { getEffectiveTagsForNode, getHostname } from "./tags";
import {
	getFreeText,
	isEmptyQuery,
	parseQuery,
	type ParsedQuery,
	type QueryFlag,
} from "./query-parser";

export interface SearchOptions {
	windowKey?: string;
	scope?: "window" | "all-windows";
	activeTabId?: number | null;
	fuzzy?: boolean;
	limit?: number;
	includeGroupTags?: boolean;
	includeUrlTags?: boolean;
	includePrivate?: boolean;
}

export interface SearchIndexHandle {
	index: MiniSearch<SearchDoc>;
	docs: SearchDoc[];
	byId: Map<string, SearchDoc>;
}

const collator = new Intl.Collator(undefined, {
	numeric: true,
	sensitivity: "base",
});

function buildDocForNode(
	state: AppState,
	tree: WindowTree,
	nodeId: string,
	activeTabId: number | null,
	options: SearchOptions,
): SearchDoc | null {
	const node = tree.nodes[nodeId];
	if (!node) return null;
	const effective = getEffectiveTagsForNode(state, tree, nodeId, {
		includeGroupTags: options.includeGroupTags ?? true,
		includeUrlTags: options.includeUrlTags ?? true,
	});
	if (isGroup(node)) {
		const pathNodes = getGroupPath(tree, node.id);
		return {
			id: node.id,
			kind: "group",
			windowKey: tree.windowKey,
			title: node.title,
			url: "",
			host: "",
			tags: effective.all,
			groupPath: pathNodes.map((group) => group.title).join(" / "),
			groupTitles: pathNodes.map((group) => group.title),
			pinned: false,
			collapsed: node.collapsed,
			active: false,
			unloaded: false,
			tabId: null,
			favIconUrl: "",
			descendantCount: countDescendantTabs(tree, node.id),
			updatedAt: node.updatedAt,
		};
	}
	if (!isTab(node)) return null;
	const pathNodes = node.parentId ? getGroupPath(tree, node.parentId) : [];
	return {
		id: node.id,
		kind: "tab",
		windowKey: tree.windowKey,
		title: node.title,
		url: node.url,
		host: getHostname(node.url),
		tags: effective.all,
		groupPath: pathNodes.map((group) => group.title).join(" / "),
		groupTitles: pathNodes.map((group) => group.title),
		pinned: node.pinned,
		collapsed: false,
		active: activeTabId !== null && node.tabId === activeTabId,
		unloaded: node.discarded,
		tabId: node.tabId,
		favIconUrl: node.favIconUrl,
		updatedAt: node.updatedAt,
	};
}

export function buildSearchDocs(
	state: AppState,
	options: SearchOptions = {},
): SearchDoc[] {
	const docs: SearchDoc[] = [];
	const scope = options.scope ?? "window";
	const activeTabId = options.activeTabId ?? null;
	for (const [windowKey, tree] of Object.entries(state.windows)) {
		if (
			scope === "window" &&
			options.windowKey &&
			windowKey !== options.windowKey
		) {
			continue;
		}
		if (
			tree.isPrivate &&
			options.includePrivate !== true &&
			windowKey !== options.windowKey
		) {
			continue;
		}
		for (const nodeId of Object.keys(tree.nodes)) {
			const doc = buildDocForNode(
				state,
				tree,
				nodeId,
				activeTabId,
				options,
			);
			if (doc) docs.push(doc);
		}
	}
	return docs;
}

export function createSearchIndex(
	state: AppState,
	options: SearchOptions = {},
): SearchIndexHandle {
	const docs = buildSearchDocs(state, options);
	const index = new MiniSearch<SearchDoc>({
		fields: ["title", "url", "host", "tags", "groupPath", "groupTitles"],
		storeFields: [
			"id",
			"kind",
			"windowKey",
			"title",
			"url",
			"host",
			"tags",
			"groupPath",
			"groupTitles",
			"pinned",
			"collapsed",
			"active",
			"unloaded",
			"tabId",
			"favIconUrl",
			"updatedAt",
		],
		searchOptions: {
			prefix: true,
			fuzzy: options.fuzzy === false ? false : 0.2,
			combineWith: "AND",
		},
	});
	index.addAll(docs);
	return {
		index,
		docs,
		byId: new Map(docs.map((doc) => [doc.id, doc])),
	};
}

function includesAll(haystack: string[], needles: string[]): boolean {
	return needles.every((needle) => haystack.includes(needle));
}

function groupMatches(doc: SearchDoc, group: string): boolean {
	const target = group.toLocaleLowerCase();
	return (
		doc.groupTitles.some((title) =>
			title.toLocaleLowerCase().includes(target),
		) || doc.groupPath.toLocaleLowerCase().includes(target)
	);
}

function siteMatches(doc: SearchDoc, site: string): boolean {
	const target = site.toLocaleLowerCase();
	return doc.host === target || doc.host.endsWith(`.${target}`);
}

function flagMatches(doc: SearchDoc, flag: QueryFlag): boolean {
	switch (flag) {
		case "pinned":
			return doc.pinned;
		case "collapsed":
			return doc.collapsed;
		case "active":
			return doc.active;
		case "unloaded":
			return doc.unloaded;
	}
}

function matchesFilters(doc: SearchDoc, parsed: ParsedQuery): boolean {
	if (parsed.types.length > 0 && !parsed.types.includes(doc.kind))
		return false;
	if (!includesAll(doc.tags, parsed.tags)) return false;
	if (
		parsed.groups.length > 0 &&
		!parsed.groups.every((g) => groupMatches(doc, g))
	) {
		return false;
	}
	if (parsed.urls.length > 0) {
		const url = doc.url.toLocaleLowerCase();
		if (!parsed.urls.every((needle) => url.includes(needle))) return false;
	}
	if (
		parsed.sites.length > 0 &&
		!parsed.sites.every((site) => siteMatches(doc, site))
	) {
		return false;
	}
	if (
		parsed.flags.length > 0 &&
		!parsed.flags.every((flag) => flagMatches(doc, flag))
	) {
		return false;
	}
	return true;
}

function matchesExclusions(doc: SearchDoc, parsed: ParsedQuery): boolean {
	const exclude = parsed.exclude;
	if (exclude.types.length > 0 && exclude.types.includes(doc.kind))
		return false;
	if (exclude.tags.some((tag) => doc.tags.includes(tag))) return false;
	if (exclude.groups.some((group) => groupMatches(doc, group))) return false;
	if (
		exclude.urls.some((needle) =>
			doc.url.toLocaleLowerCase().includes(needle),
		)
	) {
		return false;
	}
	if (exclude.sites.some((site) => siteMatches(doc, site))) return false;
	if (exclude.flags.some((flag) => flagMatches(doc, flag))) return false;
	if (
		exclude.text.some((text) =>
			`${doc.title} ${doc.url} ${doc.groupPath} ${doc.tags.join(" ")}`
				.toLocaleLowerCase()
				.includes(text),
		)
	) {
		return false;
	}
	return true;
}

function matchesPhrases(doc: SearchDoc, parsed: ParsedQuery): boolean {
	return parsed.phrases.every((phrase) => {
		return (
			doc.title.toLocaleLowerCase().includes(phrase) ||
			doc.url.toLocaleLowerCase().includes(phrase)
		);
	});
}

function scoreDoc(
	doc: SearchDoc,
	baseScore: number,
	parsed: ParsedQuery,
	options: SearchOptions,
): number {
	let score = baseScore;
	const title = doc.title.toLocaleLowerCase();
	for (const text of parsed.text) {
		if (title === text) score += 100;
		else if (title.startsWith(text)) score += 80;
		else if (title.includes(text)) score += 45;
		if (doc.tags.includes(text)) score += 70;
		if (doc.groupPath.toLocaleLowerCase() === text) score += 60;
		if (doc.url.toLocaleLowerCase().includes(text)) score += 25;
	}
	for (const tag of parsed.tags) {
		if (doc.tags.includes(tag)) score += 70;
	}
	for (const group of parsed.groups) {
		if (doc.groupTitles.some((titlePart) => titlePart === group))
			score += 60;
	}
	if (doc.active) score += 15;
	if (options.windowKey && doc.windowKey === options.windowKey) score += 10;
	if (doc.pinned) score += 5;
	if (doc.kind === "group") score += 3;
	return score;
}

export function searchIndex(
	handle: SearchIndexHandle,
	query: string | ParsedQuery,
	options: SearchOptions = {},
): SearchResult[] {
	const parsed = typeof query === "string" ? parseQuery(query) : query;
	if (isEmptyQuery(parsed)) return [];
	const text = getFreeText(parsed);
	const matches = text
		? handle.index.search(text, {
				prefix: true,
				fuzzy: options.fuzzy === false ? false : 0.2,
				combineWith: "AND",
			})
		: handle.docs.map((doc) => ({ id: doc.id, score: 0 }));
	const results: SearchResult[] = [];
	for (const match of matches) {
		const doc = handle.byId.get(String(match.id));
		if (!doc) continue;
		if (!matchesFilters(doc, parsed)) continue;
		if (!matchesPhrases(doc, parsed)) continue;
		if (!matchesExclusions(doc, parsed)) continue;
		const score = scoreDoc(doc, match.score, parsed, options);
		results.push({ doc, score });
	}
	results.sort((a, b) => {
		if (b.score !== a.score) return b.score - a.score;
		return collator.compare(a.doc.title, b.doc.title);
	});
	const limit = options.limit ?? 200;
	return results.slice(0, limit);
}

export function searchState(
	state: AppState,
	query: string,
	options: SearchOptions = {},
): SearchResult[] {
	const handle = createSearchIndex(state, options);
	return searchIndex(handle, query, options);
}

export function docMatchesTab(doc: SearchDoc, tab: TabNode): boolean {
	return doc.kind === "tab" && doc.id === tab.id;
}
