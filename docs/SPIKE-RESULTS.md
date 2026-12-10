# M0 Live Spike Results

**Firefox API validation for AC-GroupTree**

| Field                     | Value                                              |
| ------------------------- | -------------------------------------------------- |
| Date                      | 2026-12-05                                         |
| Status                    | Complete                                           |
| Firefox stable            | 161.0                                              |
| Firefox Developer Edition | 162.0b5                                            |
| OS                        | Linux x86_64                                       |
| Automation                | Selenium WebDriver 4 + geckodriver 0.37.1          |
| Extension                 | Minimal MV3 spike with a sidebar and event logging |
| Evidence                  | Screenshots in `docs/assets/`                      |

This report records the live browser tests that validated the riskiest assumptions in [SPEC.md](../SPEC.md). The research-only notes are in [FEASIBILITY.md](FEASIBILITY.md).

The M0 spike ran under the working name TabNest. Historical artifact and
extension IDs below keep that name.

---

## 1. Questions

The spike had to answer these questions:

1. Does `sessions.setTabValue` survive a full browser restart with session restore?
2. Does `tabs.onUpdated` expose `changeInfo.groupId` reliably when tabs are grouped and ungrouped?
3. Do `tabGroups` events arrive in a usable order?
4. Can native vertical tabs and an extension sidebar be visible at the same time?
5. Can an unsigned extension be installed persistently for restart tests?
6. Can Selenium inspect chrome state and create native groups for test setup?
7. Does `tabs.group` silently unpin pinned tabs?
8. What are the exact command IDs and DOM access paths for the extension sidebar?

---

## 2. Test setup

### 2.1 Spike extension

The spike extension was a small Manifest V3 add-on with:

- A sidebar page listing tabs and groups.
- A background script that logged every tab and group event into memory and `storage.local`.
- A test page inside the extension for Selenium commands.
- A test API for snapshots, group creation, group updates, ungrouping, tab moves, group moves, and session values.

The manifest declared:

```json
{
	"manifest_version": 3,
	"permissions": [
		"tabs",
		"tabGroups",
		"storage",
		"sessions",
		"unlimitedStorage"
	],
	"background": { "scripts": ["background.js"] },
	"sidebar_action": {
		"default_title": "AC-GroupTree Spike",
		"default_panel": "sidebar.html",
		"open_at_install": false
	}
}
```

The extension ID was `tabnest-spike@local`.

### 2.2 Firefox profiles

Three profile configurations were used:

| Profile                      | Purpose                                         | Key preferences                                                         |
| ---------------------------- | ----------------------------------------------- | ----------------------------------------------------------------------- |
| Release temporary            | Install with Selenium `installAddon(..., true)` | `sidebar.revamp=true`, `sidebar.verticalTabs=false`                     |
| Release vertical             | Sidebar coexistence test                        | `sidebar.revamp=true`, `sidebar.verticalTabs=true`                      |
| Developer Edition persistent | Full restart persistence                        | `xpinstall.signatures.required=false`, `extensions.autoDisableScopes=0` |

All profiles disabled the default browser check, telemetry, and first-run prompts.

### 2.3 Chrome context

Chrome context required this environment variable on the test process:

```bash
export MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1
```

Without it, `driver.setContext("chrome")` fails with:

```text
UnsupportedOperationError: System access is required.
Start Firefox with the "MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1" environment variable set to enable it.
```

Once enabled, the tests could access:

```js
window.gBrowser;
window.gBrowser.tabs;
window.gBrowser.tabGroups;
window.SidebarController;
window.WebExtensionPolicy;
window.CustomizableUI;
```

---

## 3. Results

### 3.1 Selenium can install the extension temporarily

**Result: pass.**

`driver.install_addon(xpiPath, true)` installed the unsigned spike extension on Firefox 161 release.

This is sufficient for most end-to-end tests.

### 3.2 Persistent unsigned install on release Firefox

**Result: fail, as expected.**

Placing the XPI in `<profile>/extensions/` and setting `xpinstall.signatures.required=false` did not load the extension on Firefox 161 release.

This is not a blocker for development. It means restart-persistence tests need Developer Edition, Nightly, or a signed build.

