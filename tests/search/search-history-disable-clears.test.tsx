import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { historyPublicState, mountHistorySearch } from "./history-fixtures";

describe("disabling recent searches", () => {
	it("clears stored queries and does not resurrect them on re-enable", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["alpha"]),
		);

		const harness = await mountHistorySearch(true);
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-history")).not.toBeNull(),
		);

		const disabled = historyPublicState(false);
		harness.setPublicState(disabled);
		harness.emitState(disabled);

		await vi.waitFor(() =>
			expect(
				window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY),
			).toBeNull(),
		);
		expect(document.querySelector(".qs-history")).toBeNull();

		const enabled = historyPublicState(true);
		harness.setPublicState(enabled);
		harness.emitState(enabled);

		expect(document.querySelector(".qs-history")).toBeNull();
		expect(
			window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY),
		).toBeNull();
	});
});
