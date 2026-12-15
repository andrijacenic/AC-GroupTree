#!/usr/bin/env node
/* Build and package twice, then compare the archive hashes. */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const tempDirs = [];

function run(command, args) {
	const result = spawnSync(command, args, {
		cwd: ROOT,
		encoding: "utf8",
		stdio: ["ignore", "inherit", "inherit"],
	});
	if (result.status !== 0) {
		throw new Error(`${command} ${args.join(" ")} failed`);
	}
}

function sha256(file) {
	return createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

try {
	for (const target of ["firefox", "chrome"]) {
		const hashes = [];
		for (let attempt = 1; attempt <= 2; attempt += 1) {
			const outputDir = fs.mkdtempSync(
				path.join(
					os.tmpdir(),
					`acgrouptree-${target}-repro-${attempt}-`,
				),
			);
			tempDirs.push(outputDir);
			run(npm, ["run", `build:${target}`]);
			const archive = path.join(outputDir, "package.zip");
			run(process.execPath, [
				"scripts/package-extension.mjs",
				"--target",
				target,
				archive,
			]);
			const digest = sha256(archive);
			hashes.push(digest);
			console.log(
				`package-repro-check: ${target} build ${attempt} sha256 ${digest}`,
			);
			if (attempt === 1) {
				await new Promise((resolve) => setTimeout(resolve, 1100));
			}
		}

		if (hashes[0] !== hashes[1]) {
			throw new Error(
				`package-repro-check: ${target} hashes differ; packaging is not reproducible`,
			);
		}
		console.log(`package-repro-check: ${target} hashes match`);
	}
} finally {
	for (const dir of tempDirs) {
		fs.rmSync(dir, { recursive: true, force: true });
	}
}
