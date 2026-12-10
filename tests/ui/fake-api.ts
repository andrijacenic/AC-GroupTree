import { createRoot } from "solid-js";
import { createSidebarStore } from "@/sidebar/store";
import type { SidebarApi } from "@/sidebar/api";
import {
	cloneWindowTree,
	createGroup as createTreeGroup,
	createTab as createTreeTab,
	getDescendantGroups,
	moveNode as moveTreeNode,
} from "@/core/tree";
import type { PublicState } from "@/shared/messages";

export interface RecordedCommand {
	command: string;
	args: Record<string, unknown>;
}

export interface FakeApiOptions {
	deferCommand?: (command: string, args: Record<string, unknown>) => boolean;
	failCommands?: string[];
	deferStateGet?: boolean;
}

export function createFakeApi(
	initialState: PublicState,
	options: FakeApiOptions = {},
): {
	api: SidebarApi;
	emitState: (next: PublicState) => void;
	sent: RecordedCommand[];
	sidebarClosed: () => boolean;
	releaseDeferred: () => void;
	stateGetCount: () => number;
} {
	let current = initialState;
	let sidebarClosed = false;
	let createdGroupCount = 0;
	let stateGetCount = 0;
	const listeners = new Set<(state: PublicState) => void>();
	const sent: RecordedCommand[] = [];
	const deferred: Array<() => void> = [];
	const api = {
		available: true,
		send: async (command: string, args: Record<string, unknown> = {}) => {
			sent.push({ command, args });
			if (options.failCommands?.includes(command)) {
				return { ok: false, error: `Command ${command} failed` };
			}
			if (options.deferCommand?.(command, args)) {
				await new Promise<void>((resolve) => deferred.push(resolve));
			}
			if (command === "group:collapse") {
				const groupId = String(args.groupId);
				const collapsed = args.collapsed === true;
				const tree = cloneWindowTree(current.state.windows.w1);
				const group = tree.nodes[groupId];
				if (group && group.kind === "group") {
					const targetIds =
						args.scope === "all"
							? Object.values(tree.nodes)
									.filter((node) => node.kind === "group")
									.map((node) => node.id)
							: args.scope === "descendants"
								? getDescendantGroups(tree, groupId).map(
										(node) => node.id,
									)
								: [groupId];
					for (const targetId of targetIds) {
						const target = tree.nodes[targetId];
						if (target && target.kind === "group") {
							tree.nodes[targetId] = { ...target, collapsed };
						}
					}
				}
				current = {
					...current,
					state: {
						...current.state,
						windows: { ...current.state.windows, w1: tree },
					},
				};
			} else if (
				command === "tab:setPinned" ||
				command === "tab:setMuted"
			) {
				const tree = cloneWindowTree(current.state.windows.w1);
				const tabId = Number(args.tabId);
				const pinned = command === "tab:setPinned";
				const value = (pinned ? args.pinned : args.muted) === true;
				for (const node of Object.values(tree.nodes)) {
					if (node.kind !== "tab" || node.tabId !== tabId) continue;
					tree.nodes[node.id] = pinned
						? { ...node, pinned: value }
						: { ...node, muted: value };
				}
				current = {
					...current,
					state: {
						...current.state,
						windows: { ...current.state.windows, w1: tree },
					},
				};
			} else if (command === "group:setDetached") {
				const tree = cloneWindowTree(current.state.windows.w1);
				const groupId = String(args.groupId);
				const group = tree.nodes[groupId];
				if (group && group.kind === "group") {
					tree.nodes[groupId] = {
						...group,
						detached: args.detached === true,
					};
				}
				current = {
					...current,
					state: {
						...current.state,
						windows: { ...current.state.windows, w1: tree },
					},
				};
			} else if (command === "group:create") {
				const tree = cloneWindowTree(current.state.windows.w1);
				const id =
					createdGroupCount === 0
						? "g-new"
						: `g-new-${createdGroupCount + 1}`;
				createdGroupCount += 1;
				const created = createTreeGroup(tree, {
					id,
					title: "New group",
					parentId:
						typeof args.parentId === "string"
							? args.parentId
							: null,
				});
				current = {
					...current,
					state: {
						...current.state,
						windows: { ...current.state.windows, w1: created.tree },
					},
				};
				return {
					ok: true,
					data: { groupId: created.group.id },
					publicState: current,
				};
			} else if (command === "tab:create") {
				const tree = cloneWindowTree(current.state.windows.w1);
				const created = createTreeTab(tree, {
					id: "t-new",
					tabId: 100,
					title: "New tab",
					url: "about:newtab",
					parentId:
						typeof args.parentId === "string"
							? args.parentId
							: null,
				});
				current = {
					...current,
					state: {
						...current.state,
						windows: { ...current.state.windows, w1: created.tree },
					},
				};
				return {
					ok: true,
					data: { tabId: created.tab.tabId, nodeId: created.tab.id },
					publicState: current,
				};
			} else if (
				command === "node:move" &&
				(args.position === "before" ||
					args.position === "after" ||
					args.position === "into")
			) {
				const tree = moveTreeNode(
					cloneWindowTree(current.state.windows.w1),
					{
						nodeId: String(args.nodeId),
						targetId: String(args.targetId),
						position: args.position,
					},
				);
				current = {
					...current,
					state: {
						...current.state,
						windows: { ...current.state.windows, w1: tree },
					},
				};
				return { ok: true, publicState: current };
			}
			return { ok: true, publicState: current };
		},
		currentWindowId: async () => 1,
		closeSidebar: async () => {
			sidebarClosed = true;
		},
		getState: async () => {
			stateGetCount += 1;
			const snapshot = current;
			if (options.deferStateGet) {
				await new Promise<void>((resolve) => deferred.push(resolve));
			}
			return { ok: true, publicState: snapshot };
		},
		subscribe: (listener: (state: PublicState) => void) => {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	} as unknown as SidebarApi;
	return {
		api,
		emitState: (next) => {
			current = next;
			for (const listener of listeners) listener(next);
		},
		sent,
		sidebarClosed: () => sidebarClosed,
		stateGetCount: () => stateGetCount,
		releaseDeferred: () => {
			for (const resolve of deferred.splice(0)) resolve();
		},
	};
}

export function createTestStore(
	initialState: PublicState,
	options: FakeApiOptions = {},
) {
	const fake = createFakeApi(initialState, options);
	let dispose!: () => void;
	const store = createRoot((cleanup) => {
		dispose = cleanup;
		return createSidebarStore(fake.api);
	});
	const stop = store.start();
	return {
		store,
		sent: fake.sent,
		emitState: fake.emitState,
		sidebarClosed: fake.sidebarClosed,
		stateGetCount: fake.stateGetCount,
		releaseDeferred: fake.releaseDeferred,
		cleanup: () => {
			stop();
			dispose();
		},
	};
}
