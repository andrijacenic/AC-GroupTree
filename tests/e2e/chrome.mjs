import { By, Key } from "selenium-webdriver";
import {
	assert,
	buildChromeExtension,
	checkpoint,
	CHROME,
	discoverExtensionId,
	launchChrome,
	openExtensionPage,
	prepareChromeProfile,
	waitFor,
	writeResult,
} from "./chromium-harness.mjs";

function stateHelpers() {
	return `
    async function readState(windowId) {
      const windows = await chrome.windows.getAll({ windowTypes: ["normal"] });
      const win =
        windowId === undefined
          ? windows.find((candidate) => candidate.focused) ?? windows[0]
          : windows.find((candidate) => candidate.id === windowId);
      if (!win) return { ok: false, error: "no normal window" };
      const response = await chrome.runtime.sendMessage({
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

async function waitForQuickSearch(driver, query, timeoutMs = 5000) {
	return waitFor(
		driver,
		`const input = document.querySelector(".qs-input");
    if (!input || input.value !== ${JSON.stringify(query)}) return false;
    if (document.querySelector(".qs-results .qs-status")) return false;
    const rows = [...document.querySelectorAll(".qs-row")].map((row) =>
      row.querySelector(".qs-row-title")?.textContent?.trim() ?? "",
    );
    return rows.length > 0 ? rows : false;`,
		timeoutMs,
	);
}

const result = {
	startedAt: new Date().toISOString(),
	chrome: CHROME,
	checks: {},
	checkpoints: [],
	skips: [
		{
			case: "Native Chrome side panel browser chrome",
			reason: "WebDriver cannot inspect the side-panel surface itself. The suite runs sidebar.html in a tab and validates the sidePanel API, toolbar behavior configuration, and extension pages.",
		},
	],
};

let driver;
try {
	buildChromeExtension();
	prepareChromeProfile();
	driver = await launchChrome();
	const extensionId = await discoverExtensionId(driver);
	result.extensionId = extensionId;
	result.baseURL = `chrome-extension://${extensionId}/`;
	assert(
		/^[a-p]{32}$/.test(extensionId),
		`Chrome did not expose the AC-GroupTree extension ID: ${extensionId}`,
	);
	checkpoint(result, "installed", result.baseURL);

	await driver.get("about:blank");
	await driver.executeScript(
		"document.title = arguments[0]; document.body.textContent = arguments[1];",
		"Alpha",
		"first test tab",
	);
	for (const [title, body] of [
		["Beta", "second test tab"],
		["Gamma", "third test tab"],
	]) {
		await driver.switchTo().newWindow("tab");
		await driver.get("about:blank");
		await driver.executeScript(
			"document.title = arguments[0]; document.body.textContent = arguments[1];",
			title,
			body,
		);
	}
	checkpoint(result, "data-tabs-created");

	await driver.switchTo().newWindow("tab");
	await openExtensionPage(driver, result.baseURL + "sidebar.html");
	const sidebarHandle = await driver.getWindowHandle();
	result.sidebarHandle = sidebarHandle;
	await waitFor(
		driver,
		`const rows = [...document.querySelectorAll(".tn-row")];
    return rows.length >= 3 &&
      ["Alpha", "Beta", "Gamma"].every((title) =>
        rows.some((row) => row.innerText.includes(title)),
      );`,
		10000,
	);
	checkpoint(result, "sidebar-rows");

	result.checks.chromePanelApi = await driver.executeScript(`
    return (async () => {
      const sidePanel = chrome.sidePanel;
      if (!sidePanel) return { available: false };
      const behavior =
        typeof sidePanel.getPanelBehavior === "function"
          ? await sidePanel.getPanelBehavior()
          : null;
      return {
        available: true,
        hasOpen: typeof sidePanel.open === "function",
        hasClose: typeof sidePanel.close === "function",
        behavior,
      };
    })();
  `);
	assert(
		result.checks.chromePanelApi.available &&
			result.checks.chromePanelApi.hasOpen,
		`Chrome sidePanel API is unavailable: ${JSON.stringify(result.checks.chromePanelApi)}`,
	);
	if (
		result.checks.chromePanelApi.behavior &&
		typeof result.checks.chromePanelApi.behavior.openPanelOnActionClick ===
			"boolean"
	) {
		assert(
			result.checks.chromePanelApi.behavior.openPanelOnActionClick,
			"Controller did not configure the toolbar action to open the side panel",
		);
	}
	checkpoint(result, "side-panel-api", result.checks.chromePanelApi);

	result.checks.sidebarHeader = await waitFor(
		driver,
		`const icon = document.querySelector(".tn-brand-icon");
    const appLink = document.querySelector(".tn-brand-link");
    const search = document.querySelector(".tn-search-button");
    const newTab = document.querySelector(".tn-header .tn-new-tab-button");
    const plus = document.querySelector('button[aria-label="Create a new group"]');
    const settings = document.querySelector('button[aria-label="Open AC-GroupTree options"]');
    const setup = document.querySelector('button[aria-label="Setup incomplete"]');
    const close = document.querySelector(".tn-sidebar-close");
    if (
      !icon ||
      !icon.complete ||
      icon.naturalWidth === 0 ||
      !appLink ||
      !search ||
      !newTab ||
      !plus ||
      !settings
    ) {
      return false;
    }
    const hasCloseApi = typeof chrome.sidePanel?.close === "function";
    if (hasCloseApi !== Boolean(close)) return false;
    if (close && close.getAttribute("aria-label") !== "Close side panel") {
      return false;
    }
    return {
      icon: icon.naturalWidth > 0,
      appLinkHref:
        appLink.getAttribute("href") ===
        "https://github.com/andrijacenic/AC-GroupTree",
      appLinkTarget: appLink.getAttribute("target") === "_blank",
      brandLabelRemoved: !document.querySelector(".tn-brand-name"),
      setupWarning: Boolean(setup),
      newTabInHeader: Boolean(newTab.closest(".tn-header")),
      footerNewTabRemoved: !document.querySelector(
        ".tn-status-bar .tn-new-tab-button",
      ),
      closeVisible: Boolean(close),
      hasCloseApi,
    };`,
		5000,
	);
	assert(
		result.checks.sidebarHeader.icon &&
			result.checks.sidebarHeader.appLinkHref &&
			result.checks.sidebarHeader.appLinkTarget &&
			result.checks.sidebarHeader.brandLabelRemoved &&
			!result.checks.sidebarHeader.setupWarning &&
			result.checks.sidebarHeader.newTabInHeader &&
			result.checks.sidebarHeader.footerNewTabRemoved,
		`Chrome sidebar header does not match Chromium capabilities: ${JSON.stringify(result.checks.sidebarHeader)}`,
	);
	checkpoint(result, "sidebar-header", result.checks.sidebarHeader);

	result.checks.sidebarSearchClick = await driver.executeScript(`
    const button = document.querySelector(".tn-search-button");
    button?.click();
    return { clicked: !!button };
  `);
	assert(
		result.checks.sidebarSearchClick.clicked,
		"Could not click the sidebar search button",
	);
	result.checks.quickSearchOpened = await waitFor(
		driver,
		`return (async () => {
      const [active] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      if (!active?.url?.includes("/search.html")) return false;
      return { tabId: active.id, url: active.url };
    })();`,
		8000,
	);
	checkpoint(result, "quick-search-opened", result.checks.quickSearchOpened);
	// ChromeDriver does not expose tabs created by the extension as window
	// handles. Close that tab and open search.html in a WebDriver tab for the
	// keyboard and filtering checks.
	await driver.executeScript(`
    return chrome.tabs.remove(${JSON.stringify(result.checks.quickSearchOpened.tabId)});
  `);
	await driver.switchTo().newWindow("tab");
	await openExtensionPage(driver, result.baseURL + "search.html");
	result.checks.quickSearchFocus = await waitFor(
		driver,
		`return document.activeElement?.classList.contains("qs-input") ?? false;`,
		5000,
	);
	assert(
		result.checks.quickSearchFocus,
		"Quick search input was not focused",
	);
	result.checks.quickSearchAllTabs = await waitFor(
		driver,
		`const rows = [...document.querySelectorAll(".qs-row")].map((row) =>
      row.querySelector(".qs-row-title")?.textContent?.trim() ?? "",
    );
    return rows.length >= 3 &&
      ["Alpha", "Beta", "Gamma"].every((title) => rows.includes(title))
      ? rows
      : false;`,
		8000,
	);
	checkpoint(
		result,
		"quick-search-all-tabs",
		result.checks.quickSearchAllTabs,
	);
	const quickSearchInput = await driver.findElement(By.css(".qs-input"));
	await quickSearchInput.sendKeys("alpha");
	result.checks.quickSearchFilter = await waitForQuickSearch(driver, "alpha");
	assert(
		result.checks.quickSearchFilter.includes("Alpha"),
		`Quick search did not show the Alpha row: ${JSON.stringify(result.checks.quickSearchFilter)}`,
	);
	assert(
		!result.checks.quickSearchFilter.includes("Beta"),
		`Quick search left the Beta row visible for "alpha": ${JSON.stringify(result.checks.quickSearchFilter)}`,
	);
	await quickSearchInput.clear();
	await quickSearchInput.sendKeys("Beta");
	result.checks.quickSearchBeta = await waitForQuickSearch(driver, "Beta");
	assert(
		result.checks.quickSearchBeta.length === 1 &&
			result.checks.quickSearchBeta[0] === "Beta",
		`Quick search did not narrow to the Beta row: ${JSON.stringify(result.checks.quickSearchBeta)}`,
	);
	await quickSearchInput.sendKeys(Key.ENTER);
	result.checks.quickSearchResult = await waitFor(
		driver,
		`return (async () => {
      const [active] = await chrome.tabs.query({
        active: true,
        currentWindow: true,
      });
      const tabs = await chrome.tabs.query({});
      return active?.title === "Beta"
        ? {
            title: active.title,
            url: active.url,
            tabs: tabs.length,
          }
        : false;
    })();`,
		5000,
	);
	await driver.switchTo().window(sidebarHandle);
	result.checks.quickSearchCleanup = await waitFor(
		driver,
		`return (async () => {
      const tabs = await chrome.tabs.query({});
      const searchTabs = tabs.filter((tab) =>
        (tab.url ?? "").includes("/search.html"),
      );
      for (const tab of searchTabs) await chrome.tabs.remove(tab.id);
      if (searchTabs.length === 0) return false;
      const remaining = await chrome.tabs.query({});
      return {
        removed: searchTabs.length,
        searchTabs: remaining.filter((tab) =>
          (tab.url ?? "").includes("/search.html"),
        ).length,
      };
    })();`,
		5000,
	);
	assert(
		result.checks.quickSearchCleanup.searchTabs === 0,
		`Quick search did not clean up its tab: ${JSON.stringify(result.checks.quickSearchCleanup)}`,
	);
	checkpoint(result, "quick-search", result.checks.quickSearchResult);

	await driver.switchTo().newWindow("tab");
	await openExtensionPage(driver, result.baseURL + "options.html");
	result.checks.optionsChromium = await waitFor(
		driver,
		`const setup = document.getElementById("chromium-setup");
    const text = document.body.innerText;
    if (!setup) return false;
    if (document.getElementById("setup")) return false;
    const setupText = setup.innerText;
    return setupText.includes("Quick start") &&
      setupText.includes("Open the side panel.") &&
      setupText.includes("Allow private windows") &&
      setupText.includes("Use native browser groups") &&
      text.includes("Sync AC-GroupTree groups with native browser groups") &&
      text.includes("Change shortcuts") &&
      text.includes("The browser manages extension shortcuts")
      ? { setupText: setupText.slice(0, 500) }
      : false;`,
		8000,
	);
	checkpoint(result, "options-chromium", result.checks.optionsChromium);

	await driver.switchTo().window(sidebarHandle);
	await waitFor(
		driver,
		`return document.querySelectorAll(".tn-row").length >= 3;`,
		5000,
	);
	result.checks.groupSetup = await driver.executeScript(`
    return (async () => {
      ${stateHelpers()}
      const loaded = await readState();
      if (!loaded.ok) return loaded;
      const state = loaded.publicState;
      const tree = state.state.windows[state.windowKey];
      const nodes = Object.values(tree.nodes);
      const alpha = nodes.find(
        (node) => node.kind === "tab" && node.title === "Alpha",
      );
      const beta = nodes.find(
        (node) => node.kind === "tab" && node.title === "Beta",
      );
      if (!alpha || !beta) {
        return {
          ok: false,
          error: "Missing Alpha or Beta",
          titles: nodes
            .filter((node) => node.kind === "tab")
            .map((node) => node.title),
        };
      }
      const created = await chrome.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "group:create",
        args: {
          windowKey: state.windowKey,
          title: "Chrome group",
          color: "blue",
          tabIds: [alpha.id, beta.id],
        },
      });
      if (!created?.ok || !created.data) {
        return { ok: false, error: created?.error ?? "group:create failed" };
      }
      return {
        ok: true,
        groupId: created.data.groupId,
        windowKey: state.windowKey,
        windowId: state.windowId,
        alphaTabId: alpha.tabId,
        betaTabId: beta.tabId,
        alphaNodeId: alpha.id,
        betaNodeId: beta.id,
      };
    })();
  `);
	assert(
		result.checks.groupSetup.ok,
		`Could not create the Chrome test group: ${JSON.stringify(result.checks.groupSetup)}`,
	);
	checkpoint(result, "group-created", result.checks.groupSetup);

	result.checks.nativeGroup = await waitFor(
		driver,
		`return (async () => {
      ${stateHelpers()}
      const loaded = await readState(${JSON.stringify(result.checks.groupSetup.windowId)});
      if (!loaded.ok) return false;
      const tree = loaded.publicState.state.windows[loaded.publicState.windowKey];
      const group = tree.nodes[${JSON.stringify(result.checks.groupSetup.groupId)}];
      if (
        !group ||
        group.kind !== "group" ||
        typeof group.nativeGroupId !== "number"
      ) {
        return false;
      }
      const native = await chrome.tabGroups.get(group.nativeGroupId);
      const tabs = await chrome.tabs.query({
        windowId: ${JSON.stringify(result.checks.groupSetup.windowId)},
      });
      const grouped = tabs
        .filter((tab) => tab.groupId === group.nativeGroupId)
        .map((tab) => tab.id);
      if (
        native.title !== "Chrome group" ||
        native.color !== "blue" ||
        !grouped.includes(${JSON.stringify(result.checks.groupSetup.alphaTabId)}) ||
        !grouped.includes(${JSON.stringify(result.checks.groupSetup.betaTabId)})
      ) {
        return false;
      }
      return {
        nativeGroupId: group.nativeGroupId,
        title: native.title,
        color: native.color,
        collapsed: native.collapsed === true,
        grouped,
      };
    })();`,
		15000,
	);
	checkpoint(result, "native-group", result.checks.nativeGroup);

	await driver.executeScript(`
    return chrome.tabGroups.update(
      ${JSON.stringify(result.checks.nativeGroup.nativeGroupId)},
      { title: "Native renamed", color: "red", collapsed: true },
    );
  `);
	result.checks.nativeGroupUpdate = await waitFor(
		driver,
		`return (async () => {
      ${stateHelpers()}
      const loaded = await readState(${JSON.stringify(result.checks.groupSetup.windowId)});
      if (!loaded.ok) return false;
      const tree = loaded.publicState.state.windows[loaded.publicState.windowKey];
      const group = tree.nodes[${JSON.stringify(result.checks.groupSetup.groupId)}];
      if (
        !group ||
        group.kind !== "group" ||
        group.nativeGroupId !== ${JSON.stringify(result.checks.nativeGroup.nativeGroupId)} ||
        group.title !== "Native renamed" ||
        group.color !== "red" ||
        group.collapsed !== true
      ) {
        return false;
      }
      return {
        title: group.title,
        color: group.color,
        collapsed: group.collapsed,
        nativeGroupId: group.nativeGroupId,
      };
    })();`,
		10000,
	);
	checkpoint(result, "native-group-update", result.checks.nativeGroupUpdate);

	result.checks.tagAdded = await driver.executeScript(`
    return (async () => {
      const response = await chrome.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "tag:add",
        args: {
          windowKey: ${JSON.stringify(result.checks.groupSetup.windowKey)},
          nodeId: ${JSON.stringify(result.checks.groupSetup.groupId)},
          tag: "chrome-e2e",
        },
      });
      return response?.ok
        ? { ok: true }
        : { ok: false, error: response?.error ?? "tag:add failed" };
    })();
  `);
	assert(
		result.checks.tagAdded.ok,
		`Could not add the Chrome group tag: ${JSON.stringify(result.checks.tagAdded)}`,
	);
	checkpoint(result, "tag-added", result.checks.tagAdded);

	await driver.quit();
	driver = await launchChrome({ restoreSession: true });
	const restoredExtensionId = await discoverExtensionId(driver);
	assert(
		restoredExtensionId === extensionId,
		`Chrome extension ID changed after restart: ${restoredExtensionId}`,
	);
	const handlesAfterRender = await driver.getAllWindowHandles();
	assert(
		handlesAfterRender.length > 0,
		"Chrome has no windows left after restoring the session",
	);
	await driver.switchTo().window(handlesAfterRender[0]);
	await driver.switchTo().newWindow("tab");
	await openExtensionPage(driver, result.baseURL + "sidebar.html");
	result.checks.afterRestart = await waitFor(
		driver,
		`return (async () => {
      ${stateHelpers()}
      const loaded = await readState();
      if (!loaded.ok) return false;
      const state = loaded.publicState;
      if (state.windowKey !== ${JSON.stringify(result.checks.groupSetup.windowKey)}) {
        return false;
      }
      const tree = state.state.windows[${JSON.stringify(result.checks.groupSetup.windowKey)}];
      if (!tree) return false;
      const group = tree.nodes[${JSON.stringify(result.checks.groupSetup.groupId)}];
      if (
        !group ||
        group.kind !== "group" ||
        !Array.isArray(group.tags) ||
        !group.tags.includes("chrome-e2e") ||
        group.title !== "Native renamed" ||
        group.color !== "red" ||
        !group.children.includes(${JSON.stringify(result.checks.groupSetup.alphaNodeId)}) ||
        !group.children.includes(${JSON.stringify(result.checks.groupSetup.betaNodeId)})
      ) {
        return false;
      }
      return {
        id: group.id,
        title: group.title,
        color: group.color,
        tags: group.tags,
        children: group.children,
        nativeGroupId: group.nativeGroupId,
        windowKey: state.windowKey,
        windowId: state.windowId,
      };
    })();`,
		15000,
	);
	checkpoint(result, "restart-persistence", result.checks.afterRestart);

	result.ok = true;
} catch (error) {
	result.ok = false;
	result.error = String(error && error.stack ? error.stack : error);
	process.exitCode = 1;
} finally {
	if (driver) {
		try {
			await driver.quit();
		} catch (error) {
			if (!result.error) {
				result.error = String(
					error && error.stack ? error.stack : error,
				);
			}
		}
	}
	writeResult("chrome-e2e-result.json", result);
}
