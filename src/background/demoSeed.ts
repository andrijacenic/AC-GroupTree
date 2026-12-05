import type { BrowserApi, BrowserTab } from "@/browser/api";
import type { ACGroupTreeController } from "@/background/controller";
import type { GroupColor, NodeId } from "@/core/types";
import { isGroup, isTab } from "@/core/types";
import type { CommandResponse, PublicState } from "@/shared/messages";

interface DemoTabSpec {
  url: string;
}

interface DemoNestedGroupSpec {
  title: string;
  color: GroupColor;
  tabs: DemoTabSpec[];
}

interface DemoGroupSpec {
  title: string;
  color: GroupColor;
  groups: DemoNestedGroupSpec[];
}

interface CreatedTab {
  group: string;
  nestedGroup: string;
  tab: BrowserTab;
}

const SCRATCH_URL = "https://example.com/";

export const DEMO_WORKSPACE: DemoGroupSpec[] = [
  {
    title: "Work",
    color: "blue",
    groups: [
      {
        title: "GitHub",
        color: "purple",
        tabs: [
          { url: "https://github.com/react/react" },
          { url: "https://github.com/torvalds/linux" },
          { url: "https://github.com/microsoft/vscode" },
          { url: "https://github.com/rust-lang/rust" },
          { url: "https://github.com/vercel/next.js" },
        ],
      },
      {
        title: "Google Workspace",
        color: "green",
        tabs: [
          { url: "https://mail.google.com/" },
          { url: "https://calendar.google.com/" },
          { url: "https://drive.google.com/" },
        ],
      },
    ],
  },
  {
    title: "Research",
    color: "cyan",
    groups: [
      {
        title: "Papers",
        color: "purple",
        tabs: [
          { url: "https://arxiv.org/" },
          { url: "https://scholar.google.com/" },
          { url: "https://huggingface.co/papers" },
        ],
      },
      {
        title: "Reference",
        color: "gray",
        tabs: [
          { url: "https://developer.mozilla.org/" },
          { url: "https://www.wikipedia.org/" },
        ],
      },
    ],
  },
  {
    title: "News",
    color: "orange",
    groups: [
      {
        title: "Tech News",
        color: "red",
        tabs: [
          { url: "https://news.ycombinator.com/" },
          { url: "https://techcrunch.com/" },
        ],
      },
      {
        title: "Communities",
        color: "yellow",
        tabs: [
          { url: "https://lobste.rs/" },
          { url: "https://www.reddit.com/r/programming/" },
        ],
      },
    ],
  },
];

export async function seedDemoWorkspace(
  api: BrowserApi,
  controller: ACGroupTreeController,
): Promise<boolean> {
  const window = await api.windows.getLastFocused({ windowTypes: ["normal"] });
  const existingTabs = await api.tabs.query({ windowId: window.id });
  if (!isFreshWindow(existingTabs)) return false;

  const initialState = await readState(controller, window.id);
  await clearGroups(controller, initialState);
  await controller.refreshWindow(window.id);

  const createdTabs: CreatedTab[] = [];
  let removedStarterTab = false;
  try {
    for (const group of DEMO_WORKSPACE) {
      for (const nested of group.groups) {
        for (const spec of nested.tabs) {
          const tab = await api.tabs.create({
            windowId: window.id,
            url: spec.url,
            active: false,
          });
          createdTabs.push({
            group: group.title,
            nestedGroup: nested.title,
            tab,
          });
        }
      }
    }

    await api.tabs.create({
      windowId: window.id,
      url: SCRATCH_URL,
      active: true,
    });
    await api.tabs.remove(existingTabs[0]!.id);
    removedStarterTab = true;

    const expectedTabIds = createdTabs.map((created) => created.tab.id);
    const state = await waitForTabs(controller, window.id, expectedTabIds);
    const tree = state.state.windows[state.windowKey];
    const nodeByTabId = new Map<number, NodeId>();
    for (const node of Object.values(tree.nodes)) {
      if (isTab(node)) nodeByTabId.set(node.tabId, node.id);
    }

    for (const group of DEMO_WORKSPACE) {
      const topGroupId = await createGroup(
        controller,
        state.windowKey,
        group.title,
        group.color,
      );
      for (const nested of group.groups) {
        const tabNodeIds = createdTabs
          .filter(
            (created) =>
              created.group === group.title &&
              created.nestedGroup === nested.title,
          )
          .map((created) => nodeByTabId.get(created.tab.id))
          .filter((nodeId): nodeId is NodeId => Boolean(nodeId));
        if (tabNodeIds.length !== nested.tabs.length) {
          throw new Error(`Could not map every tab in ${nested.title}`);
        }
        await createGroup(
          controller,
          state.windowKey,
          nested.title,
          nested.color,
          topGroupId,
          tabNodeIds,
        );
      }
    }

    await controller.refreshWindow(window.id);
    return true;
  } catch (error) {
    if (createdTabs.length > 0) {
      await api.tabs
        .remove(createdTabs.map((created) => created.tab.id))
        .catch(() => {});
    }
    if (removedStarterTab) {
      await api.tabs
        .create({
          windowId: window.id,
          url: "about:blank",
          active: true,
        })
        .catch(() => {});
    }
    throw error;
  }
}

function isFreshWindow(tabs: BrowserTab[]): boolean {
  if (tabs.length !== 1) return false;
  const url = tabs[0]?.url ?? "";
  return url === "about:blank" || url === "about:newtab" || url === "about:home";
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

async function readState(
  controller: ACGroupTreeController,
  windowId: number,
): Promise<PublicState> {
  const response = await runCommand(controller, "state:get", { windowId });
  if (!response.ok || !response.publicState) {
    throw new Error(
      response.ok ? "missing public state" : response.error,
    );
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
