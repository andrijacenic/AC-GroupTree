import { Builder } from "selenium-webdriver";
import chrome from "selenium-webdriver/chrome.js";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

export const ROOT = path.resolve(".");
export const ARTIFACTS = path.join(ROOT, "artifacts");
export const CHROME_PROFILE = path.join(ARTIFACTS, "chrome-e2e-profile");
export const CHROME_DIST = path.join(ROOT, "dist", "chrome");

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
	if (process.env.CHROME_BIN) {
		if (
			process.env.CHROME_BIN.includes(path.sep) &&
			!fs.existsSync(process.env.CHROME_BIN)
		) {
			throw new Error(
				`Chrome not found at ${process.env.CHROME_BIN}. Set CHROME_BIN to a valid executable path.`,
			);
		}
		return process.env.CHROME_BIN;
	}
	const found = CHROME_CANDIDATES.find((candidate) =>
		fs.existsSync(candidate),
	);
	if (!found) {
		throw new Error(
			"Chrome or Chromium was not found. Set CHROME_BIN to a Chrome, Chromium, or Chrome for Testing executable.",
		);
	}
	return found;
}

function resolveChromedriver() {
	if (process.env.CHROMEDRIVER) return process.env.CHROMEDRIVER;
	const candidates = [
		"/usr/bin/chromedriver",
		"/usr/local/bin/chromedriver",
		"/snap/bin/chromedriver",
	];
	const found = candidates.find((candidate) => fs.existsSync(candidate));
	if (found) return found;
	const which = spawnSync("which", ["chromedriver"], { encoding: "utf8" });
	if (which.status === 0 && which.stdout.trim()) return which.stdout.trim();
	return null;
}

export const CHROME = resolveChrome();
export const CHROMEDRIVER = resolveChromedriver();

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

export function buildChromeExtension() {
	execFileSync("npm", ["run", "build:chrome"], {
		cwd: ROOT,
		stdio: "inherit",
		env: process.env,
	});
	assert(
		fs.existsSync(path.join(CHROME_DIST, "manifest.json")),
		`Chrome build did not produce ${CHROME_DIST}/manifest.json`,
	);
	assert(
		!fs.existsSync(path.join(CHROME_DIST, "background.html")),
		"Chrome build must not contain background.html",
	);
}

export function prepareChromeProfile() {
	fs.rmSync(CHROME_PROFILE, { recursive: true, force: true });
	fs.mkdirSync(CHROME_PROFILE, { recursive: true });
}

function clearProfileLocks(profile) {
	for (const name of [
		"SingletonLock",
		"SingletonCookie",
		"SingletonSocket",
	]) {
		fs.rmSync(path.join(profile, name), { force: true });
	}
}

export async function launchChrome({
	profile = CHROME_PROFILE,
	extensionDir = CHROME_DIST,
	restoreSession = false,
} = {}) {
	clearProfileLocks(profile);
	const options = new chrome.Options()
		.setChromeBinaryPath(CHROME)
		.addArguments(
			`--user-data-dir=${profile}`,
			`--load-extension=${extensionDir}`,
			`--disable-extensions-except=${extensionDir}`,
			"--disable-features=DisableLoadExtensionCommandLineSwitch",
			"--no-first-run",
			"--no-default-browser-check",
			"--disable-search-engine-choice-screen",
			"--disable-session-crashed-bubble",
			"--disable-sync",
			"--password-store=basic",
			"--use-mock-keychain",
			"--window-size=1280,900",
		);
	if (process.env.E2E_HEADLESS === "1") {
		options.addArguments("--headless=new");
	}
	if (restoreSession) {
		options.addArguments("--restore-last-session");
	}
	if (process.env.CI || process.env.E2E_NO_SANDBOX === "1") {
		options.addArguments("--no-sandbox", "--disable-dev-shm-usage");
	}
	const builder = new Builder()
		.forBrowser("chrome")
		.setChromeOptions(options);
	if (CHROMEDRIVER) {
		builder.setChromeService(new chrome.ServiceBuilder(CHROMEDRIVER));
	}
	return builder.build();
}

export async function discoverExtensionId(driver, timeoutMs = 15000) {
	let connection;
	try {
		connection = await driver.createCDPConnection("page");
		const deadline = Date.now() + timeoutMs;
		while (Date.now() < deadline) {
			try {
				const payload = await connection.send("Target.getTargets", {});
				const targets =
					payload?.result?.targetInfos ?? payload?.targetInfos ?? [];
				for (const target of targets) {
					if (
						typeof target.url === "string" &&
						target.url.startsWith("chrome-extension://")
					) {
						const id = new URL(target.url).hostname;
						if (id) return id;
					}
				}
			} catch {
				break;
			}
			await driver.sleep(200);
		}
	} catch {
		// Fall through to the extensions page when CDP target discovery is not
		// available in this ChromeDriver build.
	} finally {
		connection?._wsConnection?.close();
	}
	return discoverExtensionIdFromPage(driver);
}

async function discoverExtensionIdFromPage(driver) {
	const original = await driver.getWindowHandle();
	let opened = false;
	try {
		await driver.switchTo().newWindow("tab");
		opened = true;
		await driver.get("chrome://extensions/");
		return await waitFor(
			driver,
			`
        const manager = document.querySelector("extensions-manager");
        const list = manager?.shadowRoot?.querySelector("extensions-item-list");
        const items = list?.shadowRoot?.querySelectorAll("extensions-item") ?? [];
        for (const item of items) {
          const name = item.shadowRoot?.querySelector("#name")?.textContent ?? "";
          if (item.id && item.id.length === 32 && name.includes("AC-GroupTree")) {
            return item.id;
          }
        }
        return false;
      `,
			10000,
		);
	} finally {
		if (opened) {
			try {
				await driver.close();
			} catch {
				// Ignore if the fallback tab already closed.
			}
		}
		try {
			await driver.switchTo().window(original);
		} catch {
			// The caller can switch to any remaining handle.
		}
	}
}

export async function openExtensionPage(driver, url) {
	let lastError = null;
	for (let attempt = 0; attempt < 30; attempt += 1) {
		try {
			await driver.get(url);
			const ready = await driver.executeScript(
				`return typeof chrome !== "undefined" && !!chrome.runtime?.id && !!chrome.storage?.local;`,
			);
			if (ready) return;
		} catch (error) {
			lastError = error;
		}
		await driver.sleep(500);
	}
	throw new Error(
		`Could not open extension page ${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`,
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
