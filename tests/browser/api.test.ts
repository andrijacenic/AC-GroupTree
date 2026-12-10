import { describe, expect, it } from "vitest";
import { isTabMuted, type BrowserTab } from "@/browser/api";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";

describe("isTabMuted", () => {
	it("reads Firefox mutedInfo before the legacy muted field", () => {
		const tab = {
			muted: false,
			mutedInfo: { muted: true },
		} as BrowserTab;

		expect(isTabMuted(tab)).toBe(true);
	});

	it("falls back to the legacy field and defaults to unmuted", () => {
		expect(isTabMuted({ muted: true } as BrowserTab)).toBe(true);
		expect(isTabMuted({ muted: false } as BrowserTab)).toBe(false);
		expect(isTabMuted({} as BrowserTab)).toBe(false);
	});
});

async function windowTabIds(api: FakeBrowser, windowId = 1): Promise<number[]> {
	const tabs = await api.tabs.query({ windowId });
	return tabs.map((tab) => tab.id);
}

function groupedWindow() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1 });
	const loose1 = api.addTab({ windowId: 1 });
	const group = api.addGroup({ windowId: 1, title: "Group" });
	const first = api.addTab({ windowId: 1 });
	const second = api.addTab({ windowId: 1 });
	api.assignTabToGroup(first.id, group.id);
	api.assignTabToGroup(second.id, group.id);
	const loose2 = api.addTab({ windowId: 1 });
	const loose3 = api.addTab({ windowId: 1 });
	return { api, group, first, second, loose1, loose2, loose3 };
}

describe("FakeBrowser tabGroups.move", () => {
	it("moves the group to the end for index -1", async () => {
		const { api, group, first, second, loose1, loose2, loose3 } =
			groupedWindow();

		await api.tabGroups.move(group.id, { index: -1 });

		expect(await windowTabIds(api)).toEqual([
			loose1.id,
			loose2.id,
			loose3.id,
			first.id,
			second.id,
		]);
	});

	it("moves the group to the start for index 0", async () => {
		const { api, group, first, second, loose1, loose2, loose3 } =
			groupedWindow();

		await api.tabGroups.move(group.id, { index: 0 });

		expect(await windowTabIds(api)).toEqual([
			first.id,
			second.id,
			loose1.id,
			loose2.id,
			loose3.id,
		]);
	});

	it("places the group's first tab at a middle index", async () => {
		const { api, group, first, second, loose1, loose2, loose3 } =
			groupedWindow();

		await api.tabGroups.move(group.id, { index: 2 });

		expect(await windowTabIds(api)).toEqual([
			loose1.id,
			loose2.id,
			first.id,
			second.id,
			loose3.id,
		]);
	});

	it("clamps an index past the end to the end", async () => {
		const { api, group, first, second, loose1, loose2, loose3 } =
			groupedWindow();

		await api.tabGroups.move(group.id, { index: 99 });

		expect(await windowTabIds(api)).toEqual([
			loose1.id,
			loose2.id,
			loose3.id,
			first.id,
			second.id,
		]);
	});

	it("rejects an index below -1 and leaves the order unchanged", async () => {
		const { api, group, first, second, loose1, loose2, loose3 } =
			groupedWindow();

		await expect(
			api.tabGroups.move(group.id, { index: -2 }),
		).rejects.toThrow();

		expect(await windowTabIds(api)).toEqual([
			loose1.id,
			first.id,
			second.id,
			loose2.id,
			loose3.id,
		]);
	});

	it("moves a group within its own window", async () => {
		const { api, group, first, second, loose1, loose2, loose3 } =
			groupedWindow();

		await api.tabGroups.move(group.id, { index: -1, windowId: 1 });

		expect(await windowTabIds(api)).toEqual([
			loose1.id,
			loose2.id,
			loose3.id,
			first.id,
			second.id,
		]);
	});

	it("rejects moving a group to another window", async () => {
		const { api, group } = groupedWindow();
		api.addWindow({ id: 2 });

		await expect(
			api.tabGroups.move(group.id, { index: 0, windowId: 2 }),
		).rejects.toThrow("Moving groups between windows is not supported");
	});

	it("preserves group membership after a move", async () => {
		const { api, group, first, second } = groupedWindow();

		await api.tabGroups.move(group.id, { index: 0 });

		const groupTabs = await api.tabs.query({
			windowId: 1,
			groupId: group.id,
		});
		expect(groupTabs.map((tab) => tab.id)).toEqual([first.id, second.id]);
		expect(groupTabs.every((tab) => tab.groupId === group.id)).toBe(true);
		expect((await api.tabGroups.get(group.id)).windowId).toBe(1);
	});
});

describe("FakeBrowser tabs.move", () => {
	function tabWindow() {
		const api = new FakeBrowser();
		api.addWindow({ id: 1 });
		const first = api.addTab({ windowId: 1 });
		const second = api.addTab({ windowId: 1 });
		const third = api.addTab({ windowId: 1 });
		return { api, first, second, third };
	}

	it("moves a tab to the end for index -1", async () => {
		const { api, first, second, third } = tabWindow();

		await api.tabs.move(first.id, { index: -1 });

		expect(await windowTabIds(api)).toEqual([
			second.id,
			third.id,
			first.id,
		]);
	});

	it("moves a tab to the start for index 0", async () => {
		const { api, first, second, third } = tabWindow();

		await api.tabs.move(third.id, { index: 0 });

		expect(await windowTabIds(api)).toEqual([
			third.id,
			first.id,
			second.id,
		]);
	});

	it("moves a tab to a middle index", async () => {
		const { api, first, second, third } = tabWindow();

		await api.tabs.move(first.id, { index: 1 });

		expect(await windowTabIds(api)).toEqual([
			second.id,
			first.id,
			third.id,
		]);
	});

	it("clamps an index past the end to the end", async () => {
		const { api, first, second, third } = tabWindow();

		await api.tabs.move(first.id, { index: 99 });

		expect(await windowTabIds(api)).toEqual([
			second.id,
			third.id,
			first.id,
		]);
	});

	it("rejects an index below -1", async () => {
		const { api, first } = tabWindow();

		await expect(api.tabs.move(first.id, { index: -2 })).rejects.toThrow();
	});

	it("moves multiple tabs to the end in their original order", async () => {
		const { api, first, second, third } = tabWindow();

		await api.tabs.move([first.id, second.id], { index: -1 });

		expect(await windowTabIds(api)).toEqual([
			third.id,
			first.id,
			second.id,
		]);
	});

	it("preserves a tab's group membership after a move", async () => {
		const { api, first, second, third } = tabWindow();
		const group = api.addGroup({ windowId: 1 });
		api.assignTabToGroup(first.id, group.id);

		await api.tabs.move(first.id, { index: -1 });

		const moved = await api.tabs.get(first.id);
		expect(moved.groupId).toBe(group.id);
		expect(await windowTabIds(api)).toEqual([
			second.id,
			third.id,
			first.id,
		]);
	});
});
