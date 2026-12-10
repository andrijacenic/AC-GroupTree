# <img src="public/icons/icon-128.png" alt="AC-GroupTree icon" width="44" height="44"> AC-GroupTree

Recursive tab groups, tags, and search for Firefox's vertical tab strip.

<p align="center">
  <img src="docs/assets/tabs.gif" alt="AC-GroupTree replacing the Firefox vertical tab strip" width="920">
</p>

AC-GroupTree replaces Firefox's native vertical tab strip with a
repository-style tree. Groups can contain tabs and other groups. Top-level
groups are synced to real Firefox tab groups, while nested groups, tags, and
search live in the sidebar.

[![CI](https://github.com/andrijacenic/AC-GroupTree/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/andrijacenic/AC-GroupTree/actions/workflows/ci.yml)
[![Release](https://github.com/andrijacenic/AC-GroupTree/actions/workflows/release.yml/badge.svg)](https://github.com/andrijacenic/AC-GroupTree/actions/workflows/release.yml)
![Firefox 161+](https://img.shields.io/badge/Firefox-161%2B-ff7139)
![Manifest V3](https://img.shields.io/badge/Manifest-V3-7c3aed)
![License](https://img.shields.io/badge/license-GPL--3.0--only-blue)
[![Status](https://img.shields.io/badge/status-released-brightgreen)](https://github.com/andrijacenic/AC-GroupTree/releases/tag/v1.0.0)

## Highlights

- **Recursive groups.** Drag tabs and groups into other groups to build a tree
  of any depth. Collapse branches and keep the active tab in view.
- **Real native groups.** Every synced top-level group maps to a Firefox tab
  group. Changes in Firefox flow back into the tree.
- **Group tags that travel.** Tag a group once and every descendant group and
  tab inherits the tag in search. Tab-scoped and URL-scoped tags are still
  available for exceptions.
- **Search everything.** Quick search covers titles, URLs, hosts, tags, group
  paths, pinned tabs, and unloaded tabs across every window.
- **Purpose-built menus.** Right-click tabs and groups for custom in-panel
  actions such as pin, mute, group, collapse, edit, and close.
- **A real vertical tab strip.** A small userChrome block hides Firefox's
  native vertical strip while AC-GroupTree is open. Horizontal-tabs mode leaves
  the native tab bar alone.

## Install

### Try the demo

```bash
npm install
npm run start:tabstrip
```

This builds the extension, prepares a dedicated Firefox profile with the
userChrome block, and launches AC-GroupTree with a rich demo workspace. The demo
window is reseeded on each launch. The sidebar does not open automatically; use
the toolbar action or `Alt+Shift+T`.

Useful variants:

```bash
VERTICAL_TABS=0 npm run start:tabstrip   # verify horizontal-tabs mode
NATIVE_TABS=show npm run start:tabstrip  # keep native tabs beside AC-GroupTree
```

### Install in your Firefox

1. Install Node.js 22 or later, then run:

    ```bash
    npm ci
    npm run build
    ```

2. Open `about:debugging#/runtime/this-firefox`, choose **Load Temporary
   Add-on**, and select `dist/manifest.json`.

3. Apply the vertical tab strip stylesheet:

    ```bash
    npm run install:userchrome
    ```

    The installer backs up an existing `userChrome.css`, writes a marked block,
    and enables the required `user.js` preference.

4. Restart Firefox. AC-GroupTree opens when the sidebar is shown from the
   toolbar button, `Alt+Shift+T`, or the options page.
5. In the options page, complete the setup checklist. Enable **Open previous
   windows and tabs** in Firefox settings so tabs and native groups return after
   a restart.

Temporary add-ons must be loaded again after Firefox restarts. Persistent
unsigned installs require Developer Edition or Nightly. Once the AMO listing is
live, the signed build installs normally in release Firefox. Unsigned build
artifacts are attached to the [v1.0.0 release](https://github.com/andrijacenic/AC-GroupTree/releases/tag/v1.0.0).
See the
[installation guide](docs/INSTALL.md) for profile options, native-tab mode,
updates, undo steps, and troubleshooting.

## Use it

- Click a tab row to select it. With the default compact tab-strip layout, a
  single click also activates the tab.
- Drag a tab onto a group to nest it. Drag groups into groups to build a tree.
- Right-click a tab for pin, mute, group assignment, details, and close.
- Right-click a group for edit, new tab, new subgroup, collapse, native sync,
  and delete actions.
- Open quick search with `Ctrl+Alt+F` (`Command+Alt+F` on macOS).
- Tag groups broadly, tag tabs or URLs for exceptions, then search with
  `@tagname`.

The [usage guide](docs/USAGE.md) covers every menu, tag scope, search filter,
and keyboard shortcut.

## Documentation

| Document                                       | Contents                                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| [docs/INSTALL.md](docs/INSTALL.md)             | Demo, temporary and persistent installs, userChrome setup, updates, uninstall, troubleshooting |
| [docs/USAGE.md](docs/USAGE.md)                 | Tree interactions, context menus, details panel, tags, search, shortcuts, native sync          |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)   | Firefox constraints, two-surface design, native group model, code layout                       |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)     | Local setup, commands, tests, CI, packaging, manual QA                                         |
| [docs/RELEASE.md](docs/RELEASE.md)             | AMO listing copy, manual GitHub release workflow, signing, and release checklist               |
| [docs/PRIVACY.md](docs/PRIVACY.md)             | Local data handling and permissions                                                            |
| [SPEC.md](SPEC.md)                             | Full product and technical specification                                                       |
| [docs/TEST-PLAN.md](docs/TEST-PLAN.md)         | Unit, integration, end-to-end, and manual test plan                                            |
| [docs/FEASIBILITY.md](docs/FEASIBILITY.md)     | Firefox API research and feasibility findings                                                  |
| [docs/SPIKE-RESULTS.md](docs/SPIKE-RESULTS.md) | Live Firefox results for the riskiest assumptions                                              |

## Project status

AC-GroupTree 1.0.0 is released on GitHub. The public addons.mozilla.org listing
is pending review. It targets Firefox 161+ and is built with SolidJS,
TypeScript 7, and Vite.
`npm run verify` covers typechecking, the full unit and integration suite, and
a production build. GitHub Actions also runs the full Selenium suite in real
Firefox.

See [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) to build, test, or package it.

## Support

If AC-GroupTree saves you time, you can support its development on Ko-fi.

<p align="center">
  <a href="https://ko-fi.com/andrijacenic">
    <img src="docs/assets/support-me-1.gif" alt="Support me on Ko-fi" width="360">
  </a>
</p>

## License

AC-GroupTree is free software under the GNU General Public License, version 3
only. See [LICENSE](LICENSE).
