import { Key } from "selenium-webdriver";
import path from "node:path";
import {
	assert,
	checkpoint,
	EXT_ID,
	FIREFOX,
	installExtension,
	launchFirefox,
	packageExtension,
	prepareProfile,
	waitFor,
	writeResult,
} from "./harness.mjs";

// Real-Firefox coverage for new-tab group inheritance:
// - Ctrl+T on a grouped tab inherits the group.
// - A custom new-tab page (temporary add-on override) inherits the group.
// - A new tab in an unfocused window stays at the root.
//
// The background decides inheritance from the creation context: a foreground
// tab without an opener inherits only when its window was focused when
// tabs.onCreated fired. Real external-application links are created while the
// browser is unfocused, so the external check drives that same focusedWindowId
// guard by adding a tab to an unfocused window. Launching a URL through the OS
// is not deterministic under Selenium, so it is listed as a skip below.

const CUSTOM_NEWTAB_DIR = path.resolve("tests/e2e/fixtures/custom-newtab");
const EMPTY_WINDOW_URL = "about:blank";

const result = {
	startedAt: new Date().toISOString(),
	firefox: FIREFOX,
	extensionId: EXT_ID,
	checks: {},
	checkpoints: [],
	skips: [
		{
			case: "OS external-link launch",
			reason: "Injecting a URL from another application into the Selenium-controlled Firefox instance is not deterministic. The unfocused-window tab creation below exercises the same focusedWindowId guard in tabs.onCreated.",
		},
	],
};

function stateHelpers() {
	return `
    async function readState(windowId) {
      const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
      const win =
        windowId === undefined
          ? windows.find((candidate) => candidate.focused) ?? windows[0]
          : windows.find((candidate) => candidate.id === windowId);
      if (!win) return { ok: false, error: "no normal window" };
      const response = await browser.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "state:get",
        args: { windowId: win.id },
      });
      if (!response?.ok || !response.publicState) {
        return { ok: false, error: response?.error ?? "state:get failed" };
      }
      return { ok: true, publicState: response.publicState, windowId: win.id };
    }
  `;
}

