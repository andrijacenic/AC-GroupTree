# Installation

AC-GroupTree runs as a Firefox sidebar and replaces the native vertical tab
strip while the sidebar is open. This guide covers the demo profile, a temporary
install in your own profile, the userChrome stylesheet, persistent unsigned
installs, updates, and uninstall steps.

## Requirements

- Firefox 161 or later. Tested on Firefox 161 release and Firefox 162 Developer
  Edition.
- Node.js 22 LTS or later and npm 10 or later to build from source.
- Firefox's vertical-tabs mode for the full tab-strip experience.

The add-on uses the extension ID `acgrouptree@andrijacenic.local`. It is a new
ID, so it installs separately from the old TabNest build.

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
- launches Firefox with AC-GroupTree loaded.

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

## Temporary install in your profile

Use this when you want AC-GroupTree in your normal Firefox profile. The add-on
must be loaded again after every Firefox restart.

1. Install dependencies and build:

   ```bash
   npm ci
   npm run build
   ```

2. Open `about:debugging#/runtime/this-firefox`.

3. Choose **Load Temporary Add-on** and select `dist/manifest.json`.

4. Install the userChrome stylesheet:

   ```bash
   npm run install:userchrome
   ```

5. Restart Firefox.

6. Open the sidebar from the toolbar button, with `Alt+Shift+T`, or from the
   options page's **Open tab strip** button. Firefox's native sidebar headers
   are hidden while AC-GroupTree is open.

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

`web-ext` writes `artifacts/ac-grouptree-<version>.zip`. Firefox's AddonManager
flow below expects an `.xpi`, so copy and rename the package first:

```bash
cp artifacts/ac-grouptree-0.1.0.zip artifacts/ac-grouptree-0.1.0.xpi
```

## Apply the vertical tab strip stylesheet

Firefox extensions cannot hide browser chrome, so AC-GroupTree needs one
userChrome block. The block:

- hides Firefox's native vertical tab strip while AC-GroupTree is open,
- opens the AC-GroupTree panel at 200px,
- restores the native strip when the panel closes,
- hides the AC-GroupTree panel in horizontal-tabs mode and leaves the native
  horizontal tab bar visible.

Install it with:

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

Restart Firefox after changing the stylesheet or preference.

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
   npm run package
   cp artifacts/ac-grouptree-0.1.0.zip artifacts/ac-grouptree-0.1.0.xpi
   ```

2. In `about:config`, set:

   ```text
   xpinstall.signatures.required = false
   extensions.autoDisableScopes = 0
   ```

3. Open the Browser Console with `Ctrl+Shift+J` and install the absolute XPI
   path through the AddonManager:

   ```js
   const xpiPath = "/absolute/path/to/artifacts/ac-grouptree-0.1.0.xpi";
   const { AddonManager } = ChromeUtils.importESModule(
     "resource://gre/modules/AddonManager.sys.mjs"
   );
   const { FileUtils } = ChromeUtils.importESModule(
     "resource://gre/modules/FileUtils.sys.mjs"
   );

   const install = await AddonManager.getInstallForFile(
     new FileUtils.File(xpiPath)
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
2. Reload the add-on from `about:debugging`.

For a persistent install:

1. `npm run package` and copy the zip to an `.xpi` as shown above.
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

| Symptom | Fix |
| --- | --- |
| AC-GroupTree is missing in horizontal-tabs mode | Expected. The userChrome block hides the panel unless Firefox is in vertical-tabs mode. |
| Native vertical tabs are still visible | Run `npm run install:userchrome`, confirm the preference is enabled, and restart Firefox. |
| The sidebar is blank | The temporary add-on was removed by a restart. Load `dist/manifest.json` again from `about:debugging`. |
| The installer cannot find a profile | Pass `--profile /path/to/profile`. Find the path in `about:profiles`. |
| Release Firefox rejects the persistent XPI | Release Firefox requires a signed build. Use Developer Edition or Nightly, or use a temporary install. |
| The demo workspace reset | Expected. The demo reseeds on every launch. |
| Changes disappear after restart | Temporary add-ons are not persistent. Use a persistent install or reload the add-on. |

## Related documents

- [README](../README.md)
- [Usage guide](USAGE.md)
- [Architecture](ARCHITECTURE.md)
- [Development](DEVELOPMENT.md)
- [Spike results](SPIKE-RESULTS.md)
