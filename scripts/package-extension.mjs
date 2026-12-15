#!/usr/bin/env node
/* Create a byte-reproducible extension zip from a target dist directory. */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const version = JSON.parse(
	fs.readFileSync(path.join(ROOT, "package.json"), "utf8"),
).version;
const args = process.argv.slice(2);
let browserTarget = "firefox";
let outputArg = "";
for (let index = 0; index < args.length; index += 1) {
	const arg = args[index];
	if (arg === "--target") {
		browserTarget = args[index + 1] ?? "";
		index += 1;
	} else if (arg.startsWith("--target=")) {
		browserTarget = arg.slice("--target=".length);
	} else if (!outputArg) {
		outputArg = arg;
	}
}
if (browserTarget !== "firefox" && browserTarget !== "chrome") {
	console.error(
		`package-extension: unknown target "${browserTarget}" (use firefox or chrome)`,
	);
	process.exit(1);
}
const sourceDir = path.join(ROOT, "dist", browserTarget);
const target = outputArg
	? path.resolve(outputArg)
	: path.join(
			ROOT,
			"artifacts",
			`ac-grouptree-${browserTarget}-${version}.zip`,
		);

// Fixed 1980-01-01 00:00:00 DOS timestamp and 0644 permissions keep entry
// metadata identical across runs.
const DOS_TIME = 0;
const DOS_DATE = 0x21;
const FILE_MODE = 0o100644;
const DIRECTORY_MODE = 0o40755;
const FLAGS_UTF8 = 0x0800;
const VERSION_NEEDED = 20;
const VERSION_MADE_BY = 0x0314;

const CRC_TABLE = (() => {
	const table = new Uint32Array(256);
	for (let index = 0; index < 256; index += 1) {
		let value = index;
		for (let bit = 0; bit < 8; bit += 1) {
			value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
		}
		table[index] = value >>> 0;
	}
	return table;
})();

function crc32(buffer) {
	let value = 0xffffffff;
	for (const byte of buffer) {
		value = CRC_TABLE[(value ^ byte) & 0xff] ^ (value >>> 8);
	}
	return (value ^ 0xffffffff) >>> 0;
}

function listFiles(dir, prefix = "") {
	const entries = [];
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const name = prefix ? `${prefix}/${entry.name}` : entry.name;
		const fullPath = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			entries.push({ name: `${name}/`, fullPath: null });
			entries.push(...listFiles(fullPath, name));
		} else if (entry.isFile()) {
			entries.push({ name, fullPath });
		}
	}
	return entries;
}

function buildArchive(files) {
	const localParts = [];
	const centralParts = [];
	let offset = 0;

	for (const file of files) {
		const isDirectory = file.fullPath === null;
		const contents = isDirectory
			? Buffer.alloc(0)
			: fs.readFileSync(file.fullPath);
		const name = Buffer.from(file.name, "utf8");
		const deflated = isDirectory
			? Buffer.alloc(0)
			: zlib.deflateRawSync(contents, { level: 9 });
		const useDeflate = deflated.length < contents.length;
		const payload = useDeflate ? deflated : contents;
		const method = useDeflate ? 8 : 0;
		const checksum = crc32(contents);

		const local = Buffer.alloc(30);
		local.writeUInt32LE(0x04034b50, 0);
		local.writeUInt16LE(VERSION_NEEDED, 4);
		local.writeUInt16LE(FLAGS_UTF8, 6);
		local.writeUInt16LE(method, 8);
		local.writeUInt16LE(DOS_TIME, 10);
		local.writeUInt16LE(DOS_DATE, 12);
		local.writeUInt32LE(checksum, 14);
		local.writeUInt32LE(payload.length, 18);
		local.writeUInt32LE(contents.length, 22);
		local.writeUInt16LE(name.length, 26);
		local.writeUInt16LE(0, 28);
		localParts.push(local, name, payload);

		const central = Buffer.alloc(46);
		central.writeUInt32LE(0x02014b50, 0);
		central.writeUInt16LE(VERSION_MADE_BY, 4);
		central.writeUInt16LE(VERSION_NEEDED, 6);
		central.writeUInt16LE(FLAGS_UTF8, 8);
		central.writeUInt16LE(method, 10);
		central.writeUInt16LE(DOS_TIME, 12);
		central.writeUInt16LE(DOS_DATE, 14);
		central.writeUInt32LE(checksum, 16);
		central.writeUInt32LE(payload.length, 20);
		central.writeUInt32LE(contents.length, 24);
		central.writeUInt16LE(name.length, 28);
		central.writeUInt16LE(0, 30);
		central.writeUInt16LE(0, 32);
		central.writeUInt16LE(0, 34);
		central.writeUInt16LE(0, 36);
		central.writeUInt32LE(
			(isDirectory ? DIRECTORY_MODE : FILE_MODE) * 0x10000,
			38,
		);
		central.writeUInt32LE(offset, 42);
		centralParts.push(central, name);

		offset += local.length + name.length + payload.length;
	}

	const centralDirectory = Buffer.concat(centralParts);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0);
	end.writeUInt16LE(0, 4);
	end.writeUInt16LE(0, 6);
	end.writeUInt16LE(files.length, 8);
	end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(centralDirectory.length, 12);
	end.writeUInt32LE(offset, 16);
	end.writeUInt16LE(0, 20);

	return Buffer.concat([...localParts, centralDirectory, end]);
}

if (!fs.existsSync(path.join(sourceDir, "manifest.json"))) {
	console.error(`package-extension: missing build output at ${sourceDir}`);
	process.exit(1);
}
const manifest = JSON.parse(
	fs.readFileSync(path.join(sourceDir, "manifest.json"), "utf8"),
);
if (browserTarget === "chrome") {
	if (manifest.background?.service_worker !== "background.js") {
		console.error(
			"package-extension: Chromium manifest is missing the module service worker",
		);
		process.exit(1);
	}
	if (fs.existsSync(path.join(sourceDir, "background.html"))) {
		console.error(
			"package-extension: Chromium package must not contain background.html",
		);
		process.exit(1);
	}
} else if (manifest.background?.page !== "background.html") {
	console.error(
		"package-extension: Firefox manifest is missing its background page",
	);
	process.exit(1);
}

const files = listFiles(sourceDir).sort((left, right) =>
	left.name < right.name ? -1 : left.name > right.name ? 1 : 0,
);
const archive = buildArchive(files);

fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, archive, { mode: 0o644 });
console.log(`package-extension: wrote ${target}`);
