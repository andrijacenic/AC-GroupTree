# Firefox Feasibility Notes

**Supporting research for the AC-GroupTree specification**

| Field             | Value                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------- |
| Date              | 2026-12-05                                                                                  |
| Browser inspected | Mozilla Firefox 161.0                                                                       |
| OS                | Linux x86_64                                                                                |
| Method            | MDN documentation review, Firefox `omni.ja` schema inspection, Firefox CSS/token inspection |
| Status            | Desktop research complete. Live-browser assumptions still need the M0 spike.                |

This document records what Firefox can and cannot do, with API names and evidence. It is the technical basis for [SPEC.md](../SPEC.md).

The research was collected under the working name TabNest. Historical spike
IDs below keep that name.

---

## 1. Installed environment

```text
Firefox: /usr/bin/firefox
Version: Mozilla Firefox 161.0
OS: Linux x86_64
Default UI: Nova enabled (`browser.nova.enabled = true`)
Sidebar: revamp enabled (`sidebar.revamp = true`)
Vertical tabs pref: `sidebar.verticalTabs = false` by default
```

The installed Firefox was inspected without launching a browser session. WebExtension schemas and browser CSS were extracted from:

- `/usr/lib/firefox/browser/omni.ja`
- `/usr/lib/firefox/omni.ja`

Relevant schema files:

- `chrome/browser/content/browser/schemas/tabGroups.json`
- `chrome/browser/content/browser/schemas/tabs.json`
- `chrome/browser/content/browser/schemas/menus.json`
- `chrome/browser/content/browser/schemas/sidebar_action.json`
- `chrome/toolkit/content/extensions/schemas/manifest.json`
- `chrome/toolkit/content/extensions/schemas/theme.json`

Relevant browser CSS:

- `chrome/browser/skin/classic/browser/tabbrowser/tab.tokens.css`
- `chrome/browser/skin/classic/browser/tabbrowser/tabs.css`
- `chrome/browser/skin/classic/browser/tabbrowser/tab-groups-list.css`
- `chrome/toolkit/skin/classic/global/design-system/tokens.css`

---

## 2. Native tab group API

### 2.1 The `TabGroup` type has no parent

From `tabGroups.json` in Firefox 161:

```json
{
	"id": "TabGroup",
	"type": "object",
	"properties": {
		"collapsed": { "type": "boolean" },
		"color": { "$ref": "Color" },
		"id": { "type": "integer" },
		"title": { "type": "string", "optional": true },
		"windowId": { "type": "integer" }
	}
}
```

There is no `parentId`, no `children`, and no nesting field.

This is the single most important constraint in the project. Native groups cannot be recursive.

### 2.2 Group operations

Firefox 161 provides these `tabGroups` functions:

| Function                             | Purpose                                                    |
| ------------------------------------ | ---------------------------------------------------------- |
| `get(groupId)`                       | Read one group.                                            |
| `query(queryInfo)`                   | Query groups by window, title, colour, or collapsed state. |
| `update(groupId, props)`             | Change title, colour, or collapsed state.                  |
| `move(groupId, { index, windowId })` | Move a group within or between windows.                    |

There is no `create` and no `remove`. Groups are created by `tabs.group` and removed when their last tab leaves.

Events:

| Event       | Fires when                                                       |
| ----------- | ---------------------------------------------------------------- |
| `onCreated` | A group is created indirectly by grouping tabs.                  |
| `onMoved`   | A group is moved within or between windows.                      |
| `onRemoved` | A group is removed because it became empty or its window closed. |
| `onUpdated` | Title, colour, or collapsed state changes.                       |

### 2.3 Group creation and membership

`tabs.group` signature from Firefox 161:

```ts
browser.tabs.group({
  tabIds: number | number[],
  groupId?: number,
  createProperties?: { windowId?: number }
}): Promise<number>
```

Important behaviour from MDN and the schema:

- All tabs in a native group must be adjacent.
- Tabs are moved if needed.
- Pinned tabs are unpinned before grouping. This is dangerous and must be guarded.
- If a call moves tabs out of a group and that group becomes empty, the group is removed.
- A tab can also join a group implicitly when `tabs.move` places it between tabs in that group.

There is no API to reorder groups directly by tab IDs. Group order is derived from tab order. `tabGroups.move` moves a whole group.

### 2.4 Tab group membership on tabs

