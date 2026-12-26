// S16 Front matter and contents pages (W-66 entry shape, W-77, W-102). Finds printed contents
// pages, matches their entries to chapter headings, and either replaces the pages with a linked
// contents block or drops them (the EPUB nav replaces them, and their page numbers mean nothing
// in a reflowed book).

import {
  CONTENTS_COLUMN_MIN_ENTRIES,
  CONTENTS_MATCH_MIN,
  CONTENTS_PAGE_TOL,
  CONTENTS_PROSE_WORDS,
  FIT_SLACK_EM,
  HEADING_MAX_WORDS,
  INDEX_ALPHA_MIN_ENTRIES,
  INDEX_ALPHA_SHARE,
  NAV_MAX_DEPTH,
  OUTLINE_TITLE_MATCH,
  SAME_LEFT_TOL,
  SAME_SIZE_TOL,
  TOC_MIN_ENTRIES,
  TOC_MIN_FRACTION,
} from "../constants.ts";
import type { Block, Box, ContentsBlock, ContentsEntry, Inline, Line, PdfLink } from "../types.ts";
import { inlinesText, isLabel, type NavEntry, promote } from "./s14-headings.ts";
import { isSectionName } from "./s14-missed-heads.ts";
import { CAPTION_OPENS } from "./s16-floats.ts";
import { normalizeTitle, titleSimilarity } from "./s18-inlines.ts";
import { isAllCaps, wordCount } from "./scripts.ts";

/** One printed row of a contents page (the pieces of a row split at tab gaps, rejoined). */
export interface ContentsRow {
  pageIndex: number;
  /** Cleaned text: no leader dots, page number or tab gap (W-102 step 1). */
  text: string;
  /** The printed page number, when the row is a contents entry (W-66). */
  number?: string;
  /** A contents entry: leader dots and a number, or a number at the right edge after a tab. */
  entry: boolean;
  box: Box;
  /** The row's pieces. */
  lines: Line[];
  links: PdfLink[];
  /** W-1141: the title alone, when a chapter label opens `text`; headings are matched by it. */
  title?: string;
  /** W-1142: subtitle or author rows printed under the entry. */
  after?: string[];
}

export interface ContentsPage {
  /** Physical page indices, consecutive. */
  pages: number[];
  /** The page's own title ("Contents"), when printed. */
  title?: string;
  rows: ContentsRow[];
  /**
   * W-360: per page index, the lines the contents block takes when the rest of that page is
   * other text (an editorial beside or above it), which keeps its reading order; and the
   * rows the whole page would give, for when the page's blocks do not split there.
   */
  partial?: Record<number, { lines: Line[]; wholeRows: ContentsRow[] }>;
}

export interface ContentsPageInput {
  index: number;
  /** Body lines (furniture already removed, or marked `furniture`). */
  lines: Line[];
  links: PdfLink[];
}

/** "Contents" and its common forms in the languages W-100 supports (spaces removed). */
const TITLES = new Set([
  "contents",
  "tableofcontents",
  "inhalt",
  "inhaltsverzeichnis",
  "tabledesmatieres",
  "sommaire",
  "indice",
  "indicegeneral",
  "contenido",
  "contenidos",
  "tabladecontenido",
  "tabladecontenidos",
  "conteudo",
  "sommario",
  "sumario",
  "inhoud",
  "inhoudsopgave",
  "innehall",
  "indhold",
  "innhold",
  "sisallys",
  "sisallysluettelo",
  "spistresci",
  "obsah",
  "cuprins",
  "tartalom",
  "tartalomjegyzek",
  "icindekiler",
  "содержание",
  "оглавление",
  "зміст",
]);

/** Column headers on contents pages ("PAGE"), which are neither title nor entry. */
const HEADERS = new Set(["page", "pages", "pp", "seite", "pagina", "pag", "side", "sida", "str"]);

const squash = (text: string) => normalizeTitle(text).replace(/\s+/g, "");

/**
 * W-1122 (new in WP-BE): the contents title in other scripts: Chinese, Japanese, Korean, Thai,
 * Arabic, Persian, Urdu, Hebrew, Hindi, Bengali, Tamil, Greek, Ukrainian and Bulgarian.
 * Unrecognised, the printed title was the block's first entry under an English "Contents".
 */
const SCRIPT_TITLES = new Set(
  [
    "目录",
    "目錄",
    "目次",
    "总目录",
    "總目錄",
    "차례",
    "목차",
    "สารบัญ",
    "สารบัญเรื่อง",
    "المحتويات",
    "المحتوى",
    "الفهرس",
    "فهرس",
    "فهرس المحتويات",
    "قائمة المحتويات",
    "فهرست",
    "فهرست مطالب",
    "فہرست",
    "فہرست مضامین",
    "תוכן עניינים",
    "תוכן העניינים",
    "תוכן",
    "विषय सूची",
    "विषय-सूची",
    "अनुक्रमणिका",
    "सूची",
    "সূচিপত্র",
    "সূচি",
    "பொருளடக்கம்",
    "உள்ளடக்கம்",
    "περιεχόμενα",
    "πίνακας περιεχομένων",
    "зміст",
    "съдържание",
  ].map((t) => squash(t)),
);

export function isContentsTitle(text: string): boolean {
  const t = squash(text);
  return TITLES.has(t) || SCRIPT_TITLES.has(t);
}

/** W-1122: a contents title in one of the scripts above. */
export const isScriptContentsTitle = (text: string): boolean => SCRIPT_TITLES.has(squash(text));

const NUMBER = /^(\d{1,4}|[ivxlcdm]{1,8})$/i;
/**
 * W-1123 (new in WP-BE): leaders drawn with other dots: the ellipsis "…", the middle dots "·",
 * "・" and "･" (Korean, Japanese and Russian contents pages), "‥" and "⋯". A row of them was
 * left in the entry's text, and its page number was not taken.
 */
export const LEADER_DOT = "[.…·・･‥⋯]";
const LEADER_ENTRY = new RegExp(
  // An ellipsis set apart before full-stop leaders is the title's own ("Lemmas, … . . . 54").
  `^(.*?(?:\\s…(?=\\s+\\.))?)\\s*(?:${LEADER_DOT}\\s*){3,}\\s*(\\d{1,4}|[ivxlcdm]{1,8})\\s*$`,
  "iu",
);
const LEADER_TAIL = new RegExp(`(?:\\s*${LEADER_DOT}){2,}\\s*$`, "u");

