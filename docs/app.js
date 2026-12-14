import {
  formatMonthDay,
  getActionDisplay,
  getAutomaticSelection,
  getDateInTimeZone,
  getPlanUrl,
  getWeekDates,
  resolveStoredState,
  serializeStored,
  setCheck
} from "./checklist-core.mjs?v=20261214-1";
import { LIBRARIES } from "./note-core.mjs?v=20261130-1";
import {
  applyStaticText,
  getAreaLabel,
  getWeekdays,
  loadLanguage,
  localize,
  setupLanguageSwitch,
  t
} from "./i18n.mjs?v=20261130-1";

const AVAILABLE_WEEKS = Array.from({ length: 12 }, (_, index) => index + 1);
const AREA_ORDER = ["英語", "仕事", "心体", "健康", "人間性"];
const SYNC_API = document.querySelector('meta[name="sync-api"]')?.content.replace(/\/$/, "") ?? "";
const SESSION_KEY = "12-week-year:github-session:v1";
const SYNC_DELAY_MS = 2500;

const elements = {
  app: document.querySelector("#app"),
  error: document.querySelector("#error"),
  week: document.querySelector("#week-label"),
  period: document.querySelector("#period"),
  weeks: document.querySelector("#week-tabs"),
  tabs: document.querySelector("#day-tabs"),
  checklist: document.querySelector("#checklist"),
  syncStatus: document.querySelector("#sync-status"),
  syncDetail: document.querySelector("#sync-detail"),
  save: document.querySelector("#save")
};

const plans = new Map();
const states = new Map();
const meta = new Map();
let plan;
let dates;
let state;
let activeDate;
let activeDayIndex = 0;
let syncTimer;
let syncing = false;
let language = loadLanguage();
// Each part is a message key, [key, values], or { text } for raw server/browser messages.
let syncCopy = { status: "savedLocally", detail: "syncAfterConnect" };
const librarySheet = { refresh: () => {} };

function getSession() {
  return localStorage.getItem(SESSION_KEY);
}

function formatCopy(part) {
  if (part && typeof part === "object" && !Array.isArray(part)) return part.text;
  const [key, values] = Array.isArray(part) ? part : [part];
  return t(language, key, values);
}

function renderSyncCopy() {
  elements.syncStatus.textContent = formatCopy(syncCopy.status);
  elements.syncDetail.textContent = formatCopy(syncCopy.detail);
}

function setSyncCopy(status, detail) {
  syncCopy = { status, detail };
  renderSyncCopy();
}

function syncError(key) {
  return Object.assign(new Error(key), { i18nKey: key });
}

function captureOAuthSession() {
  const params = new URLSearchParams(location.hash.slice(1));
  const session = params.get("session");
  if (!session) return;
  localStorage.setItem(SESSION_KEY, session);
  history.replaceState(null, "", `${location.pathname}${location.search}`);
}

function updateSyncButton() {
  if (!SYNC_API) {
    elements.save.disabled = true;
    elements.save.textContent = t(language, "syncSetupNeeded");
    setSyncCopy("savedLocally", "syncNotConfigured");
    return;
  }
  if (plan?.status === "completed") {
    elements.save.disabled = true;
    elements.save.textContent = t(language, "completed");
    return;
  }
  if (plan?.status !== "active") {
    elements.save.disabled = true;
    elements.save.textContent = t(language, "notPlanned");
    return;
  }
  elements.save.disabled = false;
  elements.save.textContent = t(language, getSession() ? "syncNow" : "connectGitHub");
}

