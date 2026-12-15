# Installation

AC-GroupTree runs in the Firefox sidebar or in the Chrome and Edge side panel.
With the optional Firefox userChrome setup it also replaces the native vertical
tab strip while the sidebar is open. This guide covers the public setup, the
demo profile, temporary and persistent installs, updates, and uninstall steps.

## Requirements

- Firefox 161 or later for the Firefox build. Tested on Firefox 161 release and
  Firefox 162 Developer Edition.
- Chrome or Edge 116 or later for the Chromium build. Older Chromium versions
  lack `sidePanel.open()`.
- Node.js 22 LTS or later and npm 10 or later to build from source.
- Firefox's vertical-tabs mode for the full Firefox tab-strip experience.

The add-on uses the extension ID `acgrouptree@andrijacenic.github.io`. It is a new
ID, so it installs separately from the old TabNest build.

The latest GitHub release is available. The public AMO listing is pending. The
demo and temporary-install sections below describe building and testing the
release from source.

## Quick demo

The fastest way to see AC-GroupTree is the demo profile:

```bash
npm install
npm run start:tabstrip
```

The script:

- builds the demo bundle,
- creates or reuses `artifacts/tabstrip-profile`,
- installs the userChrome block and required preference,
- enables vertical tabs,
- launches Firefox with AC-GroupTree loaded. Open it from the toolbar action or
  with `Alt+Shift+T`; it does not open automatically.

The demo window is reseeded on every launch. Changes made while exploring are
not preserved. Branches start collapsed so the main groups fit in the first
view. The demo includes tags such as `@work`, `@papers`, `@frontend`, and
`@tech`.

Environment variants:

```bash
VERTICAL_TABS=0 npm run start:tabstrip   # test horizontal-tabs mode
NATIVE_TABS=show npm run start:tabstrip  # keep native tabs beside AC-GroupTree
HEADLESS=1 npm run start:tabstrip        # headless development session
FIREFOX_BIN=/path/to/firefox npm run start:tabstrip
```

The extension is installed temporarily by `web-ext`, so it disappears when
Firefox closes. The profile itself remains for the next run.

### Chrome and Edge demo

For a disposable Chrome or Edge development profile, run:

```bash
npm install
npm run start:tabstrip:chrome
```

The script builds the Chrome demo bundle, creates or reuses
`artifacts/chrome-tabstrip-profile`, and launches the browser with
AC-GroupTree loaded. Chrome keeps its native tab strip; open the side panel
from the toolbar button or with `Alt+Shift+T`. The demo workspace is reseeded
on each launch.

Environment variants:

```bash
CHROME_BIN=/path/to/chrome npm run start:tabstrip:chrome
HEADLESS=1 npm run start:tabstrip:chrome
```

Some branded Chrome builds ignore command-line extension loading. If the
extension does not appear, use Chromium or Chrome for Testing with `CHROME_BIN`,
or enable Developer mode in the launched profile and load `dist/chrome` once.
The launcher opens `chrome://extensions` automatically when it detects branded
Chrome without a loaded extension. The profile keeps unpacked extensions for
later runs.

## Development: temporary install

Use this when you want AC-GroupTree in your normal Firefox profile. The add-on
must be loaded again after every Firefox restart.

1. Install dependencies and build:

    ```bash
    npm ci
    npm run build
    ```

2. Open `about:debugging#/runtime/this-firefox`.

3. Choose **Load Temporary Add-on** and select `dist/firefox/manifest.json`.

4. Install the userChrome stylesheet:

    ```bash
    npm run install:userchrome
    ```

5. Restart Firefox.

6. Open the panel from the toolbar button, with `Alt+Shift+T`, or from the
   options page's **Open panel** button. Firefox's native sidebar headers
   are hidden while AC-GroupTree is open.

## Install in Chrome or Edge

1. Build the Chromium target:

    ```bash
    npm ci
    npm run build:chrome
    ```

2. Open `chrome://extensions` in Chrome or `edge://extensions` in Edge and
   enable **Developer mode**.
