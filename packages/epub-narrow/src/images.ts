// Step 2: wide figure and equation images. The text inside an image shrinks with the image.
// Figures drawn at part of the width are widened when their labels need it. Figures may be turned
// a quarter turn onto their own page-filling block, as the turnFigures option says (default
// "never"). Equations are only reported: splitting them needs the converter's geometry.

import { estimateGlyphs, greyOf } from "./glyphs.ts";
import { turnJpeg } from "./jpeg.ts";
import { type ImageInfo, imageInfo, turnPng } from "./png.ts";
import { heightPt, type Screen, widthPt } from "./screen.ts";
import { decodeRgb, encodeJpegRgb, encodeRgb, looksLineArt, shrinkLineArt } from "./shrink.ts";
import {
  addClass,
  ancestors,
  attr,
  classes,
  type El,
  el,
  findAll,
  local,
  replaceWith,
  setAttr,
} from "./xml.ts";

export interface ImageStats {
  /** Figures turned a quarter turn. */
  turned: number;
  /** Figures drawn at part of the width (side by side in the source) widened to the full width. */
  widened: number;
  /** Figures whose labels come out too small but that were kept (a turn would not help, or the format is not PNG). */
  smallKept: number;
  /** Equations whose text comes out too small (for splitting later). */
  wideEquations: Array<{ where: string; src: string; widthPx: number; textPt: number }>;
  details: Array<{ where: string; src: string; uprightPt: number; turnedPt: number }>;
  /** Every figure image: what each turnFigures mode makes of it, and what was done. "dense" is
   * rated only when it is the mode asked for: it reads the figure's pixels. */
  figures: Array<{
    where: string;
    src: string;
    turned: boolean;
    modes: { never: "upright"; wide: "upright" | "turned"; dense?: "upright" | "turned" };
    why: string;
    uprightPt: number;
    turnedPt: number;
    /** Letter-like pieces found in the pixels (when they were read). */
    glyphs?: number;
  }>;
  /** W-1400: line-art pictures wider than the text column, shrunk to its width. */
  shrunk: number;
  shrunkDetails: Array<{
    where: string;
    src: string;
    fromPx: [number, number];
    toPx: [number, number];
    bytes: [number, number];
  }>;
  /** Figures kept although small, and why. */
  keptDetails: Array<{
    where: string;
    src: string;
    uprightPt: number;
    turnedPt: number;
    why: string;
  }>;
}

export const newImageStats = (): ImageStats => ({
  turned: 0,
  widened: 0,
  smallKept: 0,
  shrunk: 0,
  shrunkDetails: [],
  wideEquations: [],
  details: [],
  keptDetails: [],
  figures: [],
});

/**
 * Which figures are turned a quarter turn onto their own page: "never" (every figure upright at
 * full resolution; zooming is the reader's job), "dense" (only figures full of text that is
 * unreadable upright and readable turned), "wide" (every long, thin figure whose text comes out
 * small).
 */
export type TurnFigures = "never" | "dense" | "wide";

/** Pixels per source point for an image a PDF converter drew (it renders floats at about 3-4 px/pt). */
export const PDF_PX_PER_PT = 3.5;
/** Pixels per point assumed for a web image (CSS px, often served at 1.5-2x). */
export const WEB_PX_PER_PT = 2;
/** Assumed size of the text inside a figure and an equation, in source points. */
export const FIGURE_TEXT_PT = 8;
/** A web diagram's labels are usually larger than a paper's (about 22 px on a 2x image). */
export const WEB_FIGURE_TEXT_PT = 11;
/** Only a long, thin figure is turned: wider than this many times its height. */
export const MIN_TURN_ASPECT = 1.8;
/** A JPEG this many times wider than tall is a strip (a scale comparison, a panorama, a chart
 * saved as a photo), not a plain photo: its small labels are worth a turn. */
export const JPEG_STRIP_ASPECT = 3;
export const EQUATION_TEXT_PT = 10;
/** A turn must show the text at least this much larger to be worth it. */
const TURN_GAIN = 1.4;
/** "dense": a figure carries real text when it has at least this many letter-like pieces. */
export const DENSE_MIN_GLYPHS = 40;
/** "dense": turned text this large (points, estimated from the pixels) counts as readable. The
 * estimate runs low (it takes capitals as 0.7 em); 4.5 matched what read well on a Palma. */
