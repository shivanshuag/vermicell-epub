// Hand-made lines and pages for the S5–S7 tests (one run per line unless given).

import type { Line, LineRun, PageLines } from "../src/types.ts";

const STYLE = { bold: false, italic: false, mono: false, smallCaps: false, math: false };

export function run(
  text: string,
  x: number,
  baseline: number,
  extra: Partial<LineRun> = {},
): LineRun {
  const size = extra.size ?? 10;
  return {
    text,
    x,
    y: baseline - 0.8 * size,
    width: extra.width ?? [...text].length * size * 0.5,
    height: size,
    baseline,
    size,
    font: "f1",
    style: { ...STYLE },
    dir: "ltr",
    order: 0,
    gapBefore: "none",
    ...extra,
  };
}

/** A line of one run, or of the given runs. */
export function line(
  text: string,
  x: number,
  baseline: number,
  extra: Partial<LineRun> & { row?: number; pageIndex?: number; runs?: LineRun[] } = {},
): Line {
  const { row, pageIndex, runs: given, ...runExtra } = extra;
  const runs = given ?? [run(text, x, baseline, runExtra)];
  const x0 = Math.min(...runs.map((r) => r.x));
  const x1 = Math.max(...runs.map((r) => r.x + r.width));
  const y0 = Math.min(...runs.map((r) => r.y));
  const y1 = Math.max(...runs.map((r) => r.y + r.height));
  return {
    pageIndex: pageIndex ?? 0,
    runs,
    text: given ? runs.map((r) => r.text).join(" ") : text,
    box: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
    baseline,
    size: runs[0]?.size ?? 10,
    dir: "ltr",
    row: row ?? Math.round(baseline),
    tabBefore: false,
  };
}

export function page(index: number, lines: Line[], extra: Partial<PageLines> = {}): PageLines {
  return {
    index,
    width: 420,
    height: 595,
    lines: lines.map((l) => ({ ...l, pageIndex: index })),
    rotated: [],
    images: [],
    links: [],
    fonts: {},
    ...extra,
  } as PageLines;
}

const WORDS =
  "the quick brown fox jumps over a lazy dog while seven merry wizards quietly hex every bold jumping zebra".split(
    " ",
  );
const NAMES = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima".split(" ");

/** Body text of about `chars` characters, different on every page and line. */
export function bodyText(pageIndex: number, k: number, chars = 60): string {
  let s = `${NAMES[pageIndex % NAMES.length]}${pageIndex} ${NAMES[k % NAMES.length]}${k} `;
  let i = pageIndex * 7 + k * 3;
  while (s.length < chars) s += `${WORDS[i++ % WORDS.length]} `;
  return s.trim();
}
