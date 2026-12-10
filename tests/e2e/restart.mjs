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

// Covers persistence across a real background reload in Firefox: install the
// packaged extension, create a tagged group, reload it with browser.runtime.reload,
// and read the tree back through the restarted background. A full browser process
// restart with session restore, and the event-page onSuspend flush path, still need
// manual verification.

const result = {
	startedAt: new Date().toISOString(),
	firefox: FIREFOX,
	extensionId: EXT_ID,
	checks: {},
	checkpoints: [],
};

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
      const loaded = await readState();
      if (!loaded.ok) return loaded;
      const state = loaded.publicState;
      const tree = state.state.windows[state.windowKey];
      const tabNode = Object.values(tree.nodes).find((node) => node.kind === "tab");
      if (!tabNode) return { ok: false, error: "no tab node to group" };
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
      const tagged = await browser.runtime.sendMessage({
        type: "acgrouptree:command",
        command: "tag:add",
        args: {
          windowKey: state.windowKey,
          nodeId: groupId,
          tag: "restart-tag",
        },
      });
      if (!tagged?.ok) {
        return { ok: false, error: tagged?.error ?? "tag:add failed" };
      }
      return {
        ok: true,
        windowKey: state.windowKey,
        groupId,
        tabNodeId: tabNode.id,
        tabId: tabNode.tabId,
      };
    })();
  `);
	assert(
		result.checks.created?.ok,
		`Could not create tagged nested group: ${JSON.stringify(result.checks.created)}`,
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
	result.checks.restored = await waitFor(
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
	const restored = result.checks.restored;
	const created = result.checks.created;
	assert(
		restored?.ok,
		`Could not read state after reload: ${JSON.stringify(restored)}`,
	);
	assert(
		restored.groupCount === 1,
		`Expected exactly one Restart Group after reload, got ${JSON.stringify(restored)}`,
	);
	assert(
		restored.group.id === created.groupId,
		`Group id changed after reload: ${JSON.stringify(restored)}`,
	);
	assert(
		restored.group.tags.includes("restart-tag"),
		`Group tag did not survive reload: ${JSON.stringify(restored)}`,
	);
	assert(
		restored.group.children.includes(created.tabNodeId),
		`Group tab did not survive reload: ${JSON.stringify(restored)}`,
	);
	checkpoint(result, "state-restored", restored);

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
