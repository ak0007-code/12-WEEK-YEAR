import {
  getLibrary,
  getLibraryItem,
  getLibraryItemUrl,
  hasEnglishVersion,
  hasReadableContent,
  parseNoteMarkdown
} from "./note-core.mjs?v=20261130-1";
import {
  applyStaticText,
  loadLanguage,
  localize,
  setupLanguageSwitch,
  t
} from "./i18n.mjs?v=20261130-1";

const params = new URLSearchParams(location.search);
const library = getLibrary(params.get("type"));
const item = getLibraryItem(library, params.get("id"));
let language = loadLanguage();
let loadToken = 0;

const elements = {
  back: document.querySelector("#library-back"),
  title: document.querySelector("#library-title"),
  menu: document.querySelector("#library-menu"),
  reader: document.querySelector("#library-reader"),
  error: document.querySelector("#library-error"),
  notice: document.querySelector("#library-notice")
};

function appendInlineText(parent, segments) {
  for (const segment of segments) {
    if (segment.href) {
      const link = document.createElement("a");
      link.href = segment.href;
      link.target = "_blank";
      link.rel = "noreferrer";
      link.textContent = segment.text;
      parent.append(link);
    } else if (segment.strong) {
      const strong = document.createElement("strong");
      strong.textContent = segment.text;
      parent.append(strong);
    } else {
      parent.append(document.createTextNode(segment.text));
    }
  }
}

function createTableRow(cells, tag) {
  const tr = document.createElement("tr");
  for (const cell of cells) {
    const cellElement = document.createElement(tag);
    appendInlineText(cellElement, cell);
    tr.append(cellElement);
  }
  return tr;
}

function createBlock(block) {
  let element;
  if (block.type === "table") {
    element = document.createElement("div");
    element.className = "note-table-wrap";
    const table = document.createElement("table");
    table.className = "note-table";
    if (block.header) {
      const thead = document.createElement("thead");
      thead.append(createTableRow(block.header, "th"));
      table.append(thead);
    }
    const tbody = document.createElement("tbody");
    for (const row of block.rows) tbody.append(createTableRow(row, "td"));
    table.append(tbody);
    element.append(table);
    return element;
  }
  if (block.type === "heading") {
    element = document.createElement(`h${Math.min(3, block.level + 1)}`);
  } else if (block.type === "quote") {
    element = document.createElement("blockquote");
  } else if (block.type === "list") {
    element = document.createElement("div");
    element.className = "note-list-item";
    element.style.setProperty("--depth", block.depth);
  } else {
    element = document.createElement("p");
  }
  appendInlineText(element, block.segments);
  return element;
}

function renderMenu() {
  elements.title.textContent = localize(library, "title", language);
  elements.menu.replaceChildren(...library.items.map((entry) => {
    const link = document.createElement("a");
    link.className = "note-card";
    link.href = `./library.html?type=${encodeURIComponent(library.id)}&id=${encodeURIComponent(entry.id)}`;
    const title = document.createElement("strong");
    title.textContent = localize(entry, "title", language);
    const detail = document.createElement("span");
    detail.textContent = localize(entry, "description", language);
    link.append(title, detail);
    return link;
  }));
}

async function renderItem() {
  const token = ++loadToken;
  const fallback = language === "en" && !hasEnglishVersion(item);
  elements.title.textContent = localize(item, "title", language);
  document.title = `${elements.title.textContent} · 12 Week Year`;
  elements.back.href = `./library.html?type=${encodeURIComponent(library.id)}`;
  elements.back.textContent = `← ${localize(library, "title", language)}`;
  elements.menu.hidden = true;
  elements.error.hidden = true;
  elements.notice.hidden = !fallback;
  elements.reader.hidden = false;
  elements.reader.lang = fallback ? "ja" : language;
  elements.reader.textContent = t(language, "loading");

  try {
    const response = await fetch(getLibraryItemUrl(library, item, language));
    if (!response.ok) throw new Error();
    const blocks = parseNoteMarkdown(await response.text());
    if (token !== loadToken) return;
    elements.reader.replaceChildren(...blocks.map(createBlock));
    if (!hasReadableContent(blocks)) {
      const empty = document.createElement("p");
      empty.className = "library-empty";
      empty.textContent = localize(library, "emptyMessage", language);
      elements.reader.append(empty);
    }
  } catch {
    if (token !== loadToken) return;
    elements.reader.hidden = true;
    elements.error.hidden = false;
    elements.error.textContent = localize(library, "errorMessage", language);
  }
}

function render() {
  applyStaticText(document, language);
  if (item) {
    renderItem();
  } else {
    renderMenu();
  }
}

setupLanguageSwitch(document, language, (next) => {
  language = next;
  render();
});
render();
