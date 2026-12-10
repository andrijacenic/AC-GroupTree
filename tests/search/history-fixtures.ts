import { createInitialState } from "@/core/persistence";
import type { PublicState } from "@/shared/messages";
import { emptyTree } from "../core/helpers";
import {
	mountSearch,
	type SearchHarness,
	tabSearchFixture,
} from "../review/search-harness";

export interface HistoryStateOptions {
	omitWindowTree?: boolean;
	getCurrent?: () => Promise<{ id: number }>;
}

export interface HistoryHarness extends SearchHarness {
	setPublicState(state: PublicState): void;
}

export function historyPublicState(
	enabled: boolean,
	isPrivate = false,
	options: HistoryStateOptions = {},
): PublicState {
	const state = createInitialState();
	state.settings = {
		...state.settings,
		search: {
			...state.settings.search,
			showSearchHistory: enabled,
		},
	};
	if (!options.omitWindowTree) {
		state.windows.w1 = { ...emptyTree("w1", 1), isPrivate };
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
	options: HistoryStateOptions = {},
): Promise<HistoryHarness> {
	const fixture = tabSearchFixture();
	let publicState = historyPublicState(enabled, isPrivate, options);
	const harness = await mountSearch({
		getCurrent: options.getCurrent,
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
	return {
		...harness,
		setPublicState(next) {
			publicState = next;
		},
	};
}
