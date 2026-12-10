// The PDF side of the checks, read straight from pdf.js (not through the converter's stages):
// each page's text lines with their positions, and the outline (bookmarks).

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PDFPageProxy } from "pdfjs-dist/legacy/build/pdf.mjs";
import { fontDifferences, namedGlyphs, pageGlyphs } from "../../src/extract/pdfjs.ts";
import { renameByGlyphs } from "../../src/script/glyph-units.ts";

export interface PdfLine {
  text: string;
  /** Left, top (from the page top), right, baseline. */
  x: number;
  y: number;
  right: number;
  size: number;
  /**
   * WP-F3: every piece of the line is marked content tagged /Artifact (a letterhead, a
   * running head the producer marked as page furniture). Such text is not the PDF's prose, so
   * text-missing does not ask for it.
   */
  artifact?: boolean;
}
export interface PdfPage {
  index: number;
  width: number;
  height: number;
  lines: PdfLine[];
  /**
   * WP-B: the page's rotated or mirrored text (a landscape table on a portrait page), item by
   * item. Left out of `lines` (they are read left to right), it still counts as the PDF's text
   * when text-extra asks whether the EPUB's words are anywhere in the PDF.
   */
  rotated?: string[];
}
export interface PdfFacts {
  pages: PdfPage[];
  /** Outline titles, flattened in order. */
  outline: string[];
}

type Item = {
  str: string;
  transform: number[];
  width: number;
  hasEOL?: boolean;
  artifact?: boolean;
  fontName?: string;
};

/**
 * WP-F3: marks each text item inside /Artifact marked content (marked content nests; an item
 * is an artifact when any enclosing sequence is one, as the converter's W-05) and drops the
 * marked-content entries.
 */
export function markArtifacts(entries: unknown[]): Item[] {
  const stack: boolean[] = [];
  const out: Item[] = [];
  for (const e of entries as Array<Item & { type?: string; tag?: string }>) {
    if (e.type === "beginMarkedContent" || e.type === "beginMarkedContentProps") {
      stack.push(e.tag === "Artifact");
      continue;
    }
    if (e.type === "endMarkedContent") {
      stack.pop();
      continue;
    }
    if (!("str" in e)) continue;
    out.push(stack.includes(true) ? { ...e, artifact: true } : e);
  }
  return out;
}

const pdfjsRoot = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));

export async function readPdf(bytes: Uint8Array): Promise<PdfFacts> {
  // Same as the converter: no Web Worker; importing the worker module registers it in-thread.
  await import("pdfjs-dist/legacy/build/pdf.worker.mjs");
  const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const task = pdfjs.getDocument({
    data: bytes.slice(),
    cMapUrl: `${pathToFileURL(join(pdfjsRoot, "cmaps")).href}/`,
    cMapPacked: true,
    standardFontDataUrl: `${pathToFileURL(join(pdfjsRoot, "standard_fonts")).href}/`,
    disableFontFace: true,
    useSystemFonts: false,
    verbosity: 0,
    // W-1180: the fonts' /Differences, to read control codes from their glyph names.
    fontExtraProperties: true,
  });
  const doc = await task.promise;
  try {
    const pages: PdfPage[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent({ includeMarkedContent: true });
      let items = markArtifacts(content.items);
      if (items.some((it) => MISREAD.test(it.str))) items = await renamedItems(pdfjs, page, items);
      if (items.some((it) => CONTROL_CODE.test(it.str))) items = await namedItems(page, items);
      // A page whose box does not start at the origin (a page cut from a spread, a crop box
      // inside a larger media box) is measured from its box's top left corner, as the
      // converter measures it; before, its lines missed the converter's float boxes.
      const [x0 = 0, , , y1 = vp.height] = vp.viewBox;
      const moved = vp.rotation === 0 && (x0 !== 0 || y1 !== vp.height);
      const placed = moved ? items.map((it) => shifted(it, x0, y1 - vp.height)) : items;
      pages.push({
        index: n - 1,
        width: vp.width,
        height: vp.height,
        lines: toLines(placed, vp.height),
        rotated: rotatedText(items),
      });
      page.cleanup();
    }
    const outline: string[] = [];
    const walk = (list: Array<{ title: string; items?: unknown[] }> | null) => {
      for (const o of list ?? []) {
        outline.push(o.title.replace(/\s+/g, " ").trim());
        walk((o.items ?? []) as Array<{ title: string; items?: unknown[] }>);
      }
    };
    walk((await doc.getOutline().catch(() => null)) as Array<{ title: string }> | null);
    return { pages, outline };
  } finally {
    await task.destroy();
  }
}

// biome-ignore lint/suspicious/noControlCharactersInRegex: unmapped codes come as control codes.
const CONTROL_CODE = /[\u0000-\u001f\u007f-\u009f]/u;

// A character pdf.js gives a glyph it may have misread (W-1181): U+FFFD, a control code, a
// Latin-1 character (a code passed on as itself).
// biome-ignore lint/suspicious/noControlCharactersInRegex: misread codes come as control codes.
const MISREAD = /[\u0000-\u001f\u007f-\u00ff\uFFFD]/u;

/**
 * WP-BP: a page whose text may have misread glyphs reads them from the names its simple fonts'
 * /Differences give them, as the converter does (W-1181).
 */
