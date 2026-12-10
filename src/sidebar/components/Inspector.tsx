import {
	For,
	Show,
	createEffect,
	createMemo,
	createSignal,
	on,
} from "solid-js";
import type {
	GroupNode,
	NodeId,
	TabNode,
	TagScope,
	TreeNode,
} from "@/core/types";
import { GROUP_COLORS } from "@/core/types";
import { getHostname, tagColor } from "@/core/tags";
import { t } from "@/shared/i18n";
import type { SidebarStore } from "../store";
import {
	CheckIcon,
	ChevronDownIcon,
	ChevronUpIcon,
	CloseIcon,
	FolderMinusIcon,
	FolderPlusIcon,
	LinkIcon,
	NewTabIcon,
	PlayIcon,
	PlusIcon,
	TagIcon,
	TrashIcon,
	UnlinkIcon,
} from "./Icons";

interface InspectorProps {
	store: SidebarStore;
}

export default function Inspector(props: InspectorProps) {
	const store = props.store;
	const node = () => store.selectedNode();
	const [renameDraft, setRenameDraft] = createSignal<{
		groupId: NodeId;
		value: string;
	} | null>(null);
	let lastSelectedId = node()?.id;
	createEffect(() => {
		const id = node()?.id;
		if (id === lastSelectedId) return;
		lastSelectedId = id;
		setRenameDraft(null);
	});

	function tagColorFor(tag: string): string {
		return store.tagRegistry()[tag]?.color ?? tagColor(tag);
	}

	function GroupDetails(props: { group: GroupNode }) {
		let titleInput: HTMLInputElement | undefined;
		let committedTitle: string | null = null;

		function draftFor(group: GroupNode): string {
			const draft = renameDraft();
			return draft?.groupId === group.id ? draft.value : group.title;
		}

		function setInputValue(title: string): void {
			if (titleInput && titleInput.value !== title) {
				titleInput.value = title;
			}
		}

		function syncTitle(title: string): void {
			setRenameDraft({ groupId: props.group.id, value: title });
			setInputValue(title);
		}

		function clearDraft(): void {
			setRenameDraft(null);
			setInputValue(props.group.title);
		}

		function commitDraft(): void {
			const title = (titleInput?.value ?? draftFor(props.group)).trim();
			if (!title) {
				clearDraft();
				return;
			}
			if (title === props.group.title) {
				clearDraft();
				return;
			}
			if (title === committedTitle) {
				syncTitle(title);
				return;
			}
			committedTitle = title;
			store.renameGroup(props.group.id, title);
			syncTitle(title);
		}

		function cancelDraft(): void {
			committedTitle = null;
			clearDraft();
		}

		let lastGroupId = props.group.id;
		createEffect(() => {
			if (props.group.id === lastGroupId) return;
			lastGroupId = props.group.id;
			committedTitle = null;
			clearDraft();
		});

		createEffect(() => {
			const title = props.group.title;
			const draft = renameDraft();
			if (draft?.groupId === props.group.id && draft.value !== title) {
				setInputValue(draft.value);
				return;
			}
			if (draft?.groupId === props.group.id) setRenameDraft(null);
			setInputValue(title);
		});

		createEffect(() => {
			if (store.pendingRenameId() !== props.group.id) return;
			window.setTimeout(() => {
				titleInput?.focus();
				titleInput?.select();
				store.clearPendingRename();
			}, 0);
		});

		return (
			<div class="tn-inspector-section">
				<p class="tn-inspector-path">
					{store.groupPathFor(props.group.id)}
				</p>

				<form
					class="tn-rename-form"
					onSubmit={(event) => {
						event.preventDefault();
						commitDraft();
					}}
				>
					<input
						ref={(element) => {
							titleInput = element;
							element.value = draftFor(props.group);
						}}
						class="tn-input"
						name="title"
						aria-label={t("inspectorGroupName")}
						maxLength={120}
						onInput={(event) => {
							committedTitle = null;
							setRenameDraft({
								groupId: props.group.id,
								value: event.currentTarget.value,
							});
						}}
						onBlur={() => commitDraft()}
						onKeyDown={(event) => {
							if (event.key === "Enter") {
								event.preventDefault();
								event.stopPropagation();
								commitDraft();
								return;
							}
							if (event.key === "Escape") {
								event.preventDefault();
								event.stopPropagation();
								cancelDraft();
							}
						}}
					/>
					<button
						type="submit"
						class="tn-button tn-button-icon"
						aria-label={t("inspectorRenameGroup")}
						title={t("inspectorRenameGroup")}
					>
						<CheckIcon size={14} />
					</button>
				</form>

				<div class="tn-field">
					<span class="tn-field-label">{t("inspectorColor")}</span>
					<div
						class="tn-color-picker"
						role="group"
						aria-label={t("inspectorGroupColor")}
					>
						<For each={GROUP_COLORS}>
							{(color) => (
								<button
									type="button"
									class="tn-color-swatch"
									style={`--tn-swatch:var(--tn-group-${color})`}
									aria-label={t("inspectorSetColor", [color])}
									aria-pressed={props.group.color === color}
									title={t("inspectorSetColor", [color])}
									onClick={() =>
										store.setGroupColor(
											props.group.id,
											color,
										)
									}
								/>
							)}
						</For>
					</div>
				</div>

				<div
					class="tn-action-grid tn-action-grid-primary"
					role="group"
					aria-label={t("inspectorGroupActions")}
				>
					<button
						type="button"
						class="tn-button tn-button-icon"
						aria-label={
							props.group.collapsed
								? t("groupMenuExpand")
								: t("groupMenuCollapse")
						}
						title={
							props.group.collapsed
								? t("groupMenuExpand")
								: t("groupMenuCollapse")
						}
						aria-pressed={props.group.collapsed}
						onClick={() => store.toggleGroup(props.group)}
					>
						{props.group.collapsed ? (
							<ChevronDownIcon size={14} />
						) : (
							<ChevronUpIcon size={14} />
						)}
					</button>
					<button
						type="button"
						class="tn-button tn-button-icon"
						aria-label={t("inspectorNewTabInGroup")}
						title={t("inspectorNewTabInGroup")}
						onClick={() => void store.createTab(props.group.id)}
					>
						<NewTabIcon size={14} />
					</button>
					<button
						type="button"
						class="tn-button tn-button-icon"
						aria-label={t("inspectorNewSubgroup")}
						title={t("inspectorNewSubgroup")}
						onClick={() =>
							void store.createSubgroup(props.group.id)
						}
					>
						<FolderPlusIcon size={14} />
					</button>
					<Show when={props.group.parentId === null}>
						<button
							type="button"
							class="tn-button tn-button-icon"
							aria-label={
								props.group.detached
									? t("inspectorAttachNative")
									: t("inspectorDetachNative")
							}
							title={
								props.group.detached
									? t("inspectorAttachNative")
									: t("inspectorDetachNative")
							}
							aria-pressed={props.group.detached}
							onClick={() =>
								store.toggleGroupDetached(props.group)
							}
						>
							{props.group.detached ? (
								<LinkIcon size={14} />
							) : (
								<UnlinkIcon size={14} />
							)}
						</button>
					</Show>
				</div>

				<Show when={props.group.parentId !== null}>
					<p class="tn-nested-note">{t("inspectorNestedNote")}</p>
				</Show>

				<div
					class="tn-action-grid tn-action-grid-danger"
					role="group"
					aria-label={t("inspectorDeleteGroup")}
				>
					<button
						type="button"
						class="tn-button tn-button-icon"
						aria-label={t("inspectorDeleteKeep")}
						title={t("inspectorDeleteKeep")}
						onClick={() =>
							store.requestDeleteGroup(props.group, false)
						}
					>
						<FolderMinusIcon size={14} />
					</button>
					<button
						type="button"
						class="tn-button tn-button-icon tn-button-danger"
						aria-label={t("inspectorDeleteClose")}
						title={t("inspectorDeleteClose")}
						onClick={() =>
							store.requestDeleteGroup(props.group, true)
						}
					>
						<TrashIcon size={14} />
					</button>
				</div>
			</div>
		);
	}

	function TabDetails(props: { tab: TabNode }) {
		const host = () => getHostname(props.tab.url) || props.tab.url;
		return (
			<div class="tn-inspector-section">
				<p class="tn-inspector-path" title={props.tab.url}>
					{host()}
				</p>
				<div
					class="tn-action-grid tn-action-grid-primary"
					role="group"
					aria-label={t("inspectorTabActions")}
				>
					<button
						type="button"
						class="tn-button tn-button-icon tn-button-primary"
						aria-label={t("inspectorActivateTab")}
						title={t("inspectorActivateTab")}
						onClick={() => store.activateTab(props.tab.tabId)}
					>
						<PlayIcon size={14} />
					</button>
					<Show when={props.tab.parentId}>
						<button
							type="button"
							class="tn-button tn-button-icon"
							aria-label={t("inspectorNewTabInGroup")}
							title={t("inspectorNewTabInGroup")}
							onClick={() =>
								void store.createTab(props.tab.parentId)
							}
						>
							<NewTabIcon size={14} />
						</button>
					</Show>
					<button
						type="button"
						class="tn-button tn-button-icon"
						aria-label={t("inspectorCloseTab")}
						title={t("inspectorCloseTab")}
						onClick={() => store.closeTab(props.tab)}
					>
						<CloseIcon size={14} />
					</button>
				</div>
			</div>
		);
	}

	function TagEditor(props: { node: TreeNode }) {
		const [scope, setScope] = createSignal<TagScope>(
			props.node.kind === "tab"
				? store.settings().tags.defaultTabTagScope
				: "tab",
		);
		const [draft, setDraft] = createSignal("");

		createEffect(
			on(
				() => props.node.id,
				() => {
					setScope(
						props.node.kind === "tab"
							? store.settings().tags.defaultTabTagScope
							: "tab",
					);
					setDraft("");
				},
			),
		);

		const tags = () => {
			const current = props.node;
			if (current.kind === "tab" && scope() === "url") {
				return store.urlTagsFor(current.url);
			}
			return current.tags;
		};

		const suggestions = createMemo(() => {
			const prefix = draft().trim().toLowerCase();
			const existing = new Set(tags());
			return Object.keys(store.tagRegistry())
				.filter(
					(tag) =>
						!existing.has(tag) &&
						(!prefix || tag.toLowerCase().includes(prefix)),
				)
				.sort((a, b) => a.localeCompare(b))
				.slice(0, 8);
		});

		function submitTag(raw: string): void {
			const tag = raw.trim();
			if (!tag) return;
			store.addTag(props.node, tag, scope());
			setDraft("");
		}

		return (
			<div class="tn-tag-editor">
				<div class="tn-tag-editor-head">
					<span class="tn-field-label">
						<TagIcon size={12} /> {t("inspectorTags")}
					</span>
					<Show when={props.node.kind === "tab"}>
						<div
							class="tn-scope-switch"
							role="group"
							aria-label={t("inspectorTagScope")}
						>
							<button
								type="button"
								aria-pressed={scope() === "tab"}
								onClick={() => setScope("tab")}
							>
								{t("inspectorTagScopeTab")}
							</button>
							<button
								type="button"
								aria-pressed={scope() === "url"}
								onClick={() => setScope("url")}
							>
								{t("inspectorTagScopeUrl")}
							</button>
						</div>
					</Show>
				</div>

				<Show when={props.node.kind === "tab"}>
					<p class="tn-scope-hint">
						{scope() === "tab"
							? t("inspectorTagScopeTabHint")
							: t("inspectorTagScopeUrlHint")}
					</p>
				</Show>

				<div class="tn-tag-list" aria-label={t("inspectorCurrentTags")}>
					<For each={tags()}>
						{(tag) => (
							<span
								class="tn-tag-chip tn-tag-chip-removable"
								style={`--tn-tag-color:${tagColorFor(tag)}`}
							>
								{tag}
								<button
									type="button"
									class="tn-tag-remove"
									aria-label={t("inspectorRemoveTagLabel", [
										tag,
									])}
									title={t("inspectorRemoveTagTitle", [tag])}
									onClick={() =>
										store.removeTag(
											props.node,
											tag,
											scope(),
										)
									}
								>
									<CloseIcon size={9} />
								</button>
							</span>
						)}
					</For>
					<Show when={tags().length === 0}>
						<span class="tn-muted">{t("inspectorNoTags")}</span>
					</Show>
				</div>

				<form
					class="tn-tag-form"
					onSubmit={(event) => {
						event.preventDefault();
						submitTag(draft());
					}}
				>
					<input
						class="tn-input"
						value={draft()}
						list="tn-tag-suggestions"
						placeholder={t("inspectorAddTagPlaceholder")}
						aria-label={t("inspectorAddTagLabel")}
						onInput={(event) => setDraft(event.currentTarget.value)}
						onKeyDown={(event) => {
							if (event.key === "Backspace" && draft() === "") {
								const current = tags();
								if (current.length > 0) {
									event.preventDefault();
									store.removeTag(
										props.node,
										current[current.length - 1],
										scope(),
									);
								}
							}
						}}
					/>
					<button
						type="submit"
						class="tn-button tn-button-icon"
						aria-label={t("inspectorAddTagTitle")}
						title={t("inspectorAddTagTitle")}
					>
						<PlusIcon size={14} />
					</button>
				</form>
				<datalist id="tn-tag-suggestions">
					<For each={suggestions()}>
						{(tag) => <option value={tag} />}
					</For>
				</datalist>

				<Show when={suggestions().length > 0}>
					<div
						class="tn-suggestions"
						aria-label={t("inspectorTagSuggestions")}
					>
						<For each={suggestions()}>
							{(tag) => (
								<button
									type="button"
									class="tn-suggestion"
									onClick={() => submitTag(tag)}
								>
									<span
										class="tn-suggestion-dot"
										style={`--tn-tag-color:${tagColorFor(tag)}`}
										aria-hidden="true"
									/>
									{tag}
								</button>
							)}
						</For>
					</div>
				</Show>
			</div>
		);
	}

	return (
		<Show when={node()}>
			<aside
				class="tn-inspector"
				aria-label={t("inspectorSelectionDetails")}
			>
				<div class="tn-inspector-head">
					<span class="tn-inspector-kind">
						{node()?.kind === "group"
							? t("inspectorGroupKind")
							: t("inspectorTabKind")}
					</span>
					<h2 class="tn-inspector-title">
						{node()?.kind === "group"
							? (node() as GroupNode).title
							: (node() as TabNode).title ||
								getHostname((node() as TabNode).url) ||
								t("sidebarUntitledTab")}
					</h2>
					<button
						type="button"
						class="tn-icon-button"
						aria-label={t("inspectorCloseDetails")}
						title={t("inspectorCloseDetails")}
						onClick={() => store.select(null)}
					>
						<CloseIcon size={12} />
					</button>
				</div>

				<Show
					when={node()?.kind === "group"}
					fallback={<TabDetails tab={node() as TabNode} />}
				>
					<GroupDetails group={node() as GroupNode} />
				</Show>

				<Show when={node()}>
					<TagEditor node={node() as TreeNode} />
				</Show>
			</aside>
		</Show>
	);
}
