import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { historyPublicState, mountHistorySearch } from "./history-fixtures";

describe("unknown quick search history privacy", () => {
	it("stays hidden when the window tree is missing, then trusts a confirmed normal state", async () => {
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
		).toEqual(["secret"]);

		harness.setQuery("");
		await harness.waitForRows(3);
		const confirmed = historyPublicState(true, false);
		harness.setPublicState(confirmed);
		harness.emitState(confirmed);
		await vi.waitFor(() => {
			const items = [
				...document.querySelectorAll(".qs-history-item"),
			].map((element) => element.textContent);
			expect(items).toEqual(["secret"]);
		});
	});
});
