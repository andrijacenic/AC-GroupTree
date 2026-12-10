import type { Settings } from "@/core/types";

export type AppearanceTheme = Settings["appearance"]["theme"];

const THEME_CLASSES = [
	"tn-theme-auto",
	"tn-theme-light",
	"tn-theme-dark",
] as const;

export function applyDocumentTheme(theme: AppearanceTheme): void {
	const root = document.documentElement;
	for (const name of THEME_CLASSES) root.classList.remove(name);
	root.classList.add(`tn-theme-${theme}`);
}

export function clearDocumentTheme(): void {
	const root = document.documentElement;
	for (const name of THEME_CLASSES) root.classList.remove(name);
}