export const DENSE_READABLE_PT = 4.5;

export type Kind = "equation" | "figure" | "other";

const near = (img: El, depth: number) => [img, ...ancestors(img).slice(0, depth)];

export function kindOf(img: El): Kind {
  const hint =
    attr(img, "data-kind") ??
    near(img, 3)
      .map((e) => attr(e, "data-kind"))
      .find(Boolean);
  if (hint === "equation") return "equation";
  if (hint && ["figure", "diagram", "chart", "table"].includes(hint)) return "figure";
  if (
    near(img, 3).some((e) =>
      classes(e).some((c) => /^(equation|display-?math|math-display|eq)$/.test(c)),
    )
  )
    return "equation";
  const up = ancestors(img);
  if (up.some((e) => local(e) === "td" || local(e) === "th")) return "other";
  if (up.some((e) => local(e) === "figure")) return "figure";
  return "other";
}

/** True when the book's images were drawn by a PDF converter (hints: its class names). */
export function looksPdfMade(img: El): boolean {
  return near(img, 3).some((e) =>
    classes(e).some((c) => /^(float-(figure|table|algorithm)|equation)$/.test(c)),
  );
}

export interface Measure {
  uprightPt: number;
  turnedPt: number;
  /** At exactly the text width (scaled up or down). */
  fullWidthPt: number;
}

/** How large the image's text comes out upright and turned, in points on the screen. */
export function measure(img: El, info: ImageInfo, kind: Kind, screen: Screen): Measure {
  const hintNum = (k: string) => {
    const v = Number.parseFloat(
      attr(img, k) ??
        near(img, 2)
          .map((e) => attr(e, k))
          .find(Boolean) ??
        "",
    );
    return Number.isFinite(v) && v > 0 ? v : undefined;
  };
  const pdf = looksPdfMade(img);
  const pxPerPt = hintNum("data-px-per-pt") ?? (pdf ? PDF_PX_PER_PT : WEB_PX_PER_PT);
  const w = widthPt(screen);
  const h = heightPt(screen);
  // An image sized in em (as a converter sizes equations) is text-sized: at that width its text
  // is about the reader's font size.
  const em = Number.parseFloat(
    (attr(img, "style") ?? "").match(/(?:^|;)\s*width\s*:\s*([0-9.]+)em/i)?.[1] ?? "",
  );
  if (Number.isFinite(em) && em > 0) {
    const shown = em * screen.fontPt;
    const tall = (shown * info.height) / info.width;
    // Its text at that width: the reader's font size, or, with the converter's hints, the
    // print size scaled from the print width to the shown one.
    const hinted = hintNum("data-text-pt");
    const at = hinted ? (hinted * shown) / (info.width / pxPerPt) : screen.fontPt;
    return {
      uprightPt: at * Math.min(1, w / shown, h / tall),
      turnedPt: at * Math.min(1, w / tall, h / shown),
      fullWidthPt: (at * w) / shown,
    };
  }
  const textPt =
    hintNum("data-text-pt") ??
    (kind === "equation" ? EQUATION_TEXT_PT : pdf ? FIGURE_TEXT_PT : WEB_FIGURE_TEXT_PT);
  const srcW = info.width / pxPerPt;
  const srcH = info.height / pxPerPt;
  const upright = Math.min(1, w / srcW, h / srcH);
  const turned = Math.min(1, w / srcH, h / srcW);
  return {
    uprightPt: textPt * upright,
    turnedPt: textPt * turned,
    fullWidthPt: (textPt * w) / srcW,
  };
}

