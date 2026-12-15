import { createSignal, onMount, Show } from "solid-js";
import { render } from "solid-js/web";
import {
	getApiCapabilities,
	getApiPanel,
	getBrowserApi,
	type BrowserCommand,
} from "@/browser";
import { normalizeSettings } from "@/core/settings";
import { DEFAULT_SETTINGS, type Settings } from "@/core/types";
import { clearSearchHistory } from "@/search/history";
import type {
	CommandResponse,
	DataBackupInfo,
	DataBackupsResult,
	DataExportResult,
	DataImportMode,
	DataImportResult,
} from "@/shared/messages";
import { WarningIcon } from "@/sidebar/components/Icons";
import { t } from "@/shared/i18n";
import hideNativeTabsCss from "../../userChrome/ac-grouptree.css?raw";
import showNativeTabsCss from "../../userChrome/ac-grouptree-show-native-tabs.css?raw";
import "./styles.css";

const SETUP_GUIDE_URL =
	"https://github.com/andrijacenic/AC-GroupTree/blob/main/docs/INSTALL.md#set-up-the-full-tab-strip";
const USER_CHROME_PREF =
	'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);';

function cloneDefaults(): Settings {
	return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings;
}

type LoadState = "loading" | "ready" | "error";

function OptionsApp() {
	const api = getBrowserApi();
	const capabilities = getApiCapabilities(api);
	const panelControl = getApiPanel(api);
	async function sendCommand(
		command: string,
		args: Record<string, unknown> = {},
	): Promise<CommandResponse> {
		return (await api.runtime.sendMessage({
			type: "acgrouptree:command",
			command,
			args,
		})) as CommandResponse;
	}
	const [settings, setSettings] = createSignal<Settings | null>(null);
	const [loadState, setLoadState] = createSignal<LoadState>("loading");
	const [loadError, setLoadError] = createSignal("");
	const [status, setStatus] = createSignal("");
	const [saving, setSaving] = createSignal(false);
	const [chromeCssStatus, setChromeCssStatus] = createSignal("");
	const [shortcuts, setShortcuts] = createSignal<BrowserCommand[]>([]);
	const [importMode, setImportMode] = createSignal<DataImportMode>("merge");
	const [backups, setBackups] = createSignal<DataBackupInfo[] | null>(null);
	let importFileInput: HTMLInputElement | undefined;
	let panelWindowId: number | null = null;

	async function loadSettings(): Promise<void> {
		setLoadState("loading");
		setLoadError("");
		try {
			const window = await api.windows.getLastFocused({
				windowTypes: ["normal"],
			});
			panelWindowId = window.id;
			const response = await sendCommand("state:get", {
				windowId: window.id,
			});
			if (response.ok && response.publicState) {
				setSettings(response.publicState.state.settings);
				setLoadState("ready");
				return;
			}
			setLoadError(response.ok ? t("optionsNoSettings") : response.error);
			setLoadState("error");
		} catch (error) {
			setLoadError(
				error instanceof Error ? error.message : String(error),
			);
			setLoadState("error");
		}
	}

	onMount(() => {
		void loadSettings();
		void (async () => {
			try {
				setShortcuts(await api.commands.getAll());
			} catch {
				// Shortcut display is optional. The browser still handles commands.
			}
		})();
	});

	function shortcutFor(name: string): string {
		return (
			shortcuts().find((command) => command.name === name)?.shortcut ??
			t("optionsNotSet")
		);
	}

	function updateSection<K extends keyof Settings>(
		section: K,
		value: Partial<Settings[K]>,
	): void {
		setSettings((current) =>
			current
				? {
						...current,
						[section]: { ...current[section], ...value },
					}
				: current,
		);
	}

	async function save(): Promise<void> {
		const current = settings();
		if (!current) return;
		setSaving(true);
		setStatus("");
		try {
			const response = await sendCommand("settings:update", {
				settings: current,
			});
			if (!response.ok) {
				setStatus(response.error);
				return;
			}
			const saved = response.publicState?.state.settings ?? current;
			if (!saved.search.showSearchHistory) {
				clearSearchHistory();
			}
			if (response.publicState) {
				setSettings(response.publicState.state.settings);
			}
			setStatus(t("optionsSaved"));
		} catch (error) {
			setStatus(error instanceof Error ? error.message : String(error));
		} finally {
			setSaving(false);
		}
	}

	function reset(): void {
		if (loadState() !== "ready") return;
		setSettings(normalizeSettings(cloneDefaults()));
		setLoadError("");
		setLoadState("ready");
		setStatus(t("optionsDefaultsRestored"));
	}

	function selectedChromeCss(current: Settings): string {
		return current.appearance.hideNativeTabs
			? hideNativeTabsCss
			: showNativeTabsCss;
	}

	function downloadText(filename: string, text: string, type: string): void {
		const blob = new Blob([text], { type });
		const url = URL.createObjectURL(blob);
		const link = document.createElement("a");
		link.href = url;
		link.download = filename;
		document.body.appendChild(link);
		link.click();
		link.remove();
		setTimeout(() => URL.revokeObjectURL(url), 1000);
	}

	async function copyText(text: string): Promise<boolean> {
		try {
			if (navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(text);
				return true;
			}
		} catch {
			// Fall through to the legacy copy path.
		}
		const textarea = document.createElement("textarea");
		textarea.value = text;
		textarea.setAttribute("readonly", "true");
		textarea.style.position = "fixed";
		textarea.style.opacity = "0";
		document.body.appendChild(textarea);
		textarea.select();
		textarea.setSelectionRange(0, text.length);
		const copied = document.execCommand("copy");
		textarea.remove();
		return copied;
	}

	async function copyChromeCss(): Promise<void> {
		const current = settings();
		if (!current) return;
		if (await copyText(selectedChromeCss(current))) {
			setChromeCssStatus(t("optionsChromeCopied"));
		} else {
			setChromeCssStatus(t("optionsCopyFailed"));
		}
	}

	function downloadChromeCss(): void {
		const current = settings();
		if (!current) return;
		downloadText(
			"ac-grouptree-userChrome-block.css",
			selectedChromeCss(current),
			"text/css",
		);
		setChromeCssStatus(t("optionsChromeDownloaded"));
	}

	async function copyPreference(): Promise<void> {
		if (await copyText(USER_CHROME_PREF)) {
			setChromeCssStatus(t("optionsPrefCopied"));
		} else {
			setChromeCssStatus(t("optionsCopyFailed"));
		}
	}

	function downloadPreference(): void {
		downloadText(
			"ac-grouptree-user.js-snippet.txt",
			`${USER_CHROME_PREF}\n`,
			"text/plain",
		);
		setChromeCssStatus(t("optionsPrefDownloaded"));
	}

	async function exportData(): Promise<void> {
		setStatus("");
		try {
			const response = await sendCommand("data:export");
			if (!response.ok) {
				setStatus(response.error);
				return;
			}
			const data = response.data as DataExportResult;
			downloadText(data.filename, data.json, "application/json");
			setStatus(t("optionsExported", [data.warning, data.filename]));
		} catch (error) {
			setStatus(error instanceof Error ? error.message : String(error));
		}
	}

	async function importData(): Promise<void> {
		const file = importFileInput?.files?.[0];
		if (!file) {
			setStatus(t("optionsChooseFile"));
			return;
		}
		const mode = importMode();
		if (mode === "replace" && !window.confirm(t("optionsConfirmReplace"))) {
			return;
		}
		setStatus("");
		try {
			const text = await file.text();
			const response = await sendCommand("data:import", {
				data: text,
				mode,
				confirm: mode === "replace",
			});
			if (!response.ok) {
				setStatus(response.error);
				return;
			}
			const result = response.data as DataImportResult;
			setStatus(
				t("optionsImported", [
					String(result.windows),
					result.windows === 1 ? "" : "s",
					result.mode,
				]),
			);
			if (importFileInput) importFileInput.value = "";
			if (mode === "replace") await loadSettings();
		} catch (error) {
			setStatus(error instanceof Error ? error.message : String(error));
		}
	}

	async function clearData(): Promise<void> {
		if (!window.confirm(t("optionsConfirmClear"))) {
			return;
		}
		setStatus("");
		try {
			const response = await sendCommand("data:clear", { confirm: true });
			if (!response.ok) {
				setStatus(response.error);
				return;
			}
			setBackups(null);
			clearSearchHistory();
			setStatus(t("optionsCleared"));
			await loadSettings();
		} catch (error) {
			setStatus(error instanceof Error ? error.message : String(error));
		}
	}

	async function listBackups(): Promise<void> {
		setStatus("");
		try {
			const response = await sendCommand("data:listBackups");
			if (!response.ok) {
				setStatus(response.error);
				return;
			}
			const result = response.data as DataBackupsResult;
			setBackups(result.backups);
			setStatus(
				result.backups.length === 0
					? t("optionsNoBackups")
					: t("optionsBackupsFound", [
							String(result.backups.length),
							result.backups.length === 1 ? "" : "s",
						]),
			);
		} catch (error) {
			setStatus(error instanceof Error ? error.message : String(error));
		}
	}

	return (
		<main class="options">
			<header class="options-header">
				<div>
					<h1>{t("pageOptionsTitle")}</h1>
					<p>{t("optionsPageSubtitle")}</p>
				</div>
				<div class="header-actions">
					<button
						type="button"
						class="secondary"
						disabled={!panelControl}
						onClick={() =>
							void panelControl?.open(panelWindowId ?? undefined)
						}
					>
						{t("optionsOpenTabStrip")}
					</button>
					<button
						type="button"
						class="secondary"
						onClick={reset}
						disabled={loadState() !== "ready"}
					>
						{t("optionsResetDefaults")}
					</button>
					<button
						type="button"
						onClick={() => void save()}
						disabled={loadState() !== "ready" || saving()}
					>
						{saving() ? t("optionsSaving") : t("optionsSave")}
					</button>
				</div>
			</header>

			<Show
				when={loadState() === "ready" ? settings() : null}
				fallback={
					loadState() === "error" ? (
						<div class="card">
							<p class="status" role="alert">
								{loadError()}
							</p>
							<div class="card-actions">
								<button
									type="button"
									onClick={() => void loadSettings()}
								>
									{t("optionsRetry")}
								</button>
							</div>
						</div>
					) : (
						<p class="loading">{t("optionsLoading")}</p>
					)
				}
			>
				{(current) => (
					<div class="sections">
						<Show when={!capabilities.userChrome}>
							<section
								class="card setup-card"
								id="chromium-setup"
							>
								<div class="setup-heading">
									<div>
										<h2>{t("optionsChromiumSetup")}</h2>
										<p class="hint">
											{t("optionsChromiumSetupHint")}
										</p>
									</div>
								</div>
								<ol class="setup-steps">
									<li>
										<strong>
											{t("optionsChromiumStep1Strong")}
										</strong>{" "}
										{t("optionsChromiumStep1Text")}
									</li>
									<li>
										<strong>
											{t("optionsChromiumStep2Strong")}
										</strong>{" "}
										{t("optionsChromiumStep2Text")}
									</li>
									<li>
										<strong>
											{t("optionsChromiumStep3Strong")}
										</strong>{" "}
										{t("optionsChromiumStep3Text")}
									</li>
								</ol>
							</section>
						</Show>
						<Show when={capabilities.userChrome}>
							<section class="card setup-card" id="setup">
								<div class="setup-heading">
									<div>
										<h2>{t("optionsSetup")}</h2>
										<p class="hint">
											{t("optionsSetupHint")}
										</p>
									</div>
									<Show
										when={
											!current().onboarding.setupComplete
										}
									>
										<span class="setup-badge">
											<WarningIcon size={14} />
											{t("sidebarSetupIncomplete")}
										</span>
									</Show>
								</div>
								<ol class="setup-steps">
									<li>
										<strong>
											{t("optionsSetupStep1Strong")}
										</strong>{" "}
										{t("optionsSetupStep1Text")}
									</li>
									<li>
										<strong>
											{t("optionsSetupStep2Strong")}
										</strong>{" "}
										{t("optionsSetupStep2Text1")}{" "}
										<code>about:support</code>
										{t("optionsSetupStep2Text2")}{" "}
										<strong>
											{t("optionsOpenFolder")}
										</strong>{" "}
										{t("optionsSetupStep2Text3")}{" "}
										<code>chrome/userChrome.css</code>{" "}
										{t("optionsSetupStep2Text4")}
										<div class="card-actions">
											<button
												type="button"
												class="secondary"
												onClick={() =>
													void copyChromeCss()
												}
											>
												{t("optionsCopyChrome")}
											</button>
											<button
												type="button"
												class="secondary"
												onClick={downloadChromeCss}
											>
												{t("optionsDownloadChrome")}
											</button>
										</div>
										<p class="hint">
											{t("optionsSetupPref1")}{" "}
											<code>
												toolkit.legacyUserProfileCustomizations.stylesheets
											</code>{" "}
											{t("optionsSetupPref2")}{" "}
											<code>user.js</code>
											{t("optionsSetupPref3")}{" "}
											<code>true</code>{" "}
											{t("optionsSetupPref4")}{" "}
											<code>about:config</code>
											{t("optionsSetupPref5")}
										</p>
										<div class="card-actions">
											<button
												type="button"
												class="secondary"
												onClick={() =>
													void copyPreference()
												}
											>
												{t("optionsCopyPref")}
											</button>
											<button
												type="button"
												class="secondary"
												onClick={downloadPreference}
											>
												{t("optionsDownloadPref")}
											</button>
										</div>
									</li>
									<li>
										<strong>
											{t("optionsSetupStep3Strong")}
										</strong>{" "}
										{t("optionsSetupStep3Text1")}{" "}
										<strong>
											Open previous windows and tabs
										</strong>
										{t("optionsSetupStep3Text2")}
									</li>
									<li>
										<strong>
											{t("optionsSetupStep4Strong")}
										</strong>{" "}
										{t("optionsSetupStep4Text1")}{" "}
										<strong>{t("optionsSave")}</strong>{" "}
										{t("optionsSetupStep4Text2")}
										<Toggle
											label={t(
												"optionsSetupCompleteToggle",
											)}
											checked={
												current().onboarding
													.setupComplete
											}
											onChange={(value) =>
												updateSection("onboarding", {
													setupComplete: value,
												})
											}
										/>
									</li>
								</ol>
								<Show when={chromeCssStatus()}>
									<p class="hint">{chromeCssStatus()}</p>
								</Show>
								<p class="hint">
									{t("optionsFullInstructions")}{" "}
									<a
										href={SETUP_GUIDE_URL}
										target="_blank"
										rel="noopener noreferrer"
									>
										{t("optionsSetupGuide")}
									</a>
									{t("optionsSetupDevBefore")}{" "}
									<code>npm run install:userchrome</code>{" "}
									{t("optionsSetupDevAfter")}
								</p>
							</section>
						</Show>

						<section class="card">
							<h2>{t("optionsAppearance")}</h2>
							<div class="grid">
								<label class="field">
									<span>{t("optionsVisualMode")}</span>
									<select
										value={current().appearance.mode}
										onChange={(event) =>
											updateSection("appearance", {
												mode: event.currentTarget
													.value as Settings["appearance"]["mode"],
											})
										}
									>
										<option value="nova">
											{t("optionsModeNova")}
										</option>
										<option value="classic">
											{t("optionsModeClassic")}
										</option>
										<option value="custom">
											{t("optionsModeCustom")}
										</option>
									</select>
								</label>
								<label class="field">
									<span>{t("optionsTheme")}</span>
									<select
										value={current().appearance.theme}
										onChange={(event) =>
											updateSection("appearance", {
												theme: event.currentTarget
													.value as Settings["appearance"]["theme"],
											})
										}
									>
										<option value="auto">
											{t("optionsThemeAuto")}
										</option>
										<option value="light">
											{t("optionsThemeLight")}
										</option>
										<option value="dark">
											{t("optionsThemeDark")}
										</option>
									</select>
								</label>
								<label class="field">
									<span>{t("optionsDensity")}</span>
									<select
										value={current().appearance.density}
										onChange={(event) =>
											updateSection("appearance", {
												density: event.currentTarget
													.value as Settings["appearance"]["density"],
											})
										}
									>
										<option value="compact">
											{t("optionsDensityCompact")}
										</option>
										<option value="comfortable">
											{t("optionsDensityComfortable")}
										</option>
										<option value="spacious">
											{t("optionsDensitySpacious")}
										</option>
									</select>
								</label>
								<label class="field">
									<span>{t("optionsGroupLabelStyle")}</span>
									<select
										value={
											current().appearance.groupLabelStyle
										}
										onChange={(event) =>
											updateSection("appearance", {
												groupLabelStyle: event
													.currentTarget
													.value as Settings["appearance"]["groupLabelStyle"],
											})
										}
									>
										<option value="pill">
											{t("optionsLabelPill")}
										</option>
										<option value="dot">
											{t("optionsLabelDot")}
										</option>
										<option value="folder">
											{t("optionsLabelFolder")}
										</option>
									</select>
								</label>
							</div>
							<Toggle
								label={t("optionsCompactStrip")}
								checked={current().appearance.tabStripMode}
								onChange={(value) =>
									updateSection("appearance", {
										tabStripMode: value,
									})
								}
							/>
							<p class="hint">
								{capabilities.userChrome
									? t("optionsAppearanceHint")
									: t("optionsAppearanceHintChromium")}
							</p>
							<Toggle
								label={t("optionsShowFavicons")}
								checked={current().appearance.showFavicons}
								onChange={(value) =>
									updateSection("appearance", {
										showFavicons: value,
									})
								}
							/>
							<Toggle
								label={t("optionsShowUrls")}
								checked={current().appearance.showUrls}
								onChange={(value) =>
									updateSection("appearance", {
										showUrls: value,
									})
								}
							/>
							<Toggle
								label={t("optionsShowTagChips")}
								checked={current().appearance.showTagChips}
								onChange={(value) =>
									updateSection("appearance", {
										showTagChips: value,
									})
								}
							/>
						</section>

						<Show when={capabilities.userChrome}>
							<section class="card">
								<h2>{t("optionsNativeTabs")}</h2>
								<p class="hint">
									{t("optionsNativeTabsHint1")}{" "}
									<code>chrome/userChrome.css</code>
									{t("optionsNativeTabsHint2")}
								</p>
								<Toggle
									label={t("optionsHideNativeTabs")}
									checked={
										current().appearance.hideNativeTabs
									}
									onChange={(value) =>
										updateSection("appearance", {
											hideNativeTabs: value,
										})
									}
								/>
								<p class="hint">
									{t("optionsNativeTabsHint3")}{" "}
									<code>chrome/userChrome.css</code>
									{t("optionsNativeTabsHint4")}
								</p>
								<div class="card-actions">
									<button
										type="button"
										class="secondary"
										onClick={() => void copyChromeCss()}
									>
										{t("optionsCopyChrome")}
									</button>
									<button
										type="button"
										class="secondary"
										onClick={downloadChromeCss}
									>
										{t("optionsDownloadChrome")}
									</button>
								</div>
								<Show when={chromeCssStatus()}>
									<p class="hint">{chromeCssStatus()}</p>
								</Show>
								<details class="css-preview">
									<summary>
										{t("optionsPreviewChrome")}
									</summary>
									<pre>{selectedChromeCss(current())}</pre>
								</details>
							</section>
						</Show>

						<Show when={capabilities.nativeTabGroups}>
							<section class="card">
								<h2>{t("optionsNativeGroups")}</h2>
								<p class="hint">
									{capabilities.userChrome
										? t("optionsNativeGroupsHint")
										: t("optionsNativeGroupsHintChromium")}
								</p>
								<Toggle
									label={
										capabilities.userChrome
											? t("optionsSyncGroups")
											: t("optionsSyncGroupsChromium")
									}
									checked={
										current().behavior.syncNativeGroups
									}
									onChange={(value) =>
										updateSection("behavior", {
											syncNativeGroups: value,
										})
									}
								/>
								<Toggle
									label={t("optionsSyncTitles")}
									checked={
										current().behavior.syncNativeTitles
									}
									onChange={(value) =>
										updateSection("behavior", {
											syncNativeTitles: value,
										})
									}
								/>
								<Toggle
									label={t("optionsSyncCollapse")}
									checked={
										current().behavior.syncNativeCollapse
									}
									onChange={(value) =>
										updateSection("behavior", {
											syncNativeCollapse: value,
										})
									}
								/>
								<Toggle
									label={t("optionsKeepVirtual")}
									checked={
										current().behavior.keepVirtualGroups
									}
									onChange={(value) =>
										updateSection("behavior", {
											keepVirtualGroups: value,
										})
									}
								/>
								<div class="grid">
									<NumberField
										label={t("optionsMaxDepth")}
										value={current().behavior.maxGroupDepth}
										min={2}
										max={8}
										onChange={(value) =>
											updateSection("behavior", {
												maxGroupDepth: value,
											})
										}
									/>
									<NumberField
										label={t("optionsCloseThreshold")}
										value={
											current().behavior
												.closeGroupConfirmThreshold
										}
										min={1}
										max={50}
										onChange={(value) =>
											updateSection("behavior", {
												closeGroupConfirmThreshold:
													value,
											})
										}
									/>
								</div>
							</section>
						</Show>

						<section class="card">
							<h2>{t("optionsTags")}</h2>
							<Toggle
								label={t("optionsIncludeGroupTags")}
								checked={
									current().tags.includeGroupTagsInSearch
								}
								onChange={(value) =>
									updateSection("tags", {
										includeGroupTagsInSearch: value,
									})
								}
							/>
							<Toggle
								label={t("optionsIncludeUrlTags")}
								checked={current().tags.includeUrlTagsInSearch}
								onChange={(value) =>
									updateSection("tags", {
										includeUrlTagsInSearch: value,
									})
								}
							/>
							<label class="field">
								<span>{t("optionsDefaultTagScope")}</span>
								<select
									value={current().tags.defaultTabTagScope}
									onChange={(event) =>
										updateSection("tags", {
											defaultTabTagScope: event
												.currentTarget
												.value as Settings["tags"]["defaultTabTagScope"],
										})
									}
								>
									<option value="tab">
										{t("optionsTagScopeTab")}
									</option>
									<option value="url">
										{t("optionsTagScopeUrl")}
									</option>
								</select>
							</label>
						</section>

						<section class="card">
							<h2>{t("optionsSearch")}</h2>
							<label class="field">
								<span>{t("optionsDefaultScope")}</span>
								<select
									value={current().search.scope}
									onChange={(event) =>
										updateSection("search", {
											scope: event.currentTarget
												.value as Settings["search"]["scope"],
										})
									}
								>
									<option value="window">
										{t("optionsScopeWindow")}
									</option>
									<option value="all-windows">
										{t("optionsScopeAll")}
									</option>
								</select>
							</label>
							<Toggle
								label={t("optionsFuzzy")}
								checked={current().search.fuzzy}
								onChange={(value) =>
									updateSection("search", { fuzzy: value })
								}
							/>
							<NumberField
								label={t("optionsMaxResults")}
								value={current().search.resultLimit}
								min={20}
								max={500}
								onChange={(value) =>
									updateSection("search", {
										resultLimit: value,
									})
								}
							/>
							<Toggle
								label={t("optionsRememberSearches")}
								checked={current().search.showSearchHistory}
								onChange={(value) =>
									updateSection("search", {
										showSearchHistory: value,
									})
								}
							/>
						</section>

						<section class="card">
							<h2>{t("optionsShortcuts")}</h2>
							<p class="hint">
								<strong>
									{t("optionsShortcutSearchLabel")}
								</strong>{" "}
								<code>{shortcutFor("search-tabs")}</code>{" "}
								{t("optionsShortcutSearchAfter")}
							</p>
							<p class="hint">
								<strong>{t("optionsShortcutOpenLabel")}</strong>{" "}
								<code>
									{shortcutFor(capabilities.panelCommand)}
								</code>{" "}
								{t("optionsShortcutOpenAfter")}
							</p>
							<Show when={capabilities.shortcutSettingsPage}>
								<div class="card-actions">
									<button
										type="button"
										class="secondary"
										onClick={() =>
											void api.commands.openShortcutSettings?.()
										}
									>
										{t("optionsChangeShortcuts")}
									</button>
								</div>
							</Show>
							<Show when={capabilities.userChrome}>
								<p class="hint">
									{t("optionsShortcutsHint1")}{" "}
									<code>about:addons</code>{" "}
									{t("optionsShortcutsHint2")}
								</p>
							</Show>
							<Show when={!capabilities.userChrome}>
								<p class="hint">
									{t("optionsShortcutsHintChromium")}
								</p>
							</Show>
						</section>

						<section class="card">
							<h2>{t("optionsData")}</h2>
							<p class="hint">{t("optionsDataHint")}</p>
							<NumberField
								label={t("optionsTombstoneDays")}
								value={current().data.tombstoneDays}
								min={1}
								max={365}
								onChange={(value) =>
									updateSection("data", {
										tombstoneDays: value,
									})
								}
							/>
							<Toggle
								label={t("optionsAutoBackup")}
								checked={current().data.autoBackup}
								onChange={(value) =>
									updateSection("data", { autoBackup: value })
								}
							/>
							<p class="hint">{t("optionsExportHint")}</p>
							<div class="card-actions">
								<button
									type="button"
									class="secondary"
									onClick={() => void exportData()}
								>
									{t("optionsExportData")}
								</button>
								<button
									type="button"
									class="secondary"
									onClick={() => void listBackups()}
								>
									{t("optionsListBackups")}
								</button>
								<button
									type="button"
									class="secondary"
									onClick={() => void clearData()}
								>
									{t("optionsClearData")}
								</button>
							</div>
							<label class="field">
								<span>{t("optionsImportMode")}</span>
								<select
									value={importMode()}
									onChange={(event) =>
										setImportMode(
											event.currentTarget
												.value as DataImportMode,
										)
									}
								>
									<option value="merge">
										{t("optionsImportMerge")}
									</option>
									<option value="replace">
										{t("optionsImportReplace")}
									</option>
								</select>
							</label>
							<input
								ref={(element) => {
									importFileInput = element;
								}}
								type="file"
								accept="application/json,.json"
								aria-label={t("optionsImportFile")}
							/>
							<div class="card-actions">
								<button
									type="button"
									onClick={() => void importData()}
								>
									{t("optionsImportData")}
								</button>
							</div>
							<Show when={backups()}>
								{(list) => (
									<ul class="hint">
										{list().map((backup) => (
											<li>
												{t("optionsBackupLine", [
													backup.kind === "automatic"
														? t(
																"optionsBackupAutomatic",
															)
														: t(
																"optionsBackupRecovery",
															),
													new Date(
														backup.timestamp,
													).toLocaleString(),
													String(
														Math.ceil(
															backup.sizeBytes /
																1024,
														),
													),
												])}
											</li>
										))}
									</ul>
								)}
							</Show>
						</section>
					</div>
				)}
			</Show>

			<Show when={status()}>
				<p class="status" role="status">
					{status()}
				</p>
			</Show>
		</main>
	);
}

function Toggle(props: {
	label: string;
	checked: boolean;
	onChange: (value: boolean) => void;
}) {
	return (
		<label class="toggle">
			<input
				type="checkbox"
				checked={props.checked}
				onChange={(event) =>
					props.onChange(event.currentTarget.checked)
				}
			/>
			<span>{props.label}</span>
		</label>
	);
}

function NumberField(props: {
	label: string;
	value: number;
	min: number;
	max: number;
	onChange: (value: number) => void;
}) {
	return (
		<label class="field">
			<span>{props.label}</span>
			<input
				type="number"
				value={props.value}
				min={props.min}
				max={props.max}
				onChange={(event) => {
					const value = Number(event.currentTarget.value);
					if (Number.isFinite(value)) props.onChange(value);
				}}
			/>
		</label>
	);
}

export function mountOptions(
	root: HTMLElement | null = document.getElementById("root"),
): (() => void) | undefined {
	if (!root) return undefined;
	document.title = t("pageOptionsTitle");
	return render(() => <OptionsApp />, root);
}

const root = document.getElementById("root");
if (root) mountOptions(root);