### 3.3 Persistent unsigned install on Developer Edition

**Result: pass.**

Firefox 162.0b5 Developer Edition accepted a persistent unsigned install through the AddonManager:

```js
const { AddonManager } = ChromeUtils.importESModule(
	"resource://gre/modules/AddonManager.sys.mjs",
);
const { FileUtils } = ChromeUtils.importESModule(
	"resource://gre/modules/FileUtils.sys.mjs",
);

const install = await AddonManager.getInstallForFile(
	new FileUtils.File(xpiPath),
);

await new Promise((resolve) => {
	install.addListener({
		onInstallEnded: (inst, addon) => resolve(addon),
		onInstallFailed: (inst, error) => resolve(error),
	});
	install.install();
});
```

The extension remained active after a full browser restart and its `storage.local` data was preserved.

### 3.4 Session values survive a full restart

**Result: pass.**

Test sequence:

1. Install the extension persistently on Developer Edition.
2. Open three tabs titled Alpha, Beta, and Gamma.
3. Store a tab UUID on each tab with `sessions.setTabValue`.
4. Store a custom group value on Beta.
5. Create a native group containing Alpha and Beta, titled "Persist Group", colour cyan.
6. Quit Firefox normally.
7. Relaunch with the same profile and `browser.startup.page=3`.
8. Query the restored tabs and their session values.

Observed after restart:

- All three tabs were restored by session restore.
- The tab UUIDs matched exactly by title.
- The custom group value on Beta was restored.
- The native group "Persist Group" was restored with its cyan colour.
- The numeric tab IDs happened to be the same in this run, but the design does not depend on that.
- The extension's stored event log grew from 32 to 38 entries, so `storage.local` persisted across the restart.
- `runtime.onStartup` fired and the background could read every restored tab value immediately.

This validates the persistence design based on the sessions API.

### 3.5 Native group IDs across restart

**Result: inconclusive, but the fallback stays.**

The native group ID was identical before and after the restart in this single run:

```text
1796476884801083
```

MDN still states that group IDs may change after session restore. One successful run is not enough to rely on ID stability. AC-GroupTree will still use:

1. Tab UUID set overlap.
2. Title and colour.
3. Position in the native strip.
4. A repair banner for low-confidence matches.

### 3.6 Grouping and ungrouping events

**Result: pass with caveats.**

Observed events when tabs were grouped:

```text
groups.created  { id, title: "", color: "blue", collapsed: false }
tabs.updated    { tabId, changeInfo: { groupId } }
tabs.updated    { tabId, changeInfo: { groupId } }
groups.updated  { id, title: "Pinned Group", color: "red", collapsed: false }
```

Observed events when tabs were ungrouped:

```text
groups.removed  { group, removeInfo: { isWindowClosing: false } }
tabs.updated    { tabId, changeInfo: { groupId: -1 } }
tabs.updated    { tabId, changeInfo: { groupId: -1 } }
```

Caveats:

- In one extension-created group, only one of the two tabs emitted `tabs.updated` with `groupId`. In another run, both tabs emitted it.
- `tabGroups.onCreated` was sometimes delayed and was missing in one early read that happened only 400ms after the call.
- `tabGroups.update` with title, colour, and collapsed state emitted multiple `groups.updated` events, one field at a time.
- Event order is not guaranteed to match the order of the operations.

Conclusion: use events as invalidation signals, then run a debounced full snapshot reconciliation. Do not rely on a single event to reconstruct group membership.

### 3.7 Group and tab moves

**Result: pass.**

Moving a group with `tabGroups.move` produced:

```text
tabs.moved   { tabId, info: { fromIndex, toIndex, windowId } }
tabs.moved   { tabId, info: { fromIndex, toIndex, windowId } }
groups.moved { group }
```

Moving a single tab with `tabs.move` produced one `tabs.moved` event.

This is enough to detect external reorders. The reconciler should still compare the full native order because `tabs.onMoved` fires only for the tab the user moved directly, not for every tab that shifted.

### 3.8 Pinned tabs are silently unpinned by `tabs.group`

**Result: confirmed.**

Before grouping:

```text
{ title: "C", pinned: true, groupId: -1 }
```

