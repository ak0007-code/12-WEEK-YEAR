export const LANGUAGES = ["en", "ja"];
export const DEFAULT_LANGUAGE = "en";
export const LANGUAGE_KEY = "12-week-year:language:v1";

export const STRINGS = {
  en: {
    pageDescription: "Daily 12 Week Year check for smartphones",
    libraryDescription: "12 Week Year notes reader",
    languageSwitch: "Language",
    loadError: "Could not load the data. Check your connection and reopen the page.",
    weekNav: "Select a week",
    dayNav: "Select a day",
    close: "Close",
    emptyActions: "No actions have been set for this week yet.",
    savedLocally: "Saved on this device",
    syncAfterConnect: "Syncs to the README once GitHub is connected",
    syncNotConfigured: "The GitHub sync worker is not configured",
    syncSetupNeeded: "Sync setup needed",
    completed: "Completed",
    notPlanned: "Not planned yet",
    syncNow: "Sync now",
    connectGitHub: "Connect GitHub",
    connectToSync: "Connect to GitHub to sync to the README automatically",
    syncing: "Syncing to GitHub…",
    savingWeek: "Saving changes for Week {week}",
    reconnect: "Please reconnect to GitHub",
    syncFailed: "Sync failed",
    synced: "Synced with GitHub",
    readmeUpdated: "README updated",
    noChanges: "No changes",
    savedLocallyOnly: "Saved on this device only",
    syncingSoon: "Syncing to GitHub shortly",
    connectionNeeded: "GitHub connection required",
    connected: "Connected to GitHub",
    syncingAs: "Syncing to the README as {login}",
    saveFailed: "Could not save on this device",
    checkStorage: "Check your browser storage settings",
    libraryMenu: "Select a document",
    loading: "Loading…",
    japaneseOnly: "This document is only available in Japanese."
  },
  ja: {
    pageDescription: "12 Week Yearのスマートフォン用デイリーチェック画面",
    libraryDescription: "12 Week YearのNotes閲覧画面",
    languageSwitch: "言語",
    loadError: "データを読み込めませんでした。通信状態を確認して、ページを開き直してください。",
    weekNav: "週を選択",
    dayNav: "曜日を選択",
    close: "閉じる",
    emptyActions: "この週のアクションはまだ設定されていません。",
    savedLocally: "端末に自動保存済み",
    syncAfterConnect: "GitHub接続後はREADMEへ自動同期します",
    syncNotConfigured: "GitHub同期Workerは未設定です",
    syncSetupNeeded: "同期設定が必要",
    completed: "完了済み",
    notPlanned: "計画前",
    syncNow: "今すぐ同期",
    connectGitHub: "GitHubと接続",
    connectToSync: "GitHubへ接続するとREADMEへ自動同期します",
    syncing: "GitHubへ同期中…",
    savingWeek: "Week {week}の変更を保存しています",
    reconnect: "GitHubへ再接続してください",
    syncFailed: "同期に失敗しました",
    synced: "GitHubと同期済み",
    readmeUpdated: "READMEを更新しました",
    noChanges: "変更はありません",
    savedLocallyOnly: "端末には保存済み",
    syncingSoon: "まもなくGitHubへ同期します",
    connectionNeeded: "GitHubへの接続が必要です",
    connected: "GitHub接続済み",
    syncingAs: "{login}としてREADMEへ自動同期します",
    saveFailed: "端末への保存に失敗",
    checkStorage: "ブラウザの保存領域を確認してください",
    libraryMenu: "資料を選択",
    loading: "読み込み中…",
    japaneseOnly: "この資料は日本語版のみです。"
  }
};

const WEEKDAY_LABELS = {
  en: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
  ja: ["月", "火", "水", "木", "金", "土", "日"]
};

const AREA_LABELS = {
  en: {
    "英語": "English",
    "仕事": "Work",
    "心体": "Mind & Body",
    "健康": "Health",
    "人間性": "Character"
  }
};

export function normalizeLanguage(value) {
  return LANGUAGES.includes(value) ? value : DEFAULT_LANGUAGE;
}

export function t(language, key, values = {}) {
  const template = STRINGS[normalizeLanguage(language)][key] ?? STRINGS[DEFAULT_LANGUAGE][key] ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name) => (name in values ? String(values[name]) : match));
}

export function getWeekdays(language) {
  return WEEKDAY_LABELS[normalizeLanguage(language)];
}

export function getAreaLabel(area, language) {
  return AREA_LABELS[normalizeLanguage(language)]?.[area] ?? area;
}

// English mode reads `<field>En` when present and falls back to the Japanese source field.
export function localize(item, field, language) {
  if (!item) return "";
  if (normalizeLanguage(language) === "en") {
    const english = item[`${field}En`];
    if (typeof english === "string" && english.trim()) return english;
  }
  return item[field];
}

export function loadLanguage(storage = globalThis.localStorage) {
  try {
    return normalizeLanguage(storage?.getItem(LANGUAGE_KEY));
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

export function saveLanguage(language, storage = globalThis.localStorage) {
  const normalized = normalizeLanguage(language);
  try {
    storage?.setItem(LANGUAGE_KEY, normalized);
  } catch {
    // The choice still applies to the current page when storage is unavailable.
  }
  return normalized;
}

// Fills `data-i18n` text, `data-i18n-aria-label` and `data-i18n-content` attributes on a page.
export function applyStaticText(root, language) {
  root.documentElement.lang = normalizeLanguage(language);
  for (const element of root.querySelectorAll("[data-i18n]")) {
    element.textContent = t(language, element.dataset.i18n);
  }
  for (const element of root.querySelectorAll("[data-i18n-aria-label]")) {
    element.setAttribute("aria-label", t(language, element.dataset.i18nAriaLabel));
  }
  for (const element of root.querySelectorAll("[data-i18n-content]")) {
    element.setAttribute("content", t(language, element.dataset.i18nContent));
  }
}

// Wires the EN/JA segmented control; `onChange` runs after the choice is saved.
export function setupLanguageSwitch(root, language, onChange) {
  const buttons = [...root.querySelectorAll("[data-language]")];
  const sync = (current) => {
    for (const button of buttons) {
      const active = button.dataset.language === current;
      button.dataset.active = String(active);
      button.setAttribute("aria-pressed", String(active));
    }
  };
  sync(language);
  for (const button of buttons) {
    button.addEventListener("click", () => {
      const next = saveLanguage(button.dataset.language);
      sync(next);
      onChange(next);
    });
  }
}
