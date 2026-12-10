import { createInitialState } from "@/core/persistence";
import type { PublicState } from "@/shared/messages";
import {
	mountSearch,
	type SearchHarness,
	tabSearchFixture,
} from "../review/search-harness";

export function historyPublicState(enabled: boolean): PublicState {
	const state = createInitialState();
	state.settings = {
		...state.settings,
		search: {
			...state.settings.search,
			showSearchHistory: enabled,
		},
	};
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: 1,
	};
}

export async function mountHistorySearch(
	enabled: boolean,
): Promise<SearchHarness> {
	const fixture = tabSearchFixture();
	const publicState = historyPublicState(enabled);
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
