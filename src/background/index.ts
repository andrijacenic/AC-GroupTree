import { getBrowserApi } from "@/browser/api";
import { ACGroupTreeController } from "./controller";
import { seedDemoWorkspace } from "./demoSeed";

const api = getBrowserApi();
const controller = new ACGroupTreeController({ api });

void controller
  .initialize()
  .then(() => {
    if (import.meta.env.VITE_DEMO_SEED !== "1") return;
    return seedDemoWorkspace(api, controller)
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

(globalThis as { acgrouptree?: ACGroupTreeController }).acgrouptree = controller;
