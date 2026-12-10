import messages from "../../public/_locales/en/messages.json";

interface MessageEntry {
	message: string;
}

interface I18nApi {
	getMessage(name: string, substitutions?: string | string[]): string;
}

const bundle = messages as Record<string, MessageEntry>;

function resolveBrowserI18n(): I18nApi | null {
	const browser = (
		globalThis as {
			browser?: { i18n?: Partial<I18nApi> };
		}
	).browser;
	const i18n = browser?.i18n;
	if (i18n && typeof i18n.getMessage === "function") {
		return i18n as I18nApi;
	}
	return null;
}

function fallback(key: string, substitutions?: string | string[]): string {
	const template = bundle[key]?.message ?? key;
	const values = Array.isArray(substitutions)
		? substitutions
		: substitutions === undefined
			? []
			: [substitutions];
	return template.replace(/\$(\d+)/g, (_match, position: string) => {
		return values[Number(position) - 1] ?? "";
	});
}

export function t(key: string, substitutions?: string | string[]): string {
	const i18n = resolveBrowserI18n();
	if (i18n) {
		const translated = i18n.getMessage(key, substitutions);
		if (translated) return translated;
	}
	return fallback(key, substitutions);
}
