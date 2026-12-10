# AC-GroupTree Test Plan

| Field             | Value                                        |
| ----------------- | -------------------------------------------- |
| Status            | Draft v0.1                                   |
| Date              | 2026-12-05                                   |
| Applies to        | AC-GroupTree v0.1                            |
| Test runner       | Vitest                                       |
| Component testing | `@solidjs/testing-library` + happy-dom       |
| Property testing  | fast-check                                   |
| End-to-end        | Selenium WebDriver for Firefox + geckodriver |
| Extension build   | Vite + `web-ext`                             |
| CI                | GitHub Actions on Linux                      |

This plan is the detailed companion to section 17 of [SPEC.md](../SPEC.md). It covers pure unit tests, property tests, component tests, real-Firefox end-to-end tests, manual QA, accessibility, performance, and privacy.

The example test extension ID `tabnest-test@local` is historical. Current
builds use `acgrouptree@andrijacenic.github.io`.

---

## 1. Objectives

1. Prove that the recursive tree model is correct and cannot be corrupted by normal operations.
2. Prove that the native projection is deterministic and idempotent.
3. Prove that native browser actions are adopted without event loops or data loss.
4. Prove that persistence survives restart and session restore.
5. Prove that tags and search behave correctly with inherited and URL-scoped tags.
6. Prove that the sidebar is usable with a mouse, keyboard, and screen reader.
7. Prove that the extension works in both native tab orientations.
8. Catch regressions in the most fragile area, native reconciliation, before manual testing.

---

## 2. Test levels

| Level       | Scope                                    | Speed                    | Runs on                     |
| ----------- | ---------------------------------------- | ------------------------ | --------------------------- |
| Unit        | Pure functions in `src/core`             | Milliseconds             | Every save and CI           |
| Property    | Random trees and operations              | Seconds                  | CI                          |
| Component   | SolidJS components with fake state       | Hundreds of milliseconds | Every save and CI           |
| Integration | Real Firefox, real extension             | Tens of seconds          | CI and release              |
| Manual      | Visual, theme, screen reader, edge cases | Minutes                  | Release and Firefox changes |

The test pyramid is intentionally top-light. Most behaviour is covered by unit and component tests. End-to-end tests focus on the native API seams that fakes cannot prove.

---

## 3. Test environment

### 3.1 Local prerequisites

- Node.js 22 LTS or later.
- npm 10 or later.
- Firefox 161 or later. The development machine currently has Firefox 161. Firefox 139 to 160 is untested.
- Firefox Developer Edition or Nightly for restart-persistence tests. Release Firefox rejects persistent unsigned installs.
- geckodriver matching Firefox.
- `web-ext` CLI.

### 3.2 Commands

```bash
npm run typecheck        # tsc --noEmit
npm run lint             # web-ext lint
npm test                 # Vitest unit, property, and component tests
npm run test:watch       # Vitest watch mode
npm run test:coverage    # Vitest with coverage
npm run test:e2e         # Selenium end-to-end suite
npm run test:e2e:restart # Browser restart and session restore
npm run test:e2e:newtab  # Real-Firefox new-tab inheritance
npm run build            # production build
npm run package          # reproducible zip via scripts/package-extension.mjs
npm run verify           # typecheck + format + tests + build + demo + lint + repro
```

---

## 4. Unit test matrix

### 4.1 Tree operations (`src/core/tree.ts`)

| ID         | Case                                      | Expected                                                                 |
| ---------- | ----------------------------------------- | ------------------------------------------------------------------------ |
| U-TREE-001 | Create a top-level group                  | Group appears once at the end of the root.                               |
| U-TREE-002 | Create a subgroup                         | Group appears once at the end of the parent's children.                  |
| U-TREE-003 | Add a tab to a group                      | Tab appears once in the target group and is removed from its old parent. |
| U-TREE-004 | Move a tab before a sibling               | Order changes, parent unchanged.                                         |
| U-TREE-005 | Move a tab after a sibling                | Order changes, parent unchanged.                                         |
| U-TREE-006 | Move a tab into a group                   | Parent changes, order appended or inserted at the requested index.       |
| U-TREE-007 | Move a group into another group           | Parent changes, subtree moves as a block.                                |
| U-TREE-008 | Move a group into its own descendant      | Throws `CycleError`, state unchanged.                                    |
| U-TREE-009 | Move a node to its current position       | No-op, revision unchanged.                                               |
| U-TREE-010 | Reorder multiple selected nodes           | Relative order preserved, all nodes moved.                               |
| U-TREE-011 | Delete an empty group                     | Node removed, parent order updated.                                      |
| U-TREE-012 | Delete a group with children and reparent | Children promoted to the parent at the group's index.                    |
| U-TREE-013 | Delete a group with children and delete   | Whole subtree removed.                                                   |
| U-TREE-014 | Collapse a group                          | `collapsed` true, descendants hidden by selector, children unchanged.    |
| U-TREE-015 | Expand a group                            | `collapsed` false.                                                       |
| U-TREE-016 | Group selected tabs with a common parent  | New group created under that parent.                                     |
| U-TREE-017 | Group selected tabs across parents        | New group created at the root.                                           |
| U-TREE-018 | Path generation                           | Returns `Work / Project Alpha` with stable separators.                   |
| U-TREE-019 | Descendant tab count                      | Counts tabs only, not subgroups.                                         |
| U-TREE-020 | Deep copy safety                          | Operations do not mutate the input state.                                |

### 4.2 Invariants (`src/core/invariants.ts`)

| ID        | Case                                | Expected                     |
| --------- | ----------------------------------- | ---------------------------- |
| U-INV-001 | Node appears in two children arrays | `DuplicateNodeError`.        |
| U-INV-002 | Node missing from all parents       | `OrphanNodeError`.           |
| U-INV-003 | Parent ID mismatch                  | `ParentMismatchError`.       |
| U-INV-004 | Group cycle                         | `CycleError`.                |
| U-INV-005 | Pinned tab inside a group           | `PinnedTabGroupedError`.     |
| U-INV-006 | Split pair separated                | `SplitViewSeparatedError`.   |
| U-INV-007 | Duplicate native group ID           | `DuplicateNativeGroupError`. |
| U-INV-008 | Valid tree                          | No error.                    |

### 4.3 Projection (`src/core/projection.ts`)

| ID         | Case                                               | Expected                                                              |
| ---------- | -------------------------------------------------- | --------------------------------------------------------------------- |
| U-PROJ-001 | Top-level group with direct tabs                   | One native group containing those tabs in order.                      |
| U-PROJ-002 | Top-level group with direct tabs and nested groups | One native group containing all descendant tabs in depth-first order. |
| U-PROJ-003 | Nested group only                                  | No separate native group. Tabs belong to the top-level ancestor.      |
| U-PROJ-004 | Empty top-level group                              | No native group.                                                      |
| U-PROJ-005 | Loose tabs at root                                 | Ungrouped, interleaved in root order.                                 |
| U-PROJ-006 | Pinned tab at root                                 | Excluded from native groups.                                          |
| U-PROJ-007 | Pinned tab inside a group in state                 | Invariant error before projection.                                    |
| U-PROJ-008 | Split-view pair                                    | Both tabs stay adjacent in the same native group.                     |
| U-PROJ-009 | Group moved from nested to root                    | New native group created.                                             |
| U-PROJ-010 | Group moved from root to nested                    | Its native group is dissolved and tabs join the new ancestor.         |
| U-PROJ-011 | Two adjacent top-level groups                      | Two native groups in root order.                                      |
| U-PROJ-012 | Native group order mismatch                        | Move plan reorders the groups.                                        |
| U-PROJ-013 | Native tab order mismatch                          | Move plan reorders tabs.                                              |
| U-PROJ-014 | Projection run twice                               | Second run produces zero operations.                                  |
| U-PROJ-015 | 500 tabs, 50 groups                                | Projection completes under 1 second in the benchmark.                 |

