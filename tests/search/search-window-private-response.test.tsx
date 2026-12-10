import { describe, expect, it, vi } from "vitest";
import { SEARCH_HISTORY_STORAGE_KEY } from "@/search/history";
import { mountHistorySearch } from "./history-fixtures";

describe("quick search window binding", () => {
	it("rejects a normal response in a private page and records no query", async () => {
		window.localStorage.clear();
		window.localStorage.setItem(
			SEARCH_HISTORY_STORAGE_KEY,
			JSON.stringify(["normal secret"]),
		);

		// The page belongs to private window 2, but every response carries
		// window 1, a normal window.
		const harness = await mountHistorySearch(true, false, {
			getCurrent: async () => ({ id: 2 }),
		});

		await vi.waitFor(() =>
			expect(
				harness.sent
					.filter((entry) => entry.command === "search")
					.some((entry) => entry.args.windowId === 2),
			).toBe(true),
		);
		await vi.waitFor(() =>
			expect(document.querySelectorAll(".qs-row")).toHaveLength(0),
		);
		expect(document.querySelector(".qs-error")?.textContent).toContain(
			"different window",
		);
		expect(document.querySelector(".qs-history")).toBeNull();

		harness.setQuery("private secret");
		await vi.waitFor(() =>
			expect(document.querySelector(".qs-error")?.textContent).toContain(
				"different window",
			),
		);
		harness.press("Enter");
		await new Promise((resolve) => setTimeout(resolve, 50));

		expect(
			JSON.parse(
				window.localStorage.getItem(SEARCH_HISTORY_STORAGE_KEY) ??
					"null",
			),
		).toEqual(["normal secret"]);
	});
});
