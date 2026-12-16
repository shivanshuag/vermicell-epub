// Thumbnails that link to their picture larger. A picture the page shows 60 to 250 px wide (a
// gallery's thumbnail, a figure that opens larger when clicked) is unreadable on a 480 px screen:
// a diagram's labels, a chart, a map are lost. When the page offers a larger copy (the picture
// file it links to, a data attribute naming the large copy, or the picture's own page on the
// site), the larger copy replaces the thumbnail, but only when it is the same picture: the same
// shape and the same picture when both are shrunk to a small grid of grey levels (or the
// thumbnail is a crop of the centre of it). A different picture never replaces a thumbnail.

import { all, parseHtml } from "../dom.ts";
import { fixUrlsAndImages } from "../preclean.ts";
import { decodeJpeg, decodePng, type Rgba } from "./codec.ts";
import { decodeGifFirstFrame } from "./gif.ts";
import { sniff } from "./sniff.ts";

/** A picture narrower than this many pixels is a thumbnail on a 480 px screen. */
export const THUMB_WIDTH = 300;
/** A larger copy is taken only when it is at least this many times the thumbnail's width. */
export const LARGER_FACTOR = 1.5;
/** Picture pages fetched for one book, at most: a second request each, to the article's site. */
export const MAX_PICTURE_PAGES = 8;
/** Pictures of a picture page tried as the thumbnail's larger copy, at most. */
const PAGE_PICTURES = 2;
/** The comparison grid's longer side, in cells. */
const GRID = 16;
/** Same picture: the grids' grey levels correlate at least this much… */
const MIN_CORRELATION = 0.9;
/** …and differ by at most this many grey levels (of 255) on average. */
const MAX_MEAN_DIFF = 24;
/**
 * Looser for two files of the same name (sameStem): a thumbnail drawn without the larger
 * picture's labels, or squeezed into a square box, still correlates this much.
 */
const MIN_CORRELATION_NAMED = 0.6;
const MAX_MEAN_DIFF_NAMED = 32;
/** Shapes (width over height) this close are the same shape, besides a pixel of rounding. */
const SHAPE_TOLERANCE = 0.03;
/**
 * A thumbnail may be its whole picture squeezed into a fixed box when the shapes differ by at
 * most this (log of the ratio of shapes: 0.41 is a factor of 1.5).
 */
const MAX_SQUEEZE = 0.41;

/** A picture's pixels (JPEG, PNG or GIF's first frame), or undefined. */
export function pixelsOf(bytes: Uint8Array): Rgba | undefined {
  const t = sniff(bytes).type;
  try {
    if (t === "jpeg") return decodeJpeg(bytes);
    if (t === "png") return decodePng(bytes);
    if (t === "gif") return decodeGifFirstFrame(bytes);
  } catch {}
  return undefined;
}

/**
 * Grey levels (on white) of a part of a picture, area-averaged into a `cols` x `rows` grid.
 * The part is `x0`..`x0 + w` by `y0`..`y0 + h` in the picture's pixels.
 */
function greyGrid(
  img: Rgba,
  cols: number,
  rows: number,
  x0 = 0,
  y0 = 0,
  w = img.width,
  h = img.height,
): Float64Array {
  const sum = new Float64Array(cols * rows);
  const n = new Float64Array(cols * rows);
  const x1 = Math.min(img.width, Math.ceil(x0 + w));
  const y1 = Math.min(img.height, Math.ceil(y0 + h));
  for (let y = Math.max(0, Math.floor(y0)); y < y1; y++) {
    const gy = Math.min(rows - 1, Math.floor(((y - y0) * rows) / h));
    if (gy < 0) continue;
    for (let x = Math.max(0, Math.floor(x0)); x < x1; x++) {
      const gx = Math.min(cols - 1, Math.floor(((x - x0) * cols) / w));
      if (gx < 0) continue;
      const i = (y * img.width + x) * 4;
      const a = (img.data[i + 3] ?? 255) / 255;
      const grey =
        0.299 * (img.data[i] ?? 0) +
        0.587 * (img.data[i + 1] ?? 0) +
        0.114 * (img.data[i + 2] ?? 0);
      const k = gy * cols + gx;
      sum[k] = (sum[k] ?? 0) + grey * a + 255 * (1 - a);
      n[k] = (n[k] ?? 0) + 1;
    }
  }
  for (let k = 0; k < sum.length; k++) sum[k] = (n[k] ?? 0) > 0 ? (sum[k] ?? 0) / (n[k] ?? 1) : 255;
  return sum;
}

