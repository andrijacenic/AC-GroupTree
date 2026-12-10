# AC-GroupTree Specification

**Recursive tab groups, tags, and search for Firefox**

| Field              | Value                                                                        |
| ------------------ | ---------------------------------------------------------------------------- |
| Status             | Draft v0.3                                                                   |
| Date               | 2026-12-05                                                                   |
| Working name       | AC-GroupTree                                                                 |
| Target browser     | Firefox 161+ desktop. Tested on 161.0 release and 162.0b5 Developer Edition. |
| Extension platform | Manifest V3                                                                  |
| Primary UI         | Firefox sidebar, optionally used as a full vertical tab strip                |
| Repository         | `/home/andrijacenic/Documents/Development/TabExtention`                      |

---

## 0. Decision summary

These decisions shape the product. D1-D11 are accepted.

| #   | Decision                                    | Accepted decision                                                                                                                                                                                          | Why it matters                                                                                                                                                                                                               |
| --- | ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | How native groups map to the recursive tree | Top-level tree groups are real native tab groups. Nested groups are extension-owned and shown in the sidebar.                                                                                              | This is the only design that preserves native group behaviour while allowing true recursion.                                                                                                                                 |
| D2  | Primary tree surface                        | Firefox sidebar, with optional toolbar popup for quick search later.                                                                                                                                       | WebExtensions cannot render inside the native tab strip.                                                                                                                                                                     |
| D3  | Primary tab surface                         | AC-GroupTree is the vertical tab surface. While its sidebar is open it replaces Firefox's native vertical tab strip, activates tabs on a single click, and opens at 200px. The panel stays user-resizable. | The extension cannot draw inside or hide browser chrome. `userChrome.css` is the supported path for the replacement.                                                                                                         |
| D4  | Tab tag scope                               | Tab instance by default, with an option to apply the tag to every tab with the same URL.                                                                                                                   | Tab-instance tags follow the user's mental model and survive restore through the sessions API.                                                                                                                               |
| D5  | Search scope                                | Current window by default, with a "search all windows" toggle.                                                                                                                                             | Keeps the common case fast and predictable.                                                                                                                                                                                  |
| D6  | Visual language                             | Match Firefox 161 Nova by default, with a Classic appearance option.                                                                                                                                       | The installed Firefox uses Nova design tokens.                                                                                                                                                                               |
| D7  | Private browsing                            | Tree works in memory. Nothing from private windows is written to `storage.local`.                                                                                                                          | Avoids accidental persistence of private browsing data.                                                                                                                                                                      |
| D8  | Native group deleted outside AC-GroupTree   | Keep the extension group as a virtual folder with a "not in tab strip" badge.                                                                                                                              | Prevents silent loss of nested structure.                                                                                                                                                                                    |
| D9  | Distribution                                | Public AMO release. GPL-3.0-only.                                                                                                                                                                          | First listed release is `1.0.0`, with the source repository public at release.                                                                                                                                               |
| D10 | Framework                                   | SolidJS + TypeScript 7 + Vite, Vitest, `@solidjs/testing-library`, fast-check, Selenium for end-to-end tests.                                                                                              | Fine-grained reactivity suits a dense sidebar, the runtime is small, and the stack stays fully typed and testable.                                                                                                           |
| D11 | Activation mode                             | Vertical-tabs only. AC-GroupTree is active only when Firefox's native vertical tabs are enabled. With horizontal tabs, the AC-GroupTree panel is hidden and native horizontal tabs remain.                 | The product replaces the native vertical tab surface rather than acting as a companion in every layout. WebExtensions cannot read the `sidebar.verticalTabs` pref, so the userChrome block enforces the visual on/off state. |

The M0 feasibility spike is complete. It validated session persistence and the
native vertical-tab surface, and it corrected the earlier assumption that
AC-GroupTree could replace the native vertical tab strip through the extension
API alone. The `userChrome.css` step fills that gap. See
[`docs/SPIKE-RESULTS.md`](docs/SPIKE-RESULTS.md).

---

## 1. Summary

AC-GroupTree is a Firefox extension that adds recursive grouping, tags, and search to browser tabs. It extends Firefox's native tab groups rather than replacing them.

The user can create a group, put tabs in it, and then put that group inside another group. A group can contain any mixture of tabs and subgroups. This produces a folder tree instead of a flat row of groups.

Firefox cannot display nested groups in its own tab strip. The WebExtension API exposes native groups as a flat list, with no parent field. AC-GroupTree therefore keeps the hierarchy in extension storage and renders it in a sidebar that follows Firefox's tab and group visual language.

Native top-level groups stay visible in the Firefox tab strip when that strip is shown. Tabs that belong to nested groups are projected into their nearest native top-level group, in tree order. In tab-strip mode the native bar is hidden, but the native group data remains intact.

AC-GroupTree also supports tags on tabs and groups, and a search interface that finds items by title, URL, tag, and group path.

---

## 2. Problem statement

Firefox 139 introduced the `tabGroups` WebExtension API, and Firefox's built-in tab groups are flat. The current implementation has these limitations:

1. A tab group cannot contain another tab group.
2. A tab can belong to at most one group.
3. Native group order is a single row. There is no parent-child relationship.
4. There is no tag system for tabs or groups.
5. There is no unified search across tab titles, URLs, tags, and group names.
6. The native tab strip has no extension injection point, so an extension cannot draw a recursive tree inside it.

The user wants the mental model of folders, not a wider row of flat groups. The extension must supply that model while staying as close as possible to native Firefox behaviour.

---

## 3. Goals

### 3.1 Product goals

- **G1. Recursive groups.** Groups can contain tabs and other groups, with no practical depth limit below eight levels.
- **G2. Native integration.** Top-level groups remain real Firefox tab groups. Tabs remain real browser tabs. Native group colours, titles, collapse state, and ordering stay in sync.
- **G3. Tags.** Tabs and groups can carry tags. Tags can be searched and managed.
- **G4. Search.** A fast, keyboard-friendly search finds tabs and groups by title, URL, tag, and group path.
- **G5. Both tab layouts.** The extension works when Firefox tabs are horizontal and when they are vertical.
- **G6. Native look and feel.** The sidebar uses Firefox's tab metrics, group colours, type scale, focus rings, and light/dark behaviour.
- **G7. Trustworthy persistence.** The tree, tags, and settings survive browser restarts and session restore.
- **G8. Testability.** Core logic is pure and unit tested. Browser integration is tested against real Firefox.

### 3.2 Engineering goals

- **E1.** Pure domain model with no direct `browser.*` calls.
- **E2.** One canonical state owner, the background event page.
- **E3.** Deterministic reconciliation between extension state and native browser state.
- **E4.** Schema-versioned persistence with migrations and backups.
- **E5.** Virtualized rendering for thousands of tabs.
- **E6.** No network access, no telemetry, no remote code.
- **E7.** Automated tests for tree operations, projection, tags, search, persistence, and native reconciliation.

---

## 4. Non-goals

These are explicitly out of scope for the first release.

- **N1. Drawing inside the native tab strip.** WebExtensions cannot modify browser chrome. The extension cannot add nested visual containers to the horizontal or vertical native tab strip.
- **N2. Making Firefox native groups truly recursive.** Native group data has no parent field. Any nesting is owned by AC-GroupTree.
- **N3. Hiding or restyling the native horizontal tab strip through the extension API.** The extension cannot do this. The repository ships an optional `userChrome.css` setup for users who want a full tab-strip replacement.
- **N4. Reimplementing every native tab-strip feature.** AC-GroupTree provides the tree, tab activation, closing, dragging, tags, and search. It does not reimplement containers, split view, or every browser chrome affordance.
- **N5. Cloud sync, accounts, or cross-device state.** All data stays local.
- **N6. Chrome or Edge support.** The design depends on Firefox-specific `tabGroups`, `sessions`, and sidebar behaviour.
- **N7. Firefox Android support.** The desktop sidebar and tab group APIs do not apply.
- **N8. AI or automatic grouping.** Possible future work, not part of this specification.
- **N9. Syncing tags into native group titles.** Titles stay clean. Tags are a AC-GroupTree concept.

---

## 5. Terminology

| Term                 | Meaning                                                                                                                                       |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| **Native group**     | A Firefox tab group created through `tabs.group` or the Firefox UI. It has a numeric `groupId` that is valid for the current browser session. |
| **Tree group**       | A AC-GroupTree group node. It has a stable string ID and may contain tabs and other tree groups.                                              |
| **Top-level group**  | A tree group whose parent is the window root. Non-empty top-level groups are projected to native groups by default.                           |
| **Nested group**     | A tree group with a parent group. It exists only in AC-GroupTree unless the user enables leaf projection in a future release.                 |
| **Virtual group**    | A tree group with no current native group. This happens when the group is empty, nested, or has been detached from the tab strip.             |
| **Projection**       | The mapping from the tree to the native tab strip: which tabs belong to which native group and in what order.                                 |
| **Tab UUID**         | A stable identifier stored on a tab through `sessions.setTabValue`. It survives close and restore.                                            |
| **Window key**       | A stable identifier for a browser window, stored through `sessions.setWindowValue`.                                                           |
| **Tag scope**        | Whether a tag applies to one tab instance or to every tab with the same normalized URL.                                                       |
| **Inherited tags**   | Tags shown on a node because an ancestor group or the same URL carries them.                                                                  |
| **Reconciliation**   | The process that compares the extension tree with the current browser tabs and native groups and resolves differences.                        |
| **Echo suppression** | Ignoring browser events that were caused by the extension's own native operations.                                                            |

---

## 6. Feasibility analysis

### 6.1 What WebExtensions can and cannot do

The following table is based on Firefox 161, the installed browser, and the MDN WebExtension documentation. The API schemas were inspected directly in `/usr/lib/firefox/browser/omni.ja` and `/usr/lib/firefox/omni.ja`.

