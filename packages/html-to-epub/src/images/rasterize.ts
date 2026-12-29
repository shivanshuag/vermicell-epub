// SVG pictures drawn as pixels. Readers handle SVG unevenly (some refuse a book holding any, small
// firmwares may not draw it, each draws text its own way), so a picture the converter keeps as
// SVG (src/svg.ts cleans it and applies the page's styles) goes into the book as a PNG, drawn
// here: twice its own size, at most the longest-side limit, on white. The drawing itself is done
// by a renderer: the caller's (`ConvertOptions.renderSvg`), or in a browser the page's own
// (an <img> or an image bitmap, drawn on a canvas). An SVG that only wraps one embedded picture
// gives that picture back without drawing it.

import type { DecodeImage, RenderSvg, SvgPixels } from "../types.ts";
import type { Rgba } from "./png.ts";

/** How much larger than its own size an SVG is drawn, before the longest-side limit. */
export const SVG_SCALE = 2;

/** The pixel size an SVG of `w` × `h` user units is drawn at. */
export function drawSize(w: number, h: number, maxSide: number): { width: number; height: number } {
  const s = Math.min(SVG_SCALE, maxSide / Math.max(w, h));
  return {
    width: Math.max(1, Math.min(maxSide, Math.round(w * s))),
    height: Math.max(1, Math.min(maxSide, Math.round(h * s))),
  };
}

const ROOT = /<svg\b[^>]*>/;

const attrOf = (tag: string, name: string) =>
  new RegExp(`\\s${name}\\s*=\\s*(["'])([^"']*)\\1`).exec(tag)?.[2];

const withoutAttr = (tag: string, name: string) =>
  tag.replace(new RegExp(`\\s${name}\\s*=\\s*(["'])[^"']*\\1`, "g"), "");

/**
 * The markup with its root sized `width` × `height` pixels: a viewBox of its own size in user
 * units (`w` × `h`) when it has none, so every renderer draws it whole at that size.
 */
export function sizedMarkup(
  markup: string,
  w: number,
  h: number,
  width: number,
  height: number,
): string {
  const open = ROOT.exec(markup)?.[0];
  if (!open) return markup;
  let tag = withoutAttr(withoutAttr(open, "width"), "height");
  if (!attrOf(tag, "viewBox")) tag = tag.replace(/^<svg/, `<svg viewBox="0 0 ${w} ${h}"`);
  tag = tag.replace(/^<svg/, `<svg width="${width}" height="${height}"`);
  return markup.replace(open, () => tag);
}

/** Pixels as opaque RGBA on white (anything the renderer left see-through is put on white). */
export function onWhite(p: SvgPixels): Rgba {
  const n = p.width * p.height * 4;
  if (p.data.length < n) throw new Error("renderer gave too few pixels");
  const data = new Uint8Array(n);
  for (let i = 0; i < n; i += 4) {
    const a = (p.data[i + 3] ?? 0) / 255;
    const w = 255 * (1 - a);
    data[i] = Math.round((p.data[i] ?? 0) * a + w);
    data[i + 1] = Math.round((p.data[i + 1] ?? 0) * a + w);
    data[i + 2] = Math.round((p.data[i + 2] ?? 0) * a + w);
    data[i + 3] = 255;
  }
  return { width: p.width, height: p.height, data };
}

/** Every pixel white: the renderer drew nothing (a picture it could not load, fonts aside). */
export function blank(img: Rgba): boolean {
  const d = img.data;
  for (let i = 0; i < d.length; i += 4)
    if (d[i] !== 255 || d[i + 1] !== 255 || d[i + 2] !== 255) return false;
  return true;
}

/** Attributes that change how a picture shows; a wrapped one carrying them must be drawn. */
const ALTERS = /\s(transform|clip-path|mask|filter|opacity|style|fill-opacity)\s*=/;

/**
 * The one embedded picture an SVG only wraps (no shapes, text or effects besides it, placed to
 * fill the drawing), as a data URL; undefined when the SVG draws anything else.
 */
