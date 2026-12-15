import fs from "node:fs";
import path from "node:path";

const DISTS = ["firefox", "chrome"].map((target) =>
	path.resolve("dist", target),
);
const FORBIDDEN = [
	"acgrouptree.demo.seeded.v1",
	"https://app.slack.com/client",
	"https://github.com/trending",
];

function listScripts(dir) {
	const entries = fs.readdirSync(dir, { withFileTypes: true });
	return entries.flatMap((entry) => {
		const full = path.join(dir, entry.name);
		if (entry.isDirectory()) return listScripts(full);
		return entry.isFile() && entry.name.endsWith(".js") ? [full] : [];
	});
}

const leaks = [];
for (const DIST of DISTS) {
	if (!fs.existsSync(DIST)) {
		console.error(
			`${path.relative(process.cwd(), DIST)}/ is missing. Run the production build first.`,
		);
		process.exit(1);
	}
	for (const file of listScripts(DIST)) {
		const source = fs.readFileSync(file, "utf8");
		for (const marker of FORBIDDEN) {
			if (source.includes(marker)) {
				leaks.push({ file: path.relative(DIST, file), marker });
			}
		}
	}
}

if (leaks.length > 0) {
	console.error("The production bundle contains demo seed data:");
	for (const leak of leaks) {
		console.error(`  ${leak.file}: ${leak.marker}`);
	}
	process.exit(1);
}

console.log("Production bundle excludes the demo seed.");
