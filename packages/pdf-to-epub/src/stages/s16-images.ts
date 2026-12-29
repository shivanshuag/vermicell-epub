// S16 images: filtering (W-79), figures and their placement and size (W-80), captions (W-81),
// the cover (W-82), tables kept as pictures of their region (W-65 steps 2–3) and the check that
// a picture is shown on its page (W-132).

import {
  BACKGROUND_AREA,
  BLANK_MAX_MARKED,
  BLANK_RING,
  BLANK_SPREAD,
  CAPTION_MAX_GAP_LP,
  COVER_IMAGE_AREA,
  COVER_MAX_WORDS,
  COVER_RENDER_PX,
  CROP_INK_BESIDE_TEXT,
  FILL_MAX_OFF,
  FLOAT_MAX_RENDER_PX,
  FLOAT_RENDER_SCALE,
  FLOAT_ZOOM_MAX_AREA,
  FLOAT_ZOOM_PX,
  MAX_IMAGE_PX,
  MIN_IMAGE_AREA,
  MIN_IMAGE_PX,
  PHOTO_PNG_BYTES_PER_PX,
  RULE_ASPECT,
  SHOWN_CELL_DIFF,
  SHOWN_CHROMA_DIFF,
  SHOWN_GRID,
  SHOWN_MAX_CELLS,
  SHOWN_RENDER_PX,
  TABLE_RENDER_DPI,
} from "../constants.ts";
import type { EpubImage } from "../epub/model.ts";
import { downscaleRgba, encodePng, imageSize } from "../epub/png.ts";
import type {
  Block,
  Box,
  FigureBlock,
  ImageBytes,
  Inline,
  Line,
  Orient,
  PageKind,
  PageRenderer,
  ParagraphBlock,
  RawImage,
} from "../types.ts";
import { imageType } from "./metadata.ts";
import { CAPTION_LABEL, CAPTION_OPENS, FIGURE_MIN_EM } from "./s16-floats.ts";
import { shownLog } from "./s16-shown-log.ts";
import { sharedCaptionId } from "./s16-side-captions.ts";
import { blockText, inlineText } from "./s18-inlines.ts";
import { UNSPACED_WORD_CHARS } from "./scripts.ts";

export interface ImagePage {
  index: number;
  width: number;
  height: number;
  kind: PageKind;
  images: RawImage[];
  /** Body lines (furniture lines may be present and are skipped). */
  lines: Line[];
  /** Region boxes, for widths (W-80); the text area is used when absent. */
  regions?: Box[];
}

export type DropReason = "background" | "furniture" | "tiny" | "rule" | "mask";

export interface FilteredImages {
  kept: RawImage[];
  /** Thin images: separators and scene-break cues, never output (W-79). */
  rules: RawImage[];
  dropped: Array<{ id: string; reason: DropReason }>;
}

const area = (b: Box) => b.width * b.height;

/** W-1284: two boxes are one place when every edge is this share of the larger side apart, or
 * closer. */
export const REPEAT_BOX_SHARE = 0.01;

/** W-1284: `a` and `b` cover the same place on the page. */
export function sameBox(a: Box, b: Box): boolean {
  const tol = REPEAT_BOX_SHARE * Math.max(a.width, a.height, b.width, b.height);
  return (
    Math.abs(a.x - b.x) <= tol &&
    Math.abs(a.y - b.y) <= tol &&
    Math.abs(a.x + a.width - (b.x + b.width)) <= tol &&
    Math.abs(a.y + a.height - (b.y + b.height)) <= tol
  );
}

/** W-1284: `b` lies inside `a`, to `REPEAT_BOX_SHARE` of its longest side. */
const holds = (a: Box, b: Box) =>
  intersect(a, b) >= (1 - REPEAT_BOX_SHARE) * b.width * b.height && b.width * b.height > 0;

