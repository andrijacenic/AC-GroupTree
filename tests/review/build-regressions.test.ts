import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { knownBug } from "./known-bug";

const tempDirs: string[] = [];
const HAS_7Z = spawnSync("7z", ["i"], { stdio: "ignore" }).status === 0;
const LEGACY_BLOCK =
	"/* TabNest vertical tab strip */\n#tabbrowser-tabs { display: none; }\n";

function createUserchromeProfile(css: string): string {
	const profile = fs.mkdtempSync(
		path.join(process.cwd(), ".tmp-userchrome-"),
	);
	tempDirs.push(profile);
	fs.writeFileSync(path.join(profile, "prefs.js"), "", "utf8");
	fs.mkdirSync(path.join(profile, "chrome"), { recursive: true });
	fs.writeFileSync(
		path.join(profile, "chrome", "userChrome.css"),
		css,
		"utf8",
	);
	return profile;
}

function runInstaller(profile: string) {
	return spawnSync(
		process.execPath,
		["scripts/install-userchrome.mjs", "--profile", profile],
		{ cwd: process.cwd(), encoding: "utf8" },
	);
}

function readInstalledCss(profile: string): string {
	return fs.readFileSync(
		path.join(profile, "chrome", "userChrome.css"),
		"utf8",
	);
}

function backupFiles(profile: string): string[] {
	return fs
		.readdirSync(path.join(profile, "chrome"))
		.filter((name) =>
			name.startsWith("userChrome.css.acgrouptree-backup-"),
		);
}

function currentBlockCount(css: string): number {
	return (
		css.match(/=== AC-GroupTree vertical tab strip START ===/g)?.length ?? 0
	);
}

function sourceArchiveEntries(): string[] {
	const version = JSON.parse(
		fs.readFileSync(path.join(process.cwd(), "package.json"), "utf8"),
	).version as string;
	const outputDir = fs.mkdtempSync(
		path.join(os.tmpdir(), "acgrouptree-source-"),
	);
	tempDirs.push(outputDir);
	const archive = path.join(outputDir, `ac-grouptree-${version}-source.zip`);

	const packaged = spawnSync(
		process.execPath,
		["scripts/package-source.mjs", archive],
		{ cwd: process.cwd(), encoding: "utf8" },
	);
	expect(packaged.status).toBe(0);

	const listed = spawnSync("7z", ["l", "-ba", archive], {
		cwd: process.cwd(),
		encoding: "utf8",
	});
	expect(listed.status).toBe(0);
	return listed.stdout.split(/\r?\n/).flatMap((line) => {
		const match = /^\S+\s+\S+\s+\S+\s+\S+\s+\S+\s+(.+)$/.exec(line);
		return match ? [match[1]] : [];
	});
}

