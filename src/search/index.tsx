import {
	For,
	Show,
	createEffect,
	createMemo,
	createSignal,
	onCleanup,
	onMount,
} from "solid-js";
import { render } from "solid-js/web";
import { tagColor } from "@/core/tags";
import { t } from "@/shared/i18n";
import type { SearchResult } from "@/core/types";
import { createApi } from "@/sidebar/api";
import {
	CloseIcon,
	FolderIcon,
	PageIcon,
	SearchIcon,
} from "@/sidebar/components/Icons";
import { applyDocumentTheme, clearDocumentTheme } from "@/sidebar/theme";
import type { PublicState, SearchCommandResult } from "@/shared/messages";
import {
	clearSearchHistory,
	loadSearchHistory,
	recordSearchHistory,
	saveSearchHistory,
} from "./history";
import { highlightSegments, highlightTermsForQuery } from "./highlight";
import "../sidebar/styles/sidebar.css";
import "./styles.css";

const api = createApi();
document.title = t("pageSearchTitle");

function isRenderedResult(result: SearchResult): boolean {
	if (result.doc.kind === "group") return true;
	return result.doc.kind === "tab" && result.doc.tabId !== null;
}

function optionId(result: SearchResult): string {
	return `qs-option-${result.doc.kind}-${result.doc.id}`;
}

function groupCountLabel(result: SearchResult): string {
	const count = result.doc.descendantCount ?? 0;
	return count === 1
		? t("searchGroupCountOne")
		: t("searchGroupCountMany", [String(count)]);
}

function resultLabel(result: SearchResult): string {
	return result.doc.title || result.doc.url || t("searchUntitled");
}

function resultMeta(result: SearchResult): string {
	const doc = result.doc;
	const location = doc.groupPath || doc.host || doc.url;
	return [location, doc.active ? t("searchCurrentTab") : null]
		.filter((part): part is string => Boolean(part))
		.join(" · ");
}

function windowLabel(
	result: SearchResult,
	scope: "window" | "all-windows",
	boundWindowKey: string | null,
): string | null {
	if (scope !== "all-windows") return null;
	const key = result.doc.windowKey;
	if (boundWindowKey !== null && key === boundWindowKey) {
		return t("searchWindowThis");
	}
	if (key.startsWith("private-")) return t("searchWindowPrivate");
	return t("searchWindowOther", [key.slice(-4)]);
}

function normalizeQuery(value: string): string {
	return value.trim() || "is:tab";
}

function scopeLabel(scope: "window" | "all-windows"): string {
	return scope === "window"
		? t("searchPlaceholderWindow")
		: t("searchPlaceholderAll");
}

function ResultFavicon(props: { url: string; showFavicons: boolean }) {
	const [failed, setFailed] = createSignal(false);
	return (
		<Show
			when={props.showFavicons && props.url && !failed()}
			fallback={
				<span class="qs-favicon-fallback" aria-hidden="true">
					<PageIcon size={15} />
				</span>
			}
		>
			<img
				class="qs-favicon"
				src={props.url}
				alt=""
				loading="lazy"
				referrerpolicy="no-referrer"
				onError={() => setFailed(true)}
			/>
		</Show>
	);
}

