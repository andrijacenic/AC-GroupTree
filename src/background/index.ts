import { getBrowserApi } from "@/browser/api";
import { TabNestController } from "./controller";

const api = getBrowserApi();
const controller = new TabNestController({ api });

void controller.initialize().catch((error) => {
  console.error("[TabNest] initialization failed", error);
});

(globalThis as { tabnest?: TabNestController }).tabnest = controller;