After calling `tabs.group({ tabIds: [C, A] })`:

```text
{ title: "C", pinned: false, groupId: 1796477017912051 }
{ title: "A", pinned: false, groupId: 1796477017912051 }
```

The API does not reject the call. It unpins the tab and groups it.

Conclusion: AC-GroupTree must block grouping a pinned tab until the user explicitly confirms the unpin. The confirmation must be part of the command layer, not only the UI, so keyboard and programmatic paths cannot bypass it.

### 3.9 Native vertical tabs plus AC-GroupTree sidebar

**Result: pass, and the earlier assumption was wrong.**

The spec originally assumed that opening an extension sidebar would replace the native vertical tab strip. The live test showed the opposite.

Vertical tabs mode at 1366x768:

```text
Native vertical tab strip: ~249px wide, visible
AC-GroupTree extension panel:   ~340px wide, visible
Page:                      ~777px wide
```

The native vertical tab strip stayed visible and the AC-GroupTree panel opened beside it. Both were usable at the same time.

Opening the Bookmarks sidebar replaced the AC-GroupTree tool panel, but the native vertical tab strip stayed visible.

Horizontal tabs mode at 1366x768:

```text
Native horizontal tab strip: ~44px tall, visible at top
AC-GroupTree extension panel:     ~340px wide, visible on the left
```

The original spike screenshots are not retained in the repository. Current demo
visuals are in `docs/assets/tabs.gif` and `docs/assets/tabs.png`.

Implications:

- The spec must not promise to replace native vertical tabs.
- The extension sidebar is a compact adjacent panel, not a full-width vertical tab strip.
- The UI must work at widths from 180px to 600px.
- The user can resize the extension panel with Firefox's sidebar splitter.
- The extension cannot hide or restyle the native vertical tab strip.
- The native vertical list and the AC-GroupTree tree can both show tabs, which is duplicate UI. AC-GroupTree must add value through hierarchy, tags, and search rather than trying to be the only tab list.

### 3.10 Chrome state access

**Result: pass with access caveats.**

Observed chrome state:

```js
gBrowser.tabGroups; // Array of group objects
group.id; // string such as "1796476757140-50"
group.label; // title
group.color; // colour name
group.collapsed;
group.tabs; // array of XUL tab elements
gBrowser.addTabGroup(tabs, { label, color }); // works
group.ungroupTabs(); // works
```

Caveats:

- Chrome group IDs are strings, while the WebExtension API exposes numeric IDs.
- XUL tab elements do not expose the WebExtension tab ID through `tab.id`. Use `label` or the extension API for mapping.
- `tab._tPos` was null in headless mode. Use the array index or the extension API for ordering.
- `gBrowser.tabs` returns XUL tab elements, not WebExtension `Tab` objects.

### 3.11 Extension sidebar DOM

**Result: pass with access caveats.**

The extension sidebar loads inside:

```text
chrome://browser/content/webext-panels.xhtml
```

The extension page is loaded in a nested browser:

```html
<browser id="webext-panels-browser" src="moz-extension://.../sidebar.html" />
```

The nested browser can be out of process, so `contentDocument` may be null from chrome context. Direct DOM assertions should use one of:

- A test-only content script bridge inside the extension page.
- Marionette frame switching.
- Component tests with a fake port for most UI behaviour.

The extension sidebar command ID is:

```text
tabnest-spike_local-sidebar-action
```

The pattern is `<extension id with @ replaced by _>-sidebar-action`.

This is the ID to pass to `SidebarController.show()` in chrome-context tests.

### 3.12 Sidebar lifetime detection

**Result: design confirmed, not fully automated.**

There is no `sidebarAction.onOpened` or `onClosed` event. The plan is to keep a long-lived `runtime.connect` port from the sidebar document. When the tool panel is replaced or closed, the port disconnects.

This was not fully automated in the spike, but the sidebar document loaded and unloaded correctly when the tool panel was replaced by Bookmarks.

---

## 4. Updated assumptions

