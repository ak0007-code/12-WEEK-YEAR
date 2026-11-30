import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

import {
  DEFAULT_LANGUAGE,
  LANGUAGE_KEY,
  STRINGS,
  getAreaLabel,
  getWeekdays,
  loadLanguage,
  localize,
  normalizeLanguage,
  saveLanguage,
  t
} from "../docs/i18n.mjs";
import { LIBRARIES, NOTES, getLibraryItemUrl, hasEnglishVersion } from "../docs/note-core.mjs";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value))
  };
}

test("English is the default and unknown languages fall back to it", () => {
  assert.equal(DEFAULT_LANGUAGE, "en");
  assert.equal(normalizeLanguage("ja"), "ja");
  assert.equal(normalizeLanguage("fr"), "en");
  assert.equal(normalizeLanguage(null), "en");
});

test("the chosen language is remembered in storage", () => {
  const storage = memoryStorage();
  assert.equal(loadLanguage(storage), "en");
  assert.equal(saveLanguage("ja", storage), "ja");
  assert.equal(storage.getItem(LANGUAGE_KEY), "ja");
  assert.equal(loadLanguage(storage), "ja");
  const broken = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("blocked"); } };
  assert.equal(loadLanguage(broken), "en");
  assert.equal(saveLanguage("ja", broken), "ja");
});

test("messages are translated with placeholders and both languages define the same keys", () => {
  assert.equal(t("en", "savingWeek", { week: 10 }), "Saving changes for Week 10");
  assert.equal(t("ja", "savingWeek", { week: 10 }), "Week 10の変更を保存しています");
  assert.equal(t("en", "syncingAs", { login: "octocat" }), "Syncing to the README as octocat");
  assert.equal(t("en", "unknown-key"), "unknown-key");
  assert.deepEqual(Object.keys(STRINGS.ja).sort(), Object.keys(STRINGS.en).sort());
});

test("weekdays and areas are shown in English without changing the stored Japanese area", () => {
  assert.deepEqual(getWeekdays("en"), ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]);
  assert.deepEqual(getWeekdays("ja"), ["月", "火", "水", "木", "金", "土", "日"]);
  assert.equal(getAreaLabel("英語", "en"), "English");
  assert.equal(getAreaLabel("心体", "en"), "Mind & Body");
  assert.equal(getAreaLabel("人間性", "en"), "Character");
  assert.equal(getAreaLabel("英語", "ja"), "英語");
  assert.equal(getAreaLabel("新分野", "en"), "新分野");
});

test("localize prefers the English field and falls back to Japanese", () => {
  const action = { title: "運動する", titleEn: "Exercise" };
  assert.equal(localize(action, "title", "en"), "Exercise");
  assert.equal(localize(action, "title", "ja"), "運動する");
  assert.equal(localize({ title: "運動する" }, "title", "en"), "運動する");
  assert.equal(localize({ title: "運動する", titleEn: "  " }, "title", "en"), "運動する");
});

test("every action in every plan has an English title", async () => {
  const files = (await readdir(new URL("../plans/", import.meta.url))).filter((name) => /^week-\d{2}\.json$/.test(name));
  assert.equal(files.length, 12);
  for (const file of files) {
    const plan = JSON.parse(await readFile(new URL(`../plans/${file}`, import.meta.url), "utf8"));
    for (const action of plan.actions) {
      assert.equal(typeof action.titleEn, "string", `${file} ${action.id} needs titleEn`);
      assert.doesNotMatch(action.titleEn, /[\u3040-\u30ff\u4e00-\u9fff]/, `${file} ${action.id} titleEn has Japanese`);
      assert.notEqual(getAreaLabel(action.area, "en"), action.area, `${file} ${action.id} area needs an English label`);
    }
  }
});

test("every note has an English version that exists in notes/en", async () => {
  for (const note of NOTES) {
    assert.ok(hasEnglishVersion(note), `${note.id} needs fileNameEn`);
    assert.ok(note.titleEn && note.descriptionEn, `${note.id} needs titleEn and descriptionEn`);
    const markdown = await readFile(new URL(`../notes/en/${note.fileNameEn}`, import.meta.url), "utf8");
    assert.doesNotMatch(markdown, /[\u3040-\u30ff\u4e00-\u9fff]/, `${note.fileNameEn} has Japanese`);
  }
});

test("note URLs switch to the English folder only when a translation exists", () => {
  const notes = LIBRARIES.notes;
  assert.equal(getLibraryItemUrl(notes, NOTES[0], "en"), "./notes/en/character.md");
  assert.equal(getLibraryItemUrl(notes, NOTES[0], "ja"), "./notes/%E4%BA%BA%E9%96%93%E6%80%A7.md");
  assert.equal(getLibraryItemUrl(notes, NOTES[0]), "./notes/%E4%BA%BA%E9%96%93%E6%80%A7.md");
  const insights = LIBRARIES.insights;
  assert.equal(getLibraryItemUrl(insights, insights.items[0], "en"), "./insights/Health.md");
});

test("the Pages build publishes the English notes", async () => {
  const workflow = await readFile(new URL("../.github/workflows/deploy-checklist-pages.yml", import.meta.url), "utf8");
  assert.match(workflow, /cp notes\/en\/\*\.md _site\/notes\/en\//);
});
