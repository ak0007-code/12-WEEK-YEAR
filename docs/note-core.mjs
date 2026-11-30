export const NOTES = [
  {
    id: "character",
    title: "人間性",
    titleEn: "Character",
    description: "目指す人間性とIf–Thenルール",
    descriptionEn: "The character I aim for and my If–Then rules",
    fileName: "人間性.md",
    fileNameEn: "character.md"
  },
  {
    id: "english-direction",
    title: "英語学習の方向性",
    titleEn: "English Learning Direction",
    description: "研究の振り返りと行動への落とし込み",
    descriptionEn: "What the research says and how I turn it into action",
    fileName: "英語学習の方向性.md",
    fileNameEn: "english-learning-direction.md"
  }
];

export const INSIGHTS = [
  {
    id: "health",
    title: "Health",
    description: "心と身体の健康に関する重要な気づき",
    descriptionEn: "Key insights on mental and physical health",
    fileName: "Health.md"
  }
];

export const LIBRARIES = {
  notes: {
    id: "notes",
    title: "Notes",
    items: NOTES,
    basePath: "./notes",
    emptyMessage: "このノートにはまだ内容がありません。",
    emptyMessageEn: "This note has no content yet.",
    errorMessage: "ノートを読み込めませんでした。",
    errorMessageEn: "Could not load the note."
  },
  insights: {
    id: "insights",
    title: "Insight",
    items: INSIGHTS,
    basePath: "./insights",
    emptyMessage: "この分野にはまだInsightがありません。",
    emptyMessageEn: "This area has no insights yet.",
    errorMessage: "Insightを読み込めませんでした。",
    errorMessageEn: "Could not load the insight."
  }
};

export function getNoteUrl(note, base = "./notes") {
  if (!note?.fileName) throw new TypeError("note must have a fileName");
  return `${base}/${encodeURIComponent(note.fileName)}`;
}

export function getInsightUrl(insight, base = "./insights") {
  if (!insight?.fileName) throw new TypeError("insight must have a fileName");
  return `${base}/${encodeURIComponent(insight.fileName)}`;
}

export function getLibrary(type) {
  return LIBRARIES[type] ?? LIBRARIES.notes;
}

export function getLibraryItem(library, id) {
  return library?.items?.find((item) => item.id === id) ?? null;
}

export function hasEnglishVersion(item) {
  return typeof item?.fileNameEn === "string" && item.fileNameEn.length > 0;
}

// English translations live in `<basePath>/en/`; items without one fall back to the Japanese file.
export function getLibraryItemUrl(library, item, language = "ja") {
  if (!library?.basePath) throw new TypeError("library must have a basePath");
  if (!item?.fileName) throw new TypeError("item must have a fileName");
  if (language === "en" && hasEnglishVersion(item)) {
    return `${library.basePath}/en/${encodeURIComponent(item.fileNameEn)}`;
  }
  return `${library.basePath}/${encodeURIComponent(item.fileName)}`;
}

export function parseInlineMarkdown(text) {
  const segments = [];
  const pattern = /\[([^\]]+)\]\((https?:\/\/[^)]+)\)|\*\*([^*]+)\*\*/g;
  let cursor = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > cursor) segments.push({ text: text.slice(cursor, match.index) });
    if (match[1]) {
      segments.push({ text: match[1], href: match[2] });
    } else {
      segments.push({ text: match[3], strong: true });
    }
    cursor = match.index + match[0].length;
  }
  if (cursor < text.length) segments.push({ text: text.slice(cursor) });
  return segments.length ? segments : [{ text }];
}

function isTableLine(line) {
  const trimmed = line.trim();
  return trimmed.length > 2 && trimmed.startsWith("|") && trimmed.endsWith("|");
}

function parseTableCells(line) {
  const trimmed = line.trim();
  return trimmed.slice(1, -1).split("|").map((cell) => cell.trim());
}

function isTableSeparator(cells) {
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell));
}

export function parseNoteMarkdown(markdown) {
  if (typeof markdown !== "string") throw new TypeError("markdown must be a string");
  const blocks = [];
  const lines = markdown.replaceAll("\r\n", "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    if (isTableLine(line)) {
      const rows = [];
      while (i < lines.length && isTableLine(lines[i])) {
        rows.push(parseTableCells(lines[i]));
        i++;
      }
      i--;
      const hasHeader = rows.length > 1 && isTableSeparator(rows[1]);
      blocks.push({
        type: "table",
        header: hasHeader ? rows[0].map(parseInlineMarkdown) : null,
        rows: (hasHeader ? rows.slice(2) : rows.filter((cells) => !isTableSeparator(cells)))
          .map((cells) => cells.map(parseInlineMarkdown))
      });
      continue;
    }
    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    const quote = line.match(/^>\s?(.+)$/);
    const list = line.match(/^(\s*)-\s+(.+)$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, segments: parseInlineMarkdown(heading[2]) });
    } else if (quote) {
      blocks.push({ type: "quote", segments: parseInlineMarkdown(quote[1]) });
    } else if (list) {
      blocks.push({ type: "list", depth: Math.floor(list[1].length / 2), segments: parseInlineMarkdown(list[2]) });
    } else {
      blocks.push({ type: "paragraph", segments: parseInlineMarkdown(line.trim()) });
    }
  }
  return blocks;
}

export function hasReadableContent(blocks) {
  if (!Array.isArray(blocks)) throw new TypeError("blocks must be an array");
  return blocks.some(({ type }) => type !== "heading");
}
