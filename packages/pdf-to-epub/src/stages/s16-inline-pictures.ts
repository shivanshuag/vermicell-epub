// W-1782: draws the inline formula pictures the book's text still marks (s3-inline-pictures.ts).

import type { EpubImage } from "../epub/model.ts";
import { encodePng } from "../epub/png.ts";
import type { Box, PageRenderer } from "../types.ts";
import { type InlinePicture, PICTURE_MARK } from "./s3-inline-pictures.ts";
import { applyMask, thickenHairlines } from "./s16-floats.ts";

/** W-1782: pixels per em a formula's picture is drawn at: sharp at an e-reader's zoom. */
export const INLINE_PICTURE_PX_PER_EM = 48;
/** W-1782: the most pixels one shared render for a page's pictures may have. */
export const INLINE_PICTURE_RENDER_PX = 4_000_000;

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
      const raw = await render(pageIndex, { box: g.box, scale, raw: true }).catch(() => undefined);
      const all = raw?.rgba;
      if (!all?.width || !all.height) continue;
      for (const p of g.members) {
        const px = cut(all, g.box, p.box);
        if (!px) continue;
        if (p.mask.length) applyMask(px, p.box, p.mask, []);
        thickenHairlines(px);
        images[p.id] = {
          href: `images/${p.id}.png`,
          mediaType: "image/png",
          bytes: encodePng(px.data, px.width, px.height),
          inline: {
            widthEm: p.box.width / p.size,
            depthEm: (p.box.y + p.box.height - p.baseline) / p.size,
          },
        };
        n++;
      }
    }
  }
  return n;
}