function intersect(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

// W-1700: small marks beside a copyright line still identify the licence.
function copyrightMark(b: Box, lines: Line[]) {
  return (
    b.width > b.height &&
    lines.some(({ box: l, text }) => {
      const gap = l.x - b.x - b.width;
      return (
        gap >= 0 &&
        gap <= l.height &&
        l.y + l.height / 2 >= b.y &&
        l.y + l.height / 2 <= b.y + b.height &&
        /^\s*©/u.test(text)
      );
    })
  );
}

// W-1701: two footer marks and a repeated masthead can fall in the middle
// of the last section. Keep their order at the next section boundary.
function marksAfterContinuation(blocks: Block[], pages: ImagePage[], lp: number) {
  if (pages.length !== 2) return;
  const [first, second] = pages;
  if (!first || !second) return;
  const plain = (b: Block | undefined): b is FigureBlock & { box: Box } =>
    b?.kind === "figure" && !!b.box && !b.caption && !b.float && !b.pageMarkers;
  for (let i = 1; i + 4 < blocks.length; i++) {
    const a = blocks[i],
      b = blocks[i + 1],
      c = blocks[i + 2],
      continuation = blocks[i + 3],
      next = blocks[i + 4];
    if (
      !plain(a) ||
      !plain(b) ||
      !plain(c) ||
      blocks[i - 1]?.kind !== "paragraph" ||
      continuation?.kind !== "paragraph" ||
      next?.kind !== "heading"
    )
      continue;
    if (
      a.pageIndex !== first.index ||
      b.pageIndex !== first.index ||
      c.pageIndex !== second.index ||
      continuation.pageIndex !== second.index ||
      next.pageIndex !== second.index
    )
      continue;
    if ([a, b].some((f) => f.box.y < first.height * 0.9) || c.box.y > second.height * 0.1) continue;
    if (
      !blocks
        .slice(0, i)
        .some(
          (f) =>
            plain(f) &&
            f.pageIndex === first.index &&
            Math.abs(f.box.y - c.box.y) < lp &&
            Math.abs(f.box.x - c.box.x) < lp &&
            Math.abs(f.box.width - c.box.width) < 1 &&
            Math.abs(f.box.height - c.box.height) < 1,
        )
    )
      continue;
    blocks.splice(i, 4, continuation, a, b, c);
    break;
  }
}

// W-1702: a translucent strip behind stacked labels may be shorter than
// the outlines it overlays. Use the label pitch to find their outer ends.
// Cut in the gutter separating the labels from the neighbouring column.
function stripBox(b: Box, lines: Line[], page: ImagePage) {
  if (b.height <= 2 * b.width) return b;
  const labels = lines
    .filter((l) => insideShare(l.box, b) > 0.99)
    .sort((a, b) => a.box.y - b.box.y);
  const first = labels[0],
    last = labels.at(-1);
  if (!first || !last || labels.length < 3) return b;
  const pitch = (last.box.y - first.box.y) / (labels.length - 1);
  if (
    pitch < 2 * first.box.height ||
    labels.some(
      (l, i) =>
        l.text !== first.text ||
        Math.abs(l.box.x - first.box.x) > 1 ||
        Math.abs(l.box.y - first.box.y - i * pitch) > 1,
    )
  )
    return b;
  const top = Math.max(0, first.box.y + (first.box.height - pitch) / 2);
  const end = Math.min(page.height, last.box.y + (last.box.height + pitch) / 2);
  if (top >= b.y || end < b.y + b.height - first.box.height) return b;
  const neighbours = lines
    .flatMap((l) => l.runs)
    .filter((r) => r.y + r.height > top && r.y < end && r.x < b.x && r.x + r.width > b.x);
  if (!neighbours.length) return b;
  const edge = Math.max(...neighbours.map((r) => r.x + r.width));
  if (edge >= first.box.x) return b;
  const x = edge + (first.box.x - edge) / 4;
  return { x, y: top, width: b.x + b.width - x, height: Math.max(end, b.y + b.height) - top };
}

/** W-79. `repeated` are W-21 furniture ids; `ornaments` are images S10 made scene breaks. */
export function filterImages(
  page: ImagePage,
  repeated: Set<string> = new Set(),
  ornaments: Set<string> = new Set(),
  bodySize?: number,
): FilteredImages {
  const out: FilteredImages = { kept: [], rules: [], dropped: [] };
  const pageBox = { x: 0, y: 0, width: page.width, height: page.height };
  const pageArea = area(pageBox) || 1;
  const text = page.lines.filter((l) => !l.furniture);
  for (const image of page.images) {
    if (ornaments.has(image.id)) continue;
    const share = intersect(image.box, pageBox) / pageArea;
    const aspect =
      Math.max(image.box.width, image.box.height) /
      Math.max(0.01, Math.min(image.box.width, image.box.height));
    // W-79: one isolated stencil between lines can be a complete illustration.
    // W-132 will verify its painted box before keeping it.
    if (
      image.mask &&
      (!bodySize ||
        page.images.length !== 1 ||
        Math.min(image.box.width, image.box.height) < FIGURE_MIN_EM * bodySize ||
        page.lines.some((l) => intersect(l.box, image.box) > 0) ||
        !text.some((l) => l.box.y + l.box.height <= image.box.y) ||
        !text.some((l) => l.box.y >= image.box.y + image.box.height))
    )
      out.dropped.push({ id: image.id, reason: "mask" });
    else if (repeated.has(image.id)) out.dropped.push({ id: image.id, reason: "furniture" });
    else if (share >= BACKGROUND_AREA && text.some((l) => intersect(l.box, image.box) > 0))
      out.dropped.push({ id: image.id, reason: "background" });
    else if (aspect > RULE_ASPECT) out.rules.push(image);
    else if (
      image.pixelWidth < MIN_IMAGE_PX ||
      image.pixelHeight < MIN_IMAGE_PX ||
      (share < MIN_IMAGE_AREA && !copyrightMark(image.box, text))
    )
      out.dropped.push({ id: image.id, reason: "tiny" });
    else out.kept.push(image);
  }
  return out;
}

/** Re-encodes to PNG or keeps JPEG/PNG bytes, downscaling past MAX_IMAGE_PX (W-80). */
export function encodeImage(
  bytes: ImageBytes,
  maxSide = MAX_IMAGE_PX,
):
  | { bytes: Uint8Array; mediaType: "image/jpeg" | "image/png"; width: number; height: number }
  | undefined {
  if (bytes.encoded) {
    const size = imageSize(bytes.encoded.bytes);
    if (size && Math.max(size.width, size.height) <= maxSide) return { ...bytes.encoded, ...size };
    if (!bytes.rgba) return size ? { ...bytes.encoded, ...size } : undefined;
  }
  if (!bytes.rgba) return undefined;
  return encodeScaled(downscaleRgba(bytes.rgba.data, bytes.rgba.width, bytes.rgba.height, maxSide));
}

function encodeScaled(scaled: { data: Uint8ClampedArray; width: number; height: number }) {
  return {
    bytes: encodePng(scaled.data, scaled.width, scaled.height),
    mediaType: "image/png" as const,
    width: scaled.width,
    height: scaled.height,
  };
}

/**
 * W-581: a picture handed over as pixels is written as a PNG, unless it is a photo: an opaque
 * picture whose PNG takes over PHOTO_PNG_BYTES_PER_PX bytes a pixel (flat drawings, charts and
 * scans of text compress far below that) is written as a JPEG when one comes out smaller.
 */
export async function encodePicture(
  bytes: ImageBytes,
  jpeg?: (rgba: NonNullable<ImageBytes["rgba"]>) => Promise<Uint8Array | undefined>,
): Promise<ReturnType<typeof encodeImage>> {
  // W-1257: pixels are scaled down once, for the PNG and the JPEG alike.
  const size = bytes.encoded ? imageSize(bytes.encoded.bytes) : undefined;
  const kept = bytes.encoded && size && Math.max(size.width, size.height) <= MAX_IMAGE_PX;
  const down = (rgba: NonNullable<ImageBytes["rgba"]>) =>
    downscaleRgba(rgba.data, rgba.width, rgba.height, MAX_IMAGE_PX);
  let scaled = bytes.rgba && !kept ? down(bytes.rgba) : undefined;
  const png = scaled ? encodeScaled(scaled) : encodeImage(bytes);
  if (png?.mediaType !== "image/png" || !bytes.rgba || !jpeg) return png;
  if (png.bytes.length <= PHOTO_PNG_BYTES_PER_PX * png.width * png.height) return png;
  scaled ??= down(bytes.rgba);
  for (let i = 3; i < scaled.data.length; i += 4) if (scaled.data[i] !== 255) return png;
  const out = await jpeg({ data: scaled.data, width: scaled.width, height: scaled.height }).catch(
    () => undefined,
  );
  if (!out || out.length >= png.bytes.length) return png;
  return { bytes: out, mediaType: "image/jpeg", width: scaled.width, height: scaled.height };
}

/**
 * W-132/W-133: the scale (px per pt) a crop of an image's box is drawn at: the image's own
 * resolution (its pixels across the box it was placed at; long side over long side when drawn
 * at an angle or a quarter turn), no more
 * than a float may be drawn at (FLOAT_MAX_RENDER_PX on the long side, and the W-114 zoom: at
 * most FLOAT_RENDER_SCALE or, if larger, FLOAT_ZOOM_PX across and FLOAT_ZOOM_MAX_AREA px²).
 * Only the box is drawn, so the canvas is the crop's size.
 */
export function cropScale(image: {
  box: Box;
  pixelWidth: number;
  pixelHeight: number;
  orient?: Orient;
  slanted?: boolean;
  clipShape?: boolean;
  placed?: Box;
}): number {
  const w = Math.max(image.box.width, 1);
  const h = Math.max(image.box.height, 1);
  // A shape clip leaves the pixel count whole: they span the box the image was placed at.
  const at = image.clipShape && image.placed ? image.placed : image.box;
  const pw = Math.max(at.width, 1);
  const ph = Math.max(at.height, 1);
  const own =
    image.slanted || (image.orient && image.orient[0] === 0)
      ? Math.max(image.pixelWidth, image.pixelHeight) / Math.max(pw, ph)
      : image.pixelWidth / pw;
  const zoom = Math.min(FLOAT_ZOOM_PX / w, Math.sqrt(FLOAT_ZOOM_MAX_AREA / (w * h)));
  return Math.min(own, Math.max(FLOAT_RENDER_SCALE, zoom), FLOAT_MAX_RENDER_PX / Math.max(w, h));
}

/** W-132: the page drawn small, its long side SHOWN_RENDER_PX, as RGBA; undefined without a
 * renderer (the picture is then kept as extracted). */
async function renderSmall(
  render: PageRenderer | undefined,
  page: { index: number; width: number; height: number },
): Promise<ImageBytes["rgba"]> {
  if (!render) return undefined;
  const scale = SHOWN_RENDER_PX / Math.max(page.width, page.height, 1);
  const drawn = await render(page.index, { scale, raw: true }).catch(() => undefined);
  return drawn?.rgba;
}

/** W-133: the part of an image's pixels inside `crop` (fractions: left, top, right, bottom). */
function cropRgba(
  img: { data: Uint8ClampedArray; width: number; height: number },
  crop: [number, number, number, number],
): { data: Uint8ClampedArray; width: number; height: number } {
  const x0 = Math.min(img.width - 1, Math.max(0, Math.floor(crop[0] * img.width)));
  const y0 = Math.min(img.height - 1, Math.max(0, Math.floor(crop[1] * img.height)));
  const x1 = Math.max(x0 + 1, Math.min(img.width, Math.ceil(crop[2] * img.width)));
  const y1 = Math.max(y0 + 1, Math.min(img.height, Math.ceil(crop[3] * img.height)));
  const width = x1 - x0;
  const data = new Uint8ClampedArray(width * (y1 - y0) * 4);
  for (let y = y0; y < y1; y++)
    data.set(
      img.data.subarray((y * img.width + x0) * 4, (y * img.width + x1) * 4),
      (y - y0) * width * 4,
    );
  return { data, width, height: y1 - y0 };
}

/** The share of box `a`'s area that lies inside box `b`. */
function insideShare(a: Box, b: Box): number {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? (w * h) / Math.max(1e-9, a.width * a.height) : 0;
}

/**
 * W-132: an image's pixels turned to face the way the page draws them. `o` is the placement
 * matrix's axes as signs (see RawImage.orient): output pixel (x′, y′), centred, takes its
 * colour from image point u′ = o0·x′ + o1·y′, v′ = o2·x′ + o3·y′ (the axes matrix is its own
 * inverse's transpose), v running up the image.
 */
export function orientRgba(
  img: { data: Uint8ClampedArray; width: number; height: number },
  o: Orient,
): { data: Uint8ClampedArray; width: number; height: number } {
  const quarter = o[0] === 0;
  const width = quarter ? img.height : img.width;
  const height = quarter ? img.width : img.height;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    const fy = (y + 0.5) / height - 0.5;
    for (let x = 0; x < width; x++) {
      const fx = (x + 0.5) / width - 0.5;
      const u = o[0] * fx + o[1] * fy + 0.5;
      const v = o[2] * fx + o[3] * fy + 0.5;
      const col = Math.min(img.width - 1, Math.max(0, Math.floor(u * img.width)));
      const row = Math.min(img.height - 1, Math.max(0, Math.floor((1 - v) * img.height)));
      const s = (row * img.width + col) * 4;
      const t = (y * width + x) * 4;
      data[t] = img.data[s] ?? 0;
      data[t + 1] = img.data[s + 1] ?? 0;
      data[t + 2] = img.data[s + 2] ?? 0;
      data[t + 3] = img.data[s + 3] ?? 0;
    }
  }
  return { data, width, height };
}

