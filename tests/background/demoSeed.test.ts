import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { ACGroupTreeController } from "@/background/controller";
import {
	DEMO_SEED_STORAGE_KEY,
	DEMO_WORKSPACE,
	demoSeedEnabled,
	resetDemoSeed,
	runDemoSeed,
	runDemoSeedIfEnabled,
	seedDemoWorkspace,
} from "@/background/demoSeed";
import type { DemoGroupSpec } from "@/background/demoSeed";
import { isGroup, isTab, type TabNode } from "@/core/types";
import type { PublicState } from "@/shared/messages";

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		await controllers.pop()?.shutdown();
	}
});

async function initializedFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "New Tab", url: "about:blank" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
	});
	await controller.initialize();
	controllers.push(controller);
	return { api, controller };
}

async function readState(
	controller: ACGroupTreeController,
): Promise<PublicState> {
	const response = await controller.handleCommand({
		type: "acgrouptree:command",
		command: "state:get",
		args: { windowId: 1 },
	});
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

async function markerValue(api: FakeBrowser): Promise<unknown> {
	const stored = await api.storage.session.get(DEMO_SEED_STORAGE_KEY);
	return stored[DEMO_SEED_STORAGE_KEY];
}

async function addPreExistingWorkspace(
	api: FakeBrowser,
	controller: ACGroupTreeController,
) {
	const loose = api.addTab({
		windowId: 1,
		title: "Loose",
		url: "https://loose.example/",
	});
	await controller.refreshWindow(1);
	const state = await readState(controller);
	const tree = state.state.windows[state.windowKey];
	const groupedTab = Object.values(tree.nodes).find(
		(node): node is TabNode => isTab(node) && node.url === "about:blank",
	);
	if (!groupedTab) throw new Error("missing initial tab");
	const groupResponse = await controller.handleCommand({
		type: "acgrouptree:command",
		command: "group:create",
		args: {
			windowKey: state.windowKey,
			title: "Keep",
			color: "blue",
			tabIds: [groupedTab.id],
		},
	});
	if (!groupResponse.ok) throw new Error(groupResponse.error);
	const groupId = (groupResponse.data as { groupId?: string }).groupId;
	if (!groupId) throw new Error("missing group id");
	const tagResponse = await controller.handleCommand({
		type: "acgrouptree:command",
		command: "tag:add",
		args: {
			windowKey: state.windowKey,
			nodeId: groupedTab.id,
			tag: "keep",
			scope: "tab",
		},
	});
	if (!tagResponse.ok) throw new Error(tagResponse.error);
	return { loose, groupedTabId: groupedTab.tabId, groupId };
}

function countDemoTabs(groups: DemoGroupSpec[]): number {
	return groups.reduce(
		(total, group) =>
			total +
			(group.tabs?.length ?? 0) +
			countDemoTabs(group.groups ?? []),
		0,
	);
}

function countDemoGroups(groups: DemoGroupSpec[]): number {
	return groups.reduce(
		(total, group) => total + 1 + countDemoGroups(group.groups ?? []),
		0,
	);
}

function expectedTabCount(): number {
	return countDemoTabs(DEMO_WORKSPACE) + 1;
}

function expectedGroupCount(): number {
	return countDemoGroups(DEMO_WORKSPACE);
}

describe("seedDemoWorkspace", () => {
	it("creates nested demo groups and tabs", async () => {
		const { api, controller } = await initializedFixture();

		const seeded = await seedDemoWorkspace(api, controller);
		expect(seeded).toBe(true);

		const tabs = await api.tabs.query({ windowId: 1 });
		expect(tabs).toHaveLength(expectedTabCount());
		expect(tabs.some((tab) => tab.url === "about:blank")).toBe(false);
		expect(
			tabs.some((tab) => tab.url === "https://github.com/react/react"),
		).toBe(true);
		expect(tabs.find((tab) => tab.active)?.url).toBe(
			"https://example.com/",
		);

		const nativeGroups = await api.tabGroups.query({ windowId: 1 });
		expect(nativeGroups.map((group) => group.title).sort()).toEqual([
			"News",
			"Research",
			"Work",
		]);

		const state = await readState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupNodes = Object.values(tree.nodes).filter(isGroup);
		expect(groupNodes).toHaveLength(expectedGroupCount());

		const work = groupNodes.find((group) => group.title === "Work");
		const github = groupNodes.find((group) => group.title === "GitHub");
		const frontend = groupNodes.find((group) => group.title === "Frontend");
		expect(work).toBeDefined();
		expect(github?.parentId).toBe(work?.id);
		expect(frontend?.parentId).toBe(github?.id);
		expect(work?.collapsed).toBe(false);
		expect(github?.collapsed).toBe(true);
		expect(frontend?.collapsed).toBe(false);
		expect(work?.tags).toEqual(expect.arrayContaining(["work"]));
		expect(github?.tags).toEqual(expect.arrayContaining(["code"]));
		const reference = groupNodes.find(
			(group) => group.title === "Reference",
		);
		expect(reference?.collapsed).toBe(true);
		expect(
			groupNodes.filter((group) => group.parentId === null),
		).toHaveLength(DEMO_WORKSPACE.length);

		const workTabs = work?.children
			.map((nodeId) => tree.nodes[nodeId])
			.filter(isTab);
		expect(workTabs).toHaveLength(3);

		const githubTabs = github?.children
			.map((nodeId) => tree.nodes[nodeId])
			.filter(isTab);
		expect(githubTabs).toHaveLength(2);

		const frontendTabs = frontend?.children
			.map((nodeId) => tree.nodes[nodeId])
			.filter(isTab);
		expect(frontendTabs).toHaveLength(3);
		expect(frontendTabs?.map((tab) => tab.url)).toEqual(
			expect.arrayContaining([
				"https://github.com/react/react",
				"https://github.com/vercel/next.js",
				"https://github.com/tailwindlabs/tailwindcss",
			]),
		);
		expect(
			frontendTabs?.every((tab) => tab.parentId === frontend?.id),
		).toBe(true);

		const slackTab = Object.values(tree.nodes).find(
			(node) =>
				isTab(node) && node.url === "https://app.slack.com/client",
		);
		const reactTab = Object.values(tree.nodes).find(
			(node) =>
				isTab(node) && node.url === "https://github.com/react/react",
		);
		const scholarTab = Object.values(tree.nodes).find(
			(node) => isTab(node) && node.url === "https://scholar.google.com/",
		);
		const pwcTab = Object.values(tree.nodes).find(
			(node) => isTab(node) && node.url === "https://paperswithcode.com/",
		);
		expect(slackTab?.tags).toEqual(
			expect.arrayContaining(["chat", "team"]),
		);
		expect(reactTab?.tags).toEqual(
			expect.arrayContaining(["frontend", "react"]),
		);
		expect(scholarTab?.tags).toEqual(expect.arrayContaining(["papers"]));
		expect(pwcTab?.tags).toEqual(
			expect.arrayContaining(["papers", "code"]),
		);
	});

	it("replaces an existing workspace instead of duplicating it", async () => {
		const { api, controller } = await initializedFixture();
		await seedDemoWorkspace(api, controller);
		const beforeTabs = await api.tabs.query({ windowId: 1 });
		const beforeTabIds = new Set(beforeTabs.map((tab) => tab.id));

		const seededAgain = await seedDemoWorkspace(api, controller);
		expect(seededAgain).toBe(true);

		const afterTabs = await api.tabs.query({ windowId: 1 });
		expect(afterTabs).toHaveLength(expectedTabCount());
		expect(afterTabs.some((tab) => beforeTabIds.has(tab.id))).toBe(false);

		const state = await readState(controller);
		expect(
			Object.values(state.state.windows[state.windowKey].nodes).filter(
				isGroup,
			),
		).toHaveLength(expectedGroupCount());
		expect(
			Object.values(state.state.windows[state.windowKey].nodes).filter(
				(node) => isGroup(node) && node.title === "Work",
			),
		).toHaveLength(1);
	});

	it("replaces unrelated tabs in the demo window", async () => {
		const { api, controller } = await initializedFixture();
		api.addTab({
			windowId: 1,
			title: "Unrelated",
			url: "https://example.org/keep-me",
		});

		const seeded = await seedDemoWorkspace(api, controller);
		expect(seeded).toBe(true);

		const tabs = await api.tabs.query({ windowId: 1 });
		expect(tabs).toHaveLength(expectedTabCount());
		expect(
			tabs.some((tab) => tab.url === "https://example.org/keep-me"),
		).toBe(false);
	});

	it("replaces stale groups when the window is blank again", async () => {
		const { api, controller } = await initializedFixture();
		await seedDemoWorkspace(api, controller);

		const tabIds = (await api.tabs.query({ windowId: 1 })).map(
			(tab) => tab.id,
		);
		await api.tabs.remove(tabIds);
		api.addTab({ windowId: 1, title: "New Tab", url: "about:blank" });
		await controller.refreshWindow(1);

		const seeded = await seedDemoWorkspace(api, controller);
		expect(seeded).toBe(true);
		expect(await api.tabs.query({ windowId: 1 })).toHaveLength(
			expectedTabCount(),
		);
		const state = await readState(controller);
		expect(
			Object.values(state.state.windows[state.windowKey].nodes).filter(
				isGroup,
			),
		).toHaveLength(expectedGroupCount());
	});

	it("seeds only once per browser session and a second entry load is a no-op", async () => {
		const { api, controller } = await initializedFixture();
		expect(await markerValue(api)).toBeUndefined();

		expect(await runDemoSeedIfEnabled(api, controller, true)).toBe(true);
		expect(await markerValue(api)).toBe(true);
		const firstIds = (await api.tabs.query({ windowId: 1 }))
			.map((tab) => tab.id)
			.sort((a, b) => a - b);

		const extra = api.addTab({
			windowId: 1,
			title: "Added after seeding",
			url: "https://extra.example/",
		});
		expect(await runDemoSeedIfEnabled(api, controller, true)).toBe(false);

		const afterIds = (await api.tabs.query({ windowId: 1 }))
			.map((tab) => tab.id)
			.sort((a, b) => a - b);
		expect(afterIds).toEqual([...firstIds, extra.id].sort((a, b) => a - b));
	});

	it("can seed again after an explicit reset", async () => {
		const { api, controller } = await initializedFixture();
		expect(await runDemoSeed(api, controller)).toBe(true);
		const firstIds = new Set(
			(await api.tabs.query({ windowId: 1 })).map((tab) => tab.id),
		);

		await resetDemoSeed(api);
		expect(await markerValue(api)).toBeUndefined();
		expect(await runDemoSeed(api, controller)).toBe(true);

		const tabs = await api.tabs.query({ windowId: 1 });
		expect(tabs).toHaveLength(expectedTabCount());
		expect(tabs.some((tab) => firstIds.has(tab.id))).toBe(false);
	});

	it("seeds again in a new browser session", async () => {
		const { api, controller } = await initializedFixture();
		// Profiles from before session-scoped seeding still carry this marker.
		await api.storage.local.set({ [DEMO_SEED_STORAGE_KEY]: true });
		expect(await markerValue(api)).toBeUndefined();
		expect(await runDemoSeed(api, controller)).toBe(true);
		expect(
			(await api.storage.session.get(DEMO_SEED_STORAGE_KEY))[
				DEMO_SEED_STORAGE_KEY
			],
		).toBe(true);

		await api.storage.session.clear?.();
		expect(await runDemoSeed(api, controller)).toBe(true);
	});

	it("never seeds when the demo build flag is off", async () => {
		const { api, controller } = await initializedFixture();
		const before = await api.tabs.query({ windowId: 1 });

		expect(demoSeedEnabled({})).toBe(false);
		expect(demoSeedEnabled({ VITE_DEMO_SEED: "0" })).toBe(false);
		expect(demoSeedEnabled({ VITE_DEMO_SEED: "1" })).toBe(true);
		expect(await runDemoSeedIfEnabled(api, controller, false)).toBe(false);

		expect(await api.tabs.query({ windowId: 1 })).toEqual(before);
		expect(await markerValue(api)).toBeUndefined();
	});

	it("rolls back only its own work when seeding fails", async () => {
		const { api, controller } = await initializedFixture();
		const pre = await addPreExistingWorkspace(api, controller);
		const beforeTabs = await api.tabs.query({ windowId: 1 });
		const beforeTabIds = beforeTabs
			.map((tab) => tab.id)
			.sort((a, b) => a - b);
		const beforeState = await readState(controller);
		const beforeTree = beforeState.state.windows[beforeState.windowKey];
		const beforeGroupIds = Object.values(beforeTree.nodes)
			.filter(isGroup)
			.map((group) => group.id)
			.sort();

		const original = controller.handleCommand.bind(controller);
		const spy = vi
			.spyOn(controller, "handleCommand")
			.mockImplementation(async (message) => {
				if ((message as { command?: string }).command === "tag:add") {
					throw new Error("injected seed failure");
				}
				return original(message);
			});
		try {
			await expect(runDemoSeed(api, controller)).rejects.toThrow(
				"injected seed failure",
			);
		} finally {
			spy.mockRestore();
		}

		expect(await markerValue(api)).toBeUndefined();
		const tabs = await api.tabs.query({ windowId: 1 });
		expect(tabs.map((tab) => tab.id).sort((a, b) => a - b)).toEqual(
			beforeTabIds,
		);
		expect(tabs.some((tab) => tab.url === "https://example.com/")).toBe(
			false,
		);
		expect(tabs.some((tab) => tab.url.includes("github.com"))).toBe(false);

		const state = await readState(controller);
		const tree = state.state.windows[state.windowKey];
		const groupNodes = Object.values(tree.nodes).filter(isGroup);
		expect(groupNodes.map((group) => group.id).sort()).toEqual(
			beforeGroupIds,
		);
		const groupedNode = Object.values(tree.nodes).find(
			(node) => isTab(node) && node.tabId === pre.groupedTabId,
		);
		expect(groupedNode).toBeDefined();
		expect(groupedNode?.parentId).toBe(pre.groupId);
		expect(groupedNode?.tags).toContain("keep");
	});
});
