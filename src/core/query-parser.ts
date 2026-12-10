import { normalizeTag } from "./tags";
import type { SearchKind } from "./types";

export type QueryFlag = "pinned" | "collapsed" | "active" | "unloaded";

export interface ExcludedTerms {
	text: string[];
	tags: string[];
	groups: string[];
	urls: string[];
	sites: string[];
	types: SearchKind[];
	flags: QueryFlag[];
}

export interface ParsedQuery {
	raw: string;
	text: string[];
	phrases: string[];
	tags: string[];
	groups: string[];
	urls: string[];
	sites: string[];
	types: SearchKind[];
	flags: QueryFlag[];
	exclude: ExcludedTerms;
}

export function tokenize(input: string): string[] {
	const tokens: string[] = [];
	let current = "";
	let inQuotes = false;
	for (let i = 0; i < input.length; i += 1) {
		const char = input[i];
		if (char === '"') {
			inQuotes = !inQuotes;
			current += char;
			continue;
		}
		if (!inQuotes && /\s/.test(char)) {
			if (current) {
				tokens.push(current);
				current = "";
			}
			continue;
		}
		current += char;
	}
	if (current) tokens.push(current);
	return tokens;
}

function unquote(value: string): string {
	return value.replace(/^"|"$/g, "").trim();
}

function emptyExcluded(): ExcludedTerms {
	return {
		text: [],
		tags: [],
		groups: [],
		urls: [],
		sites: [],
		types: [],
		flags: [],
	};
}

function addValue(list: string[], value: string): void {
	const trimmed = value.trim();
	if (trimmed && !list.includes(trimmed)) list.push(trimmed);
}

export function parseQuery(input: string): ParsedQuery {
	const result: ParsedQuery = {
		raw: input,
		text: [],
		phrases: [],
		tags: [],
		groups: [],
		urls: [],
		sites: [],
		types: [],
		flags: [],
		exclude: emptyExcluded(),
	};

	for (const token of tokenize(input)) {
		if (!token.trim()) continue;
		let value = token;
		let excluded = false;
		if (value.startsWith("-") && value.length > 1) {
			excluded = true;
			value = value.slice(1);
		}
		const target = excluded ? result.exclude : result;
		const lower = value.toLocaleLowerCase();
		const pushText = (text: string): void => {
			const trimmed = text.trim();
			const quoted =
				trimmed.length >= 2 &&
				trimmed.startsWith('"') &&
				trimmed.endsWith('"');
			const normalized = unquote(text).toLocaleLowerCase();
			if (!normalized) return;
			addValue(target.text, normalized);
			if (quoted && target === result) {
				addValue(result.phrases, normalized);
			}
		};

		if (value.startsWith("@") && value.length > 1) {
			const tag = normalizeTag(value.slice(1));
			if (tag) addValue(target.tags, tag);
			else pushText(value);
			continue;
		}

		if (lower.startsWith("tag:")) {
			const tag = normalizeTag(unquote(value.slice(4)));
			if (tag) addValue(target.tags, tag);
			else pushText(value);
			continue;
		}

		if (lower.startsWith("group:")) {
			const group = unquote(value.slice(6)).toLocaleLowerCase();
			if (group) addValue(target.groups, group);
			else pushText(value);
			continue;
		}

		if (lower.startsWith("url:")) {
			const url = unquote(value.slice(4)).toLocaleLowerCase();
			if (url) addValue(target.urls, url);
			else pushText(value);
			continue;
		}

		if (lower.startsWith("site:")) {
			const site = unquote(value.slice(5)).toLocaleLowerCase();
			if (site) addValue(target.sites, site);
			else pushText(value);
			continue;
		}

		if (lower.startsWith("is:")) {
			const flag = unquote(value.slice(3)).toLocaleLowerCase();
			if (flag === "tab" || flag === "group") {
				if (!target.types.includes(flag)) target.types.push(flag);
			} else if (
				flag === "pinned" ||
				flag === "collapsed" ||
				flag === "active" ||
				flag === "unloaded"
			) {
				if (!target.flags.includes(flag)) target.flags.push(flag);
			} else {
				pushText(value);
			}
			continue;
		}

		pushText(value);
	}

	return result;
}

export function isEmptyQuery(parsed: ParsedQuery): boolean {
	const exclude = parsed.exclude;
	return (
		parsed.text.length === 0 &&
		parsed.tags.length === 0 &&
		parsed.groups.length === 0 &&
		parsed.urls.length === 0 &&
		parsed.sites.length === 0 &&
		parsed.types.length === 0 &&
		parsed.flags.length === 0 &&
		exclude.text.length === 0 &&
		exclude.tags.length === 0 &&
		exclude.groups.length === 0 &&
		exclude.urls.length === 0 &&
		exclude.sites.length === 0 &&
		exclude.types.length === 0 &&
		exclude.flags.length === 0
	);
}

export function getFreeText(parsed: ParsedQuery): string {
	return parsed.text
		.filter((text) => !parsed.phrases.includes(text))
		.join(" ");
}

export function querySummary(parsed: ParsedQuery): string {
	const parts: string[] = [];
	if (parsed.text.length) parts.push(...parsed.text);
	if (parsed.tags.length) parts.push(...parsed.tags.map((tag) => `@${tag}`));
	if (parsed.groups.length)
		parts.push(...parsed.groups.map((g) => `group:${g}`));
	if (parsed.urls.length) parts.push(...parsed.urls.map((u) => `url:${u}`));
	if (parsed.sites.length)
		parts.push(...parsed.sites.map((s) => `site:${s}`));
	if (parsed.types.length) parts.push(...parsed.types.map((t) => `is:${t}`));
	if (parsed.flags.length) parts.push(...parsed.flags.map((f) => `is:${f}`));
	const excluded = parsed.exclude;
	if (excluded.text.length)
		parts.push(...excluded.text.map((text) => `-${text}`));
	if (excluded.tags.length)
		parts.push(...excluded.tags.map((tag) => `-@${tag}`));
	if (excluded.groups.length)
		parts.push(...excluded.groups.map((group) => `-group:${group}`));
	if (excluded.urls.length)
		parts.push(...excluded.urls.map((url) => `-url:${url}`));
	if (excluded.sites.length)
		parts.push(...excluded.sites.map((site) => `-site:${site}`));
	if (excluded.types.length)
		parts.push(...excluded.types.map((type) => `-is:${type}`));
	if (excluded.flags.length)
		parts.push(...excluded.flags.map((flag) => `-is:${flag}`));
	return parts.join(" ");
}
