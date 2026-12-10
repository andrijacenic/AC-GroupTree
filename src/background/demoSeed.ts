import type { BrowserApi, BrowserTab } from "@/browser/api";
import type { ACGroupTreeController } from "@/background/controller";
import type { GroupColor, NodeId } from "@/core/types";
import { isGroup, isTab } from "@/core/types";
import type { CommandResponse, PublicState } from "@/shared/messages";

export interface DemoTabSpec {
	url: string;
	tags?: string[];
}

export interface DemoGroupSpec {
	title: string;
	color: GroupColor;
	tabs?: DemoTabSpec[];
	groups?: DemoGroupSpec[];
	collapsed?: boolean;
	tags?: string[];
}

interface CreatedTab {
	group: DemoGroupSpec;
	spec: DemoTabSpec;
	tab: BrowserTab;
}

interface DemoTabPlan {
	group: DemoGroupSpec;
	spec: DemoTabSpec;
}

const SCRATCH_URL = "https://example.com/";

export const DEMO_WORKSPACE: DemoGroupSpec[] = [
	{
		title: "Work",
		color: "blue",
		tags: ["work"],
		tabs: [
			{ url: "https://app.slack.com/client", tags: ["chat", "team"] },
			{ url: "https://linear.app/", tags: ["tasks"] },
			{ url: "https://www.notion.so/", tags: ["notes", "docs"] },
		],
		groups: [
			{
				title: "GitHub",
				color: "purple",
				collapsed: true,
				tags: ["code"],
				tabs: [
					{ url: "https://github.com/trending", tags: ["discover"] },
					{ url: "https://github.com/explore", tags: ["discover"] },
				],
				groups: [
					{
						title: "Frontend",
						color: "pink",
						tabs: [
							{
								url: "https://github.com/react/react",
								tags: ["frontend", "react"],
							},
							{
								url: "https://github.com/vercel/next.js",
								tags: ["frontend"],
							},
							{
								url: "https://github.com/tailwindlabs/tailwindcss",
								tags: ["frontend", "css"],
							},
						],
					},
					{
						title: "Systems",
						color: "red",
						tabs: [
							{
								url: "https://github.com/torvalds/linux",
								tags: ["systems"],
							},
							{
								url: "https://github.com/rust-lang/rust",
								tags: ["systems"],
							},
						],
					},
				],
			},
			{
				title: "Google Workspace",
				color: "green",
				collapsed: true,
				tags: ["productivity"],
				groups: [
					{
						title: "Communication",
						color: "cyan",
						tabs: [
							{
								url: "https://mail.google.com/",
								tags: ["email"],
							},
							{
								url: "https://calendar.google.com/",
								tags: ["calendar"],
							},
							{
								url: "https://meet.google.com/",
								tags: ["meetings"],
							},
						],
					},
					{
						title: "Documents",
						color: "yellow",
						tabs: [
							{
								url: "https://drive.google.com/",
								tags: ["files"],
							},
							{
								url: "https://docs.google.com/",
								tags: ["writing"],
							},
							{
								url: "https://sheets.google.com/",
								tags: ["spreadsheets"],
							},
						],
					},
				],
			},
		],
	},
	{
		title: "Research",
		color: "cyan",
		tags: ["research"],
		groups: [
			{
				title: "Papers",
				color: "purple",
				tags: ["papers"],
				tabs: [
					{ url: "https://scholar.google.com/", tags: ["papers"] },
					{
						url: "https://paperswithcode.com/",
						tags: ["papers", "code"],
					},
				],
				groups: [
					{
						title: "Machine Learning",
						color: "pink",
						tags: ["ml"],
						tabs: [
							{
								url: "https://arxiv.org/list/cs.LG/recent",
								tags: ["papers", "ml"],
							},
							{
								url: "https://huggingface.co/papers",
								tags: ["papers", "ml"],
							},
						],
					},
					{
						title: "Systems",
						color: "red",
						collapsed: true,
						tabs: [
							{
								url: "https://arxiv.org/list/cs.DC/recent",
								tags: ["papers", "systems"],
							},
							{
								url: "https://www.usenix.org/conferences",
								tags: ["papers", "conference"],
							},
						],
					},
				],
			},
			{
				title: "Reference",
				color: "gray",
				collapsed: true,
				tags: ["reference"],
				groups: [
					{
						title: "Web Platform",
						color: "blue",
						tabs: [
							{
								url: "https://developer.mozilla.org/",
								tags: ["docs", "web"],
							},
							{
								url: "https://caniuse.com/",
								tags: ["docs", "web"],
							},
							{ url: "https://web.dev/", tags: ["docs", "web"] },
						],
					},
					{
						title: "Computer Science",
						color: "yellow",
						tabs: [
							{
								url: "https://www.wikipedia.org/",
								tags: ["reference"],
							},
							{
								url: "https://plato.stanford.edu/",
								tags: ["philosophy"],
							},
							{
								url: "https://docs.python.org/3/",
								tags: ["docs", "python"],
							},
						],
					},
				],
			},
		],
	},
	{
		title: "News",
		color: "orange",
		tags: ["news"],
		groups: [
			{
				title: "Tech News",
				color: "red",
				collapsed: true,
				tags: ["tech"],
				tabs: [{ url: "https://arstechnica.com/", tags: ["tech"] }],
				groups: [
					{
						title: "Aggregators",
						color: "yellow",
						tabs: [
							{
								url: "https://news.ycombinator.com/",
								tags: ["tech", "community"],
							},
							{
								url: "https://lobste.rs/",
								tags: ["tech", "community"],
							},
							{
								url: "https://www.reddit.com/r/programming/",
								tags: ["community"],
							},
						],
					},
					{
						title: "Startups",
						color: "pink",
						tabs: [
							{
								url: "https://techcrunch.com/",
								tags: ["startups"],
							},
							{
								url: "https://www.theverge.com/",
								tags: ["tech"],
							},
						],
					},
				],
			},
			{
				title: "World News",
				color: "blue",
				collapsed: true,
				tags: ["world"],
				tabs: [{ url: "https://apnews.com/", tags: ["world"] }],
				groups: [
					{
						title: "Daily",
						color: "cyan",
						tabs: [
							{
								url: "https://www.bbc.com/news",
								tags: ["world"],
							},
							{
								url: "https://www.reuters.com/",
								tags: ["world"],
							},
						],
					},
					{
						title: "Analysis",
						color: "purple",
						tabs: [
							{
								url: "https://www.theatlantic.com/",
								tags: ["analysis"],
							},
							{
								url: "https://www.foreignaffairs.com/",
								tags: ["analysis", "world"],
							},
						],
					},
				],
			},
		],
	},
];

