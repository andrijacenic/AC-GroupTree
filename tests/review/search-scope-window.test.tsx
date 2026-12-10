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

async function updateScope(
	current: SearchScopeHarness,
	scope: "window" | "all-windows",
): Promise<void> {
	const settings = current.controller.getState().settings;
	const response = await current.controller.handleCommand({
		type: "acgrouptree:command",
		command: "settings:update",
		args: {
			settings: { ...settings, search: { ...settings.search, scope } },
		},
	});
	expect(response.ok).toBe(true);
}

describe("ME-13 search scope", () => {
	it("uses the window setting, honors changes, and refreshes with the same scope", async () => {
		harness = await mountSearch("window");
		await vi.waitFor(() => {
			expect(searchResultTitles()).toEqual(["Window One"]);
		});
		expect(searchInput().placeholder).toBe(
			"Search open tabs in this window",
		);
		expect(searchInput().getAttribute("aria-label")).toBe(
			"Search open tabs in this window",
		);

		const initialRequest = harness.captures.requests[0];
		expect(initialRequest?.args).not.toHaveProperty("scope");
		const [initial] = searchData(harness);
		const initialResponse = harness.captures.responses[0];
		if (!initialResponse?.ok || !initialResponse.publicState) {
			throw new Error("missing initial search response");
		}
		expect(initial?.scope).toBe("window");
		expect(initial?.results.map((result) => result.doc.windowKey)).toEqual([
			initialResponse.publicState.windowKey,
		]);

		await updateScope(harness, "all-windows");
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

		const requestsAfterChange = harness.captures.requests.slice(1);
		expect(requestsAfterChange.length).toBeGreaterThan(0);
		expect(
			requestsAfterChange.every(
				(request) => !("scope" in (request.args ?? {})),
			),
		).toBe(true);
		const allWindows = searchData(harness).at(-1);
		expect(allWindows?.scope).toBe("all-windows");
		const windowKeys = new Set(
			allWindows?.results.map((result) => result.doc.windowKey),
		);
		expect(windowKeys.size).toBe(2);

		await updateScope(harness, "window");
		await vi.waitFor(() => {
			expect(searchResultTitles()).toEqual(["Window One"]);
		});
		expect(searchInput().placeholder).toBe(
			"Search open tabs in this window",
		);
		expect(searchInput().getAttribute("aria-label")).toBe(
			"Search open tabs in this window",
		);
		const scopedAgain = searchData(harness).at(-1);
		expect(scopedAgain?.scope).toBe("window");
		expect(
			harness.captures.requests.every(
				(request) => !("scope" in (request.args ?? {})),
			),
		).toBe(true);
	});
});