export function wrappedPicture(markup: string, w: number, h: number): string | undefined {
  const body = markup
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(title|desc|defs|style)\b[^>]*>[\s\S]*?<\/\1>/g, "")
    .replace(/<(title|desc|defs|style)\b[^>]*\/>/g, "")
    .trim();
  const open = ROOT.exec(body);
  if (open?.index !== 0 || !body.endsWith("</svg>")) return undefined;
  if (ALTERS.test(open[0].replace(/^<svg/, ""))) return undefined;
  let inner = body.slice(open[0].length, -"</svg>".length).trim();
  while (/^<g\b[^>]*>[\s\S]*<\/g>$/.test(inner)) {
    const g = /^<g\b[^>]*>/.exec(inner)?.[0] ?? "";
    if (ALTERS.test(g)) return undefined;
    inner = inner.slice(g.length, -"</g>".length).trim();
  }
  const image = /^<image\b[^>]*?(\/>|>\s*<\/image>)$/.exec(inner)?.[0];
  if (!image || ALTERS.test(image)) return undefined;
  if (/slice/.test(attrOf(image, "preserveAspectRatio") ?? "")) return undefined;
  // Placed at the origin and filling the drawing (its viewBox, or its size without one).
  const vb = (attrOf(open[0], "viewBox") ?? `0 0 ${w} ${h}`)
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  const [vx = 0, vy = 0, vw = w, vh = h] = vb;
  // A position left out is 0; a size left out is the picture's own, which may not fill it.
  const num = (name: string, whole: number, absent: number) => {
    const v = attrOf(image, name);
    if (v === undefined) return absent;
    if (v.trim() === "100%") return whole;
    return Number(v.replace(/px\s*$/, ""));
  };
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.01);
  if (
    !near(num("x", vx, 0), vx) ||
    !near(num("y", vy, 0), vy) ||
    !near(num("width", vw, Number.NaN), vw) ||
    !near(num("height", vh, Number.NaN), vh)
  )
    return undefined;
  const href = attrOf(image, "xlink:href") ?? attrOf(image, "href") ?? "";
  if (!/^data:image\/(png|jpeg|gif);base64,/i.test(href)) return undefined;
  return href;
}

