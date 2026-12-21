import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test from "node:test";

import {
  chooseInitialWeek,
  countChecks,
  createInitialState,
  formatMonthDay,
  getActionDisplay,
  getAutomaticSelection,
  getActionProgress,
  getDateInTimeZone,
  getDayIndex,
  getPlanUrl,
  getWeekDates,
  mergeStoredState,
  resolveStoredState,
  serializeStored,
  setCheck
} from "../docs/checklist-core.mjs";

const plan = JSON.parse(await readFile(new URL("../archive/cycle-01/plans/week-08.json", import.meta.url), "utf8"));
const currentPlanFiles = (await readdir(new URL("../plans/", import.meta.url)).catch(() => []))
  .filter((name) => /^week-\d{2}\.json$/.test(name));

test("Week 1 through 12 use zero-padded plan URLs", () => {
  assert.equal(getPlanUrl(1), "./plans/week-01.json");
  assert.equal(getPlanUrl(9), "./plans/week-09.json");
  assert.equal(getPlanUrl(10), "./plans/week-10.json");
  assert.equal(getPlanUrl(12), "./plans/week-12.json");
  assert.throws(() => getPlanUrl(0), /positive integer/);
});

test("the Cycle 1 archive keeps all twelve weeks completed", async () => {
  const archived = await Promise.all(Array.from({ length: 12 }, (_, index) => index + 1).map(async (week) =>
    JSON.parse(await readFile(new URL(`../archive/cycle-01/plans/week-${String(week).padStart(2, "0")}.json`, import.meta.url), "utf8"))
  ));
  assert.deepEqual(archived.map(({ week }) => week), Array.from({ length: 12 }, (_, index) => index + 1));
  assert.equal(archived[0].startDate, "2026-06-29");
  assert.equal(archived[11].endDate, "2026-09-20");
  assert.ok(archived.every(({ status }) => status === "completed"));
});

test("exactly one week is active so the checklist can sync", async (t) => {
  if (currentPlanFiles.length === 0) return t.skip("no plans until the next cycle starts");
  const plans = await Promise.all(currentPlanFiles.map(async (name) =>
    JSON.parse(await readFile(new URL(`../plans/${name}`, import.meta.url), "utf8"))
  ));
  assert.equal(plans.filter(({ status }) => status === "active").length, 1);
});

test("the requested week is selected when available, otherwise the latest week is used", () => {
  const plans = [{ week: 1 }, { week: 4 }, { week: 8 }];
  assert.equal(chooseInitialWeek(plans, 4), 4);
  assert.equal(chooseInitialWeek(plans, 9), 8);
  assert.equal(chooseInitialWeek(plans, 0), 8);
});

test("Vancouver date changes at local midnight, not UTC midnight", () => {
  assert.equal(getDateInTimeZone(new Date("2026-08-17T06:30:00Z")), "2026-08-16");
  assert.equal(getDateInTimeZone(new Date("2026-08-17T07:30:00Z")), "2026-08-17");
});

test("weekday tabs format the date from the plan without a timezone shift", () => {
  assert.equal(formatMonthDay("2026-06-29"), "6/29");
  assert.equal(formatMonthDay("2026-07-01"), "7/1");
  assert.equal(formatMonthDay("2026-08-23"), "8/23");
});

test("the current Vancouver date selects its week and weekday", () => {
  const plans = [
    { week: 7, startDate: "2026-08-10", endDate: "2026-08-16" },
    { week: 8, startDate: "2026-08-17", endDate: "2026-08-23" }
  ];
  assert.deepEqual(getAutomaticSelection(plans, "2026-08-16"), { week: 7, dayIndex: 6 });
  assert.deepEqual(getAutomaticSelection(plans, "2026-08-17"), { week: 8, dayIndex: 0 });
  assert.equal(getDayIndex("2026-08-22"), 5);
});

test("a date without a plan uses the latest week and today's weekday", () => {
  const plans = [
    { week: 7, startDate: "2026-08-10", endDate: "2026-08-16" },
    { week: 8, startDate: "2026-08-17", endDate: "2026-08-23" }
  ];
  assert.deepEqual(getAutomaticSelection(plans, "2026-08-24"), { week: 8, dayIndex: 0 });
});

test("Week 8 starts from the 46 imported Notion checks", () => {
  const state = createInitialState(plan);
  assert.equal(countChecks(state).checked, 46);
  assert.equal(countChecks(state).total, 98);
  assert.equal(getWeekDates(plan).length, 7);
});

test("a check changes locally without mutating the previous state", () => {
  const state = createInitialState(plan);
  const next = setCheck(state, "2026-08-17", "week-08-action-02", true);
  assert.equal(state["2026-08-17"]["week-08-action-02"], false);
  assert.equal(next["2026-08-17"]["week-08-action-02"], true);
  assert.equal(countChecks(next).checked, 47);
});

