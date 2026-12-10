import { describe, expect, it, vi } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("ME-8 activation deduplication", () => {
	it("rapid Enter presses send only one activation command", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.press("Enter");
		harness.press("Enter");
		await vi.waitFor(() => {
			expect(
				harness.sent.filter(
					(command) => command.command === "tab:activate",
				),
			).toHaveLength(1);
		});
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(
			harness.sent.filter(
				(command) => command.command === "tab:activate",
			),
		).toHaveLength(1);
		expect(
			harness.sent.filter(
				(command) => command.command === "search:close",
			),
		).toHaveLength(1);
	});
});
