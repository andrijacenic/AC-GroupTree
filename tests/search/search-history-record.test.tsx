import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("recording quick search history", () => {
	it("records the query only when a result is activated", async () => {
		window.localStorage.clear();
		const harness = await mountHistorySearch(true);
		await harness.waitForRows(3);
		expect(
			window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY),
		).toBeNull();

		harness.setQuery("alpha");
		await harness.waitForRows(1);
		expect(
			window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY),
		).toBeNull();

		harness.press("Enter");
		await vi.waitFor(() =>
			expect(harness.sent.map((entry) => entry.command)).toContain(
				"search:close",
			),
		);

		expect(
			JSON.parse(
				window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY) ??
					"null",
			),
		).toEqual(["alpha"]);
	});
});