| Capability                                                 | Available           | Details                                                                                                                                                                                      |
| ---------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Read tabs, titles, URLs, favicons                          | Yes                 | Requires the `tabs` permission.                                                                                                                                                              |
| Create a native tab group                                  | Yes                 | `browser.tabs.group({ tabIds, createProperties })`.                                                                                                                                          |
| Add tabs to an existing native group                       | Yes                 | `browser.tabs.group({ groupId, tabIds })`.                                                                                                                                                   |
| Remove tabs from a native group                            | Yes                 | `browser.tabs.ungroup(tabIds)`.                                                                                                                                                              |
| Read and update native groups                              | Yes                 | `browser.tabGroups.get`, `query`, `update`, `move`. Requires the `tabGroups` permission.                                                                                                     |
| Create or delete a native group directly                   | No                  | Groups are created by grouping tabs and removed when the last tab leaves.                                                                                                                    |
| Nest native groups                                         | No                  | The `tabGroups.TabGroup` type has `collapsed`, `color`, `id`, `title`, and `windowId`. It has no `parentId`.                                                                                 |
| Detect a tab changing group                                | Yes                 | `tabs.onUpdated` includes `changeInfo.groupId`. `tabGroups` events also fire.                                                                                                                |
| Detect native group order changes                          | Yes                 | `tabGroups.onMoved`.                                                                                                                                                                         |
| Render inside the native tab strip                         | No                  | Extensions cannot modify browser chrome.                                                                                                                                                     |
| Style or hide the native tab strip                         | No                  | Requires unsupported `userChrome.css`.                                                                                                                                                       |
| Add a sidebar                                              | Yes                 | `sidebar_action` manifest key and `sidebarAction` API.                                                                                                                                       |
| Show native vertical tabs and an extension sidebar at once | Yes                 | In the revamped sidebar, the native vertical tab strip stays in the main column and one tool panel opens beside it. Opening another tool replaces that tool panel, not the native tab strip. |
| Detect native tab orientation                              | No                  | No public API exposes whether tabs are horizontal or vertical.                                                                                                                               |
| Persist per-tab data across restore                        | Yes                 | `sessions.setTabValue` and `sessions.getTabValue`. The sessions documentation explicitly mentions tab grouping as a use case.                                                                |
| Read the active theme                                      | Yes                 | `theme.getCurrent()` and `theme.onUpdated` without the `theme` permission.                                                                                                                   |
| Add a native tab context menu item                         | Yes                 | `menus` with context `"tab"`.                                                                                                                                                                |
| Add a native tab group context menu item                   | No                  | `menus.ContextType` has no `tab_group` value. Group actions live in the AC-GroupTree UI.                                                                                                     |
| Hide tabs                                                  | Yes, with `tabHide` | Pinned tabs, active tabs, and tabs sharing media cannot be hidden. Not used in v1.                                                                                                           |
| Change vertical tabs programmatically                      | No                  | The preference is `sidebar.verticalTabs`, but extensions cannot write browser preferences.                                                                                                   |

### 6.2 The central constraint

Native tab groups are flat. There is no parent pointer in the API, no nesting in the Firefox data model, and no extension surface inside the tab strip.

This means:

1. True recursion must be stored and rendered by the extension.
2. The extension must provide its own tree UI.
3. Native groups can represent at most the top level of that tree.
4. Any promise of "nested groups in the native tab strip" is impossible with supported WebExtension APIs.

The recommended design embraces this. Native groups become the top level of the hierarchy. AC-GroupTree adds nested groups below them. The sidebar is the authoritative view of the full tree.

### 6.3 Sidebar and vertical tabs

Firefox 136 introduced native vertical tabs. In the revamped sidebar, the
native vertical tab strip lives in the main sidebar column. AC-GroupTree targets
that layout only.

- AC-GroupTree is enabled only when Firefox's native vertical tabs are enabled.
- While the AC-GroupTree sidebar is open, the `userChrome.css` block hides the
  native vertical strip and opens AC-GroupTree at 200px. The native splitter
  remains usable, so the panel can be resized.
- Closing AC-GroupTree restores the native vertical strip.
- When Firefox uses horizontal tabs, the `userChrome.css` block hides the
  AC-GroupTree panel and leaves the native horizontal tab bar visible.
- WebExtensions cannot read or write `sidebar.verticalTabs`, so activation is
  enforced by the userChrome block rather than by a runtime API check.
- Opening another sidebar tool replaces the AC-GroupTree tool panel. The
  native vertical strip returns when AC-GroupTree is closed.

The implementation still shows every tab, including loose tabs, because
AC-GroupTree is the primary vertical list while open. The tree adds recursion,
tags, and search on top of that list.

### 6.4 Tab-strip mode

Tab-strip mode is the product surface:

- `appearance.tabStripMode` compacts the sidebar, hides tab counts, and activates a tab on a single click.
- The sidebar remains a normal Firefox sidebar document. Firefox's sidebar frame cannot be removed by an extension.
- `userChrome/ac-grouptree.css` hides the native vertical strip while AC-GroupTree is open and opens AC-GroupTree at 200px. The width is user-resizable. A profile preference enables userChrome styles.
- The same stylesheet hides Firefox's native sidebar headers for the AC-GroupTree panel.
- When Firefox uses horizontal tabs, the same block hides the AC-GroupTree panel and leaves the native horizontal tab bar visible.
- `npm run install:userchrome` appends the block safely, backs up an existing `userChrome.css`, and sets the preference in `user.js`.
- The native tab groups still exist in Firefox's group model. Only the native tab surface is replaced visually.
- The tab strip does not open automatically. `Alt+Shift+T`, the toolbar action, or the options page opens it. A setup checklist tracks the optional userChrome configuration and recommended session-restore setting.

### 6.5 Persistence

Tab IDs are session-scoped. Native group IDs may change across browser restarts. The extension needs stable identity.

Firefox provides `sessions.setTabValue(tabId, key, value)`. The value is associated with the tab, visible only to this extension, and survives when the tab is closed and restored. The sessions documentation explicitly gives tab grouping as an example use case.

The design uses:

- A tab UUID stored with `sessions.setTabValue`.
- A window key stored with `sessions.setWindowValue`.
- A serialized tree in `storage.local` keyed by window key.
- A fingerprint fallback for tabs or groups restored without session values.

This gives stable identity in the common case and a deterministic repair path when identity is lost.

### 6.6 Visual feasibility

Firefox 161 uses the Nova design system by default. The installed browser exposes these relevant metrics and tokens:

- Default tab height: 32px in Nova, 36px in Classic.
- Compact tab height: 28px in Nova, 29px in Classic.
- Native group label shape: pill shaped in Nova, with a flat bottom-start corner.
- Group label height: 32px in Nova, 24px in Classic.
- Group line thickness: 2px.
- Group palette: blue, cyan, gray, green, orange, pink, purple, red, yellow.
- Tab radius: 8px in Nova.
- Group label font weight: semibold.

An extension sidebar is a normal HTML document. It cannot inherit the browser chrome's CSS variables directly, but it can:

1. Read the active theme through `theme.getCurrent()`.
2. Use `prefers-color-scheme`, `prefers-contrast`, and `forced-colors`.
3. Recreate the native metrics and palette as AC-GroupTree design tokens.
4. Update those tokens when `theme.onUpdated` fires.

This is enough to produce a sidebar that looks like an extension of the native tab strip without copying Firefox code.

### 6.7 Feasibility conclusion

The product is feasible with one important limitation: nested groups will only be visible in the AC-GroupTree sidebar. Native Firefox will always show a flat set of groups, with one native group per non-empty top-level AC-GroupTree group.

Everything else in the request is achievable:

- Recursive groups: yes, in extension state and sidebar.
- Groups inside groups: yes, in the tree.
- Native group look and feel: yes, through theme tokens and custom CSS.
- Vertical-tabs layout: yes. AC-GroupTree replaces the native vertical strip
  while it is open. Horizontal-tabs mode is not a target and hides the
  AC-GroupTree panel.
- Tags on tabs and groups: yes.
- Search by tags and titles: yes.
- Automated tests: yes, with the strategy in `docs/TEST-PLAN.md`.

---

## 7. Design options

### Option A: Sidebar tree with native top-level projection (recommended)

The extension owns a recursive tree. Non-empty top-level groups are mirrored as native tab groups. Nested groups exist only in the sidebar. The native strip shows a flat row of top-level groups that contain all descendant tabs in tree order.

**Pros**

- True recursion.
- Tabs remain normal browser tabs.
- Native group colours, titles, collapse, and ordering remain useful.
- Works in horizontal and vertical native layouts.
- Tags and search have a natural home.
- Failure mode is graceful: disabling the extension leaves native top-level groups intact.

**Cons**

- Nested structure is invisible in the native tab strip.
- The sidebar becomes essential for nested groups.
- Native drag operations inside a top-level group are ambiguous with respect to nested subgroups.
- The hierarchy is extension-owned. If the extension is uninstalled, nested structure is lost unless exported.

**Effort:** medium to high.

### Option B: Sidebar tree with all-virtual groups

The extension owns all groups. Native tab groups are not used at all, or are an optional mirror.

**Pros**

- Simplest native sync model.
- No conflict between native group operations and tree structure.
- Full control over nesting, ordering, and metadata.

**Cons**

- The native tab strip loses grouping entirely.
- Less of an extension of Firefox, more of a replacement.
- Users who rely on native groups in other contexts lose them.
- Native group look and feel is only imitated in the sidebar.

**Effort:** medium.

**Verdict:** viable fallback if native sync proves too fragile, but weaker product fit.

### Option C: Native-only flat hierarchy with encoded path labels

Groups stay native and flat. Hierarchy is encoded in group titles, for example `Work / Project A`. Ordering is arranged so related groups sit next to each other.

**Pros**

- No custom tree UI required.
- Works in the native strip in both orientations.
- Very low effort.

**Cons**

- Not recursive in any real sense.
- A group with tabs cannot also be a parent of another group.
- No collapsible nesting, no indentation, no breadcrumbs.
- Tags and search still require a separate UI.
- Title pollution and fragile naming conventions.

**Effort:** low.

**Verdict:** does not satisfy the core requirement. Rejected.

### Option D: Full vertical tab strip replacement

Use the sidebar as a complete tab strip, like Sidebery or Tree Style Tab. Hide or ignore the native strip. Provide a full tab management UI.

**Pros**

- Maximum control.
- Closest to a pure folder-tree experience.
- Could support horizontal and vertical modes by switching layouts.

**Cons**

- Cannot hide the native horizontal strip without `userChrome.css`.
- Duplicate tab UI in horizontal mode.
- Much larger scope: tab creation, closing, dragging, pinning, audio, containers, split view, session restore, and all native behaviours must be reimplemented.
- Higher risk of diverging from Firefox behaviour.
- Native vertical tabs still occupy the same sidebar panel.

**Effort:** high.

**Verdict:** selected as the product surface, with a vertical-tabs-only
activation rule. The sidebar tree, tab activation, close buttons, drag and drop,
and search provide the core replacement. Hiding the native vertical strip
remains an explicit userChrome setup step.

### Option comparison

| Criterion                   | A: Sidebar + top-level projection | B: All-virtual     | C: Flat path labels | D: Full replacement    |
| --------------------------- | --------------------------------- | ------------------ | ------------------- | ---------------------- |
| True recursive groups       | Yes                               | Yes                | No                  | Yes                    |
| Native strip grouping       | Top-level only                    | Optional or none   | Flat only           | Hidden or optional     |
| Native look and feel        | High                              | Medium             | High                | High                   |
| Tags and search             | Yes                               | Yes                | Partial             | Yes                    |
| Horizontal native tabs      | Yes                               | Yes                | Yes                 | Duplicate UI           |
| Vertical native tabs        | Side-by-side panel                | Side-by-side panel | Native only         | Side-by-side or hidden |
| Native sync complexity      | High                              | Low                | Low                 | Medium                 |
| Data-loss risk on uninstall | Nested metadata lost              | All groups lost    | Low                 | All groups lost        |
| Effort                      | Medium-high                       | Medium             | Low                 | High                   |
| Recommendation              | **Yes**                           | Fallback           | No                  | Future                 |

### Recommended path

Implement Option A. Keep the core tree model independent of native projection so Option B remains possible as a setting or fallback. Do not attempt Option D until the tree, search, and sync layers are stable.

---

## 8. Product design

### 8.1 Core concepts

