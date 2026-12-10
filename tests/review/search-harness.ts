import { vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import { searchState } from "@/core/search";
import type { SearchResult } from "@/core/types";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withTab } from "../core/helpers";

export interface SentCommand {
	command: string;
	args: Record<string, unknown>;
}

export interface SearchHarness {
	sent: SentCommand[];
	input: HTMLInputElement;
	setQuery(value: string): void;
	press(key: string, init?: KeyboardEventInit): void;
	emitState(publicState: PublicState): void;
	rowTitles(): string[];
	waitForRows(count: number): Promise<void>;
}

export interface SearchFixture {
	all: SearchResult[];
	resultsFor(query: string): SearchResult[];
}

export function tabSearchFixture(): SearchFixture {
	let tree = withTab(emptyTree("w1", 1), {
		id: "t1",
		tabId: 1,
		title: "Alpha",
		url: "https://alpha.example/",
		favIconUrl: "https://alpha.example/favicon.ico",
	}).tree;
	tree = withTab(tree, {
		id: "t2",
		tabId: 2,
		title: "Beta",
		url: "https://beta.example/",
	}).tree;
	tree = withTab(tree, {
		id: "t3",
		tabId: 3,
		title: "Gamma",
		url: "https://gamma.example/",
	}).tree;
	const state = createInitialState();
	state.windows.w1 = tree;
	const all = [
		...searchState(state, "is:tab", { scope: "all-windows" }),
	].sort((a, b) => (a.doc.tabId ?? 0) - (b.doc.tabId ?? 0));
	return {
		all,
		resultsFor(query: string) {
			const needle = query === "is:tab" ? "" : query.toLowerCase();
			return all.filter((result) =>
				(result.doc.title ?? "").toLowerCase().includes(needle),
			);
		},
	};
}

export async function mountSearch(options: {
	resultsFor(query: string): SearchResult[];
	requestSearch?(query: string, scope: unknown): Promise<unknown> | unknown;
	getCurrent?(): Promise<{ id: number }>;
}): Promise<SearchHarness> {
	const sent: SentCommand[] = [];
	const listeners = new Set<(message: unknown) => void>();
	Object.assign(globalThis, {
		browser: {
			runtime: {
				sendMessage: async (message: {
					type?: string;
					command?: string;
					args?: Record<string, unknown>;
				}) => {
					if (message?.type !== "acgrouptree:command") {
						return undefined;
					}
					const command = String(message.command);
					const args = message.args ?? {};
					sent.push({ command, args });
					if (command === "search") {
						const query = String(args.query ?? "");
						if (options.requestSearch) {
							return options.requestSearch(query, args.scope);
						}
						return {
							ok: true,
							data: {
								results: options.resultsFor(query),
								scope: "all-windows",
							},
						};
					}
					return { ok: true };
				},
				onMessage: {
					addListener: (listener: (message: unknown) => void) => {
						listeners.add(listener);
					},
					removeListener: (listener: (message: unknown) => void) => {
						listeners.delete(listener);
					},
				},
			},
			windows: {
				getCurrent: options.getCurrent ?? (async () => ({ id: 1 })),
			},
		},
	});
	document.body.innerHTML = '<div id="root"></div>';
	await import("@/search");

	await vi.waitFor(() => {
		if (document.querySelector(".qs-status:not(.qs-error)")) {
			throw new Error("search still loading");
		}
	});
	const input = document.querySelector<HTMLInputElement>(".qs-input");
	if (!input) throw new Error("missing search input");

	const harness: SearchHarness = {
		sent,
		input,
		setQuery(value: string) {
			input.value = value;
			input.dispatchEvent(new Event("input", { bubbles: true }));
		},
		press(key: string, init: KeyboardEventInit = {}) {
			const event = new KeyboardEvent("keydown", { key, ...init });
			const keyCode = (init as { keyCode?: number }).keyCode;
			if (typeof keyCode === "number") {
				Object.defineProperty(event, "keyCode", {
					configurable: true,
					value: keyCode,
				});
			}
			window.dispatchEvent(event);
		},
		emitState(publicState: PublicState) {
			for (const listener of listeners) {
				listener({ type: "acgrouptree:state", publicState });
			}
		},
		rowTitles() {
			return [...document.querySelectorAll(".qs-row-title")].map(
				(element) => element.textContent ?? "",
			);
		},
		async waitForRows(count: number) {
			await vi.waitFor(() => {
				expect(document.querySelectorAll(".qs-row")).toHaveLength(
					count,
				);
			});
		},
	};
	return harness;
}