/** Rows of some lines of one page: pieces sharing a row (split at tab gaps by S3) rejoined. */
function pageRows(page: ContentsPageInput, lines: Line[]): ContentsRow[] {
  if (!lines.length) return [];
  const right = Math.max(...lines.map((l) => l.box.x + l.box.width));
  const byRow = new Map<number, Line[]>();
  for (const l of lines) byRow.set(l.row, [...(byRow.get(l.row) ?? []), l]);
  const rows: ContentsRow[] = [];
  for (const pieces of [...byRow.values()].sort(
    (a, b) => (a[0] as Line).baseline - (b[0] as Line).baseline,
  )) {
    // W-1123 (new in WP-BE): a right-to-left row's pieces in its reading order, right to left:
    // the section number at the right edge comes first, the page number at the left edge
    // last, where W-66 and the leader test look for it.
    const rtl = pieces.filter((p) => p.dir === "rtl").length * 2 > pieces.length;
    pieces.sort((a, b) => (rtl ? b.box.x - a.box.x : a.box.x - b.box.x));
    const text = pieces.map((p) => p.text.trim()).join(" ");
    const box = union(pieces.map((p) => p.box));
    const last = pieces.at(-1) as Line;
    let entry = false;
    let number: string | undefined;
    let clean = text;
    const leader = LEADER_ENTRY.exec(text);
    if (leader) {
      entry = true;
      number = leader[2];
      clean = leader[1] ?? "";
    } else if (
      pieces.length > 1 &&
      last.tabBefore &&
      NUMBER.test(last.text.trim()) &&
      last.box.x + last.box.width >= right - 2 * last.size
    ) {
      // W-66: a number at the right edge after a tab gap.
      entry = true;
      number = last.text.trim();
      clean = pieces
        .slice(0, -1)
        .map((p) => p.text.trim())
        .join(" ");
    }
    clean = clean.replace(LEADER_TAIL, "").replace(/\s+/g, " ").trim();
    rows.push({
      pageIndex: page.index,
      text: clean,
      number,
      entry,
      box,
      lines: pieces,
      links: page.links.filter((k) => overlaps(k.box, box)),
    });
  }
  // W-660: a link rectangle drawn a little taller than its line also grazes the entry above or
  // below it, and the first link an entry holds is the one it follows: each entry took its
  // neighbour's link and landed one heading off. A link overlapping entry rows belongs to the
  // one it covers most; a link over no entry row stays on every row it overlaps, as before.
  const entries = rows.filter((r) => r.entry);
  for (const link of page.links) {
    let owner: ContentsRow | undefined;
    let most = 0;
    for (const r of entries) {
      const a = overlapArea(link.box, r.box);
      if (a > most) {
        most = a;
        owner = r;
      }
    }
    if (owner)
      for (const r of entries) if (r !== owner) r.links = r.links.filter((k) => k !== link);
  }
  return rows;
}