async function syncCurrentState({ keepalive = false } = {}) {
  clearTimeout(syncTimer);
  if (!SYNC_API || syncing || plan?.status !== "active") return;
  const session = getSession();
  if (!session) {
    setSyncCopy("savedLocally", "connectToSync");
    updateSyncButton();
    return;
  }

  syncing = true;
  elements.save.disabled = true;
  const syncWeek = plan.week;
  const sentState = states.get(syncWeek);
  setSyncCopy("syncing", ["savingWeek", { week: syncWeek }]);
  try {
    const response = await fetch(`${SYNC_API}/api/sync`, {
      method: "POST",
      keepalive,
      headers: { "Authorization": `Bearer ${session}`, "Content-Type": "application/json" },
      body: JSON.stringify({ week: syncWeek, state: sentState })
    });
    if (response.status === 401) {
      localStorage.removeItem(SESSION_KEY);
      throw syncError("reconnect");
    }
    const result = await response.json();
    if (!response.ok) throw result.error ? new Error(result.error) : syncError("syncFailed");
    // 同期中に新しい変更がなければ未同期フラグを下ろす(あれば次の同期で送る)
    if (states.get(syncWeek) === sentState) persist(syncWeek, false);
    setSyncCopy("synced", result.changed ? "readmeUpdated" : "noChanges");
  } catch (error) {
    setSyncCopy("savedLocallyOnly", error.i18nKey ?? { text: error.message });
  } finally {
    syncing = false;
    updateSyncButton();
  }
}

function scheduleSync() {
  clearTimeout(syncTimer);
  if (!SYNC_API || plan?.status !== "active") return;
  setSyncCopy("savedLocally", getSession() ? "syncingSoon" : "connectionNeeded");
  syncTimer = setTimeout(syncCurrentState, SYNC_DELAY_MS);
}

async function checkConnection() {
  const session = getSession();
  if (!SYNC_API || !session) return updateSyncButton();
  try {
    const response = await fetch(`${SYNC_API}/api/status`, {
      headers: { "Authorization": `Bearer ${session}` }
    });
    if (!response.ok) throw new Error();
    const result = await response.json();
    setSyncCopy("connected", ["syncingAs", { login: result.login }]);
  } catch {
    localStorage.removeItem(SESSION_KEY);
    setSyncCopy("savedLocally", "reconnect");
  }
  updateSyncButton();
}

function storageKey(week = plan.week, version = 2) {
  return `12-week-year:week-${week}:checks:v${version}`;
}

function loadStoredState(week) {
  for (const version of [2, 1]) {
    try {
      const value = JSON.parse(localStorage.getItem(storageKey(week, version)));
      if (value) return value;
    } catch {
      // 壊れた値は無視して次の形式を試す
    }
  }
  return null;
}

function persist(week = plan.week, dirty = meta.get(week).dirty) {
  meta.get(week).dirty = dirty;
  try {
    localStorage.setItem(storageKey(week), JSON.stringify(serializeStored(states.get(week), meta.get(week).base, dirty)));
  } catch {
    setSyncCopy("saveFailed", "checkStorage");
  }
}

// ページを閉じる・別アプリへ切り替える直前に、未同期の変更があれば即座に送る
function flushPendingSync() {
  const dirty = plan && meta.get(plan.week)?.dirty;
  if (!dirty || !SYNC_API || !getSession() || plan.status !== "active" || syncing) return;
  syncCurrentState({ keepalive: true });
}

function renderWeeks() {
  elements.weeks.replaceChildren(...AVAILABLE_WEEKS.map((week) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "week-tab";
    button.dataset.active = String(week === plan.week);
    button.setAttribute("aria-pressed", String(week === plan.week));
    button.textContent = `Week ${week}`;
    button.addEventListener("click", () => selectWeek(week));
    return button;
  }));
}

function renderTabs() {
  const weekdays = getWeekdays(language);
  elements.tabs.replaceChildren(...dates.map((date, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "day-tab";
    button.dataset.active = String(date === activeDate);
    button.setAttribute("aria-pressed", String(date === activeDate));
    button.innerHTML = `<span>${weekdays[index]}</span><small>${formatMonthDay(date)}</small>`;
    button.addEventListener("click", () => {
      activeDayIndex = index;
      activeDate = date;
      render();
    });
    return button;
  }));
}

