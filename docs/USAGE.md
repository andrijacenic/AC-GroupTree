# Usage

AC-GroupTree is a recursive tab tree in the Firefox sidebar. It has two
surfaces:

- **Firefox tab groups.** Every synced top-level AC-GroupTree group maps to a
  real, flat Firefox tab group.
- **The AC-GroupTree sidebar.** The recursive tree, nested groups, tags, search,
  and details panel live here.

<details>
<summary>View the demo workspace</summary>
<p align="center">
  <img src="assets/tabs.png" alt="The AC-GroupTree demo workspace" width="920">
</p>
</details>

## Open the tab strip

Open AC-GroupTree with any of these:

- the toolbar button,
- `Alt+Shift+T`,
- the options page's **Open tab strip** button.

When open, the sidebar replaces the native vertical tab strip in
vertical-tabs mode. In horizontal-tabs mode the panel is hidden by the
userChrome block and Firefox's native horizontal tab bar remains.

The footer's info button toggles the details panel in tab-strip mode. In normal
sidebar mode the details panel is always visible.

Until setup is marked complete, a warning triangle appears beside the header
search button. It opens the options page's Setup checklist, which covers
vertical tabs, the userChrome block, the required preference, and Firefox's
**Open previous windows and tabs** setting. The warning is an acknowledgment
tracker because Firefox does not expose whether userChrome or session restore is
active to extensions.

## Settings

Open the options page from Firefox's add-on manager or the sidebar's settings
button. Changes apply when you press **Save**; **Reset defaults** restores the
form and **Open tab strip** opens the sidebar.

- **Setup.** Enable vertical tabs, apply the userChrome block and preference,
  enable **Open previous windows and tabs**, and mark setup complete. Copy and
  download buttons provide the required snippets.
- **Appearance.** Visual mode (Firefox Nova, Classic, Custom), theme, density,
  group label style, compact tab-strip layout, favicons, URLs under titles, and
  tag chips.
- **Native tabs.** Choose whether the userChrome block hides Firefox's native
  vertical strip. Copy, download, or preview the matching block and replace the
  marked block in `chrome/userChrome.css`.
- **Native tab groups.** Toggle native group sync, native title sync, native
  collapse sync, and virtual-group retention. Set maximum group depth and the
  close-group confirmation threshold.
- **Tags.** Include or exclude group tags and URL tags in search, and choose the
  default scope for new tab tags.
- **Search.** Default window scope, fuzzy matching, result limit, and search
  history.
- **Keyboard shortcuts.** Shows the current bindings and opens Firefox's
  extension shortcut settings.
- **Data.** Tombstone retention, automatic local backups, and a reminder that
  private-window state is memory-only.

## Tree interactions

- **Tab row.** A single click selects the tab. With the compact tab-strip layout
  enabled (the default), it also activates the tab. Double-click always
  activates it.
- **Group row.** A single click selects the group and toggles it when the
  compact tab-strip layout is enabled. Double-click toggles it otherwise. The
  chevron always toggles the branch.
- **Drag and drop.** Drag a tab or group onto another group to nest it. Drop
  above or below a row to reorder. Drop a tab below a root-level row to move it
  out of its group.
- **Active tab.** The active tab receives the active style. The tree expands
  collapsed ancestors when the active tab changes.
- **Pinned tabs.** Pinned tabs render first and cannot be grouped. Their
  context menu hides group actions.

## Header and footer

The header contains the AC-GroupTree app icon, quick search, new tab, new group,
settings, and close buttons. Clicking the app icon opens the GitHub repository.

The footer shows tab and group counts. In tab-strip mode it also contains the
details toggle.

## Tab context menu

Right-click a tab row for a custom, keyboard-navigable menu:

| Action                    | Behavior                                                                            |
| ------------------------- | ----------------------------------------------------------------------------------- |
| **Pin tab / Unpin tab**   | Toggles the native pinned state. Pinning can move the tab to the pinned root block. |
| **Mute tab / Unmute tab** | Toggles native tab audio muting.                                                    |
| **New tab in group**      | Available for nested, unpinned tabs. Creates a new tab in the same group.           |
| **Add to group**          | Opens the searchable group picker.                                                  |
| **Add to new group**      | Wraps the tab in a new group and focuses the group name field.                      |
| **Remove from group**     | Available for nested tabs. Moves the tab back to the root.                          |
| **Tab details**           | Selects the tab and opens the details panel.                                        |
| **Close tab**             | Closes the native tab. Destructive actions are separated at the bottom.             |

Pinned tabs hide the grouping actions.

## Group context menu

Right-click a group row:

| Action                                      | Behavior                                                                                                    |
| ------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| **Edit group**                              | Opens details, selects the group, and focuses the group name field.                                         |
| **New tab in group**                        | Creates a new tab in this group.                                                                            |
| **New subgroup**                            | Creates a nested group and focuses its name field.                                                          |
| **Collapse group / Expand group**           | Toggles this group only.                                                                                    |
| **Collapse all children**                   | Collapses every descendant group while keeping the selected group open. Shown when descendant groups exist. |
| **Collapse all groups**                     | Collapses every group in the window.                                                                        |
| **Attach native sync / Detach native sync** | Available for top-level groups. Controls whether the group is projected to a native Firefox tab group.      |
| **Delete group, keep tabs**                 | Removes the group and promotes its tabs to the parent.                                                      |
| **Delete group and close tabs**             | Removes the group and closes every tab inside it. This is the final, danger-styled action.                  |

Menus support `ArrowUp`, `ArrowDown`, `Home`, `End`, `Enter`, and `Escape`.

## Details panel

### Group details

Group details include the group path, name editor, color swatches, action icons,
and tags.

Action order:

1. Collapse or expand
2. New tab in group
3. New subgroup
4. Attach or detach native sync for top-level groups
5. Delete group, keep tabs
6. Delete group and close tabs

The two delete actions sit in a separate danger row. Nested groups show a note
that native sync is only available for top-level groups.

### Tab details

Tab details show the hostname, action icons, and tags.

Action order:

1. Activate tab
2. New tab in group, when the tab is nested
3. Close tab

## Tags

AC-GroupTree has three tag sources:

- **Tab tags.** Stored on one tab instance.
- **URL tags.** Stored on a normalized URL and shared by every tab with that
  URL across windows.
- **Group tags.** Stored on a group and inherited by descendant tabs for search.

The tag editor in details shows the tag set you are currently editing. For tabs,
use the **Tab / URL** switch to change between instance tags and URL tags. Group
details edit the group's own tags.

### Group tag inheritance

Group tags are transitive by default. If **Work** contains **Research**, and
Research contains a tab, tagging Work makes `@work` match the tab inside
Research and every other tab below Work. Group rows themselves are not shown in
quick search; the inherited tag is applied to their tabs. The options page can
exclude group or URL tags from search.

By default, search results display the effective tags, including inherited group
tags and URL tags. The details editor still edits direct tags only, so removing
a tag from a tab does not remove an inherited group tag.

This is the recommended pattern: tag broad groups, then add tab or URL tags only
for exceptions. Moving a tab out of a group removes that group's inherited tags
from search automatically.

### Tag editor

- Type a tag and press `Enter` to add it.
- Press `Backspace` in an empty input to remove the last visible tag.
- Suggestions come from the tag registry and exclude tags already visible in
  the current editor.
- Tags are normalized to lowercase, spaces become hyphens, and punctuation is
  restricted.
- Removing a tag from the editor removes it from the current tab or URL scope.

## Search

Open quick search with `Ctrl+Alt+F` in Firefox (`Command+Alt+F` on macOS),
`Ctrl+Shift+F` in Chrome and Edge (`Command+Shift+F` on macOS), or the search
button in the sidebar header. Search opens in a temporary tab and covers open
tabs across all windows. Group rows are not listed; group filters match a tab
through its group path.

Controls:

| Key                     | Action                       |
| ----------------------- | ---------------------------- |
| `ArrowDown` / `ArrowUp` | Move through results         |
| `Enter`                 | Activate the selected result |
| `Escape`                | Close quick search           |