/** The bytes of a base64 data URL. */
export function dataUrlBytes(url: string): Uint8Array {
  const bin = atob(url.slice(url.indexOf(",") + 1).replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes;
}

/**
 * Letters a bundled Latin, Greek, Cyrillic and Hebrew face holds: basic Latin, Latin-1 and its
 * extensions, spacing and combining marks, Greek, Cyrillic, Hebrew, Vietnamese letters, general
 * punctuation and currency signs.
 */
const BUNDLED_TEXT = /^[\s -~ -ͯͰ-ϿЀ-ԯ֐-׿Ḁ-ỿ -⁯₠-⃏]*$/;

/** The words an SVG draws: its text, with tags and entities read. */
function drawnText(markup: string): string {
  return markup
    .replace(/<(title|desc|style|defs|metadata)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&(amp|lt|gt|quot|apos|nbsp);/g, " ");
}

/** Whether the bundled faces cover all the letters in a picture. */
export const bundledLetters = (markup: string) => BUNDLED_TEXT.test(drawnText(markup));

/**
 * The SVG with all its text set in `face`, when the face holds every letter it draws, so text
 * draws the same on any machine, with or without fonts of its own; else unchanged (a renderer's
 * own fonts then draw letters the face lacks, as CJK). Every family named (attributes, inline
 * styles, style sheets, the `font` shorthand) becomes `face`, and the root names it for text
 * that names none.
 */
export function inFace(markup: string, face: string): string {
  if (!bundledLetters(markup)) return markup;
  // A CSS value runs to the next ; or }, past quoted family names.
  const css = (text: string) => {
    const value = `(?:"[^"<>]*"|'[^'<>]*'|[^;"'}<>])+`;
    return text
      .replace(new RegExp(`\\bfont-family\\s*:\\s*${value}`, "gi"), `font-family: ${face}`)
      .replace(
        new RegExp(`([\\s;{"'])font\\s*:\\s*(${value})`, "gi"),
        `$1font: $2; font-family: ${face}`,
      );
  };
  const out = markup
    .split(/(<style\b[^>]*>[\s\S]*?<\/style>)/i)
    .map((part, i) =>
      i % 2
        ? css(part)
        : part
            .replace(/\bfont-family\s*=\s*("[^"]*"|'[^']*')/gi, `font-family="${face}"`)
            .replace(
              /(\sstyle\s*=\s*)(?:"([^"]*)"|'([^']*)')/gi,
              (_, at: string, dq?: string, sq?: string) =>
                dq !== undefined
                  ? `${at}"${css(` ${dq}`).slice(1)}"`
                  : `${at}'${css(` ${sq}`).slice(1)}'`,
            ),
    )
    .join("");
  const root = ROOT.exec(out)?.[0] ?? "";
  return /\sfont-family\s*=/.test(root)
    ? out
    : out.replace(/^<svg\b/, `<svg font-family="${face}"`);
}

type ImageLike = CanvasImageSource & { close?: () => void };

/**
 * The browser's own SVG renderer: the markup loaded as a picture (an <img> where there is a
 * document, an image bitmap in a worker) and drawn on a canvas. Undefined where there is neither
 * (Node: pass a renderer in the options).
 */
export function browserSvgRenderer(): RenderSvg | undefined {
  const g = globalThis as {
    document?: Document;
    Image?: typeof Image;
    OffscreenCanvas?: typeof OffscreenCanvas;
    createImageBitmap?: typeof createImageBitmap;
  };
  const withImage = typeof g.Image === "function" && g.document !== undefined;
  const withBitmap =
    typeof g.createImageBitmap === "function" && typeof g.OffscreenCanvas === "function";
  if (!withImage && !withBitmap) return undefined;
  return async (markup, width, height) => {
    const blob = new Blob([markup], { type: "image/svg+xml" });
    let source: ImageLike;
    let done = () => {};
    if (withImage && g.Image) {
      const url = URL.createObjectURL(blob);
      done = () => URL.revokeObjectURL(url);
      const img = new g.Image(width, height);
      try {
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error("the SVG did not load"));
          img.src = url;
        });
      } catch (e) {
        done();
        throw e;
      }
      source = img;
    } else {
      source = await (g.createImageBitmap as typeof createImageBitmap)(blob);
      done = () => source.close?.();
    }
    try {
      const canvas: OffscreenCanvas | HTMLCanvasElement =
        typeof g.OffscreenCanvas === "function"
          ? new g.OffscreenCanvas(width, height)
          : Object.assign((g.document as Document).createElement("canvas"), { width, height });
      const ctx = canvas.getContext("2d") as
        | CanvasRenderingContext2D
        | OffscreenCanvasRenderingContext2D
        | null;
      if (!ctx) return null;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(source, 0, 0, width, height);
      const px = ctx.getImageData(0, 0, width, height);
      return { width, height, data: px.data };
    } finally {
      done();
    }
  };
}

/**
 * The browser's own picture decoder, for the formats the converter has none of its own for
 * (AVIF): the bytes as an image bitmap, drawn on an offscreen canvas and read back as RGBA.
 * Undefined where there is no image bitmap or offscreen canvas (Node: pass a decoder in the
 * options).
 */
export function browserImageDecoder(): DecodeImage | undefined {
  const g = globalThis as {
    OffscreenCanvas?: typeof OffscreenCanvas;
    createImageBitmap?: typeof createImageBitmap;
  };
  if (typeof g.createImageBitmap !== "function" || typeof g.OffscreenCanvas !== "function")
    return undefined;
  return async (bytes, type) => {
    const blob = new Blob([bytes as BlobPart], { type: `image/${type}` });
    const bitmap = await (g.createImageBitmap as typeof createImageBitmap)(blob);
    try {
      const { width, height } = bitmap;
      if (!width || !height) return null;
      const canvas = new (g.OffscreenCanvas as typeof OffscreenCanvas)(width, height);
      const ctx = canvas.getContext("2d");
      if (!ctx) return null;
      ctx.drawImage(bitmap, 0, 0);
      return { width, height, data: ctx.getImageData(0, 0, width, height).data };
    } finally {
      bitmap.close();
    }
  };
}