/** The area two boxes share (0 when apart). */
function overlapArea(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** Groups of lines split at gaps no line crosses, left to right. */
function columnsOf(lines: Line[]): Line[][] {
  const out: Line[][] = [];
  let reach = Number.NEGATIVE_INFINITY;
  for (const l of [...lines].sort((a, b) => a.box.x - b.box.x)) {
    if (!out.length || l.box.x > reach) out.push([]);
    (out.at(-1) as Line[]).push(l);
    reach = Math.max(reach, l.box.x + l.box.width);
  }
  return out;
}

const enough = (rows: ContentsRow[]) =>
  rows.filter((r) => r.entry).length >= CONTENTS_COLUMN_MIN_ENTRIES;

/**
 * W-360: the contents block's rows, column by column. A gap no line crosses splits the block
 * when each side, read as rows of its own, holds CONTENTS_COLUMN_MIN_ENTRIES entries; a number
 * column after a tab never does (that side has no entries of its own). Columns are read left
 * to right, so a two-column contents is not woven row by row.
 */
function contentsRows(page: ContentsPageInput, lines: Line[]): ContentsRow[] {
  const cols = columnsOf(lines);
  for (let i = 1; i < cols.length; i++) {
    const leftRows = pageRows(page, cols.slice(0, i).flat());
    if (!enough(leftRows)) continue;
    const rightRows = contentsRows(page, cols.slice(i).flat());
    if (enough(rightRows)) return [...leftRows, ...rightRows];
  }
  return pageRows(page, lines);
}

/**
 * W-360: the lines of a page that make its contents block. With a printed title, the block runs
 * from the title down to the last entry row, and a column beside it with no entries and no title
 * (prose sharing the page) is left out. The text left out (an editorial above or beside the
 * contents) keeps its normal reading order. With no title the whole page is the block.
 */
function contentsLines(page: ContentsPageInput, lines: Line[], title: ContentsRow | undefined) {
  if (!title) return lines;
  const top = title.box.y - 0.5 * Math.max(...title.lines.map((l) => l.size));
  const below = lines.filter((l) => l.box.y >= top);
  const entries = contentsRows(page, below).filter((r) => r.entry);
  if (!entries.length) return lines;
  const bottom = Math.max(...entries.map((r) => r.box.y + r.box.height));
  const inBlock = below.filter((l) => l.box.y < bottom);
  const taken: Line[] = [];
  for (const col of columnsOf(inBlock)) {
    const hasTitle = col.some((l) => title.lines.includes(l));
    const rows = pageRows(page, col);
    // Prose: rows of several words, most of them (a label or number column is not).
    const prose =
      rows.length >= 3 &&
      rows.filter((r) => r.text.split(/\s+/).length >= CONTENTS_PROSE_WORDS).length * 2 >=
        rows.length;
    if (hasTitle || rows.some((r) => r.entry) || !prose) taken.push(...col);
  }
  return taken;
}

/** The first letter of a title, case and accents folded ("--dired" → "d"); "" with none. */
function firstLetter(title: string): string {
  const m = /\p{L}/u.exec(title.normalize("NFKD"));
  return m ? m[0].toLocaleLowerCase() : "";
}

/**
 * W-400: a page of leader-dot entries whose main entries (those at the page's least left, a
 * body em to spare) run in alphabetical order is a back-of-book index set like a contents page
 * ("debug . . . . 55"), not a contents page. `columns` holds each column's entries top to
 * bottom; the order is judged within each column. A contents page lists chapters in reading
 * order, so its first letters go back about every other entry.
 */
export function alphabeticalIndex(
  columns: { title: string; x: number; size: number }[][],
): boolean {
  let pairs = 0;
  let inOrder = 0;
  let mains = 0;
  for (const col of columns) {
    if (!col.length) continue;
    const left = Math.min(...col.map((e) => e.x));
    const keys = col
      .filter((e) => e.x <= left + e.size)
      .map((e) => firstLetter(e.title))
      .filter(Boolean);
    mains += keys.length;
    for (let i = 1; i < keys.length; i++) {
      pairs++;
      if ((keys[i] as string).localeCompare(keys[i - 1] as string) >= 0) inOrder++;
    }
  }
  return mains >= INDEX_ALPHA_MIN_ENTRIES && pairs > 0 && inOrder >= INDEX_ALPHA_SHARE * pairs;
}

/**
 * W-1140: rows of one contents title are set closer than this share of the contents' usual
 * step from entry to entry (a book that spaces its entries sets a title's turnover solid).
 */
export const CONTENTS_TURNOVER_STEP = 0.9;

/** W-400: index pages sit in the book's back third, as W-67's do. */
export const INDEX_BACK_SHARE = 2 / 3;

/**
 * W-480: a run of contents pages over this share of the book's pages with text, and at least
 * `CONTENTS_MOST_PAGES_MIN` of them, that matches too few headings is the book itself (a
 * catalogue, an index of a magazine's volumes), not its contents.
 */
export const CONTENTS_MOST_SHARE = 0.5;
export const CONTENTS_MOST_PAGES_MIN = 3; // pages

/** W-77: contents pages, with consecutive matching pages grouped together. */
export function findContentsPages(pages: ContentsPageInput[]): ContentsPage[] {
  const found: ContentsPage[] = [];
  let open: ContentsPage | undefined;
  const pageCount = Math.max(0, ...pages.map((p) => p.index + 1));
  for (const page of [...pages].sort((a, b) => a.index - b.index)) {
    const body = page.lines.filter((l) => !l.furniture && l.text.trim() !== "");
    // W-362: the title is set no smaller than the page's usual line ("Indice" in small type is a
    // chart's unit label).
    const sizes = body.map((l) => l.size).sort((a, b) => a - b);
    const usual = sizes[Math.floor(sizes.length / 2)] ?? 0;
    const titleRow = pageRows(page, body).find(
      (r) => isContentsTitle(r.text) && Math.max(...r.lines.map((l) => l.size)) >= 0.95 * usual,
    );
    const lines = contentsLines(page, body, titleRow);
    const rows = contentsRows(page, lines);
    const title = titleRow && rows.find((r) => isContentsTitle(r.text));
    const entries = rows.filter((r) => r.entry).length;
    const content = rows.filter((r) => r !== title && !HEADERS.has(squash(r.text))).length;
    const continues = open && open.pages.at(-1) === page.index - 1;
    // W-400: a leader-dot index in the back third is kept as index lines (S10), not dropped.
    const index =
      !title &&
      page.index >= INDEX_BACK_SHARE * pageCount &&
      alphabeticalIndex(
        columnsOf(lines).map((col) =>
          pageRows(page, col)
            .filter((r) => r.entry)
            .map((r) => ({
              title: r.text,
              x: r.box.x,
              size: Math.max(...r.lines.map((l) => l.size)),
            })),
        ),
      );
    const isContents =
      !index &&
      ((title && entries > 0) ||
        (entries >= TOC_MIN_ENTRIES && entries / Math.max(1, content) >= TOC_MIN_FRACTION) ||
        // Our reading: a continuation page (often with the title as a running head) needs fewer.
        (continues && entries >= 2 && entries / Math.max(1, content) >= 0.3));
    if (!isContents) {
      open = undefined;
      continue;
    }
    const keep = (rs: ContentsRow[], t: ContentsRow | undefined) =>
      rs.filter((r) => r !== t && !HEADERS.has(squash(r.text)) && r.text);
    const kept = keep(rows, title);
    // W-360: the lines the block takes, when that is not the whole page.
    const wholeRows = () => {
      const all = contentsRows(page, body);
      return keep(all, titleRow && all.find((r) => isContentsTitle(r.text)));
    };
    const partial = lines.length < body.length ? { lines, wholeRows: wholeRows() } : undefined;
    if (continues && open) {
      open.pages.push(page.index);
      open.rows.push(...kept);
      if (partial) {
        open.partial ??= {};
        open.partial[page.index] = partial;
      }
    } else {
      open = {
        pages: [page.index],
        title: title?.text,
        rows: kept,
        ...(partial ? { partial: { [page.index]: partial } } : {}),
      };
      found.push(open);
    }
  }
  return found;
}

/** A heading the contents entries can link to (from S14). */
export interface HeadingRef {
  id: string;
  pageIndex: number;
  text: string;
  box?: Box;
  level?: number;
  /**
   * W-1146: a paragraph, not a heading: text S14 set aside as heading-like (its style matched
   * no outline entry), or a short plain paragraph. An entry takes it only by its page and its
   * whole title, and it becomes a heading (`promoted`).
   */
  candidate?: "heading-like" | "plain";
  /** W-1267: the paragraph is a float's caption (S16's caption lines): never made a heading. */
  caption?: boolean;
}

export interface LinkContentsOptions {
  /** Printed page number → physical page index (page labels, or the W-18 offset). */
  pageForNumber?: (printed: string) => number | undefined;
  /** LP, for "lands on or near a heading". */
  linePitch?: number;
  /** W-480: the book's pages with body text. */
  textPages?: number;
}

export interface LinkContentsResult {
  /** The linked contents block, or undefined when the page is dropped (W-77). */
  block?: ContentsBlock;
  /**
   * W-480: the page has no contents title and none of its entries finds a heading or carries a
   * link: it is no contents page (a form's numbered lines with leaders), so its text stays.
   */
  notContents?: boolean;
  entries: number;
  matched: number;
  /** PDF links on the entries, consumed here (W-103 → W-102a). */
  usedLinks: Set<PdfLink>;
  /** Cleaned entry titles, to seed the heading search when there is no outline (W-77). */
  seeds: string[];
  warnings: string[];
  /** W-1146: heading-like blocks an entry took, with the heading level they get. */
  promoted?: Map<string, number>;
}

export function linkContents(
  contents: ContentsPage,
  headings: HeadingRef[],
  options: LinkContentsOptions = {},
): LinkContentsResult {
  const warnings: string[] = [];
  const usedLinks = new Set<PdfLink>();
  const lp = options.linePitch ?? 14;
  const entries: ContentsEntry[] = [];
  let matched = 0;
  let total = 0;
  const rows = turnoverRows(numberedRows(contents.rows));
  const shift = pageShifts(rows);
  const xOf = (r: ContentsRow) => r.box.x - (shift.get(r.pageIndex) ?? 0);
  const lefts = clusterLefts(rows.filter((r) => r.entry).map(xOf));
  const byId = new Map(headings.map((h) => [h.id, h]));
  const real = headings.filter((h) => !h.candidate);
  const pageFor = entryPages(rows, headings, options.pageForNumber);
  // W-1144: the physical page each numbered entry from here on points at, for the rows above it.
  const nextPage: (number | undefined)[] = [];
  let ahead: number | undefined;
  for (let i = rows.length - 1; i >= 0; i--) {
    const n = (rows[i] as ContentsRow).number;
    const p = n ? pageFor?.(n) : undefined;
    if (p !== undefined) ahead = p;
    nextPage[i] = ahead;
  }
  let lastPage = -1;

  for (const [i, row] of rows.entries()) {
    let target: string | undefined;
    // W-1141: headings are matched by the title, and by the label and title when that fails.
    const title = row.title ?? row.text;
    const pick = (hs: HeadingRef[], min: number) =>
      best(hs, title, min) ?? (row.title ? best(hs, row.text, min) : undefined);
    if (!row.entry && row.text.trim() && !isLabel(row.text)) {
      // W-1144 (new in WP-BF): a row with no page number (a part or chapter title over its
      // numbered entries) links to the heading its title names, after the entries above it and
      // no later than the page the next numbered entry gives.
      const end = nextPage[i];
      if (end !== undefined)
        target = best(
          real.filter((h) => h.pageIndex >= lastPage && h.pageIndex <= end + CONTENTS_PAGE_TOL),
          title,
          OUTLINE_TITLE_MATCH,
        )?.id;
    }
    if (row.entry) {
      total++;
      // (a) the PDF's own link, when it lands on or near a heading.
      for (const link of row.links) {
        usedLinks.add(link);
        const dest = link.target;
        if (!dest || target) continue;
        const onPage = headings.filter(
          (h) =>
            h.pageIndex === dest.pageIndex &&
            (!h.candidate || titleSimilarity(title, h.text) >= OUTLINE_TITLE_MATCH),
        );
        const close =
          dest.y === undefined
            ? onPage
            : onPage.filter((h) => !h.box || Math.abs(h.box.y - (dest.y as number)) <= 3 * lp);
        // W-102a (changed after KOReader review): with a part and a chapter heading both near
        // the destination, the entry links to the heading its title matches, not the first.
        // W-1146: a heading there wins over a paragraph that repeats the title.
        const heads = close.filter((h) => !h.candidate);
        const near =
          heads.length > 1
            ? (pick(heads, 0) ?? heads[0])
            : (heads[0] ?? pick(close, OUTLINE_TITLE_MATCH));
        if (near) target = near.id;
      }
      // (b) the printed page number, with a loose title match.
      let byNumber: string | undefined;
      const page = row.number ? pageFor?.(row.number) : undefined;
      if (page !== undefined) {
        const near = headings.filter(
          (h) => h.pageIndex >= page && h.pageIndex <= page + CONTENTS_PAGE_TOL,
        );
        byNumber = (
          pick(
            near.filter((h) => !h.candidate),
            OUTLINE_TITLE_MATCH / 2,
          ) ?? pick(near, OUTLINE_TITLE_MATCH)
        )?.id;
      }
      // (c) the title alone (W-1146: never heading-like text, which a title alone could find
      // anywhere).
      const byTitle = pick(real, OUTLINE_TITLE_MATCH)?.id;
      if (!target) {
        if (byNumber && byTitle && byNumber !== byTitle) {
          warnings.push(`contents-mismatch: "${row.text}" by page and by title differ`);
          target = byTitle;
        } else target = byNumber ?? byTitle;
      }
      if (target) matched++;
    }
    const at = target ? byId.get(target)?.pageIndex : undefined;
    if (at !== undefined) lastPage = Math.max(lastPage, at);
    const entry: ContentsEntry = { content: [{ kind: "text", text: row.text }] };
    if (target) entry.target = target;
    if (row.number) entry.pageNumber = row.number;
    // W-1142: the subtitle and author rows, after the link.
    // W-1142 (changed in WP-BI): each printed line on a line of its own; a space before each
    // break keeps the words apart in the text a reader extracts.
    if (row.after?.length)
      entry.after = row.after.flatMap((t, k): Inline[] =>
        k
          ? [{ kind: "text", text: " " }, { kind: "break" }, { kind: "text", text: t }]
          : [{ kind: "text", text: t }],
      );
    if (row.entry && lefts.length > 1) entry.level = levelOf(lefts, xOf(row));
    entries.push(entry);
  }

  // W-1146 (new in WP-BF): an entry that found heading-like text by its page and whole title
  // makes it a heading, a level under the nearest heading listed above it that is shallower by
  // its section number ("4.1" under "4"), or else by its indent; a level the same as that
  // heading's when the two are at one depth. With no such heading above it, the entry is left
  // unlinked (a link to a paragraph is no contents link). The outline listed the chapters only,
  // and the printed contents' sections were text with no link.
  const promoted = new Map<string, number>();
  const depth = (i: number): number | undefined => {
    const r = rows[i] as ContentsRow;
    const m = SECTION.exec(r.title ?? r.text);
    return m?.[1] ? m[1].split(".").filter(Boolean).length : undefined;
  };
  entries.forEach((e, i) => {
    const h = e.target ? byId.get(e.target) : undefined;
    if (!h?.candidate) return;
    // A plain paragraph must sit under the heading found above it, and a caption ("Tab.: 8 …",
    // a list of tables' entry) is never a heading.
    const least = h.candidate === "plain" ? 1 : 0;
    const caption =
      h.caption || CAPTION_OPENS.test(h.text) || CAPTION_OPENS.test(inlinesText(e.content));
    let level: number | undefined;
    for (let j = i - 1; j >= 0 && level === undefined; j--) {
      const above = entries[j] as ContentsEntry;
      const parent = above.target ? byId.get(above.target) : undefined;
      if (!parent || parent.candidate || !parent.level) continue;
      const d1 = depth(i);
      const d0 = depth(j);
      const diff =
        d1 !== undefined && d0 !== undefined
          ? d1 - d0
          : e.level && above.level
            ? e.level - above.level
            : undefined;
      if (diff === undefined) break;
      if (diff >= least) level = parent.level + diff;
    }
    if (!caption && level !== undefined && level >= 2 && level <= 6) promoted.set(h.id, level);
    else {
      // W-2012: a heading already keeps its link, but proves no contents page.
      if (caption || h.level === undefined) delete e.target;
      matched--;
    }
  });

  const seeds = rows.filter((r) => r.entry).map((r) => r.text);
  if (total === 0) return { entries: total, matched, usedLinks, seeds, warnings };
  // W-480 (WP-X): with no contents title, no entry matched and no entry linked, nothing says
  // the page lists the book: a form or a price list sets numbered lines with dot leaders too.
  // Its text stays where it is, numbers and all, instead of a contents block without them.
  const most =
    !!options.textPages &&
    contents.pages.length >= CONTENTS_MOST_PAGES_MIN &&
    contents.pages.length >= CONTENTS_MOST_SHARE * options.textPages &&
    matched / total < CONTENTS_MATCH_MIN;
  if (most || (!contents.title && matched === 0 && usedLinks.size === 0))
    return { entries: total, matched, usedLinks, seeds: [], warnings, notContents: true };
  // W-401 (WP-S2): a contents page whose entries mostly find no heading is kept as a list (the
  // matched entries linked, the rest as text, page numbers never shown) rather than dropped:
  // the nav holds only the headings found, so the dropped page took the rest of the author's
  // chapter and section titles out of the book.
  if (matched / total < CONTENTS_MATCH_MIN)
    warnings.push(
      `contents-unlinked: ${total - matched} of ${total} contents entries found no heading`,
    );
  const block: ContentsBlock = {
    kind: "contents",
    id: `contents-${(contents.pages[0] ?? 0) + 1}`,
    pageIndex: contents.pages[0] ?? 0,
    // W-1122 (WP-BE): no printed title → the renderer names it in the book's language.
    title: contents.title ? tidyTitle(contents.title) : undefined,
    entries,
  };
  return { block, entries: total, matched, usedLinks, seeds, warnings, promoted };
}

/** W-1882: at least this share of the numbers under one another rise in a list of pages. */
const RISING_NUMBERS_MIN = 0.9;

/**
 * W-1882: the contents blocks S10 made that are still in the book after `linkContents`: no page of
 * a contents was found there, or it was none after all (W-480). With no heading to link to, the
 * number printed at the end of an entry is all that says where to look (or what it costs, on a
 * price list), so it goes back after its title. Returns the leader dots left out on purpose: all
 * but the one mark that stands for them. Where the numbers do not rise down the lists they are no
 * page numbers in order (the columns of an index read across): then no dots are returned, and the
 * characters put back are, as `unproven`, which W-83 must not take for text that was kept.
 */
export function restorePageNumbers(blocks: Block[]): {
  entries: number;
  leaderChars: number;
  unproven: number;
} {
  let entries = 0;
  let leaderChars = 0;
  let chars = 0;
  let pairs = 0;
  let rising = 0;
  for (const b of blocks) {
    // The linked block (W-77) shows no numbers, and holds no lines of its own.
    if (b.kind !== "contents" || !b.lines) continue;
    let above: number | undefined;
    for (const e of b.entries) {
      if (e.pageNumber === undefined || e.target) continue;
      const n = /^\d+$/.test(e.pageNumber) ? Number(e.pageNumber) : undefined;
      if (n !== undefined && above !== undefined) {
        pairs++;
        if (n >= above) rising++;
      }
      above = n ?? above;
      chars += e.pageNumber.length + (e.leaders ? 1 : 0);
      const dots = e.leaders ?? 0;
      e.content = [
        ...e.content,
        { kind: "text", text: `${dots ? " … " : "\u2003"}${e.pageNumber}` },
      ];
      delete e.pageNumber;
      entries++;
      leaderChars += Math.max(0, dots - 1);
    }
  }
  return rising >= RISING_NUMBERS_MIN * pairs
    ? { entries, leaderChars, unproven: 0 }
    : { entries, leaderChars: 0, unproven: chars };
}

/**
 * W-847 (WP-AP): a contents title that turns over onto a second row ("1.1. La larga data … de
 * las" / "rebeldías acontecidas … XVIII ....... 28") is one entry. The first row has no page
 * number; the next row is an entry on the same page, at the same left (SAME_LEFT_TOL), in the
 * same size (SAME_SIZE_TOL), opening in a lower-case letter, so it goes on the title's sentence.
 * The first row read as a parent with no target and the turnover as its child entry.
 *
 * W-1140 (new in WP-BF): any number of rows with no page number turn over into the numbered row
 * under them, and the turnover may hang (set further in than the title's first row), when the
 * rows are one title by their setting: the same size and weight, and either one PDF link drawn
 * over them, or a step between them tighter than the contents' own step from entry to entry
 * (CONTENTS_TURNOVER_STEP of the median, over at least two such steps). Each row of a long
 * chapter title read as an entry of its own with no link, the hanging rows nested a level down.
 *
 * W-1141 (new in WP-BF): a chapter label on a row of its own ("Chapter 3", "Capítulo 1") just
 * over a numbered entry, at its left, opens that entry; it was a list item of its own, unlinked.
 *
 * W-1142 (new in WP-BF): rows with no page number just under an entry, in smaller type or in
 * italics under an upright title (a subtitle, the chapter's authors), stay in that entry's list
 * item, after its link, as printed. They read as entries of their own at the outer level.
 */
/**
 * W-1142 (changed in WP-BI): row B, kept under an entry, turns over row A (a subtitle set over
 * two rows) when B opens in lower case, A (`text`, as joined so far) ends in a hyphen, or A had
 * no room for B's first word against `right`, the widest of the entry's rows. Otherwise B is a
 * printed line of its own (one author a row, an affiliation under a name).
 */
function turnoverRow(a: ContentsRow, b: ContentsRow, right: number, text: string): boolean {
  const t = b.text.trim();
  if (/^\p{Ll}/u.test(t) || /[-‐]$/u.test(text)) return true;
  const word = /^\S+/u.exec(t)?.[0] ?? "";
  const wordWidth = (b.box.width * ([...word].length + 1)) / Math.max(1, [...t].length);
  const size = Math.max(...b.lines.map((l) => l.size), 0) || b.box.height;
  return a.box.x + a.box.width + wordWidth + FIT_SLACK_EM * size > right;
}

export function turnoverRows(rows: ContentsRow[]): ContentsRow[] {
  const size = (r: ContentsRow) => Math.max(...r.lines.map((l) => l.size));
  const look = (r: ContentsRow) => r.lines[0]?.runs[0]?.style;
  const sameLook = (a: ContentsRow, b: ContentsRow) =>
    Math.abs(size(a) - size(b)) <= SAME_SIZE_TOL * size(a) &&
    !!look(a)?.bold === !!look(b)?.bold &&
    !!look(a)?.italic === !!look(b)?.italic;
  // W-1140: the contents' usual step from one entry to the next.
  const steps: number[] = [];
  for (let i = 1; i < rows.length; i++) {
    const a = rows[i - 1] as ContentsRow;
    const b = rows[i] as ContentsRow;
    if (a.entry && b.entry && a.pageIndex === b.pageIndex && b.box.y > a.box.y && sameLook(a, b))
      steps.push(b.box.y - a.box.y);
  }
  steps.sort((x, y) => x - y);
  const usual = steps.length >= 2 ? (steps[steps.length >> 1] as number) : undefined;
  const turnsOver = (a: ContentsRow, b: ContentsRow) => {
    if (a.entry || a.number || a.pageIndex !== b.pageIndex || b.box.y <= a.box.y) return false;
    if (isLabel(a.text)) return false;
    // W-847 (changed in WP-BF: or hanging in the same weight): opening in lower case.
    const left = Math.abs(b.box.x - a.box.x) <= SAME_LEFT_TOL;
    if (
      (left || (b.box.x > a.box.x && sameLook(a, b))) &&
      Math.abs(size(b) - size(a)) <= SAME_SIZE_TOL * size(a) &&
      /^\p{Ll}/u.test(b.text.trim())
    )
      return true;
    // W-1140: the same setting, at the same left or hanging, linked as one or set close.
    if (!sameLook(a, b) || b.box.x < a.box.x - SAME_LEFT_TOL) return false;
    // A row that opens with a section number starts an entry of its own.
    if (NUMBERED.test(b.text.trim())) return false;
    const step = b.box.y - a.box.y;
    return (
      a.links.some((k) => b.links.includes(k) && covers(k.box, a.box) && covers(k.box, b.box)) ||
      (usual !== undefined && step <= CONTENTS_TURNOVER_STEP * usual && usual - step >= 1)
    );
  };
  const merge = (run: ContentsRow[], last: ContentsRow): ContentsRow => ({
    ...last,
    // A word broken at the row's end ("for-" / "mulas", "TAD-" / "Frameworks") keeps its
    // hyphen, with no space.
    text: [...run, last]
      .map((r) => r.text.trim())
      .reduce((t, s) => (/\p{L}-$/u.test(t) && /^\p{L}/u.test(s) ? `${t}${s}` : `${t} ${s}`)),
    box: union([...run, last].map((r) => r.box)),
    lines: [...run, last].flatMap((r) => r.lines),
    links: [...new Set([...run, last].flatMap((r) => r.links))],
  });
  const out: ContentsRow[] = [];
  for (let i = 0; i < rows.length; i++) {
    let row = rows[i] as ContentsRow;
    if (!row.entry) {
      out.push(row);
      continue;
    }
    // W-847/W-1140: the rows above that this one finishes.
    let k = out.length;
    let below = row;
    while (k > 0 && turnsOver(out[k - 1] as ContentsRow, below)) {
      k--;
      below = out[k] as ContentsRow;
    }
    if (k < out.length) row = merge(out.splice(k), row);
    // W-1141: a chapter label just over it, at its left.
    const above = out.at(-1);
    if (
      above &&
      !above.entry &&
      above.pageIndex === row.pageIndex &&
      above.box.y < row.box.y &&
      row.box.y - (above.box.y + above.box.height) <= size(row) &&
      Math.abs(above.box.x - row.box.x) <= size(row) &&
      isLabel(above.text) &&
      /\p{L}/u.test(above.text)
    ) {
      out.pop();
      row = { ...merge([above], row), title: row.title ?? row.text };
    }
    // W-1142: subtitle and author rows under it.
    const taken: ContentsRow[] = [];
    let bottom = row.box;
    let j = i + 1;
    for (; j < rows.length; j++) {
      const r = rows[j] as ContentsRow;
      const italicUnder = !!look(r)?.italic && !look(row)?.italic;
      if (
        r.entry ||
        r.number ||
        r.pageIndex !== row.pageIndex ||
        r.box.y <= bottom.y ||
        r.box.y - (bottom.y + bottom.height) > size(row) ||
        r.box.x < row.box.x - SAME_LEFT_TOL ||
        !(size(r) < (1 - SAME_SIZE_TOL) * size(row) || italicUnder) ||
        isLabel(r.text) ||
        NUMBERED.test(r.text)
      )
        break;
      taken.push(r);
      bottom = r.box;
    }
    // W-1142 (changed in WP-BI): a row the row above turns over goes on its line.
    const after: string[] = [];
    const right = Math.max(...[row, ...taken].map((r) => r.box.x + r.box.width));
    taken.forEach((r, k) => {
      const t = r.text.trim();
      const last = after.at(-1);
      if (last !== undefined && turnoverRow(taken[k - 1] as ContentsRow, r, right, last))
        after[after.length - 1] =
          /\p{L}-$/u.test(last) && /^\p{Ll}/u.test(t) ? last + t : `${last} ${t}`;
      else after.push(t);
    });
    // Rows that run on into an entry of their own are that entry's turnover, not a subtitle.
    const next = rows[j];
    if (after.length && !(next?.entry && turnsOver(rows[j - 1] as ContentsRow, next))) {
      row = {
        ...row,
        after: [...(row.after ?? []), ...after],
        box: union([row.box, bottom]),
        lines: [...row.lines, ...rows.slice(i + 1, j).flatMap((r) => r.lines)],
      };
      i = j - 1;
    }
    out.push(row);
  }
  return out;
}

/**
 * W-1145 (new in WP-BF): a row whose page number sits in the same piece as its title, after two
 * leader dots or a word space ("7.1 Listings inside arguments . . 59", "9.2.4 Zusammenführung
 * … Rahmenmodells 201"), is an entry when the number ends where the page's numbered entries end
 * (within half an em, two or more of them). The number read as part of the title, the row as no
 * entry, unlinked, with the number shown. A roman number needs the dots.
 */
export function numberedRows(rows: ContentsRow[]): ContentsRow[] {
  const size = (r: ContentsRow) => Math.max(...r.lines.map((l) => l.size));
  const right = (r: ContentsRow) => r.box.x + r.box.width;
  return rows.map((row) => {
    if (row.entry || row.number) return row;
    const m = GLUED_NUMBER.exec(row.text);
    const dots = new RegExp(LEADER_DOT, "u").test(m?.[2] ?? "");
    if (!m?.[1] || !m[3] || (!dots && !/^\d+$/.test(m[3]))) return row;
    // With a space alone, the title must not end in a digit, or a digit and a stop or comma:
    // "… TERRITORY 1 0" is a page number set letter-spaced, "anova . . . 53, 54" an index's
    // list of pages.
    if (!dots && /\d\p{P}?$/u.test(m[1])) return row;
    const aligned = rows.filter(
      (r) =>
        r.entry &&
        r.pageIndex === row.pageIndex &&
        Math.abs(right(r) - right(row)) <= 0.5 * size(row),
    );
    if (aligned.length < 2) return row;
    // A lone leader dot before the space ("… output . 115") goes with the leaders.
    const text = m[1].trim().replace(new RegExp(`(?:\\s+${LEADER_DOT})+$`, "u"), "");
    return { ...row, entry: true, number: m[3], text };
  });
}

/** W-1145: a title, two or more leader dots or a space, and a page number, in one piece. */
const GLUED_NUMBER = new RegExp(
  `^(.*?\\p{L}.*?\\S)(\\s*(?:${LEADER_DOT}\\s*){2,}|\\s+)(\\d{1,4}|[ivxlcdm]{1,8})$`,
  "iu",
);

/** W-1146: a section number opening an entry ("4.1.2 ", "3. "), for its depth. */
const SECTION = /^(\d{1,3}(?:\.\d{1,3})*)\.?\s/u;

/**
 * W-1140/W-1142: a row that opens with a section number ("2.3 ", "4. ", "７ ") is an entry,
 * not a title's turnover or a subtitle.
 */
const NUMBERED = /^\(?\p{Nd}{1,3}(?:[.)]\p{Nd}{1,3})*[.)]?\s/u;