export interface ImageContext {
  screen: Screen;
  docPath: string;
  /** Zip path of an img's src. */
  resolve: (src: string) => string;
  read: (path: string) => Uint8Array | undefined;
  /** Stores turned pixels; returns the src to use. */
  storeTurned: (path: string, bytes: Uint8Array) => string;
  /** Paths never to touch (the cover). */
  skip: Set<string>;
  turnFigures: TurnFigures;
  /** W-1400: line-art pictures wider than this many pixels are shrunk to it (0: never). */
  pictureWidthPx: number;
  /** Stores shrunk pixels (a PNG, or a JPEG for a JPEG); returns the src to use. */
  storeShrunk: (path: string, bytes: Uint8Array, type: "png" | "jpeg") => string;
}

export function narrowImages(body: El, ctx: ImageContext, stats: ImageStats): boolean {
  let changed = false;
  for (const img of findAll(body, (e) => local(e) === "img")) {
    const src = attr(img, "src");
    if (!src) continue;
    const path = ctx.resolve(src);
    if (ctx.skip.has(path)) continue;
    const kind = kindOf(img);
    if (kind === "other") continue;
    const bytes = ctx.read(path);
    const info = bytes && imageInfo(bytes);
    if (!bytes || !info) continue;
    const m = measure(img, info, kind, ctx.screen);
    const where = `${ctx.docPath}${attr(img, "id") ? `#${attr(img, "id")}` : ""}`;
    // A figure set at part of the width (side by side in the source) shrinks its text further;
    // on a narrow screen it gets the whole width when that is what its text needs.
    const style = attr(img, "style") ?? "";
    const pct = Number.parseFloat(style.match(/(?:^|;)\s*width\s*:\s*([0-9.]+)%/i)?.[1] ?? "");
    if (
      kind === "figure" &&
      pct > 0 &&
      pct < 100 &&
      m.fullWidthPt * (pct / 100) < ctx.screen.minTextPt
    ) {
      setAttr(img, "style", style.replace(/(^|;)(\s*width\s*:\s*)[0-9.]+%/i, "$1$2100%"));
      stats.widened++;
      changed = true;
    }
    if (kind === "equation") {
      if (m.uprightPt < ctx.screen.minTextPt)
        stats.wideEquations.push({
          where,
          src: path,
          widthPx: info.width,
          textPt: round(m.uprightPt),
        });
      if (shrinkPicture(img, path, bytes, info.format, kind, ctx, stats, where)) changed = true;
      continue;
    }
    // What each turnFigures mode makes of this figure; only the chosen one is applied.
    const wide = wideRule(img, info, m, ctx.screen);
    const dense = ctx.turnFigures === "dense" ? denseRule(img, info, bytes, ctx.screen) : undefined;
    const rule = dense ?? wide;
    const want = ctx.turnFigures !== "never" && rule.turn;
    const turned = !want
      ? undefined
      : info.format === "png"
        ? turnPng(bytes)
        : info.format === "jpeg"
          ? turnJpeg(bytes)
          : undefined;
    const why = !want
      ? ctx.turnFigures === "never"
        ? "turnFigures: never"
        : rule.why
      : turned
        ? rule.why
        : `unreadable ${info.format}`;
    stats.figures.push({
      where,
      src: path,
      turned: !!turned,
      modes: {
        never: "upright",
        wide: wide.turn ? "turned" : "upright",
        ...(dense ? { dense: dense.turn ? "turned" : "upright" } : {}),
      },
      why,
      uprightPt: round(dense?.uprightPt ?? m.uprightPt),
      turnedPt: round(dense?.turnedPt ?? m.turnedPt),
      ...(dense?.glyphs !== undefined ? { glyphs: dense.glyphs } : {}),
    });
    if (!turned) {
      if (m.uprightPt < ctx.screen.minTextPt && wide.small) {
        stats.smallKept++;
        stats.keptDetails.push({
          where,
          src: path,
          uprightPt: round(m.uprightPt),
          turnedPt: round(m.turnedPt),
          why,
        });
      }
      if (shrinkPicture(img, path, bytes, info.format, kind, ctx, stats, where)) changed = true;
      continue;
    }
    setAttr(img, "src", ctx.storeTurned(path, turned));
    for (const k of ["width", "height"]) setAttr(img, k, undefined);
    const rest = (attr(img, "style") ?? "")
      .split(";")
      .filter((d) => d.trim() && !/^\s*(width|height|max-width|max-height)\s*:/i.test(d))
      .join(";");
    setAttr(img, "style", rest || undefined);
    const figure = ancestors(img).find((e) => local(e) === "figure");
    if (figure) addClass(figure, "narrow-turned");
    else {
      const div = el("div", { class: "narrow-turned" });
      replaceWith(img, [div]);
      div.children.push(img);
      img.parent = div;
    }
    stats.turned++;
    stats.details.push({
      where,
      src: path,
      uprightPt: round(m.uprightPt),
      turnedPt: round(m.turnedPt),
    });
    changed = true;
  }
  return changed;
}

