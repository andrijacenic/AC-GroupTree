#!/usr/bin/env node
/*
 * Install the AC-GroupTree userChrome.css block into a Firefox profile.
 *
 * Usage:
 *   npm run install:userchrome
 *   npm run install:userchrome -- --profile /path/to/profile
 *   npm run install:userchrome -- --native-tabs=show
 *   npm run install:userchrome -- --dry-run
 *
 * The script appends or replaces a marked AC-GroupTree block, backs the file up
 * first, and enables the required preference in user.js. Restart Firefox
 * after it runs.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CSS_SOURCES = {
	hide: path.join(ROOT, "userChrome", "ac-grouptree.css"),
	show: path.join(ROOT, "userChrome", "ac-grouptree-show-native-tabs.css"),
};
const CSS_MARKER = "AC-GroupTree vertical tab strip";
const LEGACY_CSS_MARKER = "TabNest vertical tab strip";
const CSS_START_MARKER = "=== AC-GroupTree vertical tab strip START ===";
const CSS_END_MARKER = "=== AC-GroupTree vertical tab strip END ===";
const PREF_MARKER = "AC-GroupTree vertical tab strip";
const PREF_LINE =
	'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);';

function parseArgs(argv) {
	const result = { dryRun: false, profile: null, nativeTabs: "hide" };
	for (let index = 0; index < argv.length; index += 1) {
		const arg = argv[index];
		if (arg === "--dry-run") {
			result.dryRun = true;
		} else if (arg === "--profile") {
			const value = argv[index + 1];
			if (!value) throw new Error("--profile requires a directory");
			result.profile = path.resolve(value);
			index += 1;
		} else if (
			arg === "--native-tabs" ||
			arg.startsWith("--native-tabs=")
		) {
			const value = arg.startsWith("--native-tabs=")
				? arg.slice("--native-tabs=".length)
				: argv[index + 1];
			if (value !== "hide" && value !== "show") {
				throw new Error("--native-tabs must be hide or show");
			}
			result.nativeTabs = value;
			if (arg === "--native-tabs") index += 1;
		} else if (arg === "--help" || arg === "-h") {
			result.help = true;
		} else {
			throw new Error(`Unknown argument: ${arg}`);
		}
	}
	return result;
}

function parseIni(text) {
	const sections = [];
	let current = null;
	for (const rawLine of text.split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith("#") || line.startsWith(";")) continue;
		if (line.startsWith("[") && line.endsWith("]")) {
			current = { name: line.slice(1, -1), values: {} };
			sections.push(current);
			continue;
		}
		const equals = line.indexOf("=");
		if (equals === -1 || !current) continue;
		current.values[line.slice(0, equals).trim()] = line
			.slice(equals + 1)
			.trim();
	}
	return sections;
}

function findDefaultProfile() {
	const candidates = [
		path.join(os.homedir(), ".mozilla", "firefox"),
		path.join(os.homedir(), ".config", "mozilla", "firefox"),
		path.join(
			os.homedir(),
			".var",
			"app",
			"org.mozilla.firefox",
			".mozilla",
			"firefox",
		),
		path.join(
			os.homedir(),
			"snap",
			"firefox",
			"common",
			".mozilla",
			"firefox",
		),
	];
	const base = candidates.find((candidate) =>
		fs.existsSync(path.join(candidate, "profiles.ini")),
	);
	if (!base) {
		throw new Error(
			`No Firefox profiles.ini found in ${candidates.join(", ")}. Pass --profile.`,
		);
	}
	const iniPath = path.join(base, "profiles.ini");
	const sections = parseIni(fs.readFileSync(iniPath, "utf8"));
	const installDefault = sections
		.filter((section) => section.name.startsWith("Install"))
		.map((section) => section.values.Default)
		.find(Boolean);
	if (installDefault) {
		const candidate = path.resolve(base, installDefault);
		if (fs.existsSync(candidate)) return candidate;
	}
	const profile = sections.find(
		(section) =>
			section.name.startsWith("Profile") &&
			section.values.Default === "1",
	);
	if (profile?.values.Path) {
		const candidate = path.resolve(base, profile.values.Path);
		if (fs.existsSync(candidate)) return candidate;
	}
	throw new Error(
		`Could not find a default Firefox profile under ${base}. Pass --profile.`,
	);
}

function validateProfile(profile) {
	if (!fs.existsSync(profile) || !fs.statSync(profile).isDirectory()) {
		throw new Error(`Profile directory does not exist: ${profile}`);
	}
	if (!fs.existsSync(path.join(profile, "prefs.js"))) {
		throw new Error(
			`Profile does not look like a Firefox profile (missing prefs.js): ${profile}`,
		);
	}
}

function findRuleEnd(text, from) {
	let depth = 0;
	let seen = false;
	for (let index = from; index < text.length; index += 1) {
		if (text.startsWith("/*", index)) {
			const commentEnd = text.indexOf("*/", index + 2);
			if (commentEnd === -1) return text.length;
			index = commentEnd + 1;
			continue;
		}
		const char = text[index];
		if (char === '"') {
			index += 1;
			while (index < text.length) {
				if (text[index] === "\\") {
					index += 1;
				} else if (text[index] === '"') {
					break;
				}
				index += 1;
			}
			continue;
		}
		if (char === "{") {
			depth += 1;
			seen = true;
		} else if (char === "}") {
			depth -= 1;
			if (seen && depth === 0) return index + 1;
		}
	}
	return seen ? text.length : from;
}

