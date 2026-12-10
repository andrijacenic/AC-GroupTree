import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("disabled quick search history", () => {
	it("hides the history section and does not record activations", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["alpha"]),
		);

		const harness = await mountHistorySearch(false);
		await harness.waitForRows(3);

		expect(document.querySelector(".qs-history")).toBeNull();

		harness.setQuery("beta");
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
		).toEqual(["alpha"]);
	});
});