async function openExtensionPage(driver, url) {
	let lastError = null;
	for (let attempt = 0; attempt < 30; attempt += 1) {
		try {
			await driver.get(url);
			const ready = await driver.executeScript(
				`return typeof browser !== "undefined" && !!browser.runtime && !!browser.storage;`,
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

async function selectTabByLabel(driver, label) {
	return waitFor(
		driver,
		`const tab = [...gBrowser.tabs].find((candidate) => candidate.label === ${JSON.stringify(label)});
     if (!tab) return false;
     gBrowser.selectedTab = tab;
     gBrowser.selectedBrowser.focus();
     return gBrowser.selectedTab.label === ${JSON.stringify(label)};`,
		5000,
	);
}

async function pressCtrlT(driver) {
	const before = await driver.executeScript(`return gBrowser.tabs.length;`);
	await driver
		.actions()
		.keyDown(Key.CONTROL)
		.sendKeys("t")
		.keyUp(Key.CONTROL)
		.perform();
	return waitFor(
		driver,
		`if (gBrowser.tabs.length !== ${before + 1}) return false;
     return {
       count: gBrowser.tabs.length,
       url: gBrowser.selectedTab.linkedBrowser.currentURI.spec,
       label: gBrowser.selectedTab.label,
     };`,
		10000,
	);
}

async function waitForNewTabNode(
	driver,
	windowId,
	afterTabId,
	expectedUrlPart = "",
) {
	return waitFor(
		driver,
		`
    return (async () => {
      ${stateHelpers()}
      const loaded = await readState(${JSON.stringify(windowId)});
      if (!loaded.ok) return false;
      const state = loaded.publicState;
      const tree = state.state.windows[state.windowKey];
      if (!tree) return false;
      const node = Object.values(tree.nodes).find(
        (candidate) =>
          candidate.kind === "tab" &&
          candidate.tabId > ${afterTabId} &&
          candidate.url !== "" &&
          candidate.url !== "about:blank" &&
          candidate.url.includes(${JSON.stringify(expectedUrlPart)}),
      );
      if (!node) return false;
      return {
        parentId: node.parentId,
        url: node.url,
        title: node.title,
        tabId: node.tabId,
      };
    })();
  `,
		10000,
	);
}

async function maxTabId(driver, windowId) {
	return driver.executeScript(`
    return (async () => {
      ${stateHelpers()}
      const loaded = await readState(${JSON.stringify(windowId)});
      if (!loaded.ok) return loaded;
      const nodes = Object.values(
        loaded.publicState.state.windows[loaded.publicState.windowKey].nodes,
      ).filter((node) => node.kind === "tab");
      return { ok: true, maxTabId: Math.max(...nodes.map((node) => node.tabId)) };
    })();
  `);
}

async function waitForExternalNode(driver, windowId, url) {
	return waitFor(
		driver,
		`
    return (async () => {
      ${stateHelpers()}
      const loaded = await readState(${JSON.stringify(windowId)});
      if (!loaded.ok) return false;
      const nodes = Object.values(
        loaded.publicState.state.windows[loaded.publicState.windowKey].nodes,
      ).filter(
        (node) => node.kind === "tab" && node.url === ${JSON.stringify(url)},
      );
      if (nodes.length !== 1) return false;
      return { parentId: nodes[0].parentId, url: nodes[0].url };
    })();
  `,
		15000,
	);
}

let driver;
let failure = null;
try {
	packageExtension();
	prepareProfile();
	driver = await launchFirefox();
	result.baseURL = await installExtension(driver);
	result.checks.extensionPolicy = true;
	checkpoint(result, "installed", result.baseURL);

	await driver.setContext("content");
	await driver.switchTo().newWindow("tab");
	await openExtensionPage(driver, `${result.baseURL}sidebar.html`);
	const controlHandle = await driver.getWindowHandle();
	await waitFor(driver, `return !!document.querySelector(".tn-app");`, 10000);
	checkpoint(result, "control-page-opened");

	const titles = ["Alpha", "Beta", "Gamma"];
	for (const title of titles) {
		await driver.switchTo().newWindow("tab");
		await driver.get(EMPTY_WINDOW_URL);
		await driver.executeScript(
			"document.title = arguments[0]; document.body.textContent = arguments[0];",
			title,
		);
	}
	await driver.switchTo().window(controlHandle);
	await driver.setContext("content");
	checkpoint(result, "test-tabs-created", titles);

	result.checks.setup = await driver.executeScript(`
    return (async () => {
      ${stateHelpers()}
      const loaded = await readState();
      if (!loaded.ok) return loaded;
      const state = loaded.publicState;
      const tree = state.state.windows[state.windowKey];
      const nodes = Object.values(tree.nodes);
      const find = (title) =>
        nodes.find((node) => node.kind === "tab" && node.title === title);
      const alpha = find("Alpha");
      const beta = find("Beta");
      if (!alpha || !beta) {
        return {
          ok: false,
          error: "missing Alpha or Beta",
          titles: nodes
            .filter((node) => node.kind === "tab")
            .map((node) => node.title),
        };
      }
      const created = await browser.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "group:create",
        args: {
          windowKey: state.windowKey,
          title: "Inherit Group",
          color: "blue",
          tabIds: [alpha.id, beta.id],
        },
      });
      if (!created?.ok || !created.data) {
        return { ok: false, error: created?.error ?? "group:create failed" };
      }
      return {
        ok: true,
        windowId: loaded.windowId,
        windowKey: state.windowKey,
        groupId: created.data.groupId,
        alphaTabId: alpha.tabId,
        betaTabId: beta.tabId,
        maxTabId: Math.max(...nodes.map((node) => node.tabId ?? 0)),
      };
    })();
  `);
	assert(
		result.checks.setup?.ok,
		`Could not create the inheritance group: ${JSON.stringify(result.checks.setup)}`,
	);
	checkpoint(result, "group-created", result.checks.setup);
	await driver.sleep(1200);

	// 1. Ctrl+T on a grouped tab inherits the group.
	await driver.switchTo().window(controlHandle);
	await driver.setContext("chrome");
	await selectTabByLabel(driver, "Alpha");
	result.checks.ctrlTCreated = await pressCtrlT(driver);
	result.checks.ctrlTUrl = result.checks.ctrlTCreated.url;
	await driver.switchTo().window(controlHandle);
	await driver.setContext("content");
	result.checks.ctrlTInherited = await waitForNewTabNode(
		driver,
		result.checks.setup.windowId,
		result.checks.setup.maxTabId,
	);
	assert(
		result.checks.ctrlTInherited.parentId === result.checks.setup.groupId,
		`Ctrl+T tab did not inherit the group: ${JSON.stringify(result.checks.ctrlTInherited)}`,
	);
	checkpoint(result, "ctrl-t-inherited", result.checks.ctrlTInherited);

	// 2. A custom new-tab page inherits the group.
	await driver.switchTo().window(controlHandle);
	await driver.setContext("chrome");
	const helperId = await driver.installAddon(CUSTOM_NEWTAB_DIR, true);
	await waitFor(
		driver,
		`return !!WebExtensionPolicy.getByID(${JSON.stringify(helperId)});`,
		10000,
	);
	result.checks.customNewTabAddon = helperId;
	checkpoint(result, "custom-newtab-installed", helperId);

	const customBase = await driver.executeScript(`
    const policy = WebExtensionPolicy.getByID(${JSON.stringify(helperId)});
    return policy ? policy.extension.baseURL : null;
  `);
	result.checks.customNewTabBase = customBase;
	assert(customBase, "Custom new-tab fixture has no extension base URL");
	await driver.switchTo().window(controlHandle);
	await driver.setContext("content");
	const beforeCustom = await maxTabId(driver, result.checks.setup.windowId);
	assert(
		beforeCustom.ok,
		`Could not read the custom new-tab baseline: ${JSON.stringify(beforeCustom)}`,
	);
	await driver.setContext("chrome");
	await selectTabByLabel(driver, "Alpha");
	result.checks.customCreated = await pressCtrlT(driver);
	result.checks.customCreatedUrl = await waitFor(
		driver,
		`const url = gBrowser.selectedTab.linkedBrowser.currentURI.spec;
     return url.includes("newtab.html") ? { url } : false;`,
		10000,
	).then((value) => value.url);
	assert(
		result.checks.customCreatedUrl.includes("newtab.html"),
		`Ctrl+T did not open the custom new-tab page: ${JSON.stringify(result.checks.customCreated)}`,
	);
	await driver.switchTo().window(controlHandle);
	await driver.setContext("content");
	result.checks.customInherited = await waitForNewTabNode(
		driver,
		result.checks.setup.windowId,
		beforeCustom.maxTabId,
		"newtab.html",
	);
	assert(
		result.checks.customInherited.parentId === result.checks.setup.groupId,
		`Custom new-tab page did not inherit the group: ${JSON.stringify(result.checks.customInherited)}`,
	);
	assert(
		result.checks.customInherited.url.includes("newtab.html"),
		`Custom new-tab node has an unexpected URL: ${JSON.stringify(result.checks.customInherited)}`,
	);
	checkpoint(
		result,
		"custom-newtab-inherited",
		result.checks.customInherited,
	);

	// 3. A tab created while the browser window is not focused stays at root.
	// A refused localhost connection commits quickly without depending on DNS
	// or a remote host, so the placement check does not wait on the network.
	const externalUrl = "http://127.0.0.1:9/external";
	await driver.switchTo().window(controlHandle);
	await driver.setContext("chrome");
	const handlesBefore = new Set(await driver.getAllWindowHandles());
	await driver.executeScript(`OpenBrowserWindow();`);
	await driver.sleep(1500);
	const handlesAfter = await driver.getAllWindowHandles();
	const otherWindowHandle = handlesAfter.find(
		(handle) => !handlesBefore.has(handle),
	);
	assert(otherWindowHandle, "Firefox did not create the second window");
	await driver.switchTo().window(otherWindowHandle);
	await driver.setContext("chrome");
	result.checks.otherWindowFocused = await waitFor(
		driver,
		`window.focus();
     if (window !== Services.focus.activeWindow) return false;
     return {
       focused: true,
       browserWindows: [...Services.wm.getEnumerator("navigator:browser")].length,
     };`,
		5000,
	);
	assert(
		result.checks.otherWindowFocused.browserWindows >= 2,
		`Could not focus the second window: ${JSON.stringify(result.checks.otherWindowFocused)}`,
	);
	await driver.sleep(500);

	result.checks.externalCreated = await driver.executeScript(`
    const windows = [];
    const enumerator = Services.wm.getEnumerator("navigator:browser");
    while (enumerator.hasMoreElements()) windows.push(enumerator.getNext());
    const target = windows.find((candidate) => candidate !== window);
    if (!target) return { ok: false, error: "no unfocused browser window" };
    target.gBrowser.addTab(${JSON.stringify(externalUrl)}, {
      inBackground: false,
      triggeringPrincipal: Services.scriptSecurityManager.getSystemPrincipal(),
    });
    return { ok: true };
  `);
	assert(
		result.checks.externalCreated?.ok,
		`Could not create the external-context tab: ${JSON.stringify(result.checks.externalCreated)}`,
	);
	await driver.switchTo().window(controlHandle);
	await driver.setContext("content");
	result.checks.externalPlacement = await waitForExternalNode(
		driver,
		result.checks.setup.windowId,
		externalUrl,
	);
	assert(
		result.checks.externalPlacement.parentId === null,
		`Unfocused external-context tab inherited a group: ${JSON.stringify(result.checks.externalPlacement)}`,
	);
	checkpoint(result, "external-root", result.checks.externalPlacement);
} catch (error) {
	failure = error;
} finally {
	if (driver) await driver.quit();
	writeResult("newtab-inheritance.json", result);
}
if (failure) throw failure;
