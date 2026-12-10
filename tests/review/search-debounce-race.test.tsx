import { describe, expect, it, vi } from "vitest";
import type { SearchResult } from "@/core/types";
import { mountSearch, tabSearchFixture } from "./search-harness";

function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((innerResolve) => {
		resolve = innerResolve;
	});
	return { promise, resolve };
}

function response(results: SearchResult[], scope = "all-windows") {
	return { ok: true, data: { results, scope } };
}

describe("ME-8 late search responses", () => {
	it("ignores a late response for an older query and activates the current result", async () => {
		const fixture = tabSearchFixture();
		const alpha = deferred<unknown>();
		const beta = deferred<unknown>();
		const harness = await mountSearch({
			resultsFor: fixture.resultsFor,
			requestSearch(query) {
				if (query === "alpha") return alpha.promise;
				if (query === "beta") return beta.promise;
				return response(fixture.resultsFor(query));
			},
		});
		await harness.waitForRows(3);

		harness.setQuery("alpha");
		await vi.waitFor(() => {
			expect(
				harness.sent.some(
					(command) =>
						command.command === "search" &&
						command.args.query === "alpha",
				),
			).toBe(true);
		});
		harness.setQuery("beta");
		await vi.waitFor(() => {
			expect(
				harness.sent.some(
					(command) =>
						command.command === "search" &&
						command.args.query === "beta",
				),
			).toBe(true);
		});

		beta.resolve(response(fixture.resultsFor("beta")));
		await harness.waitForRows(1);
		expect(harness.rowTitles()).toEqual(["Beta"]);

		alpha.resolve(response(fixture.resultsFor("alpha"), "window"));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(harness.rowTitles()).toEqual(["Beta"]);

		harness.press("Enter");
		await vi.waitFor(() => {
			expect(
				harness.sent.filter(
					(command) => command.command === "tab:activate",
				),
			).toHaveLength(1);
		});
		const activation = harness.sent.find(
			(command) => command.command === "tab:activate",
		);
		expect(activation?.args.tabId).toBe(2);
	});
});
