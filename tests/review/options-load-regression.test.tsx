import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import { mountOptions } from "@/options";
import type { PublicState } from "@/shared/messages";

interface BrowserOptions {
	sendMessage?: (message: unknown) => Promise<unknown>;
	getAll?: () => Promise<unknown[]>;
	getLastFocused?: () => Promise<{ id: number }>;
}

function publicState(): PublicState {
	const state = createInitialState();
	return {
		state,
		windowKey: "w1",
		windowId: 1,
		activeTabId: null,
	};
}

function installBrowser(options: BrowserOptions = {}): void {
	Object.assign(globalThis, {
		browser: {
			runtime: {
				sendMessage:
					options.sendMessage ??
					(async () => ({ ok: true, publicState: publicState() })),
				onMessage: {
					addListener: () => undefined,
					removeListener: () => undefined,
				},
				getURL: (path: string) => `moz-extension://fake/${path}`,
			},
			windows: {
				getLastFocused:
					options.getLastFocused ?? (async () => ({ id: 1 })),
			},
			commands: {
				getAll: options.getAll ?? (async () => []),
				openShortcutSettings: async () => undefined,
				onCommand: {
					addListener: () => undefined,
					removeListener: () => undefined,
				},
			},
			sidebarAction: {
				open: async () => undefined,
			},
		},
	});
}

let disposeOptions: (() => void) | undefined;

afterEach(() => {
	disposeOptions?.();
	disposeOptions = undefined;
});

async function loadOptions(options: BrowserOptions = {}): Promise<void> {
	installBrowser(options);
	document.body.innerHTML = '<div id="root"></div>';
	const root = document.getElementById("root");
	if (!root) throw new Error("missing options root");
	disposeOptions = mountOptions(root);
}

function buttonNamed(name: string): HTMLButtonElement | undefined {
	return Array.from(document.querySelectorAll("button")).find((button) =>
		new RegExp(name, "i").test(button.textContent ?? ""),
	);
}

function alertText(): string {
	return document.querySelector('[role="alert"]')?.textContent ?? "";
}

describe("issue #6 options regressions", () => {
	it("ME-12: ok:false shows an explicit error and retry without the loading fallback", async () => {
		await loadOptions({
			sendMessage: async () => ({
				ok: false,
				error: "settings are unavailable",
			}),
		});

		await vi.waitFor(() =>
			expect(alertText()).toContain("settings are unavailable"),
		);
		expect(document.body.textContent).not.toContain("Loading settings...");
		expect(buttonNamed("Retry")).toBeDefined();
	});

	it("ME-12: ok:true without publicState shows an error", async () => {
		await loadOptions({
			sendMessage: async () => ({ ok: true }),
		});

		await vi.waitFor(() =>
			expect(alertText()).toContain("did not return settings"),
		);
		expect(document.body.textContent).not.toContain("Loading settings...");
		expect(buttonNamed("Retry")).toBeDefined();
	});

	it("ME-12: retry re-sends state:get and renders settings on success", async () => {
		const sent: unknown[] = [];
		let calls = 0;
		await loadOptions({
			sendMessage: async (message) => {
				sent.push(message);
				calls += 1;
				if (calls === 1) {
					return { ok: false, error: "temporary failure" };
				}
				return { ok: true, publicState: publicState() };
			},
		});

		await vi.waitFor(() =>
			expect(alertText()).toContain("temporary failure"),
		);
		const retry = buttonNamed("Retry");
		if (!retry) throw new Error("missing Retry button");
		retry.click();

		await vi.waitFor(() =>
			expect(document.getElementById("setup")).not.toBeNull(),
		);
		expect(alertText()).toBe("");
		expect(document.body.textContent).not.toContain("Loading settings...");
		expect(document.body.textContent).toContain("Native tab groups");
		expect(sent).toHaveLength(2);
		for (const message of sent) {
			expect(message).toMatchObject({
				type: "acgrouptree:command",
				command: "state:get",
				args: { windowId: 1 },
			});
		}
	});

	it("ME-12: a thrown load error shows the error and retry", async () => {
		await loadOptions({
			sendMessage: async () => {
				throw new Error("network down");
			},
		});

		await vi.waitFor(() => expect(alertText()).toContain("network down"));
		expect(document.body.textContent).not.toContain("Loading settings...");
		expect(buttonNamed("Retry")).toBeDefined();
	});

	it("ME-12: a shortcut-list failure does not block settings", async () => {
		await loadOptions({
			sendMessage: async () => ({
				ok: true,
				publicState: publicState(),
			}),
			getAll: async () => {
				throw new Error("shortcuts unavailable");
			},
		});

		await vi.waitFor(() =>
			expect(document.getElementById("setup")).not.toBeNull(),
		);
		expect(alertText()).toBe("");
		expect(document.body.textContent).toContain("Native tab groups");
		expect(document.body.textContent).toContain("Not set");
	});

	it("P-13: keeps Reset defaults and Save disabled after a load failure", async () => {
		await loadOptions({
			sendMessage: async () => ({
				ok: false,
				error: "settings are unavailable",
			}),
		});

		await vi.waitFor(() =>
			expect(alertText()).toContain("settings are unavailable"),
		);
		const reset = buttonNamed("Reset defaults");
		const save = buttonNamed("Save");
		if (!reset || !save) throw new Error("missing header buttons");
		expect(reset.disabled).toBe(true);
		expect(save.disabled).toBe(true);

		reset.click();

		expect(save.disabled).toBe(true);
		expect(document.body.textContent).not.toContain("Defaults restored");
		expect(alertText()).toContain("settings are unavailable");
	});

	it("P-13: enables Reset defaults and Save after settings load", async () => {
		await loadOptions();

		await vi.waitFor(() =>
			expect(document.getElementById("setup")).not.toBeNull(),
		);
		const reset = buttonNamed("Reset defaults");
		const save = buttonNamed("Save");
		if (!reset || !save) throw new Error("missing header buttons");
		expect(reset.disabled).toBe(false);
		expect(save.disabled).toBe(false);
	});
});
