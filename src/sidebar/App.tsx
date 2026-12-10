import { Show, createEffect, onCleanup, onMount } from "solid-js";
import { createApi } from "./api";
import { createSidebarStore } from "./store";
import Header from "./components/Header";
import TreeView from "./components/TreeView";
import Inspector from "./components/Inspector";
import { CloseIcon, InfoIcon } from "./components/Icons";
import { applyDocumentTheme, clearDocumentTheme } from "./theme";
import { t } from "@/shared/i18n";

export default function App() {
	const store = createSidebarStore(createApi());
	let appElement: HTMLDivElement | undefined;
	let stopListening = () => {};

	onMount(() => {
		stopListening = store.start();
		appElement?.focus();
	});
	onCleanup(() => stopListening());
	createEffect(() => applyDocumentTheme(store.settings().appearance.theme));
	onCleanup(clearDocumentTheme);

	createEffect(() => {
		const target = store.scrollTarget();
		if (!target) return;
		window.setTimeout(() => {
			const element = document.getElementById(`tn-node-${target.nodeId}`);
			element?.scrollIntoView({ block: "nearest" });
			if (target.focus) {
				element?.focus({ preventScroll: true });
			}
			store.clearScrollTarget();
		}, 0);
	});

	function isInteractiveTarget(target: EventTarget | null): boolean {
		if (!(target instanceof HTMLElement)) return false;
		return (
			target.tagName === "INPUT" ||
			target.tagName === "TEXTAREA" ||
			target.tagName === "SELECT" ||
			target.tagName === "BUTTON" ||
			target.tagName === "A" ||
			target.isContentEditable
		);
	}

	function handleKeyDown(event: KeyboardEvent): void {
		const interactiveTarget = isInteractiveTarget(event.target);
		if (interactiveTarget) return;
		if (event.key === "Escape") {
			store.select(null);
			return;
		}
		const edgeKey = event.key === "Home" || event.key === "End";
		if (
			edgeKey &&
			(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
		) {
			return;
		}
		if (event.key === "ArrowDown") {
			event.preventDefault();
			store.selectRelative(1);
			return;
		}
		if (event.key === "ArrowUp") {
			event.preventDefault();
			store.selectRelative(-1);
			return;
		}
		if (event.key === "Home") {
			event.preventDefault();
			store.selectEdge("first");
			return;
		}
		if (event.key === "End") {
			event.preventDefault();
			store.selectEdge("last");
			return;
		}
		if (event.key === "Enter") {
			const selected = store.selectedNode();
			if (!selected) return;
			event.preventDefault();
			if (selected.kind === "tab") {
				store.activateTab(selected.tabId);
			} else {
				store.toggleGroup(selected);
			}
		}
	}

	function labelStyle(): "pill" | "dot" | "folder" {
		const appearance = store.settings().appearance;
		return appearance.mode === "custom"
			? appearance.groupLabelStyle
			: "pill";
	}

	return (
		<div
			ref={(element) => {
				appElement = element;
			}}
			class="tn-app"
			classList={{
				"tn-tabstrip": store.settings().appearance.tabStripMode,
				"tn-mode-nova": store.settings().appearance.mode === "nova",
				"tn-mode-classic":
					store.settings().appearance.mode === "classic",
				"tn-mode-custom": store.settings().appearance.mode === "custom",
				"tn-label-pill": labelStyle() === "pill",
				"tn-label-dot": labelStyle() === "dot",
				"tn-label-folder": labelStyle() === "folder",
				"tn-density-compact":
					store.settings().appearance.mode === "custom" &&
					store.settings().appearance.density === "compact",
				"tn-density-spacious":
					store.settings().appearance.mode === "custom" &&
					store.settings().appearance.density === "spacious",
			}}
			tabIndex={-1}
			onKeyDown={(event) => handleKeyDown(event)}
		>
			<Header store={store} />

			<Show when={store.error()}>
				<div class="tn-toast" role="alert">
					<span class="tn-toast-message">{store.error()}</span>
					<button
						type="button"
						class="tn-icon-button"
						aria-label={t("sidebarDismissError")}
						title={t("sidebarDismiss")}
						onClick={() => store.dismissError()}
					>
						<CloseIcon size={12} />
					</button>
				</div>
			</Show>

			<Show when={store.persistenceWarning()}>
				<div class="tn-toast" role="alert">
					<span class="tn-toast-message">
						{store.persistenceWarning()}
					</span>
				</div>
			</Show>

			<main class="tn-main">
				<Show
					when={store.tree()}
					fallback={
						<div class="tn-loading" role="status">
							{store.loading()
								? t("sidebarConnecting")
								: t("sidebarNoWindowState")}
						</div>
					}
				>
					<TreeView store={store} />
				</Show>
			</main>

			<Show
				when={
					!store.settings().appearance.tabStripMode ||
					store.detailsOpen()
				}
			>
				<Inspector store={store} />
			</Show>

			<footer class="tn-status-bar">
				<span class="tn-status-counts">
					{store.stats().tabs === 1
						? t("sidebarTabCountOne")
						: t("sidebarTabCountMany", [
								String(store.stats().tabs),
							])}
					<span aria-hidden="true"> · </span>
					{store.stats().groups === 1
						? t("sidebarGroupCountOne")
						: t("sidebarGroupCountMany", [
								String(store.stats().groups),
							])}
				</span>
				<span class="tn-spacer" />
				<Show when={store.settings().appearance.tabStripMode}>
					<button
						type="button"
						class="tn-icon-button"
						aria-label={t("sidebarToggleDetails")}
						aria-pressed={store.detailsOpen()}
						title={t("sidebarDetails")}
						onClick={() => store.toggleDetails()}
					>
						<InfoIcon size={13} />
					</button>
				</Show>
			</footer>
		</div>
	);
}