afterEach(() => {
	for (const dir of tempDirs.splice(0)) {
		fs.rmSync(dir, { recursive: true, force: true });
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

	it("TE-7: resolves a synchronous sendResponse and passes the message and sender", async () => {
		const api = new FakeBrowser();
		const message = { type: "test", payload: [1, 2] };
		let receivedMessage: unknown;
		let receivedSender: unknown;
		api.runtime.onMessage.addListener((incoming, sender, sendResponse) => {
			receivedMessage = incoming;
			receivedSender = sender;
			sendResponse({ sync: true });
		});

		const response = await api.runtime.sendMessage(message);

		expect(response).toEqual({ sync: true });
		expect(receivedMessage).toEqual(message);
		expect(receivedSender).toEqual({ id: "fake-extension" });
		expect(api.sentMessages).toEqual([message]);
	});

	it("TE-7: resolves undefined when no listener sends a response", async () => {
		const api = new FakeBrowser();
		let calls = 0;
		api.runtime.onMessage.addListener(() => {
			calls += 1;
			return false;
		});
		api.runtime.onMessage.addListener(() => undefined);

		await expect(api.runtime.sendMessage({ type: "test" })).resolves.toBe(
			undefined,
		);
		expect(calls).toBe(1);
	});

	it("TE-7: resolves undefined with no message listeners", async () => {
		const api = new FakeBrowser();
		await expect(api.runtime.sendMessage({ type: "test" })).resolves.toBe(
			undefined,
		);
	});

	it("TE-7: a later listener responds when earlier listeners return false", async () => {
		const api = new FakeBrowser();
		api.runtime.onMessage.addListener(() => false);
		api.runtime.onMessage.addListener((_message, _sender, sendResponse) => {
			sendResponse("second");
			return true;
		});

		await expect(api.runtime.sendMessage({ type: "test" })).resolves.toBe(
			"second",
		);
	});

	it("TE-7: only the first response from multiple listeners wins", async () => {
		const api = new FakeBrowser();
		api.runtime.onMessage.addListener((_message, _sender, sendResponse) => {
			sendResponse("first");
			return true;
		});
		api.runtime.onMessage.addListener((_message, _sender, sendResponse) => {
			sendResponse("second");
			return true;
		});

		await expect(api.runtime.sendMessage({ type: "test" })).resolves.toBe(
			"first",
		);
	});

	it("TE-7: ignores a second sendResponse call", async () => {
		const api = new FakeBrowser();
		api.runtime.onMessage.addListener((_message, _sender, sendResponse) => {
			sendResponse("first");
			sendResponse("second");
		});

		await expect(api.runtime.sendMessage({ type: "test" })).resolves.toBe(
			"first",
		);
	});

	it("TE-7: resolves a response returned as a Promise", async () => {
		const api = new FakeBrowser();
		api.runtime.onMessage.addListener(() =>
			Promise.resolve({ promise: true }),
		);

		await expect(
			api.runtime.sendMessage({ type: "test" }),
		).resolves.toEqual({ promise: true });
	});

	it("TE-7: rejects when a listener throws", async () => {
		const api = new FakeBrowser();
		api.runtime.onMessage.addListener(() => {
			throw new Error("listener failed");
		});

		await expect(api.runtime.sendMessage({ type: "test" })).rejects.toThrow(
			"listener failed",
		);
	});

	it("TE-7: rejects when a listener Promise rejects", async () => {
		const api = new FakeBrowser();
		api.runtime.onMessage.addListener(() =>
			Promise.reject(new Error("async listener failed")),
		);

		await expect(api.runtime.sendMessage({ type: "test" })).rejects.toThrow(
			"async listener failed",
		);
	});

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

	knownBug(
		"ME-19: a legacy block at the start preserves CSS that follows it",
		() => {
			const profile = createUserchromeProfile(
				[
					LEGACY_BLOCK,
					"/* keep after */",
					":root { --keep-after: 1; }",
				].join("\n"),
			);
			const result = runInstaller(profile);

			expect(result.status).toBe(0);
			const installed = readInstalledCss(profile);
			expect(installed).toContain("--keep-after: 1");
			expect(installed).not.toContain(
				"#tabbrowser-tabs { display: none; }",
			);
			expect(currentBlockCount(installed)).toBe(1);
		},
	);

	knownBug(
		"ME-19: a legacy block in the middle preserves CSS on both sides",
		() => {
			const profile = createUserchromeProfile(
				[
					":root { --keep-before: 1; }",
					"",
					LEGACY_BLOCK,
					"/* keep after */",
					":root { --keep-after: 1; }",
				].join("\n"),
			);
			const result = runInstaller(profile);

			expect(result.status).toBe(0);
			const installed = readInstalledCss(profile);
			expect(installed).toContain("--keep-before: 1");
			expect(installed).toContain("--keep-after: 1");
			expect(installed).not.toContain(
				"#tabbrowser-tabs { display: none; }",
			);
		},
	);

	knownBug("ME-19: a legacy block at the end preserves CSS before it", () => {
		const profile = createUserchromeProfile(
			[":root { --keep-before: 1; }", "", LEGACY_BLOCK].join("\n"),
		);
		const result = runInstaller(profile);

		expect(result.status).toBe(0);
		const installed = readInstalledCss(profile);
		expect(installed).toContain("--keep-before: 1");
		expect(installed).not.toContain("#tabbrowser-tabs { display: none; }");
		expect(currentBlockCount(installed)).toBe(1);
	});

	knownBug(
		"ME-19: multiple legacy blocks are replaced without dropping custom CSS",
		() => {
			const profile = createUserchromeProfile(
				[
					LEGACY_BLOCK,
					"/* between blocks */",
					":root { --keep-between: 1; }",
					"",
					LEGACY_BLOCK,
					"/* after blocks */",
					":root { --keep-after: 1; }",
				].join("\n"),
			);
			const result = runInstaller(profile);

			expect(result.status).toBe(0);
			const installed = readInstalledCss(profile);
			expect(installed).toContain("--keep-between: 1");
			expect(installed).toContain("--keep-after: 1");
			expect(installed).not.toContain(
				"#tabbrowser-tabs { display: none; }",
			);
			expect(currentBlockCount(installed)).toBe(1);
		},
	);

	knownBug(
		"ME-19: a file without a legacy marker is appended and backed up",
		() => {
			const original = ":root { --custom: 1; }\n";
			const profile = createUserchromeProfile(original);
			const result = runInstaller(profile);

			expect(result.status).toBe(0);
			const installed = readInstalledCss(profile);
			expect(installed).toContain("--custom: 1");
			expect(currentBlockCount(installed)).toBe(1);
			const backups = backupFiles(profile);
			expect(backups).toHaveLength(1);
			expect(
				fs.readFileSync(
					path.join(profile, "chrome", backups[0]),
					"utf8",
				),
			).toBe(original);
		},
	);

	knownBug(
		"ME-19: a legacy replacement writes a backup of the original CSS",
		() => {
			const original = [
				LEGACY_BLOCK,
				"/* keep after */",
				":root { --keep-after: 1; }",
			].join("\n");
			const profile = createUserchromeProfile(original);
			const result = runInstaller(profile);

			expect(result.status).toBe(0);
			const backups = backupFiles(profile);
			expect(backups).toHaveLength(1);
			expect(
				fs.readFileSync(
					path.join(profile, "chrome", backups[0]),
					"utf8",
				),
			).toBe(original);
		},
	);

	knownBug("ME-19: reinstalling a current block is idempotent", () => {
		const profile = createUserchromeProfile(
			[
				LEGACY_BLOCK,
				"/* keep after */",
				":root { --keep-after: 1; }",
			].join("\n"),
		);
		expect(runInstaller(profile).status).toBe(0);
		const first = readInstalledCss(profile);
		expect(backupFiles(profile)).toHaveLength(1);

		expect(runInstaller(profile).status).toBe(0);
		expect(readInstalledCss(profile)).toBe(first);
		expect(backupFiles(profile)).toHaveLength(1);
	});

	knownBug("ME-19: replacing a current block preserves CSS after it", () => {
		const profile = createUserchromeProfile(
			[
				"/* === AC-GroupTree vertical tab strip START === */",
				":root { --old-block: 1; }",
				"/* === AC-GroupTree vertical tab strip END === */",
				"",
				"/* keep after */",
				":root { --keep-after: 1; }",
			].join("\n"),
		);
		const result = runInstaller(profile);

		expect(result.status).toBe(0);
		const installed = readInstalledCss(profile);
		expect(installed).not.toContain("--old-block: 1");
		expect(installed).toContain("--keep-after: 1");
		expect(currentBlockCount(installed)).toBe(1);
	});

	knownBug.skipIf(
		!HAS_7Z,
		"ME-18: the source archive contains the root build inputs",
		() => {
			const entries = sourceArchiveEntries();

			for (const required of [
				"sidebar.html",
				"search.html",
				"options.html",
				"vitest.config.ts",
			]) {
				expect(entries).toContain(required);
			}
		},
	);

	knownBug.skipIf(
		!HAS_7Z,
		"ME-18: the source archive includes every root build and test config",
		() => {
			const entries = sourceArchiveEntries();

			for (const required of [
				"package.json",
				"package-lock.json",
				"tsconfig.json",
				"vite.config.ts",
				"vitest.config.ts",
				".prettierrc.json",
				".prettierignore",
				"sidebar.html",
				"search.html",
				"options.html",
				".env.demo",
			]) {
				expect(entries).toContain(required);
			}
		},
	);

	knownBug.skipIf(
		!HAS_7Z,
		"ME-18: the source archive keeps sources, tests, docs, and manifests",
		() => {
			const entries = sourceArchiveEntries();

			for (const required of [
				"src/background/index.ts",
				"tests/setup.ts",
				"docs/DEVELOPMENT.md",
				"manifests/base.json",
				"manifests/firefox.json",
				"manifests/chrome.json",
				"public/background.html",
				"scripts/package-source.mjs",
				".github/workflows/release.yml",
				"userChrome/ac-grouptree.css",
				"README.md",
				"LICENSE",
				"SPEC.md",
			]) {
				expect(entries).toContain(required);
			}

			const forbidden = entries.filter(
				(entry) =>
					/(^|\/)(node_modules|dist|artifacts|coverage|\.git)(\/|$)/.test(
						entry,
					) ||
					entry === ".env" ||
					(entry.startsWith(".env.") && entry !== ".env.demo"),
			);
			expect(forbidden).toEqual([]);
		},
	);
});
