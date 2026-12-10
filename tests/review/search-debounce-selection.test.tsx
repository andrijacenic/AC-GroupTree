import { describe, expect, it, vi } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("ME-8 stale selection on query change", () => {
	it("replaces the old selection and arrow keys follow the new results", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.press("ArrowDown");
		harness.press("ArrowDown");
		expect(
			document
				.querySelector(".qs-selected")
				?.getAttribute("data-result-index"),
		).toBe("2");

		harness.setQuery("alpha");
		await harness.waitForRows(1);
		expect(harness.rowTitles()).toEqual(["Alpha"]);
		expect(
			document
				.querySelector(".qs-selected")
				?.getAttribute("data-result-index"),
		).toBe("0");

		harness.press("ArrowDown");
		harness.press("ArrowUp");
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
		expect(activation?.args.tabId).toBe(1);
	});
});
