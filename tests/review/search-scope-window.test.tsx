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

function scopeButton(scope: "window" | "all-windows"): HTMLButtonElement {
	const button = document.querySelector<HTMLButtonElement>(
		`[data-scope="${scope}"]`,
	);
	if (!button) throw new Error(`missing ${scope} scope button`);
	return button;
}

function rowWindowLabels(): string[] {
	return [...document.querySelectorAll(".qs-row-window")].map(
		(element) => element.textContent?.trim() ?? "",
	);
}

describe("ME-13 search scope", () => {
	it("toggles the scope, sends it with each query, and refreshes results", async () => {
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
		expect(scopeButton("window").getAttribute("aria-checked")).toBe("true");

		const initialRequest = harness.captures.requests[0];
		expect(initialRequest?.args).toMatchObject({
			scope: "window",
			windowId: 1,
		});
		const [initial] = searchData(harness);
		const initialResponse = harness.captures.responses[0];
		if (!initialResponse?.ok || !initialResponse.publicState) {
			throw new Error("missing initial search response");
		}
		expect(initial?.scope).toBe("window");
		expect(initial?.results.map((result) => result.doc.windowKey)).toEqual([
			initialResponse.publicState.windowKey,
		]);
		expect(rowWindowLabels()).toEqual([]);

		scopeButton("all-windows").click();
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
		expect(scopeButton("all-windows").getAttribute("aria-checked")).toBe(
			"true",
		);

		const requestsAfterChange = harness.captures.requests.slice(1);
		expect(requestsAfterChange.length).toBeGreaterThan(0);
		expect(
			requestsAfterChange.every(
				(request) =>
					request.args?.scope === "all-windows" &&
					request.args?.windowId === 1,
			),
		).toBe(true);
		const allWindows = searchData(harness).at(-1);
		expect(allWindows?.scope).toBe("all-windows");
		const windowKeys = new Set(
			allWindows?.results.map((result) => result.doc.windowKey),
		);
		expect(windowKeys.size).toBe(2);
		expect(rowWindowLabels().sort()).toEqual([
			"This window",
			expect.stringMatching(/^Window /),
		]);

		scopeButton("window").click();
		await vi.waitFor(() => {
			expect(searchResultTitles()).toEqual(["Window One"]);
		});
		expect(searchInput().placeholder).toBe(
			"Search open tabs in this window",
		);
		expect(scopeButton("window").getAttribute("aria-checked")).toBe("true");
		const scopedAgain = searchData(harness).at(-1);
		expect(scopedAgain?.scope).toBe("window");
		expect(harness.captures.requests.at(-1)?.args).toMatchObject({
			scope: "window",
			windowId: 1,
		});
		expect(rowWindowLabels()).toEqual([]);
	});
});
