import { ACGroupTreeController } from "@/background/controller";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import type { CommandMessage, CommandResponse } from "@/shared/messages";

export interface SearchCommandCapture {
	requests: CommandMessage[];
	responses: CommandResponse[];
}

export interface SearchScopeHarness {
	api: FakeBrowser;
	controller: ACGroupTreeController;
	captures: SearchCommandCapture;
}

export async function mountSearch(
	scope: "window" | "all-windows",
): Promise<SearchScopeHarness> {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({
		windowId: 1,
		title: "Window One",
		url: "https://one.test/",
	});
	api.addWindow({ id: 2, focused: false });
	api.addTab({
		windowId: 2,
		title: "Window Two",
		url: "https://two.test/",
	});

	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 0,
		persistDelayMs: 0,
	});
	await controller.initialize();

	if (scope !== controller.getState().settings.search.scope) {
		const settings = controller.getState().settings;
		const updated = await controller.handleCommand({
			type: "acgrouptree:command",
			command: "settings:update",
			args: {
				settings: {
					...settings,
					search: { ...settings.search, scope },
				},
			},
		});
		if (!updated.ok) throw new Error(updated.error);
	}

	const captures: SearchCommandCapture = { requests: [], responses: [] };
	const originalSendMessage = api.runtime.sendMessage;
	api.runtime.sendMessage = async (message: unknown) => {
		const command = message as Partial<CommandMessage>;
		const isSearch =
			command?.type === "acgrouptree:command" &&
			command.command === "search";
		if (isSearch) captures.requests.push(message as CommandMessage);
		const response = await originalSendMessage(message);
		if (isSearch) {
			captures.responses.push(response as CommandResponse);
		}
		return response;
	};

	Object.assign(globalThis, { browser: api });
	document.body.innerHTML = '<div id="root"></div>';
	await import("@/search");

	return { api, controller, captures };
}

export function searchResultTitles(): string[] {
	return [...document.querySelectorAll(".qs-row-title")].map(
		(element) => element.textContent?.trim() ?? "",
	);
}

export function searchInput(): HTMLInputElement {
	const input = document.querySelector<HTMLInputElement>(".qs-input");
	if (!input) throw new Error("missing search input");
	return input;
}
