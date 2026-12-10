import { describe, expect, it } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("ME-8 stale selection activation", () => {
	it("does not activate the previously selected row during a query debounce", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.press("ArrowDown");
		harness.press("ArrowDown");
		harness.setQuery("alpha");
		harness.press("Enter");
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(
			harness.sent.filter(
				(command) => command.command === "tab:activate",
			),
		).toHaveLength(0);
	});
});