| ID  | Original assumption                        | Result                 | Design change                                       |
| --- | ------------------------------------------ | ---------------------- | --------------------------------------------------- |
| A1  | Sessions values survive full restart       | Pass                   | Keep the sessions-based tab UUID design.            |
| A2  | `tabs.onUpdated` exposes group changes     | Pass with caveat       | Keep the event, add full snapshot reconciliation.   |
| A3  | `tabGroups` events are usable              | Pass with caveat       | Use a debounce and full snapshot, not event replay. |
| A4  | AC-GroupTree replaces native vertical tabs | Wrong                  | AC-GroupTree coexists beside native vertical tabs.  |
| A5  | Native group IDs can be remapped           | Inconclusive           | Keep fingerprint matching and repair UI.            |
| A6  | Temporary install works                    | Pass                   | Use for most end-to-end tests.                      |
| A7  | Chrome context can create groups           | Pass                   | Use `gBrowser.addTabGroup` in test setup.           |
| A8  | Native order can be repaired               | Not fully tested       | Build the projection engine and test it in M2.      |
| A9  | Pinned tabs are unpinned by `tabs.group`   | Pass                   | Add a mandatory confirmation guard.                 |
| A10 | Split view is atomic                       | Not tested             | Keep the atomic-pair rule and test in M2.           |
| A11 | `tabGroups.onCreated` is prompt            | Pass with caveat       | Do not rely on it alone.                            |
| A12 | Persistent unsigned install works          | Developer Edition only | Use Developer Edition or Nightly for restart tests. |
| A13 | Sidebar command ID is derivable            | Pass                   | Use the `<id>_sidebar-action` pattern in tests.     |
| A14 | `tabs.onUpdated` covers every grouped tab  | Pass with caveat       | Use full snapshot reconciliation.                   |

---

## 5. Design changes applied to the spec

1. Native vertical tabs and the AC-GroupTree sidebar are described as side by side, not replacement.
2. The sidebar width target is 180px to 600px with a compact default around 340px.
3. The onboarding copy explains that the native vertical strip stays visible.
4. The test plan uses Developer Edition for restart-persistence tests.
5. The test plan adds a pinned-tab guard scenario and an event-timing scenario.
6. The native sync design uses full snapshot reconciliation after a debounce instead of relying on a single event.
7. The test plan records the extension sidebar command ID and the nested `webext-panels` access caveat.

---

## 6. Limitations

This spike did not cover:

- Split-view tab pairs.
- Cross-window group moves.
- Private windows.
- Containers.
- Sidebar resizing and persistence across restarts.
- The real projection engine for nested groups.
- High tab counts and performance.
- Accessibility and screen readers.
- The extension sidebar when the native sidebar is collapsed to a launcher.
- Firefox 139 through 160. The test used 161 release and 162 Beta.
- Windows and macOS.

These are covered by the test plan or deferred to later milestones.

---

## 7. Reproduction summary

The spike lives in a scratch directory and is not part of the product repository. The reproducible steps are:

```bash
# 1. Download Node and geckodriver into a scratch directory.
# 2. Create the minimal extension with manifest.json, background.js,
#    sidebar.html, sidebar.js, test.html, and test.js.
# 3. Build the XPI.
npx web-ext build --source-dir ext --artifacts-dir artifacts \
  --filename tabnest-spike.xpi

# 4. Launch Firefox with Selenium and MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1.
export MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1

# 5. For temporary install:
#    driver.installAddon(xpiPath, true)

# 6. For persistent install on Developer Edition:
#    AddonManager.getInstallForFile(FileUtils.File(xpiPath))

# 7. For chrome context:
#    driver.setContext("chrome")

# 8. Open the extension sidebar:
#    SidebarController.show("tabnest-spike_local-sidebar-action")
```

The actual product repository will contain a maintained integration harness rather than this scratch script.

---

## 8. Conclusion

The architecture is viable. The two assumptions that mattered most both held:

1. Stable tab identity across a full restart works through `sessions.setTabValue`.
2. Native vertical tabs and the AC-GroupTree sidebar can coexist.

The main correction is UX rather than architecture: AC-GroupTree is an adjacent recursive tree, not a replacement for the native vertical tab strip. The native sync design must use debounced full snapshots because individual events are not complete or prompt enough to reconstruct state on their own.
