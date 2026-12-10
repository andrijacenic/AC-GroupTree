import { describe, expect, it, vi } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("ME-8 search debounce query generation", () => {
	it("fast query changes then Enter after the debounce act on the current query", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.press("ArrowDown");
		harness.setQuery("alpha");
		harness.setQuery("beta");
		await harness.waitForRows(1);
		expect(harness.rowTitles()).toEqual(["Beta"]);

		const selectedRow = document.querySelector(".qs-selected");
		expect(selectedRow?.getAttribute("data-result-index")).toBe("0");

		harness.press("ArrowDown");
		harness.press("Enter");
		await vi.waitFor(() => {
			expect(
				harness.sent.filter(
					(command) => command.command === "tab:activate",
				),
			).toHaveLength(1);
		});
		const activation = harness.sent.find(
			(command) => command.command === "tab:activate",
		);
		expect(activation?.args.tabId).toBe(2);
	});
});