/** "CON TEN TS." → "Contents" (letter-spaced, shouted titles read badly as a heading). */
function tidyTitle(title: string): string {
  const t = title.replace(/[.:]+$/, "").trim();
  // W-1122 (changed in WP-BE): capitals only in a script with case; a title in Hebrew or Han
  // was squashed ("תוכןעניינים").
  if (isContentsTitle(t) && (isAllCaps(t) || /\b\p{L} \p{L}/u.test(t))) {
    const word = squash(t);
    return word.charAt(0).toUpperCase() + word.slice(1);
  }
  return t;
}

function best(headings: HeadingRef[], text: string, min: number): HeadingRef | undefined {
  let top: HeadingRef | undefined;
  let score = min;
  for (const h of headings) {
    const s = titleSimilarity(text, h.text);
    // W-1146: heading-like text only by the whole title.
    if (h.candidate && s < OUTLINE_TITLE_MATCH) continue;
    if (s >= score && (!top || s > score)) {
      top = h;
      score = s;
    }
  }
  return top;
}

/**
 * W-1143 (new in WP-BF): a contents over facing pages sits a few points over on one of them
 * (mirrored margins), so its levels' left edges are not the first page's: the entries nested a
 * level down on every other page, or came up a level. A page whose entries' two or more left
 * edges all land on the edges already seen once moved by one distance, and on more of them than
 * unmoved, is read moved back by it.
 */
