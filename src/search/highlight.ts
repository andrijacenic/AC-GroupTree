import { parseQuery } from "@/core/query-parser";

export interface HighlightSegment {
	text: string;
	match: boolean;
}

function uniqueTerms(terms: readonly string[]): string[] {
	const seen = new Set<string>();
	const result: string[] = [];
	for (const term of terms) {
		const trimmed = term.trim();
		if (!trimmed) continue;
		const key = trimmed.toLocaleLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		result.push(trimmed);
	}
	return result;
}

export function highlightTermsForQuery(query: string): string[] {
	const parsed = parseQuery(query);
	return uniqueTerms([...parsed.text, ...parsed.tags, ...parsed.groups]);
}

export function highlightSegments(
	text: string,
	terms: readonly string[],
): HighlightSegment[] {
	if (!text) return [];
	const lower = text.toLocaleLowerCase();
	const ranges: Array<[number, number]> = [];
	for (const term of uniqueTerms(terms)) {
		const needle = term.toLocaleLowerCase();
		let from = 0;
		while (from <= lower.length - needle.length) {
			const index = lower.indexOf(needle, from);
			if (index === -1) break;
			ranges.push([index, index + needle.length]);
			from = index + needle.length;
		}
	}
	if (ranges.length === 0) return [{ text, match: false }];

	ranges.sort((left, right) => left[0] - right[0] || right[1] - left[1]);
	const merged: Array<[number, number]> = [];
	for (const range of ranges) {
		const last = merged[merged.length - 1];
		if (last && range[0] <= last[1]) {
			last[1] = Math.max(last[1], range[1]);
		} else {
			merged.push([...range]);
		}
	}

	const segments: HighlightSegment[] = [];
	let cursor = 0;
	for (const [start, end] of merged) {
		if (start > cursor) {
			segments.push({ text: text.slice(cursor, start), match: false });
		}
		segments.push({ text: text.slice(start, end), match: true });
		cursor = end;
	}
	if (cursor < text.length) {
		segments.push({ text: text.slice(cursor), match: false });
	}
	return segments;
}