### Query syntax

Multiple positive terms are combined with AND. Prefix a term with `-` to
exclude it. Use quotes for phrases with spaces.

| Query                  | Meaning                                                                       |
| ---------------------- | ----------------------------------------------------------------------------- |
| `firefox`              | Free text across titles, URLs, hosts, tags, and group paths                   |
| `@work`                | Effective tag match, including inherited group tags and URL tags              |
| `tag:work`             | Same as `@work`                                                               |
| `group:research`       | Match a group title or group path                                             |
| `url:mozilla`          | Match the tab URL                                                             |
| `site:example.com`     | Match the hostname, including subdomains                                      |
| `is:tab`               | Only tabs. Quick search lists tabs only, so this is mainly useful for clarity |
| `is:pinned`            | Pinned tabs                                                                   |
| `is:active`            | Active tab                                                                    |
| `is:unloaded`          | Discarded or unloaded tabs                                                    |
| `-@archive`            | Exclude a tag                                                                 |
| `-site:example.com`    | Exclude a site                                                                |
| `"pull request" @work` | Phrase plus tag filter                                                        |

Examples:

```text
@work is:tab
@papers site:arxiv.org
group:research @frontend
"release notes" -@archive
```

## Keyboard shortcuts

| Shortcut                                        | Action                                                 |
| ----------------------------------------------- | ------------------------------------------------------ |
| `Alt+Shift+T`                                   | Open the AC-GroupTree sidebar or side panel            |
| Firefox: `Ctrl+Alt+F` / `Command+Alt+F`         | Open quick search                                      |
| Chrome/Edge: `Ctrl+Shift+F` / `Command+Shift+F` | Open quick search                                      |
| `ArrowDown` / `ArrowUp`                         | Move selection in the sidebar                          |
| `Home` / `End`                                  | Jump to the first or last visible row                  |
| `Enter`                                         | Activate the selected tab or toggle the selected group |
| `Escape`                                        | Clear the sidebar selection or close a menu            |
| `ArrowUp` / `ArrowDown` / `Home` / `End`        | Navigate an open context menu                          |
| `Enter`                                         | Run the focused context menu item                      |

## Native group behavior

- Every synced top-level AC-GroupTree group maps to one real Firefox tab group.
- Nested groups stay in the sidebar. Their tabs are projected into the nearest
  top-level native group in tree order.
- Reordering tabs in Firefox is adopted back into the tree.
- A top-level group with no tabs remains a virtual folder in AC-GroupTree.
- Closing the last tab in a group removes the native group but keeps the tree
  group as an empty folder.
- Detached top-level groups stay as virtual folders and are not projected into
  native groups.
- Private windows stay in memory only and are not projected into native groups.
- Tabs and native groups return after quitting only when **Open previous windows
  and tabs** is enabled in Firefox Settings → General → Startup.

## Vertical and horizontal modes

The userChrome block is the activation boundary. Firefox extensions cannot read
`sidebar.verticalTabs` directly.

- **Vertical tabs:** the native vertical strip is hidden while AC-GroupTree is
  open. The panel starts at 200px and can be resized with the splitter.
- **Horizontal tabs:** the AC-GroupTree panel is hidden and the native
  horizontal tab bar remains.
- **Native tabs visible:** install the stylesheet with
  `npm run install:userchrome -- --native-tabs=show` to keep Firefox's native
  vertical strip visible beside AC-GroupTree.

See the [installation guide](INSTALL.md) for the stylesheet commands and undo
steps.

## Tips

- Tag a group instead of every tab inside it.
- Use URL tags for the same page opened in several windows.
- Use `is:unloaded @tag` to find discarded tabs before cleaning up a group.
- Use **Remove from group** when a tab should lose inherited group tags.
- Pin tabs before grouping if you want them outside the tree's group structure.

## Related documents

- [README](../README.md)
- [Installation](INSTALL.md)
- [Architecture](ARCHITECTURE.md)
- [Development](DEVELOPMENT.md)
- [Specification](../SPEC.md)
