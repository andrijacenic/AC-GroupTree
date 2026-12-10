import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { historyPublicState, mountHistorySearch } from "./history-fixtures";

describe("confirmed normal quick search history", () => {
	it("records once a confirmed normal state arrives", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["secret"]),
		);

		const harness = await mountHistorySearch(true, false, {
			omitWindowTree: true,
		});
		await harness.waitForRows(3);
		expect(document.querySelector(".qs-history")).toBeNull();

		const confirmed = historyPublicState(true, false);
		harness.setPublicState(confirmed);
		harness.emitState(confirmed);
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-history")).not.toBeNull(),
		);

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
