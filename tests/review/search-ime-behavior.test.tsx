import { describe, expect, it, vi } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

function countCommand(
	sent: Array<{ command: string }>,
	command: string,
): number {
	return sent.filter((entry) => entry.command === command).length;
}

describe("ME-11 non-Enter behavior", () => {
	it("keeps Escape and click activation working", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.input.dispatchEvent(
			new CompositionEvent("compositionstart", { bubbles: true }),
		);
		harness.press("Escape");
		await vi.waitFor(() => {
			expect(countCommand(harness.sent, "search:close")).toBe(0);
		});

		harness.input.dispatchEvent(
			new CompositionEvent("compositionend", { bubbles: true }),
		);
		harness.press("Escape");
		await vi.waitFor(() => {
			expect(countCommand(harness.sent, "search:close")).toBe(1);
		});
		expect(countCommand(harness.sent, "tab:activate")).toBe(0);

		const row = document.querySelector<HTMLElement>(".qs-row");
		if (!row) throw new Error("missing result row");
		row.click();

		await vi.waitFor(() => {
			expect(countCommand(harness.sent, "tab:activate")).toBe(1);
		});
	});
});
