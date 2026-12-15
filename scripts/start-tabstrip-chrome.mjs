#!/usr/bin/env node
/*
 * Launch AC-GroupTree in Chrome with a persistent development profile and the
 * demo workspace already seeded.
 *
 * Chrome cannot hide its native tab strip, so AC-GroupTree runs in the side
 * panel alongside it. The profile lives under artifacts/chrome-tabstrip-profile
 * and is safe to delete. The npm script builds the Chrome demo bundle first and
 * loads it with --load-extension, so the extension disappears when Chrome
 * closes. Set CHROME_BIN to use another Chrome/Chromium binary, or HEADLESS=1
 * for a headless session.
 */

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PROFILE = path.join(ROOT, "artifacts", "chrome-tabstrip-profile");
const DIST = path.join(ROOT, "dist", "chrome");

const CHROME_CANDIDATES = [
	"/usr/bin/google-chrome",
	"/usr/bin/google-chrome-stable",
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
	"/snap/bin/chromium",
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	"/Applications/Chromium.app/Contents/MacOS/Chromium",
];

function resolveChrome() {
	if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
	const found = CHROME_CANDIDATES.find((candidate) =>
		fs.existsSync(candidate),
	);
	if (!found) {
		console.error(
			"Chrome or Chromium was not found. Set CHROME_BIN to a Chrome, Chromium, or Chrome for Testing executable.",
		);
		process.exit(1);
	}
	return found;
}

function profileHasExtension() {
	for (const name of ["Preferences", "Secure Preferences"]) {
		try {
			const prefs = JSON.parse(
				fs.readFileSync(path.join(PROFILE, "Default", name), "utf8"),
			);
			const settings = prefs.extensions?.settings ?? {};
			if (
				Object.values(settings).some(
					(entry) =>
						typeof entry?.path === "string" &&
						path.resolve(entry.path) === DIST,
				)
			) {
				return true;
			}
		} catch {
			// Try the next preference store.
		}
	}
	return false;
}

const chrome = resolveChrome();
fs.mkdirSync(PROFILE, { recursive: true });
const brandedChrome = /google-chrome|Google Chrome\.app/i.test(chrome);
const extensionAlreadyLoaded = profileHasExtension();
for (const name of ["SingletonLock", "SingletonCookie", "SingletonSocket"]) {
	fs.rmSync(path.join(PROFILE, name), { force: true });
}

const args = [
	`--user-data-dir=${PROFILE}`,
	`--load-extension=${DIST}`,
	`--disable-extensions-except=${DIST}`,
	"--disable-features=DisableLoadExtensionCommandLineSwitch",
	"--no-first-run",
	"--no-default-browser-check",
	"--disable-search-engine-choice-screen",
	"--disable-session-crashed-bubble",
	"--disable-sync",
	"--password-store=basic",
	"--use-mock-keychain",
];
if (process.env.HEADLESS === "1") args.push("--headless=new");
args.push(
	brandedChrome && !extensionAlreadyLoaded
		? "chrome://extensions/"
		: "about:blank",
);

const child = spawn(chrome, args, {
	cwd: ROOT,
	stdio: "inherit",
	env: process.env,
});
console.log(
	"AC-GroupTree Chrome demo profile launched. Open the side panel from the toolbar action or with Alt+Shift+T.",
);
if (brandedChrome && !extensionAlreadyLoaded) {
	console.log(
		"Google Chrome ignores --load-extension. In the opened chrome://extensions page, enable Developer mode, choose Load unpacked, and select dist/chrome once. Later launches reuse this profile and load AC-GroupTree automatically.",
	);
}
child.on("error", (error) => {
	console.error(`Could not launch Chrome at ${chrome}: ${error.message}`);
	process.exit(1);
});
child.on("exit", (code, signal) => {
	if (signal) process.kill(process.pid, signal);
	else process.exit(code ?? 0);
});