function pageShifts(rows: ContentsRow[]): Map<number, number> {
  const shifts = new Map<number, number>();
  const seen: number[] = [];
  const pages = [...new Set(rows.map((r) => r.pageIndex))];
  const lands = (xs: number[], d: number) =>
    xs.filter((x) => seen.some((s) => Math.abs(x - d - s) <= SAME_LEFT_TOL)).length;
  for (const p of pages) {
    const xs = clusterLefts(rows.filter((r) => r.entry && r.pageIndex === p).map((r) => r.box.x));
    if (!xs.length) continue;
    let shift = 0;
    // One edge alone could be any level's: it stays where it is.
    if (seen.length && xs.length >= 2) {
      let most = lands(xs, 0);
      for (const x of xs)
        for (const s of seen) {
          const n = lands(xs, x - s);
          if (n === xs.length && n > most) {
            most = n;
            shift = x - s;
          }
        }
    }
    shifts.set(p, shift);
    for (const x of xs)
      if (!seen.some((s) => Math.abs(x - shift - s) <= SAME_LEFT_TOL)) seen.push(x - shift);
  }
  return shifts;
}

/** Distinct left edges, clustered within SAME_LEFT_TOL, ascending (W-102 nesting). */
function clusterLefts(xs: number[]): number[] {
  const out: number[] = [];
  for (const x of [...xs].sort((a, b) => a - b)) {
    if (!out.length || x - (out.at(-1) as number) > SAME_LEFT_TOL) out.push(x);
  }
  return out;
}

