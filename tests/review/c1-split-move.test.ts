import { afterEach, describe, expect, it } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { InvalidTargetError } from "@/core/errors";
import { validateTree } from "@/core/invariants";
import { deserializeState } from "@/core/persistence";
import { findTabByTabId, moveNode, moveNodeToParent } from "@/core/tree";
import { isGroup, isTab } from "@/core/types";
import type { WindowTree } from "@/core/types";
import type { PublicState } from "@/shared/messages";
import { emptyTree, withGroup, withTab } from "../core/helpers";

function splitTree(): WindowTree {
	let tree = withTab(emptyTree(), {
		id: "a",
		tabId: 1,
		splitViewId: 7,
	}).tree;
	tree = withTab(tree, {
		id: "b",
		tabId: 2,
		splitViewId: 7,
	}).tree;
	return withTab(tree, { id: "x", tabId: 3 }).tree;
}

function splitViewOf(tree: WindowTree, id: string): number | null {
	const node = tree.nodes[id];
	if (!node || !isTab(node)) throw new Error(`missing tab ${id}`);
	return node.splitViewId;
}

describe("split view moves", () => {
	it("moves a split tab together with its partner", () => {
		const tree = splitTree();

		moveNode(tree, { nodeId: "a", targetId: "x", position: "after" });

		expect(tree.root).toEqual(["x", "a", "b"]);
		expect(tree.nodes.a).toMatchObject({ parentId: null, splitViewId: 7 });
		expect(tree.nodes.b).toMatchObject({ parentId: null, splitViewId: 7 });
		expect(validateTree(tree)).toEqual([]);
	});

	it("moves both split tabs into another group", () => {
		let tree = withGroup(splitTree(), { id: "g1", title: "Work" }).tree;

		moveNode(tree, { nodeId: "b", targetId: "g1", position: "into" });

		expect(tree.nodes.g1).toMatchObject({ children: ["a", "b"] });
		expect(tree.root).toEqual(["x", "g1"]);
		expect(tree.nodes.a).toMatchObject({ parentId: "g1" });
		expect(tree.nodes.b).toMatchObject({ parentId: "g1" });
		expect(validateTree(tree)).toEqual([]);
	});

	it("rejects moving another tab between a split pair", () => {
		const before = splitTree();
		const betweenAfter = structuredClone(before);

		expect(() =>
			moveNode(betweenAfter, {
				nodeId: "x",
				targetId: "a",
				position: "after",
			}),
		).toThrow(InvalidTargetError);
		expect(betweenAfter).toEqual(before);

		const betweenBefore = structuredClone(before);
		expect(() =>
			moveNode(betweenBefore, {
				nodeId: "x",
				targetId: "b",
				position: "before",
			}),
		).toThrow(InvalidTargetError);
		expect(betweenBefore).toEqual(before);

		const byIndex = structuredClone(before);
		expect(() => moveNodeToParent(byIndex, "x", null, 1)).toThrow(
			InvalidTargetError,
		);
		expect(byIndex).toEqual(before);
	});

	it("still allows drops on either side of a split pair", () => {
		const tree = splitTree();

		moveNode(tree, { nodeId: "x", targetId: "a", position: "before" });

		expect(tree.root).toEqual(["x", "a", "b"]);
		expect(splitViewOf(tree, "a")).toBe(7);
		expect(validateTree(tree)).toEqual([]);
	});

	it("allows moving a tab after a trailing split pair", () => {
		let tree = withTab(emptyTree(), { id: "a", tabId: 1 }).tree;
		tree = withTab(tree, {
			id: "b",
			tabId: 2,
			splitViewId: 7,
		}).tree;
		tree = withTab(tree, {
			id: "c",
			tabId: 3,
			splitViewId: 7,
		}).tree;

		moveNode(tree, { nodeId: "a", targetId: "c", position: "after" });

		expect(tree.root).toEqual(["b", "c", "a"]);
		expect(validateTree(tree)).toEqual([]);
	});
});

async function command(
	controller: ACGroupTreeController,
	name: string,
	args: Record<string, unknown> = {},
) {
	return controller.handleCommand({
		type: "acgrouptree:command",
		command: name,
		args,
	});
}

async function publicState(
	controller: ACGroupTreeController,
	windowId = 1,
): Promise<PublicState> {
	const response = await command(controller, "state:get", { windowId });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		await controllers.pop()?.shutdown();
	}
});

describe("split view moves with native sync off", () => {
	it("persists a valid tree after moving a split tab", async () => {
		const api = new FakeBrowser();
		api.addWindow({ id: 1, focused: true });
		const left = api.addTab({
			windowId: 1,
			title: "Left",
			splitViewId: 7,
		});
		const right = api.addTab({
			windowId: 1,
			title: "Right",
			splitViewId: 7,
		});
		const loose = api.addTab({ windowId: 1, title: "Loose" });
		const controller = new ACGroupTreeController({
			api,
			refreshDelayMs: 0,
			persistDelayMs: 0,
		});
		controllers.push(controller);
		await controller.initialize();
		const state = await publicState(controller);
		const settings = structuredClone(state.state.settings);
		settings.behavior.syncNativeGroups = false;
		const updated = await command(controller, "settings:update", {
			settings,
		});
		expect(updated.ok).toBe(true);

		const tree = state.state.windows[state.windowKey];
		const leftNode = findTabByTabId(tree, left.id);
		const rightNode = findTabByTabId(tree, right.id);
		const looseNode = findTabByTabId(tree, loose.id);
		if (!leftNode || !rightNode || !looseNode) {
			throw new Error("missing tab nodes");
		}
		const moved = await command(controller, "node:move", {
			windowKey: state.windowKey,
			nodeId: leftNode.id,
			targetId: looseNode.id,
			position: "after",
		});
		expect(moved.ok).toBe(true);
		await controller.flush();

		const stored = await api.storage.local.get("acgrouptree.state.v1");
		const raw = stored["acgrouptree.state.v1"];
		expect(typeof raw).toBe("string");
		const restored = deserializeState(raw);
		const restoredTree = restored.windows[state.windowKey];
		expect(restoredTree).toBeDefined();
		expect(validateTree(restoredTree)).toEqual([]);
		const savedLeft = findTabByTabId(restoredTree, leftNode.tabId);
		const savedRight = findTabByTabId(restoredTree, rightNode.tabId);
		expect(savedLeft?.parentId).toBe(savedRight?.parentId);
		expect(savedLeft?.splitViewId).toBe(7);
		expect(savedRight?.splitViewId).toBe(7);
		const parentId = savedLeft?.parentId ?? null;
		const parent =
			parentId === null ? undefined : restoredTree.nodes[parentId];
		const list =
			parent && isGroup(parent) ? parent.children : restoredTree.root;
		const leftIndex = savedLeft ? list.indexOf(savedLeft.id) : -1;
		const rightIndex = savedRight ? list.indexOf(savedRight.id) : -1;
		expect(Math.abs(leftIndex - rightIndex)).toBe(1);
	});
});
