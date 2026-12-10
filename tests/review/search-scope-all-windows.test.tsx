import { afterEach, describe, expect, it, vi } from "vitest";
import type { SearchCommandResult } from "@/shared/messages";
import {
	mountSearch,
	searchInput,
	searchResultTitles,
	type SearchScopeHarness,
} from "./search-scope-harness";

let harness: SearchScopeHarness | null = null;

afterEach(async () => {
	await harness?.controller.shutdown();
	harness = null;
	Reflect.deleteProperty(globalThis, "browser");
});

function searchData(current: SearchScopeHarness): SearchCommandResult[] {
	return current.captures.responses.flatMap((response) =>
		response.ok && response.data
			? [response.data as SearchCommandResult]
			: [],
	);
}

describe("ME-13 search scope", () => {
	it("uses the all-windows setting and reports a matching scope", async () => {
		harness = await mountSearch("all-windows");
		await vi.waitFor(() => {
			expect(searchResultTitles().sort()).toEqual([
				"Window One",
				"Window Two",
			]);
		});
		expect(searchInput().placeholder).toBe(
			"Search open tabs across windows",
		);
		expect(searchInput().getAttribute("aria-label")).toBe(
			"Search open tabs across windows",
		);

		const request = harness.captures.requests[0];
		expect(request?.args).toMatchObject({
			scope: "all-windows",
			windowId: 1,
		});
		const [data] = searchData(harness);
		expect(data?.scope).toBe("all-windows");
		const windowKeys = new Set(
			data?.results.map((result) => result.doc.windowKey),
		);
		expect(windowKeys.size).toBe(2);
		const labels = [...document.querySelectorAll(".qs-row-window")].map(
			(element) => element.textContent?.trim() ?? "",
		);
		expect(labels.sort()).toEqual([
			"This window",
			expect.stringMatching(/^Window /),
		]);

		const direct = await harness.controller.handleCommand({
			type: "acgrouptree:command",
			command: "search",
			args: { query: "is:tab" },
		});
		if (!direct.ok) throw new Error(direct.error);
		const directData = direct.data as SearchCommandResult;
		expect(directData.scope).toBe("all-windows");
		expect(directData.results).toHaveLength(2);
	});
});
