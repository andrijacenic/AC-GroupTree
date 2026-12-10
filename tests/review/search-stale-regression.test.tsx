import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import { searchState } from "@/core/search";
import { emptyTree, withTab } from "../core/helpers";

describe("issue #6 stale search regressions", () => {
	it("ME-9: search results refresh when the search page regains focus", async () => {
		let tree = withTab(emptyTree("w1", 1), {
			id: "t1",
			tabId: 1,
			title: "Alpha",
			url: "https://alpha.example/",
		}).tree;
		tree = withTab(tree, {
			id: "t2",
			tabId: 2,
			title: "Beta",
			url: "https://beta.example/",
		}).tree;
		const state = createInitialState();
		state.windows.w1 = tree;
		let results = searchState(state, "is:tab", { scope: "all-windows" });

		Object.assign(globalThis, {
			browser: {
				runtime: {
					sendMessage: async (message: {
						type?: string;
						command?: string;
					}) => {
						if (message?.type !== "acgrouptree:command")
							return undefined;
						if (message.command === "search") {
							return {
								ok: true,
								data: { results, scope: "all-windows" },
							};
						}
						return { ok: true };
					},
					onMessage: {
						addListener: () => undefined,
						removeListener: () => undefined,
					},
				},
				windows: {
					getCurrent: async () => ({ id: 1 }),
				},
			},
		});
		document.body.innerHTML = '<div id="root"></div>';
		await import("@/search");

		await vi.waitFor(() => {
			expect(document.querySelectorAll(".qs-row")).toHaveLength(2);
		});

		results = [];
		window.dispatchEvent(new Event("focus"));

		await vi.waitFor(() => {
			expect(document.querySelectorAll(".qs-row")).toHaveLength(0);
		});
	});
});
