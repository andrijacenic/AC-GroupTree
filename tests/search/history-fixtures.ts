import { createInitialState } from "@/core/persistence";
import type { PublicState } from "@/shared/messages";
import { emptyTree } from "../core/helpers";
import {
	mountSearch,
	type SearchHarness,
	tabSearchFixture,
} from "../review/search-harness";

export function historyPublicState(
	enabled: boolean,
	isPrivate = false,
): PublicState {
	const state = createInitialState();
	state.settings = {
		...state.settings,
		search: {
			...state.settings.search,
			showSearchHistory: enabled,
		},
	};
	if (isPrivate) {
		state.windows.w1 = { ...emptyTree("w1", 1), isPrivate: true };
	}
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

export async function mountHistorySearch(
	enabled: boolean,
	isPrivate = false,
): Promise<SearchHarness> {
	const fixture = tabSearchFixture();
	const publicState = historyPublicState(enabled, isPrivate);
	return mountSearch({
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
}