### 4.4 Native order adoption (`src/core/native-order.ts`)

| ID        | Case                                              | Expected                                           |
| --------- | ------------------------------------------------- | -------------------------------------------------- |
| U-ORD-001 | Native tab reorder inside the same subgroup range | Tab order updates within the subgroup.             |
| U-ORD-002 | Tab moved into another subgroup's range           | Tab moves into that subgroup.                      |
| U-ORD-003 | Tab moved between subgroups                       | Tab becomes a direct child of the top-level group. |
| U-ORD-004 | Subgroup range moved as a block                   | Subgroup order updates.                            |
| U-ORD-005 | Native group order change                         | Root order updates.                                |
| U-ORD-006 | Native ungroup of one tab                         | Tab moves to root at the native index.             |
| U-ORD-007 | Native grouping of a nested tab into a new group  | Tab is promoted to the new top-level group.        |

### 4.5 Tags (`src/core/tags.ts`)

| ID        | Case                          | Expected                                                |
| --------- | ----------------------------- | ------------------------------------------------------- |
| U-TAG-001 | Normalize `Read Later`        | `read-later`.                                           |
| U-TAG-002 | Normalize `#Project/Alpha`    | `project/alpha`.                                        |
| U-TAG-003 | Normalize `C++`               | `c`.                                                    |
| U-TAG-004 | Normalize whitespace          | Trimmed and collapsed.                                  |
| U-TAG-005 | Reject empty tag              | Returns validation error.                               |
| U-TAG-006 | Reject tag over 32 characters | Returns validation error.                               |
| U-TAG-007 | Reject more than 20 tags      | Returns validation error.                               |
| U-TAG-008 | Deduplicate tags              | Only one instance stored.                               |
| U-TAG-009 | Add URL-scoped tag            | URL registry updated, tab not directly tagged.          |
| U-TAG-010 | Add tab-scoped tag            | Tab node updated.                                       |
| U-TAG-011 | Inherited group tags          | Effective tags include ancestors.                       |
| U-TAG-012 | Inherited URL tags            | Effective tags include URL tags when enabled.           |
| U-TAG-013 | Rename tag                    | Every binding updated in one transaction.               |
| U-TAG-014 | Merge tag                     | Source bindings become destination, duplicates removed. |
| U-TAG-015 | Delete tag                    | Every binding removed.                                  |
| U-TAG-016 | Deterministic tag colour      | Same tag name yields same colour.                       |
| U-TAG-017 | Tag with Unicode letters      | Accepted and normalized.                                |
| U-TAG-018 | Tag with emoji                | Rejected or stripped consistently.                      |

### 4.6 Query parser (`src/core/query-parser.ts`)

| ID       | Case                    | Expected                      |
| -------- | ----------------------- | ----------------------------- |
| U-QP-001 | `react hooks`           | Two plain terms.              |
| U-QP-002 | `@read-later`           | Tag term `read-later`.        |
| U-QP-003 | `tag:read-later`        | Tag term `read-later`.        |
| U-QP-004 | `group:"project alpha"` | Group phrase `project alpha`. |
| U-QP-005 | `site:github.com`       | Site term.                    |
| U-QP-006 | `is:tab`                | Type filter tab.              |
| U-QP-007 | `is:pinned`             | Flag filter pinned.           |
| U-QP-008 | `-@done`                | Excluded tag.                 |
| U-QP-009 | `"design doc"`          | Phrase term.                  |
| U-QP-010 | `foo:bar`               | Plain text, not an error.     |
| U-QP-011 | Unclosed quote          | Treated as text, no crash.    |
| U-QP-012 | Whitespace only         | Empty query.                  |

### 4.7 Search (`src/core/search.ts`)

| ID         | Case                    | Expected                         |
| ---------- | ----------------------- | -------------------------------- |
| U-SRCH-001 | Exact title match       | Ranked first.                    |
| U-SRCH-002 | Title prefix            | Ranked above fuzzy.              |
| U-SRCH-003 | Tag exact match         | Tab returned.                    |
| U-SRCH-004 | Group tag match         | Group returned.                  |
| U-SRCH-005 | Group path match        | Tab returned with breadcrumb.    |
| U-SRCH-006 | URL match               | Tab returned.                    |
| U-SRCH-007 | Site filter             | Only matching hosts.             |
| U-SRCH-008 | Fuzzy typo              | Correct tab returned.            |
| U-SRCH-009 | Exclusion               | Excluded tag absent.             |
| U-SRCH-010 | `is:group`              | Only groups returned.            |
| U-SRCH-011 | All-windows scope       | Results from both windows.       |
| U-SRCH-012 | Current-window scope    | Only current window results.     |
| U-SRCH-013 | Result limit            | At most the configured limit.    |
| U-SRCH-014 | Deterministic tie-break | Same order across runs.          |
| U-SRCH-015 | Empty query             | No search performed, tree shown. |
| U-SRCH-016 | No matches              | Empty result list, no error.     |
| U-SRCH-017 | 5,000 tabs benchmark    | Under 50ms after index build.    |

### 4.8 Persistence (`src/core/persistence.ts`)

| ID         | Case                             | Expected                                        |
| ---------- | -------------------------------- | ----------------------------------------------- |
| U-PERS-001 | Serialize and deserialize a tree | Deep equal, runtime fields removed.             |
| U-PERS-002 | Serialize a tree with tags       | Tags preserved.                                 |
| U-PERS-003 | Migrate v1 to v2                 | New fields defaulted, old data preserved.       |
| U-PERS-004 | Unknown future schema            | Refuse to write, show warning, keep backup.     |
| U-PERS-005 | Corrupt JSON                     | Backup and start fresh, no crash.               |
| U-PERS-006 | Missing window key               | Create a new tree.                              |
| U-PERS-007 | Export format                    | Versioned and self-describing.                  |
| U-PERS-008 | Import merge                     | Existing nodes preserved, imported nodes added. |
| U-PERS-009 | Import replace                   | Existing data replaced after confirmation.      |
| U-PERS-010 | Import invalid file              | Rejected with a clear error, no partial write.  |
| U-PERS-011 | Private window not persisted     | Storage write spy not called.                   |
| U-PERS-012 | Quota error                      | Error surfaced, export offered.                 |

### 4.9 Undo (`src/core/undo.ts`)

| ID         | Case                   | Expected                                  |
| ---------- | ---------------------- | ----------------------------------------- |
| U-UNDO-001 | Undo move tab          | Tab returns to original parent and index. |
| U-UNDO-002 | Redo move tab          | Move re-applied.                          |
| U-UNDO-003 | Undo rename group      | Title restored.                           |
| U-UNDO-004 | Undo colour change     | Colour restored.                          |
| U-UNDO-005 | Undo add tag           | Tag removed.                              |
| U-UNDO-006 | Undo delete group      | Group and children restored.              |
| U-UNDO-007 | Undo after new command | Redo stack cleared.                       |
| U-UNDO-008 | Undo stack limit       | Oldest entry dropped at 50.               |
| U-UNDO-009 | Undo expired close     | Returns an error and explains why.        |

