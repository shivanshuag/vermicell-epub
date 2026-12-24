// W-1782: draws the inline formula pictures the book's text still marks (s3-inline-pictures.ts).

import type { EpubImage } from "../epub/model.ts";
import { encodePng } from "../epub/png.ts";
import type { Box, PageRenderer } from "../types.ts";
import { type InlinePicture, PICTURE_MARK } from "./s3-inline-pictures.ts";
import { applyMask } from "./s16-floats.ts";

/** W-1782: pixels per em a formula's picture is drawn at: sharp at an e-reader's zoom. */
export const INLINE_PICTURE_PX_PER_EM = 48;
/** W-1782: the most pixels one shared render for a page's pictures may have. */
export const INLINE_PICTURE_RENDER_PX = 4_000_000;
/**
 * W-1861: the fewest pixels a level stroke of an inline picture is drawn thick: a reader that
 * shows the picture at a third of its size, picking rows, still meets it.
 */
export const INLINE_STROKE_PX = 3;
/** W-1861: paper (em of the line's size) kept over and under an inline picture's ink. */
const INK_EDGE_EM = 0.05;
/** W-1861: a level line of ink that runs this far (em) past both sides of an inline picture is
 * a rule of the page (a table's), not a stroke of the formula: a fraction bar, an overline or
 * "=" ends with its signs. */
const RULE_PAST_EM = 0.3;
/** W-1861: such a rule is at most this thick (em); a tint under the whole picture is not one. */
const RULE_MAX_EM = 0.15;

type Pixels = { data: Uint8ClampedArray; width: number; height: number };

function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/** The pixels of `box` out of a render of `whole` (both in page points). */
function cut(px: Pixels, whole: Box, box: Box): Pixels | undefined {
  const sx = px.width / whole.width,
    sy = px.height / whole.height;
  const x0 = Math.max(0, Math.round((box.x - whole.x) * sx)),
    y0 = Math.max(0, Math.round((box.y - whole.y) * sy));
  const x1 = Math.min(px.width, Math.round((box.x + box.width - whole.x) * sx)),
    y1 = Math.min(px.height, Math.round((box.y + box.height - whole.y) * sy));
  const width = x1 - x0,
    height = y1 - y0;
  if (width <= 0 || height <= 0) return undefined;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let r = 0; r < height; r++)
    data.set(
      px.data.subarray(((y0 + r) * px.width + x0) * 4, ((y0 + r) * px.width + x1) * 4),
      r * width * 4,
    );
  return { data, width, height };
}

const isInk = (d: Uint8ClampedArray, i: number, level: number) =>
  (d[i + 3] as number) > 16 &&
  ((d[i] as number) * 299 + (d[i + 1] as number) * 587 + (d[i + 2] as number) * 114) / 1000 < level;

/**
 * W-1861: paints white each band of at most `thick` rows of `pic` (cut at `box` from `all`, which
 * shows `whole`) that is ink across its width and runs on `past` pixels to the left and to the
 * right of it in `all`: a rule of the page drawn through the picture. Returns how many rows it
 * painted.
 */
export function paintRules(
  all: Pixels,
  whole: Box,
  box: Box,
  pic: Pixels,
  past: number,
  thick: number,
): number {
  const sx = all.width / whole.width,
    sy = all.height / whole.height;
  const x0 = Math.max(0, Math.round((box.x - whole.x) * sx));
  const y0 = Math.max(0, Math.round((box.y - whole.y) * sy));
  const x1 = x0 + pic.width;
  if (x0 - past < 0 || x1 + past > all.width) return 0;
  const through = (y: number) => {
    if (y >= all.height) return false;
    for (let x = x0 - past; x < x1 + past; x++)
      if (!isInk(all.data, (y * all.width + x) * 4, 235)) return false;
    return true;
  };
  let n = 0;
  for (let r = 0; r < pic.height; ) {
    if (!through(y0 + r)) {
      r++;
      continue;
    }
    let end = r;
    while (end < pic.height && through(y0 + end)) end++;
    if (end - r <= thick) {
      pic.data.fill(255, r * pic.width * 4, end * pic.width * 4);
      n += end - r;
    }
    r = end;
  }
  return n;
}

/**
 * W-1861: the first and last rows holding ink (anything not near-white), or undefined for a
 * blank picture.
 */
export function inkRows(px: Pixels): { top: number; bottom: number } | undefined {
  let top = -1,
    bottom = -1;
  for (let y = 0; y < px.height; y++)
    for (let x = 0; x < px.width; x++)
      if (isInk(px.data, (y * px.width + x) * 4, 235)) {
        if (top < 0) top = y;
        bottom = y;
        break;
      }
  return top < 0 ? undefined : { top, bottom };
}

/**
 * W-1861: draws every level stroke thinner than `rows` pixels (dark, under a pixel that is not)
 * `rows` thick, copying it onto the pixels under it that are not dark: the top bar of "[" one
 * pixel thick with a grey edge under it, which W-1355 leaves, is kept too. Changes the pixels
 * in place; returns how many it darkened.
 */
