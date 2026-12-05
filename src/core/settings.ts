import {
  DEFAULT_SETTINGS,
  GROUP_COLORS,
  type GroupColor,
  type Settings,
  type TagScope,
} from "./types";

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function cloneDefaults(): Settings {
  return JSON.parse(JSON.stringify(DEFAULT_SETTINGS)) as Settings;
}

function pickBoolean(
  value: unknown,
  fallback: boolean,
): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function pickNumber(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

function pickEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

export function isGroupColor(value: unknown): value is GroupColor {
  return (
    typeof value === "string" &&
    (GROUP_COLORS as readonly string[]).includes(value)
  );
}

export function normalizeSettings(input: unknown): Settings {
  const defaults = cloneDefaults();
  if (!isRecord(input)) return defaults;

  const onboarding = isRecord(input.onboarding) ? input.onboarding : {};
  const appearance = isRecord(input.appearance) ? input.appearance : {};
  const behavior = isRecord(input.behavior) ? input.behavior : {};
  const tags = isRecord(input.tags) ? input.tags : {};
  const search = isRecord(input.search) ? input.search : {};
  const data = isRecord(input.data) ? input.data : {};

  return {
    onboarding: {
      setupComplete: pickBoolean(
        onboarding.setupComplete,
        defaults.onboarding.setupComplete,
      ),
    },
    appearance: {
      mode: pickEnum(appearance.mode, ["nova", "classic", "custom"], defaults.appearance.mode),
      theme: pickEnum(appearance.theme, ["auto", "light", "dark"], defaults.appearance.theme),
      density: pickEnum(
        appearance.density,
        ["compact", "comfortable", "spacious"],
        defaults.appearance.density,
      ),
      tabStripMode: pickBoolean(
        appearance.tabStripMode,
        defaults.appearance.tabStripMode,
      ),
      hideNativeTabs: pickBoolean(
        appearance.hideNativeTabs,
        defaults.appearance.hideNativeTabs,
      ),
      showFavicons: pickBoolean(appearance.showFavicons, defaults.appearance.showFavicons),
      showUrls: pickBoolean(appearance.showUrls, defaults.appearance.showUrls),
      showTagChips: pickBoolean(appearance.showTagChips, defaults.appearance.showTagChips),
      groupLabelStyle: pickEnum(
        appearance.groupLabelStyle,
        ["pill", "dot", "folder"],
        defaults.appearance.groupLabelStyle,
      ),
    },
    behavior: {
      syncNativeGroups: pickBoolean(
        behavior.syncNativeGroups,
        defaults.behavior.syncNativeGroups,
      ),
      syncNativeCollapse: pickBoolean(
        behavior.syncNativeCollapse,
        defaults.behavior.syncNativeCollapse,
      ),
      syncNativeTitles: pickBoolean(
        behavior.syncNativeTitles,
        defaults.behavior.syncNativeTitles,
      ),
      keepVirtualGroups: pickBoolean(
        behavior.keepVirtualGroups,
        defaults.behavior.keepVirtualGroups,
      ),
      maxGroupDepth: pickNumber(
        behavior.maxGroupDepth,
        defaults.behavior.maxGroupDepth,
        2,
        8,
      ),
      closeGroupConfirmThreshold: pickNumber(
        behavior.closeGroupConfirmThreshold,
        defaults.behavior.closeGroupConfirmThreshold,
        1,
        50,
      ),
    },
    tags: {
      includeGroupTagsInSearch: pickBoolean(
        tags.includeGroupTagsInSearch,
        defaults.tags.includeGroupTagsInSearch,
      ),
      includeUrlTagsInSearch: pickBoolean(
        tags.includeUrlTagsInSearch,
        defaults.tags.includeUrlTagsInSearch,
      ),
      defaultTabTagScope: pickEnum<TagScope>(
        tags.defaultTabTagScope,
        ["tab", "url"],
        defaults.tags.defaultTabTagScope,
      ),
    },
    search: {
      scope: pickEnum(search.scope, ["window", "all-windows"], defaults.search.scope),
      fuzzy: pickBoolean(search.fuzzy, defaults.search.fuzzy),
      resultLimit: pickNumber(search.resultLimit, defaults.search.resultLimit, 20, 500),
      showSearchHistory: pickBoolean(
        search.showSearchHistory,
        defaults.search.showSearchHistory,
      ),
    },
    data: {
      persistPrivateWindows: false,
      tombstoneDays: pickNumber(data.tombstoneDays, defaults.data.tombstoneDays, 1, 365),
      autoBackup: pickBoolean(data.autoBackup, defaults.data.autoBackup),
    },
  };
}

export function validateSettings(settings: Settings): string[] {
  const violations: string[] = [];
  if (settings.data.persistPrivateWindows !== false) {
    violations.push("Private-window persistence must be disabled");
  }
  if (settings.behavior.maxGroupDepth < 2 || settings.behavior.maxGroupDepth > 8) {
    violations.push("maxGroupDepth must be between 2 and 8");
  }
  if (
    settings.behavior.closeGroupConfirmThreshold < 1 ||
    settings.behavior.closeGroupConfirmThreshold > 50
  ) {
    violations.push("closeGroupConfirmThreshold must be between 1 and 50");
  }
  if (settings.search.resultLimit < 20 || settings.search.resultLimit > 500) {
    violations.push("resultLimit must be between 20 and 500");
  }
  return violations;
}