3. Choose **Load unpacked** and select the `dist/chrome` directory.
4. Pin AC-GroupTree from the extensions toolbar menu.
5. Click the toolbar button, press `Alt+Shift+T`, or use **Open panel** in
   options. The side panel does not open automatically on install.
6. Optional: open the extension details and enable **Allow in Incognito** to use
   AC-GroupTree in private windows. Chromium does not allow extension pages in
   incognito tabs, so quick search is disabled in private windows there.

Chrome and Edge keep their native tab strip. AC-GroupTree runs alongside it in
the side panel; the Firefox userChrome setup below is not needed.
For a disposable demo profile, use `npm run start:tabstrip:chrome` as described
above.

You can also run a temporary development session with:

```bash
npm run start
```

This uses `web-ext run` and the Firefox binary at `/usr/bin/firefox`. For
another binary, use `npm run start:tabstrip` with `FIREFOX_BIN`, or run
`web-ext` directly.

To produce a package without installing it:

```bash
npm run package
```

The package script writes
`artifacts/ac-grouptree-firefox-<version>.zip` and
`artifacts/ac-grouptree-chrome-<version>.zip`. Firefox's AddonManager flow
below expects an `.xpi`, so copy and rename the Firefox package first:

```bash
VERSION=$(node -p "require('./package.json').version")
cp "artifacts/ac-grouptree-firefox-$VERSION.zip" "artifacts/ac-grouptree-firefox-$VERSION.xpi"
```

## Set up the full Firefox tab strip

Extensions cannot hide browser chrome, so the full vertical-strip experience
needs a one-time userChrome setup. The AC-GroupTree options page contains the
same checklist, copy buttons, and downloadable snippets.

1. Open the AC-GroupTree options page and find **Setup**. This section appears
   only in the Firefox build.
2. Enable Firefox's vertical-tabs mode.
3. Open `about:support`, click **Open Folder** next to Profile Folder, and create
   `chrome/userChrome.css` if it does not exist.
4. Copy the **userChrome block** from Setup and append it to
   `chrome/userChrome.css`. Replace any previous AC-GroupTree block.
5. Add the userChrome preference to `user.js`, or set it to `true` in
   `about:config`:

    ```js
    user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
    ```

6. Restart Firefox.
7. In Firefox Settings → General → Startup, enable **Open previous windows and
   tabs**. This is required for tabs and native groups to return after Firefox
   quits.
8. Return to the Setup checklist and mark setup complete. This only hides the
   setup warning; it does not change Firefox settings.

The AC-GroupTree sidebar does not open automatically after install. Open it from
the toolbar action, with `Alt+Shift+T`, or from the options page.

### What the userChrome block does

The block:

- hides Firefox's native vertical tab strip while AC-GroupTree is open,
- opens the AC-GroupTree panel at 200px,
- restores the native strip when the panel closes,
- hides the AC-GroupTree panel in horizontal-tabs mode and leaves the native
  horizontal tab bar visible.

### Development installer

The repository includes a command-line installer for development profiles:

```bash
npm run install:userchrome
```

The installer finds the default Firefox profile from `profiles.ini`, backs up an
existing `chrome/userChrome.css`, writes or replaces a marked block, and adds
the required preference to `user.js`:

```js
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
```

Options:

```bash
npm run install:userchrome -- --profile /path/to/profile
npm run install:userchrome -- --dry-run
npm run install:userchrome -- --native-tabs=hide
npm run install:userchrome -- --native-tabs=show
```

`--native-tabs=hide` is the default and replaces the native vertical strip.
`--native-tabs=show` keeps the native vertical strip visible beside
AC-GroupTree. Horizontal-tabs mode still hides AC-GroupTree.

Restart Firefox after changing the stylesheet or preference. Add-on users who
cannot run npm should use the Setup section in the options page instead.

### Undo the userChrome change

1. Open `chrome/userChrome.css` in the Firefox profile.
2. Remove the whole marked block, including the `AC-GroupTree vertical tab strip
START` and `END` comments.
3. Remove the matching
   `toolkit.legacyUserProfileCustomizations.stylesheets` line from `user.js` if
   AC-GroupTree added it.
