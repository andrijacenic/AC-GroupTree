import { describe, expect, it, vi } from "vitest";
import { historyPublicState } from "./history-fixtures";
import { mountSearch, tabSearchFixture } from "../review/search-harness";

describe("quick search window binding", () => {
	it("rejects results that belong to another window", async () => {
		const fixture = tabSearchFixture();
		const foreign = {
			...historyPublicState(true, false),
			windowId: 2,
		};
		const harness = await mountSearch({
			getCurrent: async () => ({ id: 1 }),
			resultsFor: fixture.resultsFor,
			requestSearch: (query) => ({
				ok: true,
				data: {
					results: fixture.resultsFor(query),
					scope: "window",
				},
				publicState: foreign,
			}),
		});

		await vi.waitFor(() =>
			expect(document.querySelector(".qs-error")?.textContent).toContain(
				"different window",
			),
		);
		expect(harness.rowTitles()).toEqual([]);
		expect(document.querySelector(".qs-history")).toBeNull();
	});
});
