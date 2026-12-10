import { describe, expect, it } from "vitest";
import { historyPublicState } from "./history-fixtures";
import { mountSearch, tabSearchFixture } from "../review/search-harness";

describe("quick search unbound window", () => {
	it("renders no rows from a normal last-focused response before binding", async () => {
		let resolveCurrent: (value: { id: number }) => void = () => {};
		const currentWindow = new Promise<{ id: number }>((resolve) => {
			resolveCurrent = resolve;
		});
		const fixture = tabSearchFixture();
		const normal = historyPublicState(true, false);
		const harness = await mountSearch({
			getCurrent: () => currentWindow,
			resultsFor: fixture.resultsFor,
			requestSearch: (query) => ({
				ok: true,
				data: {
					results: fixture.resultsFor(query),
					scope: "window",
				},
				publicState: normal,
			}),
		});

		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(harness.rowTitles()).toEqual([]);
		expect(document.querySelector(".qs-history")).toBeNull();

		resolveCurrent({ id: 1 });
		await harness.waitForRows(3);
	});
});