### 4.10 Store and commands (`src/background/app.ts`)

| ID          | Case                                  | Expected                             |
| ----------- | ------------------------------------- | ------------------------------------ |
| U-STORE-001 | Valid command                         | State updated, revision incremented. |
| U-STORE-002 | Invalid command payload               | Rejected by Zod, no state change.    |
| U-STORE-003 | Unknown command type                  | Typed error.                         |
| U-STORE-004 | Optimistic update then native failure | Rollback to the previous state.      |
| U-STORE-005 | Command while sync is paused          | Rejected with a clear error.         |
| U-STORE-006 | Two windows                           | State isolated by window key.        |
| U-STORE-007 | Private window command                | Works in memory, never persisted.    |
| U-STORE-008 | Sidebar reconnect                     | Snapshot sent, no duplicate state.   |

### 4.11 Native reconciliation (`src/background/sync.ts`)

These tests use the fake browser API.

| ID         | Case                                      | Expected                                                    |
| ---------- | ----------------------------------------- | ----------------------------------------------------------- |
| U-SYNC-001 | Native group created outside AC-GroupTree | Adopted as a top-level group with its tabs.                 |
| U-SYNC-002 | Native group renamed                      | Tree title updated.                                         |
| U-SYNC-003 | Native group colour changed               | Tree colour updated.                                        |
| U-SYNC-004 | Native group collapsed                    | Tree collapsed updated.                                     |
| U-SYNC-005 | Native group moved                        | Root order updated.                                         |
| U-SYNC-006 | Native group ungrouped                    | Tab moves to root, group becomes virtual if empty.          |
| U-SYNC-007 | Native group removed                      | Tree group becomes virtual, children preserved.             |
| U-SYNC-008 | Tab grouped natively                      | Tab moves into the mapped top-level group.                  |
| U-SYNC-009 | Tab ungrouped natively                    | Tab moves to root.                                          |
| U-SYNC-010 | Tab moved between native groups           | Tree parent updated.                                        |
| U-SYNC-011 | Extension creates a group                 | Native group created exactly once.                          |
| U-SYNC-012 | Extension moves a group                   | Native tabs move in one batch.                              |
| U-SYNC-013 | Echo suppression                          | Extension-originated events do not re-enter reconciliation. |
| U-SYNC-014 | Event storm                               | Multiple events produce one reconciliation pass.            |
| U-SYNC-015 | Native operation failure                  | Tree rolls back, error toast emitted.                       |
| U-SYNC-016 | Restart with changed group IDs            | Fingerprint matching reattaches groups.                     |
| U-SYNC-017 | Restart with missing session values       | Fallback matching by URL and position.                      |
| U-SYNC-018 | Pinned tab grouping attempt               | Blocked with a confirmation request.                        |
| U-SYNC-019 | Split-view pair                           | Both tabs move together.                                    |
| U-SYNC-020 | Window close                              | Tree persisted or discarded according to privacy mode.      |
| U-SYNC-021 | Tab detach and attach                     | Tree node moves between window trees.                       |
| U-SYNC-022 | Sidebar closed during sync                | State still reconciles, patch dropped.                      |

Window close: closing a normal or private window removes its tree, including
group and tag bindings, from state and persisted storage; other windows are
untouched, and a controller restart does not restore the closed window.

---

## 5. Property-based tests

Use fast-check with a fixed seed in CI for reproducibility. Run at least 100 cases per property locally.

### 5.1 Tree invariants

```ts
fc.assert(
	fc.property(
		arbitraryTree(),
		arbitraryTreeOperation(),
		(tree, operation) => {
			const next = applyOperation(tree, operation);
			expectNoInvariantViolations(next);
			return true;
		},
	),
	{ numRuns: 500, seed: 20261205 },
);
```

Properties:

| ID         | Property                                                                               |
| ---------- | -------------------------------------------------------------------------------------- |
| P-TREE-001 | Every valid operation leaves a valid tree.                                             |
| P-TREE-002 | Every node appears exactly once after any operation.                                   |
| P-TREE-003 | No operation creates a cycle.                                                          |
| P-TREE-004 | Moving a node preserves its subtree.                                                   |
| P-TREE-005 | Deleting a node removes its entire subtree or promotes children according to the mode. |
| P-TREE-006 | Reordering siblings preserves the set of children.                                     |

### 5.2 Projection

| ID         | Property                                                                    |
| ---------- | --------------------------------------------------------------------------- |
| P-PROJ-001 | Every live unpinned tab appears exactly once in the projected native order. |
| P-PROJ-002 | Every top-level group's tabs are contiguous in the native order.            |
| P-PROJ-003 | Two adjacent top-level groups never interleave in the native order.         |
| P-PROJ-004 | Projection is idempotent.                                                   |
| P-PROJ-005 | Pinned tabs never appear inside a native group.                             |

### 5.3 Persistence

| ID         | Property                                                      |
| ---------- | ------------------------------------------------------------- |
| P-PERS-001 | Serialize then deserialize is deep-equal for all valid trees. |
| P-PERS-002 | Migration is idempotent.                                      |
| P-PERS-003 | Export then import with replace is deep-equal.                |

### 5.4 Undo

| ID         | Property                                                            |
| ---------- | ------------------------------------------------------------------- |
| P-UNDO-001 | Applying a command and then its inverse returns the original state. |
| P-UNDO-002 | Undo then redo returns the post-command state.                      |

### 5.5 Search

| ID         | Property                                                          |
| ---------- | ----------------------------------------------------------------- |
| P-SRCH-001 | Random queries never throw.                                       |
| P-SRCH-002 | A query containing an exact tag returns every node with that tag. |
| P-SRCH-003 | Excluding a tag removes all nodes whose only match was that tag.  |

---

## 6. Component tests

Components are rendered with a fake port client that supplies a deterministic snapshot and records commands.

### 6.1 Tree rendering

| ID         | Case                            | Expected                                                                                        |
| ---------- | ------------------------------- | ----------------------------------------------------------------------------------------------- |
| C-TREE-001 | Render a tree with three levels | Rows in depth-first order with correct indentation.                                             |
| C-TREE-002 | Collapsed group                 | Descendant rows not rendered.                                                                   |
| C-TREE-003 | Expand a collapsed group        | Descendants appear.                                                                             |
| C-TREE-004 | Active tab                      | Active styling and `aria-current`.                                                              |
| C-TREE-005 | Selected rows                   | Selection styling and count in footer.                                                          |
| C-TREE-006 | Empty group                     | Empty state row.                                                                                |
| C-TREE-007 | 1,000 rows                      | Only visible rows plus overscan are in the DOM.                                                 |
| C-TREE-008 | Tag chips overflow              | At most two chips plus `+N`.                                                                    |
| C-TREE-009 | Narrow sidebar                  | URL hidden, tag chips stay visible.                                                             |
| C-TREE-010 | Wide sidebar                    | URL and full chips shown.                                                                       |
| C-TREE-011 | Header actions                  | App icon, search, new tab, new group, settings, and close share one row.                        |
| C-TREE-012 | New tab icon                    | Rounded open rectangle with a larger plus in the top-right gap, clear of the rectangle strokes. |
| C-TREE-013 | Click the app icon              | GitHub repository opens in a new tab.                                                           |
| C-TREE-014 | Click the close button          | Firefox sidebar closes.                                                                         |
| C-TREE-015 | Native sidebar headers          | Firefox's classic and revamped sidebar headers are hidden while AC-GroupTree is open.           |

