import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { knownBug } from "./known-bug";

const tempDirs: string[] = [];
const generatedArchives: string[] = [];

afterEach(() => {
	for (const dir of tempDirs.splice(0)) {
		fs.rmSync(dir, { recursive: true, force: true });
	}
	for (const archive of generatedArchives.splice(0)) {
		fs.rmSync(archive, { force: true });
	}
});

describe("issue #6 harness and release regressions", () => {
	knownBug(
		"TE-6: FakeBrowser tabGroups.move(-1) moves the group to the end",
		async () => {
			const api = new FakeBrowser();
			api.addWindow({ id: 1 });
			const group = api.addGroup({ windowId: 1, title: "Group" });
			const first = api.addTab({ windowId: 1 });
			const second = api.addTab({ windowId: 1 });
			api.assignTabToGroup(first.id, group.id);
			api.assignTabToGroup(second.id, group.id);
			const loose = api.addTab({ windowId: 1 });

			await api.tabGroups.move(group.id, { index: -1 });

			const tabs = await api.tabs.query({ windowId: 1 });
			expect(tabs.map((tab) => tab.id)).toEqual([
				loose.id,
				first.id,
				second.id,
			]);
		},
	);

	knownBug(
		"TE-7: FakeBrowser runtime.sendMessage returns an async sendResponse value",
		async () => {
			const api = new FakeBrowser();
			api.runtime.onMessage.addListener(
				(_message, _sender, sendResponse) => {
					setTimeout(() => sendResponse({ ok: true }), 0);
					return true;
				},
			);

			const response = await api.runtime.sendMessage({ type: "test" });

			expect(response).toEqual({ ok: true });
		},
	);

	knownBug(
		"ME-19: install-userchrome preserves CSS after a legacy block",
		() => {
			const profile = fs.mkdtempSync(
				path.join(process.cwd(), ".tmp-userchrome-"),
			);
			tempDirs.push(profile);
			fs.writeFileSync(path.join(profile, "prefs.js"), "", "utf8");
			fs.mkdirSync(path.join(profile, "chrome"), { recursive: true });
			fs.writeFileSync(
				path.join(profile, "chrome", "userChrome.css"),
				[
					"/* TabNest vertical tab strip */",
					"#tabbrowser-tabs { display: none; }",
					"",
					"/* user custom */",
					":root { --keep-me: 1; }",
					"",
				].join("\n"),
				"utf8",
			);

			const result = spawnSync(
				process.execPath,
				["scripts/install-userchrome.mjs", "--profile", profile],
				{ cwd: process.cwd(), encoding: "utf8" },
			);

			expect(result.status).toBe(0);
			const installed = fs.readFileSync(
				path.join(profile, "chrome", "userChrome.css"),
				"utf8",
			);
			expect(installed).toContain("--keep-me: 1");
		},
	);

	knownBug("ME-18: the source archive contains the root build inputs", () => {
		const version = JSON.parse(
			fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"),
		).version as string;
		const archive = path.join(
			process.cwd(),
			"artifacts",
			`ac-grouptree-${version}-source.zip`,
		);
		generatedArchives.push(archive);

		const packaged = spawnSync(
			process.execPath,
			["scripts/package-source.mjs"],
			{ cwd: process.cwd(), encoding: "utf8" },
		);
		expect(packaged.status).toBe(0);

		const listed = spawnSync("7z", ["l", "-ba", archive], {
			cwd: process.cwd(),
			encoding: "utf8",
		});
		expect(listed.status).toBe(0);
		const listing = listed.stdout;

		expect(listing).toContain("sidebar.html");
		expect(listing).toContain("search.html");
		expect(listing).toContain("options.html");
		expect(listing).toContain("vitest.config.ts");
	});
});
