import type { NodeId, TabNode, WindowKey, WindowTree } from "./types";
import { isGroup, isTab } from "./types";

export interface RestoreLiveTab {
	id: number;
	index: number;
	url: string;
	title: string;
	pinned: boolean;
}

export interface RestoreLiveWindow {
	id: number;
	tabs: RestoreLiveTab[];
}

export interface SessionRestoreMatch {
	windowMatches: Array<{ windowId: number; windowKey: WindowKey }>;
	tabMatches: Array<{ tabId: number; nodeId: NodeId }>;
}

interface TabPair {
	live: RestoreLiveTab;
	node: TabNode;
	nodeOrder: number;
	score: number;
}

const MIN_WINDOW_SCORE = 30;

function normalizedUrl(url: string): string {
	return url.trim();
}

function withoutHash(url: string): string {
	const index = url.indexOf("#");
	return index === -1 ? url : url.slice(0, index);
}

function withoutTrailingSlash(url: string): string {
	return url.length > 1 && url.endsWith("/") ? url.slice(0, -1) : url;
}

function scoreTabPair(live: RestoreLiveTab, node: TabNode): number {
	const liveUrl = normalizedUrl(live.url);
	const nodeUrl = normalizedUrl(node.url);
	let score = 0;
	if (liveUrl && nodeUrl) {
		if (liveUrl === nodeUrl) {
			score += 100;
		} else if (
			withoutTrailingSlash(liveUrl) === withoutTrailingSlash(nodeUrl)
		) {
			score += 92;
		} else if (withoutHash(liveUrl) === withoutHash(nodeUrl)) {
			score += 88;
		}
	}
	const liveTitle = live.title.trim();
	const nodeTitle = node.title.trim();
	if (liveTitle && nodeTitle) {
		if (liveTitle === nodeTitle) {
			score += 30;
		} else if (
			liveTitle.toLocaleLowerCase() === nodeTitle.toLocaleLowerCase()
		) {
			score += 22;
		}
	}
	if (score === 0) return 0;
	if (live.pinned === node.pinned) score += 6;
	else score -= 10;
	return Math.max(0, score);
}

function collectTreeTabs(tree: WindowTree): TabNode[] {
	const tabs: TabNode[] = [];
	const seen = new Set<NodeId>();
	const visit = (nodeId: NodeId): void => {
		if (seen.has(nodeId)) return;
		seen.add(nodeId);
		const node = tree.nodes[nodeId];
		if (!node) return;
		if (isTab(node)) {
			tabs.push(node);
			return;
		}
		if (isGroup(node)) {
			for (const childId of node.children) visit(childId);
		}
	};
	for (const nodeId of tree.root) visit(nodeId);
	for (const node of Object.values(tree.nodes)) {
		if (isTab(node) && !seen.has(node.id)) tabs.push(node);
	}
	return tabs;
}

function matchTabs(
	liveTabs: RestoreLiveTab[],
	treeTabs: TabNode[],
): { pairs: TabPair[]; totalScore: number } {
	const liveById = new Map(liveTabs.map((tab) => [tab.id, tab]));
	const candidates: TabPair[] = [];
	for (const live of liveTabs) {
		for (let order = 0; order < treeTabs.length; order += 1) {
			const node = treeTabs[order];
			const score = scoreTabPair(live, node);
			if (score > 0) {
				candidates.push({ live, node, nodeOrder: order, score });
			}
		}
	}
	candidates.sort((left, right) => {
		if (right.score !== left.score) return right.score - left.score;
		if (left.live.index !== right.live.index) {
			return left.live.index - right.live.index;
		}
		if (left.nodeOrder !== right.nodeOrder) {
			return left.nodeOrder - right.nodeOrder;
		}
		return left.node.id.localeCompare(right.node.id);
	});
	const usedLive = new Set<number>();
	const usedNode = new Set<NodeId>();
	const pairs: TabPair[] = [];
	let totalScore = 0;
	for (const candidate of candidates) {
		if (!liveById.has(candidate.live.id)) continue;
		if (
			usedLive.has(candidate.live.id) ||
			usedNode.has(candidate.node.id)
		) {
			continue;
		}
		usedLive.add(candidate.live.id);
		usedNode.add(candidate.node.id);
		pairs.push(candidate);
		totalScore += candidate.score;
	}
	return { pairs, totalScore };
}

/**
 * Best-effort identity restore for browsers without persistent per-tab session
 * values. Matches live windows and tabs to persisted trees by URL, title,
 * pinned state, and display order. Ambiguous window matches are skipped so
 * tags are never moved onto an unrelated window.
 */
export function matchSessionRestore(
	windows: Record<WindowKey, WindowTree>,
	liveWindows: RestoreLiveWindow[],
): SessionRestoreMatch {
	const persisted = Object.values(windows)
		.filter((tree) => !tree.isPrivate)
		.map((tree) => ({ tree, tabs: collectTreeTabs(tree) }))
		.filter((entry) => entry.tabs.length > 0);
	const live = liveWindows
		.filter((window) => window.tabs.length > 0)
		.map((window) => ({
			window,
			tabs: [...window.tabs].sort((a, b) => a.index - b.index),
		}));
	const tabMatches: SessionRestoreMatch["tabMatches"] = [];
	const windowMatches: SessionRestoreMatch["windowMatches"] = [];
	if (persisted.length === 0 || live.length === 0) {
		return { windowMatches, tabMatches };
	}

	const candidates: Array<{
		windowId: number;
		treeIndex: number;
		score: number;
		pairs: TabPair[];
	}> = [];
	for (const liveWindow of live) {
		const scored = persisted.map((entry, treeIndex) => {
			const matched = matchTabs(liveWindow.tabs, entry.tabs);
			return {
				treeIndex,
				score: matched.totalScore / liveWindow.tabs.length,
				pairs: matched.pairs,
			};
		});
		scored.sort((left, right) => right.score - left.score);
		const best = scored[0];
		const second = scored[1];
		if (!best || best.score < MIN_WINDOW_SCORE) continue;
		if (second && best.score - second.score < 0.0001) continue;
		candidates.push({
			windowId: liveWindow.window.id,
			treeIndex: best.treeIndex,
			score: best.score,
			pairs: best.pairs,
		});
	}

	candidates.sort((left, right) => {
		if (right.score !== left.score) return right.score - left.score;
		return left.windowId - right.windowId;
	});
	const usedWindows = new Set<number>();
	const usedTrees = new Set<number>();
	for (const candidate of candidates) {
		if (
			usedWindows.has(candidate.windowId) ||
			usedTrees.has(candidate.treeIndex)
		) {
			continue;
		}
		usedWindows.add(candidate.windowId);
		usedTrees.add(candidate.treeIndex);
		const entry = persisted[candidate.treeIndex];
		windowMatches.push({
			windowId: candidate.windowId,
			windowKey: entry.tree.windowKey,
		});
		for (const pair of candidate.pairs) {
			tabMatches.push({ tabId: pair.live.id, nodeId: pair.node.id });
		}
	}
	return { windowMatches, tabMatches };
}