/** W-132: an encoded JPEG decoded to about twice its box's size on the check drawing (RGBA);
 * undefined when it cannot be read (it is then kept unchecked). */
async function decodeSmall(
  bytes: Uint8Array,
  box: Box,
  page: { width: number; height: number },
): Promise<{ data: Uint8ClampedArray; width: number; height: number } | undefined> {
  try {
    const { JpegImage } = await import("pdfjs-dist/legacy/image_decoders/pdf.image_decoders.mjs");
    const jpeg = new JpegImage();
    jpeg.parse(bytes);
    const long = Math.max(jpeg.width, jpeg.height);
    if (!(long > 0) || jpeg.numComponents > 4) return undefined;
    const onCheck =
      (2 * SHOWN_RENDER_PX * Math.max(box.width, box.height)) /
      Math.max(page.width, page.height, 1);
    const k = Math.min(1, Math.max(SHOWN_GRID * 4, onCheck) / long);
    const width = Math.max(1, Math.round(jpeg.width * k));
    const height = Math.max(1, Math.round(jpeg.height * k));
    const data = jpeg.getData({ width, height, forceRGBA: true });
    return data.length === width * height * 4 ? { data, width, height } : undefined;
  } catch {
    return undefined;
  }
}

/** Colour levels per channel in the flatness histogram (W-132). */
const FLAT_LEVELS = 64;

/** Grey levels (0…1, over white) of a pixel rectangle, averaged into gw × gh cells, and whether
 * it is flat (W-132): nearly every pixel inside its outer ring within BLANK_SPREAD, in each
 * colour channel, of the rectangle's own most common colour (its paper), whatever that is. */
function greyGrid(
  img: { data: Uint8ClampedArray; width: number },
  rect: { x0: number; y0: number; x1: number; y1: number },
  gw: number,
  gh: number,
): {
  cells: Float64Array;
  chroma: Float64Array;
  flat: boolean;
  paper: number;
  mode: Colour;
} {
  const out = new Float64Array(gw * gh);
  const chroma = new Float64Array(gw * gh);
  const hist = freshHist();
  let counted = 0;
  const w = rect.x1 - rect.x0;
  const h = rect.y1 - rect.y0;
  const d = img.data;
  // The outer ring of pixels mixes with what lies around the box; it does not count.
  const small = w < 3 || h < 3;
  // Row by row as the pixels lie in memory: each cell still adds its own in the same order.
  for (let gy = 0; gy < gh; gy++) {
    const y0 = rect.y0 + Math.floor((gy * h) / gh);
    const y1 = Math.max(y0 + 1, rect.y0 + Math.floor(((gy + 1) * h) / gh));
    for (let y = y0; y < y1; y++) {
      const inner = small || (y > rect.y0 && y < rect.y1 - 1);
      for (let gx = 0; gx < gw; gx++) {
        const x0 = rect.x0 + Math.floor((gx * w) / gw);
        const x1 = Math.max(x0 + 1, rect.x0 + Math.floor(((gx + 1) * w) / gw));
        const cell = gy * gw + gx;
        let sum = out[cell] as number;
        let colour = chroma[cell] as number;
        for (let x = x0, s = (y * img.width + x0) * 4; x < x1; x++, s += 4) {
          const alpha = d[s + 3];
          const counts = inner && (small || (x > rect.x0 && x < rect.x1 - 1));
          if (counts) counted++;
          // W-1257: an opaque pixel is its own colour (the sums below are the same numbers).
          if (alpha === 255) {
            const r = d[s] as number;
            const g = d[s + 1] as number;
            const b = d[s + 2] as number;
            sum += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            colour += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
            if (counts) count(hist, r, g, b);
          } else {
            const a = (alpha ?? 255) / 255;
            // Transparent parts count as white paper.
            const r = (d[s] ?? 0) * a + 255 * (1 - a);
            const g = (d[s + 1] ?? 0) * a + 255 * (1 - a);
            const b = (d[s + 2] ?? 0) * a + 255 * (1 - a);
            sum += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            colour += (Math.max(r, g, b) - Math.min(r, g, b)) / 255;
            if (counts) count(hist, r, g, b);
          }
        }
        out[cell] = sum;
        chroma[cell] = colour;
      }
    }
    for (let gx = 0; gx < gw; gx++) {
      const x0 = Math.floor((gx * w) / gw);
      const n = (y1 - y0) * Math.max(1, Math.floor(((gx + 1) * w) / gw) - x0);
      out[gy * gw + gx] = (out[gy * gw + gx] as number) / n;
      chroma[gy * gw + gx] = (chroma[gy * gw + gx] as number) / n;
    }
  }
  const { mode, off } = modeOf(hist, counted);
  const [mr, mg, mb] = mode;
  const paper = (0.299 * mr + 0.587 * mg + 0.114 * mb + 0.5) / FLAT_LEVELS;
  return { cells: out, chroma, flat: off <= BLANK_MAX_MARKED, paper, mode };
}

/** A colour as FLAT_LEVELS levels per channel. */
type Colour = [number, number, number];

const LEVEL_BITS = Math.log2(FLAT_LEVELS);
const LEVEL_SHIFT = 8 - LEVEL_BITS;

// W-1257 (new in WP-CM): one histogram serves every count, and the bins a count touched are
// listed, so emptying it and reading its mode visit those bins rather than all FLAT_LEVELS³.
// (Every count runs to its modeOf without awaiting, so no two use it at once.)
const BINS = new Uint32Array(FLAT_LEVELS ** 3);
const TOUCHED = new Uint32Array(FLAT_LEVELS ** 3);
let touched = 0;

function freshHist(): Uint32Array {
  for (let t = 0; t < touched; t++) BINS[TOUCHED[t] as number] = 0;
  touched = 0;
  return BINS;
}

function countLevel(hist: Uint32Array, k: number): void {
  const c = (hist[k] ?? 0) + 1;
  hist[k] = c;
  if (c === 1) TOUCHED[touched++] = k;
}