The `tabs.Tab` type includes:

```ts
groupId?: number; // -1 when not in a group
splitViewId?: number; // -1 when not in a split view
```

`tabs.onUpdated` includes `changeInfo.groupId`:

```json
{
	"groupId": {
		"type": "integer",
		"optional": true,
		"minimum": -1,
		"description": "The tab's new group ID..."
	}
}
```

This means an extension can observe native grouping changes without polling, at least in the schema. The M0 spike must confirm event reliability in practice.

### 2.5 Native group menu limitation

The `menus.ContextType` enum in Firefox 161 is:

```text
all, page, frame, selection, link, editable, password, image,
video, audio, launcher, bookmark, page_action, tab, tools_menu
```

There is no `tab_group` context. AC-GroupTree cannot add items to the native tab group context menu. Group actions must live in the extension sidebar or a toolbar popup.

AC-GroupTree's sidebar opens a normal Firefox menu with `menus.overrideContext` instead of drawing its own popup. Firefox renders that menu, so it can extend beyond the sidebar and is not clipped by the panel width.

---

## 3. Sidebar API and vertical tabs

### 3.1 Sidebar capabilities

`sidebar_action` manifest key:

```json
{
	"default_title": "AC-GroupTree",
	"default_panel": "sidebar.html",
	"default_icon": "icons/sidebar.svg",
	"open_at_install": true
}
```

`sidebarAction` functions:

- `open()`
- `close()`
- `toggle()`
- `isOpen()`
- `setPanel()`, `getPanel()`
- `setTitle()`, `getTitle()`
- `setIcon()`

There is no `onOpened` or `onClosed` event. The practical way to detect sidebar lifetime is a long-lived `runtime.connect` port from the sidebar document. When the document unloads, the port disconnects.

### 3.2 Native vertical tabs and extension sidebars coexist

The revamped Firefox sidebar keeps the native vertical tab strip in its main column and opens extension sidebars in an adjacent tool panel. This was verified live on Firefox 161.0 release and Firefox 162.0b5 Developer Edition.

Observed layout at 1366x768 with `sidebar.verticalTabs=true`:

- Native vertical tab strip: about 249px wide, always visible.
- AC-GroupTree sidebar panel: about 340px wide, opened beside it.
- Both panels visible at the same time.
- Opening Bookmarks replaces the AC-GroupTree tool panel, but the native vertical tab strip stays visible.

Observed layout with `sidebar.verticalTabs=false`:

- Native horizontal tab strip: about 44px tall at the top.
- AC-GroupTree sidebar panel: about 340px wide on the left.
- Both visible at the same time.

This means:

- AC-GroupTree does not replace native vertical tabs. It coexists with them.
- Only one tool panel is shown at a time, but the native vertical tab strip is separate from the tool panel.
- AC-GroupTree cannot move, hide, or restyle the native vertical tab strip.
- The extension sidebar must be compact because it consumes additional width beside the native vertical list.
- In horizontal mode, the native strip remains the primary tab surface and AC-GroupTree is an auxiliary tree.

See `docs/assets/tabs.gif` and `docs/assets/tabs.png` for current app visuals.

### 3.3 Native vertical tabs preference

Firefox 161 defines:

```js
pref("sidebar.revamp", true);
pref("sidebar.verticalTabs", false);
pref("sidebar.visibility", "always-show");
pref("sidebar.expandOnHover", true);
```

An extension cannot read or write these preferences through a public API. Test harnesses can set them in a temporary profile through `user.js` or Marionette prefs.

For the product, the extension does not need to know the orientation. It only needs to behave well in both arrangements:

- The sidebar tree is always vertical.
- The native strip is observed, not controlled.
- In vertical mode, both the native vertical list and the AC-GroupTree tree can be visible.
- In horizontal mode, the native strip remains the primary tab list and the sidebar is the tree.
- The tree should stay useful at widths between 180px and 600px.

### 3.4 Can an extension detect native vertical tabs?

Not through a supported API. Options considered:

| Option                                    | Verdict                                                               |
| ----------------------------------------- | --------------------------------------------------------------------- |
| Read `sidebar.verticalTabs` pref          | Not available to WebExtensions.                                       |
| Inspect native tab strip geometry         | No access to browser chrome.                                          |
| Use `sidebarAction.isOpen()`              | Tells whether AC-GroupTree is open, not whether vertical tabs are on. |
| Ask the user in onboarding                | Works but adds friction.                                              |
| Infer from sidebar width or window layout | Fragile, not recommended.                                             |