function collectTabPlans(groups: DemoGroupSpec[]): DemoTabPlan[] {
	return groups.flatMap((group) => [
		...(group.tabs ?? []).map((spec) => ({ group, spec })),
		...collectTabPlans(group.groups ?? []),
	]);
}

export const DEMO_SEED_STORAGE_KEY = "acgrouptree.demo.seeded.v1";

export function demoSeedEnabled(
	env: { VITE_DEMO_SEED?: string } = import.meta.env,
): boolean {
	return env.VITE_DEMO_SEED === "1";
}

async function hasDemoSeedMarker(api: BrowserApi): Promise<boolean> {
	const stored = await api.storage.session.get(DEMO_SEED_STORAGE_KEY);
	return stored[DEMO_SEED_STORAGE_KEY] === true;
}

export async function resetDemoSeed(api: BrowserApi): Promise<void> {
	await api.storage.session.remove(DEMO_SEED_STORAGE_KEY);
}

export async function runDemoSeed(
	api: BrowserApi,
	controller: ACGroupTreeController,
): Promise<boolean> {
	if (await hasDemoSeedMarker(api)) return false;
	const seeded = await seedDemoWorkspace(api, controller);
	if (!seeded) return false;
	await api.storage.session.set({ [DEMO_SEED_STORAGE_KEY]: true });
	return true;
}

export async function runDemoSeedIfEnabled(
	api: BrowserApi,
	controller: ACGroupTreeController,
	enabled: boolean = demoSeedEnabled(),
): Promise<boolean> {
	if (!enabled) return false;
	return runDemoSeed(api, controller);
}