### 6.2 Group and tab actions

| ID        | Case                     | Expected                                                                                       |
| --------- | ------------------------ | ---------------------------------------------------------------------------------------------- |
| C-ACT-001 | Click a tab              | `tab.activate` command sent.                                                                   |
| C-ACT-002 | Middle click a tab       | `tab.close` command sent.                                                                      |
| C-ACT-003 | Click a group chevron    | Collapse command sent.                                                                         |
| C-ACT-004 | Double-click a group     | Rename editor opens.                                                                           |
| C-ACT-005 | Press F2 on a group      | Rename editor opens.                                                                           |
| C-ACT-006 | Rename and press Enter   | `group.rename` command sent.                                                                   |
| C-ACT-007 | Rename and press Escape  | No command, original title.                                                                    |
| C-ACT-008 | Click close on a tab     | `tab.close` command sent.                                                                      |
| C-ACT-009 | Click new group          | `group.create` command sent.                                                                   |
| C-ACT-010 | Click new subgroup       | `group.create` with parent ID sent.                                                            |
| C-ACT-011 | Click header new tab     | `tab.create` command sent.                                                                     |
| C-ACT-012 | Collapse all children    | Every descendant group collapses, the parent stays expanded, and sibling groups are unchanged. |
| C-ACT-013 | Collapse all groups      | Every group in the window collapses, including nested groups.                                  |
| C-ACT-014 | Group details icon order | Collapse, new tab, new subgroup, native sync, then keep-tabs and close-tabs delete actions.    |
| C-ACT-015 | Tab details icon order   | Activate, new tab in group, then close last.                                                   |
| C-ACT-016 | Custom tab context menu  | Root tabs show pin, mute, group assignment, details, and close actions in order.               |
| C-ACT-017 | Grouped tab context menu | Nested tabs add new-tab, remove-from-group, and omit group actions when pinned.                |

### 6.3 Drag reducer

| ID        | Case                           | Expected                           |
| --------- | ------------------------------ | ---------------------------------- |
| C-DND-001 | Drag tab over tab top half     | Drop zone `before`.                |
| C-DND-002 | Drag tab over tab bottom half  | Drop zone `after`.                 |
| C-DND-003 | Drag tab over group center     | Drop zone `into`.                  |
| C-DND-004 | Drag group into its descendant | Drop rejected.                     |
| C-DND-005 | Drag pinned tab into a group   | Confirmation required.             |
| C-DND-006 | Drag split pair apart          | Drop rejected.                     |
| C-DND-007 | Hover collapsed group          | Auto-expand after 500ms.           |
| C-DND-008 | Drag near top edge             | Auto-scroll up.                    |
| C-DND-009 | Drag near bottom edge          | Auto-scroll down.                  |
| C-DND-010 | Multi-select drag              | All selected nodes moved in order. |
| C-DND-011 | Drop on root area              | Move to root.                      |
| C-DND-012 | Escape during drag             | Drag cancelled, no command.        |

### 6.4 Quick search UI

| ID           | Case                            | Expected                                  |
| ------------ | ------------------------------- | ----------------------------------------- |
| C-SEARCH-001 | Press `Ctrl+Alt+F`              | Search tab opens with a focused input.    |
| C-SEARCH-002 | No results                      | Empty state for the current query.        |
| C-SEARCH-003 | Arrow down                      | Selection moves to the next result.       |
| C-SEARCH-004 | Enter on a tab result           | Tab activates and the search tab closes.  |
| C-SEARCH-005 | Escape                          | Search tab closes.                        |
| C-SEARCH-006 | `@tag` query                    | Matching tagged tabs are returned.        |
| C-SEARCH-007 | All windows                     | Tabs from other windows are included.     |
| C-SEARCH-008 | Result icons                    | Every row has a favicon or page fallback. |
| C-SEARCH-009 | Result tags                     | Matching `@tag` chips are shown.          |
| C-SEARCH-010 | 200 results                     | Virtualized, no layout explosion.         |
| C-SEARCH-011 | Click the sidebar search button | Search tab opens with a focused input.    |

### 6.5 Tag editor

| ID        | Case              | Expected                                    |
| --------- | ----------------- | ------------------------------------------- |
| C-TAG-001 | Add a tag         | `tag.add` command sent with normalized tag. |
| C-TAG-002 | Remove a tag      | `tag.remove` command sent.                  |
| C-TAG-003 | URL scope checked | Command includes `scope: "url"`.            |
| C-TAG-004 | Invalid tag       | Inline error, no command.                   |
| C-TAG-005 | Tag limit reached | Input disabled with explanation.            |
| C-TAG-006 | Bulk edit         | Command targets all selected nodes.         |
| C-TAG-007 | Inherited tag     | Outlined chip, remove action disabled.      |

### 6.6 Accessibility

| ID         | Case           | Expected                                                         |
| ---------- | -------------- | ---------------------------------------------------------------- |
| C-A11Y-001 | Tree role      | `role="tree"` and `role="treeitem"`.                             |
| C-A11Y-002 | Level          | `aria-level` matches depth.                                      |
| C-A11Y-003 | Expanded       | `aria-expanded` matches group state.                             |
| C-A11Y-004 | Selected       | `aria-selected` matches selection.                               |
| C-A11Y-005 | Keyboard focus | Focus ring visible on the focused row.                           |
| C-A11Y-006 | Announcement   | Move and delete actions announce a status message.               |
| C-A11Y-007 | Reduced motion | No height animation when reduced motion is set.                  |
| C-A11Y-008 | Forced colours | System colours used, no invisible text.                          |
| C-A11Y-009 | Contrast       | Group text meets 4.5:1 for normal text.                          |
| C-A11Y-010 | Dialog focus   | Tag editor and confirmations trap focus and restore it on close. |

---

## 7. Integration tests

### 7.1 Harness design

The test build adds a content script on `http://localhost:<port>/*`. The content script exposes a narrow message bridge:

```js
window.addEventListener("message", async (event) => {
	if (event.source !== window) return;
	if (event.data?.channel !== "tabnest-test") return;
	if (event.data?.token !== TEST_TOKEN) return;

	const response = await browser.runtime.sendMessage({
		type: "test.command",
		token: TEST_TOKEN,
		command: event.data.command,
	});

	window.postMessage(
		{ channel: "tabnest-test", id: event.data.id, response },
		event.origin,
	);
});
```

Test commands:

- `state.get` returns the current window tree.
- `state.getRaw` returns the full app state.
- `command.dispatch` dispatches a normal AC-GroupTree command.
- `search.query` runs a search.
- `native.snapshot` returns the extension's view of native tabs and groups.
- `test.reset` clears state for a fresh scenario.

The token is generated at build time and passed to the test process. The harness is removed from production builds.

### 7.2 Setup

