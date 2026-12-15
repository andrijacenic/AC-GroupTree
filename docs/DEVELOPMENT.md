# Development

This guide covers local setup, commands, tests, CI, packaging, and remaining
manual QA for AC-GroupTree.

## Prerequisites

- Node.js 22 LTS or later.
- npm 10 or later.
- Firefox 161 or later for manual Firefox testing.
- Chrome or Edge 116 or later for manual Chromium testing.
- `web-ext` for temporary runs and packaging.
- geckodriver and Selenium for Firefox end-to-end tests.
- ChromeDriver and Selenium for Chrome end-to-end tests.
- 7-Zip for creating the AMO source review archive.

## Setup

```bash
git clone https://github.com/andrijacenic/AC-GroupTree.git
cd AC-GroupTree
npm ci
```

For a temporary development session:

```bash
npm run build
npm run start
```

`npm run start` uses `web-ext run` and `/usr/bin/firefox`. For the demo profile
and custom Firefox binary support, use `npm run start:tabstrip` instead.

## Commands

| Command                         | Purpose                                                       |
| ------------------------------- | ------------------------------------------------------------- |
| `npm run dev`                   | Rebuild the extension on changes with Vite watch mode         |
| `npm run build`                 | Typecheck and build both target extensions into `dist/`       |
| `npm run build:firefox`         | Build the Firefox extension into `dist/firefox/`              |
| `npm run build:chrome`          | Build the Chrome/Edge extension into `dist/chrome/`           |
| `npm run build:all`             | Build both targets                                            |
| `npm run build:demo`            | Build the demo seed used by the tab-strip launcher            |
| `npm run build:demo:chrome`     | Build the Chrome demo bundle used by the Chrome launcher      |
| `npm run package`               | Build and create both target zips under `artifacts/`          |
| `npm run package:firefox`       | Package `dist/firefox/` only                                  |
| `npm run package:chrome`        | Package `dist/chrome/` only                                   |
| `npm run package:repro-check`   | Build and package twice and compare archive hashes            |
| `npm run package:source`        | Create the source review archive under `artifacts/`           |
| `npm run release:metadata`      | Write release checksums and notes after packaging             |
| `npm run lint`                  | Run `web-ext lint` against the built extension                |
| `npm start`                     | Launch a temporary extension session with `web-ext`           |
| `npm run start:tabstrip`        | Launch the demo profile with userChrome and vertical tabs     |
| `npm run start:tabstrip:chrome` | Launch the Chrome demo profile with the side panel            |
| `npm run install:userchrome`    | Install or update the userChrome block                        |
| `npm run typecheck`             | Run TypeScript without emitting files                         |
| `npm test`                      | Run the Vitest suite once                                     |
| `npm run test:watch`            | Run Vitest in watch mode                                      |
| `npm run test:coverage`         | Run Vitest with V8 coverage                                   |
| `npm run test:e2e`              | Run the Selenium suite in real Firefox                        |
| `npm run test:e2e:chrome`       | Run the Selenium suite in real Chrome                         |
| `npm run test:e2e:restart`      | Reload the extension and restart Firefox with session restore |
| `npm run verify`                | Typecheck, format, tests, build, demo check, lint, repro      |

`start:tabstrip` and `start:tabstrip:chrome` environment options are documented
in [INSTALL.md](INSTALL.md). The Chrome E2E suite needs a Chrome or Chromium
binary and a matching ChromeDriver. It uses `CHROME_BIN` and `CHROMEDRIVER` when
set, otherwise common paths and `PATH`; it builds `dist/chrome` before launching.
Set `E2E_HEADLESS=1` to run Chrome headless. CI runs the suite headless against
Chrome for Testing and its matching ChromeDriver.

## Test suite

`npm run verify` currently covers:

- TypeScript 7 typechecking.
- Prettier formatting.
- The unit and integration test suite.
- Production Vite builds for Firefox and Chromium.
- A production bundle check that rejects demo seed data.
- `web-ext lint` against the built extension.
- A reproducible package hash check for both targets.

The tests are split by responsibility:

| Area                | Coverage                                                                                                |
| ------------------- | ------------------------------------------------------------------------------------------------------- |
| `tests/core/`       | Tree mutations, invariants, projection, native reconciliation, tags, search, persistence, query parsing |
| `tests/background/` | Controller commands, refresh races, native group behavior, pin/mute, persistence                        |
| `tests/browser/`    | Browser API normalization, Chromium adapter, and side-panel coverage                                    |
| `tests/ui/`         | Sidebar store, tree flattening, group and tab context menus, API client                                 |
| `tests/e2e/`        | Real Firefox and Chrome extension flows through Selenium                                                |

The unit and integration suite uses an in-memory API fake at
`src/browser/fake/FakeBrowser.ts` with Firefox and Chromium profiles, plus
`@solidjs/testing-library` for components and fast-check for property-style
checks.

## End-to-end tests

```bash
npm run test:e2e
```

