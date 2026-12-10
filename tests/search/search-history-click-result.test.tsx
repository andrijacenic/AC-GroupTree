import { fireEvent } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("clicking a quick search result", () => {
	it("records the activated query", async () => {
		window.localStorage.clear();
		const harness = await mountHistorySearch(true);
		await harness.waitForRows(3);

		harness.setQuery("alpha");
		await harness.waitForRows(1);
		fireEvent.click(document.querySelector(".qs-row") as HTMLElement);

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
