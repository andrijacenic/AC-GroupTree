import { afterEach, describe, expect, it, vi } from "vitest";
import { t } from "@/shared/i18n";

afterEach(() => {
	Reflect.deleteProperty(globalThis, "browser");
});

describe("i18n", () => {
	it("falls back to the English catalog with substitutions", () => {
		expect(t("searchWindowOther", ["a1b2"])).toBe("Window a1b2");
		expect(t("sidebarTabCountMany", ["3"])).toBe("3 tabs");
	});

	it("uses browser.i18n.getMessage when available", () => {
		const getMessage = vi.fn(() => "All Fenster");
		Object.assign(globalThis, {
			browser: { i18n: { getMessage } },
		});
		expect(t("searchScopeAll")).toBe("All Fenster");
		expect(getMessage).toHaveBeenCalledWith("searchScopeAll", undefined);
	});

	it("falls back to the catalog when getMessage returns empty", () => {
		Object.assign(globalThis, {
			browser: { i18n: { getMessage: () => "" } },
		});
		expect(t("searchScopeAll")).toBe("All windows");
	});

	it("returns the key for unknown messages", () => {
		expect(t("missing.message")).toBe("missing.message");
	});
});