test("action progress reports when the weekly target is met", () => {
  const action = plan.actions.find(({ targetPerWeek }) => targetPerWeek === 2);
  const dates = getWeekDates(plan);
  const state = Object.fromEntries(dates.map((date) => [date, { [action.id]: false }]));
  const initial = getActionProgress(state, action);
  assert.equal(initial.checked, 0);
  assert.equal(initial.target, 2);

  let next = state;
  for (const date of dates.slice(0, 2)) {
    next = setCheck(next, date, action.id, true);
  }
  assert.deepEqual(getActionProgress(next, action), { checked: 2, target: 2, required: 2, met: true });
});

test("six of seven checks meets the 85 percent achievement rule", () => {
  const action = { id: "daily", targetPerWeek: 7 };
  const dates = getWeekDates(plan);
  const state = Object.fromEntries(
    dates.map((date, index) => [date, { daily: index < 6 }])
  );
  assert.deepEqual(getActionProgress(state, action), {
    checked: 6,
    target: 7,
    required: 6,
    met: true
  });
});

test("action display exposes English frequency and percentage or completion", () => {
  const action = { id: "daily", area: "英語", targetPerWeek: 5 };
  const dates = getWeekDates(plan);
  const state = Object.fromEntries(
    dates.map((date, index) => [date, { daily: index < 3 }])
  );
  assert.deepEqual(getActionDisplay(state, action), {
    frequency: "5 times",
    progress: "60%",
    completed: false
  });

  const completed = setCheck(setCheck(state, dates[3], "daily", true), dates[4], "daily", true);
  assert.equal(getActionDisplay(completed, action).progress, "Completed");
  assert.equal(getActionDisplay(state, { ...action, targetPerWeek: 1 }).frequency, "1 time");
});

test("stored values are limited to known dates and actions", () => {
  const state = mergeStoredState(plan, {
    "2026-08-17": { "week-08-action-02": true, unknown: true },
    "2099-01-01": { "week-08-action-02": true }
  });
  assert.equal(state["2026-08-17"]["week-08-action-02"], true);
  assert.equal(state["2026-08-17"].unknown, undefined);
  assert.equal(state["2099-01-01"], undefined);
});

const firstAction = plan.actions[0].id;
const day = "2026-08-17";
const withCheck = (state, value) => setCheck(state, day, firstAction, value);

test("unsynced device checks survive reopening even when connected to GitHub", () => {
  const remote = createInitialState(plan);
  const checked = withCheck(remote, !remote[day][firstAction]);
  const stored = serializeStored(checked, remote, true);
  for (const connected of [true, false]) {
    const resolved = resolveStoredState(plan, JSON.parse(JSON.stringify(stored)), connected);
    assert.equal(resolved.state[day][firstAction], checked[day][firstAction]);
    assert.equal(resolved.dirty, true);
  }
});

test("legacy v1 device state is kept as unsynced", () => {
  const remote = createInitialState(plan);
  const legacy = withCheck(remote, !remote[day][firstAction]);
  const resolved = resolveStoredState(plan, legacy, true);
  assert.equal(resolved.state[day][firstAction], legacy[day][firstAction]);
  assert.equal(resolved.dirty, true);
});

test("a synced check is kept while the deployed plan is still stale", () => {
  const remote = createInitialState(plan);
  const checked = withCheck(remote, !remote[day][firstAction]);
  const resolved = resolveStoredState(plan, serializeStored(checked, remote, false), true);
  assert.equal(resolved.state[day][firstAction], checked[day][firstAction]);
});

test("a newer deployed plan wins over a synced device copy", () => {
  const remote = createInitialState(plan);
  const oldBase = withCheck(remote, !remote[day][firstAction]);
  const resolved = resolveStoredState(plan, serializeStored(oldBase, oldBase, false), true);
  assert.deepEqual(resolved.state, remote);
  assert.equal(resolved.dirty, false);
});

test("no stored state starts from the plan", () => {
  const resolved = resolveStoredState(plan, null, true);
  assert.deepEqual(resolved.state, createInitialState(plan));
  assert.equal(resolved.dirty, false);
});

const loadCurrentPlans = () => Promise.all(currentPlanFiles.map(async (name) =>
  JSON.parse(await readFile(new URL(`../plans/${name}`, import.meta.url), "utf8"))
));

test("a skipped week between plans opens the next upcoming week that has actions", async (t) => {
  if (currentPlanFiles.length === 0) return t.skip("no plans until the next cycle starts");
  const plans = await loadCurrentPlans();
  // 2026-12-13 (Vancouver) is the skipped return-to-Japan week: Week 11 starts 12/14, Week 12 is empty
  for (const date of ["2026-12-07", "2026-12-10", "2026-12-13"]) {
    assert.equal(getAutomaticSelection(plans, date).week, 11, date);
  }
  assert.equal(getAutomaticSelection(plans, "2026-12-13").dayIndex, 6);
});

