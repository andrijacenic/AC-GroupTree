import type {
  GroupColor,
  GroupNode,
  NodeId,
  TreeNode,
  WindowTree,
} from "@/core/types";
import { isGroup, isTab } from "@/core/types";

export interface TreeRow {
  node: TreeNode;
  depth: number;
  pinned: boolean;
  isLast: boolean;
  guideColors: GroupColor[];
  childColor: GroupColor | null;
}

export interface FlattenVisibleOptions {
  /**
   * Whether a group's children should be included. Defaults to the group's
   * persisted `collapsed` flag.
   */
  isExpanded?: (group: GroupNode) => boolean;
}

/**
 * Produce the ordered list of rows a user can currently see in the sidebar.
 *
 * Pinned tabs are always rendered first, in root order, then the remaining
 * root nodes in their natural order. Groups include their children only when
 * expanded. The helper is intentionally pure so it can be tested without a
 * browser or SolidJS runtime.
 */
export function flattenVisibleTree(
  tree: WindowTree,
  options: FlattenVisibleOptions = {},
): TreeRow[] {
  const isExpanded = options.isExpanded ?? ((group: GroupNode) => !group.collapsed);
  const rows: TreeRow[] = [];
  const seen = new Set<NodeId>();

  const walk = (
    id: NodeId,
    depth: number,
    isLast: boolean,
    guideColors: GroupColor[],
  ): void => {
    if (seen.has(id)) return;
    const node = tree.nodes[id];
    if (!node) return;
    seen.add(id);
    const expanded = isGroup(node) && isExpanded(node);
    rows.push({
      node,
      depth,
      pinned: isTab(node) && node.pinned,
      isLast,
      guideColors,
      childColor:
        expanded && isGroup(node) && node.children.length > 0
          ? node.color
          : null,
    });
    if (expanded && isGroup(node)) {
      const childGuideColors = [...guideColors, node.color];
      node.children.forEach((childId, index) => {
        walk(
          childId,
          depth + 1,
          index === node.children.length - 1,
          childGuideColors,
        );
      });
    }
  };

  // Pinned tabs stay at the root in Firefox, but render them as a distinct
  // first block so they remain reachable when the tree is scrolled.
  const pinnedRootIds = tree.root.filter((id) => {
    const node = tree.nodes[id];
    return isTab(node) && node.pinned;
  });
  pinnedRootIds.forEach((id, index) => {
    walk(id, 0, index === pinnedRootIds.length - 1, []);
  });

  // Everything else follows in the user's root order. Pinned tabs are skipped
  // because they were emitted above.
  const remainingRootIds = tree.root.filter(
    (id) => !seen.has(id) && tree.nodes[id] !== undefined,
  );
  remainingRootIds.forEach((id, index) => {
    walk(id, 0, index === remainingRootIds.length - 1, []);
  });

  return rows;
}

/** Count every tab below a group, including nested groups. */
export function countGroupTabs(tree: WindowTree, groupId: NodeId): number {
  const group = tree.nodes[groupId];
  if (!group || !isGroup(group)) return 0;
  let count = 0;
  const seen = new Set<NodeId>();
  const walk = (id: NodeId): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const node = tree.nodes[id];
    if (!node) return;
    if (isTab(node)) {
      count += 1;
      return;
    }
    if (isGroup(node)) {
      for (const childId of node.children) walk(childId);
    }
  };
  for (const childId of group.children) walk(childId);
  return count;
}

/** Count all tabs and groups in a window tree. */
export function countTreeNodes(tree: WindowTree): {
  tabs: number;
  groups: number;
} {
  let tabs = 0;
  let groups = 0;
  for (const node of Object.values(tree.nodes)) {
    if (isTab(node)) tabs += 1;
    else if (isGroup(node)) groups += 1;
  }
  return { tabs, groups };
}