function legacyRangeFor(existing, markerIndex) {
	const commentStart = existing.lastIndexOf("/*", markerIndex);
	const from = commentStart === -1 ? markerIndex : commentStart;
	const markerCommentEnd = existing.indexOf("*/", markerIndex);
	if (markerCommentEnd === -1) return null;
	let cursor = markerCommentEnd + 2;
	let end = cursor;
	let foundRule = false;
	while (cursor < existing.length) {
		const gapStart = cursor;
		while (cursor < existing.length && /\s/.test(existing[cursor])) {
			cursor += 1;
		}
		const gap = existing.slice(gapStart, cursor);
		if (cursor >= existing.length) break;
		if (
			foundRule &&
			(/\r?\n[ \t]*\r?\n/.test(gap) || existing.startsWith("/*", cursor))
		) {
			break;
		}
		const ruleEnd = findRuleEnd(existing, cursor);
		if (ruleEnd === cursor) break;
		end = ruleEnd;
		foundRule = true;
		cursor = ruleEnd;
	}
	return { from, to: end };
}

function legacyRanges(existing) {
	const ranges = [];
	for (const marker of [CSS_MARKER, LEGACY_CSS_MARKER]) {
		let searchFrom = 0;
		while (true) {
			const markerIndex = existing.indexOf(marker, searchFrom);
			if (markerIndex === -1) break;
			searchFrom = markerIndex + marker.length;
			const lineStart = existing.lastIndexOf("\n", markerIndex) + 1;
			const lineEnd = existing.indexOf("\n", markerIndex);
			const line = existing.slice(
				lineStart,
				lineEnd === -1 ? undefined : lineEnd,
			);
			if (line.includes("START ===") || line.includes("END ===")) {
				continue;
			}
			const range = legacyRangeFor(existing, markerIndex);
			if (range) ranges.push(range);
		}
	}
	ranges.sort((a, b) => a.from - b.from);
	const merged = [];
	for (const range of ranges) {
		const last = merged[merged.length - 1];
		if (last && range.from <= last.to) {
			last.to = Math.max(last.to, range.to);
		} else {
			merged.push({ ...range });
		}
	}
	return merged;
}

function replaceCssBlock(existing, source) {
	const start = existing.indexOf(CSS_START_MARKER);
	const end = existing.indexOf(CSS_END_MARKER);
	if (start !== -1 && end > start) {
		const commentStart = existing.lastIndexOf("/*", start);
		const commentEnd = existing.indexOf("*/", end);
		const from = commentStart === -1 ? start : commentStart;
		let to =
			commentEnd === -1 ? end + CSS_END_MARKER.length : commentEnd + 2;
		if (existing.startsWith("\r\n", to)) {
			to += 2;
		} else if (existing[to] === "\n") {
			to += 1;
		}
		return `${existing.slice(0, from)}${source}${existing.slice(to)}`;
	}

	// Older installs used the marker without START/END lines, sometimes with
	// unrelated custom CSS before or after the block. Replace only the marked
	// block and any adjacent legacy rules, leaving the rest of the file alone.
	const ranges = legacyRanges(existing);
	if (ranges.length > 0) {
		let next = existing;
		for (let index = ranges.length - 1; index >= 0; index -= 1) {
			const range = ranges[index];
			const replacement = index === 0 ? source : "";
			next = `${next.slice(0, range.from)}${replacement}${next.slice(range.to)}`;
		}
		return next;
	}
	return null;
}