function count(hist: Uint32Array, r: number, g: number, b: number): void {
  countLevel(
    hist,
    ((((r >> LEVEL_SHIFT) << LEVEL_BITS) | (g >> LEVEL_SHIFT)) << LEVEL_BITS) | (b >> LEVEL_SHIFT),
  );
}

const colourOf = (i: number): Colour => [
  i >> (2 * LEVEL_BITS),
  (i >> LEVEL_BITS) & (FLAT_LEVELS - 1),
  i & (FLAT_LEVELS - 1),
];

/** Two colours lie within BLANK_SPREAD of each other in every channel. */
const near = (a: Colour, b: Colour) =>
  Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2])) <=
  BLANK_SPREAD * FLAT_LEVELS;

/** The most common colour of a histogram's pixels, and the share of them not near it. */
function modeOf(hist: Uint32Array, counted: number): { mode: Colour; off: number } {
  // The lowest bin of the highest count, as a scan of every bin finds it.
  let top = 0;
  let most = hist[0] ?? 0;
  for (let t = 0; t < touched; t++) {
    const i = TOUCHED[t] as number;
    const c = hist[i] ?? 0;
    if (c > most || (c === most && i < top)) {
      top = i;
      most = c;
    }
  }
  const mode = colourOf(top);
  let marked = 0;
  for (let t = 0; t < touched; t++) {
    const i = TOUCHED[t] as number;
    const c = hist[i] ?? 0;
    if (c && !near(colourOf(i), mode)) marked += c;
  }
  return { mode, off: counted ? marked / counted : 0 };
}

/**
 * W-132 rule A: the share of a picture's pixels (over white where transparent) not near its most
 * common colour, and that colour. A picture with at most FILL_MAX_OFF of them is one colour.
 */
export function offColour(img: { data: Uint8ClampedArray; width: number; height: number }): {
  off: number;
  mode: Colour;
} {
  const hist = freshHist();
  const d = img.data;
  const n = img.width * img.height;
  for (let s = 0; s < n * 4; s += 4) {
    const alpha = d[s + 3];
    if (alpha === 255) {
      count(hist, d[s] as number, d[s + 1] as number, d[s + 2] as number);
      continue;
    }
    const a = (alpha ?? 255) / 255;
    count(
      hist,
      (d[s] ?? 0) * a + 255 * (1 - a),
      (d[s + 1] ?? 0) * a + 255 * (1 - a),
      (d[s + 2] ?? 0) * a + 255 * (1 - a),
    );
  }
  return modeOf(hist, n);
}

/**
 * W-132 rule A: a picture of one colour is a fill, not a picture, when the page shows that
 * colour behind what it draws on it: the box's most common colour on the drawing is the
 * picture's. (A one-colour picture the page shows otherwise, given its shape by a mask or
 * decoded wrongly, is not a fill.)
 */
export function isFill(
  picture: { data: Uint8ClampedArray; width: number; height: number },
  box: Box,
  page: { width: number; height: number },
  drawn: { data: Uint8ClampedArray; width: number; height: number } | undefined,
): { fill: boolean; off: number } {
  const { off, mode } = offColour(picture);
  if (off > FILL_MAX_OFF || !drawn) return { fill: false, off };
  const sx = drawn.width / page.width;
  const sy = drawn.height / page.height;
  const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, Math.round(v)));
  const x0 = clamp(box.x * sx, drawn.width);
  const y0 = clamp(box.y * sy, drawn.height);
  const x1 = clamp((box.x + box.width) * sx, drawn.width);
  const y1 = clamp((box.y + box.height) * sy, drawn.height);
  if (x1 <= x0 || y1 <= y0) return { fill: false, off };
  const g = greyGrid(drawn, { x0, y0, x1, y1 }, 1, 1);
  return { fill: near(g.mode, mode), off };
}

/**
 * W-134: how much of a crop is not its text. On the drawing of the box (the outer BLANK_RING
 * pixels, where a panel's frame lies, left out), the ink is every pixel not near the box's most
 * common colour; the result is the share of the ink lying outside the page's text lines in the
 * box (each line's box padded by a pixel). Undefined when no text line lies in the box. A text
 * panel or a banner keeps nearly all its ink under its lines; a photo, map or chart keeps most
 * of it around its labels.
 */
export function inkBesideText(
  box: Box,
  lines: Array<{ box: Box }>,
  page: { width: number; height: number },
  drawn: { data: Uint8ClampedArray; width: number; height: number },
): number | undefined {
  const sx = drawn.width / page.width;
  const sy = drawn.height / page.height;
  const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, Math.round(v)));
  const x0 = clamp(box.x * sx + BLANK_RING, drawn.width);
  const y0 = clamp(box.y * sy + BLANK_RING, drawn.height);
  const x1 = clamp((box.x + box.width) * sx - BLANK_RING, drawn.width);
  const y1 = clamp((box.y + box.height) * sy - BLANK_RING, drawn.height);
  if (x1 <= x0 || y1 <= y0) return undefined;
  const masks = lines
    .filter((l) => insideShare(l.box, box) > 0.5)
    .map((l) => ({
      x0: Math.floor(l.box.x * sx) - 1,
      y0: Math.floor(l.box.y * sy) - 1,
      x1: Math.ceil((l.box.x + l.box.width) * sx) + 1,
      y1: Math.ceil((l.box.y + l.box.height) * sy) + 1,
    }));
  if (!masks.length) return undefined;
  const hist = freshHist();
  const d = drawn.data;
  const colour = (x: number, y: number): Colour => {
    const s = (y * drawn.width + x) * 4;
    const a = (d[s + 3] ?? 255) / 255;
    return [
      ((d[s] ?? 0) * a + 255 * (1 - a)) >> LEVEL_SHIFT,
      ((d[s + 1] ?? 0) * a + 255 * (1 - a)) >> LEVEL_SHIFT,
      ((d[s + 2] ?? 0) * a + 255 * (1 - a)) >> LEVEL_SHIFT,
    ];
  };
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      const [r, g, b] = colour(x, y);
      countLevel(hist, (((r << LEVEL_BITS) | g) << LEVEL_BITS) | b);
    }
  const { mode } = modeOf(hist, (x1 - x0) * (y1 - y0));
  let marked = 0;
  let besides = 0;
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) {
      if (near(colour(x, y), mode)) continue;
      marked++;
      if (!masks.some((m) => x >= m.x0 && x < m.x1 && y >= m.y0 && y < m.y1)) besides++;
    }
  return marked ? besides / marked : undefined;
}

/** W-132 rule B: the page's own colour just outside a rectangle of the drawing (a band
 * BLANK_RING pixels wide; white when the rectangle fills the page). */
function paperAround(
  img: { data: Uint8ClampedArray; width: number; height: number },
  rect: { x0: number; y0: number; x1: number; y1: number },
): Colour {
  const hist = freshHist();
  let counted = 0;
  const d = img.data;
  for (
    let y = Math.max(0, rect.y0 - BLANK_RING);
    y < Math.min(img.height, rect.y1 + BLANK_RING);
    y++
  )
    for (
      let x = Math.max(0, rect.x0 - BLANK_RING);
      x < Math.min(img.width, rect.x1 + BLANK_RING);
      x++
    ) {
      if (x >= rect.x0 && x < rect.x1 && y >= rect.y0 && y < rect.y1) continue;
      const s = (y * img.width + x) * 4;
      const a = (d[s + 3] ?? 255) / 255;
      count(
        hist,
        (d[s] ?? 0) * a + 255 * (1 - a),
        (d[s + 1] ?? 0) * a + 255 * (1 - a),
        (d[s + 2] ?? 0) * a + 255 * (1 - a),
      );
      counted++;
    }
  const white = FLAT_LEVELS - 1;
  return counted ? modeOf(hist, counted).mode : [white, white, white];
}

