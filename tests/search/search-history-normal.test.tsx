import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { historyPublicState, mountHistorySearch } from "./history-fixtures";

describe("quick search history in a normal window", () => {
	it("shows and records history, and hides it on a private broadcast", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["beta"]),
		);

		const harness = await mountHistorySearch(true, false);
		await harness.waitForRows(3);
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-history")).not.toBeNull(),
		);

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
		).toEqual(["alpha", "beta"]);

		harness.setQuery("");
		await harness.waitForRows(3);
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-history")).not.toBeNull(),
		);

		const privateState = historyPublicState(true, true);
		harness.setPublicState(privateState);
		harness.emitState(privateState);
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-history")).toBeNull(),
		);

		harness.emitState({ ...historyPublicState(true, false), windowId: 2 });
		expect(document.querySelector(".qs-history")).toBeNull();
	});
});