function install(profile, dryRun, nativeTabs) {
	validateProfile(profile);
	const source = fs.readFileSync(CSS_SOURCES[nativeTabs], "utf8");
	const chromeDir = path.join(profile, "chrome");
	const cssPath = path.join(chromeDir, "userChrome.css");
	let cssChanged = false;
	let backupPath = null;
	let replaced = false;

	if (!fs.existsSync(cssPath)) {
		cssChanged = true;
		if (!dryRun) {
			fs.mkdirSync(chromeDir, { recursive: true });
			fs.writeFileSync(cssPath, source, "utf8");
		}
	} else {
		const existing = fs.readFileSync(cssPath, "utf8");
		const next = replaceCssBlock(existing, source);
		if (next === null) {
			cssChanged = true;
			backupPath = `${cssPath}.acgrouptree-backup-${Date.now()}`;
			if (!dryRun) {
				fs.copyFileSync(cssPath, backupPath);
				fs.writeFileSync(
					cssPath,
					`${existing.trimEnd()}\n\n${source}`,
					"utf8",
				);
			}
		} else if (next !== existing) {
			cssChanged = true;
			replaced = true;
			backupPath = `${cssPath}.acgrouptree-backup-${Date.now()}`;
			if (!dryRun) {
				fs.copyFileSync(cssPath, backupPath);
				fs.writeFileSync(cssPath, next, "utf8");
			}
		}
	}

	const userJsPath = path.join(profile, "user.js");
	const existingUserJs = fs.existsSync(userJsPath)
		? fs.readFileSync(userJsPath, "utf8")
		: "";
	const prefChanged =
		!/user_pref\(\s*"toolkit\.legacyUserProfileCustomizations\.stylesheets"\s*,\s*true\s*\)/.test(
			existingUserJs,
		);
	if (prefChanged && !dryRun) {
		const block = `\n// ${PREF_MARKER}\n${PREF_LINE}\n`;
		fs.writeFileSync(
			userJsPath,
			`${existingUserJs.trimEnd()}${existingUserJs ? "\n" : ""}${block}`,
			"utf8",
		);
	}

	return {
		profile,
		cssPath,
		cssChanged,
		backupPath,
		prefChanged,
		replaced,
		nativeTabs,
	};
}

try {
	const args = parseArgs(process.argv.slice(2));
	if (args.help) {
		console.log(
			"Usage: npm run install:userchrome [-- --profile <dir>] [--native-tabs=hide|show] [--dry-run]",
		);
		process.exit(0);
	}
	const profile = args.profile ?? findDefaultProfile();
	const result = install(profile, args.dryRun, args.nativeTabs);
	const prefix = args.dryRun ? "Would install" : "Installed";
	console.log(
		`${prefix} AC-GroupTree tab-bar block (${result.nativeTabs} native tabs) for ${result.profile}`,
	);
	if (!result.cssChanged) {
		console.log("userChrome.css already contains the AC-GroupTree block.");
	} else if (result.replaced) {
		console.log("Replaced the existing AC-GroupTree block.");
	} else if (result.backupPath) {
		console.log(
			`Backed up existing userChrome.css to ${result.backupPath}`,
		);
	}
	if (!result.prefChanged) {
		console.log("user.js already enables userChrome.css.");
	}
	if (args.dryRun) {
		console.log("Dry run only. Re-run without --dry-run to write files.");
	} else {
		console.log("Restart Firefox to apply the userChrome change.");
	}
} catch (error) {
	console.error(error instanceof Error ? error.message : String(error));
	process.exitCode = 1;
}
