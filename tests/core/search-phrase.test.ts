import { describe, expect, it } from "vitest";
import { createInitialState } from "@/core/persistence";
import { searchState } from "@/core/search";
import type { AppState } from "@/core/types";
import { emptyTree, withTab } from "./helpers";

function phraseFixture(): AppState {
	const t1 = withTab(emptyTree("w1", 1), {
		id: "t1",
		tabId: 1,
		title: "Alpha Beta Guide",
		url: "https://guide.test/start",
	});
	const t2 = withTab(t1.tree, {
		id: "t2",
		tabId: 2,
		title: "Alpha long Beta",
		url: "https://split.test/alpha/long/beta",
	});
	const t3 = withTab(t2.tree, {
		id: "t3",
		tabId: 3,
		title: "Unrelated",
		url: "https://beta.test/alpha/beta",
	});
	const state = createInitialState();
	state.windows.w1 = t3.tree;
	return state;
}

function ids(query: string): string[] {
	return searchState(phraseFixture(), query, {
		windowKey: "w1",
		scope: "window",
		activeTabId: null,
	}).map((result) => result.doc.id);
}

describe("quoted phrase search", () => {
	it("matches a contiguous title phrase", () => {
		expect(ids('"alpha beta"')).toEqual(["t1"]);
	});

	it("does not match the same words when they are not contiguous", () => {
		const matches = ids('"alpha beta"');
		expect(matches).not.toContain("t2");
		expect(matches).not.toContain("t3");
	});

	it("matches a contiguous URL substring", () => {
		expect(ids('"beta.test"')).toEqual(["t3"]);
	});

	it("keeps unquoted tokens combined with AND", () => {
		const matches = ids("alpha beta");
		expect(matches).toEqual(expect.arrayContaining(["t1", "t2"]));
	});

	it("keeps filters applied to phrase matches", () => {
		expect(ids('"alpha beta" site:guide.test')).toEqual(["t1"]);
		expect(ids('"alpha beta" is:group')).toEqual([]);
	});
});