The window tree has one root. The root contains top-level groups and loose tabs. A group contains an ordered list of tabs and subgroups. A tab belongs to at most one parent at a time.

```text
Window root
├── Group: Work                     [native]
│   ├── Tab: Jira board
│   ├── Group: Project Alpha        [virtual]
│   │   ├── Tab: Design doc
│   │   └── Tab: Pull request 142
│   └── Group: Project Beta         [virtual]
│       └── Tab: Staging dashboard
├── Group: Personal                 [native]
│   ├── Tab: Recipes
│   └── Tab: Trip planning
└── Tab: Loose tab
```

In the native tab strip, the example becomes:

```text
[Work: Jira board, Design doc, Pull request 142, Staging dashboard] [Personal: Recipes, Trip planning] [Loose tab]
```

The nested Project Alpha and Project Beta boundaries are not visible natively. They are visible in the AC-GroupTree sidebar.

### 8.2 Native projection policy

This is the heart of the design.

**Default policy: top-level projection.**

- Every non-empty top-level group is materialized as one native group.
- The native group contains every tab in the subtree, in depth-first tree order.
- Nested groups do not get their own native group.
- A top-level group with no tabs has no native group. It remains a virtual folder in the sidebar.
- Loose tabs at the root remain ungrouped in the native strip.
- Pinned tabs are always root-level and are never grouped. Attempting to move a pinned tab into a group asks the user to unpin it first.
- Split-view tab pairs are treated as atomic. Both tabs stay adjacent and in the same group.

**Why top-level projection**

- It keeps the native strip readable. One top-level group is one visual block.
- It preserves the user's existing native groups when the extension is installed.
- It gives a clear meaning to "group of groups": the top-level group is the native container.
- It avoids a flat row of every leaf group, which would be worse than native groups alone.

**Known limitation**

Native drag and drop inside a projected top-level group cannot express nested boundaries. If the user reorders tabs in the native strip, AC-GroupTree adopts the new flat order using deterministic rules described in section 10.4. Nested membership and ordering are best edited in the sidebar.

### 8.3 UI surfaces

| Surface                         | Purpose                                                        | Priority |
| ------------------------------- | -------------------------------------------------------------- | -------- |
| Sidebar                         | Primary recursive tree, tags, search, group editing            | P0       |
| Options page                    | Appearance, sync behaviour, tag management, data import/export | P0       |
| Toolbar button                  | Toggle sidebar                                                 | P0       |
| Command palette / toolbar popup | Quick search from anywhere                                     | P1       |
| Full-page dashboard             | Large tree overview, backup, diagnostics                       | P2       |
| Native tab context menu         | "Add tag", "Move to group", "New subgroup"                     | P1       |

### 8.4 Horizontal native tabs

Horizontal-tabs mode is outside the product target. When Firefox's native
vertical tabs are off, the `userChrome.css` block hides the AC-GroupTree panel
and the native horizontal tab bar remains in use.

Expected behaviour:

- AC-GroupTree does not open as a horizontal-tabs companion.
- The native horizontal tab bar and native groups remain visible.
- The extension keeps its persisted tree, but does not present a second tab
  list.
- Re-enabling Firefox vertical tabs makes the AC-GroupTree panel available and
  restores the vertical replacement layout.

### 8.5 Vertical native tabs

AC-GroupTree is enabled only when Firefox's native vertical tabs are enabled.

- The user enables Firefox vertical tabs and opens AC-GroupTree from the sidebar
  tool list.
- While AC-GroupTree is open, the `userChrome.css` block hides the native
  vertical strip and opens the AC-GroupTree panel at 200px. The splitter remains
  usable, so the panel can be resized.
- AC-GroupTree shows every tab in the window, including loose tabs, so it is the
  complete vertical overview while open.
- The tree adds recursion, tags, and search on top of that list.
- If the user opens another sidebar tool, AC-GroupTree closes and the native
  vertical strip returns.
- If the user disables vertical tabs, the AC-GroupTree panel is hidden and the
  native horizontal strip returns.

The block is user-installed because an extension cannot modify browser chrome
itself. WebExtensions also cannot read `sidebar.verticalTabs`, so the block is
the activation boundary: vertical-tabs mode shows AC-GroupTree, horizontal-tabs
mode hides it.

### 8.6 Narrow and wide sidebar

The sidebar must work at widths from roughly 160px to 600px. Vertical-tabs mode
opens at 200px and uses the narrow layout.

- **Narrow (< 240px):** hide tag chips and URLs, show favicon, title, count. Group colour becomes a left rail.
- **Medium (240px to 360px):** full row layout, tag chips truncated, group pills.
- **Wide (> 360px):** show URLs on hover or in a secondary line, full tag chips, group counts and breadcrumbs.

The layout uses CSS container queries and logical properties so it works when the sidebar is on the left or right.

---

## 9. Architecture

### 9.1 Process model

```text
┌─────────────────────────────────────────────────────────────┐
│ Background event page                                       │
│                                                             │
│  ┌──────────────┐   ┌──────────────┐   ┌────────────────┐  │
│  │ Tree store   │   │ Native sync  │   │ Search index   │  │
│  │ (canonical)  │◄──│ reconciler   │──►│ (MiniSearch)   │  │
│  └──────┬───────┘   └──────┬───────┘   └────────────────┘  │
│         │                  │                                │
│  ┌──────▼───────┐   ┌──────▼───────┐   ┌────────────────┐  │
│  │ Persistence  │   │ Sessions     │   │ Tag registry   │  │
│  │ storage.local│   │ tab values   │   │ + undo stacks  │  │
│  └──────────────┘   └──────────────┘   └────────────────┘  │
└────────────────────────────┬────────────────────────────────┘
                             │ runtime port
              ┌──────────────┼──────────────┐
              │              │              │
      ┌───────▼──────┐ ┌─────▼──────┐ ┌────▼─────────┐
      │ Sidebar UI   │ │ Options UI │ │ Toolbar      │
      │ per window   │ │ one page   │ │ button       │
      └──────────────┘ └────────────┘ └──────────────┘
```

The background event page is the single owner of canonical state. Sidebar documents are views. They send commands and receive snapshots and patches.

This avoids two sidebars in two windows independently mutating shared state, and it keeps native reconciliation in one place.

### 9.2 Why an event page and not a persistent background page

Manifest V3 is the forward-compatible choice. Firefox supports background scripts as an event page in MV3. The implementation must therefore:

- Persist state after every meaningful change, with a short debounce.
- Reconnect sidebar ports when the background page suspends.
- Rebuild the in-memory index from persisted state on wake.
- Treat every command as idempotent where possible.

If event-page suspension proves too disruptive during the feasibility spike, a Manifest V2 persistent background page is an acceptable temporary fallback during development. The domain model must not depend on which background model is used.

### 9.3 Module layout

```text
src/
├── manifest.json
├── background/
│   ├── index.ts              Entry point, event wiring
│   ├── app.ts                App store and command dispatch
│   ├── ports.ts              Sidebar connections
│   ├── sync.ts               Native reconciliation
│   ├── commands.ts           Command handlers
│   └── startup.ts            Hydration and migration
├── core/
│   ├── types.ts              Domain types
│   ├── ids.ts                UUID helpers
│   ├── tree.ts               Pure tree operations
│   ├── invariants.ts         Development invariants
│   ├── projection.ts         Tree to native projection
│   ├── native-order.ts       Native order adoption rules
│   ├── tags.ts               Tag model and registry
│   ├── query-parser.ts       Search grammar
│   ├── search.ts             Search index and ranking
│   ├── persistence.ts        Serialization and migrations
│   ├── undo.ts               Undo and redo
│   └── errors.ts             Typed domain errors
├── browser/
│   ├── api.ts                Typed boundary around browser.*
│   ├── tabs.ts               Tab queries and commands
│   ├── groups.ts             tabGroups queries and commands
│   ├── sessions.ts           Tab and window values
│   ├── storage.ts            storage.local wrapper
│   ├── theme.ts              Theme adapter
│   └── fake/                 In-memory fakes for tests
├── sidebar/
│   ├── index.html
│   ├── main.tsx
│   ├── App.tsx
│   ├── store.ts              UI store and port client
│   ├── components/
│   │   ├── TreeView.tsx
│   │   ├── GroupRow.tsx
│   │   ├── TabRow.tsx
│   │   ├── TagEditor.tsx
│   │   ├── TagChip.tsx
│   │   ├── DragLayer.tsx
│   │   ├── ContextMenu.tsx
│   │   ├── Toast.tsx
│   │   └── Onboarding.tsx
│   ├── dnd/
│   │   ├── drag-reducer.ts
│   │   ├── drop-zones.ts
│   │   └── collision.ts
│   └── styles/
│       ├── tokens.css
│       ├── global.css
│       └── components.css
├── options/
│   ├── index.html
│   └── main.tsx
├── shared/
│   ├── messages.ts           Zod schemas for the port protocol
│   ├── constants.ts
│   └── i18n.ts
└── assets/
    └── icons/
```

### 9.4 Data model

#### 9.4.1 Identifiers

- `NodeId`: UUID v4 string, stable for the life of the tree node.
- `WindowKey`: UUID v4 string stored with `sessions.setWindowValue`.
- `TabId`: numeric Firefox tab ID, runtime only.
- `NativeGroupId`: numeric Firefox group ID, runtime only and possibly unstable across restarts.
- `UrlKey`: normalized URL used for URL-scoped tags.

#### 9.4.2 Node types

```ts
type GroupColor =
	| "blue"
	| "cyan"
	| "gray"
	| "green"
	| "orange"
	| "pink"
	| "purple"
	| "red"
	| "yellow";

interface GroupNode {
	kind: "group";
	id: NodeId;
	windowKey: string;
	parentId: NodeId | null;
	children: NodeId[];
	title: string;
	color: GroupColor;
	collapsed: boolean;
	tags: string[];
	nativeGroupId: number | null; // runtime only
	detached: boolean; // native group was removed outside AC-GroupTree
	createdAt: number;
	updatedAt: number;
	revision: number;
}

interface TabNode {
	kind: "tab";
	id: NodeId; // stable tab UUID
	windowKey: string;
	parentId: NodeId | null;
	tabId: number; // runtime only
	url: string;
	title: string;
	favIconUrl: string;
	pinned: boolean;
	splitViewId: number | null;
	cookieStoreId: string;
	tags: string[];
	tagScope: "tab" | "url";
	createdAt: number;
	updatedAt: number;
	revision: number;
}

interface WindowTree {
	windowKey: string;
	windowId: number; // runtime only
	root: NodeId[];
	nodes: Record<NodeId, GroupNode | TabNode>;
	nativeGroupMap: Record<number, NodeId>; // runtime only
	revision: number;
}

interface TagMeta {
	name: string;
	color: string | null;
	createdAt: number;
	updatedAt: number;
}

interface AppState {
	schemaVersion: number;
	revision: number;
	windows: Record<string, WindowTree>;
	urlTags: Record<string, { tags: string[]; updatedAt: number }>;
	tagRegistry: Record<string, TagMeta>;
	settings: Settings;
	tombstones: Record<string, { deletedAt: number; groupId: NodeId | null }>;
}
```

