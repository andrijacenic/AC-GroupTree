import { getBrowserApi } from "@/browser";
import { ACGroupTreeController } from "./controller";
import { runDemoSeedIfEnabled } from "./demoSeed";

const api = getBrowserApi();
const controller = new ACGroupTreeController({ api });

void controller
	.initialize()
	.then(async () => {
		if (!__DEMO_SEED__) return;
		return runDemoSeedIfEnabled(api, controller, true)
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
