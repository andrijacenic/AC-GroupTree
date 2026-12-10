import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("quick search history persistence", () => {
	it("records a query once the bound window is confirmed normal", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["secret"]),
		);

		const harness = await mountHistorySearch(true, false, {
			getCurrent: async () => ({ id: 1 }),
		});
		await harness.waitForRows(3);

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
		).toEqual(["beta", "secret"]);
	});
});