#### 9.4.3 Tree invariants

These are checked in development builds and in property tests after every operation.

1. The root order contains each root node exactly once.
2. Every node appears in exactly one `children` array or in the root.
3. A node's `parentId` matches the group that contains it.
4. A group cannot contain itself, directly or transitively.
5. A tab is either live (has a valid `tabId`) or a tombstone pending restore.
6. A pinned tab has `parentId === null`.
7. Split-view partners are adjacent siblings in the same parent.
8. Native group IDs are unique within a window.
9. Every non-empty top-level group has `nativeGroupId !== null` unless projection is disabled.
10. Every tab in a top-level group's subtree has a native group ID equal to that top-level group's native group ID, excluding pinned tabs.

### 9.5 Native projection algorithm

The projection takes a `WindowTree` and the current native snapshot and produces a list of native operations.

```text
for each top-level node in tree.root order:
  if node is a tab:
    desired native position: root, ungrouped
  if node is a group:
    collect descendant tabs in depth-first pre-order
    skip pinned tabs
    if collection is empty:
      desired group is virtual
    else:
      desired native group G
      desired tabs = collection
```

Then:

1. Ensure every desired native group exists. If a top-level group has no `nativeGroupId`, call `tabs.group` with its first tab and then add the rest.
2. Ensure every tab in a desired group has the correct `groupId`. Use `tabs.group` for missing tabs.
3. Ensure tabs are adjacent and in desired order. Use `tabs.move` with a batch where possible.
4. Ensure root loose tabs are ungrouped. Use `tabs.ungroup`.
5. Ensure native groups appear in root order. Use `tabGroups.move`.
6. Apply title, colour, and collapsed state with `tabGroups.update`.
7. Apply the same for new or changed groups.

The algorithm is idempotent. Running it twice with the same tree and native state must produce no operations.

#### 9.5.1 Move planning

Naive tab-by-tab moves are slow and create event storms. The implementation should:

- Compute the desired tab ID sequence for the window.
- Compare it to the current sequence.
- Keep the longest increasing subsequence of tabs that are already in the correct relative order.
- Move the remaining tabs in batches.
- Group changes are handled separately because `tabs.group` both moves tabs and assigns membership.

For the first release, a simpler strategy is acceptable: move each top-level group block into place, then move misplaced tabs inside each block. The projection must be correct, not optimal.

#### 9.5.2 Creating and removing native groups

- Native groups are created only by `tabs.group`.
- A group with no tabs cannot have a native group.
- When the last tab leaves a native group, Firefox removes the native group. The extension keeps the tree group as a virtual folder.
- When a tab is added to an empty top-level group, the projection creates a native group at that moment.
- Nested groups never create native groups under the default policy.

#### 9.5.3 Pinned tabs

`tabs.group` unpins pinned tabs. AC-GroupTree must never silently unpin a tab.

Rules:

- Pinned tabs are root-level and cannot be moved into a group by drag and drop.
- A "Move to group" action on a pinned tab shows a confirmation: "Pinned tabs cannot be grouped. Unpin and move?"
- If the user confirms, the extension unpins the tab, moves it, and records the change in the undo stack.
- Native grouping of a pinned tab by another extension or by Firefox UI is adopted as a root-level promotion.

#### 9.5.4 Split view

Firefox split view pairs two tabs. Grouping either tab groups both.

Rules:

- Treat a split pair as an atomic unit for moves.
- Keep both tabs adjacent under the same parent.
- A drop that separates the pair is rejected with a toast.
- A drop that moves the pair as a unit is allowed.
- If the user closes one side of a split, the remaining tab becomes a normal tab.

### 9.6 Reconciliation

The reconciler runs after native events and after extension commands. It has two modes.

#### 9.6.1 Extension-originated change

1. The command updates the tree optimistically.
2. The command computes the desired native projection.
3. The sync engine records an expected native snapshot.
4. The sync engine applies native operations through an async queue.
5. Browser events that match the expected snapshot are ignored.
6. If an operation fails, the tree rolls back to the last good snapshot and a toast is shown.

#### 9.6.2 Browser-originated change

1. A native event arrives.
2. The event is debounced for 50ms to batch event storms.
3. The reconciler takes a fresh snapshot of tabs and native groups.
4. It compares the snapshot with the last applied native snapshot.
5. Differences are interpreted as user actions and applied to the tree.
6. The tree is persisted and a patch is sent to the sidebar.

#### 9.6.3 Event sources

- `tabs.onCreated`, `onRemoved`, `onMoved`, `onAttached`, `onDetached`, `onUpdated`, `onActivated`.
- `tabGroups.onCreated`, `onMoved`, `onRemoved`, `onUpdated`.
- `windows.onCreated`, `onRemoved`.
- `runtime.onSuspend`.

`tabs.onUpdated` is important because it carries `changeInfo.groupId`. The feasibility spike must confirm that it fires reliably when a tab is grouped or ungrouped through the native UI. If it does not, the reconciler falls back to `tabGroups` events plus a full snapshot comparison.

#### 9.6.4 Startup reconciliation

1. Load persisted state.
2. Migrate if needed.
3. Query all windows, tabs, and native groups.
4. For each window, find or create a `WindowTree`.
5. Attach tabs by `sessions.getTabValue(tabId, "acgrouptree.tab")` UUID.
6. For tabs without a UUID, match by URL, title, and position fingerprint, or create a new root tab.
7. Match native groups to top-level tree groups by:
    - Stored native group ID from the same session, if still valid.
    - Tab UUID set overlap (Jaccard similarity).
    - Title and colour.
    - Position in the native strip.
8. Adopt unmatched native groups as new top-level tree groups.
9. Keep unmatched tree groups as virtual folders.
10. Run projection to repair gaps.
11. Persist and notify sidebars.

If matching confidence is low, the sidebar shows a repair banner with options: "Match by title", "Import as new groups", "Restore from backup".

### 9.7 Persistence schema

`storage.local` keys:

| Key                              | Value                                                          |
| -------------------------------- | -------------------------------------------------------------- |
| `acgrouptree.schema`             | Schema version and migration metadata                          |
| `acgrouptree.settings`           | User settings                                                  |
| `acgrouptree.window.<windowKey>` | Serialized `WindowTree` without runtime fields                 |
| `acgrouptree.urlTags`            | URL keys to tag arrays                                         |
| `acgrouptree.tagRegistry`        | Tag metadata                                                   |
| `acgrouptree.tombstones`         | Closed tab UUIDs and their last group, for restore and cleanup |
| `acgrouptree.backup.<timestamp>` | Automatic backup before migration                              |

Writes are coalesced. A single `storage.local.set` call writes all changed keys. The write is debounced by 250ms and flushed on `runtime.onSuspend` and on sidebar disconnect.

Private windows are never written. Their trees live only in background memory and are discarded when the window closes.

Example persisted window:

```json
{
	"schemaVersion": 1,
	"windowKey": "0b6f2f0a-7d4a-4f0e-9f7a-6c2e5d7b9a11",
	"root": ["g-work", "t-loose"],
	"nodes": {
		"g-work": {
			"kind": "group",
			"id": "g-work",
			"parentId": null,
			"children": ["t-jira", "g-alpha", "g-beta"],
			"title": "Work",
			"color": "blue",
			"collapsed": false,
			"tags": ["work"],
			"createdAt": 1764931200000,
			"updatedAt": 1764931200000
		},
		"g-alpha": {
			"kind": "group",
			"id": "g-alpha",
			"parentId": "g-work",
			"children": ["t-design", "t-pr"],
			"title": "Project Alpha",
			"color": "purple",
			"collapsed": false,
			"tags": ["project/alpha"],
			"createdAt": 1764931200000,
			"updatedAt": 1764931200000
		},
		"t-jira": {
			"kind": "tab",
			"id": "t-jira",
			"parentId": "g-work",
			"url": "https://example.atlassian.net/browse/ABC-1",
			"title": "ABC-1 Board",
			"tags": ["urgent"],
			"createdAt": 1764931200000,
			"updatedAt": 1764931200000
		}
	}
}
```

### 9.8 Sessions values

On tab creation, adoption, or rename:

```ts
await browser.sessions.setTabValue(tabId, "acgrouptree.tab", {
	v: 1,
	id: tabNode.id,
	windowKey,
});
```

On window creation:

```ts
await browser.sessions.setWindowValue(windowId, "acgrouptree.window", {
	v: 1,
	windowKey,
});
```

On tab close, the tree removes the tab node but keeps a tombstone for 30 days. If the tab is restored through `sessions.restore`, the tab value returns, and the tab is reattached to its last group if that group still exists.

The feasibility spike must verify two things:

1. Tab values survive a full browser restart with session restore, not only a close and restore within one session.
2. Tab values are visible before the first `tabs.onCreated` event for restored tabs, or the startup reconciliation can wait for them.

If either fails, the fallback is fingerprint matching by URL, title, and position.

### 9.9 Tags

#### 9.9.1 Tag model

Tags are lowercase strings without a leading `#`. The canonical form is stored. The `#` is only query syntax.

Normalization:

1. Unicode NFKC normalization.
2. Trim whitespace.
3. Lowercase using `toLocaleLowerCase`.
4. Replace internal whitespace runs with `-`.
5. Remove characters outside letters, numbers, `_`, `-`, `.`, and `/`.
6. Collapse repeated `-` and `/`.
7. Reject empty strings.
8. Maximum 32 characters.
9. Maximum 20 tags per tab or group.

Examples:

- `Read Later` becomes `read-later`.
- `#Project/Alpha` becomes `project/alpha`.
- `C++` becomes `c`.
- `  TODO  ` becomes `todo`.

#### 9.9.2 Tag scopes

A tab tag has a scope:

- `tab`: the tag applies to this tab instance. It persists through the tab UUID.
- `url`: the tag applies to every tab with the same normalized URL. It is stored in `urlTags`.

The tag editor defaults to `tab`. A checkbox says "Apply to all tabs with this URL". Changing a tag from tab scope to URL scope moves it to the URL registry and removes it from the tab.

A group tag always applies to the group node.

#### 9.9.3 Inherited tags

For search and display, a node can show inherited tags:

- A tab inherits tags from its ancestor groups.
- A tab inherits URL tags if URL scope is enabled.
- A group inherits tags from its ancestor groups.

Inherited tags are visually distinct, for example outlined instead of filled. They are not stored on the node. Removing an inherited tag at the child level is not possible. The user must remove it at the source.

Settings:

- `includeGroupTagsInSearch`: default true.
- `includeUrlTagsInSearch`: default true.

#### 9.9.4 Tag registry

The registry has one record per tag with:

- Name.
- Optional colour.
- Creation and update timestamps.
- Usage count, computed lazily.

Registry operations:

- **Rename:** updates every group, tab, and URL binding in one transaction.
- **Merge:** rename source to destination and deduplicate.
- **Delete:** removes the tag from every binding after confirmation.
- **Colour:** assigns a display colour. If none, a deterministic colour is derived from the tag name hash.

### 9.10 Search

#### 9.10.1 Indexed fields

For tabs:

- Title.
- URL.
- Hostname.
- Tags, direct and inherited.
- Parent group titles and full group path.
- Window label.