/** Two grids' mean difference in grey levels and their correlation (1 for two flat grids). */
function likeness(a: Float64Array, b: Float64Array): { diff: number; correlation: number } {
  const n = a.length;
  let ma = 0;
  let mb = 0;
  let diff = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i] ?? 0;
    mb += b[i] ?? 0;
    diff += Math.abs((a[i] ?? 0) - (b[i] ?? 0));
  }
  ma /= n;
  mb /= n;
  diff /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    const x = (a[i] ?? 0) - ma;
    const y = (b[i] ?? 0) - mb;
    sab += x * y;
    saa += x * x;
    sbb += y * y;
  }
  // A flat picture (one colour): the mean difference has said enough.
  if (saa / n < 4 && sbb / n < 4) return { diff, correlation: 1 };
  if (!saa || !sbb) return { diff, correlation: 0 };
  return { diff, correlation: sab / Math.sqrt(saa * sbb) };
}

/**
 * The larger picture is the thumbnail's picture: of the same shape (within a pixel's rounding of
 * the thumbnail) and the same when both are shrunk to a grid of grey levels; or, when the shapes
 * differ, the thumbnail is the larger picture's centre cut to the thumbnail's shape (a square
 * thumbnail of a wide photo) or the whole of it squeezed. `sameName`: the two files share a name
 * (sameStem), and a looser likeness is enough.
 */
export function samePicture(thumb: Rgba, large: Rgba, sameName = false): boolean {
  const m = pictureLikeness(thumb, large);
  if (!m) return false;
  if (sameName) return m.diff <= MAX_MEAN_DIFF_NAMED && m.correlation >= MIN_CORRELATION_NAMED;
  return m.diff <= MAX_MEAN_DIFF && m.correlation >= MIN_CORRELATION;
}

/**
 * The two picture files share a name (the same stem, one maybe with a size or thumbnail mark
 * added: `1090t.jpg` and `1090.jpg`, `map-150x150.png` and `map.png`).
 */
export function sameStem(a: string, b: string): boolean {
  const s = fileStem(a);
  const t = fileStem(b);
  if (s.length < 3 || t.length < 3) return false;
  const [short, long] = s.length <= t.length ? [s, t] : [t, s];
  if (!long.startsWith(short)) return false;
  // What one adds is a size or thumbnail mark, not more of a name: a letter or two, or digits.
  const rest = long.slice(short.length);
  return /^(\p{L}{0,2}|\d+|thumb(nail)?s?|small|tn|\d+x\d+)$/u.test(rest);
}

/**
 * How alike a thumbnail and a larger picture are (samePicture): on the whole picture when the
 * shapes agree, else on its centre cut to the thumbnail's shape (`crop`).
 */
