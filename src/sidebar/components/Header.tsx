import { Show } from "solid-js";
import { t } from "@/shared/i18n";
import type { SidebarStore } from "../store";
import {
	CloseIcon,
	NewTabIcon,
	PlusIcon,
	SearchIcon,
	SettingsIcon,
	WarningIcon,
} from "./Icons";

const REPOSITORY_URL = "https://github.com/andrijacenic/AC-GroupTree";

interface HeaderProps {
	store: SidebarStore;
}

export default function Header(props: HeaderProps) {
	const store = props.store;

	return (
		<header class="tn-header">
			<div class="tn-header-top">
				<a
					class="tn-brand-link"
					href={REPOSITORY_URL}
					target="_blank"
					rel="noopener noreferrer"
					aria-label={t("sidebarGithubOpen")}
					title={t("sidebarGithubTitle")}
				>
					<img
						class="tn-brand-icon"
						src="/icons/icon.svg"
						alt=""
						aria-hidden="true"
					/>
				</a>
				<button
					type="button"
					class="tn-icon-button tn-search-button"
					aria-label={t("sidebarOpenQuickSearch")}
					title={t("sidebarQuickSearch")}
					onClick={() => store.openQuickSearch()}
				>
					<SearchIcon />
				</button>
				<Show
					when={
						!store.settings().onboarding.setupComplete &&
						(store.capabilities?.userChrome ?? true)
					}
				>
					<button
						type="button"
						class="tn-icon-button tn-setup-warning"
						aria-label={t("sidebarSetupIncomplete")}
						title={t("sidebarSetupIncompleteTitle")}
						onClick={() => store.openOptions()}
					>
						<WarningIcon />
					</button>
				</Show>
				<span class="tn-header-spacer" />
				<button
					type="button"
					class="tn-icon-button tn-new-tab-button"
					aria-label={t("sidebarCreateNewTab")}
					title={t("sidebarNewTab")}
					onClick={() => void store.createTab()}
				>
					<PlusIcon />
				</button>
				<button
					type="button"
					class="tn-icon-button"
					aria-label={t("sidebarCreateNewGroup")}
					title={t("sidebarNewGroup")}
					onClick={() => void store.createGroup()}
				>
					<NewTabIcon />
				</button>
				<button
					type="button"
					class="tn-icon-button"
					aria-label={t("sidebarOpenOptions")}
					title={t("sidebarOptionsTitle")}
					onClick={() => store.openOptions()}
				>
					<SettingsIcon />
				</button>
				<Show when={store.capabilities?.panelClose !== false}>
					<button
						type="button"
						class="tn-icon-button tn-sidebar-close"
						aria-label={
							store.capabilities?.panel === "side-panel"
								? t("sidebarClosePanel")
								: t("sidebarCloseSidebar")
						}
						title={
							store.capabilities?.panel === "side-panel"
								? t("sidebarClosePanel")
								: t("sidebarCloseSidebar")
						}
						onClick={() => store.closeSidebar()}
					>
						<CloseIcon />
					</button>
				</Show>
			</div>
		</header>
	);
}
