# AC-GroupTree

Andrija Cenic's Group Tree: a personal Firefox extension for recursive tab
groups, tags, and search.

AC-GroupTree keeps a recursive tree of tabs and groups. A group can contain
tabs and other groups. Drag a tab into a group, drag one group into another,
collapse branches, tag tabs, and search by title, URL, or tag. Top-level groups
are projected to real Firefox tab groups. Nested groups live in the
AC-GroupTree tree.

AC-GroupTree is designed for Firefox's native vertical-tabs mode. With
horizontal tabs it is inactive and its panel is hidden.

## Status

Implemented for personal use with SolidJS, TypeScript 7, Vite, Vitest, and a
real-Firefox Selenium suite. The extension is not packaged for addons.mozilla.org
and is not a store product.

The add-on uses the new `acgrouptree@andrijacenic.local` extension ID, so it
installs as a separate add-on from the old TabNest build.

The current deliverables are:

- [SPEC.md](SPEC.md): product and technical specification.
- [docs/FEASIBILITY.md](docs/FEASIBILITY.md): Firefox API research and the M0 spike checklist.
- [docs/SPIKE-RESULTS.md](docs/SPIKE-RESULTS.md): live Firefox results for the riskiest assumptions.
- [docs/TEST-PLAN.md](docs/TEST-PLAN.md): unit, integration, end-to-end, and manual test plan.

Current code:

- `src/core/`: framework-agnostic tree, projection, reconciliation, tags, search, and persistence.
- `src/background/`: Firefox event handling, native group sync, state machine, and command protocol.
- `src/sidebar/`: SolidJS recursive tree and tag inspector.
- `src/options/`: SolidJS settings page.
- `tests/`: unit and integration tests backed by an in-memory Firefox API fake.
- `userChrome/` and `scripts/`: vertical-tabs replacement setup.

## The core constraint

Firefox native tab groups are flat. The `tabGroups.TabGroup` type has no parent
field. WebExtensions also cannot draw inside or replace the native tab strip.
There is no extension API for nested native groups or for a custom tab strip in
browser chrome.

AC-GroupTree therefore has two surfaces:

- Native Firefox groups: flat, top-level only.
- The AC-GroupTree sidebar: the full recursive tree and tags.

The sidebar replaces Firefox's native vertical tab strip. It requires a one-time
`userChrome.css` block, because an extension cannot hide browser chrome itself.
While AC-GroupTree is open the block hides the native vertical strip and opens
the AC-GroupTree panel at 200px. Drag the sidebar splitter to resize it. Closing
AC-GroupTree restores the native strip.

With horizontal tabs, the same block hides the AC-GroupTree panel and leaves the
native horizontal tab bar visible. The extension cannot read the
`sidebar.verticalTabs` preference, so the userChrome block is the activation
boundary.

## Use it as a vertical tab strip

For a one-command trial, run `npm run start:tabstrip`. It builds the extension,
creates `artifacts/tabstrip-profile` with the userChrome block installed, and
launches Firefox with AC-GroupTree loaded and vertical tabs enabled. The profile
is reused between runs. The demo build seeds a three-level workspace with tabs,
groups, and subgroups for GitHub, Google Workspace, papers, reference sites, and
news, so there is something to explore immediately. Set `VERTICAL_TABS=0` to
verify that AC-GroupTree hides in horizontal mode. Set `NATIVE_TABS=show` to
keep the native vertical tab list visible beside AC-GroupTree.
Each launch replaces the demo window with the current workspace, so changes made
while exploring are not preserved across restarts. Some branches start collapsed
so all top-level groups fit in the first view; expand them to explore. The demo
includes tags such as `@work`, `@papers`, `@frontend`, and `@tech`.

For daily use in your own profile:

1. Build the extension with `npm run build`, then load `dist/` from
   `about:debugging`, or run `npm run start` for a temporary development
   session.
   A persistent unsigned build requires Firefox Developer Edition, Nightly, or
   a signed package. Release Firefox rejects unsigned persistent installs.
2. Run `npm run install:userchrome`. It appends or replaces a marked block in
   the default Firefox profile's `chrome/userChrome.css`, backs up an existing
   file, and enables
   `toolkit.legacyUserProfileCustomizations.stylesheets` in `user.js`.
   Use `-- --profile /path/to/profile` for a different profile, `-- --dry-run`
   to preview, or `-- --native-tabs=show` to keep native tabs visible.
3. Restart Firefox. AC-GroupTree is active in vertical-tabs mode. While open it
   replaces the native vertical strip.
4. The sidebar opens when the extension is first installed. After that, open it
   from the toolbar button, with `Alt+Shift+T`, or from the options page's
   "Open tab strip" button.
5. Click a tab row once to switch to it. Drag rows onto a group to nest them.
   Click a group row to collapse or expand it. The info button in the footer
   opens group and tab details. The header also has new tab and new group
   buttons, plus a close button at the far right. Firefox's native sidebar
   headers are hidden while AC-GroupTree is open. Click the app icon to open
   the GitHub repository.
6. Click the search button in the sidebar header, or press `Ctrl+Alt+F`
   (`Command+Alt+F` on macOS), to open quick search. It searches every open tab
   across windows in a temporary tab: type to filter, use `↑`/`↓`, press
   `Enter` to switch, or `Esc` to close. Each result shows its tab favicon,
   with a page icon when the tab has none. Change the binding from the options
   page's **Change shortcuts** button or Firefox's extension shortcut
   settings.