Recommendation: do not try to detect it. Design the sidebar to work in both cases. Use the sidebar port to know whether AC-GroupTree is currently visible.

---

## 4. Persistence APIs

### 4.1 Why tab IDs are not enough

`tabs.Tab.id` is a session-scoped integer. It is not stable across browser restarts. Native `groupId` may also change when a group is restored.

The extension needs stable identity for:

- Tree membership.
- Tab-instance tags.
- Restoring nested groups after restart.
- Reattaching a restored tab to its previous group.

### 4.2 `sessions.setTabValue`

MDN describes `sessions.setTabValue(tabId, key, value)` as storing a key/value pair associated with a tab. Key properties:

- Only the calling extension can see the value.
- The value is stringified if it is an object.
- The value is associated with the tab, not just the URL.
- If the tab is closed and restored, the extension can retrieve the value.
- MDN's sessions overview explicitly mentions a tab grouping extension as an example use case.

Recommended value:

```ts
{
  v: 1,
  id: "0b6f2f0a-7d4a-4f0e-9f7a-6c2e5d7b9a11",
  windowKey: "5c1d5b8e-2a6f-4a3f-8d0a-0f5a2b7c9e11"
}
```

Key: `acgrouptree.tab`.

### 4.3 `sessions.setWindowValue`

The same pattern applies to windows:

```ts
await browser.sessions.setWindowValue(windowId, "acgrouptree.window", {
	v: 1,
	windowKey,
});
```

This gives a stable tree key even if the numeric `windowId` changes.

### 4.4 What must be verified in M0

The documentation says values survive close and restore. It does not explicitly promise survival across a full browser restart with session restore. The M0 spike must test:

1. Open tabs, set values, close Firefox normally, reopen with session restore.
2. Confirm `sessions.getTabValue` returns the original value.
3. Confirm the values are available before the first reconciliation pass.
4. Repeat with `browser.startup.page = 3` (restore previous session).
5. Repeat after a simulated crash.

If values do not survive full restart, use fingerprint matching:

- Normalized URL.
- Title.
- Position within the window.
- Native group membership.
- Last known group path.

Fingerprint matching is less reliable but workable. The repair banner handles ambiguous cases.

---

## 5. Native group identity across restarts

Native group IDs are documented as potentially different after restore. The design cannot treat them as stable.

### 5.1 Matching strategy

For each window after startup:

1. Build a set of tab UUIDs for every native group.
2. Build a set of tab UUIDs for every persisted top-level tree group.
3. Compute Jaccard similarity between sets.
4. Match pairs with similarity above a threshold, highest first.
5. For unmatched groups, compare title and colour.
6. For remaining groups, compare position in the native strip.
7. Adopt unmatched native groups as new top-level tree groups.
8. Keep unmatched tree groups as virtual folders.

### 5.2 Confidence levels

| Confidence | Criteria                                                  | Action                                   |
| ---------- | --------------------------------------------------------- | ---------------------------------------- |
| High       | Tab UUID overlap above 0.8 or exact native ID still valid | Attach silently.                         |
| Medium     | Overlap 0.4 to 0.8 plus matching title or colour          | Attach and log a diagnostic.             |
| Low        | Only title, colour, or position match                     | Attach but show a subtle repair notice.  |
| None       | No credible match                                         | Adopt as new group, keep old as virtual. |

Do not silently merge two groups with low confidence. Data loss is worse than an extra group.

---

## 6. Visual feasibility

### 6.1 Native tab metrics from Firefox 161

From `tabs.css`:

```css
:root {
	--tab-min-height: 32px;
	--tab-group-label-size: var(--tab-min-height);
	--tab-group-label-padding: 8px;
	--tab-group-line-thickness: 2px;
	--tab-group-line-toolbar-border-distance: 1px;
}

:root[uidensity="compact"] {
	--tab-min-height: 28px;
}

:root[uidensity="touch"] {
	--tab-min-height: 41px;
}

:root[orient="vertical"] {
	--tab-min-height: max(32px, calc(var(--tab-label-line-height) * 1em));
	--tab-margin-block: 2px;
	--tab-padding-inline: var(--space-medium);
}
```

From `tab.tokens.css`:

```css
--tab-border-radius: var(--toolbarbutton-border-radius); /* 8px in Nova */
--tab-background-color-hover: color-mix(in srgb, currentColor 17%, transparent);
--tab-group-blue: light-dark(var(--color-blue-50), var(--color-blue-30));
--tab-group-cyan: light-dark(var(--color-cyan-50), var(--color-cyan-30));
--tab-group-gray: light-dark(var(--color-gray-55), var(--color-gray-40));
--tab-group-green: light-dark(var(--color-green-50), var(--color-green-30));
--tab-group-orange: light-dark(var(--color-orange-50), var(--color-orange-30));
--tab-group-pink: light-dark(var(--color-pink-50), var(--color-pink-30));
--tab-group-purple: light-dark(var(--color-purple-50), var(--color-purple-30));
--tab-group-red: light-dark(var(--color-red-50), var(--color-red-30));
--tab-group-yellow: light-dark(var(--color-yellow-50), var(--color-yellow-30));
```

From `tabs.css`, the Nova group label is a full pill:

```css
.tab-group-label {
	border-radius: calc(var(--tab-group-label-size) / 2);
	border-end-start-radius: calc(var(--tab-group-label-size) / 8);
	font-weight: var(--font-weight-semibold);
	color: var(--tab-group-text-color);
	background-color: var(--tab-group-background-color);
}
```

These values are the basis for the AC-GroupTree design tokens in `SPEC.md`.

### 6.2 Can an extension use Firefox's CSS variables directly?

No. An extension sidebar is a normal HTML document in a separate document tree. Browser chrome CSS variables do not inherit into it.

Workarounds:

1. Recreate the values as AC-GroupTree tokens.
2. Read theme colours through `theme.getCurrent()`.
3. Use `light-dark()`, `prefers-contrast`, and `forced-colors`.
4. Optionally read system fonts through CSS system font keywords such as `menu` and `message-box`.

This is sufficient for a close visual match. It is not pixel-identical to the native tab strip, and it does not need to be.

### 6.3 Firefox design palette

Firefox design tokens define these Nova palette values, among others:

| Token                                 | Light     | Dark      |
| ------------------------------------- | --------- | --------- |
| `color-blue-50` / `color-blue-30`     | `#455fe7` | `#7bb2ff` |
| `color-cyan-50` / `color-cyan-30`     | `#0a809f` | `#4cc4e1` |
| `color-green-50` / `color-green-30`   | `#008865` | `#4acca6` |
| `color-orange-50` / `color-orange-30` | `#cd4208` | `#ff9565` |
| `color-pink-50` / `color-pink-30`     | pink 50   | pink 30   |
| `color-purple-50` / `color-purple-30` | purple 50 | purple 30 |
| `color-red-50` / `color-red-30`       | red 50    | red 30    |
| `color-yellow-50` / `color-yellow-30` | yellow 50 | yellow 30 |
| `color-gray-55` / `color-gray-40`     | `#515054` | `#949297` |

The implementation should pull exact values from the Firefox 161 tokens at build time or copy them into a checked-in palette file with a comment pointing to the source. Do not depend on internal CSS variables at runtime.

---

## 7. Test automation feasibility

### 7.1 Installing the extension

Options:

| Method                                                      | Works with unsigned builds | Notes                                                                              |
| ----------------------------------------------------------- | -------------------------- | ---------------------------------------------------------------------------------- |
| `web-ext run --source-dir dist`                             | Yes, temporary add-on      | Best for development and manual testing.                                           |
| Selenium `driver.install_addon(path, temporary=True)`       | Yes on Firefox 161 release | Verified live. Uses Marionette.                                                    |
| Persistent unsigned install on release Firefox              | No                         | Firefox rejects the unsigned XPI even with `xpinstall.signatures.required=false`.  |
| Persistent unsigned install on Developer Edition or Nightly | Yes                        | Install through `AddonManager.getInstallForFile` in chrome context. Verified live. |
| `about:debugging` manual load                               | Yes, temporary             | Not automatable without UI scripting.                                              |

Recommendation:

- Use `web-ext run` or Selenium temporary installation for development and most end-to-end tests.
- Use Firefox Developer Edition or Nightly with a persistent AddonManager install for restart-persistence tests.
- Set `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` in the test process environment. Without it, Marionette refuses to switch to chrome context.