For groups:

- Title.
- Tags, direct and inherited.
- Full group path.
- Child count.
- Collapsed state.

#### 9.10.2 Query grammar

```text
query      := term*
term       := exclusion? (tag | group | url | site | type | phrase | word)
exclusion  := "-"
tag        := "@" tagname | "tag:" value
group      := "group:" value
url        := "url:" value
site       := "site:" domain
type       := "is:" ("tab" | "group" | "pinned" | "collapsed" | "active" | "unloaded")
phrase     := '"' text '"'
word       := text
```

Rules:

- Terms are combined with AND by default.
- `-term` excludes matches.
- Quoted phrases match as a phrase.
- Unknown prefixes such as `foo:bar` are treated as plain text.
- Case-insensitive.
- Prefix matching is enabled for the last token.
- Fuzzy matching is enabled with a small edit distance for words of four or more characters.
- `@tag` and `tag:tag` are equivalent.
- `group:work` matches a group title or any segment of a group path.
- `site:example.com` matches the hostname and subdomains.
- `is:group` restricts results to groups. `is:tab` restricts to tabs.

Examples:

```text
react hooks
@read-later
group:"project alpha" is:tab
site:github.com -@done
"design doc" is:group
```

#### 9.10.3 Ranking

Suggested weights:

| Match             | Score    |
| ----------------- | -------- |
| Exact title match | 100      |
| Title prefix      | 80       |
| Exact tag         | 70       |
| Group path exact  | 60       |
| Title token       | 50       |
| URL prefix        | 40       |
| Fuzzy token       | 20 to 35 |
| Group tag exact   | 55       |
| Active tab        | +15      |
| Current window    | +10      |
| Pinned tab        | +5       |
| Recently used     | +0 to 10 |

Ties are broken by group path, then title, using `Intl.Collator`.

#### 9.10.4 Result behaviour

- A matching tab is shown with its group breadcrumb and a highlighted title or tag.
- A matching group is shown as a group result with a count of descendants.
- By default, a group match does not duplicate every descendant tab in the result list. A "Show contents" action expands the group in the tree.
- If a tab matches, only the tab is shown, plus its breadcrumb.
- Results are limited to 200 items and virtualized.
- Enter activates the selected tab or expands the selected group.
- Shift+Enter opens the selected tab in a new window. Alt+Enter opens it in a new tab. These are provisional shortcuts and should be checked against Firefox conventions.
- `Escape` closes quick search.

#### 9.10.5 Indexing

Use MiniSearch or an equivalent in-memory index.

- Build the index at startup from the current window trees.
- Update incrementally on node add, update, remove, tag change, group rename, and tab title or URL change.
- Rebuild fully if an invariant violation is detected.
- Search is debounced by 60ms.
- The index lives in the background page. Quick search sends a query message and receives results.
- For very large datasets, add a Web Worker later. Not required for v1.

### 9.11 Undo and redo

Every extension command that changes state produces an inverse command.

- Undo stack per window, maximum 50 entries.
- Redo stack cleared when a new command is executed.
- Toast with an Undo button for destructive actions.
- Undo expires after 5 minutes for commands that close tabs, because session restore data may expire.
- Native browser actions performed outside AC-GroupTree are not added to the undo stack in v1.

Examples:

- Move tab: inverse move back to the original parent and index.
- Rename group: inverse title.
- Change group colour: inverse colour.
- Add tag: inverse remove tag.
- Delete group: inverse recreate group with the same children and optionally reopen closed tabs.
- Close tab: inverse restore tab through `sessions.restore` if available, otherwise `tabs.create`.

### 9.12 Error handling

- All `browser.*` calls are wrapped with typed errors.
- Native operation failures roll back the optimistic tree change.
- The sidebar shows a non-blocking error banner with a "Retry" action and a "Copy diagnostics" button.
- Repeated failures pause native sync for that window and show a "Sync paused" badge.
- Storage quota errors show a warning and offer export.
- Corrupt persisted state is backed up and replaced with a fresh tree. The user is told where the backup is.

---

## 10. Behaviour details

### 10.1 Creating groups

- **New top-level group:** creates an empty tree group at the end of the root. It is virtual until a tab is added. Inline rename starts immediately.
- **New subgroup:** creates an empty group at the end of the selected group's children. Inline rename starts immediately.
- **Group selected tabs:** creates a new group under the nearest common parent, or at the root if the selection spans parents. The selected tabs move into it in their current order.
- **Group selected tabs into existing group:** moves the selection to the end of the target group.
- **Duplicate title:** allowed. Breadcrumbs and paths disambiguate.
- **Depth limit:** soft limit of 8 levels. At the limit, the "New subgroup" action is disabled with an explanation. The limit can be raised in settings to 16.

### 10.2 Renaming groups

- Double-click the title, press F2, or use the context menu.
- Inline editor selects the current title.
- Enter saves. Escape cancels. Blur saves.
- Empty title is rejected and the previous title is restored.
- Maximum 120 characters.
- If the group is top-level and native, the native group title is updated.
- If the group is nested, only the AC-GroupTree title changes.

### 10.3 Colours

- Colours use the Firefox native palette: blue, cyan, gray, green, orange, pink, purple, red, yellow.
- New top-level groups get a colour that differs from the previous sibling when possible.
- New nested groups get a colour derived from the parent, biased toward lighter tints.
- The colour picker shows the nine native colours as accessible swatches with names.
- Group text uses white or dark text based on contrast.

### 10.4 Moving nodes

Drop zones:

- **Before:** insert before the target node at the same parent.
- **After:** insert after the target node at the same parent.
- **Into:** insert at the end of the target group's children. Only valid when the target is a group.

Rules:

- Dropping a group into its own descendant is rejected.
- Dropping a node into its current parent at the same index is a no-op.
- Dropping a tab onto a tab inserts before or after based on pointer position.
- Dropping a tab onto a group inserts at the end of the group.
- Dropping a group onto a group nests it.
- Dropping on the root area moves the node to the root.
- Auto-expand a collapsed group after hovering for 500ms during a drag.
- Auto-scroll when the pointer is within 32px of the top or bottom edge.
- Multi-select drag moves all selected nodes in their current order. If the selection includes a group and one of its descendants, keep the group and skip the descendant.
- Pinned tabs cannot be dropped into a group without confirmation.
- Split-view pairs cannot be separated.
- A drop that would create a cycle is rejected with a shake animation and a screen reader announcement.

Native reorder adoption rule:

When a native reorder changes the flat order of tabs inside a projected top-level group, AC-GroupTree maps the new order back to nested groups as follows:

1. Keep the existing top-level group.
2. Compute the previous leaf ranges for each child group and direct tabs.
3. Walk the new native order.
4. If a tab lands inside another child group's previous range, move it into that child group.
5. If a tab lands between child groups, keep it as a direct child of the top-level group.
6. Reorder child groups only when their entire ranges move as blocks. Native drag cannot express nested block moves, so this is best-effort.

This rule is deterministic and tested. The UI notes that nested reordering is best done in the sidebar.

### 10.5 Closing tabs and groups

- **Close tab:** calls `tabs.remove`. The tab disappears from the tree. A tombstone keeps its UUID for 30 days.
- **Close group:** shows a confirmation if the group contains more than 10 tabs. The dialog offers:
    - Close tabs and delete group.
    - Delete group but keep tabs (move tabs to the parent).
    - Cancel.
- **Delete empty group:** immediate, with undo.
- **Delete group with children:** confirmation. Children can be promoted to the parent or deleted with the group.
- **Closing the last tab in a group:** the native group disappears. The tree group remains as a virtual folder. The sidebar shows "empty" and a "not in tab strip" badge if it is top-level.
- **Native group removed outside AC-GroupTree:** the tree group becomes virtual and keeps its children. The sidebar shows a "Restore native group" action.

### 10.6 Activating tabs

- Single click activates the tab and focuses the page.
- Middle click closes the tab.
- Ctrl/Cmd+click toggles selection.
- Shift+click selects a range.
- Enter activates the focused tab.
- Alt+Enter opens the focused tab in a new window. Provisional.
- Double-click a group toggles collapse. Double-click a tab activates it.

### 10.7 Collapse and expand

- A group has its own collapsed state in AC-GroupTree.
- Collapsing a top-level group also sets the native group's `collapsed` state.
- Expanding a top-level group also expands the native group.
- Collapsing a nested group only affects the sidebar.
- Native collapse events update the corresponding top-level group.
- Collapse state persists across restarts.
- "Collapse all" and "Expand all" commands operate on the current window.
- Collapsed groups show a count of descendant tabs.

### 10.8 Tags UI

- Tag chips appear on tab and group rows.
- Hovering a chip shows the tag name and scope.
- Tag chips are display-only in the sidebar. Use `@tag` in quick search.
- The tag editor is a popover with an input, autocomplete, and a list of current tags.
- Press Enter to add the typed tag. Press Backspace in an empty input to remove the last tag.
- A "Apply to all tabs with this URL" checkbox appears for tabs.
- Bulk edit applies to all selected nodes.
- Inherited tags are outlined. Direct tags are filled.
- Tag colours are deterministic or user-set.

### 10.9 Search and header UI

- The sidebar header includes the app icon, a search button, a new tab button,
  a new group button, a settings button, and a close button.
- The app icon links to the AC-GroupTree GitHub repository in a new tab.
- The close button closes the Firefox sidebar.
- The new tab icon is a plain plus. The new group icon is a rounded rectangle
  with an open top-right corner and a larger plus in that gap. The rectangle and
  plus have visible spacing between their strokes.
- The search button or `Ctrl+Alt+F` opens quick search in a temporary tab.
- The sidebar does not contain a search field. It remains a dedicated tree.
- Quick search covers every open tab across all windows.
- A result row shows a favicon, title, breadcrumb, matching `@tag` chips, and a highlighted match.
- Arrow keys move the selection. Enter activates. Escape closes the tab.
- A footer shows the result count.

### 10.10 Keyboard map

| Shortcut                | Action                                                |
| ----------------------- | ----------------------------------------------------- |
| `ArrowDown` / `ArrowUp` | Move focus                                            |
| `ArrowRight`            | Expand group or move into first child                 |
| `ArrowLeft`             | Collapse group or move to parent                      |
| `Home` / `End`          | First or last visible row                             |
| `Enter`                 | Activate tab or toggle group                          |
| `Space`                 | Toggle selection                                      |
| `Shift+Arrow`           | Extend selection                                      |
| `Ctrl/Cmd+Click`        | Toggle selection                                      |
| `F2`                    | Rename group                                          |
| `Delete`                | Close selected tabs or delete selected empty group    |
| `Escape`                | Clear selection or cancel drag                        |
| `Ctrl/Cmd+Z`            | Undo                                                  |
| `Ctrl/Cmd+Shift+Z`      | Redo                                                  |
| `Ctrl/Cmd+Shift+N`      | New group from selection, provisional                 |
| `Ctrl+Alt+F`            | Open quick search                                     |
| `Alt+Shift+T`           | Open AC-GroupTree sidebar, provisional global command |

Global commands are registered through the `commands` API and can be changed in Firefox's extension shortcut settings.

