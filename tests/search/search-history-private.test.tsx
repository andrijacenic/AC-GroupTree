import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("quick search history privacy", () => {
	it("hides stored history and records nothing in a private window", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["private secret"]),
		);

		const harness = await mountHistorySearch(true, true);
		await harness.waitForRows(3);

		expect(document.querySelector(".qs-history")).toBeNull();

		harness.setQuery("alpha");
		await harness.waitForRows(1);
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
		).toEqual(["private secret"]);
	});
});