export async function seedDemoWorkspace(
	api: BrowserApi,
	controller: ACGroupTreeController,
): Promise<boolean> {
	const window = await api.windows.getLastFocused({
		windowTypes: ["normal"],
	});
	const existingTabs = await api.tabs.query({ windowId: window.id });

	const initialState = await readState(controller, window.id);
	const createdTabs: CreatedTab[] = [];
	const groupIds = new Map<DemoGroupSpec, NodeId>();
	let scratchTabId: number | undefined;
	try {
		for (const plan of collectTabPlans(DEMO_WORKSPACE)) {
			const tab = await api.tabs.create({
				windowId: window.id,
				url: plan.spec.url,
				active: false,
			});
			createdTabs.push({ group: plan.group, spec: plan.spec, tab });
		}

		const scratchTab = await api.tabs.create({
			windowId: window.id,
			url: SCRATCH_URL,
			active: true,
		});
		scratchTabId = scratchTab.id;

		const expectedTabIds = createdTabs.map((created) => created.tab.id);
		const state = await waitForTabs(controller, window.id, expectedTabIds);
		const tree = state.state.windows[state.windowKey];
		const nodeByTabId = new Map<number, NodeId>();
		for (const node of Object.values(tree.nodes)) {
			if (isTab(node)) nodeByTabId.set(node.tabId, node.id);
		}

		await createGroups(
			controller,
			state.windowKey,
			DEMO_WORKSPACE,
			undefined,
			createdTabs,
			nodeByTabId,
			groupIds,
		);
		await applyDemoTags(
			controller,
			state.windowKey,
			DEMO_WORKSPACE,
			groupIds,
			createdTabs,
			nodeByTabId,
		);
	} catch (error) {
		await rollbackDemoSeed(
			api,
			controller,
			window.id,
			initialState.windowKey,
			createdTabs,
			scratchTabId,
			groupIds,
		);
		throw error;
	}

	// The demo workspace is fully built. Only now replace the previous
	// workspace so a failure above leaves existing tabs, groups, and tags
	// untouched.
	await clearGroups(controller, initialState);
	if (existingTabs.length > 0) {
		await api.tabs
			.remove(existingTabs.map((tab) => tab.id))
			.catch(() => {});
	}
	await controller.refreshWindow(window.id);
	return true;
}

async function rollbackDemoSeed(
	api: BrowserApi,
	controller: ACGroupTreeController,
	windowId: number,
	windowKey: string,
	createdTabs: CreatedTab[],
	scratchTabId: number | undefined,
	groupIds: Map<DemoGroupSpec, NodeId>,
): Promise<void> {
	for (const spec of DEMO_WORKSPACE) {
		const groupId = groupIds.get(spec);
		if (!groupId) continue;
		await runCommand(controller, "group:delete", {
			windowKey,
			groupId,
			mode: "delete",
		}).catch(() => undefined);
	}
	const createdTabIds = createdTabs.map((created) => created.tab.id);
	if (scratchTabId !== undefined) createdTabIds.push(scratchTabId);
	if (createdTabIds.length > 0) {
		await api.tabs.remove(createdTabIds).catch(() => {});
	}
	await controller.refreshWindow(windowId).catch(() => {});
}

async function clearGroups(
	controller: ACGroupTreeController,
	state: PublicState,
): Promise<void> {
	const tree = state.state.windows[state.windowKey];
	if (!tree) return;
	const rootGroupIds = tree.root
		.map((nodeId) => tree.nodes[nodeId])
		.filter(isGroup)
		.map((group) => group.id);
	for (const groupId of rootGroupIds) {
		await runCommand(controller, "group:delete", {
			windowKey: state.windowKey,
			groupId,
			mode: "delete",
		});
	}
}

async function runCommand(
	controller: ACGroupTreeController,
	command: string,
	args: Record<string, unknown>,
): Promise<CommandResponse> {
	return controller.handleCommand({
		type: "acgrouptree:command",
		command,
		args,
	});
}