### 10.11 Context menus

Sidebar context menu items depend on the target:

**Tab**

- Activate.
- Close.
- Pin or unpin.
- Add tag.
- Move to group.
- New group from tab.
- Copy URL.
- Duplicate tab.
- Move to new window.

**Group**

- Rename.
- Change colour.
- New subgroup.
- New tab in group.
- Collapse or expand.
- Add tag.
- Move to group.
- Remove from tab strip (make virtual).
- Restore native group.
- Close all tabs.
- Delete group.

**Empty area**

- New top-level group.
- Paste tabs from clipboard, P2.
- Collapse all.
- Expand all.
- Search all windows.

The browser tab context menu gets two extra items through the `menus` API:

- "Add AC-GroupTree tag..."
- "Move to AC-GroupTree group..."

Clicking either opens the sidebar and focuses the relevant UI for that tab.

### 10.12 Onboarding

First-run panel content:

1. One-sentence explanation: "AC-GroupTree adds folders, tags, and search on top of Firefox tab groups."
2. The native strip limitation: "Firefox can only show one level of groups in its tab strip. Nested groups live here in the sidebar."
3. Import existing native groups automatically.
4. A short keyboard hint: "Press Ctrl+Alt+F for quick search, drag a tab onto a group to nest it."
5. A link to settings.
6. A "Don't show again" checkbox.

Add a note: "AC-GroupTree requires Firefox's native vertical tabs. While it is
open it replaces the native vertical strip. If vertical tabs are off, the
AC-GroupTree panel is hidden and native horizontal tabs remain."

### 10.13 Status bar

The sidebar footer shows:

- Number of tabs in the window.
- Number of groups.
- Number of selected items.
- Native sync state: "Synced", "Syncing", "Sync paused", or "Offline".
- A details toggle in tab-strip mode.

### 10.14 Empty states

- No tabs: "No tabs in this window." with a new tab button.
- No groups: "Create a group to start organizing." with a new group button.
- Empty group: "This group is empty. Drag tabs here or use the plus button."

---

## 11. Visual design

### 11.1 Design principles

1. **Native first.** Use Firefox metrics, colours, radii, and type.
2. **Quiet hierarchy.** Indentation, a 2px group rail, and a group pill communicate depth without heavy boxes.
3. **One accent.** Use the group colour as the only strong accent in a row.
4. **Density with air.** Rows are compact but not cramped. Hover and selection states are clear.
5. **Accessible contrast.** Group colours pass contrast checks for text and icons.
6. **Motion with restraint.** 150ms transitions, reduced motion respected.

### 11.2 Design tokens

```css
:root {
	/* Density: compact 28px, comfortable 32px, spacious 38px */
	--tn-row-height: 32px;
	--tn-group-pill-height: 24px;
	--tn-indent: 16px;
	--tn-group-rail-width: 2px;
	--tn-radius-small: 4px;
	--tn-radius-tab: 8px;
	--tn-radius-pill: 9999px;
	--tn-font-size: 13px;
	--tn-font-size-small: 11px;
	--tn-font-weight-semibold: 600;
	--tn-transition: 150ms ease;

	/* Group palette, Nova light values */
	--tn-group-blue: #455fe7;
	--tn-group-cyan: #0a809f;
	--tn-group-gray: #515054;
	--tn-group-green: #008865;
	--tn-group-orange: #cd4208;
	--tn-group-pink: #d13c8c;
	--tn-group-purple: #7c3aed;
	--tn-group-red: #d7263d;
	--tn-group-yellow: #b58900;
}
```

The values above are starting points. The implementation derives hover, pale, and text colours with `color-mix()` and contrast checks. The theme adapter overrides background, text, border, selected, hover, and focus colours from `theme.getCurrent()`.

### 11.3 Group row

Anatomy:

```text
[chevron] [colour pill or dot] Group title             [count] [tags] [more]
```

- Height: 32px, or 28px in compact density.
- Indent: 16px per level.
- Chevron: 16px, rotates 90 degrees when expanded.
- Group pill: pill-shaped in Nova appearance, rounded rectangle in Classic.
- Title: semibold, ellipsis at the available width.
- Count: number of descendant tabs, in a subtle pill.
- Tags: up to two chips, then `+N`.
- More button: appears on hover and focus.
- Hover: background tint from the group colour at 8% to 12%.
- Active group: background tint at 12% and a 2px left rail in the group colour.
- Focus: 2px focus ring, inset.
- Drop target: 2px outline in the group colour and a light tint.

### 11.4 Tab row

Anatomy:

```text
[indent] [favicon] Tab title                  [tag chips] [audio] [close]
```

- Height: 32px.
- Favicon: 16x16, rounded 2px. Fallback is a neutral page icon.
- Title: regular weight, ellipsis.
- Active tab: native selected background and full-opacity text.
- Unloaded tab: 60% opacity, italic title? Italic can hurt readability. Use a dimmed favicon and normal title.
- Pinned tab: pin icon and no close button.
- Audio: speaker icon, click to mute or unmute.
- Container: 2px left stripe. Colour derived from `cookieStoreId` unless the contextual identities API is enabled later.
- Split view: a small split icon and a connected border between the pair.
- Tags: up to two chips, then `+N`.
- Close button: appears on hover and focus.
- Drag handle: the whole row.

### 11.5 Search result row

```text
[type icon] Title with highlighted match
            Work / Project Alpha · @project/alpha
```

- Group results show a folder icon and "N tabs".
- Tab results show a favicon and the group breadcrumb.
- The matched substring is wrapped in a `<mark>` with a subtle accent background.
- Keyboard-selected result uses the same selection style as the tree.

### 11.6 Native appearance modes

| Mode           | Group label                             | Tab radius | Row height | Notes                                |
| -------------- | --------------------------------------- | ---------- | ---------- | ------------------------------------ |
| Nova (default) | Full pill with flat bottom-start corner | 8px        | 32px       | Matches Firefox 161 default.         |
| Classic        | Rounded rectangle, 8px radius           | 8px        | 36px       | Matches pre-Nova Firefox tab groups. |
| Custom         | User selects density and label shape    | User       | User       | For personal preference.             |

The appearance mode is independent of light and dark. Light and dark follow the active Firefox theme. A manual override is available.

### 11.7 Theme integration

```ts
interface ThemeAdapter {
	read(windowId?: number): Promise<ThemeTokens>;
	subscribe(
		windowId: number,
		callback: (tokens: ThemeTokens) => void,
	): () => void;
}
```

Sources, in priority order:

1. User override in AC-GroupTree settings.
2. `browser.theme.getCurrent(windowId)`.
3. System light or dark defaults.

When `theme.onUpdated` fires, the sidebar updates CSS custom properties without remounting the tree.

High contrast and forced colours:

- Use system `Canvas`, `CanvasText`, `Highlight`, and `HighlightText` in `forced-colors` mode.
- Disable group-colour tints that reduce contrast.
- Ensure focus rings remain visible.

### 11.8 Motion

- Expand and collapse: 150ms height and opacity, unless reduced motion is requested.
- Drag: 150ms transform, no spring.
- Toast: 200ms slide and fade.
- Hover: 100ms background transition.
- No animation on initial render.
- Respect `prefers-reduced-motion: reduce`.

### 11.9 Icons

Use a small, consistent icon set with an MIT or similarly permissive licence. Suggested icons:

- Chevron right and down.
- Folder and folder open.
- Tag.
- Search.
- Plus.
- Close.
- More horizontal.
- Pin.
- Speaker and muted speaker.
- Split view.
- Unloaded page.
- Warning.
- Undo.

Custom group iconography should not copy Firefox's proprietary SVG assets. Use simple geometric shapes or a permissive icon library.

---

## 12. Functional requirements

### 12.1 Groups

| ID     | Requirement                                                                                    |
| ------ | ---------------------------------------------------------------------------------------------- |
| FR-G1  | Create a top-level group.                                                                      |
| FR-G2  | Create a subgroup under any group.                                                             |
| FR-G3  | Nest groups to at least 8 levels.                                                              |
| FR-G4  | Rename a group inline.                                                                         |
| FR-G5  | Change a group's colour from the native palette.                                               |
| FR-G6  | Collapse and expand a group, with state persisted.                                             |
| FR-G7  | Move a group within its parent and across parents.                                             |
| FR-G8  | Move a group to the root.                                                                      |
| FR-G9  | Delete a group with options to keep or close its tabs.                                         |
| FR-G10 | Project non-empty top-level groups to native tab groups.                                       |
| FR-G11 | Keep empty groups as virtual folders.                                                          |
| FR-G12 | Show a group path breadcrumb in search and tooltips.                                           |
| FR-G13 | Show direct and descendant tab counts.                                                         |
| FR-G14 | Reject cycles and invalid moves.                                                               |
| FR-G15 | Keep group title, colour, collapse, and order in sync with native groups for top-level groups. |
| FR-G16 | Allow a detached native group to be recreated or removed.                                      |

### 12.2 Tabs

| ID     | Requirement                                                                                                                      |
| ------ | -------------------------------------------------------------------------------------------------------------------------------- |
| FR-T1  | List every tab in the current window in the tree.                                                                                |
| FR-T2  | Activate a tab from the sidebar.                                                                                                 |
| FR-T3  | Close a tab from the sidebar.                                                                                                    |
| FR-T4  | Close all tabs in a group with confirmation.                                                                                     |
| FR-T5  | Move a tab within and between groups.                                                                                            |
| FR-T6  | Pin and unpin a tab, with grouping guards.                                                                                       |
| FR-T7  | Create a new tab in a group.                                                                                                     |
| FR-T8  | Reopen a closed tab into its previous group when possible.                                                                       |
| FR-T9  | Show favicon, title, audio, mute, unloaded, pinned, split-view, and container indicators.                                        |
| FR-T10 | Keep split-view pairs adjacent and in the same group.                                                                            |
| FR-T11 | Adopt native tab reorders and grouping changes.                                                                                  |
| FR-T12 | Show hidden tabs with an indicator and a "show" action if the tabHide API is used by other extensions.                           |
| FR-T13 | Right-click a tab to add it to an existing group through a searchable picker, or wrap it in a new group and name it immediately. |

### 12.3 Tags

| ID       | Requirement                                       |
| -------- | ------------------------------------------------- |
| FR-TAG1  | Add and remove tags on tabs and groups.           |
| FR-TAG2  | Normalize and validate tags.                      |
| FR-TAG3  | Autocomplete from the tag registry.               |
| FR-TAG4  | Rename, merge, and delete tags globally.          |
| FR-TAG5  | Assign tag colours.                               |
| FR-TAG6  | Support URL-scoped tab tags.                      |
| FR-TAG7  | Show inherited group and URL tags distinctly.     |
| FR-TAG8  | Show tag chips on rows, with overflow.            |
| FR-TAG9  | Bulk tag selected nodes.                          |
| FR-TAG10 | Persist tags across restarts and session restore. |
| FR-TAG11 | Filter search results by tag.                     |

### 12.4 Search

