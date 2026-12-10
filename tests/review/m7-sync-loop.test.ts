import { afterEach, describe, expect, it } from "vitest";
import { ACGroupTreeController } from "@/background/controller";
import { FakeBrowser } from "@/browser/fake/FakeBrowser";
import { isGroup } from "@/core/types";
import type { PublicState } from "@/shared/messages";

interface UpdateCall {
	groupId: number;
	props: { title?: string; color?: string; collapsed?: boolean };
}

async function command(
	controller: ACGroupTreeController,
	name: string,
	args: Record<string, unknown> = {},
) {
	return controller.handleCommand({
		type: "acgrouptree:command",
		command: name,
		args,
	});
}

async function publicState(
	controller: ACGroupTreeController,
): Promise<PublicState> {
	const response = await command(controller, "state:get", { windowId: 1 });
	if (!response.ok || !response.publicState) {
		throw new Error(response.ok ? "missing public state" : response.error);
	}
	return response.publicState;
}

function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

const controllers: ACGroupTreeController[] = [];

afterEach(async () => {
	while (controllers.length > 0) {
		await controllers.pop()?.shutdown();
	}
});

async function fixture() {
	const api = new FakeBrowser();
	api.addWindow({ id: 1, focused: true });
	const nativeGroup = api.addGroup({
		windowId: 1,
		title: "Work",
		color: "blue",
	});
	const tab = api.addTab({ windowId: 1, title: "Docs" });
	api.assignTabToGroup(tab.id, nativeGroup.id);
	const controller = new ACGroupTreeController({
		api,
		refreshDelayMs: 5,
		persistDelayMs: 1000,
	});
	controllers.push(controller);
	await controller.initialize();

	const before = await publicState(controller);
	const group = Object.values(
		before.state.windows[before.windowKey].nodes,
	).find(isGroup);
	if (!group) throw new Error("missing group node");
	const settings = structuredClone(before.state.settings);
	settings.behavior.syncNativeTitles = false;
	const updated = await command(controller, "settings:update", { settings });
	expect(updated.ok).toBe(true);

	const updates: UpdateCall[] = [];
	const originalUpdate = api.tabGroups.update.bind(api.tabGroups);
	api.tabGroups.update = async (groupId, props) => {
		updates.push({ groupId, props });
		return originalUpdate(groupId, props);
	};

	return {
		api,
		controller,
		windowKey: before.windowKey,
		group,
		nativeGroup,
		updates,
	};
}

describe("review M-7 native update loop", () => {
	it("M-7: a rename with title sync off skips the update and does not loop", async () => {
		const { api, controller, windowKey, group, nativeGroup, updates } =
			await fixture();

		const renamed = await command(controller, "group:rename", {
			windowKey,
			groupId: group.id,
			title: "Renamed",
		});
		expect(renamed.ok).toBe(true);

		await controller.flush();
		await wait(80);
		expect(updates).toEqual([]);
		expect((await api.tabGroups.get(nativeGroup.id)).title).toBe("Work");

		const after = await publicState(controller);
		const renamedNode =
			after.state.windows[after.windowKey].nodes[group.id];
		expect(renamedNode?.kind === "group" ? renamedNode.title : "").toBe(
			"Renamed",
		);

		await wait(80);
		expect(updates).toEqual([]);
	});

	it("M-7: a rename with title sync off sends one update for a changed field", async () => {
		const { controller, windowKey, group, updates } = await fixture();

		const renamed = await command(controller, "group:rename", {
			windowKey,
			groupId: group.id,
			title: "Renamed",
		});
		expect(renamed.ok).toBe(true);
		const colored = await command(controller, "group:color", {
			windowKey,
			groupId: group.id,
			color: "green",
		});
		expect(colored.ok).toBe(true);

		await controller.flush();
		await wait(80);
		expect(updates).toEqual([{ groupId: 1, props: { color: "green" } }]);

		await wait(80);
		expect(updates).toHaveLength(1);
	});
});