async function createGroup(
	controller: ACGroupTreeController,
	windowKey: string,
	title: string,
	color: GroupColor,
	parentId?: NodeId,
	tabIds: NodeId[] = [],
): Promise<NodeId> {
	const response = await runCommand(controller, "group:create", {
		windowKey,
		title,
		color,
		...(parentId ? { parentId } : {}),
		tabIds,
	});
	if (!response.ok) throw new Error(response.error);
	const data = response.data as { groupId?: unknown } | undefined;
	if (typeof data?.groupId !== "string") {
		throw new Error("group:create did not return a group ID");
	}
	return data.groupId;
}

async function createGroups(
	controller: ACGroupTreeController,
	windowKey: string,
	groups: DemoGroupSpec[],
	parentId: NodeId | undefined,
	createdTabs: CreatedTab[],
	nodeByTabId: Map<number, NodeId>,
	groupIds: Map<DemoGroupSpec, NodeId>,
): Promise<void> {
	for (const group of groups) {
		const expectedTabCount = group.tabs?.length ?? 0;
		const directTabs = createdTabs.filter(
			(created) => created.group === group,
		);
		const tabNodeIds = directTabs
			.map((created) => nodeByTabId.get(created.tab.id))
			.filter((nodeId): nodeId is NodeId => Boolean(nodeId));
		if (tabNodeIds.length !== expectedTabCount) {
			throw new Error(`Could not map every tab in ${group.title}`);
		}
		const groupId = await createGroup(
			controller,
			windowKey,
			group.title,
			group.color,
			parentId,
			tabNodeIds,
		);
		groupIds.set(group, groupId);
		if (group.collapsed) {
			const response = await runCommand(controller, "group:collapse", {
				windowKey,
				groupId,
				collapsed: true,
			});
			if (!response.ok) throw new Error(response.error);
		}
		await createGroups(
			controller,
			windowKey,
			group.groups ?? [],
			groupId,
			createdTabs,
			nodeByTabId,
			groupIds,
		);
	}
}

async function applyDemoTags(
	controller: ACGroupTreeController,
	windowKey: string,
	groups: DemoGroupSpec[],
	groupIds: Map<DemoGroupSpec, NodeId>,
	createdTabs: CreatedTab[],
	nodeByTabId: Map<number, NodeId>,
): Promise<void> {
	async function addGroupTags(nodes: DemoGroupSpec[]): Promise<void> {
		for (const group of nodes) {
			const groupId = groupIds.get(group);
			if (groupId)
				await addTags(controller, windowKey, groupId, group.tags);
			await addGroupTags(group.groups ?? []);
		}
	}
	await addGroupTags(groups);
	for (const created of createdTabs) {
		const tabNodeId = nodeByTabId.get(created.tab.id);
		if (tabNodeId) {
			await addTags(controller, windowKey, tabNodeId, created.spec.tags);
		}
	}
}

async function addTags(
	controller: ACGroupTreeController,
	windowKey: string,
	nodeId: NodeId,
	tags: string[] | undefined,
): Promise<void> {
	for (const tag of tags ?? []) {
		const response = await runCommand(controller, "tag:add", {
			windowKey,
			nodeId,
			tag,
			scope: "tab",
		});
		if (!response.ok) throw new Error(response.error);
	}
}

async function readState(
	controller: ACGroupTreeController,
	windowId: number,
): Promise<PublicState> {
	const response = await runCommand(controller, "state:get", { windowId });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

async function waitForTabs(
	controller: ACGroupTreeController,
	windowId: number,
	expectedTabIds: number[],
): Promise<PublicState> {
	const deadline = Date.now() + 10_000;
	let lastError: unknown;
	while (Date.now() < deadline) {
		try {
			await controller.refreshWindow(windowId);
			const state = await readState(controller, windowId);
			const tree = state.state.windows[state.windowKey];
			const presentTabIds = new Set(
				Object.values(tree.nodes)
					.filter(isTab)
					.map((node) => node.tabId),
			);
			if (expectedTabIds.every((tabId) => presentTabIds.has(tabId))) {
				return state;
			}
		} catch (error) {
			lastError = error;
		}
		await delay(50);
	}
	throw new Error(
		`Timed out waiting for demo tabs${
			lastError ? `: ${String(lastError)}` : ""
		}`,
	);
}

function delay(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}