| ID     | Requirement                                                             |
| ------ | ----------------------------------------------------------------------- |
| FR-S1  | Live search by title, URL, tag, and group path.                         |
| FR-S2  | Support the query grammar in section 9.10.2.                            |
| FR-S3  | Rank and fuzzy match results.                                           |
| FR-S4  | Navigate results with the keyboard.                                     |
| FR-S5  | Activate or open a result.                                              |
| FR-S6  | Quick search covers all windows.                                        |
| FR-S7  | Show breadcrumbs and highlighted matches.                               |
| FR-S8  | Handle empty queries and no-result queries.                             |
| FR-S9  | Search history off by default.                                          |
| FR-S10 | Return results in under 50ms for 5,000 tabs on the development machine. |

### 12.5 UI and accessibility

| ID     | Requirement                                                                                                   |
| ------ | ------------------------------------------------------------------------------------------------------------- |
| FR-U1  | Render a sidebar per window.                                                                                  |
| FR-U2  | Hide the AC-GroupTree panel when Firefox uses horizontal tabs.                                                |
| FR-U3  | Replace the native vertical-tabs strip while the AC-GroupTree sidebar is shown and vertical tabs are enabled. |
| FR-U4  | Match Firefox tab and group appearance.                                                                       |
| FR-U5  | Follow the active Firefox theme and system contrast settings.                                                 |
| FR-U6  | Offer density and group-label style settings.                                                                 |
| FR-U7  | Support drag and drop with clear drop indicators.                                                             |
| FR-U8  | Support multi-select.                                                                                         |
| FR-U9  | Provide context menus for tabs, groups, and empty space.                                                      |
| FR-U10 | Provide keyboard navigation and shortcuts.                                                                    |
| FR-U11 | Meet WCAG 2.1 AA for the sidebar.                                                                             |
| FR-U12 | Work at sidebar widths from 180px to 600px.                                                                   |
| FR-U13 | Provide first-run onboarding.                                                                                 |
| FR-U14 | Show status counts and sync state.                                                                            |
| FR-U15 | Show toasts with undo for destructive actions.                                                                |
| FR-U16 | Provide an alternative to drag and drop through menus and the keyboard.                                       |

### 12.6 Data and settings

| ID      | Requirement                                                              |
| ------- | ------------------------------------------------------------------------ |
| FR-D1   | Persist the tree per window.                                             |
| FR-D2   | Restore the tree after restart and session restore.                      |
| FR-D3   | Reconcile native group IDs after restart.                                |
| FR-D4   | Export all AC-GroupTree data as JSON.                                    |
| FR-D5   | Import JSON with merge and replace modes.                                |
| FR-D6   | Migrate schema versions with an automatic backup.                        |
| FR-D7   | Keep private-window data in memory only.                                 |
| FR-D8   | Clear all data with confirmation.                                        |
| FR-D9   | Handle storage quota errors gracefully.                                  |
| FR-D10  | Make no network requests.                                                |
| FR-D11  | Provide a diagnostic report without sensitive URLs by default.           |
| FR-SET1 | Configure appearance, density, and group style.                          |
| FR-SET2 | Configure native sync behaviour.                                         |
| FR-SET3 | Configure tag and search defaults.                                       |
| FR-SET4 | Manage data import, export, backup, and reset.                           |
| FR-SET5 | Show current keyboard shortcuts and a link to Firefox's shortcut editor. |

---

## 13. Non-functional requirements

| ID     | Requirement                                                                                           |
| ------ | ----------------------------------------------------------------------------------------------------- |
| NFR-1  | Initial sidebar render under 500ms with 1,000 tabs and 100 groups on the development machine.         |
| NFR-2  | Search under 50ms for 5,000 tabs after the index is built.                                            |
| NFR-3  | Native projection under 1s for 500 tabs in a window with 50 groups, excluding browser animation time. |
| NFR-4  | No data loss on normal shutdown. At most 250ms of changes may be lost on a crash.                     |
| NFR-5  | No unhandled promise rejections in normal operation.                                                  |
| NFR-6  | WCAG 2.1 AA for the sidebar and options page.                                                         |
| NFR-7  | No network access, telemetry, or remote code.                                                         |
| NFR-8  | Works on Firefox 161 and later desktop, Linux, macOS, and Windows. Firefox 139 to 160 is untested.    |
| NFR-9  | UI strings are externalized for future translation.                                                   |
| NFR-10 | Core domain code has at least 90% line and branch coverage.                                           |
| NFR-11 | Every browser API call has an injectable fake for tests.                                              |
| NFR-12 | The extension passes `web-ext lint` with no errors.                                                   |
| NFR-13 | The sidebar works with the Firefox sidebar on the left or right.                                      |
| NFR-14 | The sidebar works at 100%, 150%, and 200% display scaling.                                            |

---

## 14. Open questions

The decision-summary items are resolved. The remaining open items are Q9, Q10,
Q12, Q13, and Q14.

### Q1. Native hierarchy model

Should top-level groups be real native groups, with nested groups existing only in the sidebar? Or should all groups be virtual, with native groups optional?

- **Decided:** top-level native, nested virtual. This is Option A.
- Alternative: all virtual. Simpler sync, weaker native integration.

### Q2. Primary UI surface

Is a Firefox sidebar acceptable as the primary tree? It is the only surface that can show a persistent recursive tree next to the page.

- **Decided:** Firefox sidebar with the compact vertical tab-strip layout.
- Alternative: a floating window, which is not dockable.
- Alternative: a full-page dashboard, which is not always visible.

### Q3. Vertical tabs behaviour

Should AC-GroupTree coexist with Firefox's native vertical tabs, or replace the native tab surface?

- **Decided:** replace the native vertical tab surface. AC-GroupTree is active
  only when Firefox's native vertical tabs are enabled. While its sidebar is
  open, the native vertical strip is hidden and AC-GroupTree opens at 200px.
  The splitter stays usable, so the panel can be resized. With horizontal tabs,
  the AC-GroupTree panel is hidden and native horizontal tabs remain.
- Alternative: keep native vertical tabs visible beside AC-GroupTree with the
  show-native-tabs userChrome variant.
- Alternative: replace the sidebar with a custom browser build. That is outside a WebExtension.

### Q4. Tab tag scope

Should a tag belong to the tab instance or to the URL?

- **Decided:** tab instance by default, with an "apply to all tabs with this URL" option.
- Alternative: URL by default. Tags survive close and reopen more naturally but apply to duplicates unexpectedly.

### Q5. Search scope

Should search cover the current window or all windows by default?

- **Decided:** current window by default, with a visible all-windows toggle.
- Alternative: all windows by default. More powerful, but results can be noisy.

### Q6. Visual appearance

Should the default look match Firefox 161 Nova or the older Classic tab group style?

- **Decided:** Nova, with a Classic option in settings.
- Alternative: Classic first.

### Q7. Native group deletion

When a native group is removed outside AC-GroupTree, should the tree group be dissolved or kept as a virtual folder?

- **Decided:** keep as a virtual folder with a badge. This prevents silent loss of nested structure.
- Alternative: dissolve and promote children. Fewer empty groups, but data loss.

### Q8. Private windows

Should private-window trees persist?

- **Decided:** no. In-memory only, with a banner.
- Alternative: persist locally. This may surprise users and is a privacy risk.

### Q9. Cross-window moves

Should v1 support dragging tabs or groups between browser windows?

- **Recommended:** no. Support native cross-window moves by adoption, and add explicit "Move to window" in P1.
- Alternative: full cross-window drag in v1. More complex reconciliation.

### Q10. Distribution

Will the extension be used only locally, or signed for daily use?

- **Decided:** public listed AMO release under GPL-3.0-only. The extension ID is
  `acgrouptree@andrijacenic.github.io`, and the first public version is `1.0.0`.
- Development builds remain temporary add-ons; release builds are signed
  through AMO.

### Q11. Framework

Is SolidJS + TypeScript 7 acceptable?

- **Decided:** yes. Solid's fine-grained reactivity fits a frequently updating tab tree, and the UI has no virtual DOM overhead.
- Alternative: Preact for a smaller bundle, or Svelte for less runtime. Both would require rewriting the UI layer.

### Q12. Native group collapse

Should collapsing a top-level group in AC-GroupTree also collapse it in the native strip?

- **Recommended:** yes.
- Alternative: keep the two states independent. More flexible but confusing.

### Q13. Close confirmation threshold

How many tabs should trigger a confirmation before closing a group?

- **Recommended:** more than 10.
- The threshold is configurable.

### Q14. Group tag inheritance in search

Should a search for a group tag return tabs inside that group?

- **Recommended:** yes, with inherited tags shown as outlined chips.
- Alternative: only direct tags match. More precise, less useful.

---

## 15. Milestones

Estimates assume one developer working part-time. They are rough and should be revised after the feasibility spike.

### M0. Feasibility spike (complete)

The spike was run on 2026-12-05 with Firefox 161.0 release and Firefox 162.0b5 Developer Edition. Results are in [`docs/SPIKE-RESULTS.md`](docs/SPIKE-RESULTS.md).

Validated:

- `sessions.setTabValue` survives a full browser restart with session restore.
- The native vertical strip hides while AC-GroupTree is open and returns when
  AC-GroupTree closes.
- Switching to horizontal tabs hides the AC-GroupTree panel and restores the
  native horizontal tab bar.
- Opening another sidebar tool replaces the AC-GroupTree panel.
- Selenium can install the extension temporarily and inspect chrome context.
- Chrome context can create native groups with `gBrowser.addTabGroup`.
- `tabs.group` silently unpins pinned tabs, so the guard is mandatory.

Open items carried into M2:

- Group events can be delayed or incomplete. Use a debounced full snapshot reconciliation.
- Native group IDs were stable in one restart but are still treated as unstable.
- Split-view behaviour is not yet tested.

### M1. Core domain model (1 week)

- Types and invariants.
- Tree operations.
- Projection and native order adoption.
- Tag model.
- Query parser and search index.
- Persistence schema and migrations.
- Property tests for invariants.

**Exit criteria:** all core tests pass. No browser APIs in `src/core`.

### M2. Background and native sync (1 week)

- App store and command dispatch.
- Browser API adapters and fakes.
- Event wiring and reconciliation.
- Native projection execution.
- Sessions values and startup hydration.
- Undo and redo.
- Unit and fake-browser tests.

**Exit criteria:** fake-browser scenario tests pass for create, move, group, ungroup, rename, restart, and native adoption.

### M3. Sidebar MVP (1.5 weeks)

- Sidebar shell and port client.
- Tree rendering with virtualization.
- Group and tab rows.
- Collapse and expand.
- Activate and close.
- Quick search tab and results.
- Tag chips and tag editor.
- Theme tokens and light/dark.
- Empty states and onboarding.

**Exit criteria:** a usable tree with search and tags in Firefox, without drag and drop.

### M4. Editing UX (1 week)

- Drag and drop with drop zones.
- Multi-select.
- Context menus.
- Inline rename.
- Colour picker.
- Bulk tagging.
- Keyboard navigation.
- Toasts and undo.

**Exit criteria:** all editing flows work with mouse and keyboard.

### M5. Settings, data, and polish (1 week)