export function pictureLikeness(
  thumb: Rgba,
  large: Rgba,
): { diff: number; correlation: number; crop: boolean } | undefined {
  if (!thumb.width || !thumb.height || !large.width || !large.height) return undefined;
  const ta = thumb.width / thumb.height;
  const la = large.width / large.height;
  const cols = ta >= 1 ? GRID : Math.max(2, Math.round(GRID * ta));
  const rows = ta >= 1 ? Math.max(2, Math.round(GRID / ta)) : GRID;
  const t = greyGrid(thumb, cols, rows);
  const tol = SHAPE_TOLERANCE + 2 / Math.min(thumb.width, thumb.height);
  const whole = { ...likeness(t, greyGrid(large, cols, rows)), crop: false };
  if (Math.abs(Math.log(ta / la)) <= tol) return whole;
  // The centre of the larger picture in the thumbnail's shape (a square thumbnail of a wide
  // photo), or the whole picture squeezed into the thumbnail's box (a fixed-size thumbnail): the
  // closer of the two.
  const w = la > ta ? large.height * ta : large.width;
  const h = la > ta ? large.height : large.width / ta;
  const c = greyGrid(large, cols, rows, (large.width - w) / 2, (large.height - h) / 2, w, h);
  const crop = { ...likeness(t, c), crop: true };
  // The whole larger picture fitted inside the thumbnail's box, on a margin (a letterboxed
  // thumbnail): the thumbnail's part where it would sit against the whole larger picture.
  const fw = la > ta ? thumb.width : thumb.height * la;
  const fh = la > ta ? thumb.width / la : thumb.height;
  const lc = la >= 1 ? GRID : Math.max(2, Math.round(GRID * la));
  const lr = la >= 1 ? Math.max(2, Math.round(GRID / la)) : GRID;
  const fit = {
    ...likeness(
      greyGrid(thumb, lc, lr, (thumb.width - fw) / 2, (thumb.height - fh) / 2, fw, fh),
      greyGrid(large, lc, lr),
    ),
    crop: false,
  };
  const tries = [crop, fit];
  if (Math.abs(Math.log(ta / la)) <= MAX_SQUEEZE) tries.push(whole);
  return tries.reduce((a, b) => (b.correlation > a.correlation ? b : a));
}

/**
 * The pictures of a picture page that may be the thumbnail's larger copy, best first: one whose
 * file name shares its stem with the thumbnail's, then the page's own picture (og:image), then
 * the page's other pictures in the main part of the page. Logos, icons and the thumbnail itself
 * are not tried.
 */
export async function pagePictures(
  html: string,
  pageUrl: string,
  thumbUrl: string,
): Promise<string[]> {
  const doc = await parseHtml(html);
  fixUrlsAndImages(doc, pageUrl);
  const meta = (sel: string) => {
    const v = doc.querySelector(sel)?.getAttribute("content")?.trim();
    if (!v) return undefined;
    try {
      return new URL(v, pageUrl).href;
    } catch {
      return undefined;
    }
  };
  const og = meta('meta[property="og:image"]') ?? meta('meta[name="twitter:image"]');
  const scope = doc.querySelector("main, article, [role=main]") ?? doc.body ?? doc.documentElement;
  const imgs = all(scope, "img")
    .filter((img) => !img.closest("header, footer, nav, aside"))
    .filter((img) => {
      const names = `${img.getAttribute("class") ?? ""} ${img.getAttribute("id") ?? ""} ${img.getAttribute("src") ?? ""}`;
      if (/logo|icon|avatar|sprite|badge|emoji/i.test(names)) return false;
      const w = Number(img.getAttribute("width"));
      return !(w > 0 && w < THUMB_WIDTH);
    })
    .map((img) => img.getAttribute("src") ?? "")
    .filter((u) => /^https?:/i.test(u));
  const near = (u: string) => sameStem(thumbUrl, u);
  const order = [
    ...imgs.filter(near),
    ...(og && near(og) ? [og] : []),
    ...(og ? [og] : []),
    ...imgs,
  ];
  const thumbKey = thumbUrl.replace(/[?#].*$/, "");
  return [...new Set(order)]
    .filter((u) => u.replace(/[?#].*$/, "") !== thumbKey)
    .slice(0, PAGE_PICTURES);
}

/** A picture file's name without its extension, sizes and punctuation, lower case. */
function fileStem(url: string): string {
  let last = "";
  try {
    last = decodeURIComponent(new URL(url).pathname.split("/").pop() ?? "");
  } catch {
    last = url.split("/").pop() ?? "";
  }
  return last
    .replace(/\.[a-z0-9]{2,5}$/i, "")
    .replace(/[-_]\d{2,4}x\d{2,4}$/, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}
