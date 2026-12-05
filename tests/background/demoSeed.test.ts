import { afterEach, describe, expect, it } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { ACGroupTreeController } from "@/background/controller";
import {
  DEMO_WORKSPACE,
  seedDemoWorkspace,
} from "@/background/demoSeed";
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

function expectedTabCount(): number {
  return (
    DEMO_WORKSPACE.reduce(
      (total, group) =>
        total +
        group.groups.reduce(
          (nestedTotal, nested) => nestedTotal + nested.tabs.length,
          0,
        ),
      0,
    ) + 1
  );
}

function expectedGroupCount(): number {
  return DEMO_WORKSPACE.reduce(
    (total, group) => total + 1 + group.groups.length,
    0,
  );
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
    expect(work).toBeDefined();
    expect(github?.parentId).toBe(work?.id);
    const githubTabs = github?.children
      .map((nodeId) => tree.nodes[nodeId])
      .filter(isTab);
    expect(githubTabs).toHaveLength(5);
  });

  it("does not duplicate a workspace that is already open", async () => {
    const { api, controller } = await initializedFixture();
    await seedDemoWorkspace(api, controller);
    const beforeTabs = (await api.tabs.query({ windowId: 1 })).length;
    const beforeState = await readState(controller);

    const seededAgain = await seedDemoWorkspace(api, controller);
    expect(seededAgain).toBe(false);
    expect((await api.tabs.query({ windowId: 1 })).length).toBe(beforeTabs);
    expect(
      Object.values(
        (await readState(controller)).state.windows[beforeState.windowKey]
          .nodes,
      ).filter(isGroup),
    ).toHaveLength(expectedGroupCount());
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
