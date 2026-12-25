// W-2164: text with a rule through its middle is struck out. Runs after S3 on the built lines.

import type { Line, LineRun, PathBox } from "../types.ts";
import { UNSPACED_CHAR } from "./scripts.ts";

/** Where the middle of a strike runs, in ems above the baseline: through the small letters. */
const STRIKE_LOW_EM = 0.15;
const STRIKE_HIGH_EM = 0.42;
/** The thickest strike, in ems. */
const STRIKE_THICK_EM = 0.12;
/** How far a strike may pass the ends of its words, in ems: more is a line of a table or chart. */
const STRIKE_OVERHANG_EM = 0.35;
/** Pieces of one strike (a word processor's, one to a word or a space) are this close, in ems. */
const STRIKE_JOIN_EM = 0.15;
/** How far a drawn stroke may slope and still be level, in ems. */
const STRIKE_LEVEL_EM = 0.02;
/** A strike and its words are about as long: at most this many times the other's length. */
const STRIKE_LENGTH_RATIO = 1.6;
/** A raised or lowered letter struck with its word: how far the rule is over its baseline, in ems. */
const SCRIPT_LOW_EM = -0.35;
const SCRIPT_HIGH_EM = 0.7;
/** A filled shape taller than this many points is a ground, and hides what was drawn before it. */
const HIDING_HEIGHT = 30;

interface Rule {
  x0: number;
  x1: number;
  y: number;
}

/** A path's height with its stroke: a highlight is a wide stroke under the words. */
const thickness = (p: PathBox) => p.box.height + (p.stroke ? (p.strokeWidth ?? 0) : 0);

/** The level rules of a page, with pieces that touch at one height made one. */
function levelRules(paths: PathBox[], size: number): Rule[] {
  const rules = paths
    .filter((p) => !p.shading && p.box.width > 0 && thickness(p) <= STRIKE_THICK_EM * size)
    .filter((p) => p.fill || p.box.height <= STRIKE_LEVEL_EM * size)
    .map(({ box }) => ({
      x0: box.x,
      x1: box.x + box.width,
      y: box.y + box.height / 2,
    }))
    .sort((a, b) => a.y - b.y || a.x0 - b.x0);
  const out: Rule[] = [];
  for (const r of rules) {
    const last = out.at(-1);
    if (last && Math.abs(last.y - r.y) < 0.01 * size && r.x0 - last.x1 <= STRIKE_JOIN_EM * size)
      last.x1 = Math.max(last.x1, r.x1);
    else out.push({ ...r });
  }
  return out;
}

