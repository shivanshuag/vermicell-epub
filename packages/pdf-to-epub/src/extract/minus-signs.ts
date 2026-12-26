// W-2291: the spaces around a minus whose advance width in the font is smaller than the bar drawn.
// The producer sets the next glyph by a move of its own, and pdf.js reads that as a space:
// "− 145" for "−145".

import type { Item } from "./narrow-letters.ts";

/** Glyphs set at most this far apart (em) have no space between them: a thin space is a sixth. */
const TIGHT_EM = 0.15;
/** Glyphs farther apart than this (em) stand in different cells or lines. */
const APART_EM = 1;
/** The word before a sign stands at least this many times farther from it than its number does. */
const WORD_SPACE = 1.5;
/** A glyph smaller than this share of the one before it begins a raised or lowered script. */
const SCRIPT = 0.85;
/** ... and stands at most this far (em, its own) from its base: a word space is wider. */
const SCRIPT_GAP_EM = 0.3;
/** Glyphs this near in height (em) stand on one line. */
const LEVEL_EM = 0.05;

/** What a minus takes away from: a letter, a digit, a closing bracket, or a glyph not read. */
const OPERAND = /[\p{L}\p{N}\p{M})\]}⟩〉′″°%!∗*†|‖∣∥\p{Co}\p{Cc}￼�]$/u;
const OPENING = /[([{⟨〈]$/u;
const CLOSING = /^[)\]}⟩〉]/u;
const NUMBER = /^[.\p{Nd}]/u;

/** A font's minus: its advance width, and where its bar ends (em). */
export interface MinusBar {
  width: number;
  end: number;
}

/**
 * Each minus as wide as its bar, and no space where only its width made one. A minus that is a sign
 * goes with what follows: after an opening bracket or another sign; and before a number at the
 * start of a line, a cell or a script, after a comma, or a word space after a word and nearer to
 * its number. A raised or lowered one goes with its base as well ("10⁻³", "e⁻ˣ"). One between two operands
 * keeps the page's spacing.
 */
export function closeMinusSigns<T extends Item>(
  items: readonly T[],
  bars: ReadonlyMap<string, MinusBar>,
): T[] {
  const out = [...items];
  const drop = (from: number, to: number) => {
    for (let i = from; i < to; i++) out[i] = { ...(out[i] as T), str: "", width: 0 };
  };
  /** Makes one item reach to a later one on its line, with no space between them. */
  const reach = (from: number, to: number) => {
    const [p, q] = [out[from] as T, out[to] as T];
    const [dx, dy] = [4, 5].map((k) => (q.transform[k] ?? 0) - (p.transform[k] ?? 0));
    const [a = 1, b = 0] = p.transform;
    const along = ((dx ?? 0) * a + (dy ?? 0) * b) / (Math.hypot(a, b) || 1);
    out[from] = { ...p, str: p.str.trimEnd(), width: Math.max(p.width, along) };
    drop(from + 1, to);
  };
  /** The place of the last item with text. */
  let last = -1;
  for (let i = 0; i < out.length; i++) {
    const e = out[i] as T;
    if (!e.str.trim()) continue;
    const before = last;
    last = i;
    const bar = bars.get(e.fontName);
    if (!bar || !e.str.endsWith("−")) continue;
    const [a = 1, b = 0, , , x = 0, y = 0] = e.transform;
    const size = Math.hypot(a, b) || 1;
    /** Where another item starts, along and across the line from this one's start (em). */
    const start = (o: T): [number, number] => {
      const [dx, dy] = [(o.transform[4] ?? 0) - x, (o.transform[5] ?? 0) - y];
      return [(dx * a + dy * b) / size ** 2, (dy * a - dx * b) / size ** 2];
    };
    const end = e.width / size - bar.width + bar.end;

    let next = i + 1;
    while (next < out.length && !out[next]?.str.trim() && !out[next - 1]?.hasEOL) next++;
    const after = out[next - 1]?.hasEOL ? undefined : out[next];
    const [to, up] = after?.str.trim() ? start(after) : [Number.POSITIVE_INFINITY, 0];
    const gap = to - end;
    const near = Math.abs(up) <= LEVEL_EM && gap >= -TIGHT_EM && gap <= APART_EM;
    const number = NUMBER.test(after?.str.trimStart() ?? "");

    const inside = e.str.slice(0, -1).trimEnd();
    const text = inside || (out[before]?.str.trimEnd() ?? "");
    /** The gap to what stands before the minus. */
    let back = inside.length + 1 < e.str.length ? TIGHT_EM + 1 : 0;
    let first = before < 0;
    let script = false;
    /** The minus begins a raised or lowered script of a letter or a digit. */
    let power = false;
    if (!inside && before >= 0) {
      const p = out[before] as T;
      const [left, across] = start(p);
      back = -left - p.width / size;
      script = size < SCRIPT * Math.hypot(p.transform[0] ?? 1, p.transform[1] ?? 0);
      first = script || Math.abs(back) > APART_EM || Math.abs(across) > APART_EM;
      const close = Math.abs(back) <= SCRIPT_GAP_EM && Math.abs(across) < APART_EM;
      power = script && close && Math.abs(across) > LEVEL_EM && /[\p{L}\p{N}]$/u.test(text);
      if (script && near && close && (number || power)) {
        reach(before, i);
      }
      if (/\p{L}{2}$/u.test(text) && back > TIGHT_EM && back >= WORD_SPACE * gap) first = true;
    }
    const sign =
      power ||
      (first || /,$/.test(text) ? number : !OPERAND.test(text) && !CLOSING.test(after?.str ?? ""));

    if (near && (sign || (gap <= TIGHT_EM && back <= TIGHT_EM))) {
      out[i] = { ...e, width: Math.max(to, end) * size };
      drop(i + 1, next);
    } else out[i] = { ...e, width: Math.min(Math.max(to, e.width / size), end) * size };
    if (sign && near && OPENING.test(text)) {
      if (inside) out[i] = { ...(out[i] as T), str: `${inside}−` };
      else if (before >= 0) reach(before, i);
    }
  }
  return out;
}
