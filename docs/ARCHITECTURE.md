# Architecture

AC-GroupTree adds a recursive tree above flat native tab groups. The design is
driven by one hard constraint: WebExtensions cannot replace or draw inside a
browser's tab strip.

## Browser targets

The extension ships one generated manifest per browser target:

- **Firefox 161+** uses `sidebar_action`, a background page, `browser.*`, and
  `sessions` values. An optional userChrome block replaces the native vertical
  tab strip.
- **Chrome and Edge 116+** use `side_panel`, a module service worker,
  `chrome.*`, and `storage.session` backed identity. They keep the native tab
  strip and run AC-GroupTree in the browser side panel.

`src/browser/api.ts` defines the normalized `BrowserApi` and
`BrowserCapabilities`. `src/browser/chromium.ts` wraps `chrome.*`, normalizes
tab, window, and group return shapes, retries transient tab edit errors, exposes
side-panel controls, and implements cold-session identity matching.
`src/browser/index.ts` registers the Chromium adapter and is the entry point
imported by the background, sidebar, options, and search pages. Firefox's
`browser.*` namespace already matches the normalized shape.

## The core constraint

Firefox native tab groups are flat. The `tabGroups.TabGroup` type has no parent
field. WebExtensions also cannot draw inside or replace the native tab strip.
There is no extension API for nested native groups or for a custom tab strip in
browser chrome.

AC-GroupTree therefore has two surfaces:

- **Native Firefox groups.** Flat, top-level only.
- **The AC-GroupTree sidebar.** The full recursive tree, tags, details, and
  search.

In Firefox, the sidebar can replace the native vertical tab strip while it is
open. This requires a one-time `userChrome.css` block because an extension
cannot hide browser chrome itself. The block:

- hides the native vertical strip while AC-GroupTree is open,
- opens the AC-GroupTree panel at 200px,
- restores the native strip when AC-GroupTree closes,
- hides AC-GroupTree in horizontal-tabs mode and leaves the native horizontal
  bar visible.

The extension cannot read `sidebar.verticalTabs`, so the userChrome block is the
activation boundary. See [INSTALL.md](INSTALL.md) for the install and undo
steps.

## Native group model

- Every synced top-level AC-GroupTree group maps to one real browser tab group.
- Nested groups are sidebar-only. Their tabs are projected into the nearest
  top-level native group in tree order.
- Reordering tabs in Firefox is adopted back into the tree.
- A top-level group with no tabs remains a virtual folder in AC-GroupTree.
- Closing the last tab in a group removes the native group but keeps the tree
  group as an empty folder.
- Private windows stay in memory only and are never projected into native
  groups.
- Top-level groups can detach from native sync. Detached groups remain virtual
  folders.

The projection engine is in `src/core/projection.ts` and
`src/core/native.ts`. The background sync layer is `src/background/sync.ts`.

## State and sync flow

1. The background controller hydrates a `WindowTree` from a native snapshot.
2. Sidebar commands move through the background controller and update the tree.
3. Tree changes are projected back to native Firefox groups and tabs.
4. Native changes are reconciled back into the tree with a full snapshot diff.
5. State is persisted to `storage.local` before command responses and broadcast
   to panel views.

On a cold Chromium session, window and tab identities are restored from
`storage.session` before reconciliation. Native group IDs are session-scoped, so
persisted native group bindings are cleared and re-adopted from the live browser
groups.

Tab and group nodes carry stable IDs, parent relationships, order, tags, and
native identifiers. The tree layer is framework-agnostic and lives under
`src/core/`.

## Tags and search

Tag storage has three sources:

- tab tags on one `TabNode`,
- URL tags in `state.urlTags`,
- group tags on `GroupNode`.

Search uses effective tags. `getEffectiveTagsForNode` unions:

```text
direct tab tags
+ every ancestor group tag
+ URL tags for the tab's normalized URL
```

Group tags are transitive, so a tag on Work applies to nested groups and their
tabs. This requires no extra storage: inheritance is computed from the tree.
Moving a tab out of a group removes that group's inherited tags automatically.

The search index is built with MiniSearch and covers titles, URLs, hostnames,
effective tags, and group paths. Query parsing supports tags, groups, URLs,
sites, kind filters, state flags, exclusions, and quoted phrases.

## Rendering and interaction

- SolidJS renders the sidebar, options page, and quick-search page.
- The sidebar tree is flattened into visible rows and rendered without a virtual
  list dependency.
- Group and tab menus are custom in-panel components with shared keyboard
  navigation and viewport clamping.
- The tab strip uses CSS design tokens for light, dark, and forced-colors
  themes.

## Stack

- Manifest V3, Firefox 161+ and Chrome/Edge 116+.
- SolidJS, TypeScript 7, and Vite.
- Vitest, `@solidjs/testing-library`, and fast-check.
- Selenium WebDriver and geckodriver for real-Firefox tests.
- `web-ext` for development builds and packaging.
- Plain CSS with design tokens instead of a utility framework.

## Repository layout

```text
.
├── README.md
├── SPEC.md
├── manifests/
│   ├── base.json
│   ├── firefox.json
│   └── chrome.json
├── public/
│   └── icons/
├── src/
│   ├── background/   browser events, state, native sync, commands
│   ├── browser/      normalized API, Chromium adapter, in-memory fake
│   ├── core/         Tree, projection, tags, search, persistence
│   ├── options/      Settings page
│   ├── search/       Quick-search page
│   ├── shared/       Command and message types
│   └── sidebar/      SolidJS sidebar, store, components, styles
├── tests/
│   ├── background/
│   ├── browser/
│   ├── core/
│   ├── e2e/
│   └── ui/
├── scripts/
├── userChrome/
└── docs/
```

Build outputs go to `dist/firefox/` and `dist/chrome/`.

## What the live spike proved

The M0 spike was run on Firefox 161 release and Firefox 162 Beta on 2026-12-05.
It validated the architecture and corrected one assumption:

1. `sessions.setTabValue` survives a full browser restart with session restore.
2. `tabs.onUpdated` exposes group changes, but not always for every tab. A full
   snapshot diff is still required.
3. Native vertical tabs and the AC-GroupTree sidebar are separate surfaces.
   AC-GroupTree cannot replace the native strip through the extension API alone,
   but the userChrome block can hide the native surface and narrow AC-GroupTree
   while it is open.
4. Persistent unsigned install works on Firefox Developer Edition through the
   AddonManager. Release Firefox rejects it.
5. A `userChrome.css` rule can hide the native vertical strip while the
   AC-GroupTree panel is open and hide the AC-GroupTree panel in horizontal-tabs
   mode.

Evidence and screenshots are in [SPIKE-RESULTS.md](SPIKE-RESULTS.md) and
[assets](assets/).

## Further reading

- [SPEC.md](../SPEC.md) for the full product and technical specification.
- [FEASIBILITY.md](FEASIBILITY.md) for Firefox API research.
- [SPIKE-RESULTS.md](SPIKE-RESULTS.md) for live runtime results.
- [USAGE.md](USAGE.md) for user-facing behavior.
- [DEVELOPMENT.md](DEVELOPMENT.md) for build and test workflow.
