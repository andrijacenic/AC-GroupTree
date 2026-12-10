import { defineConfig } from "vite";
import solid from "vite-plugin-solid";
import { resolve } from "node:path";

export default defineConfig(({ mode }) => ({
	plugins: [solid({ solid: { moduleName: "@/shared/solid-web" } })],
	define: {
		__DEMO_SEED__: JSON.stringify(mode === "demo"),
	},
	resolve: {
		alias: {
			"@": resolve(__dirname, "src"),
		},
	},
	build: {
		outDir: "dist",
		emptyOutDir: true,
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
}));
