// The generated cover when a page has no usable lead image: title, site and date on a plain
// card, drawn with Roboto Bold (embedded) by a small anti-aliased rasteriser, as a PNG.

import opentype, { type Font } from "opentype.js";
import { encodePng } from "../images/png.ts";
import { ROBOTO_BOLD_WOFF } from "./font-data.ts";

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 1600;

let font: Font | undefined;
function getFont(): Font {
  if (!font) {
    const bin = atob(ROBOTO_BOLD_WOFF);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    font = opentype.parse(bytes.buffer);
  }
  return font;
}

type Colour = [number, number, number];
const PAPER: Colour = [0xf3, 0xee, 0xe4];
const INK: Colour = [0x1f, 0x1d, 0x1a];
const ACCENT: Colour = [0x9a, 0x4f, 0x1e];
const GREY: Colour = [0x5b, 0x56, 0x4e];

export interface CardText {
  title: string;
  site: string;
  date?: string;
  byline?: string;
}

export function titleCard(t: CardText): Uint8Array {
  const f = getFont();
  const W = CARD_WIDTH;
  const H = CARD_HEIGHT;
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = PAPER[0];
    data[i * 4 + 1] = PAPER[1];
    data[i * 4 + 2] = PAPER[2];
    data[i * 4 + 3] = 255;
  }
  const canvas = { data, width: W, height: H };
  const margin = 110;
  const maxW = W - margin * 2;
  fillRect(canvas, 0, 0, W, 28, ACCENT);
  drawText(canvas, f, displayable(f, t.site.toUpperCase()), margin, 230, 44, ACCENT, maxW);
  fillRect(canvas, margin, 270, 160, 6, INK);

  // The largest size at which the title fits in 8 lines.
  const title = displayable(f, t.title) || displayable(f, t.site) || "Article";
  let size = 120;
  let lines = wrap(f, title, size, maxW);
  while (size > 48 && (lines.length > 8 || lines.length * size * 1.15 > 820)) {
    size -= 6;
    lines = wrap(f, title, size, maxW);
  }
  if (lines.length > 8) lines = [...lines.slice(0, 7), `${lines[7]}…`];
  let y = 380 + size;
  for (const line of lines.slice(0, 8)) {
    drawText(canvas, f, line, margin, y, size, INK, maxW);
    y += Math.round(size * 1.15);
  }
  y += 40;
  if (t.byline) {
    for (const line of wrap(f, displayable(f, t.byline), 46, maxW).slice(0, 2)) {
      drawText(canvas, f, line, margin, y + 46, 46, GREY, maxW);
      y += 60;
    }
  }
  if (t.date)
    drawText(canvas, f, displayable(f, t.date), margin, Math.max(y + 60, y + 46), 42, GREY, maxW);
  fillRect(canvas, 0, H - 28, W, 28, ACCENT);
  return encodePng(canvas);
}

/**
 * Whether the card's font draws nearly all of a text (Latin, Greek, Cyrillic). A title in a
 * script it lacks (Chinese, Bengali, Arabic) would come out as a stray comma or digits, so the
 * caller leaves the card out and the reader's own font shows the title on the first page.
 */
export function cardCanDraw(s: string): boolean {
  const f = getFont();
  const chars = [...s].filter((ch) => /\S/u.test(ch));
  if (!chars.length) return false;
  return chars.filter((ch) => f.charToGlyphIndex(ch) > 0).length >= chars.length * 0.9;
}

/** Drops characters the font can't draw (they would show as boxes). */
function displayable(f: Font, s: string): string {
  let out = "";
  for (const ch of s) out += ch === " " || f.charToGlyphIndex(ch) > 0 ? ch : "";
  return out.replace(/\s+/g, " ").trim();
}

function wrap(f: Font, text: string, size: number, maxW: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const tryLine = line ? `${line} ${word}` : word;
    if (f.getAdvanceWidth(tryLine, size) <= maxW) {
      line = tryLine;
      continue;
    }
    if (line) lines.push(line);
    // A word wider than the card is cut.
    let w = word;
    while (f.getAdvanceWidth(w, size) > maxW && w.length > 1) {
      let cut = w.length - 1;
      while (cut > 1 && f.getAdvanceWidth(w.slice(0, cut), size) > maxW) cut--;
      lines.push(w.slice(0, cut));
      w = w.slice(cut);
    }
    line = w;
  }
  if (line) lines.push(line);
  return lines;
}

interface Canvas {
  data: Uint8Array;
  width: number;
  height: number;
}