const inWord = (c: string) => /[\p{L}\p{M}\p{N}'’-]/u.test(c);

/** The characters of a run a strike covers, by their share of its width, out to whole words. */
function covered(run: LineRun, rule: Rule): [number, number] | undefined {
  const chars = [...run.text];
  const each = run.width / chars.length;
  const inside = chars.map((_, i) => {
    const at = run.dir === "rtl" ? chars.length - 1 - i : i;
    const middle = run.x + (at + 0.5) * each;
    return middle > rule.x0 && middle < rule.x1;
  });
  const from = inside.indexOf(true);
  if (from < 0) return undefined;
  let a = from;
  let b = inside.lastIndexOf(true) + 1;
  if (!UNSPACED_CHAR.test(run.text)) {
    // The widths of the letters differ, so the ends are taken to the nearest edge of a word.
    const edges = [0, chars.length];
    for (let i = 1; i < chars.length; i++)
      if (!inWord(chars[i] as string) || !inWord(chars[i - 1] as string)) edges.push(i);
    const near = (n: number) => edges.reduce((x, e) => (Math.abs(e - n) < Math.abs(x - n) ? e : x));
    a = near(a);
    b = near(b);
  }
  return a < b ? [a, b] : undefined;
}

/** The rules a shape painted after them does not hide: a page's ground, a panel. */
function shown(paths: PathBox[]): PathBox[] {
  const hides = (a: PathBox, b: PathBox) =>
    a.fill &&
    a.box.height > HIDING_HEIGHT &&
    a.box.x <= b.box.x &&
    a.box.y <= b.box.y &&
    a.box.x + a.box.width >= b.box.x + b.box.width &&
    a.box.y + a.box.height >= b.box.y + b.box.height;
  const grounds = paths.flatMap((p, i) => (p.fill && p.box.height > HIDING_HEIGHT ? [i] : []));
  return paths.filter((p, i) => !grounds.some((g) => g > i && hides(paths[g] as PathBox, p)));
}

/** The parts of a line's runs that a rule strikes, or none. */
function struckParts(line: Line, rule: Rule): Array<[number, number] | undefined> | undefined {
  const { size, box } = line;
  const between = (baseline: number, em: number, low = STRIKE_LOW_EM, high = STRIKE_HIGH_EM) => {
    const up = (baseline - rule.y) / em;
    return up >= low && up <= high;
  };
  if (!between(line.baseline, size)) return undefined;
  if (rule.x1 < box.x || rule.x0 > box.x + box.width) return undefined;
  const parts = line.runs.map((run) => covered(run, rule));
  const hit = line.runs.flatMap((run, i) => {
    const part = parts[i];
    return part ? [{ run, part, whole: part[1] - part[0] === [...run.text].length }] : [];
  });
  // Raised and lowered letters go with the text they stand at; that text is on the line itself, for
  // a fraction's terms stand over and under their bar.
  const plain = hit.filter((h) => !h.run.script);
  if (!plain.length || plain.some((h) => !between(h.run.baseline, h.run.size))) return undefined;
  const touched = ({ run }: (typeof hit)[number]) =>
    !run.script || between(run.baseline, run.size, SCRIPT_LOW_EM, SCRIPT_HIGH_EM);
  if (!hit.every(touched)) return undefined;
  if (hit.some((h) => h.run.style.math || h.run.fraction)) return undefined;
  const text = hit.map((h) => [...h.run.text].slice(...h.part).join("")).join("");
  const letters = text.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  if (letters < 2 || letters < text.replace(/\s/gu, "").length / 2) return undefined;
  const each = (h: (typeof hit)[number]) => h.run.width / [...h.run.text].length;
  const left = Math.min(...hit.map((h) => h.run.x + (h.whole ? 0 : h.part[0] * each(h))));
  const right = Math.max(
    ...hit.map((h) => h.run.x + (h.whole ? h.run.width : h.part[1] * each(h))),
  );
  const over = STRIKE_OVERHANG_EM * size;
  if (left - rule.x0 > over || rule.x1 - right > over) return undefined;
  const ratio = (right - left) / (rule.x1 - rule.x0);
  return ratio > STRIKE_LENGTH_RATIO || ratio < 1 / STRIKE_LENGTH_RATIO ? undefined : parts;
}

/**
 * W-2164 (new in WP-IB): text with a thin rule through the middle of its small letters, from the
 * start of a word to the end of one, is struck out. An underline runs below the baseline, a
 * fraction's bar between its terms, and a table's or a chart's line past the words. Several
 * rules through one word are the bands of a shaded ground. Marks the runs' style and returns the
 * number of rules read so.
 */
export function markStruck(lines: Line[], paths: PathBox[]): number {
  if (!paths.length || !lines.length) return 0;
  let count = 0;
  const seen = shown(paths.filter((p) => !p.gathered));
  const bySize = new Map<number, Rule[]>();
  for (const line of lines) {
    const { size } = line;
    const rules = bySize.get(size) ?? levelRules(seen, size);
    bySize.set(size, rules);
    const strikes = rules.filter((rule) => struckParts(line, rule));
    for (const rule of strikes) {
      if (strikes.filter((r) => r.x0 < rule.x1 && r.x1 > rule.x0).length > 1) continue;
      // Read again: an earlier strike may have cut the line's runs.
      const parts = line.runs.map((run) => covered(run, rule));
      line.runs = line.runs.flatMap((run, i) => strike(run, parts[i]));
      count++;
    }
  }
  return count;
}

/** The run cut at the ends of its struck part. */
function strike(run: LineRun, part: [number, number] | undefined): LineRun[] {
  if (!part) return [run];
  const chars = [...run.text];
  const each = run.width / chars.length;
  const cut = (a: number, b: number, struck: boolean): LineRun[] =>
    a >= b
      ? []
      : [
          {
            ...run,
            text: chars.slice(a, b).join(""),
            x: run.x + (run.dir === "rtl" ? chars.length - b : a) * each,
            width: (b - a) * each,
            gapBefore: a === 0 ? run.gapBefore : "none",
            style: struck ? { ...run.style, struck } : run.style,
          },
        ];
  const [a, b] = part;
  return [...cut(0, a, false), ...cut(a, b, true), ...cut(b, chars.length, false)];
}
