export const SEARCH_HISTORY_STORAGE_KEY = "acgrouptree:search-history:v1";
export const MAX_SEARCH_HISTORY = 8;

type HistoryStorage = Pick<Storage, "getItem" | "setItem">;
type RemovableStorage = Pick<Storage, "removeItem">;

function resolveStorage(): Storage | null {
	try {
		if (typeof globalThis.localStorage !== "undefined") {
			return globalThis.localStorage;
		}
	} catch {
		return null;
	}
	try {
		if (typeof window !== "undefined" && window.localStorage) {
			return window.localStorage;
		}
	} catch {
		return null;
	}
	return null;
}

function normalizeEntries(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	const entries: string[] = [];
	const seen = new Set<string>();
	for (const item of value) {
		if (typeof item !== "string") continue;
		const trimmed = item.trim();
		if (!trimmed) continue;
		const key = trimmed.toLocaleLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		entries.push(trimmed);
		if (entries.length >= MAX_SEARCH_HISTORY) break;
	}
	return entries;
}

/** Read recent queries newest first. Missing or malformed storage is empty. */
export function loadSearchHistory(
	storage: HistoryStorage | null = resolveStorage(),
): string[] {
	if (!storage) return [];
	try {
		const raw = storage.getItem(SEARCH_HISTORY_STORAGE_KEY);
		if (!raw) return [];
		return normalizeEntries(JSON.parse(raw));
	} catch {
		return [];
	}
}

/** Persist recent queries. Storage failures are ignored on purpose. */
export function saveSearchHistory(
	entries: string[],
	storage: HistoryStorage | null = resolveStorage(),
): void {
	if (!storage) return;
	try {
		storage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(normalizeEntries(entries)),
		);
	} catch {
		// History is best-effort; a full or blocked storage must not break search.
	}
}

/** Erase recent queries. Storage failures are ignored on purpose. */
export function clearSearchHistory(
	storage: RemovableStorage | null = resolveStorage(),
): void {
	if (!storage) return;
	try {
		storage.removeItem(SEARCH_HISTORY_STORAGE_KEY);
	} catch {
		// History is best-effort; a full or blocked storage must not break search.
	}
}

/** Put a non-empty query first, deduplicating case-insensitively. */
export function recordSearchHistory(
	entries: string[],
	query: string,
): string[] {
	const trimmed = query.trim();
	if (!trimmed) return entries;
	const key = trimmed.toLocaleLowerCase();
	return normalizeEntries([
		trimmed,
		...entries.filter((entry) => entry.trim().toLocaleLowerCase() !== key),
	]);
}