/**
 * W-132: whether the page shows an extracted picture as it is. The page's box is drawn as the
 * reader sees it, text and all; the picture's pixels are first turned to face the way the page
 * draws them. "Flat" is nearly one colour, whatever its colour (see greyGrid).
 * - "blank": the page's box shows bare paper: it is flat, in the colour of the page just around
 *   it (a flat dark or coloured box on white paper is not blank);
 * - "same": the picture and the box match on a grey grid once each is set to its own contrast
 *   (see sameCells);
 * - "differs": the page shows something else there (the picture masked, covered, drawn at an
 *   angle, or a logo only the page's drawing shows).
 */
export function shownAs(
  /** Undefined when the page draws the picture at an angle: it cannot be "same". */
  picture: { data: Uint8ClampedArray; width: number; height: number } | undefined,
  box: Box,
  page: { width: number; height: number },
  drawn: { data: Uint8ClampedArray; width: number; height: number } | undefined,
): "same" | "differs" | "blank" {
  if (!drawn || (picture && (picture.width < 1 || picture.height < 1))) return "same";
  const sx = drawn.width / page.width;
  const sy = drawn.height / page.height;
  const clamp = (v: number, hi: number) => Math.min(hi, Math.max(0, Math.round(v)));
  const rect = {
    x0: clamp(box.x * sx, drawn.width),
    y0: clamp(box.y * sy, drawn.height),
    x1: clamp((box.x + box.width) * sx, drawn.width),
    y1: clamp((box.y + box.height) * sy, drawn.height),
  };
  if (rect.x1 <= rect.x0 || rect.y1 <= rect.y0) return "same"; // off the page: nothing to compare
  const gw = Math.min(SHOWN_GRID, rect.x1 - rect.x0, picture?.width ?? SHOWN_GRID);
  const gh = Math.min(SHOWN_GRID, rect.y1 - rect.y0, picture?.height ?? SHOWN_GRID);
  const onPage = greyGrid(drawn, rect, gw, gh);
  if (onPage.flat && near(onPage.mode, paperAround(drawn, rect))) return "blank";
  if (!picture) return "differs";
  const own = greyGrid(picture, { x0: 0, y0: 0, x1: picture.width, y1: picture.height }, gw, gh);
  return sameCells(own, onPage, gw, gh) ? "same" : "differs";
}

/**
 * W-132: two grey grids (gw × gh cells) show the same picture. Each grid is stretched to its own
 * contrast (darkest cell 0, lightest 1; a grid spanning less than SHOWN_CELL_DIFF is stretched
 * only as far as that span would be), so a faint picture and a strong one are compared by their
 * shapes. The outer ring of cells, which mixes with what lies around the box, does not count.
 * Only cells with content on either side count: farther than SHOWN_CELL_DIFF from the grid's
 * paper (stretched alike), or coloured (colourfulness, max − min channel, above
 * SHOWN_CHROMA_DIFF). A cell matches when its grey lies within SHOWN_CELL_DIFF, and its
 * colourfulness (not stretched) within SHOWN_CHROMA_DIFF, of the range the other grid spans in
 * the 3 × 3 cells around it (the two grids are cut from pixels that do not line up exactly): a
 * grey picture the page paints in colour differs. At most SHOWN_MAX_CELLS of them may not match.
 */
