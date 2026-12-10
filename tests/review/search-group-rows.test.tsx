import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import { searchState } from "@/core/search";
import { emptyTree, withGroup, withTab } from "../core/helpers";
import { mountSearch, type SearchHarness } from "./search-harness";

let harness: SearchHarness | null = null;

afterEach(() => {
	harness = null;
	Reflect.deleteProperty(globalThis, "browser");
});

function groupFixture() {
	let tree = emptyTree("w1", 1);
	tree = withGroup(tree, { id: "g1", title: "Research" }).tree;
	tree = withGroup(tree, { id: "g2", title: "Archive" }).tree;
	tree = withTab(tree, {
		id: "t1",
		tabId: 1,
		title: "Alpha",
		url: "https://alpha.test/",
		parentId: "g1",
	}).tree;
	tree = withTab(tree, {
		id: "t2",
		tabId: 2,
		title: "Beta",
		url: "https://beta.test/",
		parentId: "g1",
	}).tree;
	tree = withTab(tree, {
		id: "t3",
		tabId: 3,
		title: "Gamma",
		url: "https://gamma.test/",
		parentId: "g2",
	}).tree;
	const state = createInitialState();
	state.windows.w1 = tree;
	return {
		state,
		resultsFor: (query: string) =>
			searchState(state, query, { scope: "all-windows" }),
	};
}

describe("P-1 quick search group rows", () => {
	it("renders is:group rows with icons and counts and clamps selection", async () => {
		const fixture = groupFixture();
		harness = await mountSearch({ resultsFor: fixture.resultsFor });
		harness.setQuery("is:group");

		await vi.waitFor(() =>
			expect(document.querySelectorAll(".qs-row-group")).toHaveLength(2),
		);

		expect(harness.rowTitles()).toEqual(["Archive", "Research"]);
		const counts = [...document.querySelectorAll(".qs-row-count")].map(
			(element) => element.textContent?.trim(),
		);
		expect(counts).toEqual(["1 tab", "2 tabs"]);
		expect(document.querySelectorAll(".qs-group-icon svg")).toHaveLength(2);

		const rows = () => [
			...document.querySelectorAll<HTMLButtonElement>(".qs-row"),
		];
		await vi.waitFor(() =>
			expect(harness?.input.getAttribute("aria-activedescendant")).toBe(
				rows()[0]?.id,
			),
		);

		harness.press("ArrowDown");
		expect(rows()[1]?.classList.contains("qs-selected")).toBe(true);
		expect(harness.input.getAttribute("aria-activedescendant")).toBe(
			rows()[1]?.id,
		);

		harness.press("ArrowDown");
		expect(rows()[1]?.classList.contains("qs-selected")).toBe(true);
		expect(harness.input.getAttribute("aria-activedescendant")).toBe(
			rows()[1]?.id,
		);

		harness.press("ArrowUp");
		expect(rows()[0]?.classList.contains("qs-selected")).toBe(true);
	});
});
