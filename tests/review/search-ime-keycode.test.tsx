import { describe, expect, it } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

describe("ME-11 legacy composition keyCode", () => {
	it("ignores Enter with keyCode 229", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
		});
		await harness.waitForRows(3);

		harness.press("Enter", { keyCode: 229 } as KeyboardEventInit);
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
	});
});