function renderChecklist() {
  const extraAreas = [...new Set(plan.actions.map((action) => action.area))].filter((area) => !AREA_ORDER.includes(area));
  const groups = [...AREA_ORDER, ...extraAreas].map((area) => {
    const actions = plan.actions.filter((action) => action.area === area);
    if (actions.length === 0) return null;

    const section = document.createElement("section");
    section.className = "area";
    const title = document.createElement("h3");
    title.textContent = getAreaLabel(area, language);
    section.append(title);

    for (const action of actions) {
      const label = document.createElement("label");
      label.className = "check-row";
      label.dataset.checked = String(Boolean(state?.[activeDate]?.[action.id]));
      const input = document.createElement("input");
      input.type = "checkbox";
      input.checked = Boolean(state?.[activeDate]?.[action.id]);
      const content = document.createElement("span");
      content.className = "check-content";
      const title = document.createElement("strong");
      title.className = "action-title";
      title.textContent = localize(action, "title", language);
      const meta = document.createElement("span");
      meta.className = "action-meta";

      const createMetric = (labelText, className = "") => {
        const metric = document.createElement("span");
        metric.className = `action-metric ${className}`.trim();
        const label = document.createElement("small");
        label.textContent = labelText;
        const value = document.createElement("b");
        metric.append(label, value);
        meta.append(metric);
        return value;
      };
      const frequency = createMetric("Frequency");
      const progress = createMetric("Progress", "progress-metric");

      const updateProgress = () => {
        const display = getActionDisplay(state, action);
        frequency.textContent = display.frequency;
        progress.textContent = display.progress;
        progress.parentElement.dataset.completed = String(display.completed);
      };

      input.addEventListener("change", () => {
        state = setCheck(state, activeDate, action.id, input.checked);
        states.set(plan.week, state);
        persist(plan.week, true);
        label.dataset.checked = String(input.checked);
        updateProgress();
        scheduleSync();
      });
      updateProgress();
      content.append(title, meta);
      label.append(input, content);
      section.append(label);
    }
    return section;
  }).filter(Boolean);
  if (groups.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-actions";
    empty.textContent = t(language, "emptyActions");
    elements.checklist.replaceChildren(empty);
    return;
  }
  elements.checklist.replaceChildren(...groups);
}

function render() {
  if (!plan || !state || !dates) return;
  renderWeeks();
  renderTabs();
  renderChecklist();
}

function selectWeek(week) {
  if (week === plan.week) return;
  plan = plans.get(week);
  state = states.get(week);
  dates = getWeekDates(plan);
  activeDate = dates[activeDayIndex];
  elements.week.textContent = `Week ${plan.week}`;
  elements.period.textContent = `${formatMonthDay(plan.startDate)} – ${formatMonthDay(plan.endDate)}`;
  updateSyncButton();
  render();
}

async function start() {
  try {
    captureOAuthSession();
    const loadedPlans = await Promise.all(AVAILABLE_WEEKS.map(async (week) => {
      const response = await fetch(getPlanUrl(week), { cache: "no-cache" });
      if (!response.ok) throw new Error(`Week ${week} unavailable`);
      return response.json();
    }));

    for (const loadedPlan of loadedPlans) {
      plans.set(loadedPlan.week, loadedPlan);
      const resolved = resolveStoredState(loadedPlan, loadStoredState(loadedPlan.week), Boolean(getSession()));
      states.set(loadedPlan.week, resolved.state);
      meta.set(loadedPlan.week, { base: resolved.base, dirty: resolved.dirty });
      persist(loadedPlan.week, resolved.dirty);
    }

    const today = getDateInTimeZone(new Date(), "America/Vancouver");
    const selection = getAutomaticSelection(loadedPlans, today);
    activeDayIndex = selection.dayIndex;
    plan = plans.get(selection.week) ?? loadedPlans.find((loadedPlan) => loadedPlan.status === "active") ?? loadedPlans.at(-1);
    state = states.get(plan.week);
    dates = getWeekDates(plan);
    if (!dates[activeDayIndex]) activeDayIndex = 0;
    activeDate = dates[activeDayIndex];
    elements.week.textContent = `Week ${plan.week}`;
    elements.period.textContent = `${formatMonthDay(plan.startDate)} – ${formatMonthDay(plan.endDate)}`;
    elements.save.addEventListener("click", () => {
      if (!getSession()) {
        location.assign(`${SYNC_API}/auth/login`);
        return;
      }
      syncCurrentState();
    });
    elements.app.hidden = false;
    render();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flushPendingSync();
    });
    window.addEventListener("pagehide", flushPendingSync);
    navigator.storage?.persist?.().catch(() => {});
    await checkConnection();
    if (meta.get(plan.week)?.dirty && getSession()) scheduleSync();
  } catch (error) {
    showStartupError(error);
  }
}