function levelOf(lefts: number[], x: number): number {
  let level = 1;
  lefts.forEach((l, i) => {
    if (x >= l - SAME_LEFT_TOL) level = i + 1;
  });
  return Math.min(level, 3);
}

function union(boxes: Box[]): Box {
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const r = Math.max(...boxes.map((b) => b.x + b.width));
  const bottom = Math.max(...boxes.map((b) => b.y + b.height));
  return { x, y, width: r - x, height: bottom - y };
}

/** W-1140: a link rectangle covers at least half of a row's height (not only grazes it). */
function covers(link: Box, row: Box) {
  const h = Math.min(link.y + link.height, row.y + row.height) - Math.max(link.y, row.y);
  return h >= 0.5 * row.height;
}

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Printed page number → physical index, from the PDF's page labels (W-102 b). */
export function pageForLabel(labels: string[] | undefined) {
  const map = new Map<string, number>();
  labels?.forEach((l, i) => {
    const k = l.trim().toLowerCase();
    if (k && !map.has(k)) map.set(k, i);
  });
  return (printed: string) => map.get(printed.trim().toLowerCase());
}

/**
 * W-1147 (new in WP-BF): the printed page numbers of a contents, read through the entries the
 * title alone finds. Each numbered entry whose whole title matches one heading
 * (OUTLINE_TITLE_MATCH) gives an offset between its number and the heading's page. When at
 * least TOC_MIN_ENTRIES of them give one, more than half agree on it, and the page labels
 * agree with fewer of them than that offset does, arabic numbers are read with that offset.
 * Folios S5 could not read leave the labels as the physical page, and every entry looked on
 * the wrong pages.
 */
