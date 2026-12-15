#!/usr/bin/env node
/*
 * Launch AC-GroupTree in a persistent development profile with the native tab bar
 * already hidden. This is the fastest way to try the tab-strip experience.
 *
 * The profile lives under artifacts/tabstrip-profile and is safe to delete.
 * The npm script builds the demo bundle first, then web-ext installs it
 * temporarily, so the extension disappears when Firefox closes. Vertical tabs
 * are enabled by default; set VERTICAL_TABS=0 to test horizontal mode. Set
 * NATIVE_TABS=show to keep the native vertical tabs visible. The demo seed
 * marker lives in browser session storage, so every launch repopulates the
 * workspace while event-page wakes in the same session stay a no-op.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROFILE = path.join(ROOT, "artifacts", "tabstrip-profile");
const SHOW_NATIVE_TABS = process.env.NATIVE_TABS === "show";
const CSS_SOURCE = path.join(
	ROOT,
	"userChrome",
	SHOW_NATIVE_TABS ? "ac-grouptree-show-native-tabs.css" : "ac-grouptree.css",
);
const FIREFOX = process.env.FIREFOX_BIN ?? "/usr/bin/firefox";
const VERTICAL_TABS = process.env.VERTICAL_TABS !== "0";

function clearPreviousSession() {
	for (const name of ["sessionstore.jsonlz4", "sessionstore-backups"]) {
		fs.rmSync(path.join(PROFILE, name), { recursive: true, force: true });
	}
}

fs.mkdirSync(path.join(PROFILE, "chrome"), { recursive: true });
clearPreviousSession();
fs.copyFileSync(CSS_SOURCE, path.join(PROFILE, "chrome", "userChrome.css"));
fs.writeFileSync(
	path.join(PROFILE, "user.js"),
	[
		'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);',
		'user_pref("browser.shell.checkDefaultBrowser", false);',
		'user_pref("browser.startup.page", 0);',
		'user_pref("browser.startup.homepage", "about:blank");',
		'user_pref("browser.sessionstore.resume_from_crash", false);',
		'user_pref("sidebar.revamp", true);',
		`user_pref("sidebar.verticalTabs", ${VERTICAL_TABS});`,
		'user_pref("browser.tabs.warnOnClose", false);',
		"",
	].join("\n"),
	"utf8",
);

const args = [
	"web-ext",
	"run",
	"--source-dir",
	"dist/firefox",
	"--firefox",
	FIREFOX,
	"--firefox-profile",
	PROFILE,
	"--keep-profile-changes",
];
if (process.env.HEADLESS === "1") args.push("--args=-headless");

const child = spawn("npx", args, {
	cwd: ROOT,
	stdio: "inherit",
	env: process.env,
});
console.log(
	"AC-GroupTree demo profile launched. Open the sidebar from the toolbar action or with Alt+Shift+T.",
);
child.on("exit", (code, signal) => {
	if (signal) process.kill(process.pid, signal);
	else process.exit(code ?? 0);
});
