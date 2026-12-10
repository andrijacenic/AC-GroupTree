import { describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import type { PublicState } from "@/shared/messages";
import { emptyTree } from "../core/helpers";
import { mountSearch, tabSearchFixture } from "../review/search-harness";

function stateWithFavicons(showFavicons: boolean): PublicState {
	const state = createInitialState();
	state.settings = {
		...state.settings,
		appearance: { ...state.settings.appearance, showFavicons },
	};
	state.windows.w1 = emptyTree("w1", 1);
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

describe("quick search favicons", () => {
	it("renders no-referrer remote favicons, then swaps to page icons when disabled", async () => {
		const fixture = tabSearchFixture();
		let publicState = stateWithFavicons(true);
		const harness = await mountSearch({
			getCurrent: async () => ({ id: 1 }),
			resultsFor: fixture.resultsFor,
			requestSearch: (query) => ({
				ok: true,
				data: {
					results: fixture.resultsFor(query),
					scope: "all-windows",
				},
				publicState,
			}),
		});
		await harness.waitForRows(3);

		const image = document.querySelector<HTMLImageElement>(".qs-favicon");
		expect(image?.getAttribute("src")).toBe(
			"https://alpha.example/favicon.ico",
		);
		expect(image?.getAttribute("referrerpolicy")).toBe("no-referrer");

		publicState = stateWithFavicons(false);
		harness.emitState(publicState);

		await vi.waitFor(() =>
			expect(
				document.querySelectorAll(".qs-favicon-fallback"),
			).toHaveLength(3),
		);
		expect(document.querySelector(".qs-favicon")).toBeNull();
	});
});
