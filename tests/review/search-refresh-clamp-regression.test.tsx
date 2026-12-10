import { describe, expect, it } from "vitest";
import { createInitialState } from "@/core/persistence";
import { searchState } from "@/core/search";
import { deleteNode } from "@/core/tree";
import type { SearchResult } from "@/core/types";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";
import { mountSearch } from "./search-harness";

function selectedIndex(): string | null {
	return (
		document
			.querySelector(".qs-selected")
			?.getAttribute("data-result-index") ?? null
	);
}

function matchesFor(state: PublicState): SearchResult[] {
	return searchState(state.state, "alp", { scope: "all-windows" });
}

function countKind(results: SearchResult[], kind: "tab" | "group"): number {
	return results.filter((result) => result.doc.kind === kind).length;
}

describe("L-7 selection clamp against rendered results", () => {
	it("keeps the selection on a rendered row when group matches stay", async () => {
		let tree = withGroup(emptyTree("w1", 1), {
			id: "g1",
			title: "Alpha Group",
		}).tree;
		tree = withGroup(tree, { id: "g2", title: "Alpine Group" }).tree;
		tree = withTab(tree, {
			id: "t1",
			tabId: 1,
			title: "Alpha",
			parentId: "g1",
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			title: "Alpine",
			parentId: "g2",
		}).tree;
		const state: PublicState = {
			state: { ...createInitialState(), windows: { w1: tree } },
			windowKey: "w1",
			windowId: 1,
			activeTabId: 1,
		};
		let matches = matchesFor(state);
		expect(countKind(matches, "tab")).toBe(2);
		expect(countKind(matches, "group")).toBe(2);

		const harness = await mountSearch({ resultsFor: () => matches });
		await harness.waitForRows(4);
		harness.press("ArrowDown");
		expect(selectedIndex()).toBe("1");

		const nextTree = deleteNode(tree, "t2");
		const nextState: PublicState = {
			...state,
			state: { ...state.state, windows: { w1: nextTree } },
		};
		matches = matchesFor(nextState);
		expect(countKind(matches, "tab")).toBe(1);
		expect(countKind(matches, "group")).toBe(2);

		harness.emitState(nextState);
		await harness.waitForRows(3);
		expect(selectedIndex()).toBe("1");
	});
});