- Options page.
- Export and import.
- Backup and migrations.
- Diagnostic report.
- Responsive layout.
- Accessibility pass.
- Performance pass.

**Exit criteria:** WCAG audit complete. Export and import verified. 1,000-tab performance target met.

### M6. Integration hardening and packaging (1 week)

- Selenium end-to-end suite.
- Vertical and horizontal mode tests.
- Restart persistence tests.
- Firefox stable and Nightly smoke tests.
- Build and package scripts.
- User documentation.

**Exit criteria:** critical end-to-end paths pass on Firefox stable. `.xpi` builds reproducibly.

Total: roughly 6 to 8 weeks part-time. The core risk is native reconciliation, not the UI.

---

## 16. Risks and mitigations

| Risk                                                     | Likelihood | Impact | Mitigation                                                                                  |
| -------------------------------------------------------- | ---------- | ------ | ------------------------------------------------------------------------------------------- |
| Native group sync enters an event loop                   | Medium     | High   | Async queue, expected snapshots, debounce, idempotent projection, scenario tests.           |
| Native group IDs change after restart                    | High       | Medium | Sessions tab UUIDs, Jaccard matching, title and position fallback, repair banner.           |
| Sessions values do not survive full restart              | Medium     | High   | Verify in M0. Fall back to URL and position fingerprints.                                   |
| Sidebar and native vertical tabs reduce page width       | High       | Medium | Compact responsive layout, resizable panel, onboarding guidance, optional focus mode later. |
| Native drag inside a nested group is ambiguous           | High       | Medium | Deterministic adoption rules, sidebar-first nested editing, user documentation.             |
| Pinned tabs are silently unpinned by `tabs.group`        | Medium     | High   | Guard all grouping commands, require confirmation, test.                                    |
| Split-view pairs are separated                           | Medium     | Medium | Atomic pair handling, rejection rules, test.                                                |
| Extension disabled or uninstalled loses nested structure | Medium     | High   | Export and backup, top-level native groups remain, onboarding warning.                      |
| MV3 event page suspends mid-operation                    | Medium     | Medium | Persist after each command, reconnect ports, idempotent commands.                           |
| Large tab counts degrade rendering                       | Medium     | Medium | Virtualization, incremental patches, performance benchmarks.                                |
| Firefox UI changes break the look                        | Medium     | Low    | Token layer, appearance modes, visual regression tests.                                     |
| Storage quota exceeded                                   | Low        | Medium | `unlimitedStorage`, size estimates, export prompt, cleanup tools.                           |
| Favicon loading leaks browsing data                      | Low        | Medium | `referrerpolicy="no-referrer"`, lazy loading, setting to disable favicons.                  |
| Private window data persisted by mistake                 | Low        | High   | Separate in-memory store, tests that assert no writes.                                      |

---

## 17. Testing strategy

The detailed test plan is in [`docs/TEST-PLAN.md`](docs/TEST-PLAN.md). This section summarizes the approach.

### 17.1 Test pyramid

1. **Unit tests** for pure core modules. Fast, deterministic, high coverage.
2. **Property tests** for tree invariants, projection, serialization, and undo.
3. **Component tests** for the sidebar with a fake port and fake browser.
4. **Integration tests** in real Firefox with the extension installed, using Selenium and Marionette.
5. **Manual QA** for themes, accessibility, vertical and horizontal layouts, and visual fidelity.

### 17.2 Tooling

| Layer                       | Tool                                               |
| --------------------------- | -------------------------------------------------- |
| Test runner                 | Vitest                                             |
| Component testing           | `@solidjs/testing-library` + happy-dom             |
| Property testing            | fast-check                                         |
| Browser automation          | Selenium WebDriver for Firefox + geckodriver       |
| Extension build and install | `web-ext`                                          |
| Lint                        | ESLint + `web-ext lint`                            |
| Types                       | TypeScript 7 `tsc --noEmit`                        |
| Coverage                    | `@vitest/coverage-v8`                              |
| CI                          | GitHub Actions with Firefox, geckodriver, and xvfb |

### 17.3 Coverage targets

- `src/core`: 90% lines and branches.
- `src/background`: 85% lines and branches.
- `src/sidebar`: 75% lines and branches.
- Overall: 80% lines and branches.
- All property tests must pass with at least 100 runs per property.

### 17.4 Critical end-to-end scenarios

1. Install the extension, import existing native groups, and show the tree.
2. Create a nested group from selected tabs and verify the native strip projection.
3. Add a tab to a nested group and verify native order.
4. Create, rename, and ungroup a native group outside AC-GroupTree and verify adoption.
5. Restart Firefox and verify tree, tags, and native group mapping.
6. Run with native vertical tabs enabled and verify the native strip hides while AC-GroupTree is open and returns when it closes.
7. Run with native horizontal tabs and verify the AC-GroupTree panel is hidden and the native horizontal bar remains.
8. Search across windows, activate a result, and verify the correct tab is focused.
9. Tag a tab, restart, and verify the tag persists.
10. Export, clear, and import data.
11. Pin a tab, attempt to group it, cancel, then confirm the unpin and verify undo.
12. Create groups from the extension and from chrome context, then verify the tree converges despite delayed or missing group events.

### 17.5 Manual QA matrix

- Firefox stable and Nightly.
- Light, dark, and system themes.
- Default, Alpenglow, and a custom theme.
- Horizontal and vertical native tabs.
- Sidebar left and right.
- Sidebar widths 180px, 240px, 320px, 480px, 600px.
- 100%, 150%, 200% display scaling.
- High contrast and forced colours.
- Reduced motion.
- Keyboard only.
- Multi-window and private window.
- 1,000 tabs, 100 groups, 500 tags.
- Session restore after a crash.
- Extension update and schema migration.
- Uninstall and reinstall.

---

## 18. Appendix

### 18.1 API references

- [tabGroups API](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabGroups)
- [tabs.group](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/group)
- [tabs.move](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/move)
- [tabs.hide](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/tabs/hide)
- [sessions API](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/sessions)
- [sessions.setTabValue](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/sessions/setTabValue)
- [sidebarAction API](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/sidebarAction)
- [Sidebars guide](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/user_interface/Sidebars)
- [theme.getCurrent](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/theme/getCurrent)
- [menus API](https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API/menus)
- [Acorn design system](https://acorn.firefox.com/latest)

### 18.2 Manifest sketch

```json
{
	"manifest_version": 3,
	"name": "AC-GroupTree",
	"version": "1.0.3",
	"description": "AC-GroupTree: recursive tab groups, tags, and search for Firefox.",
	"browser_specific_settings": {
		"gecko": {
			"id": "acgrouptree@andrijacenic.github.io",
			"strict_min_version": "161.0"
		}
	},
	"permissions": [
		"tabs",
		"tabGroups",
		"storage",
		"sessions",
		"menus",
		"unlimitedStorage"
	],
	"background": {
		"scripts": ["background.js"],
		"type": "module"
	},
	"sidebar_action": {
		"default_title": "AC-GroupTree",
		"default_panel": "sidebar.html",
		"default_icon": "icons/sidebar.svg"
	},
	"action": {
		"default_title": "Toggle AC-GroupTree",
		"default_icon": "icons/action.svg"
	},
	"options_ui": {
		"page": "options.html",
		"open_in_tab": true
	},
	"commands": {
		"toggle-sidebar": {
			"suggested_key": {
				"default": "Alt+Shift+T"
			},
			"description": "Toggle the AC-GroupTree sidebar"
		},
		"focus-search": {
			"suggested_key": {
				"default": "Alt+Shift+F"
			},
			"description": "Search tabs and groups"
		}
	},
	"default_locale": "en"
}
```

Notes:

- `theme` is not in permissions because `theme.getCurrent` and `theme.onUpdated` do not require it.
- `tabHide` is not requested in v1.
- Host permissions are not requested.
- The background script is bundled as a single file even if the source uses modules.
- The sidebar does not open on install. The first-run setup checklist lives in the options page and the header shows a dismissible warning until setup is acknowledged.

### 18.3 Settings sketch

```ts
interface Settings {
	appearance: {
		mode: "nova" | "classic" | "custom";
		theme: "auto" | "light" | "dark";
		density: "compact" | "comfortable" | "spacious";
		showFavicons: boolean;
		showUrls: boolean;
		showTagChips: boolean;
		groupLabelStyle: "pill" | "dot" | "folder";
	};
	behavior: {
		syncNativeGroups: boolean;
		syncNativeCollapse: boolean;
		syncNativeTitles: boolean;
		keepVirtualGroups: boolean;
		maxGroupDepth: number;
		closeGroupConfirmThreshold: number;
	};
	tags: {
		includeGroupTagsInSearch: boolean;
		includeUrlTagsInSearch: boolean;
		defaultTabTagScope: "tab" | "url";
	};
	search: {
		scope: "window" | "all-windows";
		fuzzy: boolean;
		resultLimit: number;
		showSearchHistory: boolean;
	};
	data: {
		persistPrivateWindows: false;
		tombstoneDays: number;
		autoBackup: boolean;
	};
}
```

### 18.4 Storage size estimate

For 5,000 tabs with 10 tags each and 500 groups:

- Tree nodes: roughly 5,500 records.
- Average record: 300 to 600 bytes serialized.
- Total: roughly 2 to 4 MB.
- Search index: roughly 3 to 6 MB in memory.
- Tag registry: negligible.

`unlimitedStorage` removes quota pressure. Export files should be streamed or chunked for very large trees.

### 18.5 Glossary of Firefox APIs

| API                       | Use in AC-GroupTree                               |
| ------------------------- | ------------------------------------------------- |
| `tabs.query`              | Snapshot tabs for a window.                       |
| `tabs.group`              | Create a native group or add tabs to one.         |
| `tabs.ungroup`            | Remove tabs from native groups.                   |
| `tabs.move`               | Reorder tabs and move them between native groups. |
| `tabs.remove`             | Close tabs.                                       |
| `tabs.create`             | Create a new tab in a group.                      |
| `tabGroups.query`         | Snapshot native groups.                           |
| `tabGroups.update`        | Sync title, colour, and collapse.                 |
| `tabGroups.move`          | Reorder native groups.                            |
| `sessions.setTabValue`    | Stable tab UUID.                                  |
| `sessions.setWindowValue` | Stable window key.                                |
| `theme.getCurrent`        | Read theme colours.                               |
| `sidebarAction.toggle`    | Toolbar button action.                            |
| `menus.create`            | Tab context menu items.                           |
| `storage.local`           | Persist tree, tags, settings, and backups.        |

---

## 19. Definition of done for v1

- All FR-G, FR-T, FR-TAG, FR-S, FR-U, and FR-D requirements are implemented or explicitly deferred with an owner and a reason.
- Core unit and property tests pass with at least 90% coverage.
- Component tests cover the tree, search, tags, keyboard, and drag reducer.
- End-to-end tests 1 through 10 in section 17.4 pass on Firefox stable.
- `web-ext lint` reports no errors.
- WCAG 2.1 AA audit passes for the sidebar and options page.
- 1,000-tab performance targets are met.
- Export, import, backup, and migration work.
- Documentation covers installation, usage, limitations, and recovery.
- A reproducible `.xpi` is built and tested locally.
