import { afterEach, describe, expect, it, vi } from "vitest";
import {
	mountSearch,
	tabSearchFixture,
	type SearchHarness,
} from "./search-harness";

let harness: SearchHarness | null = null;

afterEach(() => {
	harness = null;
	Reflect.deleteProperty(globalThis, "browser");
});

describe("P-10 quick search ARIA wiring", () => {
	it("exposes option ids, active descendant, controls, and a polite live region", async () => {
		const fixture = tabSearchFixture();
		harness = await mountSearch({ resultsFor: fixture.resultsFor });
		await harness.waitForRows(3);

		const input = harness.input;
		const listbox = document.getElementById("qs-results");
		expect(listbox?.getAttribute("role")).toBe("listbox");
		expect(input.getAttribute("aria-controls")).toBe("qs-results");

		const options = [
			...document.querySelectorAll<HTMLButtonElement>(".qs-row"),
		];
		const ids = options.map((option) => option.id);
		expect(new Set(ids).size).toBe(3);
		expect(ids.every((id) => id.length > 0)).toBe(true);
		expect(options[0]?.getAttribute("role")).toBe("option");
		expect(options[0]?.getAttribute("aria-selected")).toBe("true");

		await vi.waitFor(() =>
			expect(input.getAttribute("aria-activedescendant")).toBe(ids[0]),
		);

		harness.press("ArrowDown");
		expect(options[1]?.classList.contains("qs-selected")).toBe(true);
		expect(input.getAttribute("aria-activedescendant")).toBe(ids[1]);

		const live = document.querySelector(".qs-live");
		expect(live?.getAttribute("aria-live")).toBe("polite");
		expect(live?.getAttribute("role")).toBe("status");
		await vi.waitFor(() =>
			expect(live?.textContent?.trim()).toBe("3 results"),
		);

		harness.setQuery("zzzz");
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-empty")).not.toBeNull(),
		);
		expect(live?.textContent).toContain("No results match");
		expect(input.getAttribute("aria-activedescendant")).toBeNull();
	});
});