```js
process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";

import { Builder } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";

const options = new firefox.Options()
	.setBinary("/usr/bin/firefox")
	.setPreference("browser.startup.page", 3)
	.setPreference("sidebar.revamp", true)
	.setPreference("sidebar.verticalTabs", false)
	.setPreference("browser.nova.enabled", true)
	.setPreference("xpinstall.signatures.required", false);

const driver = await new Builder()
	.forBrowser("firefox")
	.setFirefoxOptions(options)
	.build();

await driver.installAddon("/abs/path/tabnest-test.xpi", true);
await driver.get("http://localhost:8765/blank.html");
```

For chrome-context assertions:

```js
await driver.setContext("chrome");
const nativeState = await driver.executeScript(`
  const gBrowser = window.gBrowser;
  return {
    tabs: [...gBrowser.tabs].map((t, index) => ({
      label: t.label,
      groupId: t.group ? t.group.id : -1,
      index,
    })),
    groups: [...gBrowser.tabGroups].map(g => ({
      id: g.id,
      label: g.label,
      color: g.color,
      collapsed: g.collapsed,
    })),
  };
`);
```

The M0 spike confirmed these accessors with one caveat: chrome group IDs are strings such as `"1796476757140-50"`, while the WebExtension API uses numeric IDs such as `1796476757140050`. `t._tPos` was null in headless mode, so use the array index or the extension API for ordering.

Restart-persistence tests need a persistent extension install. Release Firefox rejects unsigned persistent installs. Use Developer Edition or Nightly and install through the AddonManager:

```js
await driver.setContext("chrome");
await driver.executeScript(
	`
  return (async () => {
    const { AddonManager } = ChromeUtils.importESModule(
      "resource://gre/modules/AddonManager.sys.mjs"
    );
    const { FileUtils } = ChromeUtils.importESModule(
      "resource://gre/modules/FileUtils.sys.mjs"
    );
    const install = await AddonManager.getInstallForFile(
      new FileUtils.File(arguments[0])
    );
    return await new Promise((resolve) => {
      install.addListener({
        onInstallEnded: (inst, addon) => resolve({ id: addon.id }),
        onInstallFailed: (inst, error) => resolve({ error: String(error) }),
      });
      install.install();
    });
  })();
`,
	"/abs/path/tabnest-test.xpi",
);
```

The extension sidebar command ID follows the pattern `<extension id with @ replaced by _>-sidebar-action`. For `tabnest-test@local`, it is `tabnest-test_local-sidebar-action`. Use this with `SidebarController.show()` in chrome-context tests.

### 7.3 Scenarios

#### I-001. First install and native group import

Steps:

1. Launch Firefox with three tabs and one native group created through `gBrowser.addTabGroup`.
2. Install AC-GroupTree.
3. Open the sidebar.
4. Query the tree through the harness.

Expected:

- The native group appears as one top-level tree group.
- The group contains the correct tabs.
- The remaining tabs appear at the root.
- The sidebar shows the group title and colour.
- No native operations are performed on first import.

#### I-002. Create a nested group from selected tabs

Steps:

1. Select two tabs inside the imported group.
2. Dispatch `group.create` with parent ID and selected tab IDs.
3. Query the tree and native snapshot.

Expected:

- A new subgroup exists under the parent.
- The two tabs are children of the subgroup.
- The native strip still shows one group for the top-level parent.
- The native tab order matches depth-first tree order.

#### I-003. Add a tab to a nested group

Steps:

1. Create a tab.
2. Move it into the nested group.
3. Query native state.

Expected:

- The tab belongs to the top-level native group.
- The tab is positioned according to the tree order inside the nested group.
- No extra native group is created.

#### I-004. Native group created outside AC-GroupTree

Steps:

1. Use chrome context to create a native group from two root tabs.
2. Wait for reconciliation.
3. Query the tree.

Expected:

- A new top-level tree group exists with the native group's title and colour.
- The two tabs are its children.
- Their previous tree positions are removed.
- No duplicate native group is created.

#### I-005. Native group renamed outside AC-GroupTree

Steps:

1. Rename the native group through chrome context or the native UI.
2. Wait for reconciliation.
3. Query the tree.

Expected:

- The tree group title matches the native title.
- Nested children are unchanged.

#### I-006. Native group ungrouped outside AC-GroupTree

Steps:

1. Ungroup all tabs in a native group through chrome context.
2. Wait for reconciliation.
3. Query the tree.

Expected:

- The tabs move to the root at the native index.
- The tree group becomes virtual or is removed according to the configured policy.
- Under the default policy it remains as an empty virtual folder with a badge.

#### I-007. Restart persistence and group ID remap

Steps:

1. Build a tree with two top-level groups, nested groups, and tags.
2. Record the tree.
3. Quit Firefox normally.
4. Relaunch with the same profile and session restore.
5. Query the tree.

Expected:

- The tree is restored with the same structure.
- Tags are restored.
- Top-level groups reattach to the restored native groups.
- If native group IDs changed, fingerprint matching still succeeds.
- No duplicate groups or tabs.

#### I-008. Vertical tabs mode

Steps:

1. Launch with `sidebar.verticalTabs=true`.
2. Confirm the native vertical tab strip is visible.
3. Open the AC-GroupTree sidebar.
4. Query the sidebar DOM and native state.
5. Drag the sidebar splitter 100px to the right.
6. Query the AC-GroupTree panel width again.
7. Open the Bookmarks sidebar.
8. Query the native state again.
9. Disable vertical tabs and show the AC-GroupTree sidebar again.

Expected:

- The native vertical tab strip is visible before AC-GroupTree opens.
- While AC-GroupTree is open, the native vertical strip is hidden and the
  AC-GroupTree panel opens at 200px wide.
- Dragging the splitter changes the panel width instead of snapping back.
- All tabs are listed, including loose tabs.
- Pinned tabs are at the top.
- Group nesting is visible.
- Opening Bookmarks replaces the AC-GroupTree tool panel and restores the native
  vertical strip.
- Closing AC-GroupTree restores the native vertical tab strip.
- With vertical tabs disabled, the AC-GroupTree panel is hidden and the native
  horizontal tab bar is visible.

#### I-009. Horizontal tabs mode

Steps:

1. Launch with `sidebar.verticalTabs=false`.
2. Open the AC-GroupTree sidebar.
3. Query the sidebar and native state.

Expected:

- The native horizontal tab strip remains visible.
- The AC-GroupTree panel is hidden.
- The extension does not present a second tab list in horizontal-tabs mode.

#### I-010. Search across windows

Steps:

1. Open two windows.
2. Create distinct tabs and tags in each.
3. Search from window one with `all-windows`.
4. Activate a result from window two.

Expected:

- Both windows' results appear.
- The result shows the correct window label.
- Activating the result focuses the correct window and tab.

#### I-011. Tab-strip mode and vertical-tabs replacement

Steps:

1. Run `npm run install:userchrome -- --profile <test profile>`.
2. Launch Firefox with that profile and `sidebar.verticalTabs=true`, then
   install the extension.
3. Check `#vertical-tabs` and `#sidebar-container` in chrome context.
4. Open the AC-GroupTree sidebar and confirm the compact layout.
5. Click a tab row once.
6. Check the active native tab.
7. Switch `sidebar.verticalTabs` to false and show the sidebar again.

Expected:

- `#vertical-tabs` has the `visible` attribute.
- `#sidebar-container` has `display: none` while AC-GroupTree is open.
- Firefox's native sidebar headers are hidden for AC-GroupTree.
- The AC-GroupTree sidebar opens at 200px wide and can be resized.
- The sidebar has the `tn-tabstrip` class.
- The brand label is absent and tab counts are hidden.
- A single click activates the corresponding native tab.
- The details panel stays closed until the info button is pressed.
- The sidebar does not open automatically after install; the toolbar action or shortcut opens it.
- The toolbar button and `Alt+Shift+T` reopen it after it is closed.
- With vertical tabs off, the AC-GroupTree panel is hidden and `#TabsToolbar`
  is visible with a non-zero height.

#### I-012. Tag persistence

Steps:

1. Tag a tab with a tab-scoped tag.
2. Tag another tab with a URL-scoped tag.
3. Restart Firefox.
4. Query tags.

Expected:

- Tab-scoped tag is restored through the tab UUID.
- URL-scoped tag applies to every tab with the URL.
- No duplicate tags.

#### I-012. Export and import

Steps:

1. Build a tree with tags.
2. Dispatch export.
3. Clear all data.
4. Import the export in replace mode.
5. Query state.

Expected:

- Tree, tags, and settings match the export.
- Native projection is repaired.
- Invalid import files are rejected without partial writes.

#### I-013. Private window

Steps:

1. Open a private window.
2. Create groups and tags.
3. Inspect `storage.local` through the harness.
4. Close the private window.

Expected:

- The tree works in memory.
- No private data is written to storage.
- The tree disappears when the window closes.

#### I-014. Split view

Steps:

1. Create a split-view pair.
2. Move one side into a group.
3. Query native state.

Expected:

- Both tabs are grouped and remain adjacent.
- A drop that would separate them is rejected.

#### I-015. Pinned tab guard

Steps:

1. Pin a tab.
2. Attempt to drag it into a group.
3. Confirm the unpin prompt.
4. Query native state.

Expected:

- Without confirmation, the tab stays pinned at root.
- With confirmation, the tab is unpinned, moved, and grouped.
- Undo restores the pinned state and root position.

#### I-016. Sidebar close and reconnect

Steps:

1. Open the sidebar.
2. Close it.
3. Reopen it.
4. Query state.

Expected:

- The background notices the port disconnect.
- No duplicate state or duplicate native groups.
- The sidebar receives a fresh snapshot on reconnect.

#### I-017. Event timing and snapshot reconciliation

Steps:

1. Create a group from two tabs through the extension API.
2. Read events after 400ms.
3. Read the native snapshot after 2 seconds.
4. Repeat the operation from chrome context with `gBrowser.addTabGroup`.

Expected:

- The tree converges to the correct group membership in both cases.
- A missing `tabs.updated` event for one tab does not leave the tree stale.
- A delayed `tabGroups.onCreated` event does not duplicate the group.
- The reconciler uses the full snapshot, not event replay alone.

This test is based on the M0 finding that group events can be incomplete or delayed.

#### I-018. Pinned tab grouping guard

Steps:

1. Pin a tab.
2. Attempt to move it into a group through the UI.
3. Cancel the confirmation.
4. Attempt again and confirm the unpin.
5. Undo.

Expected:

- The first attempt leaves the tab pinned and at the root.
- The second attempt unpins, groups, and moves the tab.
- Undo restores the pinned state and root position.
- The command layer rejects grouping a pinned tab without an explicit `allowUnpin` flag.

### 7.4 End-to-end stability rules

- Each scenario gets a fresh Firefox profile unless the scenario is explicitly a restart test.
- Use a fixed window size for screenshots and layout assertions.
- Wait for reconciliation with an explicit `waitFor` helper, not fixed sleeps.
- Every test has a timeout of 60 seconds.
- On failure, capture:
    - Sidebar screenshot.
    - Native tab strip screenshot.
    - Extension console log.
    - Browser console log.
    - Harness state dump.
- Retry flaky scenarios up to two times, but record the flake. A scenario that needs a retry twice in a row is a bug.

---

## 8. Manual QA checklist

### 8.1 Layout and orientation

- [ ] Horizontal native tabs, sidebar left.
- [ ] Horizontal native tabs, sidebar right.
- [ ] Vertical native tabs, AC-GroupTree opens beside the native strip.
- [ ] Tab-strip mode with the native horizontal bar hidden.
- [ ] Tab-strip mode with a narrow 180px sidebar.
- [ ] Right-click a tab and add it to an existing group through the searchable picker.
- [ ] Right-click a tab, add it to a new group, and name it from the focused field.
- [ ] Switch from vertical to horizontal while AC-GroupTree is open.
- [ ] Sidebar widths 180px, 240px, 320px, 480px, 600px.
- [ ] Sidebar splitter resizes AC-GroupTree and the chosen width survives restart.
- [ ] Window resized to minimum width.
- [ ] Multiple windows with different sidebar states.

### 8.2 Themes

- [ ] Firefox light theme.
- [ ] Firefox dark theme.
- [ ] System theme with OS light mode.
- [ ] System theme with OS dark mode.
- [ ] Alpenglow or another built-in theme.
- [ ] A custom lightweight theme with a coloured toolbar.
- [ ] High contrast mode.
- [ ] Forced colours mode.
- [ ] Reduced motion.
- [ ] 100%, 150%, and 200% display scaling.

### 8.3 Interaction

- [ ] Create top-level group.
- [ ] Create nested group.
- [ ] Nest a group five levels deep.
- [ ] Rename with mouse and keyboard.
- [ ] Change colour.
- [ ] Drag tab before, after, and into a group.
- [ ] Drag group before, after, and into a group.
- [ ] Drag multiple selected nodes.
- [ ] Drag a pinned tab.
- [ ] Drag a split-view pair.
- [ ] Cancel a drag with Escape.
- [ ] Auto-expand a collapsed group during drag.
- [ ] Auto-scroll at the edges.
- [ ] Context menus on tab, group, and empty space.
- [ ] Bulk tagging.
- [ ] Undo each destructive action.
- [ ] Redo.
- [ ] Close a group with more than 10 tabs.

### 8.4 Search

- [ ] Search by title.
- [ ] Search by URL.
- [ ] Search by tag.
- [ ] Search by group path.
- [ ] Search with `site:`.
- [ ] Search with `is:group`.
- [ ] Search with exclusion.
- [ ] Search with a typo.
- [ ] Search all windows.
- [ ] Activate a result.
- [ ] Close quick search with Escape.
- [ ] No results state.
- [ ] 1,000-tab search responsiveness.

### 8.5 Persistence and recovery

- [ ] Restart with session restore.
- [ ] Crash recovery.
- [ ] Close a tab and restore it with Ctrl+Shift+T.
- [ ] Restore a closed window.
- [ ] Export and import.
- [ ] Corrupt storage recovery.
- [ ] Storage quota warning.
- [ ] Extension update with schema migration.
- [ ] Extension disabled and re-enabled.
- [ ] Extension uninstalled and reinstalled.

### 8.6 Accessibility

Screen-reader QA is out of scope for this personal build. Keyboard
operation, focus visibility, and colour contrast remain in scope.

- [ ] Keyboard-only navigation through the whole tree.
- [ ] Focus returns after closing dialogs.
- [ ] Group colour text contrast.
- [ ] Focus ring visible in all themes.
- [ ] Drag alternative available through menus.

---

## 9. Performance tests

### 9.1 Benchmarks

