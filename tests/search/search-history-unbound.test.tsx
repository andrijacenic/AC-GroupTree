import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { historyPublicState, mountHistorySearch } from "./history-fixtures";

describe("quick search history before the window is bound", () => {
	it("ignores a broadcast that arrives before getCurrent resolves", async () => {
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
		await harness.waitForRows(3);

		harness.emitState(historyPublicState(true, false));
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

		resolveCurrent({ id: 1 });
		await new Promise((resolve) => setTimeout(resolve, 0));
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
