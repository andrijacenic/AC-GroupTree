import { getBrowserApi } from "@/browser/api";
import { ACGroupTreeController } from "./controller";

const api = getBrowserApi();
const controller = new ACGroupTreeController({ api });

void controller.initialize().catch((error) => {
  console.error("[AC-GroupTree] initialization failed", error);
});

(globalThis as { acgrouptree?: ACGroupTreeController }).acgrouptree = controller;
