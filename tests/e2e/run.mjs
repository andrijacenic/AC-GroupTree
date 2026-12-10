import { Builder, By, Key } from "selenium-webdriver";
import firefox from "selenium-webdriver/firefox.js";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

process.env.MOZ_REMOTE_ALLOW_SYSTEM_ACCESS = "1";

const ROOT = path.resolve(".");
const ARTIFACTS = path.join(ROOT, "artifacts");
const PROFILE = path.join(ARTIFACTS, "e2e-profile");
const XPI = path.join(ARTIFACTS, "ac-grouptree-e2e.xpi");
const EXT_ID = "acgrouptree@andrijacenic.github.io";
const EXT_COMMAND = `${EXT_ID.replace(/[@.]/g, "_")}-sidebar-action`;
const VERSION = JSON.parse(
	fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
).version;
const GECKO =
	process.env.GECKODRIVER ??
	path.join(
		process.env.JCODE_SCRATCH_DIR ?? "/home/andrijacenic/.jcode/scratch",
		"tabnest-spike",
		"geckodriver",
	);
const FIREFOX =
	process.env.FIREFOX_BIN ??
	(fs.existsSync(
		path.join(
			process.env.JCODE_SCRATCH_DIR ??
				"/home/andrijacenic/.jcode/scratch",
			"tabnest-spike",
			"firefox",
			"firefox",
		),
	)
		? path.join(
				process.env.JCODE_SCRATCH_DIR ??
					"/home/andrijacenic/.jcode/scratch",
				"tabnest-spike",
				"firefox",
				"firefox",
			)
		: "/usr/lib/firefox/firefox");

function assert(condition, message) {
	if (!condition) throw new Error(message);
}