export function entryPages(
  rows: ContentsRow[],
  headings: HeadingRef[],
  pageForNumber: ((printed: string) => number | undefined) | undefined,
): ((printed: string) => number | undefined) | undefined {
  const pairs: { n: string; page: number }[] = [];
  for (const r of rows) {
    if (!r.entry || !r.number || !/^\d+$/.test(r.number)) continue;
    const hits = headings.filter(
      (h) => titleSimilarity(r.title ?? r.text, h.text) >= OUTLINE_TITLE_MATCH,
    );
    const pages = new Set(hits.map((h) => h.pageIndex));
    if (pages.size === 1) pairs.push({ n: r.number, page: hits[0]?.pageIndex as number });
  }
  if (pairs.length < TOC_MIN_ENTRIES) return pageForNumber;
  const counts = new Map<number, number>();
  for (const p of pairs) {
    const d = p.page - Number(p.n);
    counts.set(d, (counts.get(d) ?? 0) + 1);
  }
  const [offset, agree] = [...counts].reduce((a, b) => (b[1] > a[1] ? b : a));
  if (agree * 2 <= pairs.length) return pageForNumber;
  const fits = (at: number | undefined, page: number) =>
    at !== undefined && page >= at && page <= at + CONTENTS_PAGE_TOL;
  const labelled = pairs.filter((p) => fits(pageForNumber?.(p.n), p.page)).length;
  const shifted = pairs.filter((p) => fits(Number(p.n) + offset, p.page)).length;
  if (labelled >= shifted) return pageForNumber;
  return (printed) => (/^\d+$/.test(printed) ? Number(printed) + offset : pageForNumber?.(printed));
}

/** Printed page number → physical index, from a constant folio offset (W-18). */
export function pageForOffset(offset: number) {
  return (printed: string) => (/^\d+$/.test(printed) ? Number(printed) - offset : undefined);
}

/**
 * W-1146: a paragraph that may be a heading S14 did not make: one S14 set aside as heading-like,
 * or a plain paragraph of at most HEADING_MAX_WORDS words (its whole text must still match an
 * entry's title, on the entry's page).
 */
export function candidateRef(b: Block): HeadingRef[] {
  if (b.kind !== "paragraph" || (b.className && b.className !== "heading-like")) return [];
  const text = inlinesText(b.content);
  if (wordCount(text) > HEADING_MAX_WORDS) return [];
  return [
    {
      id: b.id,
      pageIndex: b.pageIndex,
      text,
      box: b.box,
      candidate: b.className === "heading-like" ? "heading-like" : "plain",
      // W-1267 (new in WP-CR): a float's caption a list of tables names by its title alone.
      ...(b.lines?.length && b.lines.every((l) => l.caption) ? { caption: true } : {}),
    },
  ];
}

/**
 * W-1146: makes the paragraphs the printed contents took into headings at the levels
 * it gave, and lists each in the nav under the nearest heading above it that is shallower (its
 * chapter), in reading order, when that stays within NAV_MAX_DEPTH. A heading with no such
 * entry above it in the nav stays out of the nav.
 *
 * Entries the nav had put under the heading before it ("6.3.2" under "6.2" while "6.3" was
 * missing) move under the new heading when the printed contents lists them after it. When one
 * of them comes before it in the printed contents (a list of boxes after the sections: "Box 6"
 * inside chapter 4, whose "4.5" is listed earlier), the paragraph is not made a heading
 * (`refused`) and its entry is left unlinked: a nav out of book order is worse.
 * `rank` is each linked target's place in the printed contents.
 *
 * W-2012: the heads the outline does not list (`unlisted`) are headings already. Those the printed
 * contents names take its level and its place in the nav, as text would; the others are listed
 * again after that, each as far below its heading as it was.
 */
