import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = process.cwd();

function readJson(relativePath: string): Record<string, any> {
	return JSON.parse(
		fs.readFileSync(path.join(ROOT, relativePath), "utf8"),
	) as Record<string, any>;
}

describe("target manifests", () => {
	const base = readJson("manifests/base.json");
	const firefox = readJson("manifests/firefox.json");
	const chrome = readJson("manifests/chrome.json");
	const pkg = readJson("package.json");

	it("keeps target manifests aligned with the package version", () => {
		expect(base.version).toBe(pkg.version);
	});

	it("keeps Firefox sidebar, background page, and sessions permissions", () => {
		expect(firefox.sidebar_action.default_panel).toBe("sidebar.html");
		expect(firefox.background).toEqual({ page: "background.html" });
		expect(firefox.permissions).toContain("sessions");
		expect(firefox.permissions).not.toContain("sidePanel");
		expect(firefox.commands).toHaveProperty("_execute_sidebar_action");
		expect(firefox.browser_specific_settings.gecko.strict_min_version).toBe(
			"161.0",
		);
	});

	it("keeps Chromium side panel, module worker, and target permissions", () => {
		expect(chrome.side_panel).toEqual({ default_path: "sidebar.html" });
		expect(chrome.background).toEqual({
			service_worker: "background.js",
			type: "module",
		});
		expect(chrome.permissions).toContain("sidePanel");
		expect(chrome.permissions).not.toContain("sessions");
		expect(chrome.commands).toHaveProperty("open-panel");
		expect(chrome.commands).not.toHaveProperty("_execute_sidebar_action");
		expect(chrome.commands["search-tabs"].suggested_key).toEqual({
			default: "Ctrl+Shift+F",
			mac: "Command+Shift+F",
		});
		expect(chrome.minimum_chrome_version).toBe("116");
		expect(chrome).not.toHaveProperty("sidebar_action");
	});

	it("keeps shared base keys out of target overlays", () => {
		expect(base).not.toHaveProperty("permissions");
		expect(base).not.toHaveProperty("background");
		expect(base).not.toHaveProperty("sidebar_action");
		expect(base).not.toHaveProperty("side_panel");
		expect(base.commands).toHaveProperty("search-tabs");
	});
});
