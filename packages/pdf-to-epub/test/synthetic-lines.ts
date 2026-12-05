// Synthetic Lines, Regions and BookStats for the S8–S11 unit tests. Every character is half the
// font size wide, so a line's width follows from its text.

import type { BookStats, FontStyle, Line, LineRun, Region } from "../src/types.ts";

export interface RunSpec {
  text: string;
  bold?: boolean;
  italic?: boolean;
  mono?: boolean;
  smallCaps?: boolean;
  script?: "sup" | "sub";
  size?: number;
  font?: string;
  gap?: "none" | "space" | "tab";
}

export interface LineSpec {
  x?: number;
  y?: number;
  size?: number;
  /** Stretch the line to this right edge (a justified line). */
  right?: number;
}

const style = (s: RunSpec): FontStyle => ({
  bold: Boolean(s.bold),
  italic: Boolean(s.italic),
  mono: Boolean(s.mono),
  smallCaps: Boolean(s.smallCaps),
  math: false,
});

export function line(content: string | RunSpec[], spec: LineSpec = {}, pageIndex = 0): Line {
  const size = spec.size ?? 10;
  const specs = typeof content === "string" ? [{ text: content }] : content;
  const x0 = spec.x ?? 50;
  const y = spec.y ?? 100;
  const natural = specs.reduce(
    (w, s, i) =>
      w + [...s.text].length * 0.5 * (s.size ?? size) + (i && s.gap !== "none" ? 0.25 * size : 0),
    0,
  );
  const scale = spec.right !== undefined ? (spec.right - x0) / natural : 1;
  let x = x0;
  const runs: LineRun[] = specs.map((s, i) => {
    const rs = s.size ?? size;
    if (i && s.gap !== "none") x += 0.25 * size * scale;
    const width = [...s.text].length * 0.5 * rs * scale;
    const run: LineRun = {
      text: s.text,
      x,
      y: y - rs,
      width,
      height: rs,
      baseline: y,
      size: rs,
      font: s.font ?? (s.mono ? "F2" : "F1"),
      style: style(s),
      dir: "ltr",
      order: i,
      gapBefore: i === 0 ? "none" : (s.gap ?? "space"),
    };
    if (s.script) run.script = s.script;
    x += width;
    return run;
  });
  return {
    pageIndex,
    runs,
    text: specs.map((s, i) => (i && s.gap !== "none" ? " " : "") + s.text).join(""),
    box: { x: x0, y: y - size, width: x - x0, height: size },
    baseline: y,
    size,
    dir: "ltr",
    row: 0,
    tabBefore: false,
  };
}

/** A line item for `stack`: text, runs, or either with a spec. */
export type Item = string | RunSpec[] | { c: string | RunSpec[]; s: LineSpec };

/** Lines stacked from `y` at pitch `lp`. */
export function stack(
  items: Item[],
  opts: { y?: number; lp?: number; pageIndex?: number } = {},
): Line[] {
  let y = opts.y ?? 100;
  const lp = opts.lp ?? 12;
  return items.map((it) => {
    const { c, s } = typeof it === "object" && !Array.isArray(it) ? it : { c: it, s: {} };
    const at = s.y ?? y;
    y = at + lp;
    return line(c, { ...s, y: at }, opts.pageIndex ?? 0);
  });
}

/** A full justified line (50…350). */
export const full = (text: string, s: LineSpec = {}): Item => ({
  c: text,
  s: { right: 350, ...s },
});
/** A first line at the indent, justified. */
export const first = (text: string, s: LineSpec = {}): Item => ({
  c: text,
  s: { x: 65, right: 350, ...s },
});
/** A short line (paragraph end). */
export const short = (text: string, s: LineSpec = {}): Item => ({ c: text, s });

export function region(lines: Line[], pageIndex = 0): Region {
  const x = Math.min(...lines.map((l) => l.box.x));
  const y = Math.min(...lines.map((l) => l.box.y));
  const r = Math.max(...lines.map((l) => l.box.x + l.box.width));
  const b = Math.max(...lines.map((l) => l.box.y + l.box.height));
  return {
    pageIndex,
    kind: "column",
    band: 0,
    column: 0,
    box: { x, y, width: r - x, height: b - y },
    lines,
  };
}

/** Body 10 pt, LP 12, PP 18, text block 50…350, indent 65. */
export function stats(over: Partial<BookStats> = {}): BookStats {
  const m = { left: 50, indent: 65, right: 350, width: 300 };
  return {
    bodySize: 10,
    bodyFont: "Body-Regular",
    bodyItalic: false,
    linePitch: 12,
    paraPitch: 18,
    spaced: false,
    odd: m,
    even: m,
    pages: {},
    bodyTop: { odd: 90, even: 90 },
    bodyBottom: { odd: 700, even: 700 },
    ...over,
  };
}

/** Filler words making a line of about `chars` characters. */
export function words(
  chars: number,
  seed = "lorem ipsum dolor sit amet consectetur adipiscing elit sed do",
): string {
  let s = "";
  const ws = seed.split(" ");
  let i = 0;
  while (s.length < chars) s += (s ? " " : "") + ws[i++ % ws.length];
  return s;
}
