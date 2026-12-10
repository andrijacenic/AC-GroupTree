import { describe, expect, it, vi } from "vitest";
import { historyPublicState } from "../search/history-fixtures";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("quick search error recovery", () => {
	it("clears a failed search error when a later search succeeds", async () => {
		const fixture = tabSearchFixture();
		const publicState = historyPublicState(true, false);
		let attempts = 0;
		const harness = await mountSearch({
			getCurrent: async () => ({ id: 1 }),
			resultsFor: fixture.resultsFor,
			requestSearch: (query) => {
				attempts += 1;
				if (attempts === 1) {
					return { ok: false, error: "boom" };
				}
				return {
					ok: true,
					data: {
						results: fixture.resultsFor(query),
						scope: "window",
					},
					publicState,
				};
			},
		});

		await vi.waitFor(() =>
			expect(document.querySelector(".qs-error")?.textContent).toContain(
				"boom",
			),
		);

		harness.emitState(publicState);
		await harness.waitForRows(3);
		expect(document.querySelector(".qs-error")).toBeNull();
	});
});