const round = (n: number) => Math.round(n * 10) / 10;

/**
 * W-1400 to W-1403: a line-art picture (an equation, a converter's diagram, chart or table
 * picture, or one that looks like a drawing) wider than ctx.pictureWidthPx is shrunk to it,
 * keeping its strokes; its scale hints follow. Its shown size does not change: the reader fits it
 * to the text column, narrower than the screen, either way. A photo is left as it is.
 */
function shrinkPicture(
  img: El,
  path: string,
  bytes: Uint8Array,
  format: string,
  kind: Kind,
  ctx: ImageContext,
  stats: ImageStats,
  where: string,
): boolean {
  const target = ctx.pictureWidthPx;
  if (!target || (format !== "png" && format !== "jpeg")) return false;
  const info = imageInfo(bytes);
  if (!info || info.width <= target) return false;
  const hint =
    attr(img, "data-kind") ??
    near(img, 3)
      .map((e) => attr(e, "data-kind"))
      .find(Boolean);
  if (hint === "photo") return false;
  const hinted = kind === "equation" || /^(diagram|chart|table|table-image)$/.test(hint ?? "");
  const src = decodeRgb(bytes, format);
  if (!src) return false;
  if (!hinted && !looksLineArt(src)) return false;
  const small = shrinkLineArt(src, target);
  // A JPEG stays a JPEG (in its own file when used once: a PNG beside it would grow the book).
  const type = format === "jpeg" ? "jpeg" : "png";
  const out = type === "jpeg" ? encodeJpegRgb(small) : encodeRgb(small);
  // A smaller picture is the point; one that comes out no smaller in bytes is left as it was.
  if (out.length >= bytes.length) return false;
  setAttr(img, "src", ctx.storeShrunk(path, out, type));
  const scale = small.width / src.width;
  const px = Number.parseFloat(attr(img, "data-px-per-pt") ?? "");
  if (Number.isFinite(px) && px > 0)
    setAttr(img, "data-px-per-pt", String(Math.round(px * scale * 100) / 100));
  const breaks = attr(img, "data-breaks");
  if (breaks)
    setAttr(
      img,
      "data-breaks",
      breaks
        .split(/\s+/)
        .filter(Boolean)
        .map((b) => String(Math.round(Number(b) * scale)))
        .join(" "),
    );
  stats.shrunk++;
  stats.shrunkDetails.push({
    where,
    src: path,
    fromPx: [src.width, src.height],
    toPx: [small.width, small.height],
    bytes: [bytes.length, out.length],
  });
  return true;
}

interface Rule {
  turn: boolean;
  /** Why it turns or stays upright. */
  why: string;
  /** For "wide": the figure's text counts as too small upright. */
  small?: boolean;
  uprightPt?: number;
  turnedPt?: number;
  glyphs?: number;
}

