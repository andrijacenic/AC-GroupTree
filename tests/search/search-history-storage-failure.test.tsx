import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("quick search history storage failure", () => {
	it("still searches and activates when storage is blocked", async () => {
		window.localStorage.clear();
		const storagePrototype: Storage = Object.getPrototypeOf(
			window.localStorage,
		);
		const getItem = vi
			.spyOn(storagePrototype, "getItem")
			.mockImplementation(() => {
				throw new Error("storage blocked");
			});
		const setItem = vi
			.spyOn(storagePrototype, "setItem")
			.mockImplementation(() => {
				throw new Error("storage full");
			});
		try {
			const harness = await mountHistorySearch(true);
			await harness.waitForRows(3);
			expect(document.querySelector(".qs-history")).toBeNull();

			harness.setQuery("alpha");
			await harness.waitForRows(1);
			expect(harness.rowTitles()).toEqual(["Alpha"]);

			harness.press("Enter");
			await vi.waitFor(() =>
				expect(harness.sent.map((entry) => entry.command)).toContain(
					"search:close",
				),
			);
			expect(document.querySelector(".qs-error")).toBeNull();
		} finally {
			getItem.mockRestore();
			setItem.mockRestore();
		}
	});
});