function sameCells(
  a: { cells: Float64Array; chroma: Float64Array; paper: number },
  b: { cells: Float64Array; chroma: Float64Array; paper: number },
  gw: number,
  gh: number,
): boolean {
  const ring = gw >= 3 && gh >= 3 ? 1 : 0;
  const inside = (i: number) => {
    const x = i % gw;
    const y = Math.floor(i / gw);
    return x >= ring && x < gw - ring && y >= ring && y < gh - ring;
  };
  const scaled = (g: { cells: Float64Array; paper: number }) => {
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    g.cells.forEach((v, i) => {
      if (!inside(i)) return;
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    });
    const range = Math.max(hi - lo, SHOWN_CELL_DIFF);
    return { n: Array.from(g.cells, (v) => (v - lo) / range), paper: (g.paper - lo) / range };
  };
  const { n: na, paper: pa } = scaled(a);
  const { n: nb, paper: pb } = scaled(b);
  // Within SHOWN_CELL_DIFF of the range the other grid spans around the cell: a cell that
  // straddles an edge in one grid mixes its neighbours' values.
  const near = (x: number, other: ArrayLike<number>, cx: number, cy: number, by: number) => {
    let lo = Number.POSITIVE_INFINITY;
    let hi = Number.NEGATIVE_INFINITY;
    for (let y = Math.max(0, cy - 1); y <= Math.min(gh - 1, cy + 1); y++)
      for (let k = Math.max(0, cx - 1); k <= Math.min(gw - 1, cx + 1); k++) {
        const v = other[y * gw + k] ?? 0;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    return x >= lo - by && x <= hi + by;
  };
  let content = 0;
  let differ = 0;
  for (let i = 0; i < na.length; i++) {
    if (!inside(i)) continue;
    const x = na[i] ?? 0;
    const y = nb[i] ?? 0;
    const ca = a.chroma[i] ?? 0;
    const cb = b.chroma[i] ?? 0;
    const shape = Math.abs(x - pa) > SHOWN_CELL_DIFF || Math.abs(y - pb) > SHOWN_CELL_DIFF;
    const colour = Math.max(ca, cb) > SHOWN_CHROMA_DIFF;
    if (!shape && !colour) continue;
    content++;
    const cx = i % gw;
    const cy = Math.floor(i / gw);
    if (
      !near(x, nb, cx, cy, SHOWN_CELL_DIFF) ||
      !near(y, na, cx, cy, SHOWN_CELL_DIFF) ||
      !near(ca, b.chroma, cx, cy, SHOWN_CHROMA_DIFF) ||
      !near(cb, a.chroma, cx, cy, SHOWN_CHROMA_DIFF)
    )
      differ++;
  }
  return differ <= SHOWN_MAX_CELLS * content;
}

export interface FigureSource {
  image(pageIndex: number, id: string): Promise<ImageBytes | undefined>;
  render?: PageRenderer;
  /** W-581: a JPEG encoder for photos handed over as pixels. */
  jpeg?: (rgba: NonNullable<ImageBytes["rgba"]>) => Promise<Uint8Array | undefined>;
}

export interface FiguresInput {
  blocks: Block[];
  pages: ImagePage[];
  source: FigureSource;
  /** W-1283: true once the time cap is passed; the stage then stops (`stopped`). */
  overTime?: () => boolean;
  /** W-21 repeated images, by page. */
  repeated?: Record<number, string[]>;
  /** Pages already consumed (the cover page when its image became the cover). */
  skipPages?: Set<number>;
  /** W-743: the page drawn whole as the cover (W-82 step 2); its pictures are in the cover. */
  coverPage?: number;
  linePitch?: number;
  bodySize?: number;
}

export interface FiguresResult {
  blocks: Block[];
  images: Record<string, EpubImage>;
  figures: number;
  captions: number;
  /** Images inside a text line, which W-80 wants inline; not placed in version 1. */
  inlineSkipped: number;
  tablesAsImages: number;
  tablesAsRows: number;
  /** W-1283: the stage stopped at the time cap before it had drawn everything. */
  stopped?: boolean;
  dropped: Array<{
    pageIndex: number;
    id: string;
    reason: DropReason | "unreadable" | "not shown" | "one colour" | "text" | "cover" | "repeat";
  }>;
  warnings: string[];
}

const CAPTION_WORDS = /^(figure|fig\.|plate|table|map|illustration)\b/i;

/** W-80/W-81/W-65: figures inserted into the stream, captions attached, tables rendered. */
export async function placeFigures(input: FiguresInput): Promise<FiguresResult> {
  const lp = input.linePitch ?? 14;
  const result: FiguresResult = {
    blocks: [],
    images: {},
    figures: 0,
    captions: 0,
    inlineSkipped: 0,
    tablesAsImages: 0,
    tablesAsRows: 0,
    dropped: [],
    warnings: [],
  };
  const ornaments = new Set(
    input.blocks.flatMap((b) => (b.kind === "scene-break" && b.imageId ? [b.imageId] : [])),
  );
  let blocks = input.blocks.slice();
  const log = shownLog(); // W-132 measuring only
  const pages = [...input.pages].sort((a, b) => a.index - b.index);

  for (const page of pages) {
    if (input.skipPages?.has(page.index)) continue;
    // W-1283 (new in WP-CY): drawings are the costly part of the stage, so the time cap is
    // checked before each page's pictures (the caller passes the hard cap, not the budget).
    if (input.overTime?.()) {
      result.stopped = true;
      return result;
    }
    // W-132: the page as drawn, small, made the first time a picture on it is checked.
    let drawn: Promise<ImageBytes["rgba"]> | undefined;
    const drawnPage = () => {
      drawn ??= renderSmall(input.source.render, page);
      return drawn;
    };
    const filtered = filterImages(
      page,
      new Set(input.repeated?.[page.index] ?? []),
      ornaments,
      input.source.render ? input.bodySize : undefined,
    );
    for (const d of filtered.dropped) result.dropped.push({ pageIndex: page.index, ...d });
    const text = page.lines.filter((l) => !l.furniture);
    const imageOnly = page.kind === "image-only" || (text.length === 0 && filtered.kept.length > 0);
    // Topmost first, so insertion order follows the page.
    const kept = [...filtered.kept].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
    // W-1284: what this page has placed: pictures by id, and boxes drawn from the page.
    const placedHere: Array<{ id: string; box: Box }> = [];
    const drawnHere: Box[] = [];
    for (const image of kept) {
      // W-1284 (new in WP-CY): a picture the page draws again at the same place (a layered or
      // repeated drawing of one image) is shown once.
      if (placedHere.some((p) => p.id === image.id && sameBox(p.box, image.box))) {
        result.dropped.push({ pageIndex: page.index, id: image.id, reason: "repeat" });
        continue;
      }
      // W-743 (WP-AK): page 1 drawn whole as the cover shows its pictures already; placed
      // again in the text they made the cover twice over (its photo under the masthead).
      if (page.index === input.coverPage) {
        result.dropped.push({ pageIndex: page.index, id: image.id, reason: "cover" });
        continue;
      }
      // W-80: an image no taller than 1.5 lines inside a text line belongs in that line.
      const inLine = text.find(
        (l) =>
          image.box.height <= 1.5 * l.box.height &&
          image.box.y + image.box.height / 2 >= l.box.y &&
          image.box.y + image.box.height / 2 <= l.box.y + l.box.height &&
          image.box.x < l.box.x + l.box.width &&
          image.box.x + image.box.width > l.box.x,
      );
      if (inLine && !imageOnly) {
        result.inlineSkipped++;
        continue;
      }
      // Integration: when the extractor cannot hand over the image's pixels, render its box at
      // the image's own resolution (as W-82 does for the cover).
      // W-132: a picture is kept as its own pixels, turned to face the way the page draws them,
      // when the page shows it as it is; otherwise the page's drawing of its box stands in. A
      // picture of one colour is a fill behind what the page draws on it, and a box that shows
      // bare paper shows nothing: neither gives a picture.
      // W-133: a picture clipped to a shape shows only as the page draws it; one cut by a
      // rectangle keeps the part of its pixels left showing (an encoded one cannot be cut).
      const angled = (image.slanted || image.clipShape) && input.source.render !== undefined;
      const raw =
        input.source.render && !image.mask
          ? await input.source.image(page.index, image.id).catch(() => undefined)
          : undefined;
      let bytes =
        angled || image.mask
          ? undefined
          : (raw ?? (await input.source.image(page.index, image.id).catch(() => undefined)));
      // An encoded picture cannot be cut: the page's drawing of its clipped box stands in.
      const uncut = !!(bytes && image.crop && !bytes.rgba && input.source.render);
      if (bytes && image.crop)
        bytes = bytes.rgba ? { rgba: cropRgba(bytes.rgba, image.crop) } : undefined;
      if (bytes?.rgba && image.orient) bytes = { rgba: orientRgba(bytes.rgba, image.orient) };
      // An encoded JPEG is decoded small for the check only; kept, it stays the original file.
      const jpeg =
        !angled && !bytes?.rgba && bytes?.encoded?.mediaType === "image/jpeg" && input.source.render
          ? await decodeSmall(bytes.encoded.bytes, image.box, page)
          : undefined;
      let checked = false;
      if (angled || uncut || bytes?.rgba || jpeg) {
        checked = true;
        const own = bytes?.rgba ?? (jpeg && image.orient ? orientRgba(jpeg, image.orient) : jpeg);
        // Rule A looks at the raw pixels left showing, however the page draws them.
        const pixels =
          bytes?.rgba ??
          jpeg ??
          (raw?.rgba
            ? image.crop
              ? cropRgba(raw.rgba, image.crop)
              : raw.rgba
            : raw?.encoded?.mediaType === "image/jpeg"
              ? await decodeSmall(raw.encoded.bytes, image.box, page)
              : undefined);
        const onPage = await drawnPage();
        const { fill, off } =
          pixels && pixels.width > 0 && pixels.height > 0
            ? isFill(pixels, image.box, page, onPage)
            : { fill: false, off: undefined };
        const shown = shownAs(own, image.box, page, onPage);
        // W-134: a crop whose ink lies mostly under the page's text lines is that text (a boxed
        // panel, a banner): the text comes out as text, and the crop would show it twice.
        const besideText =
          shown === "differs" && !fill && onPage
            ? inkBesideText(image.box, text, page, onPage)
            : undefined;
        const isText = besideText !== undefined && besideText <= CROP_INK_BESIDE_TEXT;
        const decision =
          fill || shown === "blank" || isText ? "dropped" : shown === "differs" ? "crop" : "kept";
        await log?.record(
          {
            page: page.index,
            id: image.id,
            box: image.box,
            decision,
            shown,
            off,
            orient: image.orient,
            slanted: image.slanted,
            encoded: (jpeg !== undefined && !image.orient) || undefined,
            clip: image.crop ? "rect" : image.clipShape ? "shape" : undefined,
            // The page's text lines inside the box: drawn into a crop and also written as text.
            textLines:
              shown === "differs"
                ? text.filter((l) => insideShare(l.box, image.box) > 0.5).length
                : undefined,
            besideText,
          },
          page,
          own,
          onPage,
        );
        if (fill || shown === "blank" || isText) {
          result.dropped.push({
            pageIndex: page.index,
            id: image.id,
            reason: fill ? "one colour" : isText ? "text" : "not shown",
          });
          continue;
        }
        // A JPEG the page turns cannot be kept as its file: the drawing of its box, at its own
        // resolution, is the picture turned.
        if (shown === "differs" || (jpeg && image.orient)) bytes = undefined;
      }
      // W-1284: the page's drawing of a box shows everything drawn there; a second picture
      // whose box is one already drawn from the page would be the same drawing again.
      if (!bytes && input.source.render && drawnHere.some((b) => sameBox(b, image.box))) {
        result.dropped.push({ pageIndex: page.index, id: image.id, reason: "repeat" });
        continue;
      }
      // (Changed in WP-HR) So is a picture on a page with no text that lies inside such a box.
      if (text.length === 0 && drawnHere.some((b) => holds(b, image.box))) {
        result.dropped.push({ pageIndex: page.index, id: image.id, reason: "repeat" });
        continue;
      }
      const fromPage = !bytes && !!input.source.render;
      if (!bytes && input.source.render) {
        const side = Math.max(image.box.width, image.box.height, 1);
        const px = Math.min(Math.max(image.pixelWidth, image.pixelHeight), COVER_RENDER_PX);
        const old = px / side;
        const scale = checked ? cropScale(image) : old;
        bytes = await input.source
          .render(
            page.index,
            image.mask
              ? { box: image.box, scale, raw: true }
              : { box: stripBox(image.box, text, page), scale, format: "jpeg" },
          )
          .catch(() => undefined);
        if (image.mask && (!bytes?.rgba || offColour(bytes.rgba).off <= FILL_MAX_OFF)) {
          result.dropped.push({ pageIndex: page.index, id: image.id, reason: "mask" });
          continue;
        }
        if (log && checked) {
          // Measuring only: the crop as the earlier scale (long side, capped at COVER_RENDER_PX) drew it.
          const was = await input.source
            .render(page.index, { box: image.box, scale: old, format: "jpeg" })
            .catch(() => undefined);
          const size = (b: ImageBytes | undefined) => {
            const e = b ? encodeImage(b) : undefined;
            return e ? [e.width, e.height, e.bytes.length] : null;
          };
          await log.crop({ page: page.index, id: image.id, now: size(bytes), was: size(was) });
        }
      }
      const encoded = bytes ? await encodePicture(bytes, input.source.jpeg) : undefined;
      if (!encoded) {
        result.dropped.push({ pageIndex: page.index, id: image.id, reason: "unreadable" });
        continue;
      }
      placedHere.push({ id: image.id, box: image.box });
      if (fromPage) drawnHere.push(image.box);
      const imageId = `img-p${page.index + 1}-${result.figures + 1}`;
      const ext = encoded.mediaType === "image/png" ? "png" : "jpg";
      result.images[imageId] = {
        href: `images/${imageId}.${ext}`,
        mediaType: encoded.mediaType,
        bytes: encoded.bytes,
      };
      const regionWidth = widthOf(page, image.box);
      const share = image.box.width / regionWidth;
      const figure: FigureBlock = {
        kind: "figure",
        id: `fig-p${page.index + 1}-${result.figures + 1}`,
        pageIndex: page.index,
        box: image.box,
        imageId,
        // W-80: narrower than half the region keeps its relative width; others get 100 %.
        width: imageOnly ? 1 : share < 0.5 ? Math.max(0.05, share) : 1,
        alt: "",
      };
      if (imageOnly && kept.length === 1) figure.fullPage = true;
      result.figures++;
      blocks = insertFigure(blocks, figure);
      if (!imageOnly && attachCaption(blocks, figure, image.id, lp, input.bodySize))
        result.captions++;
    }
  }

  marksAfterContinuation(blocks, pages, lp);
  // W-65 steps 2–3: tables become pictures of their region when a renderer exists.
  const out: Block[] = [];
  for (const block of blocks) {
    if (block.kind !== "table") {
      out.push(block);
      continue;
    }
    if (input.overTime?.()) {
      result.stopped = true;
      return result;
    }
    const rendered =
      block.box && input.source.render
        ? await input.source
            .render(block.pageIndex, {
              box: pad(block.box, 2),
              scale: TABLE_RENDER_DPI / 72,
              format: "png",
            })
            .catch(() => undefined)
        : undefined;
    const encoded = rendered ? encodeImage(rendered) : undefined;
    if (!encoded || !block.box) {
      result.tablesAsRows++;
      out.push(block);
      continue;
    }
    const imageId = `table-p${block.pageIndex + 1}-${result.tablesAsImages + 1}`;
    result.images[imageId] = {
      href: `images/${imageId}.${encoded.mediaType === "image/png" ? "png" : "jpg"}`,
      mediaType: encoded.mediaType,
      bytes: encoded.bytes,
    };
    const page = pages.find((p) => p.index === block.pageIndex);
    const share = page ? block.box.width / widthOf(page, block.box) : 1;
    result.tablesAsImages++;
    out.push({
      kind: "figure",
      id: block.id,
      pageIndex: block.pageIndex,
      box: block.box,
      pageMarkers: block.pageMarkers,
      imageId,
      width: share < 0.5 ? share : 1,
      alt: blockText(block).slice(0, 1000),
      table: true,
    });
  }
  result.blocks = out;
  return result;
}

function pad(b: Box, by: number): Box {
  return { x: b.x - by, y: b.y - by, width: b.width + 2 * by, height: b.height + 2 * by };
}

/** The width of the region holding the image: a region box, else the text area (W-80). */
function widthOf(page: ImagePage, box: Box): number {
  const mid = box.x + box.width / 2;
  const region = page.regions?.find((r) => mid >= r.x && mid <= r.x + r.width);
  if (region) return Math.max(region.width, 1);
  const text = page.lines.filter((l) => !l.furniture);
  if (text.length) {
    const left = Math.min(...text.map((l) => l.box.x), box.x);
    const right = Math.max(...text.map((l) => l.box.x + l.box.width), box.x + box.width);
    return Math.max(right - left, 1);
  }
  return Math.max(page.width, 1);
}

/** W-80: before the first block on the page whose top is below the image's top. */
export function insertFigure(blocks: Block[], figure: FigureBlock): Block[] {
  const page = figure.pageIndex;
  const top = figure.box?.y ?? 0;
  let at = blocks.findIndex(
    (b) =>
      b.pageIndex === page &&
      b.kind !== "note" &&
      b.box !== undefined &&
      (b.box.y > top ||
        (figure.box &&
          b.box.y <= top &&
          b.box.y + b.box.height > top &&
          b.box.x > figure.box.x + figure.box.width &&
          /^©/u.test(blockText(b)))),
  );
  if (at < 0) {
    // After the last block that starts on or before this page.
    at = 0;
    blocks.forEach((b, i) => {
      if (b.pageIndex <= page) at = i + 1;
    });
    // A paragraph running onto this page from the previous one goes first (W-48).
  }
  const out = blocks.slice();
  out.splice(at, 0, figure);
  return out;
}

/**
 * W-1830: a figure's label alone in its paragraph ("Figure 3") has its words in the next one: small
 * type close under the label, at its left edge or centred on it.
 */
function labelWords(
  label: ParagraphBlock,
  next: Block,
  lp: number,
  bodySize?: number,
): next is ParagraphBlock {
  if (next.kind !== "paragraph" || next.pageIndex !== label.pageIndex) return false;
  if (!CAPTION_LABEL.test(inlineText(label.content).trim().replace(/[.:]$/, ""))) return false;
  const [a, b, size] = [label.box, next.box, next.lines?.[0]?.size];
  if (!a || !b || size === undefined || bodySize === undefined || size >= bodySize - 0.5)
    return false;
  const gap = b.y - (a.y + a.height);
  return (
    gap > -lp / 2 &&
    gap < lp / 2 &&
    (Math.abs(a.x - b.x) < 1 || Math.abs(a.x + a.width / 2 - b.x - b.width / 2) < lp) &&
    !next.content.some((i) => i.kind === "page") &&
    !CAPTION_OPENS.test(inlineText(next.content).trim())
  );
}

/** W-81: a nearby paragraph that reads as the figure's caption moves into it. */
function attachCaption(
  blocks: Block[],
  figure: FigureBlock,
  image: string,
  lp: number,
  bodySize?: number,
) {
  const at = blocks.indexOf(figure);
  const box = figure.box;
  if (!box) return false;
  const candidates: Array<{ index: number; block: ParagraphBlock; gap: number }> = [];
  const below = blocks[at + 1];
  // W-261: reading order puts the end of the column first, then the caption beside it.
  // Look across that paragraph only for the lines tied to this exact picture.
  const side = blocks[at + 2];
  if (
    below?.kind === "paragraph" &&
    below.pageIndex === figure.pageIndex &&
    side?.kind === "paragraph" &&
    side.pageIndex === figure.pageIndex &&
    side.box &&
    side.lines?.length &&
    side.lines.every((l) => l.caption === sharedCaptionId(image))
  )
    candidates.push({ index: at + 2, block: side, gap: side.box.y - (box.y + box.height) });
  if (below?.kind === "paragraph" && below.pageIndex === figure.pageIndex && below.box)
    candidates.push({ index: at + 1, block: below, gap: below.box.y - (box.y + box.height) });
  const above = blocks[at - 1];
  if (above?.kind === "paragraph" && above.pageIndex === figure.pageIndex && above.box)
    candidates.push({ index: at - 1, block: above, gap: box.y - (above.box.y + above.box.height) });
  for (const c of candidates) {
    if (c.gap < -lp || c.gap > CAPTION_MAX_GAP_LP * lp) continue;
    const text = inlineText(c.block.content).trim();
    const pBox = c.block.box as Box;
    const centred =
      Math.abs(pBox.x + pBox.width / 2 - (box.x + box.width / 2)) < lp &&
      pBox.x >= box.x - lp &&
      pBox.x + pBox.width <= box.x + box.width + lp;
    const size = c.block.lines?.[0]?.size;
    const smaller =
      c.block.small || (bodySize !== undefined && size !== undefined && size < bodySize - 0.5);
    const named = CAPTION_WORDS.test(text);
    // Above the image only for tables (W-81); figures read their caption below.
    if (c.index < at && !(named && /^table\b/i.test(text))) continue;
    if (!named && !smaller && !centred) continue;
    if (!figure.alt) figure.alt = text.slice(0, 200);
    // Page markers the caption carried must stay in the book (W-104).
    const markers: Array<{ pageIndex: number; label: string }> = [];
    for (const i of c.block.content)
      if (i.kind === "page") markers.push({ pageIndex: i.pageIndex, label: i.label });
    if (markers.length) figure.pageMarkers = [...(figure.pageMarkers ?? []), ...markers];
    figure.caption = c.block.content.filter((i): i is Inline => i.kind !== "page");
    blocks.splice(c.index, 1);
    const words = blocks[c.index];
    if (c.index > at && words && labelWords(c.block, words, lp, bodySize)) {
      if (figure.alt === text) figure.alt = `${text} ${inlineText(words.content)}`.slice(0, 200);
      figure.caption.push({ kind: "text", text: " " }, ...(words.content as Inline[]));
      blocks.splice(c.index, 1);
    }
    return true;
  }
  return false;
}

// ---------------------------------------------------------------------------------------------
// W-82 Cover

export interface CoverInput {
  page: ImagePage;
  source: FigureSource;
  /** The caller's cover (W-97) wins over steps 1–2. */
  callerCover?: Uint8Array;
  /**
   * W-82 (changed in WP-G): some other page has body text. Without it page 1 is the whole
   * document (a one-page letter or article), and its text is never a typographic cover.
   */
  otherText?: boolean;
  /**
   * W-1236 (WP-BY): false when a picture of page 1 would be a picture of typed text (a
   * screenplay's title page or first page): step 2 is skipped and the book has no cover
   * unless page 1 holds a picture (step 1).
   */
  renderPage?: boolean;
}

/** W-82 (changed in WP-G): scripts written without spaces between words. */
const IDEOGRAPHIC = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu;
const UNSPACED =
  /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]+/gu;

