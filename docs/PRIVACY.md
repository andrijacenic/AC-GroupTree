# Privacy Policy

AC-GroupTree does not collect, transmit, sell, or share personal data.

## Data stored by the extension

AC-GroupTree uses the browser's local extension storage to keep the data needed
for its features:

- tab and group tree structure,
- tags attached to tabs, groups, and URLs,
- extension settings,
- window identifiers used to reconnect the tree after a restart,
- local recovery metadata such as deleted-group tombstones.

This data stays in the browser profile on the user's device. It is not sent to
the maintainer or to any third party.

Private-window state is kept only in the browser-managed session storage area,
which is memory-only across service worker restarts and cleared when the
browser session ends. It is never written to local extension storage.

## Network access

AC-GroupTree does not make network requests. It has no analytics, telemetry,
advertising, crash reporting, or remote configuration. Tab icons are provided by
the browser from the pages the user already has open. Remote favicon URLs are blocked
by the extension CSP and fall back to local page icons.

## Permissions

- **tabs** reads tab titles, URLs, pinned state, mute state, and discarded state
  so the tree can render and control tabs.
- **tabGroups** reads and updates native browser tab groups for top-level
  AC-GroupTree groups.
- **storage** persists the tree, tags, and settings locally.
- **sessions** (Firefox) stores a per-window identifier so the tree can recover
  after Firefox restarts.
- **sidePanel** (Chrome and Edge) lets the extension open and close its side
  panel in response to a user action. Chromium builds use `storage.session` for
  session-scoped tab and window identity instead of the `sessions` API.

## Optional userChrome setup

The optional `userChrome.css` and `user.js` setup is written by the user in
their Firefox profile. AC-GroupTree can show and download the recommended
snippet, but it cannot read or modify Firefox profile files directly.

## Contact

Questions about this policy can be raised at
<https://github.com/andrijacenic/AC-GroupTree/issues>.
