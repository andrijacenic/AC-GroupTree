# Release Guide

AC-GroupTree 1.0.3 is released on GitHub. The public listed release on
addons.mozilla.org (AMO) is pending review.

## Release identity

- **Extension ID:** `acgrouptree@andrijacenic.github.io`
- **First public version:** `1.0.0`
- **License:** GNU GPL v3.0 only (`GPL-3.0-only`)
- **Minimum Firefox:** 161
- **Minimum Chrome and Edge:** 116
- **Homepage:** <https://github.com/andrijacenic/AC-GroupTree>
- **Support:** <https://github.com/andrijacenic/AC-GroupTree/issues>
- **Privacy policy:** <https://github.com/andrijacenic/AC-GroupTree/blob/main/docs/PRIVACY.md>
- **Source:** public GitHub repository at release time
- **Data collection:** none

## GitHub release workflow

The only automated release path is
[`.github/workflows/release.yml`](../.github/workflows/release.yml), triggered
manually from **Actions → Release → Run workflow** on `main`
([workflow page](https://github.com/andrijacenic/AC-GroupTree/actions/workflows/release.yml)).

The workflow:

- reads the version from `package.json` and requires the manifest, lockfile, and
  built manifest to match;
- runs `npm run verify`, `npm run lint`, `npm run package`, and
  `npm run package:source`;
- creates a `v<version>` tag and a draft GitHub release by default;
- uploads the Firefox zip, Chromium zip, source archive, and `SHA256SUMS.txt`;
- writes release notes with checksums, the commit link, and the workflow run
  link;
- updates an existing draft release when rerun, but refuses to overwrite a
  published release.

Edit the generated description in GitHub after the run, then publish the draft.
Rerunning a draft refreshes its generated notes, so make description edits after
the final run.
The workflow does not sign or upload to AMO; use the signing process below.
Run it only after CI is green on `main`.

## AMO listing copy

**Summary**

Recursive tab groups, tags, and search for Firefox, Chrome, and Edge.

**Description**

AC-GroupTree is a repository-style tab tree. In Firefox it can replace the
vertical tab strip; in Chrome and Edge it runs in the side panel alongside the
native tab strip. Groups can contain tabs and other groups, branches collapse
recursively, and top-level groups sync with real browser tab groups.

Tag groups once and descendants inherit the tag for search. Tab and URL tags are
available for exceptions. Quick search covers every open tab across windows and
supports `@tag`, `group:`, `site:`, `url:`, state filters, and exclusions.

The full vertical-strip experience uses an optional `userChrome.css` setup.
Without it, AC-GroupTree works as a sidebar tab tree while Firefox's native tab
strip stays visible. The options page includes a setup checklist, downloads, and
the required preference snippet.

AC-GroupTree stores everything locally. It has no telemetry, analytics,
advertising, remote code, or network requests. Private-window state is kept in
memory only.

**Category:** Tabs

**Tags:** tabs, tab groups, vertical tabs, tree, productivity, tags, search

**License:** GNU General Public License v3.0

## Reviewer notes

- `tabs`: renders titles, URLs, pinned/mute/discarded state and controls tabs.
- `tabGroups`: projects top-level tree groups into native browser tab groups.
- `storage`: persists the tree, tags, and settings locally.
- `sessions` (Firefox): stores one window identifier so a tree can recover after
  restart.
- `sidePanel` (Chrome and Edge): opens and closes the browser side panel.
- The extension uses WebExtension APIs only and has no privileged browser chrome
  code.
- The extension does not make network requests or execute remote code.
- The sidebar does not open automatically at install. It opens from the toolbar
  action, `Alt+Shift+T`, or the options page.
- Session restore is recommended because Firefox must restore tabs before native
  tab groups can be reconstructed.

## Pre-release checklist

1. Make the GitHub repository public.
2. Confirm the repository About description, homepage, topics, and license.
3. Run `npm run verify`.
4. Run `npm run test:e2e` and `npm run test:e2e:restart`.
5. Run the manual **Release** workflow with **Draft** enabled.
6. Verify the draft release assets and `SHA256SUMS.txt`.
7. Create the AMO listing and upload `docs/assets/tabs.png` as a screenshot.
8. Upload the package or sign it with the AMO API.
9. Verify the signed build from AMO on a clean Firefox profile.
10. Update README with the AMO install link and badge.

## Source archive for AMO review

If AMO requests source because the shipped bundle is built with Vite, create a
source archive without build output or dependencies:

```bash
npm run package:source
```

Include the build instructions in [DEVELOPMENT.md](DEVELOPMENT.md).

## Signing credentials

`web-ext sign` reads `WEB_EXT_API_KEY` and `WEB_EXT_API_SECRET` from the
environment. These are AMO API credentials, not the Firefox Account password.
Do not commit them.

After the AMO listing exists, a listed-channel signing command is:

```bash
WEB_EXT_API_KEY=... WEB_EXT_API_SECRET=... \
  npx web-ext sign \
  --source-dir dist/firefox \
  --artifacts-dir artifacts \
  --channel listed
```

The first listed submission is normally made through the AMO developer hub so
the listing metadata, license, privacy policy, and reviewer notes can be
reviewed before signing.
