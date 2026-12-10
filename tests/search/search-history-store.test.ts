import { beforeEach, describe, expect, it } from "vitest";
import {
	MAX_SEARCH_HISTORY,
	SEARCH_HISTORY_STORAGE_KEY,
	loadSearchHistory,
	recordSearchHistory,
	saveSearchHistory,
} from "@/search/history";

describe("search history storage", () => {
	beforeEach(() => {
		window.localStorage.clear();
	});

	it("round-trips entries newest first under the versioned key", () => {
		saveSearchHistory(["beta", "Alpha"]);

		expect(SEARCH_HISTORY_STORAGE_KEY).toBe(
			"acgrouptree:search-history:v1",
		);
		expect(
			JSON.parse(
				window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY) ??
					"null",
			),
		).toEqual(["beta", "Alpha"]);
		expect(loadSearchHistory()).toEqual(["beta", "Alpha"]);
	});

	it("deduplicates case-insensitively and puts the newest query first", () => {
		let entries = ["Beta", "alpha", "gamma"];
		entries = recordSearchHistory(entries, "ALPHA");

		expect(entries).toEqual(["ALPHA", "Beta", "gamma"]);
	});

	it(`caps the history at ${MAX_SEARCH_HISTORY} entries`, () => {
		let entries: string[] = [];
		for (let index = 0; index < MAX_SEARCH_HISTORY + 2; index += 1) {
			entries = recordSearchHistory(entries, `query ${index}`);
		}

		expect(entries).toHaveLength(MAX_SEARCH_HISTORY);
		expect(entries[0]).toBe(`query ${MAX_SEARCH_HISTORY + 1}`);
		expect(entries[MAX_SEARCH_HISTORY - 1]).toBe("query 2");
	});

	it("ignores malformed, non-array, and non-string stored values", () => {
		window.localStorage.setItem(SEARCH_HISTORY_STORAGE_KEY, "{not json");
		expect(loadSearchHistory()).toEqual([]);

		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify({ entries: ["alpha"] }),
		);
		expect(loadSearchHistory()).toEqual([]);

		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify([" alpha ", "", 4, "ALPHA", "beta"]),
		);
		expect(loadSearchHistory()).toEqual(["alpha", "beta"]);
	});

	it("tolerates a storage read failure", () => {
		const storage = {
			getItem(): string | null {
				throw new Error("storage blocked");
			},
			setItem(): void {},
		};

		expect(loadSearchHistory(storage)).toEqual([]);
	});

	it("tolerates a storage write failure", () => {
		const storage = {
			getItem(): string | null {
				return null;
			},
			setItem(): void {
				throw new Error("storage full");
			},
		};

		expect(() => saveSearchHistory(["alpha"], storage)).not.toThrow();
	});
});
