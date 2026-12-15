#!/usr/bin/env node
/*
 * Prepare release assets and notes after `npm run package` and
 * `npm run package:source`. The release workflow calls this script; it can also
 * be run locally to inspect the checksums and generated notes.
 */

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ARTIFACTS = path.join(ROOT, "artifacts");

function fail(message) {
	throw new Error(message);
}

function readJson(relativePath) {
	return JSON.parse(fs.readFileSync(path.join(ROOT, relativePath), "utf8"));
}

function git(args) {
	return execFileSync("git", args, {
		cwd: ROOT,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "ignore"],
	}).trim();
}

function sha256(filePath) {
	return createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function repositorySlug() {
	if (process.env.GITHUB_REPOSITORY) return process.env.GITHUB_REPOSITORY;
	try {
		const remote = git(["remote", "get-url", "origin"]);
		const match = remote.match(/github\.com[:/](.+?)(?:\.git)?$/);
		if (match) return match[1];
	} catch {
		// Fall back to the canonical repository below.
	}
	return "andrijacenic/AC-GroupTree";
}

function previousReleaseTag() {
	try {
		return git(["describe", "--tags", "--abbrev=0", "--match", "v[0-9]*"]);
	} catch {
		return null;
	}
}

function changesSection() {
	const previousTag = previousReleaseTag();
	if (!previousTag) return "## Changes\n\nInitial release.\n";
	const log = git([
		"log",
		"--no-merges",
		"--pretty=format:- %s (%h)",
		`${previousTag}..HEAD`,
	]);
	if (!log) return `## Changes\n\nNo commits since ${previousTag}.\n`;
	return `## Changes\n\n${log}\n`;
}

function main() {
	const pkg = readJson("package.json");
	const lock = readJson("package-lock.json");
	const manifest = readJson("manifests/base.json");
	const firefoxManifest = readJson("dist/firefox/manifest.json");
	const chromeManifest = readJson("dist/chrome/manifest.json");
	const version = pkg.version;
	const versions = {
		"package-lock.json": lock.packages?.[""]?.version,
		"manifests/base.json": manifest.version,
		"dist/firefox/manifest.json": firefoxManifest.version,
		"dist/chrome/manifest.json": chromeManifest.version,
	};

	for (const [file, value] of Object.entries(versions)) {
		if (value !== version) {
			fail(
				`${file} has version ${value}, expected ${version} from package.json`,
			);
		}
	}

	const assets = [
		{
			name: `ac-grouptree-firefox-${version}.zip`,
			path: path.join(ARTIFACTS, `ac-grouptree-firefox-${version}.zip`),
			description: "unsigned Firefox package for AMO submission",
		},
		{
			name: `ac-grouptree-chrome-${version}.zip`,
			path: path.join(ARTIFACTS, `ac-grouptree-chrome-${version}.zip`),
			description: "unsigned Chromium package for Chrome and Edge",
		},
		{
			name: `ac-grouptree-${version}-source.zip`,
			path: path.join(ARTIFACTS, `ac-grouptree-${version}-source.zip`),
			description: "source archive for AMO review",
		},
	];

	for (const asset of assets) {
		if (!fs.existsSync(asset.path) || fs.statSync(asset.path).size === 0) {
			fail(`missing or empty release asset: ${asset.path}`);
		}
		asset.digest = sha256(asset.path);
	}

	const checksumsPath = path.join(ARTIFACTS, "SHA256SUMS.txt");
	const checksums =
		assets.map(({ digest, name }) => `${digest}  ${name}`).join("\n") +
		"\n";
	fs.writeFileSync(checksumsPath, checksums, "utf8");

	const repository = repositorySlug();
	const server = process.env.GITHUB_SERVER_URL ?? "https://github.com";
	const commit = process.env.GITHUB_SHA ?? git(["rev-parse", "HEAD"]);
	const shortCommit = commit.slice(0, 7);
	const commitUrl = `${server}/${repository}/commit/${commit}`;
	const runId = process.env.GITHUB_RUN_ID;
	const runNumber = process.env.GITHUB_RUN_NUMBER;
	const runUrl = runId
		? `${server}/${repository}/actions/runs/${runId}`
		: null;
	const generatedAt = new Date().toISOString();
	const tag = `v${version}`;

	const assetLines = assets
		.map(({ name, description }) => `- \`${name}\` - ${description}`)
		.join("\n");
	const checksumLines = assets
		.map(({ name, digest }) => `- \`${name}\`: \`${digest}\``)
		.join("\n");
	const buildLines = [
		`- Commit: [\`${shortCommit}\`](${commitUrl})`,
		runUrl
			? `- Workflow run: [#${runNumber ?? "run"}](${runUrl})`
			: "- Built locally (no workflow run)",
		`- Generated: ${generatedAt}`,
	].join("\n");

	const notes = [
		`# AC-GroupTree ${tag}`,
		"",
		"Recursive tab groups, tags, and search for Firefox, Chrome, and Edge.",
		"",
		"## Release assets",
		"",
		assetLines,
		"",
		"`SHA256SUMS.txt` contains the same checksums as the list below.",
		"",
		"## SHA-256",
		"",
		checksumLines,
		"",
		"## Build",
		"",
		buildLines,
		"",
		changesSection(),
		"## Install",
		"",
		"Firefox: load `dist/firefox` temporarily from `about:debugging` or install",
		"the signed AMO package once available.",
		"Chrome and Edge: load the unpacked `dist/chrome` build from the browser's",
		"extensions page. These packages are unsigned and intended for development",
		"and review unless a store listing is available.",
		"",
	].join("\n");
	const notesPath = path.join(ARTIFACTS, "release-notes.md");
	fs.writeFileSync(notesPath, notes, "utf8");

	if (process.env.GITHUB_OUTPUT) {
		fs.appendFileSync(
			process.env.GITHUB_OUTPUT,
			[
				`version=${version}`,
				`tag=${tag}`,
				`zip_firefox=${assets[0].path}`,
				`zip_chrome=${assets[1].path}`,
				`source=${assets[2].path}`,
				`notes=${notesPath}`,
				`checksums=${checksumsPath}`,
				`run_url=${runUrl ?? ""}`,
			].join("\n") + "\n",
			"utf8",
		);
	}

	console.log(`release-metadata: prepared ${tag}`);
	console.log(checksums.trimEnd());
	if (runUrl) console.log(`release-metadata: workflow run ${runUrl}`);
}

try {
	main();
} catch (error) {
	console.error(
		`release-metadata: ${error instanceof Error ? error.message : error}`,
	);
	process.exit(1);
}
