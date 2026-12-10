import { describe, expect, it } from "vitest";
import { mountSearch, tabSearchFixture } from "./search-harness";

function selectedIndex(): string | null {
	return (
		document
			.querySelector(".qs-selected")
			?.getAttribute("data-result-index") ?? null
	);
}

describe("L-6 IME composition key handling", () => {
	it("ignores arrows, Escape, and keyCode 229 while composing", async () => {
		const fixture = tabSearchFixture();
		const harness = await mountSearch({ resultsFor: fixture.resultsFor });
		await harness.waitForRows(3);

		harness.press("ArrowDown");
		expect(selectedIndex()).toBe("1");

		harness.press("ArrowDown", { isComposing: true });
		expect(selectedIndex()).toBe("1");
		harness.press("ArrowUp", { isComposing: true });
		expect(selectedIndex()).toBe("1");
		harness.press("ArrowDown", { keyCode: 229 });
		expect(selectedIndex()).toBe("1");

		harness.press("Escape", { isComposing: true });
		expect(
			harness.sent.some((entry) => entry.command === "search:close"),
		).toBe(false);

		harness.press("Escape");
		expect(
			harness.sent.some((entry) => entry.command === "search:close"),
		).toBe(true);
	});
});