async function renamedItems(
  pdfjs: Parameters<typeof pageGlyphs>[0],
  page: PDFPageProxy,
  items: Item[],
): Promise<Item[]> {
  const ops = await page.getOperatorList();
  const drawn = pageGlyphs(pdfjs, page, ops);
  const words = items.map((it) => ({
    str: it.str,
    dir: "ltr",
    fontName: it.fontName ?? "",
    hasEOL: it.hasEOL,
  }));
  const read = renameByGlyphs(words, drawn.glyphs);
  if (read === words) return items;
  return items.map((it, i) => {
    const str = read[i]?.str ?? it.str;
    return str === it.str ? it : { ...it, str };
  });
}

/**
 * WP-BL: a page whose text has control codes reads them from the glyph names its simple fonts'
 * /Differences give them (W-1180: tabular figures, ligatures and alternates a subset font puts
 * at free low codes). The names are the PDF's own statement of each glyph, and what text
 * readers copy; a layer still left with control codes stays not compared.
 */
async function namedItems(page: PDFPageProxy, items: Item[]): Promise<Item[]> {
  // The operator list loads the page's fonts, with their /Differences.
  await page.getOperatorList();
  const read = namedGlyphs(
    items.map((it) => ({ text: it.str, font: it.fontName ?? "" })),
    (id) => fontDifferences(page, id),
  );
  return items.map((it, i) => {
    const text = read[i]?.text ?? it.str;
    return text === it.str ? it : { ...it, str: text };
  });
}

/** An item moved by the page box's origin (`dx` left, `dy` down). */
function shifted(it: Item, dx: number, dy: number): Item {
  if (!("str" in it) || !it.transform) return it;
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = it.transform;
  return { ...it, transform: [a, b, c, d, e - dx, f - dy] };
}

/** The strings of the items `toLines` leaves out as rotated or mirrored. */
export function rotatedText(items: Item[]): string[] {
  const out: string[] = [];
  let cur = "";
  for (const it of items) {
    if (!("str" in it)) continue;
    const [a = 0, b = 0, , d = 0] = it.transform;
    const size = Math.hypot(a, b) || Math.abs(d);
    if (!size || !(Math.abs(b) > 0.05 * Math.abs(a) || a <= 0)) continue;
    cur += it.str;
    if (it.hasEOL || !it.str.trim()) {
      if (cur.trim()) out.push(cur.trim());
      cur = "";
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

const RTL_LETTER = /[\p{Script=Hebrew}\p{Script=Arabic}]/u;

/**
 * pdf.js items in drawing order → lines: same baseline and moving right (or moving left, for
 * right-to-left text). Rotated text is left out.
 */
export function toLines(items: Item[], pageHeight: number): PdfLine[] {
  type Open = PdfLine & { last: number; shifted?: boolean; lastStr?: string };
  // WP-F3: a line is an artifact when all its pieces are.
  const lines: Open[] = [];
  let cur: Open | undefined;
  for (const it of items) {
    if (!("str" in it)) continue;
    const [a = 0, b = 0, , d = 0, e = 0, f = 0] = it.transform;
    const size = Math.hypot(a, b) || Math.abs(d);
    if (!size || Math.abs(b) > 0.05 * Math.abs(a) || a <= 0) continue; // rotated or mirrored
    const base = pageHeight - f;
    const x = e;
    const right = x + it.width;
    if (!it.str.trim()) {
      if (cur) cur.text += " ";
      if (it.hasEOL && cur) cur = undefined;
      continue;
    }
    const onBase = cur && Math.abs(base - cur.y - 0.8 * cur.size) < 0.35 * Math.max(size, cur.size);
    // (WP-L3) Right-to-left text is drawn moving left, often glyph by glyph: an item left of
    // the line's left edge carries it on when either holds right-to-left letters. Read left to
    // right only, every Hebrew glyph was a line (a one-letter "word") of its own.
    const leftward =
      onBase &&
      cur &&
      (RTL_LETTER.test(it.str) || RTL_LETTER.test(cur.text)) &&
      right < cur.x + 0.5 * size &&
      x < cur.last;
    const same = onBase && cur && (x > cur.last - 0.5 * size || leftward);
    if (cur && same) {
      // A raised or lowered piece (an index, a note marker) is its own word; small capitals
      // on the same baseline are not.
      const shifted = Math.abs(base - cur.y - 0.8 * cur.size) > 0.12 * cur.size;
      const gap = leftward ? cur.x - right : x - cur.last;
      // (WP-L3) pdf.js parts a right-to-left line where the direction changes, and the items
      // come in drawing order, not reading order: a number met after a Hebrew piece is no part
      // of the piece's last word ("מרבית" + "2020" is not "מרבית2020").
      const turn =
        RTL_LETTER.test(cur.text) &&
        /[\p{L}\p{N}]/u.test(it.str) &&
        RTL_LETTER.test(cur.lastStr ?? "") !== RTL_LETTER.test(it.str);
      const space = gap > 0.15 * size || shifted || cur.shifted || turn;
      if (space && !cur.text.endsWith(" ")) cur.text += " ";
      cur.shifted = shifted;
      cur.text += it.str;
      cur.lastStr = it.str;
      cur.last = right;
      cur.right = Math.max(cur.right, right);
      if (leftward) cur.x = Math.min(cur.x, x);
      if (!it.artifact) cur.artifact = false;
    } else {
      cur = {
        text: it.str,
        x,
        y: base - 0.8 * size,
        right,
        size,
        last: right,
        lastStr: it.str,
        artifact: it.artifact === true,
      };
      lines.push(cur);
    }
    if (it.hasEOL) cur = undefined;
  }
  return lines.map(({ last: _last, shifted: _s, lastStr: _t, artifact, ...l }) => ({
    ...l,
    ...(artifact ? { artifact: true } : {}),
    text: l.text.replace(/\s+/g, " ").trim(),
  }));
}