4. Restart Firefox.

The installer prints the path of any backup it creates, normally
`userChrome.css.acgrouptree-backup-<timestamp>`. Restore that file if you want
the previous stylesheet back exactly.

## Persistent unsigned install

Release Firefox rejects persistent unsigned extensions, even with
`xpinstall.signatures.required=false`. Use one of these paths for a persistent
install:

- Firefox Developer Edition or Nightly with an unsigned XPI installed through
  the AddonManager.
- A signed package installed through normal Firefox add-on flows.
- A temporary install reloaded after each restart.

For Developer Edition or Nightly:

1. Build the package and give it an `.xpi` name:

    ```bash
    npm run build:firefox
    npm run package:firefox
    VERSION=$(node -p "require('./package.json').version")
    cp "artifacts/ac-grouptree-firefox-$VERSION.zip" "artifacts/ac-grouptree-firefox-$VERSION.xpi"
    ```

2. In `about:config`, set:

    ```text
    xpinstall.signatures.required = false
    extensions.autoDisableScopes = 0
    ```

3. Open the Browser Console with `Ctrl+Shift+J` and install the absolute XPI
   path through the AddonManager:

    ```js
    const xpiPath = "/absolute/path/to/artifacts/ac-grouptree-1.0.3.xpi";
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
            onInstallEnded: (installer, addon) => resolve(addon),
            onInstallFailed: (installer, error) => resolve(error),
        });
        install.install();
    });
    ```

4. Run `npm run install:userchrome` for that profile and restart Firefox.

This flow was verified on Firefox 162 Developer Edition. The exact command and
spike details are in
[SPIKE-RESULTS.md section 3.3](SPIKE-RESULTS.md#33-persistent-unsigned-install-on-developer-edition).

## Update AC-GroupTree

For a temporary install:

1. `npm run build`
2. Reload the add-on from `about:debugging`, or reload the unpacked extension in
   Chrome or Edge.

For a persistent install:

1. `npm run package` and copy the Firefox zip to an `.xpi` as shown above.
2. Install a build with a higher manifest version to update in place.
3. If you remove the old add-on first, its extension storage may be cleared.
4. Rerun `npm run install:userchrome` if the stylesheet changed.

Updating an installed add-on preserves `storage.local`. Removing and
reinstalling can clear it, so keep a backup if the data matters.

## Uninstall

1. Remove the extension from `about:addons` or `about:debugging`.
2. Remove the userChrome block as described above.
3. Restore the installer backup if you want your previous stylesheet back.
4. Optionally delete `artifacts/tabstrip-profile` to remove the demo profile.

## Troubleshooting

| Symptom                                         | Fix                                                                                                            |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| AC-GroupTree is missing in horizontal-tabs mode | Expected. The userChrome block hides the panel unless Firefox is in vertical-tabs mode.                        |
| Native vertical tabs are still visible          | Run `npm run install:userchrome`, confirm the preference is enabled, and restart Firefox.                      |
| The sidebar is blank                            | The temporary add-on was removed by a restart. Load `dist/firefox/manifest.json` again from `about:debugging`. |
| The side panel does not open                    | Use Chrome or Edge 116 or later, pin the extension, and open it from the toolbar or `Alt+Shift+T`.             |
| Quick search fails in a private window          | Chromium does not allow extension pages in incognito tabs. Use quick search in a normal window.                |
| The installer cannot find a profile             | Pass `--profile /path/to/profile`. Find the path in `about:profiles`.                                          |
| Release Firefox rejects the persistent XPI      | Release Firefox requires a signed build. Use Developer Edition or Nightly, or use a temporary install.         |
| The demo workspace reset                        | Expected. The demo reseeds on every launch.                                                                    |
| Changes disappear after restart                 | Temporary add-ons are not persistent. Use a persistent install or reload the add-on.                           |

## Related documents

- [README](../README.md)
- [Usage guide](USAGE.md)
- [Architecture](ARCHITECTURE.md)
- [Development](DEVELOPMENT.md)
- [Spike results](SPIKE-RESULTS.md)
