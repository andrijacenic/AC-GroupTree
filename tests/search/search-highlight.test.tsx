import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import { searchState } from "@/core/search";
import { emptyTree, withGroup, withTab } from "../core/helpers";
import { mountSearch, type SearchHarness } from "../review/search-harness";

let harness: SearchHarness | null = null;

afterEach(() => {
	harness = null;
	Reflect.deleteProperty(globalThis, "browser");
});

function highlightFixture() {
	let tree = emptyTree("w1", 1);
	tree = withGroup(tree, { id: "g1", title: "Research" }).tree;
	tree = withTab(tree, {
		id: "t1",
		tabId: 1,
		title: "Research Alpha Beta Guide",
		url: "https://alpha.example/",
		parentId: "g1",
	}).tree;
	tree = withTab(tree, {
		id: "t2",
		tabId: 2,
		title: "Alpha Notes",
		url: "https://notes.example/",
		tags: ["alpha"],
	}).tree;
	const state = createInitialState();
	state.windows.w1 = tree;
	return {
		resultsFor: (query: string) =>
			searchState(state, query, { scope: "all-windows" }),
	};
}

function marks(): string[] {
	return [
		...document.querySelectorAll<HTMLElement>(
			".qs-row-title .qs-highlight",
		),
	].map((mark) => mark.textContent ?? "");
}

function titleText(): string {
	return document.querySelector(".qs-row-title")?.textContent ?? "";
}

describe("P-2 quick search highlighting", () => {
	it("marks free text, quoted phrases, and tag/group terms in titles", async () => {
		const fixture = highlightFixture();
		harness = await mountSearch({ resultsFor: fixture.resultsFor });
		await harness.waitForRows(2);

		harness.setQuery("beta");
		await vi.waitFor(() =>
			expect(harness?.rowTitles()).toEqual(["Research Alpha Beta Guide"]),
		);
		expect(marks()).toEqual(["Beta"]);
		expect(titleText()).toBe("Research Alpha Beta Guide");

		harness.setQuery('"alpha beta"');
		await vi.waitFor(() => expect(marks()).toEqual(["Alpha Beta"]));
		expect(titleText()).toBe("Research Alpha Beta Guide");

		harness.setQuery("@alpha");
		await vi.waitFor(() => expect(marks()).toEqual(["Alpha"]));
		expect(titleText()).toBe("Alpha Notes");

		harness.setQuery("group:research is:tab");
		await vi.waitFor(() => expect(marks()).toEqual(["Research"]));
		expect(titleText()).toBe("Research Alpha Beta Guide");
	});
});
