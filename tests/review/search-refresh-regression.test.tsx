import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import { searchState } from "@/core/search";
import { deleteNode } from "@/core/tree";
import type { SearchResult, WindowTree } from "@/core/types";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withTab } from "../core/helpers";
import { mountSearch } from "./search-harness";

interface TabSpec {
	id: string;
	tabId: number;
	title: string;
	url?: string;
}

function tabTree(
	windowKey: string,
	windowId: number,
	tabs: TabSpec[],
): WindowTree {
	let tree = emptyTree(windowKey, windowId);
	for (const tab of tabs) {
		tree = withTab(tree, {
			id: tab.id,
			tabId: tab.tabId,
			title: tab.title,
			url: tab.url ?? `https://${tab.id}.example/`,
		}).tree;
	}
	return tree;
}

function publicState(
	windows: Record<string, WindowTree>,
	windowKey = "w1",
	windowId = 1,
): PublicState {
	const state = createInitialState();
	state.windows = windows;
	return { state, windowKey, windowId, activeTabId: 1 };
}

function tabResults(state: PublicState, query: string): SearchResult[] {
	return searchState(state.state, query, { scope: "all-windows" }).filter(
		(result) =>
			result.doc.kind === "tab" &&
			!result.doc.url.includes("/search.html"),
	);
}

function renameTab(
	tree: WindowTree,
	nodeId: string,
	title: string,
): WindowTree {
	const node = tree.nodes[nodeId];
	if (!node || node.kind !== "tab") throw new Error("missing tab");
	return {
		...tree,
		nodes: { ...tree.nodes, [nodeId]: { ...node, title } },
	};
}

describe("ME-9 search result refresh", () => {
	it("refreshes results while preserving query, selection, and debounce state", async () => {
		let tree = tabTree("w1", 1, [
			{ id: "t1", tabId: 1, title: "Alpha" },
			{ id: "t2", tabId: 2, title: "Albatross" },
			{ id: "t3", tabId: 3, title: "Almanac" },
			{
				id: "t4",
				tabId: 4,
				title: "Search",
				url: "moz-extension://test/search.html",
			},
		]);
		let state = publicState({ w1: tree });
		const harness = await mountSearch({
			resultsFor: (query) => tabResults(state, query),
		});
		await harness.waitForRows(3);
		expect(harness.rowTitles()).not.toContain("Search");

		harness.setQuery("al");
		await harness.waitForRows(3);
		harness.press("ArrowDown");
		expect(
			document
				.querySelector(".qs-selected")
				?.getAttribute("data-result-index"),
		).toBe("1");

		tree = withTab(tree, {
			id: "t5",
			tabId: 5,
			title: "Alpine",
			url: "https://alpine.example/",
		}).tree;
		state = publicState({ w1: tree });
		harness.emitState(state);
		await harness.waitForRows(4);
		expect(harness.input.value).toBe("al");
		expect(
			document
				.querySelector(".qs-selected")
				?.getAttribute("data-result-index"),
		).toBe("1");
		expect(harness.rowTitles()).not.toContain("Search");

		tree = deleteNode(tree, "t2");
		state = publicState({ w1: tree });
		harness.emitState(state);
		await harness.waitForRows(3);
		expect(harness.input.value).toBe("al");
		expect(
			document
				.querySelector(".qs-selected")
				?.getAttribute("data-result-index"),
		).toBe("1");

		tree = renameTab(tree, "t1", "Alpha Updated");
		state = publicState({ w1: tree });
		harness.emitState(state);
		await vi.waitFor(() => {
			expect(harness.rowTitles()).toContain("Alpha Updated");
		});

		tree = deleteNode(tree, "t3");
		state = publicState({
			w1: tree,
			w2: tabTree("w2", 2, [
				{ id: "t3", tabId: 3, title: "Moved Almanac" },
			]),
		});
		harness.emitState(state);
		await vi.waitFor(() => {
			expect(harness.rowTitles()).toContain("Moved Almanac");
		});

		const beforeForeign = harness.rowTitles();
		const searchesBeforeForeign = harness.sent.filter(
			(command) => command.command === "search",
		).length;
		harness.emitState(
			publicState(
				{
					w1: tree,
					w2: tabTree("w2", 2, [
						{ id: "t3", tabId: 3, title: "Moved Almanac" },
						{ id: "t6", tabId: 6, title: "Other window" },
					]),
				},
				"w2",
				2,
			),
		);
		await new Promise((resolve) => setTimeout(resolve, 30));
		expect(harness.rowTitles()).toEqual(beforeForeign);
		expect(
			harness.sent.filter((command) => command.command === "search")
				.length,
		).toBe(searchesBeforeForeign);

		harness.setQuery("alp");
		tree = renameTab(tree, "t5", "Alpine Updated");
		state = publicState({ w1: tree });
		harness.emitState(state);
		await vi.waitFor(() => {
			expect(harness.rowTitles()).toContain("Alpine Updated");
			expect(harness.rowTitles()).not.toContain("Other window");
		});
		expect(harness.input.value).toBe("alp");
		expect(
			harness.sent.filter(
				(command) =>
					command.command === "search" &&
					command.args.query === "alp",
			),
		).toHaveLength(1);
	});
});
