import { describe, expect, it, vi } from "vitest";

describe("issue #6 options regressions", () => {
	it("ME-12: a failed settings load offers a retry instead of loading forever", async () => {
		Object.assign(globalThis, {
			browser: {
				runtime: {
					sendMessage: async () => ({
						ok: false,
						error: "settings are unavailable",
					}),
					onMessage: {
						addListener: () => undefined,
						removeListener: () => undefined,
					},
					getURL: (path: string) => `moz-extension://fake/${path}`,
				},
				windows: {
					getLastFocused: async () => ({ id: 1 }),
				},
				commands: {
					getAll: async () => [],
					openShortcutSettings: async () => undefined,
					onCommand: {
						addListener: () => undefined,
						removeListener: () => undefined,
					},
				},
			},
		});
		document.body.innerHTML = '<div id="root"></div>';
		await import("@/options");

		await vi.waitFor(() => {
			expect(
				document.querySelector('[role="status"]')?.textContent,
			).toContain("settings are unavailable");
		});
		expect(document.body.textContent).toContain("Loading settings...");
		expect(
			Array.from(document.querySelectorAll("button")).some((button) =>
				/retry/i.test(button.textContent ?? ""),
			),
		).toBe(true);
	});
});