async function waitFor(driver, script, timeoutMs = 8000) {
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

function checkpoint(result, name, detail) {
	result.checkpoints.push({
		name,
		detail,
		at: new Date().toISOString(),
	});
}

async function waitForQuickSearch(driver, query, timeoutMs = 5000) {
	return waitFor(
		driver,
		`const input = document.querySelector(".qs-input");
    if (!input || input.value !== ${JSON.stringify(query)}) return false;
    // The results pane shows a loading status while the debounced search is
    // pending. Only read rows once that status has cleared so a stale list from
    // the previous query cannot satisfy an assertion.
    if (document.querySelector(".qs-results .qs-status")) return false;
    return [...document.querySelectorAll(".qs-row")].map((row) =>
      row.querySelector(".qs-row-title")?.textContent?.trim() ?? "",
    );`,
		timeoutMs,
	);
}

async function dragTreeRow(driver, sourceId, targetId, targetPosition) {
	const started = await driver.executeScript(`
    const source = document.getElementById("tn-node-" + ${JSON.stringify(sourceId)});
    const target = document.getElementById("tn-node-" + ${JSON.stringify(targetId)});
    if (!source || !target) {
      return { ok: false, source: !!source, target: !!target };
    }
    const rect = target.getBoundingClientRect();
    const y =
      ${JSON.stringify(targetPosition)} === "top"
        ? rect.top + 4
        : ${JSON.stringify(targetPosition)} === "bottom"
          ? rect.bottom - 4
          : rect.top + rect.height / 2;
    const dataTransfer = new DataTransfer();
    const eventInit = {
      bubbles: true,
      cancelable: true,
      clientX: rect.left + rect.width / 2,
      clientY: y,
      dataTransfer,
    };
    window.__acgrouptreeDrag = {
      dataTransfer,
      sourceId: ${JSON.stringify(sourceId)},
      targetId: ${JSON.stringify(targetId)},
      eventInit,
    };
    source.dispatchEvent(new DragEvent("dragstart", eventInit));
    target.dispatchEvent(new DragEvent("dragover", eventInit));
    return { ok: true };
  `);
	if (!started.ok) return started;
	await driver.sleep(50);
	const dropped = await driver.executeScript(`
    const state = window.__acgrouptreeDrag;
    if (!state) return { ok: false, error: "drag state missing" };
    const source = document.getElementById("tn-node-" + state.sourceId);
    const target = document.getElementById("tn-node-" + state.targetId);
    if (!target) return { ok: false, error: "drop target missing" };
    const dropClasses = target.className;
    target.dispatchEvent(new DragEvent("drop", state.eventInit));
    source?.dispatchEvent(new DragEvent("dragend", state.eventInit));
    delete window.__acgrouptreeDrag;
    return { ok: true, dropClasses };
  `);
	return { ...started, ...dropped };
}

const result = {
	startedAt: new Date().toISOString(),
	firefox: FIREFOX,
	extensionId: EXT_ID,
	checks: {},
	checkpoints: [],
};

try {
	fs.mkdirSync(ARTIFACTS, { recursive: true });
	execFileSync("npm", ["run", "package"], {
		cwd: ROOT,
		stdio: "inherit",
		env: process.env,
	});
	const zipPath = path.join(ARTIFACTS, `ac-grouptree-${VERSION}.zip`);
	assert(
		fs.existsSync(zipPath),
		`web-ext did not produce ac-grouptree-${VERSION}.zip`,
	);
	fs.copyFileSync(zipPath, XPI);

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

	const options = new firefox.Options()
		.setBinary(FIREFOX)
		.addArguments("-headless")
		.addArguments("-profile", PROFILE)
		.setPreference("browser.shell.checkDefaultBrowser", false)
		.setPreference("browser.startup.page", 0)
		.setPreference("browser.startup.homepage", "about:blank")
		.setPreference("xpinstall.signatures.required", false)
		.setPreference("extensions.autoDisableScopes", 0)
		.setPreference("sidebar.revamp", true)
		.setPreference("sidebar.verticalTabs", true)
		.setPreference(
			"toolkit.legacyUserProfileCustomizations.stylesheets",
			true,
		)
		.setPreference("browser.nova.enabled", true);

	const driver = await new Builder()
		.forBrowser("firefox")
		.setFirefoxOptions(options)
		.setFirefoxService(new firefox.ServiceBuilder(GECKO))
		.build();

	try {
		await driver.setContext("chrome");
		await driver.installAddon(XPI, true);
		await driver.sleep(1200);
		checkpoint(result, "installed");

		result.checks.extensionPolicy = await waitFor(
			driver,
			`return !!WebExtensionPolicy.getByID(${JSON.stringify(EXT_ID)});`,
		);
		result.baseURL = await driver.executeScript(
			`return WebExtensionPolicy.getByID(${JSON.stringify(EXT_ID)}).extension.baseURL;`,
		);
		checkpoint(result, "extension-policy", result.baseURL);
		result.checks.verticalStart = await driver.executeScript(`
      const strip = document.getElementById("vertical-tabs");
      const container = document.getElementById("sidebar-container");
      return {
        verticalVisible: strip?.hasAttribute("visible") ?? false,
        containerDisplay: container
          ? getComputedStyle(container).display
          : null,
      };
    `);
		assert(
			result.checks.verticalStart.verticalVisible,
			"The E2E profile did not start in vertical-tabs mode",
		);
		checkpoint(result, "vertical-tabs-start", result.checks.verticalStart);
		await driver.sleep(800);
		result.checks.autoOpen = await driver.executeScript(
			`return { currentID: window.SidebarController?.currentID ?? null };`,
		);
		checkpoint(result, "auto-open", result.checks.autoOpen);
		assert(
			result.checks.autoOpen.currentID !== EXT_COMMAND,
			"AC-GroupTree opened its sidebar automatically after install",
		);
		await driver.executeScript(`
      window.SidebarController.show(${JSON.stringify(EXT_COMMAND)});
    `);
		await waitFor(
			driver,
			`return window.SidebarController?.currentID === ${JSON.stringify(EXT_COMMAND)};`,
			5000,
		);
		checkpoint(result, "sidebar-opened");
		await driver.executeScript(`window.SidebarController.hide();`);
		await driver.sleep(300);

		const titles = [
			["Alpha", "first test tab"],
			["Beta", "second test tab"],
			["Gamma", "third test tab"],
		];
		await driver.setContext("content");
		for (let index = 0; index < titles.length; index += 1) {
			const [title, body] = titles[index];
			if (index > 0) await driver.switchTo().newWindow("tab");
			await driver.get("about:blank");
			await driver.executeScript(
				"document.title = arguments[0]; document.body.textContent = arguments[1];",
				title,
				body,
			);
		}
		await driver.setContext("chrome");
		checkpoint(result, "data-tabs-created");
		await driver.sleep(800);

		result.checks.nativeTabs = await driver.executeScript(`
      return [...gBrowser.tabs].map((tab) => ({
        label: tab.label,
        url: tab.linkedBrowser.currentURI.spec,
      }));
    `);
		assert(
			result.checks.nativeTabs.some((tab) => tab.label === "Alpha") &&
				result.checks.nativeTabs.some((tab) => tab.label === "Beta") &&
				result.checks.nativeTabs.some((tab) => tab.label === "Gamma"),
			"Firefox did not open the three data: test tabs",
		);
		checkpoint(result, "data-tabs-verified");

		const tabCountBeforeSearch = await driver.executeScript(
			`return gBrowser.tabs.length;`,
		);
		await driver.executeScript(`
      const alpha = [...gBrowser.tabs].find((tab) => tab.label === "Alpha");
      if (alpha) gBrowser.selectedTab = alpha;
      window.gBrowser.selectedBrowser.focus();
    `);
		await driver
			.actions()
			.keyDown(Key.CONTROL)
			.keyDown(Key.ALT)
			.sendKeys("f")
			.keyUp(Key.ALT)
			.keyUp(Key.CONTROL)
			.perform();
		result.checks.quickSearchOpened = await waitFor(
			driver,
			`return gBrowser.selectedTab.linkedBrowser.currentURI.spec.includes("/search.html");`,
			5000,
		);
		assert(result.checks.quickSearchOpened, "Quick search did not open");

		await driver.switchTo().window((await driver.getAllWindowHandles())[0]);
		await driver.setContext("content");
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
			`return document.querySelectorAll(".qs-row").length >= 3;`,
			5000,
		);
		assert(
			result.checks.quickSearchAllTabs,
			"Quick search did not list open tabs by default",
		);
		result.checks.quickSearchIcons = await driver.executeScript(`
      const rows = [...document.querySelectorAll(".qs-row")];
      return {
        rows: rows.length,
        icons: rows.filter((row) =>
          row.querySelector(".qs-favicon, .qs-favicon-fallback"),
        ).length,
      };
    `);
		assert(
			result.checks.quickSearchIcons.rows >= 3 &&
				result.checks.quickSearchIcons.icons ===
					result.checks.quickSearchIcons.rows,
			`Quick search rows are missing icons: ${JSON.stringify(result.checks.quickSearchIcons)}`,
		);
		checkpoint(
			result,
			"quick-search-icons",
			result.checks.quickSearchIcons,
		);
		const quickSearchInput = await driver.findElement(By.css(".qs-input"));
		await quickSearchInput.sendKeys("alpha");
		result.checks.quickSearchFilter = await waitForQuickSearch(
			driver,
			"alpha",
		);
		assert(
			result.checks.quickSearchFilter.includes("Alpha"),
			`Quick search did not show the Alpha row: ${JSON.stringify(result.checks.quickSearchFilter)}`,
		);
		assert(
			!result.checks.quickSearchFilter.includes("Beta"),
			`Quick search left the Beta row visible for "alpha": ${JSON.stringify(result.checks.quickSearchFilter)}`,
		);
		checkpoint(
			result,
			"quick-search-filter",
			result.checks.quickSearchFilter,
		);
		await quickSearchInput.clear();
		await quickSearchInput.sendKeys("Beta");
		result.checks.quickSearchBeta = await waitForQuickSearch(
			driver,
			"Beta",
		);
		assert(
			result.checks.quickSearchBeta.length === 1 &&
				result.checks.quickSearchBeta[0] === "Beta",
			`Quick search did not narrow to the Beta row: ${JSON.stringify(result.checks.quickSearchBeta)}`,
		);
		await quickSearchInput.sendKeys(Key.ENTER);
		// The content context is still the search tab, which has closed, so switch
		// back to chrome before checking the active tab.
		await driver.setContext("chrome");
		result.checks.quickSearchResult = await waitFor(
			driver,
			`const searchTabs = [...gBrowser.tabs].filter((tab) =>
          tab.linkedBrowser.currentURI.spec.includes("/search.html"),
        ).length;
      const active = gBrowser.selectedTab.label;
      return searchTabs === 0 && active === "Beta"
        ? { active, tabs: gBrowser.tabs.length, searchTabs }
        : false;`,
			5000,
		);
		assert(
			result.checks.quickSearchResult.active === "Beta" &&
				result.checks.quickSearchResult.tabs === tabCountBeforeSearch &&
				result.checks.quickSearchResult.searchTabs === 0,
			`Quick search did not activate Beta and clean up: ${JSON.stringify(result.checks.quickSearchResult)}`,
		);
		checkpoint(result, "quick-search", result.checks.quickSearchResult);

		await driver.switchTo().window((await driver.getAllWindowHandles())[0]);
		await driver.setContext("content");
		await driver.switchTo().newWindow("tab");
		await driver.get(result.baseURL + "sidebar.html");
		checkpoint(
			result,
			"sidebar-page-opened",
			result.baseURL + "sidebar.html",
		);
		result.checks.sidebarRows = await waitFor(
			driver,
			`return document.querySelectorAll(".tn-row").length || 0;`,
			10000,
		);
		assert(
			result.checks.sidebarRows >= 3,
			"Sidebar did not render the test tabs",
		);
		checkpoint(result, "sidebar-rows", result.checks.sidebarRows);

		result.checks.sidebarHeader = await waitFor(
			driver,
			`const icon = document.querySelector(".tn-brand-icon");
      const appLink = document.querySelector(".tn-brand-link");
      const search = document.querySelector(".tn-search-button");
      const newTab = document.querySelector(".tn-header .tn-new-tab-button");
      const plus = document.querySelector('button[aria-label="Create a new group"]');
      const settings = document.querySelector('button[aria-label="Open AC-GroupTree options"]');
      const setup = document.querySelector('button[aria-label="Setup incomplete"]');
      const close = document.querySelector('button[aria-label="Close sidebar"]');
      if (
        !icon ||
        !icon.complete ||
        icon.naturalWidth === 0 ||
        !appLink ||
        !search ||
        !newTab ||
        !plus ||
        !settings ||
        !setup ||
        !close
      ) {
        return false;
      }
      const follows = (first, second) =>
        Boolean(
          first.compareDocumentPosition(second) &
            Node.DOCUMENT_POSITION_FOLLOWING,
        );
      const searchRect = search.getBoundingClientRect();
      const newTabRect = newTab.getBoundingClientRect();
      const plusRect = plus.getBoundingClientRect();
      const closeRect = close.getBoundingClientRect();
      return {
        icon: icon.naturalWidth > 0,
        appLinkHref:
          appLink.getAttribute("href") ===
          "https://github.com/andrijacenic/AC-GroupTree",
        appLinkTarget: appLink.getAttribute("target") === "_blank",
        brandLabelRemoved: !document.querySelector(".tn-brand-name"),
        search: true,
        setupWarning: Boolean(setup),
        newTabInHeader: Boolean(newTab.closest(".tn-header")),
        footerNewTabRemoved: !document.querySelector(
          ".tn-status-bar .tn-new-tab-button",
        ),
        iconsDiffer:
          newTab.querySelector("svg")?.innerHTML !==
          plus.querySelector("svg")?.innerHTML,
        markBeforeSearch: follows(icon, search),
        searchBeforePlus: follows(search, plus),
        newTabBeforeGroup: follows(newTab, plus),
        closeAfterSettings: follows(settings, close),
        closeSameRow:
          Math.abs(
            closeRect.top +
              closeRect.height / 2 -
              (plusRect.top + plusRect.height / 2),
          ) < 1,
        searchLeftOfPlus: searchRect.right < plusRect.left,
        newTabSameRow:
          Math.abs(
            newTabRect.top +
              newTabRect.height / 2 -
              (plusRect.top + plusRect.height / 2),
          ) < 1,
        sameRow:
          Math.abs(
            searchRect.top +
              searchRect.height / 2 -
              (plusRect.top + plusRect.height / 2),
          ) < 1,
      };`,
			5000,
		);
		assert(
			result.checks.sidebarHeader.icon &&
				result.checks.sidebarHeader.appLinkHref &&
				result.checks.sidebarHeader.appLinkTarget &&
				result.checks.sidebarHeader.brandLabelRemoved &&
				result.checks.sidebarHeader.setupWarning &&
				result.checks.sidebarHeader.markBeforeSearch &&
				result.checks.sidebarHeader.searchBeforePlus &&
				result.checks.sidebarHeader.searchLeftOfPlus &&
				result.checks.sidebarHeader.sameRow &&
				result.checks.sidebarHeader.newTabInHeader &&
				result.checks.sidebarHeader.footerNewTabRemoved &&
				result.checks.sidebarHeader.iconsDiffer &&
				result.checks.sidebarHeader.newTabBeforeGroup &&
				result.checks.sidebarHeader.newTabSameRow &&
				result.checks.sidebarHeader.closeAfterSettings &&
				result.checks.sidebarHeader.closeSameRow,
			`Sidebar header controls are missing or misplaced: ${JSON.stringify(result.checks.sidebarHeader)}`,
		);
		checkpoint(result, "sidebar-header", result.checks.sidebarHeader);

		await driver.get(result.baseURL + "options.html");
		result.checks.optionsSetup = await waitFor(
			driver,
			`const setup = document.getElementById("setup");
       const text = setup?.innerText ?? "";
       return setup &&
         text.includes("Open previous windows and tabs") &&
         text.includes("Copy userChrome block") &&
         text.includes("Copy user.js preference") &&
         document.querySelector("#setup input[type=checkbox]") &&
         document.querySelector("#setup a[href*='docs/INSTALL.md']") &&
         document.querySelector(".css-preview pre")?.textContent?.includes(
           "acgrouptree_andrijacenic_github_io-sidebar-action",
         )
         ? { ok: true, text: text.slice(0, 400) }
         : false;`,
			5000,
		);
		assert(
			result.checks.optionsSetup.ok,
			`Options setup checklist is incomplete: ${JSON.stringify(result.checks.optionsSetup)}`,
		);
		checkpoint(result, "options-setup", result.checks.optionsSetup);
		const copyCssButton = await driver.findElement(
			By.xpath(
				"//*[@id='setup']//button[normalize-space()='Copy userChrome block']",
			),
		);
		await copyCssButton.click();
		result.checks.copyChromeCss = { clicked: true };
		await waitFor(
			driver,
			`return document.querySelector("#setup")?.innerText.includes("Copied. Replace the AC-GroupTree block");`,
			5000,
		);
		const copyPreferenceButton = await driver.findElement(
			By.xpath(
				"//*[@id='setup']//button[normalize-space()='Copy user.js preference']",
			),
		);
		await copyPreferenceButton.click();
		result.checks.copyPreference = { clicked: true };
		await waitFor(
			driver,
			`return document.querySelector("#setup")?.innerText.includes("Copied the preference");`,
			5000,
		);
		checkpoint(result, "options-setup-copy");
		result.checks.setupToggle = await driver.executeScript(`
      const toggle = document.querySelector("#setup input[type=checkbox]");
      toggle?.click();
      const save = [...document.querySelectorAll("button")].find(
        (button) => button.textContent?.trim() === "Save",
      );
      save?.click();
      return { checkbox: Boolean(toggle), save: Boolean(save) };
    `);
		assert(
			result.checks.setupToggle.checkbox &&
				result.checks.setupToggle.save,
			`Could not save setup completion: ${JSON.stringify(result.checks.setupToggle)}`,
		);
		await waitFor(
			driver,
			`return document.querySelector('[role="status"]')?.textContent === "Saved";`,
			5000,
		);
		await driver.get(result.baseURL + "sidebar.html");
		await waitFor(
			driver,
			`return document.querySelectorAll(".tn-row").length >= 3;`,
			5000,
		);
		result.checks.setupWarningCleared = await waitFor(
			driver,
			`return !document.querySelector('button[aria-label="Setup incomplete"]');`,
			5000,
		);
		assert(
			result.checks.setupWarningCleared,
			"Setup warning stayed visible after marking setup complete",
		);
		checkpoint(result, "setup-warning-cleared");

		await driver.setContext("chrome");
		const tabsBeforeRepo = await driver.executeScript(
			`return gBrowser.tabs.length;`,
		);
		await driver.setContext("content");
		result.checks.repoClick = await driver.executeScript(`
      const link = document.querySelector(".tn-brand-link");
      link?.click();
      return { clicked: !!link };
    `);
		assert(
			result.checks.repoClick.clicked,
			"Could not click the app icon link",
		);
		await driver.setContext("chrome");
		result.checks.repoOpened = await waitFor(
			driver,
			`if (gBrowser.tabs.length !== ${tabsBeforeRepo + 1}) return false;
      const url = gBrowser.selectedTab.linkedBrowser.currentURI.spec;
      if (!url.includes("github.com/andrijacenic/AC-GroupTree")) return false;
      return {
        tabs: gBrowser.tabs.length,
        url,
      };`,
			10000,
		);
		assert(
			result.checks.repoOpened.tabs === tabsBeforeRepo + 1 &&
				result.checks.repoOpened.url.includes(
					"github.com/andrijacenic/AC-GroupTree",
				),
			`App icon did not open the repository: ${JSON.stringify(result.checks.repoOpened)}`,
		);
		checkpoint(result, "app-icon-repository", result.checks.repoOpened);
		await driver.executeScript(`
      const sidebar = [...gBrowser.tabs].find((tab) =>
        tab.linkedBrowser.currentURI.spec.includes("/sidebar.html"),
      );
      if (sidebar && gBrowser.selectedTab !== sidebar) {
        gBrowser.removeCurrentTab();
      }
      if (sidebar) gBrowser.selectedTab = sidebar;
    `);
		await driver.setContext("content");
		await waitFor(
			driver,
			`return document.querySelectorAll(".tn-row").length >= 3;`,
			5000,
		);

		result.checks.sidebarSearchClick = await driver.executeScript(`
      const button = document.querySelector(".tn-search-button");
      button?.click();
      return { clicked: !!button };
    `);
		assert(
			result.checks.sidebarSearchClick.clicked,
			"Could not click the sidebar search button",
		);
		await driver.setContext("chrome");
		result.checks.sidebarSearchOpened = await waitFor(
			driver,
			`const url = gBrowser.selectedTab.linkedBrowser.currentURI.spec;
      return url.includes("/search.html") ? { url } : false;`,
			5000,
		);
		assert(
			result.checks.sidebarSearchOpened.url.includes("/search.html"),
			`Sidebar search button did not open quick search: ${JSON.stringify(result.checks.sidebarSearchOpened)}`,
		);
		checkpoint(
			result,
			"sidebar-search-open",
			result.checks.sidebarSearchOpened,
		);
		await driver.executeScript(`
      const sidebarTab = [...gBrowser.tabs].find((tab) =>
        tab.linkedBrowser.currentURI.spec.includes("/sidebar.html"),
      );
      if (gBrowser.selectedTab.linkedBrowser.currentURI.spec.includes("/search.html")) {
        gBrowser.removeCurrentTab();
      }
      if (sidebarTab) gBrowser.selectedTab = sidebarTab;
    `);
		await driver.setContext("content");
		await waitFor(
			driver,
			`return document.querySelectorAll(".tn-row").length >= 3;`,
			5000,
		);

		result.checks.sidebarText = await driver.executeScript(
			`return document.body.innerText;`,
		);
		result.checks.sidebarTabStrip = await driver.executeScript(
			`return {
        enabled: document.querySelector(".tn-app")?.classList.contains("tn-tabstrip") ?? false,
        details: !!document.querySelector('[aria-label="Toggle tab details"]'),
      };`,
		);
		assert(
			result.checks.sidebarTabStrip.enabled,
			"Sidebar did not enter tab-strip mode",
		);
		result.checks.revealSetup = await driver.executeScript(`
      return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return { ok: false, error: response.error };
        const state = response.publicState;
        const tree = state.state.windows[state.windowKey];
        const nodes = Object.values(tree.nodes);
        const alpha = nodes.find(
          (node) => node.kind === "tab" && node.title === "Alpha",
        );
        const beta = nodes.find(
          (node) => node.kind === "tab" && node.title === "Beta",
        );
        if (!alpha || !beta) {
          return { ok: false, error: "Missing Alpha or Beta" };
        }
        const created = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "group:create",
          args: {
            windowKey: state.windowKey,
            title: "Reveal test",
            color: "blue",
            tabIds: [beta.id],
          },
        });
        if (!created.ok) return { ok: false, error: created.error };
        const collapsed = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "group:collapse",
          args: {
            windowKey: state.windowKey,
            groupId: created.data.groupId,
            collapsed: true,
          },
        });
        return {
          ok: collapsed.ok,
          alphaTabId: alpha.tabId,
          betaTabId: beta.tabId,
        };
      })();
    `);
		assert(
			result.checks.revealSetup.ok,
			`Could not set up the reveal test: ${JSON.stringify(result.checks.revealSetup)}`,
		);
		await waitFor(
			driver,
			`const group = [...document.querySelectorAll(".tn-group-row")]
        .find((row) => row.innerText.includes("Reveal test"));
      const beta = [...document.querySelectorAll(".tn-tab-row")]
        .find((row) => row.innerText.includes("Beta"));
      return !beta && group?.getAttribute("aria-expanded") === "false";`,
			5000,
		);
		result.checks.revealActivation = await driver.executeScript(`
      return (async () => {
        const activate = async (tabId) => {
          const response = await window.browser.runtime.sendMessage({
            type: "acgrouptree:command",
            command: "tab:activate",
            args: { tabId },
          });
          await new Promise((resolve) => setTimeout(resolve, 700));
          return response.ok;
        };
        const alpha = await activate(${JSON.stringify(result.checks.revealSetup.alphaTabId)});
        const beta = await activate(${JSON.stringify(result.checks.revealSetup.betaTabId)});
        return { alpha, beta };
      })();
    `);
		assert(
			result.checks.revealActivation.alpha &&
				result.checks.revealActivation.beta,
			`Could not activate the reveal tabs: ${JSON.stringify(result.checks.revealActivation)}`,
		);
		await driver.setContext("chrome");
		await driver.executeScript(`
      const sidebar = [...gBrowser.tabs].find((tab) =>
        tab.linkedBrowser.currentURI.spec.includes("/sidebar.html"),
      );
      if (sidebar) gBrowser.selectedTab = sidebar;
    `);
		await driver.switchTo().window((await driver.getAllWindowHandles())[0]);
		await driver.setContext("content");
		result.checks.revealExpanded = await waitFor(
			driver,
			`const group = [...document.querySelectorAll(".tn-group-row")]
        .find((row) => row.innerText.includes("Reveal test"));
      const beta = [...document.querySelectorAll(".tn-tab-row")]
        .find((row) => row.innerText.includes("Beta"));
      return group?.getAttribute("aria-expanded") === "true" && !!beta;`,
			5000,
		);
		assert(
			result.checks.revealExpanded,
			"The sidebar did not expand the group containing the active tab",
		);
		checkpoint(result, "tree-reveal", result.checks.revealSetup);
		result.checks.treeGuides = await driver.executeScript(`
      const beta = [...document.querySelectorAll(".tn-tab-row")]
        .find((row) => row.innerText.includes("Beta"));
      const group = [...document.querySelectorAll(".tn-group-row")]
        .find((row) => row.innerText.includes("Reveal test"));
      const betaGuide = beta?.querySelector(".tn-guide");
      const childGuide = group?.querySelector(".tn-guide-children");
      const center = (element) => {
        const rect = element?.getBoundingClientRect();
        return rect ? rect.left + rect.width / 2 : -1;
      };
      return {
        guides: beta?.querySelectorAll(".tn-guide").length ?? 0,
        last: beta?.querySelectorAll(".tn-guide-last").length ?? 0,
        total: document.querySelectorAll(".tn-guide").length,
        betaColor: betaGuide?.style.getPropertyValue("--tn-guide-color") ?? "",
        childGuide: childGuide ? 1 : 0,
        childColor: childGuide?.style.getPropertyValue("--tn-guide-color") ?? "",
        guideCenter: center(betaGuide),
        childCenter: center(childGuide),
        chevronCenter: center(group?.querySelector(".tn-chevron")),
        lastConnectorBottom: betaGuide
          ? getComputedStyle(betaGuide, "::after").bottom
          : "",
      };
    `);
		assert(
			result.checks.treeGuides.guides === 1 &&
				result.checks.treeGuides.last === 1 &&
				result.checks.treeGuides.total > 0 &&
				result.checks.treeGuides.betaColor.includes("tn-group-blue") &&
				result.checks.treeGuides.childGuide === 1 &&
				result.checks.treeGuides.childColor.includes("tn-group-blue") &&
				Math.abs(
					result.checks.treeGuides.guideCenter -
						result.checks.treeGuides.chevronCenter,
				) <= 1 &&
				Math.abs(
					result.checks.treeGuides.childCenter -
						result.checks.treeGuides.chevronCenter,
				) <= 1 &&
				result.checks.treeGuides.lastConnectorBottom === "0px",
			`Tree guide lines were not rendered: ${JSON.stringify(result.checks.treeGuides)}`,
		);
		checkpoint(result, "tree-guides", result.checks.treeGuides);

		result.checks.activateOnClick = await driver.executeScript(`
      const row = [...document.querySelectorAll(".tn-tab-row")]
        .find((candidate) => candidate.innerText.includes("Beta"));
      row?.click();
      return { clicked: !!row };
    `);
		assert(
			result.checks.activateOnClick.clicked,
			"Could not find the Beta row for the tab-strip click test",
		);
		await driver.sleep(500);
		await driver.setContext("chrome");
		result.checks.activeTabAfterClick = await driver.executeScript(
			`return gBrowser.selectedTab.label;`,
		);
		assert(
			result.checks.activeTabAfterClick === "Beta",
			`Single click did not activate Beta, active is ${result.checks.activeTabAfterClick}`,
		);
		await driver.executeScript(`
      const sidebar = [...gBrowser.tabs].find((tab) =>
        tab.linkedBrowser.currentURI.spec.includes("/sidebar.html"),
      );
      if (sidebar) gBrowser.selectedTab = sidebar;
    `);
		await driver.setContext("content");
		checkpoint(result, "tab-strip-click-activated", "Beta");
		await driver.setContext("chrome");
		result.checks.createTabBefore = await driver.executeScript(
			`return gBrowser.tabs.length;`,
		);
		await driver.setContext("content");
		result.checks.createTab = await driver.executeScript(`
      const rows = document.querySelectorAll(".tn-tab-row").length;
      const button = document.querySelector(".tn-header .tn-new-tab-button");
      button?.click();
      return {
        clicked: !!button,
        rows,
        inHeader: Boolean(button?.closest(".tn-header")),
      };
    `);
		assert(
			result.checks.createTab.clicked && result.checks.createTab.inHeader,
			"Could not find the header new-tab button",
		);
		await driver.sleep(700);
		await driver.setContext("chrome");
		result.checks.createTabAfter = await driver.executeScript(`
      return {
        count: gBrowser.tabs.length,
        url: gBrowser.selectedTab.linkedBrowser.currentURI.spec,
      };
    `);
		assert(
			result.checks.createTabAfter.count ===
				result.checks.createTabBefore + 1,
			"The new-tab button did not create a native tab",
		);
		assert(
			result.checks.createTabAfter.url.startsWith("about:"),
			`New tab opened an unexpected URL: ${result.checks.createTabAfter.url}`,
		);
		await driver.executeScript(`
      const sidebar = [...gBrowser.tabs].find((tab) =>
        tab.linkedBrowser.currentURI.spec.includes("/sidebar.html"),
      );
      if (sidebar) gBrowser.selectedTab = sidebar;
    `);
		await driver.setContext("content");
		result.checks.createTabToast = await driver.executeScript(
			`return document.querySelector(".tn-toast")?.innerText ?? null;`,
		);
		assert(
			result.checks.createTabToast === null,
			`New tab showed an error: ${result.checks.createTabToast}`,
		);
		checkpoint(result, "new-tab-created", result.checks.createTabAfter.url);
		assert(
			result.checks.sidebarText.includes("Alpha") &&
				result.checks.sidebarText.includes("Beta") &&
				result.checks.sidebarText.includes("Gamma"),
			"Sidebar text is missing one of the test tabs",
		);

		result.checks.groupCommand = await driver.executeScript(`
      return (async () => {
        const stateResponse = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!stateResponse.ok) return { ok: false, error: stateResponse.error };
        const publicState = stateResponse.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const tabs = Object.values(tree.nodes)
          .filter((node) => node.kind === "tab")
          .sort((a, b) => a.tabId - b.tabId);
        const created = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "group:create",
          args: {
            windowKey: publicState.windowKey,
            title: "Work",
            tabIds: tabs.slice(0, 2).map((tab) => tab.id),
          },
        });
        return { ok: created.ok, publicState, created };
      })();
    `);
		assert(
			result.checks.groupCommand.ok,
			`Group create failed: ${JSON.stringify(result.checks.groupCommand)}`,
		);
		checkpoint(result, "group-command");
		await driver.sleep(1200);

		await driver.setContext("chrome");
		result.checks.nativeGroupState = await driver.executeScript(`
      return [...gBrowser.tabs].map((tab, index) => ({
        index,
        label: tab.label,
        groupId: tab.group ? tab.group.id : null,
        groupLabel: tab.group ? tab.group.label : null,
      }));
    `);
		assert(
			result.checks.nativeGroupState.some(
				(tab) => tab.groupLabel === "Work" && tab.groupId !== null,
			),
			"Native Firefox group was not created",
		);
		checkpoint(result, "native-group-verified");
		await driver.setContext("content");
		result.checks.sidebarTextAfterGroup = await driver.executeScript(
			`return document.body.innerText;`,
		);
		assert(
			result.checks.sidebarTextAfterGroup.includes("Work"),
			"Sidebar did not show the new group",
		);

		const openGroupMenu = async () =>
			driver.executeScript(`
        const row = [...document.querySelectorAll(".tn-group-row")]
          .find((candidate) => candidate.innerText.includes("Work"));
        if (!row) return { ok: false };
        row.scrollIntoView({ block: "nearest" });
        const rect = row.getBoundingClientRect();
        row.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + 18,
            clientY: rect.top + 10,
            button: 2,
          }),
        );
        return { ok: true };
      `);
		const clickGroupMenuItem = async (label) =>
			driver.executeScript(`
        const menu = document.querySelector(".tn-context-menu");
        const item = menu
          ? [...menu.querySelectorAll('[role="menuitem"]')].find(
              (candidate) => candidate.textContent.trim() === ${JSON.stringify(label)},
            )
          : null;
        if (!item) return { ok: false };
        item.click();
        return { ok: true };
      `);
		const openTabMenu = async (title) =>
			driver.executeScript(`
        const row = [...document.querySelectorAll(".tn-tab-row")]
          .find((candidate) => candidate.innerText.includes(${JSON.stringify(title)}));
        if (!row) return { ok: false };
        row.scrollIntoView({ block: "nearest" });
        const rect = row.getBoundingClientRect();
        row.dispatchEvent(
          new MouseEvent("contextmenu", {
            bubbles: true,
            cancelable: true,
            clientX: rect.left + 18,
            clientY: rect.top + 10,
            button: 2,
          }),
        );
        return { ok: true };
      `);
		const clickTabMenuItem = async (label) => {
			const deadline = Date.now() + 2000;
			let last = { ok: false };
			while (Date.now() < deadline) {
				last = await driver.executeScript(`
        const menu = document.querySelector(".tn-context-menu");
        const item = menu
          ? [...menu.querySelectorAll('[role="menuitem"]')].find(
              (candidate) => candidate.textContent.trim() === ${JSON.stringify(label)},
            )
          : null;
        if (!item) return { ok: false };
        item.click();
        return { ok: true };
      `);
				if (last.ok) return last;
				await driver.sleep(100);
			}
			return last;
		};
		const openTabMenuAndClick = async (title, label) => {
			const firstOpen = await openTabMenu(title);
			if (!firstOpen.ok) return firstOpen;
			const firstClick = await clickTabMenuItem(label);
			if (firstClick.ok) return firstClick;
			const retryOpen = await openTabMenu(title);
			if (!retryOpen.ok) return firstClick;
			return clickTabMenuItem(label);
		};

		result.checks.groupMenuOpen = await openGroupMenu();
		assert(
			result.checks.groupMenuOpen.ok,
			"Could not open the group context menu",
		);
		result.checks.groupMenuItems = await waitFor(
			driver,
			`const menu = document.querySelector(".tn-context-menu");
       if (!menu) return false;
       return {
         label: menu.getAttribute("aria-label"),
         items: [...menu.querySelectorAll('[role="menuitem"]')].map((item) => ({
           label: item.textContent.trim(),
           icon: !!item.querySelector("svg"),
         })),
       };`,
			5000,
		);
		const groupMenuLabels = result.checks.groupMenuItems.items.map(
			(item) => item.label,
		);
		for (const label of [
			"Edit group",
			"New tab in group",
			"New subgroup",
			"Collapse group",
			"Collapse all groups",
			"Detach native sync",
			"Delete group, keep tabs",
			"Delete group and close tabs",
		]) {
			assert(
				groupMenuLabels.includes(label),
				`Group context menu is missing ${label}: ${JSON.stringify(result.checks.groupMenuItems)}`,
			);
		}
		assert(
			result.checks.groupMenuItems.items.every((item) => item.icon),
			`Group context menu items are missing icons: ${JSON.stringify(result.checks.groupMenuItems)}`,
		);
		assert(
			!groupMenuLabels.includes("Collapse all children"),
			`Collapse all children appeared without descendant groups: ${JSON.stringify(result.checks.groupMenuItems)}`,
		);
		checkpoint(result, "group-context-menu", result.checks.groupMenuItems);

		result.checks.groupMenuEdit = await clickGroupMenuItem("Edit group");
		assert(result.checks.groupMenuEdit.ok, "Could not click Edit group");
		result.checks.groupEditDetails = await waitFor(
			driver,
			`const input = document.querySelector('.tn-inspector input[name="title"]');
       const inspector = document.querySelector(".tn-inspector");
       return inspector && input?.value === "Work"
         ? { value: input.value, focused: document.activeElement === input }
         : false;`,
			5000,
		);
		assert(
			result.checks.groupEditDetails.focused,
			`Edit group did not focus the details name field: ${JSON.stringify(result.checks.groupEditDetails)}`,
		);
		result.checks.groupDetailIcons = await driver.executeScript(`
      return {
        buttons: [...document.querySelectorAll(".tn-inspector button[aria-label]")]
          .map((button) => ({
            label: button.getAttribute("aria-label"),
            title: button.getAttribute("title"),
            text: button.textContent.trim(),
            icon: !!button.querySelector("svg"),
          })),
        primary: [...document.querySelectorAll(
          ".tn-inspector .tn-action-grid-primary button[aria-label]",
        )].map((button) => button.getAttribute("aria-label")),
        danger: [...document.querySelectorAll(
          ".tn-inspector .tn-action-grid-danger button[aria-label]",
        )].map((button) => button.getAttribute("aria-label")),
      };
    `);
		const detailButtons = new Map(
			result.checks.groupDetailIcons.buttons.map((button) => [
				button.label,
				button,
			]),
		);
		for (const label of [
			"Rename group",
			"Collapse group",
			"Detach native sync",
			"New tab in group",
			"New subgroup",
			"Delete group and close tabs",
			"Delete group, keep tabs",
			"Add tag",
		]) {
			const button = detailButtons.get(label);
			assert(
				button &&
					button.title === label &&
					button.icon &&
					button.text === "",
				`Details action ${label} is not an icon with a tooltip: ${JSON.stringify(button)}`,
			);
		}
		assert(
			JSON.stringify(result.checks.groupDetailIcons.primary) ===
				JSON.stringify([
					"Collapse group",
					"New tab in group",
					"New subgroup",
					"Detach native sync",
				]),
			`Group details actions are out of order: ${JSON.stringify(result.checks.groupDetailIcons.primary)}`,
		);
		assert(
			JSON.stringify(result.checks.groupDetailIcons.danger) ===
				JSON.stringify([
					"Delete group, keep tabs",
					"Delete group and close tabs",
				]),
			`Delete actions are out of order: ${JSON.stringify(result.checks.groupDetailIcons.danger)}`,
		);
		checkpoint(
			result,
			"group-detail-icons",
			result.checks.groupDetailIcons,
		);

		result.checks.groupMenuCollapseOpen = await openGroupMenu();
		result.checks.groupMenuCollapse =
			await clickGroupMenuItem("Collapse group");
		assert(
			result.checks.groupMenuCollapse.ok,
			"Could not click Collapse group",
		);
		await waitFor(
			driver,
			`const row = [...document.querySelectorAll(".tn-group-row")]
        .find((candidate) => candidate.innerText.includes("Work"));
       return row?.getAttribute("aria-expanded") === "false";`,
			5000,
		);
		result.checks.groupMenuExpandOpen = await openGroupMenu();
		result.checks.groupMenuExpand =
			await clickGroupMenuItem("Expand group");
		assert(
			result.checks.groupMenuExpand.ok,
			"Could not click Expand group",
		);
		await waitFor(
			driver,
			`const row = [...document.querySelectorAll(".tn-group-row")]
        .find((candidate) => candidate.innerText.includes("Work"));
       return row?.getAttribute("aria-expanded") === "true";`,
			5000,
		);

		result.checks.groupMenuEscapeOpen = await openGroupMenu();
		result.checks.groupMenuEscape = await driver.executeScript(`
      const menu = document.querySelector(".tn-context-menu");
      if (!menu) return { ok: false };
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      return { ok: !document.querySelector(".tn-context-menu") };
    `);
		assert(
			result.checks.groupMenuEscape.ok,
			"Escape did not close the group context menu",
		);
		await driver.executeScript(`
      document.querySelector('.tn-inspector button[aria-label="Close details"]')?.click();
    `);
		await waitFor(
			driver,
			`return !document.querySelector(".tn-inspector");`,
			5000,
		);
		checkpoint(result, "group-menu-actions");

		result.checks.dragSetup = await driver.executeScript(`
      return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return { ok: false, error: response.error };
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const work = Object.values(tree.nodes).find(
          (node) => node.kind === "group" && node.title === "Work",
        );
        const moving = Object.values(tree.nodes).find(
          (node) => node.kind === "tab" && node.title === "Gamma",
        );
        const targetTab = Object.values(tree.nodes).find(
          (node) => node.kind === "tab" && node.title === "New Tab",
        );
        const target = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "group:create",
          args: {
            windowKey: publicState.windowKey,
            title: "Drag Target",
            tabIds: targetTab ? [targetTab.id] : [],
          },
        });
        if (!work || !moving || !targetTab || !target.ok) {
          return {
            ok: false,
            work: !!work,
            moving: !!moving,
            targetTab: !!targetTab,
            target,
          };
        }
        return {
          ok: true,
          windowKey: publicState.windowKey,
          workId: work.id,
          movingId: moving.id,
          firstChildId: work.children[0],
          workChildren: work.children.map((id) => ({
            id,
            title: tree.nodes[id]?.title,
          })),
          targetId: target.data.groupId,
        };
      })();
    `);
		assert(
			result.checks.dragSetup.ok,
			`Could not set up drag test: ${JSON.stringify(result.checks.dragSetup)}`,
		);
		await waitFor(
			driver,
			`return !!document.getElementById("tn-node-${result.checks.dragSetup.targetId}");`,
			5000,
		);
		const readDragState = async (expression, description) =>
			waitFor(
				driver,
				`return (async () => {
          const response = await window.browser.runtime.sendMessage({
            type: "acgrouptree:command",
            command: "state:get",
            args: {},
          });
          if (!response.ok) return false;
          const publicState = response.publicState;
          const tree = publicState.state.windows[publicState.windowKey];
          return (${expression}) || false;
        })();`,
				5000,
			).catch((error) => {
				throw new Error(`${description}: ${String(error)}`);
			});
		const readNativeTabGroups = async () =>
			driver.executeScript(`
        return (async () => {
          const win = await window.browser.windows.getCurrent();
          const tabs = await window.browser.tabs.query({ windowId: win.id });
          const groups = await window.browser.tabGroups.query({
            windowId: win.id,
          });
          const labels = new Map(groups.map((group) => [group.id, group.title]));
          return tabs
            .sort((a, b) => a.index - b.index)
            .map((tab) => ({
              label: tab.title,
              group: tab.groupId === -1 ? null : labels.get(tab.groupId) ?? null,
            }));
        })();
      `);

		result.checks.dragIntoGroupClasses = await dragTreeRow(
			driver,
			result.checks.dragSetup.movingId,
			result.checks.dragSetup.workId,
			"center",
		);
		assert(
			result.checks.dragIntoGroupClasses.ok &&
				result.checks.dragIntoGroupClasses.dropClasses.includes(
					"tn-drop-into",
				),
			`Group drop target did not show the into indicator: ${JSON.stringify(result.checks.dragIntoGroupClasses)}`,
		);
		result.checks.dragIntoGroup = await readDragState(
			`(() => {
        const work = tree.nodes[${JSON.stringify(result.checks.dragSetup.workId)}];
        const moving = tree.nodes[${JSON.stringify(result.checks.dragSetup.movingId)}];
        return work?.children?.length === ${result.checks.dragSetup.workChildren.length + 1} &&
          moving?.parentId === work.id
          ? {
              parentId: moving.parentId,
              children: work.children.map((id) => ({
                id,
                title: tree.nodes[id]?.title,
              })),
            }
          : null;
      })()`,
			"Dragging a tab into a group failed",
		);
		checkpoint(result, "drag-into-group", result.checks.dragIntoGroup);

		result.checks.reorderTabClasses = await dragTreeRow(
			driver,
			result.checks.dragSetup.movingId,
			result.checks.dragSetup.firstChildId,
			"top",
		);
		assert(
			result.checks.reorderTabClasses.dropClasses.includes(
				"tn-drop-before",
			),
			`Tab drop target did not show the before indicator: ${JSON.stringify(result.checks.reorderTabClasses)}`,
		);
		const readWorkChildren = async () =>
			driver.executeScript(`
        return (async () => {
          const response = await window.browser.runtime.sendMessage({
            type: "acgrouptree:command",
            command: "state:get",
            args: {},
          });
          if (!response.ok) return { error: response.error };
          const publicState = response.publicState;
          const tree = publicState.state.windows[publicState.windowKey];
          const work = tree.nodes[${JSON.stringify(result.checks.dragSetup.workId)}];
          return {
            children: (work?.children ?? []).map((id) => ({
              id,
              title: tree.nodes[id]?.title,
            })),
          };
        })();
      `);
		result.checks.reorderTabInGroup = await readWorkChildren();
		for (
			let attempt = 0;
			attempt < 10 &&
			result.checks.reorderTabInGroup.children?.[0]?.id !==
				result.checks.dragSetup.movingId;
			attempt += 1
		) {
			await driver.sleep(300);
			result.checks.reorderTabInGroup = await readWorkChildren();
		}
		assert(
			result.checks.reorderTabInGroup.children?.[0]?.id ===
				result.checks.dragSetup.movingId,
			`Reordering a tab inside a group failed: ${JSON.stringify(result.checks.reorderTabInGroup)}`,
		);
		checkpoint(
			result,
			"reorder-tab-in-group",
			result.checks.reorderTabInGroup,
		);
		result.checks.nativeAfterTabReorder = await readNativeTabGroups();
		assert(
			result.checks.nativeAfterTabReorder
				.filter((tab) => tab.group === "Work")
				.map((tab) => tab.label)
				.join(",") === "Gamma,Alpha,Beta",
			`Native group order did not follow the sidebar: ${JSON.stringify(result.checks.nativeAfterTabReorder)}`,
		);

		result.checks.moveTabClasses = await dragTreeRow(
			driver,
			result.checks.dragSetup.movingId,
			result.checks.dragSetup.targetId,
			"bottom",
		);
		assert(
			result.checks.moveTabClasses.dropClasses.includes("tn-drop-after"),
			`Root drop target did not show the after indicator: ${JSON.stringify(result.checks.moveTabClasses)}`,
		);
		result.checks.moveTabToRoot = await readDragState(
			`tree.nodes[${JSON.stringify(result.checks.dragSetup.movingId)}]?.parentId === null &&
        tree.root.indexOf(${JSON.stringify(result.checks.dragSetup.movingId)}) >
          tree.root.indexOf(${JSON.stringify(result.checks.dragSetup.targetId)})
        ? { parentId: null, root: tree.root }
        : null`,
			"Dragging a tab out of a group failed",
		);
		checkpoint(result, "move-tab-to-root", result.checks.moveTabToRoot);
		result.checks.nativeAfterMove = await readNativeTabGroups();
		assert(
			result.checks.nativeAfterMove.some(
				(tab) => tab.label === "Gamma" && tab.group === null,
			),
			`Gamma did not leave the native group: ${JSON.stringify(result.checks.nativeAfterMove)}`,
		);

		result.checks.reorderGroupClasses = await dragTreeRow(
			driver,
			result.checks.dragSetup.targetId,
			result.checks.dragSetup.workId,
			"top",
		);
		assert(
			result.checks.reorderGroupClasses.dropClasses.includes(
				"tn-drop-before",
			),
			`Group reorder did not show the before indicator: ${JSON.stringify(result.checks.reorderGroupClasses)}`,
		);
		result.checks.reorderGroups = await readDragState(
			`tree.root.indexOf(${JSON.stringify(result.checks.dragSetup.targetId)}) <
        tree.root.indexOf(${JSON.stringify(result.checks.dragSetup.workId)})
        ? { root: tree.root }
        : null`,
			"Reordering groups failed",
		);
		checkpoint(result, "reorder-groups", result.checks.reorderGroups);
		result.checks.nativeAfterGroupReorder = await readNativeTabGroups();
		const nativeGroupOrder = [
			...new Set(
				result.checks.nativeAfterGroupReorder
					.map((tab) => tab.group)
					.filter((group) => group !== null),
			),
		];
		assert(
			nativeGroupOrder.join(",") === "Drag Target,Work",
			`Native groups did not follow the sidebar: ${JSON.stringify(result.checks.nativeAfterGroupReorder)}`,
		);

		result.checks.tag = await driver.executeScript(`
      return (async () => {
        const doc = document;
        const win = window;
        const setter = Object.getOwnPropertyDescriptor(
          win.HTMLInputElement.prototype,
          "value",
        ).set;
        const tabRow = [...doc.querySelectorAll(".tn-tab-row")].find((row) =>
          row.innerText.includes("Alpha"),
        );
        if (!tabRow) return { ok: false, error: "Alpha tab row missing" };
        tabRow.click();
        await new Promise((resolve) => setTimeout(resolve, 250));
        const details = doc.querySelector('[aria-label="Toggle tab details"]');
        if (!doc.querySelector(".tn-inspector")) details?.click();
        for (let attempt = 0; attempt < 20; attempt += 1) {
          if (doc.querySelector(".tn-tag-form input")) break;
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        const input = doc.querySelector(".tn-tag-form input");
        if (!input) return { ok: false, error: "tag input missing" };
        setter.call(input, "e2e");
        input.dispatchEvent(new win.Event("input", { bubbles: true }));
        doc.querySelector('.tn-tag-form button[type="submit"]').click();
        await new Promise((resolve) => setTimeout(resolve, 800));
        return {
          ok: true,
          list: doc.querySelector(".tn-tag-list")?.innerText ?? "",
          icons: [...doc.querySelectorAll(".tn-inspector button[aria-label]")]
            .map((button) => ({
              label: button.getAttribute("aria-label"),
              title: button.getAttribute("title"),
              text: button.textContent.trim(),
              icon: !!button.querySelector("svg"),
            })),
          actionOrder: [...doc.querySelectorAll(
            ".tn-inspector .tn-action-grid-primary button[aria-label]",
          )].map((button) => button.getAttribute("aria-label")),
        };
      })();
    `);
		assert(
			result.checks.tag.ok,
			`Tag UI failed: ${JSON.stringify(result.checks.tag)}`,
		);
		assert(
			result.checks.tag.list.includes("e2e"),
			"Added tag did not appear in the inspector",
		);
		const tabDetailButtons = new Map(
			result.checks.tag.icons.map((button) => [button.label, button]),
		);
		for (const label of ["Activate tab", "Close tab", "Add tag"]) {
			const button = tabDetailButtons.get(label);
			assert(
				button &&
					button.title === label &&
					button.icon &&
					button.text === "",
				`Tab details action ${label} is not an icon with a tooltip: ${JSON.stringify(button)}`,
			);
		}
		assert(
			JSON.stringify(result.checks.tag.actionOrder) ===
				JSON.stringify([
					"Activate tab",
					"New tab in group",
					"Close tab",
				]),
			`Tab details actions are out of order: ${JSON.stringify(result.checks.tag.actionOrder)}`,
		);
		checkpoint(result, "tag-verified");

		result.checks.collapseSetup = await driver.executeScript(`
      return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return { ok: false, error: response.error };
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const work = Object.values(tree.nodes).find(
          (node) => node.kind === "group" && node.title === "Work",
        );
        if (!work) return { ok: false, error: "Work group missing" };
        await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "group:collapse",
          args: {
            windowKey: publicState.windowKey,
            groupId: work.id,
            collapsed: false,
          },
        });
        const created = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "group:create",
          args: {
            windowKey: publicState.windowKey,
            parentId: work.id,
            title: "Nested child",
          },
        });
        if (!created.ok) return { ok: false, error: created.error };
        const grandchild = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "group:create",
          args: {
            windowKey: publicState.windowKey,
            parentId: created.data.groupId,
            title: "Grandchild",
          },
        });
        if (!grandchild.ok) return { ok: false, error: grandchild.error };
        return {
          ok: true,
          windowKey: publicState.windowKey,
          workId: work.id,
          childId: created.data.groupId,
          grandchildId: grandchild.data.groupId,
        };
      })();
    `);
		assert(
			result.checks.collapseSetup.ok,
			`Could not set up collapse test: ${JSON.stringify(result.checks.collapseSetup)}`,
		);
		await waitFor(
			driver,
			`return !!document.getElementById("tn-node-${result.checks.collapseSetup.childId}") &&
        !!document.getElementById("tn-node-${result.checks.collapseSetup.grandchildId}");`,
			5000,
		);

		await openGroupMenu();
		result.checks.collapseChildrenClick = await clickGroupMenuItem(
			"Collapse all children",
		);
		assert(
			result.checks.collapseChildrenClick.ok,
			"Could not click Collapse all children",
		);
		result.checks.collapseChildren = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return false;
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const work = tree.nodes[${JSON.stringify(result.checks.collapseSetup.workId)}];
        const child = tree.nodes[${JSON.stringify(result.checks.collapseSetup.childId)}];
        const grandchild = tree.nodes[${JSON.stringify(result.checks.collapseSetup.grandchildId)}];
        const unrelated = Object.values(tree.nodes).find(
          (node) => node.kind === "group" && node.title === "Drag Target",
        );
        const workRow = document.getElementById(
          "tn-node-${result.checks.collapseSetup.workId}",
        );
        const childRow = document.getElementById(
          "tn-node-${result.checks.collapseSetup.childId}",
        );
        return work?.collapsed === false &&
          child?.collapsed === true &&
          grandchild?.collapsed === true &&
          unrelated?.collapsed === false &&
          workRow?.getAttribute("aria-expanded") === "true" &&
          childRow?.getAttribute("aria-expanded") === "false" &&
          !document.getElementById(
            "tn-node-${result.checks.collapseSetup.grandchildId}",
          )
          ? {
              workCollapsed: work.collapsed,
              childCollapsed: child.collapsed,
              grandchildCollapsed: grandchild.collapsed,
              unrelatedCollapsed: unrelated.collapsed,
              workExpanded: workRow.getAttribute("aria-expanded"),
              childExpanded: childRow.getAttribute("aria-expanded"),
            }
          : false;
      })();`,
			5000,
		);
		checkpoint(result, "collapse-children", result.checks.collapseChildren);

		await openGroupMenu();
		result.checks.collapseAllClick = await clickGroupMenuItem(
			"Collapse all groups",
		);
		assert(
			result.checks.collapseAllClick.ok,
			"Could not click Collapse all groups",
		);
		result.checks.collapseAll = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return false;
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const groups = Object.values(tree.nodes).filter(
          (node) => node.kind === "group",
        );
        const workRow = document.getElementById(
          "tn-node-${result.checks.collapseSetup.workId}",
        );
        return groups.length > 0 &&
          groups.every((group) => group.collapsed) &&
          workRow?.getAttribute("aria-expanded") === "false"
          ? {
              groups: groups.map((group) => ({
                title: group.title,
                collapsed: group.collapsed,
              })),
              workExpanded: workRow.getAttribute("aria-expanded"),
            }
          : false;
      })();`,
			5000,
		);
		checkpoint(result, "collapse-all", result.checks.collapseAll);

		await openGroupMenu();
		result.checks.collapseRestoreClick =
			await clickGroupMenuItem("Expand group");
		assert(
			result.checks.collapseRestoreClick.ok,
			"Could not expand Work again",
		);
		result.checks.collapseRestore = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return false;
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const work = tree.nodes[${JSON.stringify(result.checks.collapseSetup.workId)}];
        const child = tree.nodes[${JSON.stringify(result.checks.collapseSetup.childId)}];
        const grandchild = tree.nodes[${JSON.stringify(result.checks.collapseSetup.grandchildId)}];
        const workRow = document.getElementById(
          "tn-node-${result.checks.collapseSetup.workId}",
        );
        const childRow = document.getElementById(
          "tn-node-${result.checks.collapseSetup.childId}",
        );
        return work?.collapsed === false &&
          child?.collapsed === true &&
          grandchild?.collapsed === true &&
          workRow?.getAttribute("aria-expanded") === "true" &&
          childRow?.getAttribute("aria-expanded") === "false" &&
          !document.getElementById(
            "tn-node-${result.checks.collapseSetup.grandchildId}",
          )
          ? {
              workExpanded: workRow.getAttribute("aria-expanded"),
              childExpanded: childRow.getAttribute("aria-expanded"),
              grandchildCollapsed: grandchild.collapsed,
            }
          : false;
      })();`,
			5000,
		);
		checkpoint(result, "collapse-restore", result.checks.collapseRestore);

		result.checks.persisted = await driver.executeScript(`
      return (async () => {
        const stored = await window.browser.storage.local.get("acgrouptree.state.v1");
        const raw = stored["acgrouptree.state.v1"];
        return {
          present: typeof raw === "string",
          hasGroup: typeof raw === "string" && raw.includes("Work"),
          hasTag: typeof raw === "string" && raw.includes("e2e"),
        };
      })();
    `);
		assert(result.checks.persisted.present, "State was not persisted");
		assert(result.checks.persisted.hasGroup, "Group was not persisted");
		assert(result.checks.persisted.hasTag, "Tag was not persisted");
		checkpoint(result, "persistence-verified");

		result.checks.tabMenuOpen = await openTabMenu("Alpha");
		assert(
			result.checks.tabMenuOpen.ok,
			"Could not open the tab context menu",
		);
		result.checks.tabMenuItems = await waitFor(
			driver,
			`const menu = document.querySelector(".tn-context-menu");
       if (!menu) return false;
       return {
         label: menu.getAttribute("aria-label"),
         items: [...menu.querySelectorAll('[role="menuitem"]')].map((item) => ({
           label: item.textContent.trim(),
           icon: !!item.querySelector("svg"),
         })),
       };`,
			5000,
		);
		const tabMenuLabels = result.checks.tabMenuItems.items.map(
			(item) => item.label,
		);
		assert(
			JSON.stringify(tabMenuLabels) ===
				JSON.stringify([
					"Pin tab",
					"Mute tab",
					"New tab in group",
					"Add to group",
					"Add to new group",
					"Remove from group",
					"Tab details",
					"Close tab",
				]),
			`Tab context menu items are out of order: ${JSON.stringify(result.checks.tabMenuItems)}`,
		);
		assert(
			result.checks.tabMenuItems.items.every((item) => item.icon),
			`Tab context menu items are missing icons: ${JSON.stringify(result.checks.tabMenuItems)}`,
		);
		checkpoint(result, "tab-context-menu", result.checks.tabMenuItems);

		result.checks.addToNewGroupClick =
			await clickTabMenuItem("Add to new group");
		assert(
			result.checks.addToNewGroupClick.ok,
			"Could not click Add to new group",
		);
		result.checks.addToNewGroup = await waitFor(
			driver,
			`const input = document.querySelector('input[aria-label="Group name"]');
       return input && document.activeElement === input
         ? {
             focused: true,
             title: input.value,
             groupRow: [...document.querySelectorAll(".tn-group-row")]
               .some((row) => row.innerText.includes(input.value)),
           }
         : false;`,
			5000,
		);
		assert(
			result.checks.addToNewGroup.focused &&
				result.checks.addToNewGroup.groupRow,
			`Add to new group did not open naming: ${JSON.stringify(result.checks.addToNewGroup)}`,
		);
		result.checks.renameNewGroup = await driver.executeScript(`
      return (async () => {
        const input = document.querySelector('input[aria-label="Group name"]');
        if (!input) return { ok: false };
        input.value = "Context Group";
        input.closest("form")?.requestSubmit();
        await new Promise((resolve) => setTimeout(resolve, 600));
        return {
          ok: true,
          treeText: document.body.innerText,
        };
      })();
    `);
		assert(
			result.checks.renameNewGroup.ok &&
				result.checks.renameNewGroup.treeText.includes("Context Group"),
			"The new group could not be renamed",
		);

		result.checks.tabRemoveOpen = await openTabMenu("Beta");
		assert(
			result.checks.tabRemoveOpen.ok,
			"Could not open the Beta tab menu",
		);
		result.checks.tabRemoveClick =
			await clickTabMenuItem("Remove from group");
		assert(
			result.checks.tabRemoveClick.ok,
			"Could not click Remove from group",
		);
		result.checks.tabRemove = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return false;
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const beta = Object.values(tree.nodes).find(
          (node) => node.kind === "tab" && node.title === "Beta",
        );
        const betaRow = beta && document.getElementById("tn-node-" + beta.id);
        const depth = betaRow?.style.getPropertyValue("--tn-depth");
        return beta && beta.parentId === null && depth === "0"
          ? {
              parentId: beta.parentId,
              rootIndex: tree.root.indexOf(beta.id),
              depth,
            }
          : false;
      })();`,
			5000,
		);
		checkpoint(result, "tab-remove-from-group", result.checks.tabRemove);

		result.checks.tabRootMenuOpen = await openTabMenu("Beta");
		assert(
			result.checks.tabRootMenuOpen.ok,
			"Could not reopen the Beta tab menu",
		);
		result.checks.tabRootMenuItems = await waitFor(
			driver,
			`const menu = document.querySelector(".tn-context-menu");
       return menu
         ? [...menu.querySelectorAll('[role="menuitem"]')].map((item) =>
             item.textContent.trim(),
           )
         : false;`,
			5000,
		);
		assert(
			JSON.stringify(result.checks.tabRootMenuItems) ===
				JSON.stringify([
					"Pin tab",
					"Mute tab",
					"Add to group",
					"Add to new group",
					"Tab details",
					"Close tab",
				]),
			`Root tab menu items are out of order: ${JSON.stringify(result.checks.tabRootMenuItems)}`,
		);
		result.checks.addToGroupClick = await clickTabMenuItem("Add to group");
		assert(
			result.checks.addToGroupClick.ok,
			"Could not click Add to group",
		);
		result.checks.addToGroup = await waitFor(
			driver,
			`const search = document.querySelector(".tn-picker-search input");
       return search
         ? {
             focused: document.activeElement === search,
             options: [...document.querySelectorAll(".tn-picker-group")]
               .map((option) => option.innerText),
           }
         : false;`,
			5000,
		);
		assert(
			result.checks.addToGroup.focused &&
				result.checks.addToGroup.options.some((option) =>
					option.includes("Context Group"),
				),
			`Group picker did not open correctly: ${JSON.stringify(result.checks.addToGroup)}`,
		);
		result.checks.searchGroup = await driver.executeScript(`
      return (async () => {
        const search = document.querySelector(".tn-picker-search input");
        const setter = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set;
        setter.call(search, "Context");
        search.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 250));
        const option = [...document.querySelectorAll(".tn-picker-group")]
          .find((candidate) => candidate.innerText.includes("Context Group"));
        const count = document.querySelectorAll(".tn-picker-group").length;
        option?.click();
        await new Promise((resolve) => setTimeout(resolve, 800));
        return { ok: !!option, count };
      })();
    `);
		assert(
			result.checks.searchGroup.ok &&
				result.checks.searchGroup.count === 1,
			`Group search did not narrow to Context Group: ${JSON.stringify(result.checks.searchGroup)}`,
		);
		result.checks.contextState = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return { ok: false, error: response.error };
        const state = response.publicState;
        const tree = state.state.windows[state.windowKey];
        const group = Object.values(tree.nodes)
          .find((node) => node.kind === "group" && node.title === "Context Group");
        const alpha = Object.values(tree.nodes)
          .find((node) => node.kind === "tab" && node.title === "Alpha");
        const beta = Object.values(tree.nodes)
          .find((node) => node.kind === "tab" && node.title === "Beta");
        return group &&
          alpha?.parentId === group.id &&
          beta?.parentId === group.id
          ? {
              groupId: group.id,
              alphaParent: alpha.parentId,
              betaParent: beta.parentId,
            }
          : false;
      })();`,
			5000,
		);
		assert(
			result.checks.contextState.alphaParent ===
				result.checks.contextState.groupId &&
				result.checks.contextState.betaParent ===
					result.checks.contextState.groupId,
			`Tabs were not moved into the selected group: ${JSON.stringify(result.checks.contextState)}`,
		);
		checkpoint(result, "context-menu-grouping", result.checks.contextState);

		result.checks.pinTabOpen = await openTabMenu("Gamma");
		assert(
			result.checks.pinTabOpen.ok,
			"Could not open the Gamma tab menu",
		);
		result.checks.pinTabClick = await clickTabMenuItem("Pin tab");
		assert(result.checks.pinTabClick.ok, "Could not click Pin tab");
		result.checks.pinned = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return false;
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const gamma = Object.values(tree.nodes).find(
          (node) => node.kind === "tab" && node.title === "Gamma",
        );
        return gamma?.pinned ? { pinned: gamma.pinned } : false;
      })();`,
			5000,
		);
		await openTabMenu("Gamma");
		result.checks.unpinTabClick = await clickTabMenuItem("Unpin tab");
		assert(result.checks.unpinTabClick.ok, "Could not click Unpin tab");
		result.checks.unpinned = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return false;
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const gamma = Object.values(tree.nodes).find(
          (node) => node.kind === "tab" && node.title === "Gamma",
        );
        return gamma && !gamma.pinned ? { pinned: gamma.pinned } : false;
      })();`,
			5000,
		);

		result.checks.muteTabClick = await openTabMenuAndClick(
			"Gamma",
			"Mute tab",
		);
		assert(result.checks.muteTabClick.ok, "Could not click Mute tab");
		result.checks.muted = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return false;
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const gamma = Object.values(tree.nodes).find(
          (node) => node.kind === "tab" && node.title === "Gamma",
        );
        return gamma?.muted ? { muted: gamma.muted } : false;
      })();`,
			5000,
		);
		result.checks.unmuteTabClick = await openTabMenuAndClick(
			"Gamma",
			"Unmute tab",
		);
		assert(result.checks.unmuteTabClick.ok, "Could not click Unmute tab");
		result.checks.unmuted = await waitFor(
			driver,
			`return (async () => {
        const response = await window.browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: {},
        });
        if (!response.ok) return false;
        const publicState = response.publicState;
        const tree = publicState.state.windows[publicState.windowKey];
        const gamma = Object.values(tree.nodes).find(
          (node) => node.kind === "tab" && node.title === "Gamma",
        );
        return gamma && !gamma.muted ? { muted: gamma.muted } : false;
      })();`,
			5000,
		);

		await openTabMenu("Gamma");
		result.checks.tabDetailsClick = await clickTabMenuItem("Tab details");
		assert(result.checks.tabDetailsClick.ok, "Could not click Tab details");
		result.checks.tabDetails = await waitFor(
			driver,
			`const title = document.querySelector(".tn-inspector-title");
       return title?.innerText.trim() === "Gamma"
         ? { title: title.innerText.trim() }
         : false;`,
			5000,
		);
		checkpoint(result, "tab-context-menu-actions");

		await driver.setContext("chrome");
		result.checks.sidebarPanel = await driver.executeScript(`
      return (async () => {
        try {
          await window.SidebarController.show(${JSON.stringify(EXT_COMMAND)});
          await new Promise((resolve) => setTimeout(resolve, 700));
          const outer = window.SidebarController.browser;
          const panel =
            outer?.contentDocument?.getElementById("webext-panels-browser") ??
            outer?.contentDocument?.querySelector("browser");
          return {
            ok: true,
            currentID: window.SidebarController.currentID,
            url: panel?.currentURI?.spec ?? outer?.currentURI?.spec ?? null,
            wrapperUrl: outer?.currentURI?.spec ?? null,
            documentURI:
              panel?.browsingContext?.currentWindowGlobal?.documentURI?.spec ??
              null,
            contentTitle: panel?.contentTitle ?? null,
            hasPanel: !!panel,
          };
        } catch (error) {
          return { ok: false, error: String(error && error.stack || error) };
        }
      })();
    `);
		checkpoint(result, "sidebar-panel", result.checks.sidebarPanel);
		assert(
			result.checks.sidebarPanel.ok &&
				result.checks.sidebarPanel.url.includes("sidebar.html"),
			"The real Firefox sidebar panel did not load the AC-GroupTree document",
		);
		assert(
			(result.checks.sidebarPanel.url.endsWith("/sidebar.html") ||
				result.checks.sidebarPanel.documentURI?.endsWith(
					"/sidebar.html",
				)) &&
				result.checks.sidebarPanel.contentTitle === "AC-GroupTree",
			`The real Firefox sidebar panel did not expose the AC-GroupTree document: ${JSON.stringify(result.checks.sidebarPanel)}`,
		);
		assert(
			result.checks.sidebarPanel.currentID === EXT_COMMAND,
			`Sidebar currentID was not the AC-GroupTree command: ${JSON.stringify(result.checks.sidebarPanel)}`,
		);
		result.checks.sidebarCloseBefore = await driver.executeScript(`
		      const box = document.getElementById("sidebar-box");
		      const sidebar = window.SidebarController.browser;
		      const panel =
		        sidebar?.contentDocument?.getElementById("webext-panels-browser") ??
		        sidebar?.contentDocument?.querySelector("browser");
		      return {
		        currentID: window.SidebarController.currentID,
		        width: box?.getBoundingClientRect().width ?? 0,
		        checked: box?.getAttribute("checked") ?? null,
		        display: box ? getComputedStyle(box).display : null,
		        panelUrl: panel?.currentURI?.spec ?? null,
		      };
		    `);
		assert(
			result.checks.sidebarCloseBefore.currentID === EXT_COMMAND &&
				result.checks.sidebarCloseBefore.width > 0 &&
				result.checks.sidebarCloseBefore.display !== "none" &&
				result.checks.sidebarCloseBefore.checked !== null,
			`Sidebar was not visible before the close test: ${JSON.stringify(result.checks.sidebarCloseBefore)}`,
		);
		result.checks.sidebarCloseClick = await driver.executeScript(`
		      window.SidebarController.hide();
		      return { clicked: true, method: "SidebarController.hide" };
		    `);
		assert(
			result.checks.sidebarCloseClick.clicked,
			`Could not close the sidebar through SidebarController: ${JSON.stringify(result.checks.sidebarCloseClick)}`,
		);
		result.checks.sidebarClosePanel = await waitFor(
			driver,
			`const box = document.getElementById("sidebar-box");
      const after = {
        currentID: window.SidebarController.currentID,
        width: box?.getBoundingClientRect().width ?? 0,
        hidden: box?.hidden ?? null,
        checked: box?.getAttribute("checked") ?? null,
        display: box ? getComputedStyle(box).display : null,
      };
      return after.hidden ? after : false;`,
			5000,
		);
		checkpoint(result, "sidebar-close", result.checks.sidebarClosePanel);
		assert(
			result.checks.sidebarClosePanel.hidden === true &&
				result.checks.sidebarClosePanel.width === 0 &&
				result.checks.sidebarClosePanel.display === "none",
			`Close button did not close the sidebar: ${JSON.stringify(result.checks.sidebarClosePanel)}`,
		);
		result.checks.sidebarCloseRestored = await driver.executeScript(`
	      const box = document.getElementById("sidebar-box");
	      const container = document.getElementById("sidebar-container");
	      const strip = document.getElementById("vertical-tabs");
	      const nativeHeader = document.getElementById("sidebar-header");
	      const nativePanelHeader = document.getElementById(
	        "sidebar-panel-header",
	      );
	      return {
	        verticalVisible: strip?.hasAttribute("visible") ?? false,
	        verticalDisplay: strip ? getComputedStyle(strip).display : null,
	        containerDisplay: container
	          ? getComputedStyle(container).display
	          : null,
	        nativeHeaderDisplay: nativeHeader
	          ? getComputedStyle(nativeHeader).display
	          : "missing",
	        nativePanelHeaderDisplay: nativePanelHeader
	          ? getComputedStyle(nativePanelHeader).display
	          : "missing",
	        boxHidden: box?.hidden ?? null,
	        boxWidth: box?.getBoundingClientRect().width ?? 0,
	        boxDisplay: box ? getComputedStyle(box).display : null,
	        boxChecked: box?.getAttribute("checked") ?? null,
	      };
	    `);
		checkpoint(
			result,
			"sidebar-close-restored",
			result.checks.sidebarCloseRestored,
		);
		const restored = result.checks.sidebarCloseRestored;
		const preOpen = result.checks.verticalStart;
		assert(
			restored.verticalVisible &&
				restored.verticalDisplay !== "none" &&
				restored.containerDisplay === preOpen.containerDisplay &&
				restored.containerDisplay !== "none" &&
				restored.nativeHeaderDisplay !== "missing" &&
				restored.nativePanelHeaderDisplay !== "none" &&
				restored.nativePanelHeaderDisplay !== "missing" &&
				restored.boxHidden === true &&
				restored.boxWidth === 0 &&
				restored.boxDisplay === "none",
			`Native vertical tabs were not restored after closing the extension sidebar: ${JSON.stringify(restored)}`,
		);
		result.checks.verticalTabsOpen = await driver.executeScript(`
      return (async () => {
        await window.SidebarController.show(${JSON.stringify(EXT_COMMAND)});
        await new Promise((resolve) => setTimeout(resolve, 700));
        const container = document.getElementById("sidebar-container");
        const box = document.getElementById("sidebar-box");
        const nativeHeader = document.getElementById("sidebar-header");
        const nativePanelHeader = document.getElementById(
          "sidebar-panel-header",
        );
        const strip = document.getElementById("vertical-tabs");
        const splitter = document.getElementById("sidebar-splitter");
        const splitterRect = splitter?.getBoundingClientRect();
        return {
          verticalVisible: strip?.hasAttribute("visible") ?? false,
          containerDisplay: container
            ? getComputedStyle(container).display
            : null,
          boxWidth: box ? box.getBoundingClientRect().width : null,
          nativeHeaderDisplay: nativeHeader
            ? getComputedStyle(nativeHeader).display
            : "missing",
          nativePanelHeaderDisplay: nativePanelHeader
            ? getComputedStyle(nativePanelHeader).display
            : "missing",
          splitterRect: splitterRect
            ? {
                x: splitterRect.x,
                y: splitterRect.y,
                width: splitterRect.width,
                height: splitterRect.height,
              }
            : null,
        };
      })();
    `);
		checkpoint(
			result,
			"vertical-tabs-open",
			result.checks.verticalTabsOpen,
		);
		const verticalOpen = result.checks.verticalTabsOpen;
		assert(
			verticalOpen.verticalVisible &&
				verticalOpen.containerDisplay === "none" &&
				Math.round(verticalOpen.boxWidth) === 200 &&
				verticalOpen.nativeHeaderDisplay === "none" &&
				verticalOpen.nativePanelHeaderDisplay === "none" &&
				verticalOpen.splitterRect,
			`Vertical tabs did not start compact or the native header stayed visible: ${JSON.stringify(verticalOpen)}`,
		);

		const dragStartX = Math.round(
			verticalOpen.splitterRect.x +
				Math.max(2, verticalOpen.splitterRect.width / 2),
		);
		const dragStartY = Math.round(
			verticalOpen.splitterRect.y +
				Math.min(200, verticalOpen.splitterRect.height / 2),
		);
		await driver
			.actions()
			.move({ x: dragStartX, y: dragStartY })
			.press()
			.move({ x: dragStartX + 100, y: dragStartY, duration: 400 })
			.release()
			.perform();
		await driver.sleep(500);

		result.checks.verticalTabs = await driver.executeScript(`
      return (async () => {
        const box = document.getElementById("sidebar-box");
        const resized = {
          boxWidth: box ? box.getBoundingClientRect().width : null,
          widthAttr: box?.getAttribute("width") ?? null,
          styleWidth: box ? getComputedStyle(box).width : null,
        };
        Services.prefs.setBoolPref("sidebar.verticalTabs", false);
        await new Promise((resolve) => setTimeout(resolve, 700));
        await window.SidebarController.show(${JSON.stringify(EXT_COMMAND)});
        await new Promise((resolve) => setTimeout(resolve, 500));
        const toolbar = document.getElementById("TabsToolbar");
        const boxAfter = document.getElementById("sidebar-box");
        return {
          resized,
          horizontal: {
            boxDisplay: boxAfter
              ? getComputedStyle(boxAfter).display
              : null,
            currentID: window.SidebarController.currentID,
            checked: boxAfter?.getAttribute("checked") ?? null,
            toolbarVisibility: toolbar
              ? getComputedStyle(toolbar).visibility
              : null,
            toolbarHeight: toolbar
              ? toolbar.getBoundingClientRect().height
              : null,
          },
        };
      })();
    `);
		assert(
			Math.round(result.checks.verticalTabs.resized.boxWidth) >= 280 &&
				result.checks.verticalTabs.resized.widthAttr !== null &&
				result.checks.verticalTabs.horizontal.boxDisplay === "none" &&
				result.checks.verticalTabs.horizontal.currentID ===
					EXT_COMMAND &&
				result.checks.verticalTabs.horizontal.checked === "true" &&
				result.checks.verticalTabs.horizontal.toolbarVisibility !==
					"collapse" &&
				result.checks.verticalTabs.horizontal.toolbarHeight > 0,
			`Vertical tabs did not resize or hide correctly: ${JSON.stringify(result.checks.verticalTabs)}`,
		);
		checkpoint(result, "vertical-tabs", result.checks.verticalTabs);

		result.ok = true;
	} catch (error) {
		result.innerError = String(error && error.stack ? error.stack : error);
		throw error;
	} finally {
		try {
			await driver.quit();
		} catch (quitError) {
			if (!result.innerError) {
				result.innerError = String(
					quitError && quitError.stack ? quitError.stack : quitError,
				);
			}
		}
	}
} catch (error) {
	result.ok = false;
	result.error = String(error && error.stack ? error.stack : error);
	process.exitCode = 1;
} finally {
	result.finishedAt = new Date().toISOString();
	fs.writeFileSync(
		path.join(ARTIFACTS, "e2e-result.json"),
		JSON.stringify(result, null, 2),
	);
	console.log(JSON.stringify(result, null, 2));
}
