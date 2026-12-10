import { afterEach, describe, expect, it, vi } from "vitest";
import { createInitialState } from "@/core/persistence";
import { mountOptions } from "@/options";
import type { PublicState } from "@/shared/messages";

interface SentMessage {
	type: string;
	command: string;
	args?: Record<string, unknown>;
}

function publicState(): PublicState {
	return {
		state: createInitialState(),
		windowKey: "w1",
		windowId: 1,
		activeTabId: null,
	};
}

function installBrowser(
	sendMessage: (message: SentMessage) => Promise<unknown>,
): void {
	Object.assign(globalThis, {
		browser: {
			runtime: {
				sendMessage,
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

async function loadOptions(
	handler: (message: SentMessage) => Promise<unknown> = async () => ({
		ok: true,
		publicState: publicState(),
	}),
): Promise<SentMessage[]> {
	const sent: SentMessage[] = [];
	installBrowser(async (message) => {
		sent.push(message);
		return handler(message);
	});
	document.body.innerHTML = '<div id="root"></div>';
	const root = document.getElementById("root");
	if (!root) throw new Error("missing options root");
	disposeOptions = mountOptions(root);
	await vi.waitFor(() =>
		expect(document.getElementById("setup")).not.toBeNull(),
	);
	return sent;
}

function buttonNamed(name: string): HTMLButtonElement | undefined {
	return Array.from(document.querySelectorAll("button")).find((button) =>
		new RegExp(`^\\s*${name}\\s*$`, "i").test(button.textContent ?? ""),
	);
}

function statusText(): string {
	return document.querySelector('[role="status"]')?.textContent ?? "";
}

function setImportMode(mode: "merge" | "replace"): void {
	const select = document.querySelector("select");
	if (!select) throw new Error("missing import mode select");
	const importSelect = Array.from(document.querySelectorAll("select")).find(
		(element) =>
			element.closest("label")?.textContent?.includes("Import mode"),
	);
	if (!importSelect) throw new Error("missing import mode field");
	importSelect.value = mode;
	importSelect.dispatchEvent(new Event("change", { bubbles: true }));
}

function selectImportFile(text: string): void {
	const input = document.querySelector(
		'input[type="file"]',
	) as HTMLInputElement | null;
	if (!input) throw new Error("missing import file input");
	Object.defineProperty(input, "files", {
		configurable: true,
		value: [{ name: "export.json", text: async () => text }],
	});
}

describe("options data portability controls", () => {
	it("shows export warning and data controls", async () => {
		await loadOptions();
		expect(document.body.textContent).toContain(
			"Export files contain tab URLs and titles",
		);
		expect(buttonNamed("Export data")).toBeDefined();
		expect(buttonNamed("Import data")).toBeDefined();
		expect(buttonNamed("Clear all data")).toBeDefined();
		expect(buttonNamed("List backups")).toBeDefined();
	});

	it("clears data only after the confirmation dialog", async () => {
		const sent = await loadOptions(async (message) =>
			message.command === "state:get"
				? { ok: true, publicState: publicState() }
				: { ok: true },
		);
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
		try {
			buttonNamed("Clear all data")?.click();
			await new Promise((resolve) => setTimeout(resolve, 0));
			expect(confirm).toHaveBeenCalled();
			expect(
				sent.some((message) => message.command === "data:clear"),
			).toBe(false);

			confirm.mockReturnValue(true);
			buttonNamed("Clear all data")?.click();
			await vi.waitFor(() =>
				expect(
					sent.some((message) => message.command === "data:clear"),
				).toBe(true),
			);
			const clear = sent.find(
				(message) => message.command === "data:clear",
			);
			expect(clear?.args).toEqual({ confirm: true });
		} finally {
			confirm.mockRestore();
		}
	});

	it("imports a file in merge mode without confirmation", async () => {
		const sent = await loadOptions(async (message) =>
			message.command === "state:get"
				? { ok: true, publicState: publicState() }
				: { ok: true, data: { mode: "merge", windows: 1 } },
		);
		selectImportFile('{"format":"acgrouptree-export"}');
		buttonNamed("Import data")?.click();

		await vi.waitFor(() =>
			expect(statusText()).toContain("Imported 1 window"),
		);
		const importMessage = sent.find(
			(message) => message.command === "data:import",
		);
		expect(importMessage?.args).toMatchObject({
			data: '{"format":"acgrouptree-export"}',
			mode: "merge",
			confirm: false,
		});
	});

	it("asks for confirmation and sends confirm:true for replace imports", async () => {
		const sent = await loadOptions(async (message) =>
			message.command === "state:get"
				? { ok: true, publicState: publicState() }
				: { ok: true, data: { mode: "replace", windows: 0 } },
		);
		const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
		try {
			setImportMode("replace");
			selectImportFile('{"format":"acgrouptree-export"}');
			buttonNamed("Import data")?.click();

			await vi.waitFor(() =>
				expect(
					sent.some((message) => message.command === "data:import"),
				).toBe(true),
			);
			const importMessage = sent.find(
				(message) => message.command === "data:import",
			);
			expect(confirm).toHaveBeenCalled();
			expect(importMessage?.args).toMatchObject({
				mode: "replace",
				confirm: true,
			});
		} finally {
			confirm.mockRestore();
		}
	});

	it("lists backups returned by the background", async () => {
		await loadOptions(async (message) =>
			message.command === "state:get"
				? { ok: true, publicState: publicState() }
				: {
						ok: true,
						data: {
							backups: [
								{
									key: "acgrouptree.state.v1.autoBackup.1000",
									kind: "automatic",
									timestamp: 1000,
									sizeBytes: 2048,
								},
							],
						},
					},
		);
		buttonNamed("List backups")?.click();
		await vi.waitFor(() =>
			expect(statusText()).toContain("1 local backup"),
		);
		expect(document.body.textContent).toContain("Automatic backup");
		expect(document.body.textContent).toContain("2 KB");
	});
});
