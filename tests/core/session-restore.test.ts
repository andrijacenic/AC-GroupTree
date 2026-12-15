import { describe, expect, it } from "vitest";
import { matchSessionRestore } from "@/core/session-restore";
import type { WindowTree } from "@/core/types";
import { emptyTree, withGroup, withTab } from "./helpers";

function docsTree(windowKey = "w1", windowId = 1): WindowTree {
	let tree = emptyTree(windowKey, windowId);
	const grouped = withGroup(tree, { id: "g1", title: "Work" });
	tree = grouped.tree;
	const first = withTab(tree, {
		id: "t1",
		tabId: 10,
		title: "Docs",
		url: "https://docs.example/guide",
		parentId: "g1",
	});
	tree = first.tree;
	tree = withTab(tree, {
		id: "t2",
		tabId: 11,
		title: "Mail",
		url: "https://mail.example/inbox",
	}).tree;
	return tree;
}

describe("matchSessionRestore", () => {
	it("matches a live window and its tabs to the persisted tree", () => {
		const result = matchSessionRestore({ w1: docsTree() }, [
			{
				id: 7,
				tabs: [
					{
						id: 101,
						index: 0,
						url: "https://docs.example/guide",
						title: "Docs",
						pinned: false,
					},
					{
						id: 102,
						index: 1,
						url: "https://mail.example/inbox",
						title: "Mail",
						pinned: false,
					},
				],
			},
		]);

		expect(result.windowMatches).toEqual([
			{ windowId: 7, windowKey: "w1" },
		]);
		expect(result.tabMatches).toEqual([
			{ tabId: 101, nodeId: "t1" },
			{ tabId: 102, nodeId: "t2" },
		]);
	});

	it("still matches after a tab title or URL hash changes", () => {
		const result = matchSessionRestore({ w1: docsTree() }, [
			{
				id: 7,
				tabs: [
					{
						id: 101,
						index: 0,
						url: "https://docs.example/guide#install",
						title: "Docs updated",
						pinned: false,
					},
					{
						id: 102,
						index: 1,
						url: "https://mail.example/inbox",
						title: "Mail",
						pinned: false,
					},
				],
			},
		]);

		expect(result.windowMatches).toEqual([
			{ windowId: 7, windowKey: "w1" },
		]);
		expect(result.tabMatches).toContainEqual({
			tabId: 101,
			nodeId: "t1",
		});
	});

	it("skips unrelated windows below the match threshold", () => {
		const result = matchSessionRestore({ w1: docsTree() }, [
			{
				id: 7,
				tabs: [
					{
						id: 201,
						index: 0,
						url: "https://unrelated.example/",
						title: "Unrelated",
						pinned: false,
					},
				],
			},
		]);

		expect(result.windowMatches).toEqual([]);
		expect(result.tabMatches).toEqual([]);
	});

	it("skips ambiguous matches when two persisted windows score equally", () => {
		const result = matchSessionRestore(
			{ w1: docsTree("w1", 1), w2: docsTree("w2", 2) },
			[
				{
					id: 7,
					tabs: [
						{
							id: 101,
							index: 0,
							url: "https://docs.example/guide",
							title: "Docs",
							pinned: false,
						},
						{
							id: 102,
							index: 1,
							url: "https://mail.example/inbox",
							title: "Mail",
							pinned: false,
						},
					],
				},
			],
		);

		expect(result.windowMatches).toEqual([]);
		expect(result.tabMatches).toEqual([]);
	});

	it("never matches private trees", () => {
		const privateTree: WindowTree = {
			...docsTree("private-1", 1),
			isPrivate: true,
		};
		const result = matchSessionRestore({ "private-1": privateTree }, [
			{
				id: 7,
				tabs: [
					{
						id: 101,
						index: 0,
						url: "https://docs.example/guide",
						title: "Docs",
						pinned: false,
					},
				],
			},
		]);

		expect(result.windowMatches).toEqual([]);
		expect(result.tabMatches).toEqual([]);
	});
});
