import { describe, expect, it } from "vitest";
import {
	createInitialState,
	deserializeState,
	serializeState,
} from "@/core/persistence";
import {
	addTagToNode,
	getEffectiveTagsForNode,
	getUrlTagsForTree,
} from "@/core/tags";
import { createWindowTree } from "@/core/tree";
import type { AppState } from "@/core/types";
import { emptyTree, withTab } from "./helpers";

const NORMAL_URL = "https://normal.example.com/page";
const PRIVATE_URL = "https://private.example.com/secret";

function stateWithPrivateAndNormalTags(): AppState {
	let normal = withTab(emptyTree("w1", 1), {
		id: "t-normal",
		tabId: 1,
		title: "Normal",
		url: NORMAL_URL,
	}).tree;
	normal = withTab(normal, {
		id: "t-normal-direct",
		tabId: 2,
		title: "Normal direct",
		url: "https://normal.example.com/other",
	}).tree;

	let privateTree = withTab(createWindowTree("private-9", 9, true), {
		id: "t-private",
		tabId: 9,
		title: "Private",
		url: PRIVATE_URL,
	}).tree;
	privateTree = withTab(privateTree, {
		id: "t-private-direct",
		tabId: 10,
		title: "Private direct",
		url: "https://private.example.com/other",
	}).tree;

	const state: AppState = createInitialState();
	state.windows = { w1: normal, "private-9": privateTree };

	let next = addTagToNode(state, "w1", "t-normal", "normal-url", "url");
	next = addTagToNode(next, "w1", "t-normal-direct", "normal-direct");
	next = addTagToNode(next, "private-9", "t-private", "private-url", "url");
	next = addTagToNode(
		next,
		"private-9",
		"t-private-direct",
		"private-direct",
	);
	return next;
}

describe("private tag persistence", () => {
	it("keeps private URL and tab tags out of serialized state", () => {
		const state = stateWithPrivateAndNormalTags();
		const serialized = serializeState(state);
		const payload = JSON.parse(serialized) as AppState;

		expect(payload.windows.w1).toBeDefined();
		expect(payload.windows["private-9"]).toBeUndefined();
		expect(payload.urlTags[NORMAL_URL]?.tags).toEqual(["normal-url"]);
		expect(payload.urlTags[PRIVATE_URL]).toBeUndefined();
		expect(serialized).not.toContain("private.example.com");
		expect(serialized).not.toContain("private-url");
		expect(serialized).not.toContain("private-direct");
		expect(payload.tagRegistry["private-url"]).toBeUndefined();
		expect(payload.tagRegistry["private-direct"]).toBeUndefined();
		expect(payload.tagRegistry["normal-url"]).toBeDefined();
		expect(payload.tagRegistry["normal-direct"]).toBeDefined();
	});

	it("keeps private lookup working in memory without registering the tags", () => {
		const state = stateWithPrivateAndNormalTags();
		const privateTree = state.windows["private-9"];

		expect(getUrlTagsForTree(state, privateTree, PRIVATE_URL)).toEqual([
			"private-url",
		]);
		expect(
			getEffectiveTagsForNode(state, privateTree, "t-private").all,
		).toEqual(["private-url"]);
		expect(
			getEffectiveTagsForNode(state, privateTree, "t-private-direct").all,
		).toEqual(["private-direct"]);
		expect(state.urlTags[PRIVATE_URL]).toBeUndefined();
		expect(state.urlTags[NORMAL_URL]?.tags).toEqual(["normal-url"]);
		expect(state.tagRegistry["private-url"]).toBeUndefined();
		expect(state.tagRegistry["private-direct"]).toBeUndefined();
	});

	it("round-trips normal URL tags through serialize and deserialize", () => {
		const state = stateWithPrivateAndNormalTags();
		const loaded = deserializeState(serializeState(state));

		expect(loaded.windows.w1).toBeDefined();
		expect(loaded.windows["private-9"]).toBeUndefined();
		expect(
			getUrlTagsForTree(loaded, loaded.windows.w1, NORMAL_URL),
		).toEqual(["normal-url"]);
		expect(loaded.urlTags[PRIVATE_URL]).toBeUndefined();
		expect(loaded.tagRegistry["normal-url"]).toBeDefined();
		expect(loaded.tagRegistry["private-url"]).toBeUndefined();
	});
});
