import {
	For,
	Show,
	createEffect,
	createMemo,
	createSignal,
	onMount,
} from "solid-js";
import { Portal } from "solid-js/web";
import type { GroupNode, TabNode } from "@/core/types";
import { isGroup } from "@/core/types";
import { t } from "@/shared/i18n";
import type { SidebarStore } from "../store";
import { SearchIcon } from "./Icons";

interface GroupPickerProps {
	store: SidebarStore;
	tab: TabNode;
	onClose: () => void;
}

interface GroupChoice {
	group: GroupNode;
	path: string;
	count: number;
}

export default function GroupPicker(props: GroupPickerProps) {
	const [query, setQuery] = createSignal("");
	const [activeIndex, setActiveIndex] = createSignal(0);
	const nodeId = props.tab.id;
	let searchInput: HTMLInputElement | undefined;
	let dialog: HTMLDivElement | undefined;

	const choices = createMemo<GroupChoice[]>(() => {
		const tree = props.store.tree();
		if (!tree) return [];
		return Object.values(tree.nodes)
			.filter((node): node is GroupNode => isGroup(node))
			.filter((group) => group.id !== props.tab.parentId)
			.map((group) => ({
				group,
				path: props.store.groupPathFor(group.id),
				count: props.store.descendantTabCount(group.id),
			}))
			.sort((left, right) => left.path.localeCompare(right.path));
	});

	const filtered = createMemo(() => {
		const needle = query().trim().toLowerCase();
		if (!needle) return choices();
		return choices().filter(
			(choice) =>
				choice.group.title.toLowerCase().includes(needle) ||
				choice.path.toLowerCase().includes(needle),
		);
	});

	createEffect(() => {
		query();
		setActiveIndex(0);
	});

	onMount(() => {
		searchInput?.focus();
	});

	function choose(index: number): void {
		const choice = filtered()[index];
		if (!choice) return;
		const tab = props.tab;
		close();
		void props.store.moveTabToGroup(tab, choice.group.id);
	}

	function close(): void {
		props.onClose();
		document.getElementById(`tn-node-${nodeId}`)?.focus();
	}

	function focusableElements(): HTMLElement[] {
		if (!dialog) return [];
		return [
			...dialog.querySelectorAll<HTMLElement>(
				'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
			),
		].filter(
			(element) =>
				!element.hidden &&
				!element.closest("[hidden]") &&
				element.getAttribute("aria-hidden") !== "true",
		);
	}

	function focusedOptionIndex(): number | null {
		const active = document.activeElement;
		if (!dialog || !(active instanceof HTMLElement)) return null;
		if (!dialog.contains(active)) return null;
		const options = [
			...dialog.querySelectorAll<HTMLElement>(".tn-picker-group"),
		];
		const index = options.indexOf(active);
		return index === -1 ? null : index;
	}

	function handleKeyDown(event: KeyboardEvent): void {
		if (event.key === "Escape") {
			event.preventDefault();
			close();
			return;
		}
		if (event.key === "Tab") {
			const elements = focusableElements();
			if (elements.length === 0) return;
			const first = elements[0];
			const last = elements[elements.length - 1];
			const active = document.activeElement;
			const index =
				active instanceof HTMLElement ? elements.indexOf(active) : -1;
			if (event.shiftKey) {
				if (index <= 0) {
					event.preventDefault();
					last?.focus();
				}
				return;
			}
			if (index === -1 || index === elements.length - 1) {
				event.preventDefault();
				first?.focus();
			}
			return;
		}
		if (event.key === "ArrowDown") {
			event.preventDefault();
			setActiveIndex((index) =>
				Math.min(index + 1, Math.max(0, filtered().length - 1)),
			);
			return;
		}
		if (event.key === "ArrowUp") {
			event.preventDefault();
			setActiveIndex((index) => Math.max(0, index - 1));
			return;
		}
		if (event.key === "Enter") {
			event.preventDefault();
			choose(focusedOptionIndex() ?? activeIndex());
		}
	}

	return (
		<Portal>
			<div
				class="tn-picker-backdrop"
				onClick={close}
				onContextMenu={(event) => {
					event.preventDefault();
					close();
				}}
			/>
			<div
				ref={(element) => {
					dialog = element;
				}}
				class="tn-group-picker"
				role="dialog"
				aria-modal="true"
				aria-label={t("pickerAddTabToGroup")}
				onKeyDown={handleKeyDown}
			>
				<div class="tn-picker-head">
					<span class="tn-picker-title">{t("pickerTitle")}</span>
					<span class="tn-picker-subtitle">
						{props.tab.title || t("sidebarUntitledTab")}
					</span>
				</div>

				<div class="tn-picker-search">
					<span class="tn-search-icon" aria-hidden="true">
						<SearchIcon size={13} />
					</span>
					<input
						ref={(element) => {
							searchInput = element;
						}}
						type="search"
						value={query()}
						placeholder={t("pickerFindPlaceholder")}
						aria-label={t("pickerFindLabel")}
						onInput={(event) => setQuery(event.currentTarget.value)}
					/>
				</div>

				<div
					class="tn-picker-list"
					role="listbox"
					aria-label={t("pickerGroups")}
				>
					<Show
						when={filtered().length > 0}
						fallback={
							<p class="tn-picker-empty">
								{choices().length === 0
									? t("pickerNoOtherGroups")
									: t("pickerNoMatch")}
							</p>
						}
					>
						<For each={filtered()}>
							{(choice, index) => (
								<button
									type="button"
									class="tn-picker-group"
									classList={{
										"tn-active": activeIndex() === index(),
									}}
									style={`--tn-row-color:var(--tn-group-${choice.group.color})`}
									role="option"
									aria-selected={activeIndex() === index()}
									onFocus={() => setActiveIndex(index())}
									onMouseEnter={() => setActiveIndex(index())}
									onClick={() => choose(index())}
								>
									<span
										class="tn-group-dot"
										aria-hidden="true"
									/>
									<span class="tn-picker-group-body">
										<span class="tn-picker-group-title">
											{choice.group.title}
										</span>
										<span class="tn-picker-group-path">
											{choice.path}
										</span>
									</span>
									<span class="tn-count">{choice.count}</span>
								</button>
							)}
						</For>
					</Show>
				</div>
			</div>
		</Portal>
	);
}
