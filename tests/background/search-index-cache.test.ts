import { afterEach, describe, expect, it, vi } from "vitest";
import MiniSearch from "minisearch";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { ACGroupTreeController } from "@/background/controller";
import { isTab } from "@/core/types";
import type { CommandResponse, SearchCommandResult } from "@/shared/messages";

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		try {
			await controllers.pop()?.shutdown();
		} catch {
			// Ignore persistence failures from the test fixture.
		}
	}
	vi.restoreAllMocks();
});

function makeFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "Docs", url: "https://docs.example/a" });
	api.addTab({ windowId: 1, title: "Mail", url: "https://mail.example/b" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	controllers.push(controller);
	return { api, controller };
}

function command(
	controller: ACGroupTreeController,
	name: string,
	args: Record<string, unknown> = {},
): Promise<CommandResponse> {
	return controller.handleCommand({
		type: "acgrouptree:command",
		command: name,
		args,
	});
}

async function search(
	controller: ACGroupTreeController,
	query: string,
	windowKey: string,
	scope: "window" | "all-windows" = "window",
): Promise<SearchCommandResult> {
	const response = await command(controller, "search", {
		query,
		windowKey,
		scope,
	});
	if (!response.ok) throw new Error(response.error);
	return response.data as SearchCommandResult;
}

async function initializedFixture() {
	const fixture = makeFixture();
	await fixture.controller.initialize();
	const keys = Object.keys(fixture.controller.getState().windows);
	const windowKey = keys.find((key) => !key.startsWith("private-"));
	if (!windowKey) throw new Error("missing window");
	return { ...fixture, windowKey };
}

describe("search index cache", () => {
	it("reuses one index across queries at the same revision", async () => {
		const { controller, windowKey } = await initializedFixture();
		const addAll = vi.spyOn(MiniSearch.prototype, "addAll");

		const first = await search(controller, "Docs", windowKey);
		const second = await search(controller, "Mail", windowKey);

		expect(addAll).toHaveBeenCalledTimes(1);
		expect(first.results).toHaveLength(1);
		expect(second.results).toHaveLength(1);
		expect(second.results[0]?.doc.title).toBe("Mail");
	});

	it("returns identical results from the cached index", async () => {
		const { controller, windowKey } = await initializedFixture();
		const first = await search(controller, "Docs", windowKey);
		const second = await search(controller, "Docs", windowKey);
		expect(second.results).toEqual(first.results);
	});

	it("rebuilds the index after a state revision change", async () => {
		const { controller, windowKey } = await initializedFixture();
		const addAll = vi.spyOn(MiniSearch.prototype, "addAll");
		await search(controller, "Docs", windowKey);
		expect(addAll).toHaveBeenCalledTimes(1);

		const tab = Object.values(
			controller.getState().windows[windowKey].nodes,
		).find(isTab);
		if (!tab) throw new Error("missing tab");
		const tagged = await command(controller, "tag:add", {
			windowKey,
			nodeId: tab.id,
			tag: "needle",
		});
		expect(tagged.ok).toBe(true);

		const taggedResults = await search(controller, "needle", windowKey);
		expect(addAll).toHaveBeenCalledTimes(2);
		expect(
			taggedResults.results.some((result) =>
				result.doc.tags.includes("needle"),
			),
		).toBe(true);
	});

	it("keeps separate cached indexes per scope", async () => {
		const { controller, windowKey } = await initializedFixture();
		const addAll = vi.spyOn(MiniSearch.prototype, "addAll");
		await search(controller, "Docs", windowKey, "window");
		await search(controller, "Docs", windowKey, "all-windows");
		expect(addAll).toHaveBeenCalledTimes(2);
		await search(controller, "Mail", windowKey, "window");
		await search(controller, "Mail", windowKey, "all-windows");
		expect(addAll).toHaveBeenCalledTimes(2);
	});
});
