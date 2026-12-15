import { defineConfig, type Plugin } from "vite";
import solid from "vite-plugin-solid";
import { resolve } from "node:path";
import fs from "node:fs";

type Target = "firefox" | "chrome";

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeManifests(
	base: Record<string, unknown>,
	overlay: Record<string, unknown>,
): Record<string, unknown> {
	const result: Record<string, unknown> = { ...base };
	for (const [key, value] of Object.entries(overlay)) {
		const existing = result[key];
		result[key] =
			isRecord(existing) && isRecord(value)
				? mergeManifests(existing, value)
				: value;
	}
	return result;
}

function manifestFor(target: Target): string {
	const root = __dirname;
	const base = JSON.parse(
		fs.readFileSync(resolve(root, "manifests/base.json"), "utf8"),
	) as Record<string, unknown>;
	const overlay = JSON.parse(
		fs.readFileSync(resolve(root, `manifests/${target}.json`), "utf8"),
	) as Record<string, unknown>;
	return `${JSON.stringify(mergeManifests(base, overlay), null, "\t")}\n`;
}

function manifestPlugin(target: Target): Plugin {
	return {
		name: "acgrouptree-target-manifest",
		buildStart() {
			this.emitFile({
				type: "asset",
				fileName: "manifest.json",
				source: manifestFor(target),
			});
		},
		closeBundle() {
			if (target === "chrome") {
				fs.rmSync(resolve(__dirname, "dist/chrome/background.html"), {
					force: true,
				});
			}
		},
	};
}

export default defineConfig(({ mode }) => {
	const chromeMode = mode === "chrome" || mode === "chrome-demo";
	const target: Target = chromeMode ? "chrome" : "firefox";
	const demoSeed = mode === "demo" || mode === "chrome-demo";
	return {
		plugins: [
			solid({ solid: { moduleName: "@/shared/solid-web" } }),
			manifestPlugin(target),
		],
		define: {
			__DEMO_SEED__: JSON.stringify(demoSeed),
		},
		resolve: {
			alias: {
				"@": resolve(__dirname, "src"),
			},
		},
		build: {
			outDir: `dist/${target}`,
			emptyOutDir: true,
			modulePreload: false,
			sourcemap: mode === "development",
			rollupOptions: {
				input: {
					sidebar: resolve(__dirname, "sidebar.html"),
					search: resolve(__dirname, "search.html"),
					options: resolve(__dirname, "options.html"),
					background: resolve(__dirname, "src/background/index.ts"),
				},
				output: {
					entryFileNames: "[name].js",
					chunkFileNames: "chunks/[name]-[hash].js",
					assetFileNames: "assets/[name]-[hash][extname]",
				},
			},
		},
	};
});