test("dates inside a plan still open that plan", async (t) => {
  if (currentPlanFiles.length === 0) return t.skip("no plans until the next cycle starts");
  const plans = await loadCurrentPlans();
  assert.deepEqual(getAutomaticSelection(plans, "2026-12-14"), { week: 11, dayIndex: 0 });
  assert.deepEqual(getAutomaticSelection(plans, "2026-12-20"), { week: 11, dayIndex: 6 });
  assert.deepEqual(getAutomaticSelection(plans, "2026-12-03"), { week: 10, dayIndex: 3 });
});

test("a gap skips an empty upcoming week and prefers the next week with actions", () => {
  const plans = [
    { week: 10, startDate: "2026-11-30", endDate: "2026-12-06", status: "completed", actions: [{ id: "a" }] },
    { week: 11, startDate: "2026-12-14", endDate: "2026-12-20", status: "upcoming", actions: [] },
    { week: 12, startDate: "2026-12-21", endDate: "2026-12-27", status: "upcoming", actions: [{ id: "b" }] }
  ];
  assert.equal(getAutomaticSelection(plans, "2026-12-09").week, 12);
});

test("after every plan ends, the nearest week with actions is used instead of an empty last week", () => {
  const plans = [
    { week: 11, startDate: "2026-12-14", endDate: "2026-12-20", status: "active", actions: [{ id: "a" }] },
    { week: 12, startDate: "2026-12-21", endDate: "2026-12-27", status: "upcoming", actions: [] }
  ];
  assert.equal(getAutomaticSelection(plans, "2026-12-30").week, 11);
  const legacy = [
    { week: 7, startDate: "2026-08-10", endDate: "2026-08-16" },
    { week: 8, startDate: "2026-08-17", endDate: "2026-08-23" }
  ];
  assert.deepEqual(getAutomaticSelection(legacy, "2026-08-24"), { week: 8, dayIndex: 0 });
});

test("before the first plan starts, the first week with actions is used", () => {
  const plans = [
    { week: 1, startDate: "2026-09-28", endDate: "2026-10-04", status: "active", actions: [{ id: "a" }] },
    { week: 2, startDate: "2026-10-05", endDate: "2026-10-11", status: "upcoming", actions: [] }
  ];
  assert.equal(getAutomaticSelection(plans, "2026-09-20").week, 1);
});

test("stored state from an older plan with removed actions and old dates does not crash", async (t) => {
  if (!currentPlanFiles.includes("week-11.json")) return t.skip("no week 11");
  const week11 = JSON.parse(await readFile(new URL("../plans/week-11.json", import.meta.url), "utf8"));
  const oldDates = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13"];
  const oldIds = Array.from({ length: 16 }, (_, i) => `week-11-action-${String(i + 1).padStart(2, "0")}`);
  const oldState = Object.fromEntries(oldDates.map((d) => [d, Object.fromEntries(oldIds.map((id) => [id, true]))]));
  const newDates = getWeekDates(week11);
  const mixed = { ...oldState, [newDates[0]]: { "week-11-action-01": true, "week-11-action-04": true, "week-11-action-02": "yes" } };
  const storedValues = [
    { v: 2, state: mixed, base: oldState, dirty: true },
    { v: 2, state: mixed, base: oldState, dirty: false },
    mixed,
    { v: 2, state: { [newDates[0]]: null, [newDates[1]]: "x", [newDates[2]]: [true] }, base: 7, dirty: "y" },
    { v: 2, state: [] },
    [1, 2, 3],
    "garbage",
    42
  ];
  for (const stored of storedValues) {
    for (const connected of [true, false]) {
      const resolved = resolveStoredState(week11, stored, connected);
      assert.deepEqual(Object.keys(resolved.state), newDates);
      for (const d of newDates) {
        assert.deepEqual(Object.keys(resolved.state[d]).sort(), week11.actions.map((a) => a.id).sort());
      }
      assert.equal(resolved.state[newDates[0]]["week-11-action-04"], undefined);
    }
  }
  const kept = resolveStoredState(week11, { v: 2, state: mixed, base: oldState, dirty: true }, true);
  assert.equal(kept.state[newDates[0]]["week-11-action-01"], true);
  // "yes" は真偽値ではないので無視され、プランに記録された値が残る
  const planMonday02 = week11.actions.find((x) => x.id === "week-11-action-02")?.completedDays?.includes(newDates[0]) ?? false;
  assert.equal(kept.state[newDates[0]]["week-11-action-02"], planMonday02);
});

test("a plan without actions or completedDays still builds a state", () => {
  assert.deepEqual(createInitialState({ startDate: "2026-12-21", endDate: "2026-12-27" })["2026-12-21"], {});
  const state = createInitialState({ startDate: "2026-12-14", actions: [{ id: "x" }, null, { id: "y", completedDays: ["2026-12-14"] }] });
  assert.deepEqual(state["2026-12-14"], { x: false, y: true });
});
