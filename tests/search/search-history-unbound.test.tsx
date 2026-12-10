import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { historyPublicState, mountHistorySearch } from "./history-fixtures";

describe("quick search before the window is bound", () => {
	it("renders nothing and ignores broadcasts until getCurrent resolves", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["secret"]),
		);

		let resolveCurrent: (value: { id: number }) => void = () => {};
		const currentWindow = new Promise<{ id: number }>((resolve) => {
			resolveCurrent = resolve;
		});
		const harness = await mountHistorySearch(true, false, {
			omitWindowTree: true,
			getCurrent: () => currentWindow,
		});

		expect(harness.rowTitles()).toEqual([]);
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(harness.rowTitles()).toEqual([]);

		harness.emitState(historyPublicState(true, false));
		expect(document.querySelector(".qs-history")).toBeNull();

		harness.setQuery("alpha");
		await new Promise((resolve) => setTimeout(resolve, 120));
		expect(harness.rowTitles()).toEqual([]);
		harness.press("Enter");
		await new Promise((resolve) => setTimeout(resolve, 50));
		expect(harness.sent.map((entry) => entry.command)).not.toContain(
			"search:close",
		);
		expect(
			JSON.parse(
				window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY) ??
					"null",
			),
		).toEqual(["secret"]);

		resolveCurrent({ id: 1 });
		await harness.waitForRows(1);

		harness.setQuery("");
		await harness.waitForRows(3);

		const confirmed = historyPublicState(true, false);
		harness.setPublicState(confirmed);
		harness.emitState(confirmed);
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-history")).not.toBeNull(),
		);
	});
});
