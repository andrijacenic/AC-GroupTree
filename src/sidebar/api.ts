import {
	FIREFOX_CAPABILITIES,
	getBrowserApi,
	type BrowserCapabilities,
	type BrowserPanelKind,
} from "@/browser";
import type {
	CommandMessage,
	CommandName,
	PublicState,
} from "@/shared/messages";
import { t } from "@/shared/i18n";

/**
 * The subset of the normalized browser API the panel pages need. Keeping a
 * local structural type makes the API client easy to exercise with a fake in
 * happy-dom tests without pulling in the whole WebExtension type package.
 */
export interface SidebarBrowser {
	runtime: {
		sendMessage(message: unknown): Promise<unknown>;
		onMessage: {
			addListener(listener: (message: unknown) => void): void;
			removeListener(listener: (message: unknown) => void): void;
		};
	};
	windows: {
		getCurrent(): Promise<{ id: number }>;
	};
	panel?: {
		kind: BrowserPanelKind;
		open(windowId?: number): Promise<void>;
		close(windowId?: number): Promise<void>;
	};
	capabilities?: BrowserCapabilities;
	sidebarAction?: {
		open(windowId?: number): Promise<void>;
		close(windowId?: number): Promise<void>;
	};
}

export type CommandOutcome<T = unknown> =
	| { ok: true; data?: T; publicState?: PublicState }
	| { ok: false; error: string; code?: string };

export type StateSubscriber = (publicState: PublicState) => void;

export function isPublicState(value: unknown): value is PublicState {
	if (!value || typeof value !== "object") return false;
	const candidate = value as Partial<PublicState>;
	return (
		typeof candidate.windowKey === "string" &&
		typeof candidate.windowId === "number" &&
		!!candidate.state &&
		typeof candidate.state === "object"
	);
}

function normalizeResponse<T>(raw: unknown): CommandOutcome<T> {
	if (raw && typeof raw === "object") {
		const record = raw as Record<string, unknown>;
		if (record.ok === true) {
			return {
				ok: true,
				data: record.data as T | undefined,
				publicState: isPublicState(record.publicState)
					? record.publicState
					: undefined,
			};
		}
		if (record.ok === false) {
			return {
				ok: false,
				error:
					typeof record.error === "string"
						? record.error
						: t("errorCommandFailed"),
				code: typeof record.code === "string" ? record.code : undefined,
			};
		}
		// Be forgiving of simple handlers that only return public state.
		if (isPublicState(record.publicState)) {
			return { ok: true, publicState: record.publicState };
		}
	}
	return {
		ok: false,
		error: t("errorUnexpectedResponse"),
	};
}

export function resolveBrowser(): SidebarBrowser | null {
	try {
		const candidate = getBrowserApi() as unknown as Partial<SidebarBrowser>;
		if (
			!candidate ||
			!candidate.runtime ||
			typeof candidate.runtime.sendMessage !== "function" ||
			!candidate.runtime.onMessage ||
			!candidate.windows ||
			typeof candidate.windows.getCurrent !== "function"
		) {
			return null;
		}
		return candidate as SidebarBrowser;
	} catch {
		return null;
	}
}

export function createApi(browser: SidebarBrowser | null = resolveBrowser()) {
	const available = browser !== null;
	const capabilities = browser?.capabilities ?? FIREFOX_CAPABILITIES;

	async function send<T = unknown>(
		command: CommandName,
		args?: Record<string, unknown>,
	): Promise<CommandOutcome<T>> {
		if (!browser) {
			return {
				ok: false,
				error: t("errorNoBrowser"),
			};
		}
		const message: CommandMessage = args
			? { type: "acgrouptree:command", command, args }
			: { type: "acgrouptree:command", command };
		try {
			const raw = await browser.runtime.sendMessage(message);
			return normalizeResponse<T>(raw);
		} catch (error) {
			return {
				ok: false,
				error:
					error instanceof Error
						? error.message
						: t("errorBackgroundUnreachable"),
			};
		}
	}

	async function currentWindowId(): Promise<number | null> {
		if (!browser) return null;
		try {
			const current = await browser.windows.getCurrent();
			return typeof current?.id === "number" ? current.id : null;
		} catch {
			return null;
		}
	}

	function closeSidebar(windowId?: number): Promise<void> {
		if (browser?.panel) return browser.panel.close(windowId);
		if (!browser?.sidebarAction) {
			return Promise.reject(new Error(t("errorCloseSidebar")));
		}
		return browser.sidebarAction.close();
	}

	async function getState(
		windowId?: number | null,
	): Promise<CommandOutcome<never>> {
		return send<never>(
			"state:get",
			windowId === null || windowId === undefined ? {} : { windowId },
		);
	}

	function subscribe(subscriber: StateSubscriber): () => void {
		if (!browser) return () => {};
		const listener = (message: unknown): void => {
			if (!message || typeof message !== "object") return;
			const candidate = message as {
				type?: unknown;
				publicState?: unknown;
			};
			if (candidate.type !== "acgrouptree:state") return;
			if (!isPublicState(candidate.publicState)) return;
			subscriber(candidate.publicState);
		};
		browser.runtime.onMessage.addListener(listener);
		return () => {
			browser.runtime.onMessage.removeListener(listener);
		};
	}

	return {
		available,
		capabilities,
		send,
		currentWindowId,
		closeSidebar,
		getState,
		subscribe,
	};
}

export type SidebarApi = ReturnType<typeof createApi>;
