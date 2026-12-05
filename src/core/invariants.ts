import { TreeInvariantError } from "./errors";
import type { AppState, NodeId, TabNode, TreeNode, WindowTree } from "./types";
import { isGroup, isTab } from "./types";

export function validateTree(tree: WindowTree): string[] {
  const violations: string[] = [];
  const seen = new Set<NodeId>();
  const rootSeen = new Set<NodeId>();

  const visit = (nodeId: NodeId, expectedParent: NodeId | null): void => {
    const node: TreeNode | undefined = tree.nodes[nodeId];
    if (!node) {
      violations.push(`Missing node ${nodeId}`);
      return;
    }
    if (seen.has(nodeId)) {
      violations.push(`Node ${nodeId} is referenced more than once`);
      return;
    }
    seen.add(nodeId);
    if (node.parentId !== expectedParent) {
      violations.push(
        `Node ${nodeId} has parentId ${String(node.parentId)} but is stored under ${String(expectedParent)}`,
      );
    }
    if (isGroup(node)) {
      const childSeen = new Set<NodeId>();
      for (const childId of node.children) {
        if (childSeen.has(childId)) {
          violations.push(`Group ${nodeId} lists child ${childId} more than once`);
        }
        childSeen.add(childId);
        visit(childId, nodeId);
      }
    }
  };

  for (const rootId of tree.root) {
    if (rootSeen.has(rootId)) {
      violations.push(`Root lists node ${rootId} more than once`);
    }
    rootSeen.add(rootId);
    visit(rootId, null);
  }

  for (const nodeId of Object.keys(tree.nodes)) {
    if (!seen.has(nodeId)) {
      violations.push(`Node ${nodeId} is orphaned`);
    }
  }

  for (const node of Object.values(tree.nodes)) {
    if (isTab(node) && node.pinned && node.parentId !== null) {
      violations.push(`Pinned tab ${node.id} is inside group ${node.parentId}`);
    }
  }

  const splitGroups = new Map<number, TabNode[]>();
  for (const node of Object.values(tree.nodes)) {
    if (isTab(node) && node.splitViewId !== null && node.splitViewId >= 0) {
      const list = splitGroups.get(node.splitViewId) ?? [];
      list.push(node);
      splitGroups.set(node.splitViewId, list);
    }
  }
  for (const [splitId, tabs] of splitGroups) {
    if (tabs.length !== 2) {
      violations.push(
        `Split view ${splitId} has ${tabs.length} tabs instead of 2`,
      );
      continue;
    }
    const [a, b] = tabs;
    if (a.parentId !== b.parentId) {
      violations.push(`Split view ${splitId} tabs have different parents`);
      continue;
    }
    const siblings =
      a.parentId === null
        ? tree.root
        : isGroup(tree.nodes[a.parentId])
          ? (tree.nodes[a.parentId] as { children: NodeId[] }).children
          : [];
    const indexA = siblings.indexOf(a.id);
    const indexB = siblings.indexOf(b.id);
    if (Math.abs(indexA - indexB) !== 1) {
      violations.push(`Split view ${splitId} tabs are not adjacent`);
    }
  }

  for (const [nativeId, treeGroupId] of Object.entries(tree.nativeGroupMap)) {
    const node = tree.nodes[treeGroupId];
    if (!node) {
      violations.push(
        `Native group map points to missing tree group ${treeGroupId}`,
      );
      continue;
    }
    if (!isGroup(node)) {
      violations.push(
        `Native group map points to non-group ${treeGroupId}`,
      );
      continue;
    }
    if (node.nativeGroupId !== Number(nativeId)) {
      violations.push(
        `Group ${treeGroupId} nativeGroupId ${String(node.nativeGroupId)} does not match map key ${nativeId}`,
      );
    }
  }

  for (const node of Object.values(tree.nodes)) {
    if (isGroup(node) && node.nativeGroupId !== null) {
      if (tree.nativeGroupMap[node.nativeGroupId] !== node.id) {
        violations.push(
          `Group ${node.id} has nativeGroupId ${node.nativeGroupId} but the map points elsewhere`,
        );
      }
    }
  }

  return violations;
}

export function assertValidTree(tree: WindowTree): void {
  const violations = validateTree(tree);
  if (violations.length > 0) {
    throw new TreeInvariantError(violations);
  }
}

export function validateAppState(state: AppState): string[] {
  const violations: string[] = [];
  for (const [windowKey, tree] of Object.entries(state.windows)) {
    if (tree.windowKey !== windowKey) {
      violations.push(
        `Window ${windowKey} tree has windowKey ${tree.windowKey}`,
      );
    }
    for (const violation of validateTree(tree)) {
      violations.push(`Window ${windowKey}: ${violation}`);
    }
  }
  return violations;
}
