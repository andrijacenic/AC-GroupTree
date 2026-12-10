import { describe, expect, it, vi } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("ME-8 escape behavior", () => {
	it("Escape still closes search during the debounce", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.setQuery("alpha");
		harness.press("Escape");
		await vi.waitFor(() => {
			expect(
				harness.sent.filter(
					(command) => command.command === "search:close",
				),
			).toHaveLength(1);
		});

		expect(
			harness.sent.filter(
				(command) => command.command === "tab:activate",
			),
		).toHaveLength(0);
	});
});