| ID       | Scenario                                        | Target                               |
| -------- | ----------------------------------------------- | ------------------------------------ |
| PERF-001 | Build tree and index for 1,000 tabs, 100 groups | Under 500ms                          |
| PERF-002 | Initial sidebar render for 1,000 tabs           | Under 500ms                          |
| PERF-003 | Search 5,000 tabs                               | Under 50ms                           |
| PERF-004 | Project 500 tabs, 50 groups                     | Under 1s excluding browser animation |
| PERF-005 | Reconcile 100 native events                     | Under 200ms after debounce           |
| PERF-006 | Persist 1,000 tabs                              | Under 100ms                          |
| PERF-007 | Memory with 5,000 tabs                          | Under 150MB additional               |
| PERF-008 | Drag a group of 100 tabs                        | Under 300ms to update UI             |

### 9.2 Methodology

- Use a generated fixture with deterministic URLs, titles, and tags.
- Warm up the JIT before measuring.
- Measure with `performance.mark` and `performance.measure`.
- Run each benchmark 10 times and report the median and 95th percentile.
- Store results as JSON artifacts in CI.
- Fail the build if a benchmark exceeds the target by 50% for two consecutive runs.

### 9.3 Large data fixture

Generate:

- 5,000 tabs across 10 windows.
- 500 groups, depth up to 6.
- 1,000 tags, 10 per tab on average.
- 20% pinned tabs, 10% unloaded tabs, 5% split views.
- URLs from 200 distinct hosts.

The fixture generator is a pure function and is checked in as a seed plus a script, not as a huge JSON file.

---

## 10. Accessibility test plan

### 10.1 Automated checks

- `axe-core` in component tests for the sidebar and options page.
- No critical or serious violations.
- Color contrast checks for all group colours in light and dark themes.
- Focus order checks for tree, quick search, and tag editor.
- ARIA role and property checks for the tree.

### 10.2 Manual checks

- NVDA on Windows with Firefox.
- Orca on Linux with Firefox.
- Keyboard-only navigation with all focusable elements reachable.
- Screen reader announcement for:
    - Group expanded or collapsed.
    - Tab activated.
    - Node moved.
    - Tag added or removed.
    - Search result count.
    - Sync error.
- High contrast and forced colours.
- Zoom to 200% without loss of function.

### 10.3 Acceptance criteria

- WCAG 2.1 AA for the sidebar and options page.
- No keyboard traps.
- Every drag action has a menu or keyboard equivalent.
- Focus is never lost after a structural change.
- Status messages use an appropriate live region, not focus stealing.

---

## 11. Privacy and security tests

| ID      | Case                       | Expected                                                                      |
| ------- | -------------------------- | ----------------------------------------------------------------------------- |
| SEC-001 | Network requests           | No requests to external hosts during normal use.                              |
| SEC-002 | Remote code                | No `eval`, no remote scripts, CSP unchanged.                                  |
| SEC-003 | Message validation         | Invalid port messages are rejected without state changes.                     |
| SEC-004 | Test harness in production | Not present in the production manifest or bundle.                             |
| SEC-005 | Private window persistence | No storage writes from private windows.                                       |
| SEC-006 | Export file                | Clearly warns that it contains URLs and titles.                               |
| SEC-007 | Favicon loading            | Uses `referrerpolicy="no-referrer"` and lazy loading.                         |
| SEC-008 | XSS in titles and tags     | Rendered as text, never as HTML.                                              |
| SEC-009 | Malicious import file      | Schema-validated, size-limited, no prototype pollution.                       |
| SEC-010 | Permission review          | Only `tabs`, `tabGroups`, `storage`, `sessions`, `menus`, `unlimitedStorage`. |

---

## 12. Test data and fixtures

### 12.1 Fixture files

```text
tests/fixtures/
├── windows/
│   ├── empty.json
│   ├── one-group.json
│   ├── three-groups.json
│   ├── deep-nesting.json
│   ├── pinned-and-split.json
│   └── many-tabs.seed.json
├── native/
│   ├── groups-basic.json
│   ├── groups-reordered.json
│   └── groups-removed.json
├── storage/
│   ├── v1.json
│   ├── v2.json
│   └── corrupt.json
└── tags/
    ├── registry.json
    └── bindings.json
```

### 12.2 Fixture requirements

- Every fixture is valid against the current schema.
- Every fixture has a short description and the scenario it supports.
- Fixtures with URLs use `example.com`, `example.org`, and other reserved domains.
- No real browsing data is checked in.
- Large fixtures are generated from a seed, not stored as large files.

### 12.3 Fake browser API

The fake implements:

- `tabs.query`, `tabs.get`, `tabs.create`, `tabs.remove`, `tabs.move`, `tabs.group`, `tabs.ungroup`, `tabs.update`.
- `tabGroups.query`, `tabGroups.get`, `tabGroups.update`, `tabGroups.move`.
- `sessions.setTabValue`, `getTabValue`, `removeTabValue`, `setWindowValue`, `getWindowValue`.
- `storage.local.get`, `set`, `remove`, `clear`.
- `windows.getAll`, `getCurrent`, `onCreated`, `onRemoved`.
- `runtime.connect`, `onConnect`, `sendMessage`.
- `theme.getCurrent`, `onUpdated`.
- `sidebarAction.toggle`, `open`, `close`, `isOpen`.

The fake maintains native group invariants:

- Tabs in a group are adjacent.
- Grouping a pinned tab unpins it (to test the guard).
- Removing the last tab removes the group.
- Group IDs are unique per window.
- A tab can be in only one group.

### 12.4 Scenario builder

A test helper builds scenarios fluently:

```ts
const scenario = new FakeScenario()
	.window("main", { tabs: 5 })
	.nativeGroup("Work", [0, 1])
	.treeGroup("Work", { children: ["nested"] })
	.nestedGroup("nested", { tabs: [2] })
	.tag("read-later", { scope: "tab", target: 2 });

await scenario.start();
```

The builder is used by unit, component, and property tests to keep setup short and consistent.

---

## 13. CI pipeline

### 13.1 Verify job (pull request and `main`)

```text
1. Checkout
2. Setup Node 22
3. npm ci
4. npm run verify (typecheck, format check, tests, build, demo-bundle check, web-ext lint, reproducible package check)
```

Target duration: under 5 minutes.

### 13.2 End-to-end job (pull request and `main`)

```text
1. Checkout
2. Setup Node 22
3. npm ci
4. Install Firefox runtime dependencies
5. Install Firefox and geckodriver
6. npm run test:e2e (headless, FIREFOX_BIN from the installed Firefox)
7. Upload artifacts/e2e-result.json
8. npm run test:e2e:restart
9. Upload artifacts/restart-result.json
10. xvfb-run npm run test:e2e:newtab with E2E_HEADLESS=0
11. Upload artifacts/newtab-inheritance.json
```

The end-to-end job runs only after the verify job succeeds. There is no nightly
workflow.

### 13.3 Release workflow (manual)

```text
1. npm run verify
2. npm run lint
3. npm run package
4. npm run package:source
5. Generate SHA-256 checksum
6. Create tag and draft GitHub release with the XPI and source archive
```

### 13.4 Artifacts

- End-to-end, restart, and new-tab inheritance result JSON on success or failure.
- Built `.xpi` and source archive from the release workflow.
- `SHA256SUMS.txt` from the release workflow.

---

## 14. Quality gates

### 14.1 Merge gate