/**
 * W-82 (changed in WP-G): words as a reader counts them. Han and kana are written without
 * spaces, so each counts as a word of its own; Thai, Lao, Khmer, Myanmar and Tibetan run
 * their words together too, and a run counts a word per `UNSPACED_WORD_CHARS` characters.
 */
export function coverWords(text: string): number {
  let n = text.match(IDEOGRAPHIC)?.length ?? 0;
  for (const m of text.matchAll(UNSPACED)) n += Math.ceil(m[0].length / UNSPACED_WORD_CHARS);
  const rest = text.replace(IDEOGRAPHIC, " ").replace(UNSPACED, " ");
  return n + (rest.match(/\S+/g)?.length ?? 0);
}

export interface CoverResult {
  cover?: { bytes: Uint8Array; mediaType: "image/jpeg" | "image/png" };
  /** Page 1 leaves the flow (its image was the cover, or it was a typographic cover). */
  removePage: boolean;
  /** Which step decided: "image", "render", "caller", or "none" (no renderer, W-82 step 3). */
  how: "image" | "render" | "caller" | "none";
  warnings: string[];
}

export async function chooseCover(input: CoverInput): Promise<CoverResult> {
  const { page, source } = input;
  const pageArea = page.width * page.height || 1;
  const text = page.lines.filter((l) => !l.furniture);
  const words = text.reduce((n, l) => n + coverWords(l.text), 0);
  const big = page.images
    .filter((i) => !i.mask)
    .map((i) => ({
      image: i,
      share: intersect(i.box, { x: 0, y: 0, width: page.width, height: page.height }) / pageArea,
    }))
    .sort((a, b) => b.share - a.share)[0];
  const step1 =
    big &&
    (big.share >= COVER_IMAGE_AREA ||
      (page.kind === "image-only" && big.share >= MIN_IMAGE_AREA) ||
      (text.length === 0 && big.share > 0));
  const typographic = words <= COVER_MAX_WORDS && input.otherText !== false;
  const warnings: string[] = [];

  if (input.callerCover) {
    const mediaType = imageType(input.callerCover) ?? "image/jpeg";
    return {
      cover: { bytes: input.callerCover, mediaType },
      // W-151: the caller's picture is not page 1, so page 1's text stays in the book.
      removePage: false,
      how: "caller",
      warnings,
    };
  }
  if (step1 && big) {
    // W-82 step 1: that image is the cover. Rendering its box keeps JPEG sizes small.
    const scale = COVER_RENDER_PX / Math.max(big.image.box.width, big.image.box.height, 1);
    const pixels = Math.max(big.image.pixelWidth, big.image.pixelHeight);
    const rendered = source.render
      ? await source
          .render(page.index, {
            box: big.image.box,
            scale: Math.min(scale, pixels / Math.max(big.image.box.width, big.image.box.height, 1)),
            format: "jpeg",
          })
          .catch(() => undefined)
      : undefined;
    const bytes = rendered ?? (await source.image(page.index, big.image.id).catch(() => undefined));
    const encoded = bytes ? encodeImage(bytes, COVER_RENDER_PX) : undefined;
    if (encoded)
      return {
        cover: { bytes: encoded.bytes, mediaType: encoded.mediaType },
        // W-82 (changed in WP-G): a page of text over the picture (a scan's OCR layer, from
        // its first page on) is a page, not a cover: it leaves the flow only when its words
        // would make a typographic cover too.
        removePage: typographic,
        how: "image",
        warnings,
      };
  }
  // W-1236 (WP-BY): no picture of a typed page.
  if (input.renderPage === false) return { removePage: false, how: "none", warnings };
  // W-82 step 2: render page 1.
  if (source.render) {
    const scale = COVER_RENDER_PX / Math.max(page.width, page.height, 1);
    const rendered = await source
      .render(page.index, { scale, format: "jpeg" })
      .catch(() => undefined);
    const encoded = rendered ? encodeImage(rendered, COVER_RENDER_PX) : undefined;
    if (encoded)
      return {
        cover: { bytes: encoded.bytes, mediaType: encoded.mediaType },
        // W-151: a page of text alone (a title page: title, author, a credit line) stays in
        // the book as text too. The cover picture of it is no text a reader can search,
        // resize or have read aloud, and a lost title page is worse than a repeated one.
        removePage: false,
        how: "render",
        warnings,
      };
  }
  // W-82 step 3.
  warnings.push("cover-none: no renderer, so no cover image was written");
  return { removePage: false, how: "none", warnings };
}

/** Removes a page's own blocks (cover page, W-82), keeping its page markers (W-104). */
export function removePageBlocks(blocks: Block[], pageIndex: number): Block[] {
  return blocks.filter((b) => !(b.pageIndex === pageIndex && blockStartsAndEndsOn(b, pageIndex)));
}

function blockStartsAndEndsOn(block: Block, page: number): boolean {
  if (block.kind === "note") return true;
  const lists = block.kind === "paragraph" || block.kind === "heading" ? [block.content] : [];
  return !lists.some((l) => l.some((i) => i.kind === "page" && i.pageIndex !== page));
}
