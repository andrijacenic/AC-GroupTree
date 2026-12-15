#!/usr/bin/env node
/* Create the source-review archive from a clean, versioned zip. */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = JSON.parse(
	fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
).version;
const target = process.argv[2]
	? path.resolve(process.argv[2])
	: path.join(ROOT, "artifacts", `ac-grouptree-${version}-source.zip`);

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.rmSync(target, { force: true });

const entries = [
	".github",
	"src",
	"public",
	"manifests",
	"tests",
	"scripts",
	"userChrome",
	"docs",
	"sidebar.html",
	"search.html",
	"options.html",
	"package.json",
	"package-lock.json",
	"tsconfig.json",
	"vite.config.ts",
	"vitest.config.ts",
	".prettierrc.json",
	".prettierignore",
	".env.demo",
	"README.md",
	"LICENSE",
	"SPEC.md",
];

const result = spawnSync(
	"7z",
	["a", "-tzip", "-mx=9", "-y", target, ...entries, "-xr!docs/assets"],
	{ cwd: ROOT, stdio: "inherit" },
);

if (result.error) {
	console.error(`package-source: could not run 7z: ${result.error.message}`);
	process.exit(1);
}
if (result.status !== 0) {
	process.exit(result.status ?? 1);
}
console.log(`package-source: wrote ${target}`);
