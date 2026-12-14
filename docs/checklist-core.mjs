export const WEEKDAYS = ["月", "火", "水", "木", "金", "土", "日"];

export function getPlanUrl(week, base = "./plans") {
  if (!Number.isInteger(week) || week < 1) throw new TypeError("week must be a positive integer");
  return `${base}/week-${String(week).padStart(2, "0")}.json`;
}

export function chooseInitialWeek(plans, requestedWeek) {
  const weeks = plans.map((plan) => plan.week).filter(Number.isInteger);
  if (weeks.includes(requestedWeek)) return requestedWeek;
  return Math.max(...weeks);
}

export function getDateInTimeZone(now, timeZone = "America/Vancouver") {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function getDayIndex(date) {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return (day + 6) % 7;
}

export function formatMonthDay(date) {
  const value = new Date(`${date}T12:00:00Z`);
  return `${value.getUTCMonth() + 1}/${value.getUTCDate()}`;
}

const hasActions = (plan) => Array.isArray(plan?.actions) && plan.actions.length > 0;
const byStart = (a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : a.week - b.week);

// 今日がどのプランにも入らないとき(休み週など)に表示する週を選ぶ。
// - 次に始まる、アクションのある週を優先する(アクションが空の未来の週は選ばない)
// - それがなければ、アクションのある週のうち一番近いもの(同じ距離ならactiveな週)
// - それもなければ従来どおり最新の週
function chooseFallbackPlan(plans, date) {
  const valid = plans.filter((plan) => plan && Number.isInteger(plan.week));
  const upcoming = valid
    .filter((plan) => typeof plan.startDate === "string" && plan.startDate > date && hasActions(plan))
    .sort(byStart);
  if (upcoming.length > 0) return upcoming[0];

  const withActions = valid.filter(hasActions);
  if (withActions.length > 0) {
    const distance = (plan) => {
      if (typeof plan.endDate === "string" && plan.endDate < date) return Date.parse(date) - Date.parse(plan.endDate);
      if (typeof plan.startDate === "string" && plan.startDate > date) return Date.parse(plan.startDate) - Date.parse(date);
      return 0;
    };
    return [...withActions].sort((a, b) =>
      distance(a) - distance(b)
      || Number(b.status === "active") - Number(a.status === "active")
      || b.week - a.week
    )[0];
  }
  const latest = chooseInitialWeek(valid);
  return valid.find((plan) => plan.week === latest);
}

export function getAutomaticSelection(plans, date) {
  const list = Array.isArray(plans) ? plans : [];
  const matchingPlan = list.find((plan) => plan?.startDate <= date && date <= plan?.endDate);
  const selected = matchingPlan ?? chooseFallbackPlan(list, date);
  return {
    week: selected?.week ?? chooseInitialWeek(list),
    dayIndex: getDayIndex(date)
  };
}

export function getWeekDates(plan) {
  const start = new Date(`${plan.startDate}T12:00:00Z`);
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setUTCDate(date.getUTCDate() + index);
    return date.toISOString().slice(0, 10);
  });
}

export function createInitialState(plan) {
  const dates = getWeekDates(plan);
  const actions = Array.isArray(plan?.actions) ? plan.actions.filter((action) => action && typeof action.id === "string") : [];
  return Object.fromEntries(
    dates.map((date) => [
      date,
      Object.fromEntries(
        actions.map((action) => [action.id, Array.isArray(action.completedDays) && action.completedDays.includes(date)])
      )
    ])
  );
}

export function mergeStoredState(plan, stored) {
  const initial = createInitialState(plan);
  if (!stored || typeof stored !== "object") return initial;

  for (const [date, actions] of Object.entries(initial)) {
    const storedDay = stored[date];
    if (!storedDay || typeof storedDay !== "object") continue;
    for (const actionId of Object.keys(actions)) {
      if (typeof storedDay[actionId] === "boolean") {
        actions[actionId] = storedDay[actionId];
      }
    }
  }
  return initial;
}

const sameState = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// 端末に保存する形式。state=チェック状態、base=最後に見たGitHub(plan)の状態、dirty=未同期の変更あり
export function serializeStored(state, base, dirty) {
  return { v: 2, state, base, dirty: Boolean(dirty) };
}

// 端末の保存値とGitHub(plan)の値から、開いたときのチェック状態を決める。
// - 旧形式(v1)の保存値や未同期の変更は端末の値を優先し、消さない
// - 同期済みでも、デプロイ待ちでplanが古いままなら端末の値を優先する
// - planが前回から更新されていれば(同期結果の反映や他端末の変更)planを採用する
export function resolveStoredState(plan, stored, connected) {
  const remote = createInitialState(plan);
  if (!stored || typeof stored !== "object" || Array.isArray(stored)) return { state: remote, base: remote, dirty: false };
  try {
    return resolveStoredStateUnsafe(plan, stored, connected, remote);
  } catch {
    // 端末の保存値が想定外の形でも、プランの値で表示を続ける
    return { state: remote, base: remote, dirty: false };
  }
}

function resolveStoredStateUnsafe(plan, stored, connected, remote) {

  const isV2 = stored.v === 2 && stored.state && typeof stored.state === "object" && !Array.isArray(stored.state);
  const local = mergeStoredState(plan, isV2 ? stored.state : stored);
  const base = isV2 && stored.base && typeof stored.base === "object" ? mergeStoredState(plan, stored.base) : remote;
  const dirty = isV2 ? Boolean(stored.dirty) : true;

  if (dirty || !connected) return { state: local, base, dirty: dirty || !connected };
  if (!sameState(remote, base)) return { state: remote, base: remote, dirty: false };
  return { state: local, base, dirty: false };
}

export function setCheck(state, date, actionId, checked) {
  if (!(date in state) || !(actionId in state[date])) return state;
  return {
    ...state,
    [date]: { ...state[date], [actionId]: Boolean(checked) }
  };
}

export function countChecks(state, date) {
  const values = date ? Object.values(state[date] ?? {}) : Object.values(state).flatMap(Object.values);
  return { checked: values.filter(Boolean).length, total: values.length };
}

export function getActionProgress(state, action) {
  const checked = Object.values(state).filter((actions) => actions?.[action.id] === true).length;
  const target = action.targetPerWeek;
  const required = Math.ceil(target * 0.85);
  return { checked, target, required, met: checked >= required };
}

export function getActionDisplay(state, action) {
  const progress = getActionProgress(state, action);
  const percentage = progress.target > 0
    ? Math.min(100, Math.round((progress.checked / progress.target) * 100))
    : 0;
  return {
    frequency: `${progress.target} ${progress.target === 1 ? "time" : "times"}`,
    progress: progress.met ? "Completed" : `${percentage}%`,
    completed: progress.met
  };
}
