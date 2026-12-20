// W-450 (new in WP-V): pages kept as pictures of the page. A page whose text cannot be trusted
// (a wrong text layer, W-121/W-92; a page the book reads out of order, W-84) is drawn whole as a
// full-page figure, so its content stays in the book as the reader would see it in the PDF,
// while the rest of the book converts as text. Its text lines become the picture's (as a float's
// do, W-114): none is dropped, and the report lists every such page.

import { BROKEN_MIN_CHARS } from "../constants.ts";
import type { Box, FloatRegion, PageLines } from "../types.ts";
import { scriptSignals, zeroAdvance } from "./s1-page-triage.ts";
import { pageTextBroken } from "./s4-book-triage.ts";

/** W-1570. Only defer W-450 when a drawing could account for the sole failing signal. */
export function possiblePlot(page: PageLines, language?: string): boolean {
  const t = page.triage;
  return Boolean(
    t.kind === "text" &&
      t.zeroWidthLetters &&
      (page.images.length || page.paths?.length) &&
      !pageTextBroken({ ...t, zeroWidthLetters: 0 }, language),
  );
}

/** W-1570. Each suspect letter must be an individually placed marker inside a
 * captioned figure that will be drawn. A missing run or one stray letter vetoes reflow. */
export function onlyPlotMarkers(page: PageLines, language?: string): boolean {
  let count = 0;
  const body: string[] = [];
  for (const l of page.lines) {
    if (!l.furniture && !l.caption) body.push(l.text);
    for (const r of l.runs) {
      if (!zeroAdvance(r) || !/\p{L}/u.test(r.text)) continue;
      if (!/^\p{L}$/u.test(r.text)) return false;
      const f = page.floats?.find((f) => f.id === l.float);
      if (
        l.furniture !== "float" ||
        l.floatTail ||
        l.caption ||
        f?.kind !== "figure" ||
        !f.caption?.length
      )
        return false;
      const b = f.crop ?? f.box;
      if (
        r.x < b.x ||
        r.y < b.y ||
        r.x + r.width > b.x + b.width ||
        r.y + r.height > b.y + b.height
      )
        return false;
      count++;
    }
  }
  if (!count || count !== page.triage.zeroWidthLetters) return false;
  const text = body.join("\n");
  const letters = text.match(/\p{L}/gu)?.length ?? 0;
  return (
    letters >= BROKEN_MIN_CHARS &&
    !pageTextBroken(
      {
        ...page.triage,
        chars: text.length,
        letters,
        script: scriptSignals(text),
        zeroWidthLetters: 0,
      },
      language,
    )
  );
}

/** W-450: the margin drawn round the page's content, in points. */
const PAGE_PICTURE_PAD_PT = 6;
/** W-450: a path covering this share of the page is its background, not its content. */
const BACKGROUND_SHARE = 0.9;

export interface PagePicture {
  pageIndex: number;
  /** The rule that took the page's text out: "W-121", "W-92" or "W-84". */
  rule: string;
}

/** The alt text of a page picture: what it is and why the page is not text. */
export function pagePictureAlt(label: string, rule: string): string {
  const why =
    rule === "W-84"
      ? "its text could not be put in reading order"
      : "its text layer maps the letters wrongly";
  return `Page ${label} of the original, kept as a picture: ${why}.`;
}

const union = (boxes: Box[]): Box | undefined => {
  if (!boxes.length) return undefined;
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.width));
  const y1 = Math.max(...boxes.map((b) => b.y + b.height));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
};

/**
 * W-450: makes the page one float, the picture of everything it draws apart from its
 * furniture (running heads and page numbers stay out of the box, though the picture may show
 * them): its body lines, images and paths, padded, within the page. Every body line becomes
 * the float's (`furniture: "float"`), so no later stage reads it as text. Returns the float, or
 * undefined for a page with nothing on it.
 */
export function picturePage(page: PageLines): FloatRegion | undefined {
  const id = `page-p${page.index + 1}`;
  const area = page.width * page.height;
  const body = page.lines.filter((l) => !l.furniture);
  const content = union([
    ...body.map((l) => l.box),
    ...page.images.map((im) => im.box),
    ...(page.paths ?? [])
      .filter((p) => p.box.width * p.box.height < BACKGROUND_SHARE * area)
      .map((p) => p.box),
  ]);
  if (!content) return undefined;
  const pad = PAGE_PICTURE_PAD_PT;
  const x0 = Math.max(0, content.x - pad);
  const y0 = Math.max(0, content.y - pad);
  const x1 = Math.min(page.width, content.x + content.width + pad);
  const y1 = Math.min(page.height, content.y + content.height + pad);
  if (x1 <= x0 || y1 <= y0) return undefined;
  const box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  for (const l of body) {
    l.furniture = "float";
    l.float = id;
  }
  return {
    id,
    pageIndex: page.index,
    kind: "figure",
    box,
    crop: box,
    text: "",
    // Drawn as JPEG at the photo scale: a page of text as PNG at the line-art scale was several
    // times the size, for no gain in what a reader shows.
    raster: true,
    spanning: true,
  };
}

/**
 * W-450: after W-114's float pass, the pictured pages lose the floats found on them (the page
 * picture holds them) and get their page float instead. Returns the page floats made.
 */
export function placePagePictures(
  pages: PageLines[],
  floats: FloatRegion[],
  pictured: Set<number>,
): { floats: FloatRegion[]; made: FloatRegion[] } {
  const made: FloatRegion[] = [];
  const out = floats.filter((f) => !pictured.has(f.pageIndex));
  for (const page of pages) {
    if (!pictured.has(page.index)) continue;
    // The lines W-114 tied to a float of its own are body lines again, for the page's float.
    for (const l of page.lines)
      if (l.furniture === "float") {
        l.furniture = undefined;
        l.float = undefined;
        l.floatTail = undefined;
      }
    const f = picturePage(page);
    page.floats = f ? [f] : [];
    if (f) {
      made.push(f);
      out.push(f);
    }
  }
  return { floats: out, made };
}