function QuickSearch() {
	const [query, setQuery] = createSignal("");
	const [results, setResults] = createSignal<SearchResult[]>([]);
	const [selected, setSelected] = createSignal(0);
	const [loading, setLoading] = createSignal(false);
	const [settledQuery, setSettledQuery] = createSignal<string | null>(null);
	const [error, setError] = createSignal<string | null>(null);
	const [activating, setActivating] = createSignal(false);
	const [activeScope, setActiveScope] = createSignal<
		"window" | "all-windows"
	>("window");
	const [showSearchHistory, setShowSearchHistory] = createSignal(false);
	const [showFavicons, setShowFavicons] = createSignal(true);
	// Unknown privacy stays private until a confirmed own-window state says otherwise.
	const [privateWindow, setPrivateWindow] = createSignal(true);
	const [privacyConfirmed, setPrivacyConfirmed] = createSignal(false);
	const [history, setHistory] = createSignal<string[]>(loadSearchHistory());
	const highlightTerms = createMemo(() =>
		highlightTermsForQuery(settledQuery() ?? ""),
	);
	const [boundWindowKey, setBoundWindowKey] = createSignal<string | null>(
		null,
	);
	let input: HTMLInputElement | undefined;
	let searchTimer: number | undefined;
	let requestSequence = 0;
	let refreshPending = false;
	let boundWindowId: number | null = null;
	let stopStateSubscription: (() => void) | null = null;
	let composing = false;
	let scopeInitialized = false;

	const selectedResult = (): SearchResult | undefined =>
		results()[selected()];

	function selectedOptionId(): string | undefined {
		const result = selectedResult();
		return result ? optionId(result) : undefined;
	}

	function liveMessage(): string {
		if (loading()) return t("searchSearching");
		if (error()) return error() ?? "";
		if (results().length === 0) {
			return query().trim()
				? t("searchNoResults", [query().trim()])
				: t("searchNoOpenTabs");
		}
		const count = results().length;
		return count === 1
			? t("searchResultCountOne")
			: t("searchResultCountMany", [String(count)]);
	}

	function focusInput(): void {
		input?.focus();
		input?.select();
	}

	onMount(() => {
		focusInput();
		window.addEventListener("focus", handleWindowFocus);
		window.addEventListener("keydown", handleKeyDown);
		window.addEventListener("compositionstart", handleCompositionStart);
		window.addEventListener("compositionend", handleCompositionEnd);
		stopStateSubscription = api.subscribe(handlePublicState);
		void api.currentWindowId().then(async (windowId) => {
			if (windowId === null) return;
			boundWindowId = windowId;
			const outcome = await api.getState(windowId);
			if (
				outcome.ok &&
				outcome.publicState &&
				outcome.publicState.windowId === windowId
			) {
				applySearchTheme(outcome.publicState);
				applySettings(outcome.publicState);
				applyPrivacy(outcome.publicState);
			}
			void runSearch(query().trim(), { preserveSelection: true });
		});
	});

	onCleanup(() => {
		window.clearTimeout(searchTimer);
		window.removeEventListener("focus", handleWindowFocus);
		window.removeEventListener("keydown", handleKeyDown);
		window.removeEventListener("compositionstart", handleCompositionStart);
		window.removeEventListener("compositionend", handleCompositionEnd);
		stopStateSubscription?.();
		clearDocumentTheme();
	});

	createEffect(() => {
		const index = selected();
		if (results().length === 0) return;
		queueMicrotask(() => {
			document
				.querySelector<HTMLElement>(`[data-result-index="${index}"]`)
				?.scrollIntoView({ block: "nearest" });
		});
	});

	function applySettings(publicState: PublicState | undefined): void {
		if (!publicState) return;
		const nextShowSearchHistory =
			publicState.state.settings.search.showSearchHistory;
		if (showSearchHistory() && !nextShowSearchHistory) {
			clearSearchHistory();
			setHistory([]);
		}
		setShowSearchHistory(nextShowSearchHistory);
		setShowFavicons(publicState.state.settings.appearance.showFavicons);
		if (!scopeInitialized) {
			setActiveScope(publicState.state.settings.search.scope);
			scopeInitialized = true;
		}
	}

	function applyPrivacy(publicState: PublicState | undefined): void {
		if (!publicState) return;
		if (boundWindowId === null || publicState.windowId !== boundWindowId) {
			return;
		}
		const tree = publicState.state.windows[publicState.windowKey];
		setBoundWindowKey(publicState.windowKey);
		setPrivateWindow(tree?.isPrivate !== false);
		setPrivacyConfirmed(true);
	}

	function historyVisible(): boolean {
		return (
			!privateWindow() &&
			showSearchHistory() &&
			query().trim() === "" &&
			history().length > 0
		);
	}

	function rememberQuery(): void {
		if (!privacyConfirmed() || privateWindow() || !showSearchHistory()) {
			return;
		}
		const value = query().trim();
		if (!value) return;
		const next = recordSearchHistory(history(), value);
		setHistory(next);
		saveSearchHistory(next);
	}

	function selectHistoryEntry(value: string): void {
		scheduleSearch(value);
		focusInput();
	}

	function changeScope(scope: "window" | "all-windows"): void {
		if (activeScope() === scope) return;
		scopeInitialized = true;
		setActiveScope(scope);
		scheduleSearch(query());
		focusInput();
	}

	function scheduleSearch(value: string): void {
		setQuery(value);
		setSelected(0);
		setError(null);
		setResults([]);
		setSettledQuery(null);
		refreshPending = false;
		requestSequence += 1;
		window.clearTimeout(searchTimer);
		const trimmed = value.trim();
		setLoading(true);
		searchTimer = window.setTimeout(() => {
			searchTimer = undefined;
			void runSearch(trimmed);
		}, 70);
	}

	async function runSearch(
		text: string,
		options: { preserveSelection?: boolean } = {},
	): Promise<void> {
		if (boundWindowId === null) return;
		const preserveSelection = options.preserveSelection ?? false;
		const sequence = ++requestSequence;
		setLoading(true);
		const normalized = normalizeQuery(text);
		const outcome = await api.send<SearchCommandResult>("search", {
			query: normalized,
			scope: activeScope(),
			...(boundWindowId === null ? {} : { windowId: boundWindowId }),
		});
		if (sequence !== requestSequence) return;
		setLoading(false);
		if (!outcome.ok) {
			setError(outcome.error);
			setResults([]);
			setSettledQuery(null);
			refreshPending = false;
			return;
		}
		if (
			boundWindowId !== null &&
			outcome.publicState &&
			outcome.publicState.windowId !== boundWindowId
		) {
			setError(t("searchErrorDifferentWindow"));
			setResults([]);
			setSettledQuery(null);
			refreshPending = false;
			return;
		}
		applySettings(outcome.publicState);
		applyPrivacy(outcome.publicState);
		const data = outcome.data;
		if (!Array.isArray(data) && data?.scope) setActiveScope(data.scope);
		const matches = Array.isArray(data) ? data : (data?.results ?? []);
		const rendered = matches.filter(isRenderedResult);
		setError(null);
		setResults(rendered);
		if (preserveSelection) {
			setSelected((current) =>
				Math.min(current, Math.max(0, rendered.length - 1)),
			);
		} else {
			setSelected(0);
		}
		setSettledQuery(normalized);
		if (refreshPending) {
			refreshPending = false;
			void runSearch(query().trim(), { preserveSelection: true });
		}
	}

	function requestRefresh(): void {
		if (boundWindowId === null) return;
		if (searchTimer !== undefined) return;
		if (loading()) {
			refreshPending = true;
			return;
		}
		void runSearch(query().trim(), { preserveSelection: true });
	}

	function handleWindowFocus(): void {
		focusInput();
		requestRefresh();
	}

	function handleCompositionStart(): void {
		composing = true;
	}

	function handleCompositionEnd(): void {
		composing = false;
	}

	function handlePublicState(publicState: PublicState): void {
		applySearchTheme(publicState);
		if (boundWindowId === null) return;
		if (publicState.windowId !== boundWindowId) return;
		applySettings(publicState);
		applyPrivacy(publicState);
		requestRefresh();
	}

	function applySearchTheme(publicState: PublicState): void {
		applyDocumentTheme(publicState.state.settings.appearance.theme);
	}

	async function activate(index = selected()): Promise<void> {
		if (loading() || settledQuery() !== normalizeQuery(query())) return;
		const result = results()[index];
		if (!result || result.doc.kind !== "tab" || result.doc.tabId === null) {
			return;
		}
		if (activating()) return;
		setActivating(true);
		const outcome = await api.send("tab:activate", {
			tabId: result.doc.tabId,
		});
		if (!outcome.ok) {
			setActivating(false);
			setError(outcome.error);
			return;
		}
		rememberQuery();
		await closeSearch();
	}

	async function closeSearch(): Promise<void> {
		await api.send("search:close");
	}

	function handleKeyDown(event: KeyboardEvent): void {
		if (composing || event.isComposing || event.keyCode === 229) {
			return;
		}
		if (event.key === "Escape") {
			event.preventDefault();
			void closeSearch();
			return;
		}
		const target = event.target;
		if (target instanceof Element && target.closest(".qs-scope")) {
			// Let the scope buttons handle their own activation keys.
			return;
		}
		if (event.key === "ArrowDown") {
			event.preventDefault();
			setSelected((current) =>
				Math.min(Math.max(0, results().length - 1), current + 1),
			);
			return;
		}
		if (event.key === "ArrowUp") {
			event.preventDefault();
			setSelected((current) => Math.max(0, current - 1));
			return;
		}
		if (event.key === "Enter") {
			event.preventDefault();
			void activate();
		}
	}

	return (
		<main class="qs-app">
			<div class="qs-search">
				<span class="qs-search-icon" aria-hidden="true">
					<SearchIcon size={16} />
				</span>
				<input
					ref={(element) => {
						input = element;
					}}
					type="search"
					class="qs-input"
					role="combobox"
					aria-expanded="true"
					aria-autocomplete="list"
					aria-controls="qs-results"
					aria-activedescendant={selectedOptionId()}
					placeholder={scopeLabel(activeScope())}
					aria-label={scopeLabel(activeScope())}
					autocomplete="off"
					spellcheck={false}
					value={query()}
					onInput={(event) =>
						scheduleSearch(event.currentTarget.value)
					}
				/>
				<Show when={query()}>
					<button
						type="button"
						class="qs-clear"
						aria-label={t("searchClear")}
						title={t("searchClear")}
						onClick={() => {
							scheduleSearch("");
							focusInput();
						}}
					>
						<CloseIcon size={12} />
					</button>
				</Show>
				<div
					class="qs-scope"
					role="radiogroup"
					aria-label={t("searchScope")}
				>
					<button
						type="button"
						role="radio"
						data-scope="window"
						class="qs-scope-option"
						classList={{
							"qs-scope-active": activeScope() === "window",
						}}
						aria-checked={activeScope() === "window"}
						title={t("searchPlaceholderWindow")}
						onClick={() => changeScope("window")}
					>
						{t("searchScopeWindow")}
					</button>
					<button
						type="button"
						role="radio"
						data-scope="all-windows"
						class="qs-scope-option"
						classList={{
							"qs-scope-active": activeScope() === "all-windows",
						}}
						aria-checked={activeScope() === "all-windows"}
						title={t("searchPlaceholderAll")}
						onClick={() => changeScope("all-windows")}
					>
						{t("searchScopeAll")}
					</button>
				</div>
			</div>

			<Show when={historyVisible()}>
				<section class="qs-history" aria-label={t("searchHistory")}>
					<h2 class="qs-history-title">{t("searchHistory")}</h2>
					<For each={history()}>
						{(entry) => (
							<button
								type="button"
								class="qs-history-item"
								onClick={() => selectHistoryEntry(entry)}
							>
								{entry}
							</button>
						)}
					</For>
				</section>
			</Show>

			<div
				class="qs-live"
				role="status"
				aria-live="polite"
				aria-atomic="true"
			>
				{liveMessage()}
			</div>

			<div
				id="qs-results"
				class="qs-results"
				role="listbox"
				aria-label={t("searchResults")}
			>
				<Show
					when={!loading()}
					fallback={
						<div class="qs-status">
							{t("searchSearchingEllipsis")}
						</div>
					}
				>
					<Show
						when={!error()}
						fallback={
							<div class="qs-status qs-error">{error()}</div>
						}
					>
						<Show
							when={results().length > 0}
							fallback={
								<div class="qs-empty">
									{query().trim()
										? t("searchNoResults", [query().trim()])
										: t("searchNoOpenTabs")}
								</div>
							}
						>
							<For each={results()}>
								{(result, index) => (
									<button
										type="button"
										id={optionId(result)}
										class="qs-row"
										classList={{
											"qs-row-group":
												result.doc.kind === "group",
											"qs-selected":
												index() === selected(),
										}}
										data-result-index={index()}
										role="option"
										aria-selected={index() === selected()}
										onMouseEnter={() =>
											setSelected(index())
										}
										onClick={() => void activate(index())}
									>
										<Show
											when={result.doc.kind === "group"}
											fallback={
												<ResultFavicon
													url={result.doc.favIconUrl}
													showFavicons={showFavicons()}
												/>
											}
										>
											<span
												class="qs-favicon-fallback qs-group-icon"
												aria-hidden="true"
											>
												<FolderIcon size={15} />
											</span>
										</Show>
										<span class="qs-row-body">
											<span class="qs-row-title">
												<For
													each={highlightSegments(
														resultLabel(result),
														highlightTerms(),
													)}
												>
													{(segment) =>
														segment.match ? (
															<mark class="qs-highlight">
																{segment.text}
															</mark>
														) : (
															segment.text
														)
													}
												</For>
											</span>
											<span class="qs-row-secondary">
												<Show when={resultMeta(result)}>
													<span class="qs-row-meta">
														{resultMeta(result)}
													</span>
												</Show>
												<Show
													when={windowLabel(
														result,
														activeScope(),
														boundWindowKey(),
													)}
												>
													{(label) => (
														<span class="qs-row-window">
															{label()}
														</span>
													)}
												</Show>
												<Show
													when={
														result.doc.tags.length >
														0
													}
												>
													<span class="qs-row-tags">
														<For
															each={result.doc.tags.slice(
																0,
																3,
															)}
														>
															{(tag) => (
																<span
																	class="tn-tag-chip qs-tag-chip"
																	style={`--tn-tag-color:${tagColor(tag)}`}
																>
																	@{tag}
																</span>
															)}
														</For>
														<Show
															when={
																result.doc.tags
																	.length > 3
															}
														>
															<span class="qs-tag-more">
																+
																{result.doc.tags
																	.length - 3}
															</span>
														</Show>
													</span>
												</Show>
												<Show
													when={
														result.doc.kind ===
														"group"
													}
												>
													<span class="tn-count qs-row-count">
														{groupCountLabel(
															result,
														)}
													</span>
												</Show>
											</span>
										</span>
									</button>
								)}
							</For>
						</Show>
					</Show>
				</Show>
			</div>

			<footer class="qs-footer">
				<span>{t("searchNavigate")}</span>
				<span>
					{results().length === 1
						? t("searchResultCountOne")
						: t("searchResultCountMany", [
								String(results().length),
							])}
				</span>
			</footer>
		</main>
	);
}

const root = document.getElementById("root");
if (root) {
	render(() => <QuickSearch />, root);
}