function fillRect(c: Canvas, x: number, y: number, w: number, h: number, col: Colour): void {
  for (let yy = Math.max(0, y); yy < Math.min(c.height, y + h); yy++)
    for (let xx = Math.max(0, x); xx < Math.min(c.width, x + w); xx++) {
      const o = (yy * c.width + xx) * 4;
      c.data[o] = col[0];
      c.data[o + 1] = col[1];
      c.data[o + 2] = col[2];
    }
}

interface Edge {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  dir: number;
}

function drawText(
  c: Canvas,
  f: Font,
  text: string,
  x: number,
  y: number,
  size: number,
  col: Colour,
  maxW: number,
): void {
  if (!text) return;
  let s = size;
  while (s > 12 && f.getAdvanceWidth(text, s) > maxW) s -= 2;
  const path = f.getPath(text, x, y, s);
  const edges: Edge[] = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const line = (x1: number, y1: number) => {
    if (y1 !== cy)
      edges.push(
        cy < y1 ? { x0: cx, y0: cy, x1, y1, dir: 1 } : { x0: x1, y0: y1, x1: cx, y1: cy, dir: -1 },
      );
    cx = x1;
    cy = y1;
  };
  for (const cmd of path.commands) {
    if (cmd.type === "M") {
      cx = sx = cmd.x;
      cy = sy = cmd.y;
    } else if (cmd.type === "L") line(cmd.x, cmd.y);
    else if (cmd.type === "Q") {
      const x0 = cx;
      const y0 = cy;
      for (let i = 1; i <= 8; i++) {
        const t = i / 8;
        const a = (1 - t) * (1 - t);
        const b = 2 * (1 - t) * t;
        const d = t * t;
        line(a * x0 + b * cmd.x1 + d * cmd.x, a * y0 + b * cmd.y1 + d * cmd.y);
      }
    } else if (cmd.type === "C") {
      const x0 = cx;
      const y0 = cy;
      for (let i = 1; i <= 12; i++) {
        const t = i / 12;
        const u = 1 - t;
        line(
          u * u * u * x0 + 3 * u * u * t * cmd.x1 + 3 * u * t * t * cmd.x2 + t * t * t * cmd.x,
          u * u * u * y0 + 3 * u * u * t * cmd.y1 + 3 * u * t * t * cmd.y2 + t * t * t * cmd.y,
        );
      }
    } else if (cmd.type === "Z") line(sx, sy);
  }
  if (!edges.length) return;
  const minY = Math.max(0, Math.floor(Math.min(...edges.map((e) => e.y0))));
  const maxY = Math.min(c.height - 1, Math.ceil(Math.max(...edges.map((e) => e.y1))));
  const SUB = 5;
  const cov = new Float32Array(c.width);
  for (let py = minY; py <= maxY; py++) {
    cov.fill(0);
    let any = false;
    for (let k = 0; k < SUB; k++) {
      const sy2 = py + (k + 0.5) / SUB;
      const xs: Array<[number, number]> = [];
      for (const e of edges)
        if (sy2 >= e.y0 && sy2 < e.y1)
          xs.push([e.x0 + ((sy2 - e.y0) / (e.y1 - e.y0)) * (e.x1 - e.x0), e.dir]);
      if (xs.length < 2) continue;
      xs.sort((a, b) => a[0] - b[0]);
      let wind = 0;
      for (let i = 0; i < xs.length - 1; i++) {
        wind += xs[i]?.[1] ?? 0;
        if (wind === 0) continue;
        const a = Math.max(0, xs[i]?.[0] ?? 0);
        const b = Math.min(c.width, xs[i + 1]?.[0] ?? 0);
        if (b <= a) continue;
        any = true;
        const ia = Math.floor(a);
        const ib = Math.floor(b);
        if (ia === ib) cov[ia] = (cov[ia] ?? 0) + (b - a) / SUB;
        else {
          cov[ia] = (cov[ia] ?? 0) + (ia + 1 - a) / SUB;
          for (let px = ia + 1; px < ib; px++) cov[px] = (cov[px] ?? 0) + 1 / SUB;
          if (ib < c.width) cov[ib] = (cov[ib] ?? 0) + (b - ib) / SUB;
        }
      }
    }
    if (!any) continue;
    for (let px = 0; px < c.width; px++) {
      const a = Math.min(1, cov[px] ?? 0);
      if (a <= 0) continue;
      const o = (py * c.width + px) * 4;
      for (let ch = 0; ch < 3; ch++)
        c.data[o + ch] = Math.round((c.data[o + ch] ?? 0) * (1 - a) + (col[ch] ?? 0) * a);
    }
  }
}