// 読み込みに失敗したら、原因が分かるようにエラー表示を必ず出す
function showStartupError(error) {
  console.error("12 Week Year: failed to start", error);
  if (!elements.error) return;
  elements.error.hidden = false;
  const detail = error?.message ? ` (${error.message})` : "";
  if (detail && !elements.error.textContent.includes(detail)) elements.error.textContent += detail;
}

window.addEventListener("error", (event) => {
  if (!plan) showStartupError(event.error ?? new Error(event.message));
});
window.addEventListener("unhandledrejection", (event) => {
  if (!plan) showStartupError(event.reason);
});

function applyLanguage(next) {
  language = next;
  applyStaticText(document, language);
  renderSyncCopy();
  updateSyncButton();
  librarySheet.refresh();
  render();
}

function setupLibrarySheet() {
  const backdrop = document.querySelector("#library-sheet");
  const title = document.querySelector("#library-sheet-title");
  const list = document.querySelector("#library-sheet-list");
  const close = document.querySelector("#library-sheet-close");
  let lastTrigger = null;
  let openLibrary = null;

  function renderSheet(library) {
    title.textContent = localize(library, "title", language);
    list.replaceChildren(...library.items.map((entry) => {
      const link = document.createElement("a");
      link.className = "library-sheet-item";
      link.href = `./library.html?type=${encodeURIComponent(library.id)}&id=${encodeURIComponent(entry.id)}`;
      const text = document.createElement("span");
      text.className = "library-sheet-item-text";
      const name = document.createElement("strong");
      name.textContent = localize(entry, "title", language);
      const detail = document.createElement("span");
      detail.textContent = localize(entry, "description", language);
      text.append(name, detail);
      const chevron = document.createElement("span");
      chevron.className = "library-sheet-chevron";
      chevron.setAttribute("aria-hidden", "true");
      chevron.textContent = "›";
      link.append(text, chevron);
      return link;
    }));
  }

  function openSheet(library, trigger) {
    lastTrigger = trigger;
    openLibrary = library;
    renderSheet(library);
    backdrop.hidden = false;
    document.body.classList.add("sheet-open");
    requestAnimationFrame(() => backdrop.classList.add("is-open"));
    close.focus({ preventScroll: true });
  }

  function closeSheet() {
    if (backdrop.hidden) return;
    openLibrary = null;
    backdrop.classList.remove("is-open");
    document.body.classList.remove("sheet-open");
    const finish = () => {
      backdrop.hidden = true;
      lastTrigger?.focus({ preventScroll: true });
    };
    const sheet = backdrop.firstElementChild;
    sheet.addEventListener("transitionend", finish, { once: true });
    setTimeout(finish, 300);
  }

  for (const button of document.querySelectorAll(".library-open")) {
    const library = LIBRARIES[button.dataset.library];
    if (!library) continue;
    button.addEventListener("click", () => openSheet(library, button));
  }

  librarySheet.refresh = () => {
    if (openLibrary) renderSheet(openLibrary);
  };

  close.addEventListener("click", closeSheet);
  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) closeSheet();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeSheet();
  });
}

applyStaticText(document, language);
renderSyncCopy();
setupLanguageSwitch(document, language, applyLanguage);
setupLibrarySheet();
start();
