import { createSignal, onMount, Show } from "solid-js";
import { render } from "solid-js/web";
import { getBrowserApi, type BrowserCommand } from "@/browser/api";
import { normalizeSettings } from "@/core/settings";
import {
  DEFAULT_SETTINGS,
  type Settings,
} from "@/core/types";
import type { CommandResponse } from "@/shared/messages";
import hideNativeTabsCss from "../../userChrome/ac-grouptree.css?raw";
import showNativeTabsCss from "../../userChrome/ac-grouptree-show-native-tabs.css?raw";
import "./styles.css";

const api = getBrowserApi();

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

function OptionsApp() {
  const [settings, setSettings] = createSignal<Settings | null>(null);
  const [status, setStatus] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  const [chromeCssStatus, setChromeCssStatus] = createSignal("");
  const [shortcuts, setShortcuts] = createSignal<BrowserCommand[]>([]);

  onMount(() => {
    void (async () => {
      try {
        const window = await api.windows.getLastFocused({
          windowTypes: ["normal"],
        });
        const response = await sendCommand("state:get", {
          windowId: window.id,
        });
        if (response.ok && response.publicState) {
          setSettings(response.publicState.state.settings);
        } else if (!response.ok) {
          setStatus(response.error);
        }
      } catch (error) {
        setStatus(error instanceof Error ? error.message : String(error));
      }
    })();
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
    setSettings(normalizeSettings(cloneDefaults()));
    setStatus("Defaults restored. Press Save to apply.");
  }

  function selectedChromeCss(current: Settings): string {
    return current.appearance.hideNativeTabs
      ? hideNativeTabsCss
      : showNativeTabsCss;
  }

  async function copyChromeCss(): Promise<void> {
    const current = settings();
    if (!current) return;
    try {
      await navigator.clipboard.writeText(selectedChromeCss(current));
      setChromeCssStatus(
        "Copied. Replace the AC-GroupTree block in chrome/userChrome.css, then restart Firefox.",
      );
    } catch {
      setChromeCssStatus("Could not copy. Use Download instead.");
    }
  }

  function downloadChromeCss(): void {
    const current = settings();
    if (!current) return;
    const blob = new Blob([selectedChromeCss(current)], {
      type: "text/css",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "ac-grouptree-userChrome-block.css";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setChromeCssStatus(
      "Downloaded. Replace the AC-GroupTree block in chrome/userChrome.css, then restart Firefox.",
    );
  }

  return (
    <main class="options">
      <header class="options-header">
        <div>
          <h1>AC-GroupTree Options</h1>
          <p>Personal Firefox extension settings. Changes apply to this profile.</p>
        </div>
        <div class="header-actions">
          <button
            type="button"
            class="secondary"
            onClick={() => void api.sidebarAction?.open()}
          >
            Open tab strip
          </button>
          <button type="button" class="secondary" onClick={reset}>
            Reset defaults
          </button>
          <button type="button" onClick={() => void save()} disabled={saving()}>
            {saving() ? "Saving..." : "Save"}
          </button>
        </div>
      </header>

      <Show when={settings()} fallback={<p class="loading">Loading settings...</p>}>
        {(current) => (
          <div class="sections">
            <section class="card">
              <h2>Appearance</h2>
              <div class="grid">
                <label class="field">
                  <span>Visual mode</span>
                  <select
                    value={current().appearance.mode}
                    onChange={(event) =>
                      updateSection("appearance", {
                        mode: event.currentTarget.value as Settings["appearance"]["mode"],
                      })
                    }
                  >
                    <option value="nova">Firefox Nova</option>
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
                        theme: event.currentTarget.value as Settings["appearance"]["theme"],
                      })
                    }
                  >
                    <option value="auto">Follow Firefox</option>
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
                        density: event.currentTarget.value as Settings["appearance"]["density"],
                      })
                    }
                  >
                    <option value="compact">Compact</option>
                    <option value="comfortable">Comfortable</option>
                    <option value="spacious">Spacious</option>
                  </select>
                </label>
                <label class="field">
                  <span>Group label style</span>
                  <select
                    value={current().appearance.groupLabelStyle}
                    onChange={(event) =>
                      updateSection("appearance", {
                        groupLabelStyle: event.currentTarget.value as Settings["appearance"]["groupLabelStyle"],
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
                  updateSection("appearance", { tabStripMode: value })
                }
              />
              <p class="hint">
                AC-GroupTree is built for Firefox's native vertical-tabs mode.
                Enable vertical tabs in Firefox. While the panel is open it
                replaces the native vertical strip and opens at 200px. Drag the
                sidebar splitter to resize it. With horizontal tabs the panel
                is hidden. Run{" "}
                <code>npm run install:userchrome</code> and restart Firefox to
                apply the userChrome block.
              </p>
              <Toggle
                label="Show favicons"
                checked={current().appearance.showFavicons}
                onChange={(value) =>
                  updateSection("appearance", { showFavicons: value })
                }
              />
              <Toggle
                label="Show URLs under titles"
                checked={current().appearance.showUrls}
                onChange={(value) =>
                  updateSection("appearance", { showUrls: value })
                }
              />
              <Toggle
                label="Show tag chips on rows"
                checked={current().appearance.showTagChips}
                onChange={(value) =>
                  updateSection("appearance", { showTagChips: value })
                }
              />
            </section>

            <section class="card">
              <h2>Native tabs</h2>
              <p class="hint">
                Firefox does not let extensions change browser chrome
                directly. This setting updates the AC-GroupTree userChrome block.
                Copy or download it, replace the block between the AC-GroupTree
                START and END comments in{" "}
                <code>chrome/userChrome.css</code>, and restart Firefox.
              </p>
              <Toggle
                label="Hide Firefox's native tabs while AC-GroupTree is open"
                checked={current().appearance.hideNativeTabs}
                onChange={(value) =>
                  updateSection("appearance", { hideNativeTabs: value })
                }
              />
              <p class="hint">
                In vertical-tabs mode AC-GroupTree opens at 200px and can be
                resized with the sidebar splitter. Closing AC-GroupTree restores
                the native tab list. Horizontal-tabs mode always hides
                AC-GroupTree. Use{" "}
                <code>--native-tabs=show</code> to keep the native vertical
                strip visible. Apply on the command line:{" "}
                <code>{`npm run install:userchrome -- --native-tabs=${
                  current().appearance.hideNativeTabs ? "hide" : "show"
                }`}</code>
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
                Top-level AC-GroupTree groups are projected to Firefox native groups.
                Nested groups stay inside the AC-GroupTree sidebar.
              </p>
              <Toggle
                label="Sync AC-GroupTree groups with native Firefox groups"
                checked={current().behavior.syncNativeGroups}
                onChange={(value) =>
                  updateSection("behavior", { syncNativeGroups: value })
                }
              />
              <Toggle
                label="Sync native group titles"
                checked={current().behavior.syncNativeTitles}
                onChange={(value) =>
                  updateSection("behavior", { syncNativeTitles: value })
                }
              />
              <Toggle
                label="Sync native collapse state"
                checked={current().behavior.syncNativeCollapse}
                onChange={(value) =>
                  updateSection("behavior", { syncNativeCollapse: value })
                }
              />
              <Toggle
                label="Keep AC-GroupTree groups when a native group disappears"
                checked={current().behavior.keepVirtualGroups}
                onChange={(value) =>
                  updateSection("behavior", { keepVirtualGroups: value })
                }
              />
              <div class="grid">
                <NumberField
                  label="Maximum group depth"
                  value={current().behavior.maxGroupDepth}
                  min={2}
                  max={8}
                  onChange={(value) =>
                    updateSection("behavior", { maxGroupDepth: value })
                  }
                />
                <NumberField
                  label="Confirm closing groups with more than N tabs"
                  value={current().behavior.closeGroupConfirmThreshold}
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
                checked={current().tags.includeGroupTagsInSearch}
                onChange={(value) =>
                  updateSection("tags", { includeGroupTagsInSearch: value })
                }
              />
              <Toggle
                label="Include URL tags in search"
                checked={current().tags.includeUrlTagsInSearch}
                onChange={(value) =>
                  updateSection("tags", { includeUrlTagsInSearch: value })
                }
              />
              <label class="field">
                <span>Default scope for new tab tags</span>
                <select
                  value={current().tags.defaultTabTagScope}
                  onChange={(event) =>
                    updateSection("tags", {
                      defaultTabTagScope: event.currentTarget
                        .value as Settings["tags"]["defaultTabTagScope"],
                    })
                  }
                >
                  <option value="tab">This tab only</option>
                  <option value="url">Every tab with this URL</option>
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
                      scope: event.currentTarget.value as Settings["search"]["scope"],
                    })
                  }
                >
                  <option value="window">Current window</option>
                  <option value="all-windows">All windows</option>
                </select>
              </label>
              <Toggle
                label="Enable fuzzy matching"
                checked={current().search.fuzzy}
                onChange={(value) => updateSection("search", { fuzzy: value })}
              />
              <NumberField
                label="Maximum results"
                value={current().search.resultLimit}
                min={20}
                max={500}
                onChange={(value) =>
                  updateSection("search", { resultLimit: value })
                }
              />
              <Toggle
                label="Remember recent searches"
                checked={current().search.showSearchHistory}
                onChange={(value) =>
                  updateSection("search", { showSearchHistory: value })
                }
              />
            </section>

            <section class="card">
              <h2>Keyboard shortcuts</h2>
              <p class="hint">
                <strong>Search tabs:</strong>{" "}
                <code>{shortcutFor("search-tabs")}</code> opens a focused quick
                search tab for every open tab. Type to filter, use the arrow
                keys, press Enter to switch, or Esc to close.
              </p>
              <p class="hint">
                <strong>Open tab strip:</strong>{" "}
                <code>{shortcutFor("_execute_sidebar_action")}</code> toggles
                the panel.
              </p>
              <div class="card-actions">
                <button
                  type="button"
                  class="secondary"
                  onClick={() => void api.commands.openShortcutSettings?.()}
                >
                  Change shortcuts
                </button>
              </div>
              <p class="hint">
                Firefox manages extension shortcuts. The button opens{" "}
                <code>about:addons</code> shortcut settings, where you can
                assign a different key.
              </p>
            </section>

            <section class="card">
              <h2>Data</h2>
              <p class="hint">
                Private windows are kept in memory only and are never written to
                extension storage.
              </p>
              <NumberField
                label="Keep deleted-group tombstones for (days)"
                value={current().data.tombstoneDays}
                min={1}
                max={365}
                onChange={(value) =>
                  updateSection("data", { tombstoneDays: value })
                }
              />
              <Toggle
                label="Keep local automatic backups"
                checked={current().data.autoBackup}
                onChange={(value) =>
                  updateSection("data", { autoBackup: value })
                }
              />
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
        onChange={(event) => props.onChange(event.currentTarget.checked)}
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
