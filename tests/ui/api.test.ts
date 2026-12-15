import { describe, expect, it } from "vitest";
import { CHROMIUM_CAPABILITIES } from "@/browser/api";
import { DEFAULT_SETTINGS } from "@/core/types";
import { createWindowTree } from "@/core/tree";
import type { PublicState } from "@/shared/messages";
import { createApi, isPublicState, type SidebarBrowser } from "@/sidebar/api";

const publicState: PublicState = {
	state: {
		schemaVersion: 1,
		revision: 1,
		windows: { w1: createWindowTree("w1", 7) },
		urlTags: {},
		tagRegistry: {},
		settings: DEFAULT_SETTINGS,
		tombstones: {},
	},
	windowKey: "w1",
	windowId: 7,
	activeTabId: null,
};

class FakeBrowser implements SidebarBrowser {
	sent: unknown[] = [];
	listeners = new Set<(message: unknown) => void>();
	response: unknown = { ok: true, publicState };
	failWith: Error | null = null;
	panel?: SidebarBrowser["panel"];
	capabilities?: SidebarBrowser["capabilities"];

	runtime = {
		sendMessage: async (message: unknown): Promise<unknown> => {
			this.sent.push(message);
			if (this.failWith) throw this.failWith;
			return this.response;
		},
		onMessage: {
			addListener: (listener: (message: unknown) => void): void => {
				this.listeners.add(listener);
			},
			removeListener: (listener: (message: unknown) => void): void => {
				this.listeners.delete(listener);
			},
		},
	};

	windows = {
		getCurrent: async (): Promise<{ id: number }> => ({ id: 7 }),
	};

	emit(message: unknown): void {
		for (const listener of [...this.listeners]) listener(message);
	}
}

describe("sidebar api client", () => {
	it("sends command messages and returns public state", async () => {
		const fake = new FakeBrowser();
		const api = createApi(fake);
		const outcome = await api.send("group:create", { title: "Work" });

		expect(fake.sent).toEqual([
			{
				type: "acgrouptree:command",
				command: "group:create",
				args: { title: "Work" },
			},
		]);
		expect(outcome.ok).toBe(true);
		if (outcome.ok) {
			expect(outcome.publicState).toBe(publicState);
		}
	});

	it("omits args when none are provided", async () => {
		const fake = new FakeBrowser();
		const api = createApi(fake);
		await api.send("state:get");
		expect(fake.sent[0]).toEqual({
			type: "acgrouptree:command",
			command: "state:get",
		});
	});

	it("normalizes failed responses", async () => {
		const fake = new FakeBrowser();
		fake.response = { ok: false, error: "Nope", code: "bad_state" };
		const outcome = await createApi(fake).send("group:delete");
		expect(outcome).toEqual({
			ok: false,
			error: "Nope",
			code: "bad_state",
		});
	});

	it("converts thrown transport errors into outcomes", async () => {
		const fake = new FakeBrowser();
		fake.failWith = new Error("Port closed");
		const outcome = await createApi(fake).send("tab:activate");
		expect(outcome).toEqual({ ok: false, error: "Port closed" });
	});

	it("reports an error without a browser", async () => {
		const api = createApi(null);
		expect(api.available).toBe(false);
		const outcome = await api.send("state:get");
		expect(outcome.ok).toBe(false);
		if (!outcome.ok) {
			expect(outcome.error).toMatch(/supported browser/i);
		}
	});

	it("subscribes only to acgrouptree state broadcasts", () => {
		const fake = new FakeBrowser();
		const api = createApi(fake);
		const received: PublicState[] = [];
		const stop = api.subscribe((state) => received.push(state));

		fake.emit({ type: "acgrouptree:state", publicState });
		fake.emit({ type: "other", publicState });
		fake.emit({ type: "acgrouptree:state", publicState: { bad: true } });

		expect(received).toEqual([publicState]);
		stop();
		expect(fake.listeners.size).toBe(0);
		fake.emit({ type: "acgrouptree:state", publicState });
		expect(received).toHaveLength(1);
	});

	it("reads the current window and requests state for it", async () => {
		const fake = new FakeBrowser();
		const api = createApi(fake);
		expect(await api.currentWindowId()).toBe(7);

		await api.getState(7);
		expect(fake.sent[0]).toEqual({
			type: "acgrouptree:command",
			command: "state:get",
			args: { windowId: 7 },
		});

		await api.getState(null);
		expect(fake.sent[1]).toEqual({
			type: "acgrouptree:command",
			command: "state:get",
			args: {},
		});
	});

	it("recognizes public state shapes", () => {
		expect(isPublicState(publicState)).toBe(true);
		expect(isPublicState(null)).toBe(false);
		expect(isPublicState({ windowKey: "w1" })).toBe(false);
	});

	it("closes the normalized side panel on Chromium", async () => {
		const closed: Array<number | undefined> = [];
		const fake = new FakeBrowser();
		fake.panel = {
			kind: "side-panel",
			open: async () => undefined,
			close: async (windowId?: number) => {
				closed.push(windowId);
			},
		};
		fake.capabilities = CHROMIUM_CAPABILITIES;
		const api = createApi(fake);

		await api.closeSidebar(7);

		expect(api.capabilities.panel).toBe("side-panel");
		expect(closed).toEqual([7]);
	});
});
