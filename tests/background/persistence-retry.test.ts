import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { ACGroupTreeController } from "@/background/controller";
import { isTab } from "@/core/types";
import type { PublicState } from "@/shared/messages";

const STATE_KEY = "acgrouptree.state.v1";

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		const controller = controllers.pop();
		try {
			await controller?.shutdown();
		} catch {
			// A failed persist is expected in these tests.
		}
	}
});

function makeFixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	api.addTab({ windowId: 1, title: "Docs", url: "https://example.com/docs" });
	api.addTab({ windowId: 1, title: "Mail", url: "https://mail.test" });
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 1000,
		persistDelayMs: 1000,
		persistRetryBaseMs: 10,
		persistRetryMaxMs: 40,
	});
	controllers.push(controller);
	return { api, controller };
}

async function publicState(
	controller: ACGroupTreeController,
): Promise<PublicState> {
	const response = await controller.handleCommand({
		type: "acgrouptree:command",
		command: "state:get",
		args: { windowId: 1 },
	});
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

function storedTags(stored: unknown, windowKey: string, nodeId: string) {
	const parsed = JSON.parse(String(stored)) as {
		windows: Record<string, { nodes: Record<string, { tags: string[] }> }>;
	};
	return parsed.windows[windowKey]?.nodes[nodeId]?.tags ?? [];
}

describe("state persistence retry", () => {
	it("retries after a failed write and saves the dirty state", async () => {
		const { api, controller } = makeFixture();
		await controller.initialize();
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});
		const originalSet = api.storage.local.set.bind(api.storage.local);
		let failures = 0;
		api.storage.local.set = async (items) => {
			if (STATE_KEY in items && failures === 0) {
				failures += 1;
				throw new Error("quota exceeded");
			}
			return originalSet(items);
		};
		try {
			const state = controller.getState();
			const windowKey = Object.keys(state.windows)[0];
			if (!windowKey) throw new Error("missing window");
			const tab = Object.values(state.windows[windowKey].nodes).find(
				isTab,
			);
			if (!tab) throw new Error("missing tab");

			const tagged = await controller.handleCommand({
				type: "acgrouptree:command",
				command: "tag:add",
				args: { windowKey, nodeId: tab.id, tag: "urgent" },
			});
			expect(tagged).toMatchObject({
				ok: false,
				error: "quota exceeded",
			});

			await vi.waitFor(async () => {
				const stored = await api.storage.local.get(STATE_KEY);
				expect(
					storedTags(stored[STATE_KEY], windowKey, tab.id),
				).toContain("urgent");
			});
			expect(failures).toBe(1);
			expect(
				(await publicState(controller)).persistenceWarning ?? null,
			).toBe(null);
		} finally {
			api.storage.local.set = originalSet;
			errorSpy.mockRestore();
		}
	});

	it("keeps retrying while writes fail, warns, then clears on recovery", async () => {
		const { api, controller } = makeFixture();
		await controller.initialize();
		const errorSpy = vi
			.spyOn(console, "error")
			.mockImplementation(() => {});
		const originalSet = api.storage.local.set.bind(api.storage.local);
		let failing = true;
		api.storage.local.set = async (items) => {
			if (STATE_KEY in items && failing) {
				throw new Error("quota exceeded");
			}
			return originalSet(items);
		};
		const unhandled: unknown[] = [];
		const onUnhandled = (reason: unknown): void => {
			unhandled.push(reason);
		};
		process.on("unhandledRejection", onUnhandled);
		try {
			const state = controller.getState();
			const windowKey = Object.keys(state.windows)[0];
			if (!windowKey) throw new Error("missing window");
			const tab = Object.values(state.windows[windowKey].nodes).find(
				isTab,
			);
			if (!tab) throw new Error("missing tab");

			const tagged = await controller.handleCommand({
				type: "acgrouptree:command",
				command: "tag:add",
				args: { windowKey, nodeId: tab.id, tag: "urgent" },
			});
			expect(tagged).toMatchObject({
				ok: false,
				error: "quota exceeded",
			});

			await expect(controller.flush()).rejects.toThrow("quota exceeded");

			await vi.waitFor(
				async () => {
					const warning = (await publicState(controller))
						.persistenceWarning;
					expect(warning).toContain("not being saved");
				},
				{ timeout: 1000 },
			);

			// The state stays available in memory while writes keep failing.
			expect(
				storedTags(
					await api.storage.local
						.get(STATE_KEY)
						.then((stored) => stored[STATE_KEY]),
					windowKey,
					tab.id,
				),
			).toEqual([]);
			expect(
				Object.values(
					controller.getState().windows[windowKey].nodes,
				).some((node) => isTab(node) && node.tags.includes("urgent")),
			).toBe(true);

			failing = false;
			await controller.flush();

			await vi.waitFor(async () => {
				const stored = await api.storage.local.get(STATE_KEY);
				expect(
					storedTags(stored[STATE_KEY], windowKey, tab.id),
				).toContain("urgent");
			});
			expect(
				(await publicState(controller)).persistenceWarning ?? null,
			).toBeNull();
			expect(unhandled).toHaveLength(0);
		} finally {
			failing = false;
			process.off("unhandledRejection", onUnhandled);
			api.storage.local.set = originalSet;
			errorSpy.mockRestore();
		}
	});
});
