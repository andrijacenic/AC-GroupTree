import { describe, expect, it } from "vitest";
import { highlightSegments, highlightTermsForQuery } from "@/search/highlight";

describe("search highlight segments", () => {
	it("matches case-insensitively and marks every occurrence", () => {
		expect(highlightSegments("Alpha alpha ALPHA", ["alpha"])).toEqual([
			{ text: "Alpha", match: true },
			{ text: " ", match: false },
			{ text: "alpha", match: true },
			{ text: " ", match: false },
			{ text: "ALPHA", match: true },
		]);
	});

	it("merges overlapping ranges into one mark", () => {
		expect(
			highlightSegments("Alpha Beta", ["alpha", "alpha beta"]),
		).toEqual([{ text: "Alpha Beta", match: true }]);
	});

	it("extracts text, quoted phrase, tag, and group terms", () => {
		expect(
			highlightTermsForQuery('"alpha beta" @work group:research gamma'),
		).toEqual(["alpha beta", "gamma", "work", "research"]);
	});

	it("leaves unmatched text in a single plain segment", () => {
		expect(highlightSegments("Nothing here", ["alpha"])).toEqual([
			{ text: "Nothing here", match: false },
		]);
	});
});
