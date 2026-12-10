import { defineConfig } from "vitest/config";
import solid from "vite-plugin-solid";
import { resolve } from "node:path";

export default defineConfig({
	plugins: [solid({ solid: { moduleName: "@/shared/solid-web" } })],
	define: {
		__DEMO_SEED__: "false",
	},
	resolve: {
		alias: {
			"@": resolve(__dirname, "src"),
		},
	},
	test: {
		globals: true,
		environment: "happy-dom",
		include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
		setupFiles: ["tests/setup.ts"],
		coverage: {
			provider: "v8",
			reporter: ["text", "html"],
			include: [
				"src/core/**",
				"src/background/**",
				"src/sidebar/**",
				"src/search/**",
				"src/options/**",
				"src/shared/**",
			],
			exclude: ["src/**/*.d.ts", "src/sidebar/main.tsx"],
			thresholds: {
				lines: 70,
				branches: 65,
				functions: 70,
				statements: 70,
			},
		},
	},
});