The Firefox E2E runner:

- packages the extension,
- creates a temporary Firefox profile,
- installs the packaged XPI with Selenium,
- opens Alpha, Beta, and Gamma tabs,
- runs tag, search, drag, reorder, native group, sidebar, and context menu
  flows,
- checks persistence in `storage.local`,
- verifies the native vertical strip is hidden and AC-GroupTree opens at 200px,
- resizes the splitter and switches to horizontal-tabs mode.

The result JSON is written to `artifacts/e2e-result.json`. On failure the
runner exits non-zero and preserves the failing checkpoint data.

`npm run test:e2e:restart` covers persistence across browser lifecycle
boundaries. It tags a group and a tab, reloads the background with
`browser.runtime.reload`, then stops Firefox and relaunches it against the same
profile with session restore. The temporary extension is installed again so the
persisted tree is reconciled against the restored tabs, and the assertions check
that the tag stays attached to the same tab by node id and URL. Its result JSON
is written to `artifacts/restart-result.json`.

Selenium is used instead of Playwright because Playwright's extension support is
Chromium-based. The native checks require Firefox chrome context access to
`gBrowser`, native tab groups, and `SidebarController`.

Override the browser or driver when needed:

```bash
FIREFOX_BIN=/path/to/firefox GECKODRIVER=/path/to/geckodriver npm run test:e2e
```

By default the runner uses `geckodriver` from `PATH` and Firefox at
`/usr/lib/firefox/firefox`. If an override path does not exist, the runner
exits with an error naming the relevant environment variable.

## Continuous integration

GitHub Actions runs [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) on
every push to `main` and every pull request.

- **verify** installs dependencies and runs `npm run verify`.
- **e2e** installs Firefox and geckodriver, runs `npm run test:e2e` and
  `npm run test:e2e:restart`, and uploads `artifacts/e2e-result.json` and
  `artifacts/restart-result.json`.

Both jobs should be required in branch protection.

A separate [`.github/workflows/release.yml`](../.github/workflows/release.yml)
workflow is manual-only. It runs verification, packaging, lint, and creates a
draft GitHub release with checksums. See [RELEASE.md](RELEASE.md) before running
it.

## Packaging

```bash
npm run package
```

The package script builds both production bundles and runs
`scripts/package-extension.mjs` per target. That script writes byte-reproducible
zips with sorted entries, fixed timestamps and permissions, and a fixed
compression level. It writes
`artifacts/ac-grouptree-firefox-<version>.zip` and
`artifacts/ac-grouptree-chrome-<version>.zip`, using the version from
`package.json`. The E2E runner copies the Firefox zip to an `.xpi` for Selenium;
copy it yourself when using the AddonManager install flow. Run
`npm run package:repro-check` to build and package both targets twice and
compare hashes.

After creating both archives, `npm run release:metadata` validates the version
fields in the generated manifests, writes `SHA256SUMS.txt`, and generates the
release notes used by the manual Release workflow.

The manifests are generated from `manifests/base.json` plus
`manifests/firefox.json` or `manifests/chrome.json`. Do not add a shared
manifest with both sidebar and side_panel keys.

Solid's compiler normally generates templates that assign to `innerHTML`, which
`web-ext lint` reports as an unsafe dynamic assignment even though every
template is a compile-time constant. The Vite and Vitest configs point Solid at
`src/shared/solid-web.ts`, a DOMParser-based replacement that keeps runtime
behavior unchanged. `web-ext lint` therefore reports no errors, notices, or
warnings:

```bash
npm run lint
```

## Debugging

- Use `npm run start:tabstrip` for the fastest visual loop with the userChrome
  block already installed.
- Load `dist/chrome` as an unpacked extension in Chrome or Edge for Chromium
  manual checks. Chrome 116 or later is required for `sidePanel.open()`.
- Use `about:debugging#/runtime/this-firefox` to inspect the temporary add-on,
  reload it, or open its console.
- The background console contains controller and native sync warnings.
- The sidebar console contains UI errors and command failures.
- The **Runtime** and **Storage** tabs in `about:debugging` help inspect
  persisted state and extension pages.

## Manual QA

Automated coverage is strong, but these still need periodic manual checks:

- real drag and drop with many rows and nested targets,
- tab-strip density and truncation at narrow widths,
- light, dark, and forced-colors theme fidelity,
- keyboard-only flows across the tree, menus, and details panel,
- native group behavior while Firefox is under load or restoring a session,
- userChrome behavior across Firefox release and Developer Edition.

See [TEST-PLAN.md](TEST-PLAN.md) for the full manual matrix and
[SPEC.md section 15](../SPEC.md#15-milestones) for milestone status.

## Related documents

- [README](../README.md)
- [Installation](INSTALL.md)
- [Usage](USAGE.md)
- [Architecture](ARCHITECTURE.md)
- [Release guide](RELEASE.md)
- [Privacy policy](PRIVACY.md)
- [Test plan](TEST-PLAN.md)