export function promoteHeadings(
  blocks: Block[],
  promoted: Map<string, number>,
  nav: NavEntry[],
  rank: Map<string, number> = new Map(),
  unlisted: ReadonlySet<string> = new Set(),
): { blocks: Block[]; nav: NavEntry[]; count: number; refused: Set<string> } {
  if (!promoted.size || !unlisted.size) return placeHeadings(blocks, promoted, nav, rank, unlisted);
  const was = new Map(
    blocks.flatMap((b) => (b.kind === "heading" && unlisted.has(b.id) ? [[b.id, b.level]] : [])),
  );
  const listed = new Set<string>();
  const without = (list: NavEntry[], depth: number): NavEntry[] =>
    list.flatMap((e) => {
      if (!unlisted.has(e.target))
        return [{ ...e, level: depth, children: without(e.children, depth + 1) }];
      listed.add(e.target);
      return without(e.children, depth);
    });
  const first = placeHeadings(blocks, promoted, without(nav, 1), rank, unlisted);
  // The rest, in reading order, under the unlisted heads the contents moved.
  const rest = new Map<string, number>();
  let moved: { from: number; to: number }[] = [];
  for (const b of first.blocks) {
    if (b.kind !== "heading") continue;
    const own = was.get(b.id);
    if (own === undefined) {
      if (b.source !== "contents") moved = [];
      continue;
    }
    moved = moved.filter((m) => m.from < own);
    const over = moved.at(-1);
    if (b.source === "contents") moved.push({ from: own, to: b.level });
    else rest.set(b.id, over ? Math.min(6, over.to + own - over.from) : own);
  }
  const inOrder = new Map(first.blocks.map((b, i) => [b.id, i]));
  const second = placeHeadings(first.blocks, rest, first.nav, inOrder, unlisted, listed);
  return { blocks: second.blocks, nav: second.nav, count: first.count, refused: first.refused };
}

/** W-2271: the headings found by a number under `n` ("1.1" under "1") after block `at`, with their levels. */
function numbered(
  blocks: Block[],
  at: number,
  n: string,
  levels: ReadonlyMap<string, number>,
  byNumber: ReadonlySet<string>,
): [string, number][] {
  const out: [string, number][] = [];
  for (const b of blocks.slice(at + 1)) {
    if (b.kind !== "heading") continue;
    if (!byNumber.has(b.id) || !b.navLabel.startsWith(`${n}.`)) break;
    if (/^\d+\.\d+\.?\s/u.test(b.navLabel)) out.push([b.id, levels.get(b.id) ?? b.level]);
  }
  return out;
}

/** W-1146: one pass of `promoteHeadings`. `only`: the unlisted heads that may enter the nav. */
function placeHeadings(
  blocks: Block[],
  promoted: Map<string, number>,
  nav: NavEntry[],
  rank: Map<string, number>,
  unlisted: ReadonlySet<string>,
  only?: ReadonlySet<string>,
): { blocks: Block[]; nav: NavEntry[]; count: number; refused: Set<string> } {
  const refused = new Set<string>();
  if (!promoted.size) return { blocks, nav, count: 0, refused };
  const order = new Map(blocks.map((b, i) => [b.id, i]));
  const levels = new Map<string, number>();
  for (const b of blocks) if (b.kind === "heading") levels.set(b.id, b.level);
  const copy = (list: NavEntry[]): NavEntry[] =>
    list.map((e) => ({ ...e, children: copy(e.children) }));
  const flat = (list: NavEntry[]): NavEntry[] => list.flatMap((e) => [e, ...flat(e.children)]);
  const relevel = (list: NavEntry[], depth: number): NavEntry[] =>
    list.map((e) => ({ ...e, level: depth, children: relevel(e.children, depth + 1) }));
  const tree = copy(nav);
  // W-2270: "Conclusion" with no place in the printed contents holds nothing that they name.
  const closed = new Set(
    blocks.flatMap((b) =>
      b.kind === "heading" && b.source === "pattern" && !rank.has(b.id) && isSectionName(b.navLabel)
        ? [b.id]
        : [],
    ),
  );
  const byNumber = new Set(
    blocks.flatMap((b) => (b.kind === "heading" && b.source === "pattern" ? [b.id] : [])),
  );
  const at = (e: NavEntry) => order.get(e.target) ?? Number.POSITIVE_INFINITY;
  const made = new Map<string, Block>();
  const lower = new Map<string, number>();
  for (const [i, b] of blocks.entries()) {
    const level = promoted.get(b.id);
    if (level === undefined) continue;
    if (b.kind !== "paragraph" && !(b.kind === "heading" && unlisted.has(b.id))) continue;
    // The last entry before it in reading order, with its parents.
    let path: NavEntry[] = [];
    const walk = (list: NavEntry[], up: NavEntry[]) => {
      for (const e of list) {
        if (at(e) < i) path = [...up, e];
        walk(e.children, [...up, e]);
      }
    };
    walk(tree, []);
    const parent = [...path]
      .reverse()
      .find(
        (e) => !closed.has(e.target) && (levels.get(e.target) ?? Number.POSITIVE_INFINITY) < level,
      );
    const listed = !!parent && parent.level + 1 <= NAV_MAX_DEPTH && (!only || only.has(b.id));
    let pos = 0;
    let moved: NavEntry[] = [];
    if (parent && listed) {
      pos = parent.children.findIndex((c) => at(c) > i);
      if (pos < 0) pos = parent.children.length;
      // The earlier sibling's entries that come after it in the book: a tail of its children,
      // and of the children of the child before that tail, and so on down.
      const later: { list: NavEntry[]; from: number }[] = [];
      let last = parent.children[pos - 1];
      while (last) {
        const kids: NavEntry[] = last.children;
        const found = kids.findIndex((c) => at(c) > i);
        const from = found < 0 ? kids.length : found;
        if (from < kids.length) later.push({ list: kids, from });
        last = kids[from - 1];
      }
      const own = rank.get(b.id) ?? Number.POSITIVE_INFINITY;
      const after = later.flatMap((l) => l.list.slice(l.from));
      if (flat(after).some((e) => (rank.get(e.target) ?? Number.NEGATIVE_INFINITY) < own)) {
        refused.add(b.id);
        continue;
      }
      // The deepest tail comes first in the book.
      for (const l of [...later].reverse()) moved = [...moved, ...l.list.splice(l.from)];
    }
    const heading = promote(b, level, only ? "style" : "contents");
    made.set(b.id, heading);
    levels.set(b.id, level);
    if (!parent || !listed) continue;
    // W-2271: "1.1 …" and "1.2 …", found by their numbers, go under the "1. …" placed before them.
    const n = /^\d{1,2}(?=\.?\s)/u.exec(inlinesText(b.content))?.[0];
    const under = parent.children.slice(pos);
    const own = under.findIndex((c) => !byNumber.has(c.target) || !c.label.startsWith(`${n}.`));
    if (n) moved.push(...parent.children.splice(pos, own < 0 ? under.length : own));
    for (const [id, l] of n ? numbered(blocks, i, n, levels, byNumber) : [])
      if (l <= level) lower.set(id, level + 1);
    parent.children.splice(pos, 0, {
      label: heading.kind === "heading" ? heading.navLabel : inlinesText(b.content),
      target: b.id,
      level: parent.level + 1,
      children: relevel(moved, parent.level + 2),
    });
  }
  if (!made.size) return { blocks, nav, count: 0, refused };
  const out = blocks.map((b) => {
    const level = b.kind === "heading" ? lower.get(b.id) : undefined;
    return (
      made.get(b.id) ?? (level === undefined ? b : ({ ...b, level: Math.min(6, level) } as Block))
    );
  });
  return { blocks: out, nav: tree, count: made.size, refused };
}
