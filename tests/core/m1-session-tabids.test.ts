import { describe, expect, it } from "vitest";
import { DEFAULT_RECONCILE_OPTIONS, reconcileTree } from "@/core/native";
import {
	createInitialState,
	deserializeState,
	serializeState,
} from "@/core/persistence";
import { findTabByTabId } from "@/core/tree";
import type { WindowTree } from "@/core/types";
import { nativeTab, snapshot, withGroup, withTab } from "./helpers";

const PREVIOUS_SESSION = "session-previous";
const CURRENT_SESSION = "session-current";

function persistedTree(tab: {
	id: string;
	tabId: number;
	title: string;
	url: string;
	tags: string[];
}): WindowTree {
	const grouped = withGroup(emptyTreeWithSession(), {
		id: "g1",
		title: "Work",
	});
	const created = withTab(grouped.tree, {
		...tab,
		parentId: "g1",
	});
	const reloaded = deserializeState(
		serializeState({
			...createInitialState(),
			windows: { w1: created.tree },
		}),
	).windows.w1;
	if (!reloaded) throw new Error("persisted window is missing");
	return reloaded;
}

function emptyTreeWithSession(): WindowTree {
	return {
		windowKey: "w1",
		windowId: 1,
		isPrivate: false,
		sessionId: PREVIOUS_SESSION,
		root: [],
		nodes: {},
		nativeGroupMap: {},
		revision: 0,
	};
}

function currentOptions() {
	return { ...DEFAULT_RECONCILE_OPTIONS, sessionId: CURRENT_SESSION };
}

describe("numeric tabId matching across browser sessions", () => {
	it("does not give a previous-session node to a reused tabId with no stable identity", () => {
		const tree = persistedTree({
			id: "t-old",
			tabId: 5,
			title: "Docs",
			url: "https://docs.example/secret",
			tags: ["private-ish"],
		});
		expect(tree.sessionId).toBe(PREVIOUS_SESSION);

		const result = reconcileTree(
			tree,
			snapshot([
				nativeTab(5, {
					title: "Mail",
					url: "https://mail.example/inbox",
				}),
			]),
			currentOptions(),
		);

		expect(result.tree.nodes["t-old"]).toBeUndefined();
		const reused = findTabByTabId(result.tree, 5);
		expect(reused?.id).not.toBe("t-old");
		expect(reused?.title).toBe("Mail");
		expect(reused?.tags).toEqual([]);
		expect(reused?.parentId).toBeNull();
	});

	it("matches a previous-session node by stable identity", () => {
		const tree = persistedTree({
			id: "t-stable",
			tabId: 5,
			title: "Docs",
			url: "https://docs.example/page",
			tags: ["work"],
		});

		const result = reconcileTree(
			tree,
			snapshot([
				nativeTab(9, {
					stableId: "t-stable",
					title: "Docs renamed",
					url: "https://docs.example/page",
				}),
			]),
			currentOptions(),
		);

		const matched = findTabByTabId(result.tree, 9);
		expect(matched?.id).toBe("t-stable");
		expect(matched?.tags).toEqual(["work"]);
		expect(matched?.parentId).toBe("g1");
		expect(result.tree.nodes["t-stable"]).toBeDefined();
	});

	it("matches a previous-session node by URL and title fingerprint", () => {
		const tree = persistedTree({
			id: "t-fingerprint",
			tabId: 5,
			title: "Docs",
			url: "https://docs.example/page",
			tags: ["work"],
		});

		const result = reconcileTree(
			tree,
			snapshot([
				nativeTab(9, {
					title: "Docs",
					url: "https://docs.example/page",
				}),
			]),
			currentOptions(),
		);

		const matched = findTabByTabId(result.tree, 9);
		expect(matched?.id).toBe("t-fingerprint");
		expect(matched?.tags).toEqual(["work"]);
		expect(matched?.parentId).toBe("g1");
	});

	it("still matches numeric tabIds within the same session", () => {
		const tree = persistedTree({
			id: "t-session",
			tabId: 5,
			title: "Docs",
			url: "https://docs.example/page",
			tags: ["work"],
		});
		tree.sessionId = CURRENT_SESSION;

		const result = reconcileTree(
			tree,
			snapshot([
				nativeTab(5, {
					title: "Docs updated",
					url: "https://docs.example/other",
				}),
			]),
			currentOptions(),
		);

		const matched = findTabByTabId(result.tree, 5);
		expect(matched?.id).toBe("t-session");
		expect(matched?.tags).toEqual(["work"]);
		expect(matched?.title).toBe("Docs updated");
	});
});