### 7.2 Inspecting native state

Selenium's Firefox driver supports `driver.set_context("chrome")` in the Marionette-backed WebDriver. In chrome context, the test can access browser internals:

```js
const gBrowser = window.gBrowser;
const tabs = gBrowser.tabs;
const groups = gBrowser.tabGroups;
```

Known test hooks in Firefox 161:

- `gBrowser.addTabGroup(tabs, { label, color })` creates a native group.
- `gBrowser.tabContainer` exposes tabs and groups.
- Group objects have `ungroupTabs()` methods.
- Chrome group IDs are strings such as `"1796476757140-50"`. The WebExtension API exposes numeric IDs such as `1796476757140050`.
- XUL tab elements do not expose the WebExtension tab ID through `tab.id`. Map tabs by `label` or by using the extension API.
- Extension sidebar command IDs follow the pattern `<extension id with @ replaced by _>-sidebar-action`. For `tabnest-spike@local`, the command ID is `tabnest-spike_local-sidebar-action`.
- The extension sidebar loads inside `chrome://browser/content/webext-panels.xhtml` as a nested `<browser id="webext-panels-browser">`. The nested browser can be out of process, so `contentDocument` may be null. Use a harness content script or Marionette frame switching for DOM assertions.

This makes it possible to simulate user actions that happen outside the extension.

Example test flow:

```text
1. Launch Firefox with a temporary profile and the extension installed.
2. Set `sidebar.verticalTabs` in the profile if needed.
3. Use chrome context to create tabs and native groups.
4. Use extension test API or sidebar DOM to create nested groups.
5. Assert native tab order and group membership through chrome context.
6. Restart Firefox with the same profile.
7. Assert the tree and tags were restored.
```

### 7.3 Inspecting the extension sidebar

Options:

1. Use chrome context to access the sidebar browser element and its `contentDocument`, then query DOM nodes by `data-testid`.
2. Use a test-only content script that exposes a `window.postMessage` bridge to the extension.
3. Use the extension's background test API for state assertions and use component tests for UI behaviour.

Recommended combination:

- End-to-end tests assert state and native projection through a test-only messaging bridge.
- Critical UI interactions get a small number of DOM-level tests through the sidebar document.
- Most UI behaviour is covered by component tests with a fake port.

### 7.4 Preferences for test profiles

Create a temporary profile with a `user.js` containing:

```js
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.page", 3);
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("sidebar.revamp", true);
user_pref("sidebar.verticalTabs", false);
user_pref("browser.nova.enabled", true);
user_pref("xpinstall.signatures.required", false);
```

For the vertical tabs scenario, set `sidebar.verticalTabs` to `true`.

For the Classic appearance scenario, set `browser.nova.enabled` to `false`.

### 7.5 Headless testing

Firefox headless plus xvfb is required for chrome-context interactions that need a window. The sidebar may not render in pure headless mode. Use `xvfb-run` on Linux CI.

Recommended CI command:

```bash
xvfb-run -a npm run test:e2e
```

### 7.6 Stability concerns

- Native chrome internals are not a stable public API. Test hooks may break between Firefox versions.
- Pin the Firefox version used by CI. Run a separate non-blocking job against Nightly.
- Prefer public extension APIs for product code. Use chrome internals only in tests.
- Keep test-only code out of production builds. Use a build flag and a separate manifest overlay.

---

## 8. M0 spike checklist

The spike is intentionally small. It should take two to three days and answer the questions that could invalidate the architecture.

### 8.1 Minimal extension

- MV3 manifest with `tabs`, `tabGroups`, `storage`, `sessions`, `menus`, `unlimitedStorage`.
- Sidebar page that lists tabs and native groups.
- Background script that logs all tab and group events.
- Buttons to create a group, add a tab to a group, ungroup a tab, rename a group, and move a group.

### 8.2 Assumptions to verify

