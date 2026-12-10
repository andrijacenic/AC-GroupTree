import { describe, expect, it, vi } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("ME-11 composition sequence", () => {
	it("ignores Enter during composition and activates after compositionend", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.input.dispatchEvent(
			new CompositionEvent("compositionstart", { bubbles: true }),
		);
		harness.press("Enter");
		await new Promise((resolve) => setTimeout(resolve, 20));

		expect(
			harness.sent.filter(
				(command) => command.command === "tab:activate",
			),
		).toHaveLength(0);
		expect(
			harness.sent.filter(
				(command) => command.command === "search:close",
			),
		).toHaveLength(0);

		harness.input.dispatchEvent(
			new CompositionEvent("compositionend", { bubbles: true }),
		);
		harness.press("Enter");

		await vi.waitFor(() => {
			expect(
				harness.sent.filter(
					(command) => command.command === "tab:activate",
				),
			).toHaveLength(1);
		});
		await vi.waitFor(() => {
			expect(
				harness.sent.filter(
					(command) => command.command === "search:close",
				),
			).toHaveLength(1);
		});
	});
});
