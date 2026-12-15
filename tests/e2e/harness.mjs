import { Builder } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";

export const ROOT = path.resolve(".");
export const ARTIFACTS = path.join(ROOT, "artifacts");
export const PROFILE = path.join(ARTIFACTS, "e2e-profile");
export const XPI = path.join(ARTIFACTS, "ac-grouptree-e2e.xpi");
export const EXT_ID = "acgrouptree@andrijacenic.github.io";
export const EXT_COMMAND = `${EXT_ID.replace(/[@.]/g, "_")}-sidebar-action`;
export const VERSION = JSON.parse(
	fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
).version;
export const GECKO = resolveExecutable(
	process.env.GECKODRIVER,
	"geckodriver",
	"GECKODRIVER",
	"geckodriver",
);
export const FIREFOX = resolveExecutable(
	process.env.FIREFOX_BIN,
	"/usr/lib/firefox/firefox",
	"FIREFOX_BIN",
	"Firefox",
);

function resolveExecutable(override, fallback, envName, label) {
	const candidate = override ?? fallback;
	if (candidate.includes(path.sep) && !fs.existsSync(candidate)) {
		throw new Error(
			`${label} not found at ${candidate}. Set ${envName} to a valid executable path.`,
		);
	}
	return candidate;
}

export function assert(condition, message) {
	if (!condition) throw new Error(message);
}

export async function waitFor(driver, script, timeoutMs = 8000) {
	const deadline = Date.now() + timeoutMs;
	let last;
	while (Date.now() < deadline) {
		last = await driver.executeScript(script);
		if (last) return last;
		await driver.sleep(150);
	}
	throw new Error(
		`Timed out waiting for: ${script.slice(0, 80)} (last ${JSON.stringify(last)})`,
	);
}

export function checkpoint(result, name, detail) {
	result.checkpoints.push({
		name,
		detail,
		at: new Date().toISOString(),
	});
}

export function packageExtension() {
	fs.mkdirSync(ARTIFACTS, { recursive: true });
	execFileSync("npm", ["run", "package"], {
		cwd: ROOT,
		stdio: "inherit",
		env: process.env,
	});
	const zipPath = path.join(ARTIFACTS, `ac-grouptree-firefox-${VERSION}.zip`);
	assert(
		fs.existsSync(zipPath),
		`web-ext did not produce ac-grouptree-firefox-${VERSION}.zip`,
	);
	fs.copyFileSync(zipPath, XPI);
}

export function prepareProfile() {
	fs.rmSync(PROFILE, { recursive: true, force: true });
	fs.mkdirSync(PROFILE, { recursive: true });
	fs.mkdirSync(path.join(PROFILE, "chrome"), { recursive: true });
	fs.copyFileSync(
		path.join(ROOT, "userChrome", "ac-grouptree.css"),
		path.join(PROFILE, "chrome", "userChrome.css"),
	);
	fs.writeFileSync(
		path.join(PROFILE, "user.js"),
		`
user_pref("browser.shell.checkDefaultBrowser", false);
user_pref("browser.startup.page", 0);
user_pref("browser.startup.homepage", "about:blank");
user_pref("browser.startup.homepage_override.mstone", "ignore");
user_pref("datareporting.policy.dataSubmissionEnabled", false);
user_pref("toolkit.telemetry.reportingpolicy.firstRun", false);
user_pref("xpinstall.signatures.required", false);
user_pref("extensions.autoDisableScopes", 0);
user_pref("sidebar.revamp", true);
user_pref("sidebar.verticalTabs", true);
user_pref("browser.nova.enabled", true);
user_pref("browser.tabs.warnOnClose", false);
user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);
`,
	);
}

export async function launchFirefox({ restoreSession = false } = {}) {
	const startupPage = restoreSession ? 3 : 0;
	const options = new firefox.Options()
		.setBinary(FIREFOX)
		.addArguments("-profile", PROFILE)
		.setPreference("browser.shell.checkDefaultBrowser", false)
		.setPreference("browser.startup.page", startupPage)
		.setPreference("browser.startup.homepage", "about:blank")
		.setPreference("browser.sessionstore.resume_from_crash", true)
		.setPreference("browser.sessionstore.restore_on_demand", false)
		.setPreference("browser.sessionstore.restore_tabs_lazily", false)
		.setPreference("xpinstall.signatures.required", false)
		.setPreference("extensions.autoDisableScopes", 0)
		.setPreference("sidebar.revamp", true)
		.setPreference("sidebar.verticalTabs", true)
		.setPreference(
			"toolkit.legacyUserProfileCustomizations.stylesheets",
			true,
		)
		.setPreference("browser.nova.enabled", true);

	if (process.env.E2E_HEADLESS !== "0") {
		options.addArguments("-headless");
	}

	return new Builder()
		.forBrowser("firefox")
		.setFirefoxOptions(options)
		.setFirefoxService(new firefox.ServiceBuilder(GECKO))
		.build();
}

export async function installExtension(driver) {
	await driver.setContext("chrome");
	await driver.installAddon(XPI, true);
	await driver.sleep(1200);
	await waitFor(
		driver,
		`return !!WebExtensionPolicy.getByID(${JSON.stringify(EXT_ID)});`,
	);
	return driver.executeScript(
		`return WebExtensionPolicy.getByID(${JSON.stringify(EXT_ID)}).extension.baseURL;`,
	);
}

export function writeResult(name, result) {
	result.finishedAt = new Date().toISOString();
	fs.mkdirSync(ARTIFACTS, { recursive: true });
	fs.writeFileSync(
		path.join(ARTIFACTS, name),
		JSON.stringify(result, null, 2),
	);
	console.log(JSON.stringify(result, null, 2));
}
