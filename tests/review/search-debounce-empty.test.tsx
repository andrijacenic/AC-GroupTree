import { describe, expect, it, vi } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("ME-8 empty results", () => {
	it("Enter with no results does not activate a tab", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.press("ArrowDown");
		harness.setQuery("zzz");
		await vi.waitFor(() => {
			expect(document.querySelector(".qs-empty")).not.toBeNull();
		});
		harness.press("Enter");
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(
			harness.sent.filter(
				(command) => command.command === "tab:activate",
			),
		).toHaveLength(0);
	});
});
