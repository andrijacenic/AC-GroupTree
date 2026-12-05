# TabNest

A custom Firefox extension for recursive tab groups, tags, and search.

TabNest extends Firefox's native tab groups into a folder tree. A group can contain tabs and other groups. Top-level groups remain real Firefox tab groups. Nested groups live in a TabNest sidebar that follows Firefox's tab and group visual language.

## Status

**M1 implementation in progress.** The core tree engine, native projection and
reconciliation, tags, search, persistence, the background controller, and the
options page exist. The SolidJS sidebar is being finished and the extension has
not yet been loaded in Firefox as a complete product.

The current deliverables are:

- [SPEC.md](SPEC.md): product and technical specification.
- [docs/FEASIBILITY.md](docs/FEASIBILITY.md): Firefox API research and the M0 spike checklist.
- [docs/SPIKE-RESULTS.md](docs/SPIKE-RESULTS.md): live Firefox results for the riskiest assumptions.
- [docs/TEST-PLAN.md](docs/TEST-PLAN.md): unit, property, component, end-to-end, manual, performance, and accessibility test plan.

Current code:

- `src/core/`: framework-agnostic tree, projection, reconciliation, tags, search, and persistence.
- `src/background/`: Firefox event handling, native group sync, state machine, and command protocol.
- `src/sidebar/`: SolidJS recursive tree, tag inspector, and search surface.
- `src/options/`: SolidJS settings page.
- `tests/`: unit and integration tests backed by an in-memory Firefox API fake.

## The core constraint

Firefox native tab groups are flat. The `tabGroups.TabGroup` type has no parent field, and WebExtensions cannot draw inside the native tab strip. True recursion therefore requires an extension-owned tree and a sidebar UI.

The recommended design:

- Top-level tree groups are projected to native Firefox tab groups.
- Nested groups exist only in the TabNest sidebar.
- Tabs stay real browser tabs.
- The sidebar shows the full hierarchy, tags, and search.
- When Firefox native vertical tabs are enabled, the native vertical tab strip stays visible and TabNest opens as an adjacent sidebar panel.

See [SPEC.md section 6](SPEC.md#6-feasibility-analysis) for the evidence and [section 7](SPEC.md#7-design-options) for the alternatives.

## Product decisions needed

The full list is in [SPEC.md section 14](SPEC.md#14-open-questions). The top five:

1. **Native mapping:** top-level native groups with nested sidebar-only groups, or all-virtual groups? Recommended: top-level native.
2. **Primary UI:** Firefox sidebar, or a floating window or full-page dashboard? Recommended: sidebar.
3. **Vertical tabs:** is a side-by-side layout with native vertical tabs plus the TabNest panel acceptable? Recommended: yes. The extension cannot hide the native strip.
4. **Tab tags:** tag the tab instance, the URL, or both? Recommended: tab instance by default, with a URL option.
5. **Search scope:** current window or all windows by default? Recommended: current window, with an all-windows toggle.

If no answer is given, the recommended default is used.

## Proposed stack

- Manifest V3, Firefox 161+. Tested on 161.0 release and 162.0b5 Developer Edition.
- SolidJS + TypeScript 7 + Vite.
- Vitest + `@solidjs/testing-library` + fast-check.
- Selenium WebDriver + geckodriver for real-Firefox tests.
- `web-ext` for development builds and packaging.
- Plain CSS with design tokens rather than a utility framework.

## What the live spike proved

The M0 spike was run on Firefox 161 release and Firefox 162 Beta on 2026-12-05. It validated the architecture and corrected one assumption:

1. `sessions.setTabValue` survives a full browser restart with session restore.
2. `tabs.onUpdated` exposes group changes, but not always for every tab. A full snapshot diff is still required.
3. Native vertical tabs and the TabNest sidebar are visible side by side. TabNest does not replace the native vertical tab strip.
4. Persistent unsigned install works on Firefox Developer Edition through the AddonManager. Release Firefox rejects it.

The evidence is in [docs/SPIKE-RESULTS.md](docs/SPIKE-RESULTS.md), with screenshots in [docs/assets](docs/assets).

## Verification

- `npm run verify` passes: TypeScript 7 typecheck, 123 unit and integration
  tests across 12 files, and a production Vite build.
- `npm run test:e2e` installs the packaged extension into a temporary Firefox
  162 Developer Edition profile with Selenium, opens Alpha, Beta, and Gamma
  tabs, loads the real sidebar panel, creates a native Firefox group, runs a
  search, adds a tag, and verifies the state persisted to `storage.local`.
- `web-ext lint` reports no errors or notices. The only warning is Solid's
  runtime assigning to `innerHTML`, which is a false positive for this build.

The end-to-end test uses Selenium rather than Playwright because Playwright's
extension support is Chromium-based. The native checks need Firefox chrome
context access to `gBrowser`, native tab groups, and `SidebarController`.

## Next step

Manual QA remains for real drag and drop, native vertical tabs beside the
TabNest panel, theme fidelity, and keyboard and screen-reader flows. See
[SPEC.md section 15](SPEC.md#15-milestones).

## Local prerequisites

The development machine currently has Firefox 161 and a local Node 22 runtime in
the spike scratch directory. The project needs:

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
└── docs/
```

The planned source layout is in [SPEC.md section 9.3](SPEC.md#93-module-layout).
