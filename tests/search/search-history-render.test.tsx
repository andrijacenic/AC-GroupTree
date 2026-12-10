import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("quick search history rendering", () => {
	it("shows recent searches newest first while the query is empty", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["beta", "Alpha"]),
		);

		await mountHistorySearch(true);

		await vi.waitFor(() =>
			expect(document.querySelector(".qs-history")).not.toBeNull(),
		);
		const items = [...document.querySelectorAll(".qs-history-item")].map(
			(element) => element.textContent,
		);
		expect(items).toEqual(["beta", "Alpha"]);
	});
});