- Typecheck passes.
- Format check passes.
- `web-ext lint` passes with no errors.
- Unit, property, and component tests pass.
- The production build passes.
- No new critical or serious accessibility violations.

These checks are enforced by `npm run verify` in CI. Coverage is not gated in
CI; run `npm run test:coverage` locally when changing tested code.

### 14.2 Release gate

- All merge gates pass.
- End-to-end scenarios I-001 through I-018 pass.
- Manual QA checklist complete.
- Performance targets met.
- No critical or high security findings.
- Export and import verified with a large fixture.
- Restart persistence verified twice in a row.

### 14.3 Coverage thresholds

| Scope              | Lines | Statements | Functions | Branches |
| ------------------ | ----- | ---------- | --------- | -------- |
| All included files | 70%   | 70%        | 70%       | 65%      |

These floors are configured in `vitest.config.ts` and checked by
`npm run test:coverage`. Coverage is a floor, not a goal. A critical path with
100% coverage but no assertions is not acceptable.

---

## 15. Example test skeletons

### 15.1 Tree unit test

```ts
import { describe, expect, it } from "vitest";
import {
	createEmptyTree,
	createGroup,
	moveNode,
	getChildren,
} from "../../src/core/tree";
import { expectValidTree } from "../../src/core/invariants";

describe("tree nesting", () => {
	it("nests a group under another group", () => {
		let tree = createEmptyTree("window-1");
		tree = createGroup(tree, { title: "Work" });
		tree = createGroup(tree, {
			title: "Project Alpha",
			parentId: "g-work",
		});

		expect(getChildren(tree, "g-work")).toEqual(["g-project-alpha"]);
		expectValidTree(tree);
	});

	it("rejects moving a group into its own descendant", () => {
		let tree = createEmptyTree("window-1");
		tree = createGroup(tree, { id: "g-parent", title: "Parent" });
		tree = createGroup(tree, {
			id: "g-child",
			title: "Child",
			parentId: "g-parent",
		});

		expect(() =>
			moveNode(tree, {
				nodeId: "g-parent",
				targetId: "g-child",
				position: "into",
			}),
		).toThrowError(/cycle/i);
		expectValidTree(tree);
	});
});
```

### 15.2 Projection unit test

```ts
import { describe, expect, it } from "vitest";
import { projectWindow } from "../../src/core/projection";
import { scenario } from "../helpers/scenario";

describe("native projection", () => {
	it("projects nested tabs into the top-level native group in depth-first order", () => {
		const { tree, native } = scenario()
			.treeGroup("g-work", { title: "Work" })
			.nestedGroup("g-alpha", {
				parentId: "g-work",
				title: "Project Alpha",
			})
			.tab("t-1", { parentId: "g-work" })
			.tab("t-2", { parentId: "g-alpha" })
			.tab("t-3", { parentId: "g-alpha" })
			.build();

		const plan = projectWindow(tree, native);

		expect(plan.groups).toEqual([
			expect.objectContaining({
				treeGroupId: "g-work",
				tabIds: ["tab-1", "tab-2", "tab-3"],
			}),
		]);
		expect(plan.groups).toHaveLength(1);
	});
});
```

### 15.3 Property test

```ts
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
	applyOperation,
	arbitraryOperation,
	arbitraryTree,
} from "../helpers/arb";
import { expectValidTree } from "../../src/core/invariants";

describe("tree invariants", () => {
	it("keeps the tree valid after arbitrary operations", () => {
		fc.assert(
			fc.property(
				arbitraryTree(),
				arbitraryOperation(),
				(tree, operation) => {
					const next = applyOperation(tree, operation);
					expectValidTree(next);
					return true;
				},
			),
			{ numRuns: 500, seed: 20261205 },
		);
	});
});
```

### 15.4 Component test

```tsx
import { render, screen } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TreeView } from "../../src/sidebar/components/TreeView";
import { makeSnapshot } from "../helpers/snapshot";

describe("TreeView", () => {
	it("sends an activate command when a tab is clicked", async () => {
		const send = vi.fn();
		const snapshot = makeSnapshot()
			.group("g-work", { title: "Work" })
			.tab("t-jira", { title: "Jira board", parentId: "g-work" })
			.build();

		render(<TreeView snapshot={snapshot} send={send} />);
		await userEvent.click(screen.getByText("Jira board"));

		expect(send).toHaveBeenCalledWith({
			type: "tab.activate",
			tabId: 42,
		});
	});
});
```

### 15.5 Selenium integration test

```js
import { expect } from "chai";
import { Builder } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";
import { dispatch, getState, waitFor } from "./harness.js";

describe("native projection", function () {
	this.timeout(60_000);

	let driver;

	before(async () => {
		const options = new firefox.Options()
			.setBinary("/usr/bin/firefox")
			.setPreference("sidebar.revamp", true)
			.setPreference("sidebar.verticalTabs", false)
			.setPreference("browser.nova.enabled", true)
			.setPreference("xpinstall.signatures.required", false);

		driver = await new Builder()
			.forBrowser("firefox")
			.setFirefoxOptions(options)
			.build();

		await driver.installAddon(process.env.ACGROUPTREE_XPI, true);
		await driver.get("http://localhost:8765/blank.html");
	});

	after(async () => {
		await driver?.quit();
	});

	it("projects a nested group into one native group", async () => {
		await dispatch("group.create", { title: "Work" });
		await dispatch("group.create", {
			title: "Project Alpha",
			parentId: "g-work",
		});
		await dispatch("tab.move", {
			tabId: 2,
			targetId: "g-project-alpha",
			position: "into",
		});

		await waitFor(async () => {
			const state = await getState();
			const group = Object.values(state.nodes).find(
				(node) => node.title === "Project Alpha",
			);
			return group?.children?.length === 1;
		});

		await driver.setContext("chrome");
		const groups = await driver.executeScript(`
      return [...window.gBrowser.tabGroups].map(g => ({
        label: g.label,
        tabCount: g.tabs.length,
      }));
    `);

		expect(groups).to.deep.equal([{ label: "Work", tabCount: 1 }]);
	});
});
```

The exact chrome-context property names must be confirmed in M0. The test harness will be updated with the real accessors.

---

## 16. Test plan status

The M0 spike was completed on 2026-12-05. The plan has been updated with its findings, which are recorded in [docs/SPIKE-RESULTS.md](SPIKE-RESULTS.md).

Confirmed findings applied to this plan:

- Session values and extension storage survive a full restart with session restore.
- Group events can be incomplete or delayed. Use a debounced full snapshot reconciliation.
- Native vertical tabs and the AC-GroupTree sidebar are separate surfaces.
- The `userChrome.css` rule hides the native vertical strip while AC-GroupTree
  is open and hides AC-GroupTree in horizontal-tabs mode.
- The extension sidebar does not open automatically at install or startup. It opens from the toolbar action, the sidebar shortcut, or the options page. The setup checklist tracks whether the warning should remain visible.
- Opening another tool replaces the AC-GroupTree panel but keeps the native vertical strip.
- Chrome context requires `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1`.
- Chrome group IDs are strings, while the WebExtension API uses numbers.
- The extension sidebar command ID is `<extension id with @ replaced by _>-sidebar-action`.
- Release Firefox rejects persistent unsigned installs. Use Developer Edition or Nightly for restart tests.
- `tabs.group` silently unpins pinned tabs. The command layer must require explicit confirmation.