Right-click a tab for a custom menu with **Pin/Unpin tab**, **Mute/Unmute tab**,
**New tab in group**, group assignment, **Tab details**, and **Close tab**.
**Add to group** opens a searchable list of groups, **Add to
new group** wraps the tab in a new group and focuses its name field, and
**Remove from group** moves a nested tab back to the root. The menu uses the
same keyboard navigation and viewport clamping as the group menu.

Right-click a group for **Edit group**, which opens the details panel and
focuses the group name, plus new tab, new subgroup, collapse/expand, native
sync, and delete actions. **Collapse all children** folds every nested group
without closing the current group, and **Collapse all groups** folds the whole
window. Action buttons in the details panel are compact icons with hover
tooltips and accessible labels.

If you want to keep Firefox's native vertical tab strip visible beside
AC-GroupTree, choose **Native tabs** in the AC-GroupTree options and turn off
**Hide Firefox's native tabs while AC-GroupTree is open**, then apply the
downloaded or copied userChrome block. The command-line equivalent is
`npm run install:userchrome -- --native-tabs=show`. Horizontal-tabs mode still
hides AC-GroupTree.

To undo the userChrome change, remove the block between the
`AC-GroupTree vertical tab strip START` and `END` comments from
`chrome/userChrome.css` and remove the matching `user.js` line.

## Native group behaviour

- Every top-level AC-GroupTree group maps to one real Firefox tab group.
- Nested groups are sidebar-only. Their tabs are projected into the nearest
  top-level native group in tree order.
- Reordering tabs in Firefox is adopted back into the tree.
- A top-level group with no tabs remains a virtual folder in AC-GroupTree.
- Closing the last tab in a group removes the native group but keeps the tree
  group as an empty folder.
- Private windows stay in memory only and are never projected into native
  groups.

## Tags and search

- Tags can be scoped to a tab instance or to a normalized URL.
- URL tags follow the same URL across tabs and windows.
- Group tags are included in search by default.
- Search indexes titles, URLs, hostnames, tags, and group paths with MiniSearch.
- Quick search covers every open tab across all windows.

## Stack

- Manifest V3, Firefox 161+. Tested on Firefox 161 release and 162 Developer Edition.
- SolidJS + TypeScript 7 + Vite.
- Vitest, `@solidjs/testing-library`, and fast-check.
- Selenium WebDriver + geckodriver for real-Firefox tests.
- `web-ext` for development builds and packaging.
- Plain CSS with design tokens rather than a utility framework.

## What the live spike proved

The M0 spike was run on Firefox 161 release and Firefox 162 Beta on 2026-12-05.
It validated the architecture and corrected one assumption:

1. `sessions.setTabValue` survives a full browser restart with session restore.
2. `tabs.onUpdated` exposes group changes, but not always for every tab. A full
   snapshot diff is still required.
3. Native vertical tabs and the AC-GroupTree sidebar are separate surfaces.
   AC-GroupTree cannot replace the native strip through the extension API
   alone, but the userChrome block can hide the native surface and narrow
   AC-GroupTree while it is open.
4. Persistent unsigned install works on Firefox Developer Edition through the
   AddonManager. Release Firefox rejects it.
5. A `userChrome.css` rule can hide the native vertical strip while the
   AC-GroupTree panel is open and hide the AC-GroupTree panel in horizontal-tabs
   mode. That is the supported activation and replacement path.

The evidence is in [docs/SPIKE-RESULTS.md](docs/SPIKE-RESULTS.md), with
screenshots in [docs/assets](docs/assets).

## Verification

- `npm run verify` passes: TypeScript 7 typecheck, 167 unit and integration
  tests across 17 files, and a production Vite build.
- GitHub Actions runs `npm run verify` and `npm run test:e2e` on every push to
  `main` and every pull request. The E2E job installs Firefox and geckodriver
  before running the Selenium suite. Require both jobs in branch protection.
- `npm run test:e2e` installs the packaged extension into a temporary Firefox
  162 Developer Edition profile with Selenium, opens Alpha, Beta, and Gamma
  tabs, starts in Firefox vertical-tabs mode, checks that a single click
  activates a tab, creates a new tab from the header button,
  adds tabs to groups through the right-click menu, loads the real sidebar
  panel, creates a native Firefox group, runs a search, adds a tag, and verifies
  the state persisted to `storage.local`. It also checks the custom tab menu's
  action order, pin/mute state, remove-from-group and both group assignment
  flows, and that **Tab details** selects the tab.
  Finally it confirms the native vertical strip is hidden and AC-GroupTree opens
  at 200px, drags the splitter to confirm the panel resizes, switches to
  horizontal tabs, and verifies AC-GroupTree is hidden while the native
  horizontal tab bar returns.
- `web-ext lint` reports no errors or notices. The only warning is Solid's
  runtime assigning to `innerHTML`, which is a false positive for this build.

The end-to-end test uses Selenium rather than Playwright because Playwright's
extension support is Chromium-based. The native checks need Firefox chrome
context access to `gBrowser`, native tab groups, and `SidebarController`.

## Next step

Manual QA remains for real drag and drop, tab-strip density at narrow widths,
theme fidelity, and keyboard flows. See [SPEC.md section 15](SPEC.md#15-milestones).

## Local prerequisites

- Node.js 22 LTS or later.
- npm 10 or later.
- `web-ext`.
- geckodriver.
- xvfb for headless end-to-end tests on Linux.

## Repository layout

```text
.
├── README.md
├── SPEC.md
├── public/
│   ├── manifest.json
│   └── icons/
├── src/
│   ├── background/
│   ├── browser/
│   ├── core/
│   ├── options/
│   ├── shared/
│   └── sidebar/
├── tests/
├── scripts/
├── userChrome/
└── docs/
```
