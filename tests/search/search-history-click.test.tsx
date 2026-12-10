import { fireEvent } from "@solidjs/testing-library";
import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("quick search history interaction", () => {
	it("fills the query and runs the normal search when an entry is clicked", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["beta"]),
		);

		const harness = await mountHistorySearch(true);
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-history-item")).not.toBeNull(),
		);

		fireEvent.click(
			document.querySelector(".qs-history-item") as HTMLElement,
		);

		expect(harness.input.value).toBe("beta");
		await vi.waitFor(() =>
			expect(
				harness.sent.some(
					(entry) =>
						entry.command === "search" &&
						entry.args.query === "beta",
				),
			).toBe(true),
		);
		await harness.waitForRows(1);
		expect(harness.rowTitles()).toEqual(["Beta"]);
	});
});
