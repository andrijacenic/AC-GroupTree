import {
	assert,
	checkpoint,
	EXT_COMMAND,
	EXT_ID,
	FIREFOX,
	installExtension,
	launchFirefox,
	packageExtension,
	prepareProfile,
	waitFor,
	writeResult,
} from "./harness.mjs";

// Covers persistence across real browser restarts in Firefox. Phase one installs
// the packaged extension, creates a tagged group around a tagged tab, and
// reloads the background with browser.runtime.reload. Phase two stops the whole
// browser, relaunches it against the same profile with session restore, and
// reinstalls the extension so the persisted tree is reconciled against the
// restored tabs. The restart assertions check that the tag stays attached to the
// same tab by node id and URL, not only that a group survived.

const result = {
	startedAt: new Date().toISOString(),
	firefox: FIREFOX,
	extensionId: EXT_ID,
	checks: {},
	checkpoints: [],
};

const TAGGED_TAB_URL = "https://restart.example/tagged-tab";
const TAB_TAG = "restart-tab-tag";

function stateHelperScript() {
	return `
    async function readState() {
      const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
      const win = windows.find((candidate) => candidate.focused) ?? windows[0];
      if (!win) return { ok: false, error: "no normal window" };
      const response = await browser.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "state:get",
        args: { windowId: win.id },
      });
      if (!response?.ok || !response.publicState) {
        return { ok: false, error: response?.error ?? "state:get failed" };
      }
      return { ok: true, publicState: response.publicState };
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

async function waitForPageTeardown(driver, handle, timeoutMs = 15000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			await driver.switchTo().window(handle);
			await driver.executeScript(`return document.readyState;`);
		} catch {
			return true;
		}
		await driver.sleep(200);
	}
	return false;
}

let driver;
try {
	packageExtension();
	prepareProfile();
	driver = await launchFirefox();
	result.baseURL = await installExtension(driver);
	checkpoint(result, "installed", result.baseURL);

	await driver.setContext("chrome");
	const browserHandle = await driver.getWindowHandle();
	result.browserHandle = browserHandle;
	await driver.executeScript(`
    window.SidebarController.show(${JSON.stringify(EXT_COMMAND)});
  `);
	await waitFor(
		driver,
		`return !!window.SidebarController?.currentID;`,
		5000,
	);
	checkpoint(result, "sidebar-opened");

	await driver.setContext("content");
	await driver.switchTo().newWindow("tab");
	await openExtensionPage(driver, `${result.baseURL}sidebar.html`);
	const extensionPageHandle = await driver.getWindowHandle();
	result.checks.created = await driver.executeScript(`
    return (async () => {
      ${stateHelperScript()}
      const tab = await browser.tabs.create({
        url: ${JSON.stringify(TAGGED_TAB_URL)},
        active: false,
      });
      const deadline = Date.now() + 15000;
      let tabNode = null;
      while (Date.now() < deadline) {
        const loaded = await readState();
        if (loaded.ok) {
          const tree = loaded.publicState.state.windows[loaded.publicState.windowKey];
          tabNode =
            Object.values(tree.nodes).find(
              (node) => node.kind === "tab" && node.tabId === tab.id,
            ) ?? null;
          if (tabNode) break;
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      if (!tabNode) {
        return { ok: false, error: "tagged tab never appeared in the tree" };
      }
      const loaded = await readState();
      if (!loaded.ok) return loaded;
      const state = loaded.publicState;
      const created = await browser.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "group:create",
        args: {
          windowKey: state.windowKey,
          title: "Restart Group",
          tabIds: [tabNode.id],
        },
      });
      if (!created?.ok || !created.data) {
        return { ok: false, error: created?.error ?? "group:create failed" };
      }
      const groupId = created.data.groupId;
      const taggedGroup = await browser.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "tag:add",
        args: {
          windowKey: state.windowKey,
          nodeId: groupId,
          tag: "restart-tag",
        },
      });
      if (!taggedGroup?.ok) {
        return {
          ok: false,
          error: taggedGroup?.error ?? "group tag:add failed",
        };
      }
      const taggedTab = await browser.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "tag:add",
        args: {
          windowKey: state.windowKey,
          nodeId: tabNode.id,
          tag: ${JSON.stringify(TAB_TAG)},
        },
      });
      if (!taggedTab?.ok) {
        return { ok: false, error: taggedTab?.error ?? "tab tag:add failed" };
      }
      return {
        ok: true,
        windowKey: state.windowKey,
        groupId,
        tabNodeId: tabNode.id,
        tabId: tabNode.tabId,
        tabUrl: tabNode.url,
        tabTitle: tabNode.title,
      };
    })();
  `);
	assert(
		result.checks.created?.ok,
		`Could not create tagged group and tab: ${JSON.stringify(result.checks.created)}`,
	);
	checkpoint(result, "group-created", result.checks.created);

	// Let the controller's debounced persist timer flush before the reload.
	await driver.sleep(1500);

	await driver.setContext("content");
	const reloadStrategy = await driver.executeScript(`
    setTimeout(() => browser.runtime.reload(), 0);
    return "browser.runtime.reload";
  `);
	assert(
		reloadStrategy === "browser.runtime.reload",
		`Could not schedule extension reload: ${JSON.stringify(reloadStrategy)}`,
	);
	result.reloadStrategy = reloadStrategy;
	checkpoint(result, "extension-reload", result.reloadStrategy);

	result.checks.extensionPageClosed = await waitForPageTeardown(
		driver,
		extensionPageHandle,
	);
	assert(
		result.checks.extensionPageClosed,
		"The extension page stayed alive after runtime.reload, so the reload did not happen",
	);
	checkpoint(
		result,
		"extension-page-closed",
		result.checks.extensionPageClosed,
	);

	await driver.switchTo().window(browserHandle);
	await driver.setContext("chrome");
	await waitFor(
		driver,
		`return !!WebExtensionPolicy.getByID(${JSON.stringify(EXT_ID)});`,
		15000,
	);
	await driver.sleep(1500);

	await driver.setContext("content");
	await driver.switchTo().newWindow("tab");
	await openExtensionPage(driver, `${result.baseURL}sidebar.html`);
	result.checks.reloaded = await waitFor(
		driver,
		`
    return (async () => {
      ${stateHelperScript()}
      const loaded = await readState();
      if (!loaded.ok) return false;
      const state = loaded.publicState;
      const tree = state.state.windows[state.windowKey];
      const groups = Object.values(tree.nodes).filter(
        (node) => node.kind === "group" && node.title === "Restart Group",
      );
      const group = groups[0] ?? null;
      return {
        ok: true,
        windowKey: state.windowKey,
        groupCount: groups.length,
        group: group
          ? {
              id: group.id,
              title: group.title,
              tags: group.tags,
              children: group.children,
            }
          : null,
        nodeCount: Object.keys(tree.nodes).length,
      };
    })();
  `,
	);
	const reloaded = result.checks.reloaded;
	const created = result.checks.created;
	assert(
		reloaded?.ok,
		`Could not read state after extension reload: ${JSON.stringify(reloaded)}`,
	);
	assert(
		reloaded.groupCount === 1,
		`Expected exactly one Restart Group after extension reload, got ${JSON.stringify(reloaded)}`,
	);
	assert(
		reloaded.group.id === created.groupId,
		`Group id changed after extension reload: ${JSON.stringify(reloaded)}`,
	);
	assert(
		reloaded.group.tags.includes("restart-tag"),
		`Group tag did not survive extension reload: ${JSON.stringify(reloaded)}`,
	);
	assert(
		reloaded.group.children.includes(created.tabNodeId),
		`Group tab did not survive extension reload: ${JSON.stringify(reloaded)}`,
	);
	checkpoint(result, "state-restored-after-reload", reloaded);

	// Phase two: stop the entire browser and start it again with session
	// restore. Temporary add-ons are not persisted across a process restart, so
	// the same packaged extension is installed again against the same profile
	// and has to reconcile storage.local with the restored tabs.
	await driver.quit();
	driver = null;
	checkpoint(result, "browser-stopped");

	driver = await launchFirefox({ restoreSession: true });
	result.restartBaseURL = await installExtension(driver);
	checkpoint(result, "reinstalled", result.restartBaseURL);

	await driver.setContext("content");
	await driver.switchTo().newWindow("tab");
	await openExtensionPage(driver, `${result.restartBaseURL}sidebar.html`);
	result.checks.restarted = await waitFor(
		driver,
		`
    return (async () => {
      const windows = await browser.windows.getAll({ windowTypes: ["normal"] });
      const found = [];
      for (const win of windows) {
        const response = await browser.runtime.sendMessage({
          type: "acgrouptree:command",
          command: "state:get",
          args: { windowId: win.id },
        });
        if (!response?.ok || !response.publicState) continue;
        const state = response.publicState;
        const tree = state.state.windows[state.windowKey];
        if (!tree) continue;
        const nodes = Object.values(tree.nodes);
        const groups = nodes.filter(
          (node) => node.kind === "group" && node.title === "Restart Group",
        );
        const taggedTabs = nodes.filter(
          (node) =>
            node.kind === "tab" &&
            Array.isArray(node.tags) &&
            node.tags.includes(${JSON.stringify(TAB_TAG)}),
        );
        if (groups.length === 0 && taggedTabs.length === 0) continue;
        found.push({
          windowId: win.id,
          windowKey: state.windowKey,
          groupCount: groups.length,
          group: groups[0]
            ? {
                id: groups[0].id,
                tags: groups[0].tags,
                children: groups[0].children,
              }
            : null,
          taggedTabs: taggedTabs.map((node) => ({
            id: node.id,
            tabId: node.tabId,
            url: node.url,
            title: node.title,
            tags: node.tags,
          })),
          nodeCount: nodes.length,
        });
      }
      return found.length > 0 ? found : false;
    })();
  `,
		45000,
	);
	const restartWindows = Array.isArray(result.checks.restarted)
		? result.checks.restarted
		: [];
	const restartGroup = restartWindows.find((entry) => entry.group)?.group;
	const taggedTabs = restartWindows.flatMap((entry) => entry.taggedTabs);
	assert(
		restartGroup !== undefined,
		`Restart Group did not survive the browser restart: ${JSON.stringify(result.checks.restarted)}`,
	);
	assert(
		taggedTabs.length === 1,
		`Expected exactly one tab carrying ${TAB_TAG} after restart, got ${JSON.stringify(taggedTabs)}`,
	);
	const restoredTab = taggedTabs[0];
	assert(
		restoredTab.url === TAGGED_TAB_URL,
		`Tag moved to a different tab after restart: ${JSON.stringify({ expected: TAGGED_TAB_URL, restoredTab })}`,
	);
	assert(
		restoredTab.id === created.tabNodeId,
		`Tab node id changed after restart: ${JSON.stringify({ expected: created.tabNodeId, restoredTab })}`,
	);
	assert(
		restartGroup.id === created.groupId,
		`Group id changed after restart: ${JSON.stringify(restartGroup)}`,
	);
	assert(
		restartGroup.tags.includes("restart-tag"),
		`Group tag did not survive the browser restart: ${JSON.stringify(restartGroup)}`,
	);
	assert(
		restartGroup.children.includes(created.tabNodeId),
		`Group tab did not survive the browser restart: ${JSON.stringify(restartGroup)}`,
	);
	result.checks.tabIdChanged = restoredTab.tabId !== created.tabId;
	checkpoint(result, "state-restored-after-restart", {
		group: restartGroup,
		restoredTab,
		beforeTabId: created.tabId,
		afterTabId: restoredTab.tabId,
	});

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
	writeResult("restart-result.json", result);
}
