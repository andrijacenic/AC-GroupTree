import { createSignal, onMount, Show } from "solid-js";
import { render } from "solid-js/web";
import { getBrowserApi, type BrowserCommand } from "@/browser/api";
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
import hideNativeTabsCss from "../../userChrome/ac-grouptree.css?raw";
import showNativeTabsCss from "../../userChrome/ac-grouptree-show-native-tabs.css?raw";
import "./styles.css";

const api = getBrowserApi();
const SETUP_GUIDE_URL =
	"https://github.com/andrijacenic/AC-GroupTree/blob/main/docs/INSTALL.md#set-up-the-full-tab-strip";
const USER_CHROME_PREF =
	'user_pref("toolkit.legacyUserProfileCustomizations.stylesheets", true);';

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

function cloneDefaults(): Settings {
	return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings;
}

type LoadState = "loading" | "ready" | "error";

function OptionsApp() {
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

	async function loadSettings(): Promise<void> {
		setLoadState("loading");
		setLoadError("");
		try {
			const window = await api.windows.getLastFocused({
				windowTypes: ["normal"],
			});
			const response = await sendCommand("state:get", {
				windowId: window.id,
			});
			if (response.ok && response.publicState) {
				setSettings(response.publicState.state.settings);
				setLoadState("ready");
				return;
			}
			setLoadError(
				response.ok
					? "AC-GroupTree did not return settings."
					: response.error,
			);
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
				// Shortcut display is optional. Firefox still handles the commands.
			}
		})();
	});

	function shortcutFor(name: string): string {
		return (
			shortcuts().find((command) => command.name === name)?.shortcut ??
			"Not set"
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
			setStatus("Saved");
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
		setStatus("Defaults restored. Press Save to apply.");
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
			setChromeCssStatus(
				"Copied. Replace the AC-GroupTree block in chrome/userChrome.css, then restart Firefox.",
			);
		} else {
			setChromeCssStatus("Could not copy. Use Download instead.");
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
		setChromeCssStatus(
			"Downloaded. Replace the AC-GroupTree block in chrome/userChrome.css, then restart Firefox.",
		);
	}

	async function copyPreference(): Promise<void> {
		if (await copyText(USER_CHROME_PREF)) {
			setChromeCssStatus(
				"Copied the preference. Add it to user.js or enable it in about:config, then restart Firefox.",
			);
		} else {
			setChromeCssStatus("Could not copy. Use Download instead.");
		}
	}

	function downloadPreference(): void {
		downloadText(
			"ac-grouptree-user.js-snippet.txt",
			`${USER_CHROME_PREF}\n`,
			"text/plain",
		);
		setChromeCssStatus(
			"Downloaded the preference snippet. Add the line to user.js or enable it in about:config.",
		);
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
			setStatus(`${data.warning} Exported ${data.filename}.`);
		} catch (error) {
			setStatus(error instanceof Error ? error.message : String(error));
		}
	}

	async function importData(): Promise<void> {
		const file = importFileInput?.files?.[0];
		if (!file) {
			setStatus("Choose a JSON file to import.");
			return;
		}
		const mode = importMode();
		if (
			mode === "replace" &&
			!window.confirm(
				"Replace all AC-GroupTree data with this file? Existing groups, tags, and settings will be lost.",
			)
		) {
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
				`Imported ${result.windows} window${result.windows === 1 ? "" : "s"} using ${result.mode} mode.`,
			);
			if (importFileInput) importFileInput.value = "";
			if (mode === "replace") await loadSettings();
		} catch (error) {
			setStatus(error instanceof Error ? error.message : String(error));
		}
	}

	async function clearData(): Promise<void> {
		if (
			!window.confirm(
				"Delete all AC-GroupTree data, including groups, tags, history, and settings? This cannot be undone.",
			)
		) {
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
			setStatus("All AC-GroupTree data cleared.");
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
					? "No local backups found."
					: `${result.backups.length} local backup${result.backups.length === 1 ? "" : "s"} found.`,
			);
		} catch (error) {
			setStatus(error instanceof Error ? error.message : String(error));
		}
	}

	return (
		<main class="options">
			<header class="options-header">
				<div>
					<h1>AC-GroupTree Options</h1>
					<p>Firefox tab tree settings for this profile.</p>
				</div>
				<div class="header-actions">
					<button
						type="button"
						class="secondary"
						onClick={() => void api.sidebarAction?.open()}
					>
						Open tab strip
					</button>
					<button
						type="button"
						class="secondary"
						onClick={reset}
						disabled={loadState() !== "ready"}
					>
						Reset defaults
					</button>
					<button
						type="button"
						onClick={() => void save()}
						disabled={loadState() !== "ready" || saving()}
					>
						{saving() ? "Saving..." : "Save"}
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
									Retry
								</button>
							</div>
						</div>
					) : (
						<p class="loading">Loading settings...</p>
					)
				}
			>
				{(current) => (
					<div class="sections">
						<section class="card setup-card" id="setup">
							<div class="setup-heading">
								<div>
									<h2>Setup</h2>
									<p class="hint">
										One-time Firefox setup unlocks the full
										vertical tab-strip experience.
										Extensions cannot apply these settings
										for you.
									</p>
								</div>
								<Show
									when={!current().onboarding.setupComplete}
								>
									<span class="setup-badge">
										<WarningIcon size={14} />
										Setup incomplete
									</span>
								</Show>
							</div>
							<ol class="setup-steps">
								<li>
									<strong>Use Firefox vertical tabs.</strong>{" "}
									Enable vertical tabs in Firefox settings.
									AC-GroupTree is designed for the vertical
									tab strip.
								</li>
								<li>
									<strong>Apply the userChrome block.</strong>{" "}
									Open <code>about:support</code>, click{" "}
									<strong>Open Folder</strong> next to Profile
									Folder, and create a{" "}
									<code>chrome/userChrome.css</code> file if
									needed. Append this block, replacing any
									earlier AC-GroupTree block:
									<div class="card-actions">
										<button
											type="button"
											class="secondary"
											onClick={() => void copyChromeCss()}
										>
											Copy userChrome block
										</button>
										<button
											type="button"
											class="secondary"
											onClick={downloadChromeCss}
										>
											Download userChrome block
										</button>
									</div>
									<p class="hint">
										Also add{" "}
										<code>
											toolkit.legacyUserProfileCustomizations.stylesheets
										</code>{" "}
										to <code>user.js</code>, or set it to{" "}
										<code>true</code> in{" "}
										<code>about:config</code>, then restart
										Firefox.
									</p>
									<div class="card-actions">
										<button
											type="button"
											class="secondary"
											onClick={() =>
												void copyPreference()
											}
										>
											Copy user.js preference
										</button>
										<button
											type="button"
											class="secondary"
											onClick={downloadPreference}
										>
											Download preference snippet
										</button>
									</div>
								</li>
								<li>
									<strong>Keep tabs after restart.</strong> In
									Firefox Settings → General → Startup, enable{" "}
									<strong>
										Open previous windows and tabs
									</strong>
									. Without it, Firefox will not restore the
									tabs and native groups that AC-GroupTree
									expects.
								</li>
								<li>
									<strong>Mark setup complete.</strong> Check
									the box, then press <strong>Save</strong> at
									the top of the page. This only controls the
									setup warning; it does not enable or disable
									any Firefox setting.
									<Toggle
										label="I have completed these steps"
										checked={
											current().onboarding.setupComplete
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
								Full instructions:{" "}
								<a
									href={SETUP_GUIDE_URL}
									target="_blank"
									rel="noopener noreferrer"
								>
									AC-GroupTree setup guide
								</a>
								. The <code>npm run install:userchrome</code>{" "}
								command is only for local development and is not
								available to add-on users.
							</p>
						</section>

						<section class="card">
							<h2>Appearance</h2>
							<div class="grid">
								<label class="field">
									<span>Visual mode</span>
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
											Firefox Nova
										</option>
										<option value="classic">Classic</option>
										<option value="custom">Custom</option>
									</select>
								</label>
								<label class="field">
									<span>Theme</span>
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
											Follow Firefox
										</option>
										<option value="light">Light</option>
										<option value="dark">Dark</option>
									</select>
								</label>
								<label class="field">
									<span>Density</span>
									<select
										value={current().appearance.density}
										onChange={(event) =>
											updateSection("appearance", {
												density: event.currentTarget
													.value as Settings["appearance"]["density"],
											})
										}
									>
										<option value="compact">Compact</option>
										<option value="comfortable">
											Comfortable
										</option>
										<option value="spacious">
											Spacious
										</option>
									</select>
								</label>
								<label class="field">
									<span>Group label style</span>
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
										<option value="pill">Pill</option>
										<option value="dot">Dot</option>
										<option value="folder">Folder</option>
									</select>
								</label>
							</div>
							<Toggle
								label="Compact vertical tab-strip layout"
								checked={current().appearance.tabStripMode}
								onChange={(value) =>
									updateSection("appearance", {
										tabStripMode: value,
									})
								}
							/>
							<p class="hint">
								AC-GroupTree is built for Firefox's native
								vertical-tabs mode. Enable vertical tabs in
								Firefox. While the panel is open it replaces the
								native vertical strip and opens at 200px. Drag
								the sidebar splitter to resize it. With
								horizontal tabs the panel is hidden. Apply the
								userChrome block from the Setup section, then
								restart Firefox.
							</p>
							<Toggle
								label="Show favicons"
								checked={current().appearance.showFavicons}
								onChange={(value) =>
									updateSection("appearance", {
										showFavicons: value,
									})
								}
							/>
							<Toggle
								label="Show URLs under titles"
								checked={current().appearance.showUrls}
								onChange={(value) =>
									updateSection("appearance", {
										showUrls: value,
									})
								}
							/>
							<Toggle
								label="Show tag chips on rows"
								checked={current().appearance.showTagChips}
								onChange={(value) =>
									updateSection("appearance", {
										showTagChips: value,
									})
								}
							/>
						</section>

						<section class="card">
							<h2>Native tabs</h2>
							<p class="hint">
								Firefox does not let extensions change browser
								chrome directly. This setting updates the
								AC-GroupTree userChrome block. Copy or download
								it, replace the block between the AC-GroupTree
								START and END comments in{" "}
								<code>chrome/userChrome.css</code>, and restart
								Firefox.
							</p>
							<Toggle
								label="Hide Firefox's native tabs while AC-GroupTree is open"
								checked={current().appearance.hideNativeTabs}
								onChange={(value) =>
									updateSection("appearance", {
										hideNativeTabs: value,
									})
								}
							/>
							<p class="hint">
								In vertical-tabs mode AC-GroupTree opens at
								200px and can be resized with the sidebar
								splitter. Closing AC-GroupTree restores the
								native tab list. Horizontal-tabs mode always
								hides AC-GroupTree. After changing this option,
								copy or download the updated userChrome block
								and replace the AC-GroupTree block in{" "}
								<code>chrome/userChrome.css</code>.
							</p>
							<div class="card-actions">
								<button
									type="button"
									class="secondary"
									onClick={() => void copyChromeCss()}
								>
									Copy userChrome block
								</button>
								<button
									type="button"
									class="secondary"
									onClick={downloadChromeCss}
								>
									Download userChrome block
								</button>
							</div>
							<Show when={chromeCssStatus()}>
								<p class="hint">{chromeCssStatus()}</p>
							</Show>
							<details class="css-preview">
								<summary>Preview userChrome block</summary>
								<pre>{selectedChromeCss(current())}</pre>
							</details>
						</section>

						<section class="card">
							<h2>Native tab groups</h2>
							<p class="hint">
								Top-level AC-GroupTree groups are projected to
								Firefox native groups. Nested groups stay inside
								the AC-GroupTree sidebar.
							</p>
							<Toggle
								label="Sync AC-GroupTree groups with native Firefox groups"
								checked={current().behavior.syncNativeGroups}
								onChange={(value) =>
									updateSection("behavior", {
										syncNativeGroups: value,
									})
								}
							/>
							<Toggle
								label="Sync native group titles"
								checked={current().behavior.syncNativeTitles}
								onChange={(value) =>
									updateSection("behavior", {
										syncNativeTitles: value,
									})
								}
							/>
							<Toggle
								label="Sync native collapse state"
								checked={current().behavior.syncNativeCollapse}
								onChange={(value) =>
									updateSection("behavior", {
										syncNativeCollapse: value,
									})
								}
							/>
							<Toggle
								label="Keep AC-GroupTree groups when a native group disappears"
								checked={current().behavior.keepVirtualGroups}
								onChange={(value) =>
									updateSection("behavior", {
										keepVirtualGroups: value,
									})
								}
							/>
							<div class="grid">
								<NumberField
									label="Maximum group depth"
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
									label="Confirm closing groups with more than N tabs"
									value={
										current().behavior
											.closeGroupConfirmThreshold
									}
									min={1}
									max={50}
									onChange={(value) =>
										updateSection("behavior", {
											closeGroupConfirmThreshold: value,
										})
									}
								/>
							</div>
						</section>

						<section class="card">
							<h2>Tags</h2>
							<Toggle
								label="Include group tags in search"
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
								label="Include URL tags in search"
								checked={current().tags.includeUrlTagsInSearch}
								onChange={(value) =>
									updateSection("tags", {
										includeUrlTagsInSearch: value,
									})
								}
							/>
							<label class="field">
								<span>Default scope for new tab tags</span>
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
									<option value="tab">This tab only</option>
									<option value="url">
										Every tab with this URL
									</option>
								</select>
							</label>
						</section>

						<section class="card">
							<h2>Search</h2>
							<label class="field">
								<span>Default scope</span>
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
										Current window
									</option>
									<option value="all-windows">
										All windows
									</option>
								</select>
							</label>
							<Toggle
								label="Enable fuzzy matching"
								checked={current().search.fuzzy}
								onChange={(value) =>
									updateSection("search", { fuzzy: value })
								}
							/>
							<NumberField
								label="Maximum results"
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
								label="Remember recent searches"
								checked={current().search.showSearchHistory}
								onChange={(value) =>
									updateSection("search", {
										showSearchHistory: value,
									})
								}
							/>
						</section>

						<section class="card">
							<h2>Keyboard shortcuts</h2>
							<p class="hint">
								<strong>Search tabs:</strong>{" "}
								<code>{shortcutFor("search-tabs")}</code> opens
								a focused quick search tab for every open tab.
								Type to filter, use the arrow keys, press Enter
								to switch, or Esc to close.
							</p>
							<p class="hint">
								<strong>Open tab strip:</strong>{" "}
								<code>
									{shortcutFor("_execute_sidebar_action")}
								</code>{" "}
								toggles the panel.
							</p>
							<div class="card-actions">
								<button
									type="button"
									class="secondary"
									onClick={() =>
										void api.commands.openShortcutSettings?.()
									}
								>
									Change shortcuts
								</button>
							</div>
							<p class="hint">
								Firefox manages extension shortcuts. The button
								opens <code>about:addons</code> shortcut
								settings, where you can assign a different key.
							</p>
						</section>

						<section class="card">
							<h2>Data</h2>
							<p class="hint">
								Private windows are kept in memory only and are
								never written to extension storage.
							</p>
							<NumberField
								label="Keep deleted-group tombstones for (days)"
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
								label="Keep local automatic backups"
								checked={current().data.autoBackup}
								onChange={(value) =>
									updateSection("data", { autoBackup: value })
								}
							/>
							<p class="hint">
								Export files contain tab URLs and titles. Store
								them securely.
							</p>
							<div class="card-actions">
								<button
									type="button"
									class="secondary"
									onClick={() => void exportData()}
								>
									Export data
								</button>
								<button
									type="button"
									class="secondary"
									onClick={() => void listBackups()}
								>
									List backups
								</button>
								<button
									type="button"
									class="secondary"
									onClick={() => void clearData()}
								>
									Clear all data
								</button>
							</div>
							<label class="field">
								<span>Import mode</span>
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
										Merge with existing data
									</option>
									<option value="replace">
										Replace all data
									</option>
								</select>
							</label>
							<input
								ref={(element) => {
									importFileInput = element;
								}}
								type="file"
								accept="application/json,.json"
								aria-label="Import JSON file"
							/>
							<div class="card-actions">
								<button
									type="button"
									onClick={() => void importData()}
								>
									Import data
								</button>
							</div>
							<Show when={backups()}>
								{(list) => (
									<ul class="hint">
										{list().map((backup) => (
											<li>
												{backup.kind === "automatic"
													? "Automatic"
													: "Recovery"}{" "}
												backup from{" "}
												{new Date(
													backup.timestamp,
												).toLocaleString()}{" "}
												(
												{Math.ceil(
													backup.sizeBytes / 1024,
												)}{" "}
												KB)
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

render(() => <OptionsApp />, document.getElementById("root") as HTMLElement);