| ID  | Assumption                                                                | Test                                                                   | Fallback if false                                                  |
| --- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------ |
| A1  | `sessions.setTabValue` survives full browser restart with session restore | Set value, restart, read value                                         | Fingerprint matching by URL, title, position                       |
| A2  | `tabs.onUpdated` fires with `changeInfo.groupId` on native group changes  | Group and ungroup through native UI, observe events                    | Poll or use `tabGroups` events plus snapshot diff                  |
| A3  | `tabGroups` events fire in a usable order                                 | Log event sequence for create, move, rename, remove                    | Debounced full reconciliation                                      |
| A4  | Native vertical tabs and the AC-GroupTree sidebar can be visible together | Set `sidebar.verticalTabs=true`, open AC-GroupTree, inspect sidebar    | Use a toolbar popup or floating window instead                     |
| A5  | Native group IDs change or stay stable across restart                     | Create groups, restart, compare IDs                                    | Always use fingerprint matching                                    |
| A6  | Selenium can install the extension temporarily                            | `install_addon(..., temporary=True)`                                   | Use `web-ext run` plus manual verification, or Developer Edition   |
| A7  | Selenium chrome context can create native groups                          | Call `gBrowser.addTabGroup`                                            | Use a second test extension as a driver                            |
| A8  | Native tab order can be repaired after nested group edits                 | Create nested groups, verify native order                              | Reduce native projection to a read-only mirror                     |
| A9  | Pinned tabs are unpinned by `tabs.group`                                  | Try grouping a pinned tab                                              | Block pinned grouping entirely                                     |
| A10 | Split-view pair moves atomically                                          | Create split view, group one tab, observe                              | Treat split view as unsupported in v1                              |
| A11 | `tabGroups.onCreated` fires reliably and promptly                         | Create groups from the extension, from chrome context, and from the UI | Use full snapshot reconciliation after a debounce                  |
| A12 | Persistent unsigned install works for restart tests                       | Install through AddonManager on Developer Edition, restart             | Use a signed build or run restart tests manually                   |
| A13 | The extension sidebar command ID can be derived for tests                 | Inspect `SidebarController.sidebars` keys                              | Open the sidebar through `sidebarAction.open()` from the extension |
| A14 | `tabs.onUpdated` covers every tab that enters a group                     | Group tabs from the extension and from chrome context, inspect events  | Full snapshot diff after every group event                         |

### 8.3 Live spike results

The M0 spike was run on 2026-12-05 with:

- Firefox 161.0 release on Linux.
- Firefox 162.0b5 Developer Edition on Linux.
- geckodriver 0.37.1.
- Selenium WebDriver 4.
- A minimal MV3 extension with a sidebar, tab and group logging, and a test page.

Results:

| Assumption | Result                    | Notes                                                                                                                                                                                           |
| ---------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1         | Pass                      | Tab values, group values, and extension storage survived a full restart with session restore. The tab UUIDs matched by title.                                                                   |
| A2         | Pass with caveat          | `tabs.onUpdated` delivered `changeInfo.groupId` for grouped and ungrouped tabs. In one extension-created group, only one of two tabs emitted the event. A full snapshot diff is still required. |
| A3         | Pass                      | `tabGroups.onUpdated`, `onRemoved`, and `onMoved` fired with usable payloads. `onCreated` was sometimes delayed or missing for extension-created groups.                                        |
| A4         | Pass                      | Native vertical tabs and the AC-GroupTree sidebar were visible side by side. Opening Bookmarks replaced the AC-GroupTree tool panel but kept the native vertical strip.                         |
| A5         | Inconclusive              | Native group IDs stayed the same across one restart. The API documentation still says they may change, so fingerprint matching stays in the design.                                             |
| A6         | Pass                      | Selenium temporary installation worked on Firefox 161 release.                                                                                                                                  |
| A7         | Pass                      | Chrome context created groups with `gBrowser.addTabGroup`.                                                                                                                                      |
| A8         | Not fully tested          | Requires the real projection engine.                                                                                                                                                            |
| A9         | Pass                      | Grouping a pinned tab silently unpinned it and moved it into the group. The guard is required.                                                                                                  |
| A10        | Not tested                | Split view requires more setup. The design keeps the atomic-pair rule.                                                                                                                          |
| A11        | Pass with caveat          | `tabGroups.onCreated` fired for native-created groups. It was delayed or absent for extension-created groups in one early run, so do not rely on it alone.                                      |
| A12        | Pass on Developer Edition | Persistent unsigned install through `AddonManager.getInstallForFile` worked on Developer Edition and survived a restart. Release Firefox rejected persistent unsigned install.                  |
| A13        | Pass                      | The command ID `tabnest-spike_local-sidebar-action` opened the extension sidebar from chrome context.                                                                                           |
| A14        | Pass with caveat          | Both tabs emitted `groupId` events in one grouping run, but not in another. Use a debounced full snapshot.                                                                                      |