/** "wide": the size model alone (assumed text size for the source), for long, thin figures. */
function wideRule(img: El, info: ImageInfo, m: Measure, screen: Screen): Rule {
  // A photo (JPEG, WebP) carries no small text (a turn is for diagrams), unless a hint says it
  // is a diagram or it is a long strip.
  const hinted = /^(diagram|chart|table)$/.test(attr(img, "data-kind") ?? "");
  // A captionless web strip in the running text is a banner (decoration), not a figure to
  // read; one with a caption, or inside a table (or a table a converter wrote as rows), is.
  const captioned =
    ancestors(img)
      .find((e) => local(e) === "figure")
      ?.children.some((c) => c.kind === "el" && local(c) === "figcaption") ||
    ancestors(img).some(
      (e) => /^t[dh]$/.test(local(e)) || /(^|[\s-])table/.test(attr(e, "class") ?? ""),
    );
  const strip =
    info.format === "jpeg" &&
    info.width >= info.height * JPEG_STRIP_ASPECT &&
    (looksPdfMade(img) || !!captioned);
  if ((info.format === "jpeg" || info.format === "webp") && !hinted && !strip)
    return { turn: false, why: "a photo" };
  if (m.uprightPt >= screen.minTextPt) return { turn: false, why: "reads well upright" };
  const helps =
    m.turnedPt >= m.uprightPt * TURN_GAIN && info.width >= info.height * MIN_TURN_ASPECT;
  if (!helps) return { turn: false, small: true, why: "a turn would not help" };
  if (info.format !== "png" && info.format !== "jpeg")
    return { turn: false, small: true, why: `${info.format}, not turned` };
  return { turn: true, small: true, why: "long and thin, its text too small upright" };
}

/**
 * "dense": only a figure full of text that cannot be read upright and can be read turned. The
 * text's size comes from the converter's data-text-pt hint when there is one, else from the
 * letters found in the pixels; without either, the figure stays upright.
 */
function denseRule(img: El, info: ImageInfo, bytes: Uint8Array, screen: Screen): Rule {
  const w = widthPt(screen);
  const h = heightPt(screen);
  const hint = Number.parseFloat(
    attr(img, "data-text-pt") ??
      near(img, 2)
        .map((e) => attr(e, "data-text-pt"))
        .find(Boolean) ??
      "",
  );
  // The converter's hints (W-131): data-kind="photo" means no text to read; data-text-pt
  // and data-px-per-pt give the text size. Neither says how much text there is, so the
  // letter count from the pixels always applies: a sparse chart stays upright.
  const kindHint =
    attr(img, "data-kind") ??
    near(img, 3)
      .map((e) => attr(e, "data-kind"))
      .find(Boolean);
  if (kindHint === "photo") return { turn: false, why: "a photo (data-kind)" };
  const pxHint = Number.parseFloat(
    attr(img, "data-px-per-pt") ??
      near(img, 2)
        .map((e) => attr(e, "data-px-per-pt"))
        .find(Boolean) ??
      "",
  );
  const hinted = Number.isFinite(hint) && hint > 0;
  const grey = greyOf(bytes, info.format);
  const est = grey && estimateGlyphs(grey.width, grey.height, grey.grey);
  if (!est && !hinted) return { turn: false, why: "no estimate of its text" };
  const glyphs = est ? est.glyphs : undefined;
  if (est && est.glyphs < DENSE_MIN_GLYPHS)
    return { turn: false, why: `little text (${est.glyphs} letters)`, glyphs };
  let uprightPt: number;
  let turnedPt: number;
  if (hinted || !est) {
    const m = measure(img, info, "figure", screen);
    uprightPt = m.uprightPt;
    turnedPt = m.turnedPt;
  } else {
    // The image fits the text area; it is never drawn larger than its natural size.
    const natural =
      1 /
      (Number.isFinite(pxHint) && pxHint > 0
        ? pxHint
        : looksPdfMade(img)
          ? PDF_PX_PER_PT
          : WEB_PX_PER_PT);
    uprightPt = est.emPx * Math.min(natural, w / info.width, h / info.height);
    turnedPt = est.emPx * Math.min(natural, w / info.height, h / info.width);
  }
  const base = { uprightPt, turnedPt, glyphs };
  if (uprightPt >= screen.minTextPt) return { ...base, turn: false, why: "reads well upright" };
  if (info.width < info.height * MIN_TURN_ASPECT)
    return { ...base, turn: false, why: "about as tall as wide: a turn gains little" };
  if (turnedPt < DENSE_READABLE_PT || turnedPt < uprightPt * TURN_GAIN)
    return { ...base, turn: false, why: "not readable turned either" };
  if (info.format !== "png" && info.format !== "jpeg")
    return { ...base, turn: false, why: `${info.format}, not turned` };
  return { ...base, turn: true, why: "dense text, readable only turned" };
}