export function thickenStrokes(px: Pixels, rows: number): number {
  const { data, width, height } = px;
  const dark = (x: number, y: number) => isInk(data, (y * width + x) * 4, 128);
  let n = 0;
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) {
      if (!dark(x, y) || (y > 0 && dark(x, y - 1))) continue;
      let end = y;
      while (end < height && dark(x, end)) end++;
      const from = ((end - 1) * width + x) * 4;
      for (let k = end; k < y + rows && k < height && !dark(x, k); k++) {
        const j = (k * width + x) * 4;
        for (let c = 0; c < 3; c++) data[j + c] = data[from + c] as number;
        data[j + 3] = data[from + 3] as number;
        n++;
      }
      y = end;
    }
  }
  return n;
}

/**
 * W-1782: the pictures of the formulas whose marks are still in running text (a mark in a
 * dropped or pictured block is not drawn), added to `images` by id. Returns how many it drew.
 */
export async function drawInlinePictures(
  blocks: unknown,
  pictures: Map<string, InlinePicture>,
  render: PageRenderer | undefined,
  images: Record<string, EpubImage>,
): Promise<number> {
  if (!render) return 0;
  const used = new Set<string>();
  const walk = (v: unknown) => {
    if (Array.isArray(v)) for (const x of v) walk(x);
    else if (v && typeof v === "object") {
      const o = v as { kind?: unknown; text?: unknown };
      if (o.kind === "text" && typeof o.text === "string" && o.text.includes("￹"))
        for (const m of o.text.matchAll(PICTURE_MARK)) used.add(m[1] as string);
      for (const [k, x] of Object.entries(o)) if (k !== "lines" && k !== "box") walk(x);
    }
  };
  walk(blocks);
  // W-1782: the pictures of one page are cut from shared renders, each of at most
  // INLINE_PICTURE_RENDER_PX pixels, at the sharpest scale among them.
  const byPage = new Map<number, InlinePicture[]>();
  for (const id of [...used].sort()) {
    const p = pictures.get(id);
    if (!p) continue;
    const list = byPage.get(p.pageIndex) ?? [];
    list.push(p);
    byPage.set(p.pageIndex, list);
  }
  let n = 0;
  for (const [pageIndex, list] of byPage) {
    const scale = Math.max(...list.map((p) => INLINE_PICTURE_PX_PER_EM / Math.max(1, p.size)));
    const groups: Array<{ box: Box; members: InlinePicture[] }> = [];
    for (const p of [...list].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
      const last = groups[groups.length - 1];
      const box = last ? union(last.box, p.box) : p.box;
      if (last && box.width * box.height * scale * scale <= INLINE_PICTURE_RENDER_PX) {
        last.box = box;
        last.members.push(p);
      } else groups.push({ box: p.box, members: [p] });
    }
    for (const g of groups) {
      // W-1861: the render reaches a whole number of pixels past the pictures' sides, so that a
      // rule running through them shows (and the pixels stay where they were)
      const past = Math.ceil(RULE_PAST_EM * Math.max(...g.members.map((p) => p.size)) * scale);
      const wide = {
        ...g.box,
        x: g.box.x - (past + 1) / scale,
        width: g.box.width + (2 * past + 2) / scale,
      };
      const raw = await render(pageIndex, { box: wide, scale, raw: true }).catch(() => undefined);
      const all = raw?.rgba;
      if (!all?.width || !all.height) continue;
      for (const p of g.members) {
        const whole = cut(all, wide, p.box);
        if (!whole) continue;
        if (p.mask.length) applyMask(whole, p.box, p.mask, []);
        paintRules(all, wide, p.box, whole, past, Math.ceil(RULE_MAX_EM * p.size * scale));
        // W-1861: the picture is cut to the rows its ink covers, so that a tall box does not
        // push its line apart from the next, and its thin strokes are thickened
        const sy = whole.height / p.box.height;
        const ink = inkRows(whole);
        const edge = Math.ceil(INK_EDGE_EM * p.size * sy);
        const top = ink ? Math.max(0, ink.top - edge) : 0;
        const bottom = ink ? Math.min(whole.height, ink.bottom + 1 + edge) : whole.height;
        const px: Pixels = {
          width: whole.width,
          height: bottom - top,
          data: whole.data.slice(top * whole.width * 4, bottom * whole.width * 4),
        };
        thickenStrokes(px, INLINE_STROKE_PX);
        images[p.id] = {
          href: `images/${p.id}.png`,
          mediaType: "image/png",
          bytes: encodePng(px.data, px.width, px.height),
          inline: {
            widthEm: p.box.width / p.size,
            depthEm: (p.box.y + bottom / sy - p.baseline) / p.size,
          },
        };
        n++;
      }
    }
  }
  return n;
}
