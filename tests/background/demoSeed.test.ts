import { afterEach, describe, expect, it } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { ACGroupTreeController } from "@/background/controller";
import {
  DEMO_WORKSPACE,
  seedDemoWorkspace,
} from "@/background/demoSeed";
import type { DemoGroupSpec } from "@/background/demoSeed";
import { isGroup, isTab } from "@/core/types";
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
    (total, group) =>
      total + 1 + countDemoGroups(group.groups ?? []),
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
    expect(tabs.some((tab) => tab.url === "https://github.com/react/react")).toBe(
      true,
    );
    expect(tabs.find((tab) => tab.active)?.url).toBe("https://example.com/");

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
    const reference = groupNodes.find((group) => group.title === "Reference");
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
      (node) => isTab(node) && node.url === "https://app.slack.com/client",
    );
    const reactTab = Object.values(tree.nodes).find(
      (node) => isTab(node) && node.url === "https://github.com/react/react",
    );
    const scholarTab = Object.values(tree.nodes).find(
      (node) => isTab(node) && node.url === "https://scholar.google.com/",
    );
    const pwcTab = Object.values(tree.nodes).find(
      (node) => isTab(node) && node.url === "https://paperswithcode.com/",
    );
    expect(slackTab?.tags).toEqual(expect.arrayContaining(["chat", "team"]));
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
    expect(tabs.some((tab) => tab.url === "https://example.org/keep-me")).toBe(
      false,
    );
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
      Object.values(state.state.windows[state.windowKey].nodes).filter(isGroup),
    ).toHaveLength(expectedGroupCount());
  });
});
