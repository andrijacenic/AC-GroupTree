# TabNest

A custom Firefox extension for recursive tab groups, tags, and search.

TabNest extends Firefox's native tab groups into a folder tree. A group can contain tabs and other groups. Top-level groups remain real Firefox tab groups. Nested groups live in a TabNest sidebar that follows Firefox's tab and group visual language.

## Status

**Specification phase. No application code yet.**

The current deliverables are:

- [SPEC.md](SPEC.md): product and technical specification.
- [docs/FEASIBILITY.md](docs/FEASIBILITY.md): Firefox API research and the M0 spike checklist.
- [docs/TEST-PLAN.md](docs/TEST-PLAN.md): unit, property, component, end-to-end, manual, performance, and accessibility test plan.

## The core constraint

Firefox native tab groups are flat. The `tabGroups.TabGroup` type has no parent field, and WebExtensions cannot draw inside the native tab strip. True recursion therefore requires an extension-owned tree and a sidebar UI.

The recommended design:

- Top-level tree groups are projected to native Firefox tab groups.
- Nested groups exist only in the TabNest sidebar.
- Tabs stay real browser tabs.
- The sidebar shows the full hierarchy, tags, and search.
- When Firefox native vertical tabs are enabled, TabNest replaces the vertical-tabs panel while its sidebar is open.

See [SPEC.md section 6](SPEC.md#6-feasibility-analysis) for the evidence and [section 7](SPEC.md#7-design-options) for the alternatives.

## Product decisions needed

The full list is in [SPEC.md section 14](SPEC.md#14-open-questions). The top five:

1. **Native mapping:** top-level native groups with nested sidebar-only groups, or all-virtual groups? Recommended: top-level native.
2. **Primary UI:** Firefox sidebar, or a floating window or full-page dashboard? Recommended: sidebar.
3. **Vertical tabs:** is replacing the native vertical-tabs panel while TabNest is open acceptable? Recommended: yes.
4. **Tab tags:** tag the tab instance, the URL, or both? Recommended: tab instance by default, with a URL option.
5. **Search scope:** current window or all windows by default? Recommended: current window, with an all-windows toggle.

If no answer is given, the recommended default is used.

## Proposed stack

- Manifest V3, Firefox 139+.
- React + TypeScript + Vite.
- Vitest + Testing Library + fast-check.
- Selenium WebDriver + geckodriver for real-Firefox tests.
- `web-ext` for development builds and packaging.
- Plain CSS with design tokens rather than a utility framework.

## Next step

Run the M0 feasibility spike described in [docs/FEASIBILITY.md section 8](docs/FEASIBILITY.md#8-m0-spike-checklist). It validates the four assumptions that could invalidate the architecture:

1. `sessions.setTabValue` survives a full browser restart with session restore.
2. `tabs.onUpdated` exposes group changes reliably.
3. The TabNest sidebar replaces native vertical tabs.
4. Native group IDs can be remapped after restart.

## Local prerequisites

The development machine currently has Firefox 161 but no Node.js. The spike and implementation need:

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
└── docs/
    ├── FEASIBILITY.md
    └── TEST-PLAN.md
```

The planned source layout is in [SPEC.md section 9.3](SPEC.md#93-module-layout).