Additional observations:

- `tabGroups.onCreated` and `tabGroups.onUpdated` can arrive after a short delay. A 50ms debounce is reasonable, but tests should wait for the state, not a fixed sleep.
- `tabGroups.update` with title, colour, and collapsed state can emit more than one `groups.updated` event, one field at a time.
- `tabGroups.move` emits `tabs.moved` events for the tabs in the group and then `groups.moved`.
- `tabs.move` emits one `tabs.moved` event for the directly moved tab.
- Chrome-context group IDs are strings, while the extension API uses numbers.
- The extension sidebar consumes about 340px, and the native vertical strip about 249px, on a 1366px window. The page is left with about 777px. This is tight but usable.
- The native vertical tabs panel has a promotional empty state in a fresh profile. It disappears when tabs are pinned or restored.

The full report is in [`SPIKE-RESULTS.md`](SPIKE-RESULTS.md).

### 8.4 Expected outputs

- A short report with pass/fail for A1 to A14.
- A recorded event trace for create, move, group, ungroup, rename, and remove.
- A recommendation on MV3 event page versus MV2 persistent background.
- A recommendation on whether top-level native projection is stable enough for v1.
- Any changes needed to the data model or reconciliation strategy.

---

## 9. Alternative designs considered

### 9.1 Encode hierarchy in native group titles

Example:

```text
Work
Work / Project Alpha
Work / Project Alpha / Design
```

Pros:

- No custom tree UI.
- Works in native tab strip.

Cons:

- A group with tabs cannot also be a parent of another group.
- No real nesting, indentation, or collapse.
- Title pollution.
- Fragile parsing when the user renames a group.
- Does not solve tags or search.

Verdict: rejected.

### 9.2 Use hidden tabs to create virtual groups

`tabs.hide` can hide tabs, and `tabs.show` can reveal them. An extension could implement workspaces by hiding all tabs outside the active group.

Pros:

- Strong focus mode.
- Native strip shows only the current group's tabs.

Cons:

- Active, pinned, and media-sharing tabs cannot be hidden.
- Hidden tabs still exist and can surprise the user.
- Requires `tabHide` and a user prompt.
- Does not help with nested groups, tags, or search.
- Interferes with native group semantics.

Verdict: not used in v1. Could be a future focus mode.

### 9.3 Use a floating window for the tree

`windows.create({ type: "popup" })` can create a separate window.

Pros:

- Independent of the sidebar.
- Can be positioned next to the browser.

Cons:

- Not dockable.
- Not always on top.
- Loses focus easily.
- Duplicates the sidebar UI.
- Poor multi-window behaviour.

Verdict: not recommended.

### 9.4 Use `userChrome.css` to activate the vertical tab strip

The block used by AC-GroupTree detects `#vertical-tabs[visible]`, hides
`#sidebar-container` while the AC-GroupTree sidebar is open, and opens the
AC-GroupTree panel at 200px. The native splitter stays usable, so the panel can
be resized. Closing AC-GroupTree restores the native vertical list. When
vertical tabs are off, the block hides the AC-GroupTree panel and leaves the
native horizontal tab bar visible.

Pros:

- Enables a pure vertical-only experience.

Cons:

- Unsupported.
- Breaks on Firefox updates.
- Requires user setup outside the extension.
- Cannot be shipped as part of the extension.

Verdict: optional power-user documentation, not a product dependency.

---

## 10. Conclusion

The architecture in `SPEC.md` is feasible with these constraints:

1. Recursive groups live in extension state and render in the sidebar.
2. Native groups represent the top level only.
3. AC-GroupTree is active only in vertical-tabs mode. The userChrome block
   replaces the native vertical strip while AC-GroupTree is open, restores it
   when AC-GroupTree closes, and hides AC-GroupTree when horizontal tabs are in
   use.
4. Persistence depends on the sessions API, with fingerprint fallback.
5. Native group IDs must be remapped after restart.
6. Native drag inside a top-level group is ambiguous for nested subgroups, so the sidebar is the authoritative editing surface.

The highest-risk assumptions were A1, A2, A4, and A5. A1, A2, and A4 passed live testing with caveats. A5 is still treated as unstable because the API documentation says group IDs may change. The M0 findings are recorded in `SPIKE-RESULTS.md`.
