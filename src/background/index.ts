import { getBrowserApi } from "@/browser/api";
import { ACGroupTreeController } from "./controller";

const api = getBrowserApi();
const controller = new ACGroupTreeController({ api });

void controller
	.initialize()
	.then(async () => {
		if (!__DEMO_SEED__) return;
		const { runDemoSeedIfEnabled } = await import("./demoSeed");
		return runDemoSeedIfEnabled(api, controller)
			.then((seeded) => {
				if (seeded) {
					console.info("[AC-GroupTree] demo workspace seeded");
				}
			})
			.catch((error) => {
				console.warn("[AC-GroupTree] demo seed failed", error);
			});
	})
	.catch((error) => {
		console.error("[AC-GroupTree] initialization failed", error);
	});

(globalThis as { acgrouptree?: ACGroupTreeController }).acgrouptree =
	controller;
