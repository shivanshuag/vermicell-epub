// S3 helpers for maths set in a line (W-1342, W-1346): the text of a fraction's term, with its
// own scripts kept as scripts, and a bracketed term not bracketed twice.

import { SUPSUB_MIN_SHIFT_EM, SUPSUB_SIZE_RATIO } from "../constants.ts";
import type { Run } from "../types.ts";

/** W-1510: a composite cannot take its alphabet from the first run alone. */
export function mathReading(run: Run): string {
  if (run.mathReading) {
    // A later edit to the source invalidates the reading.
    return run.mathReading.source === run.text ? run.mathReading.text : run.text;
  }
  const capitals = run.style?.mathCapitals;
  return capitals ? run.text.replace(/[A-Z]/g, (letter) => capitals[letter] ?? letter) : run.text;
}

function hasAlphabet(run: Run): boolean {
  return !!(run.mathReading || run.style?.mathCapitals);
}

/** Keep S3's measured text intact. Build the inline reading in the terms' own fonts. */
export function fractionText(ups: Run[], downs: Run[]) {
  const format = (upper: Run[], lower: Run[]) => {
    const top = termText(upper);
    const bottom = termText(lower);
    // W-1640: the differential and the variable both belong below the bar.
    const sign = top.replace(TRAILING_SCRIPTS, "");
    const paired =
      /^(?:d|∂)$/u.test(sign) &&
      bottom.startsWith(sign) &&
      /^.[\p{L}]$/u.test(bottom.replace(TRAILING_SCRIPTS, ""));
    return `${bracketTerm(top)}/${paired ? `(${bottom})` : bracketTerm(bottom)}`;
  };
  const text = format(ups, downs);
  if (!ups.some(hasAlphabet) && !downs.some(hasAlphabet)) return { text, fraction: true };
  const read = (r: Run) => ({ ...r, text: mathReading(r) });
  const reading = format(ups.map(read), downs.map(read));
  return { text, fraction: true, mathReading: { source: text, text: reading } };
}

export const SUPER: Record<string, string> = {
  "0": "⁰",
  "1": "¹",
  "2": "²",
  "3": "³",
  "4": "⁴",
  "5": "⁵",
  "6": "⁶",
  "7": "⁷",
  "8": "⁸",
  "9": "⁹",
  "+": "⁺",
  "−": "⁻",
  "-": "⁻",
  "=": "⁼",
  "(": "⁽",
  ")": "⁾",
  a: "ᵃ",
  b: "ᵇ",
  c: "ᶜ",
  d: "ᵈ",
  e: "ᵉ",
  f: "ᶠ",
  g: "ᵍ",
  h: "ʰ",
  i: "ⁱ",
  j: "ʲ",
  k: "ᵏ",
  l: "ˡ",
  m: "ᵐ",
  n: "ⁿ",
  o: "ᵒ",
  p: "ᵖ",
  r: "ʳ",
  s: "ˢ",
  t: "ᵗ",
  u: "ᵘ",
  v: "ᵛ",
  w: "ʷ",
  x: "ˣ",
  y: "ʸ",
  z: "ᶻ",
  A: "ᴬ",
  B: "ᴮ",
  D: "ᴰ",
  E: "ᴱ",
  G: "ᴳ",
  H: "ᴴ",
  I: "ᴵ",
  J: "ᴶ",
  K: "ᴷ",
  L: "ᴸ",
  M: "ᴹ",
  N: "ᴺ",
  O: "ᴼ",
  P: "ᴾ",
  R: "ᴿ",
  T: "ᵀ",
  U: "ᵁ",
  V: "ⱽ",
  W: "ᵂ",
  α: "ᵅ",
  β: "ᵝ",
  γ: "ᵞ",
  δ: "ᵟ",
  θ: "ᶿ",
  φ: "ᵠ",
  χ: "ᵡ",
};
export const SUB: Record<string, string> = {
  "0": "₀",
  "1": "₁",
  "2": "₂",
  "3": "₃",
  "4": "₄",
  "5": "₅",
  "6": "₆",
  "7": "₇",
  "8": "₈",
  "9": "₉",
  "+": "₊",
  "−": "₋",
  "-": "₋",
  "=": "₌",
  "(": "₍",
  ")": "₎",
  a: "ₐ",
  e: "ₑ",
  h: "ₕ",
  i: "ᵢ",
  j: "ⱼ",
  k: "ₖ",
  l: "ₗ",
  m: "ₘ",
  n: "ₙ",
  o: "ₒ",
  p: "ₚ",
  r: "ᵣ",
  s: "ₛ",
  t: "ₜ",
  u: "ᵤ",
  v: "ᵥ",
  x: "ₓ",
  β: "ᵦ",
  γ: "ᵧ",
  ρ: "ᵨ",
  φ: "ᵩ",
  χ: "ᵪ",
};
/** Characters that read the same at any height (primes, stars, commas). */
const LEVEL = /^[′″‴*∗,.\s]$/u;

/**
 * W-1381 (new in WP-DS): a script inside a run's text that Unicode has no raised or lowered
 * characters for is held between these marks (Unicode noncharacters, never in a PDF's text) until
 * S11 and S18 make it a superscript or subscript span; anything else that writes text writes it
 * in the plain "^(…)" / "_(…)" form (`plainScripts`).
 */
export const SUB_OPEN = "\uFDD0";
export const SUP_OPEN = "\uFDD1";
export const SCRIPT_CLOSE = "\uFDD2";
const MARKS = /[\uFDD0-\uFDD2]/u;

/**
 * W-1346 (new in WP-DR): a script written in Unicode's raised or lowered characters ("²",
 * "⁻¹", "ᵢ"), when it has one for every character; otherwise (W-1381, changed in WP-DS)
 * between script marks, which S11 and S18 write as markup, so the level is never lost ("P 2"
 * read as P times 2) and no "_(…)" reaches the page.
 */
export function scriptText(text: string, kind: "sup" | "sub"): string {
  const t = text.trim();
  if (!t) return "";
  const map = kind === "sup" ? SUPER : SUB;
  let out = "";
  for (const ch of t) {
    const m = map[ch] ?? (LEVEL.test(ch) ? ch : undefined);
    if (m === undefined) return `${kind === "sup" ? SUP_OPEN : SUB_OPEN}${t}${SCRIPT_CLOSE}`;
    out += m;
  }
  return out;
}

/**
 * W-1381: a text with script marks, cut into pieces at them: each piece with the script it is
 * in (the innermost), none outside. A close with nothing open is dropped; an open never closed
 * runs to the end. A text with no marks is one piece.
 */
export function scriptPieces(text: string): ScriptPiece[] {
  if (!MARKS.test(text)) return [{ text }];
  const out: ScriptPiece[] = [];
  const stack: Array<"sup" | "sub"> = [];
  let cur = "";
  const flush = () => {
    if (!cur) return;
    const script = stack.at(-1);
    const outer = stack.at(-2);
    out.push(script ? { text: cur, script, ...(outer ? { outer } : {}) } : { text: cur });
    cur = "";
  };
  for (const ch of text) {
    if (ch === SUB_OPEN || ch === SUP_OPEN) {
      flush();
      stack.push(ch === SUB_OPEN ? "sub" : "sup");
    } else if (ch === SCRIPT_CLOSE) {
      flush();
      stack.pop();
    } else cur += ch;
  }
  flush();
  return out;
}

/** W-1381: a piece of marked text: its innermost script, and the one it sits in, if any. */
export interface ScriptPiece {
  text: string;
  script?: "sup" | "sub";
  outer?: "sup" | "sub";
}

/**
 * W-1381: a piece's style: the run's style with the piece's scripts added. Two levels are
 * written (a script, and a script inside it, `inner`); a deeper one is written at the second.
 */
export function pieceStyle<S extends { sup?: boolean; sub?: boolean; inner?: "sup" | "sub" }>(
  style: S,
  p: ScriptPiece,
): S {
  if (!p.script) return style;
  const own: Array<"sup" | "sub"> = style.sup ? ["sup"] : style.sub ? ["sub"] : [];
  const levels = [...own, ...(p.outer ? [p.outer] : []), p.script];
  const outer = levels.length > 1 ? levels.at(-2) : undefined;
  const base = { ...style };
  delete base.sup;
  delete base.sub;
  delete base.inner;
  return outer ? { ...base, [outer]: true, inner: p.script } : ({ ...base, [p.script]: true } as S);
}

/** W-1381: script marks written in the plain form, for text that carries no markup (alt text). */
export function plainScripts(text: string): string {
  if (!MARKS.test(text)) return text;
  return scriptPieces(text)
    .map((p) =>
      p.script
        ? `${p.script === "sup" ? "^" : "_"}${[...p.text].length === 1 ? p.text : `(${p.text})`}`
        : p.text,
    )
    .join("");
}

/** W-1381: the text with its script marks taken out (for tests of the words it holds). */
export function unmarked(text: string): string {
  return MARKS.test(text) ? text.replace(/[\uFDD0-\uFDD2]/gu, "") : text;
}

/** A run of brackets and bars only. */
export const DELIMITER_ONLY = /^[\s()[\]{}|∣‖∥⟨⟩〈〉⌊⌋⌈⌉]+$/u;

/**
 * W-1346 (new in WP-DR): the text of runs on one level of a fraction (one term), left to
 * right, a space where they stand apart; a run smaller than the term's own letters and set
 * off its baseline is a script of the run before it, written as one ("P²", "dᵢ⁴",
 * "(B₍ᵢ₎(z))⁻¹"). The term's size is its largest letters' (brackets set larger don't count).
 */
export function termText(rs: Run[]): string {
  const all = [...rs].sort((a, b) => a.x - b.x);
  const letters = all.filter((r) => !DELIMITER_ONLY.test(r.text));
  const pool = letters.length ? letters : all;
  const size = Math.max(...pool.map((r) => r.size));
  const main = pool.filter((r) => r.size > SUPSUB_SIZE_RATIO * size);
  // W-1459: rows stacked in the term (a binomial's "n−c" over "k") read row by row.
  const rows = stackedRows(main, size);
  if (rows) {
    // Bracket groups side by side ("(n/2 over k)(n/2 over o−k)") read group by group.
    const groups = bracketGroups(all, size);
    return groups ? groups.map((g) => termText(g)).join("") : rowsText(all, rows);
  }
  // The term's baseline: the one its main-size runs share most (by characters).
  const counts = new Map<number, number>();
  for (const r of main) {
    const k = Math.round(r.baseline * 2) / 2;
    counts.set(k, (counts.get(k) ?? 0) + [...r.text].length);
  }
  const baseline = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0] ?? (all[0] as Run).baseline;
  const sorted = nestScripts(all, (r) => r.size <= SUPSUB_SIZE_RATIO * size, baseline);
  const kindOf = (r: Run): "sup" | "sub" | undefined => {
    const shift = baseline - r.baseline;
    if (r.size > SUPSUB_SIZE_RATIO * size || Math.abs(shift) <= SUPSUB_MIN_SHIFT_EM * size)
      return undefined;
    return shift > 0 ? "sup" : "sub";
  };
  // A subscript and a superscript stacked on one letter read sub first (as W-12 does).
  for (let i = 0; i < sorted.length; ) {
    let j = i;
    while (j < sorted.length && kindOf(sorted[j] as Run)) j++;
    const group = sorted.slice(i, j);
    const subs = group.filter((r) => kindOf(r) === "sub");
    const sups = group.filter((r) => kindOf(r) === "sup");
    const sl = Math.min(...subs.map((r) => r.x));
    const sr = Math.max(...subs.map((r) => r.x + r.width));
    const stacked =
      subs.length &&
      sups.length &&
      sups.some((r) => r.x < sr && r.x + r.width > sl) &&
      Math.abs(sl - Math.min(...sups.map((r) => r.x))) < 0.5 * size;
    if (stacked) sorted.splice(i, group.length, ...subs, ...sups);
    i = Math.max(j, i + 1);
  }
  let text = "";
  let end = Number.NEGATIVE_INFINITY;
  for (const r of sorted) {
    const t = r.text.trim();
    const script = kindOf(r);
    const gap = r.x - end;
    if (!script && text && gap > 0.15 * r.size && !/\s$/u.test(text)) text += " ";
    text += script ? scriptText(t, script) : t;
    end = Math.max(end, r.x + r.width);
  }
  return text.replace(/\s+/gu, " ").trim();
}

/**
 * W-1459: how far apart two baselines of a term's own-size runs are, × the term's size, to be
 * two stacked rows rather than one row.
 */
const STACK_ROW_EM = 0.8;

/**
 * W-1459 (new in WP-DY): a term's own-size runs in two or more rows, top first, each row
 * overlapping the next across at least half the narrower one (a binomial "(n−c over k)", a
 * stack with no bar between); undefined when they make one row.
 */
function stackedRows(main: Run[], size: number): Run[][] | undefined {
  const rows: Run[][] = [];
  for (const r of [...main].sort((a, b) => a.baseline - b.baseline)) {
    const row = rows.find(
      (w) => Math.abs((w[0] as Run).baseline - r.baseline) < STACK_ROW_EM * size,
    );
    if (row) row.push(r);
    else rows.push([r]);
  }
  if (rows.length < 2) return undefined;
  const span = (w: Run[]) =>
    [Math.min(...w.map((r) => r.x)), Math.max(...w.map((r) => r.x + r.width))] as const;
  for (let i = 1; i < rows.length; i++) {
    const [a0, a1] = span(rows[i - 1] as Run[]);
    const [b0, b1] = span(rows[i] as Run[]);
    if (Math.min(a1, b1) - Math.max(a0, b0) < 0.5 * Math.min(a1 - a0, b1 - b0)) return undefined;
  }
  return rows;
}

/** W-1459: the term cut where a closing bracket ends and an opening one starts with no run reaching over the cut (two binomials side by side); undefined when there is one group. */
function bracketGroups(all: Run[], size: number): Run[][] | undefined {
  const CLOSE = /^[)\]}⟩〉⌋⌉]+$/u;
  const OPEN = /^[([{⟨〈⌊⌈]+$/u;
  // A run that closes one group and opens the next (")(") is cut in two by its characters.
  const runs = all.flatMap((r) => {
    const m = /^([)\]}⟩〉⌋⌉]+)([([{⟨〈⌊⌈]+)$/u.exec(r.text.trim());
    if (!m) return [r];
    const w = (r.width * [...(m[1] as string)].length) / [...r.text.trim()].length;
    return [
      { ...r, text: m[1] as string, width: w },
      { ...r, text: m[2] as string, x: r.x + w, width: r.width - w },
    ];
  });
  const groups: Run[][] = [[]];
  let reach = Number.NEGATIVE_INFINITY;
  let prev: Run | undefined;
  for (const r of runs) {
    const cut =
      prev && CLOSE.test(prev.text.trim()) && OPEN.test(r.text.trim()) && r.x >= reach - 0.1 * size;
    if (cut) groups.push([]);
    (groups[groups.length - 1] as Run[]).push(r);
    reach = Math.max(reach, r.x + r.width);
    prev = r;
  }
  return groups.length > 1 ? groups : undefined;
}
/**
 * W-1459: a stacked term's text: brackets before the rows, the rows top first with a space
 * between (each read as a term, its scripts and in-row brackets going to the nearest row by
 * baseline), then the brackets after them. No run is left out.
 */
function rowsText(all: Run[], rows: Run[][]): string {
  const left = Math.min(...rows.flat().map((r) => r.x));
  const right = Math.max(...rows.flat().map((r) => r.x + r.width));
  const before: Run[] = [];
  const after: Run[] = [];
  const parts = rows.map((w) => [...w]);
  const mid = (w: Run[]) => w.reduce((s, r) => s + r.baseline, 0) / w.length;
  for (const r of all) {
    if (rows.some((w) => w.includes(r))) continue;
    const centre = r.x + r.width / 2;
    if (DELIMITER_ONLY.test(r.text) && centre < left) before.push(r);
    else if (DELIMITER_ONLY.test(r.text) && centre > right) after.push(r);
    else {
      let best = 0;
      rows.forEach((w, i) => {
        const d = Math.abs(mid(w) - r.baseline);
        if (d < Math.abs(mid(rows[best] as Run[]) - r.baseline)) best = i;
      });
      (parts[best] as Run[]).push(r);
    }
  }
  const text = (rs: Run[]) => rs.map((r) => r.text.trim()).join("");
  return `${text(before)}${parts.map((w) => termText(w)).join(" ")}${text(after)}`
    .replace(/\s+/gu, " ")
    .trim();
}

const SCRIPT_CHARS = [...new Set([...Object.values(SUPER), ...Object.values(SUB)])].join("");
/** One symbol: a number, or a word with its primes and scripts after it ("dᵢ", "c₁′", "d_N"). */
const ATOM = new RegExp(
  `^√?(?:\\p{Nd}+(?:\\.\\p{Nd}+)?|[\\p{Ll}\\p{Lu}\\p{Lt}\\p{Lo}\\p{M}]+[′″]*(?:[${SCRIPT_CHARS}′″]|[\uFDD0\uFDD1][^\uFDD0-\uFDD2]*\uFDD2)*)$`,
  "u",
);

const TRAILING_SCRIPTS = new RegExp(
  `(?:[${SCRIPT_CHARS}′″]|[\uFDD0\uFDD1][^\uFDD0-\uFDD2]*\uFDD2)+$`,
  "u",
);

/**
 * W-1342 (new in WP-DR): a fraction's term, bracketed unless it is one symbol or already
 * bracketed, so a product over a sum reads as one ("(P²dᵢ⁴)", not "P²dᵢ⁴" after the slash).
 */
export function bracketTerm(t: string): string {
  if (ATOM.test(t)) return t;
  // A bracketed group, with its own scripts after it ("(B₍ᵢ₎(z))⁻¹").
  if (wrapped(t.replace(TRAILING_SCRIPTS, ""))) return t;
  return `(${t})`;
}

const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}" };

/** The text is one bracketed group: its first bracket closes at its last character. */
function wrapped(t: string): boolean {
  const close = OPEN[t[0] ?? ""];
  if (!close || !t.endsWith(close)) return false;
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    const c = t[i] as string;
    if (OPEN[c]) depth++;
    else if (c === ")" || c === "]" || c === "}") depth--;
    if (depth === 0 && i < t.length - 1) return false;
  }
  return depth === 0;
}

/** W-1346: how far a script's script may start from its base's end, × the base's size. */
const NEST_GAP_EM = 0.3;

/**
 * W-1346 (new in WP-DR): a script of a script ("K" under "‖y‖" with "−1" over it, "dᵢ" with
 * "4"): a run starting within `NEST_GAP_EM` of a script's end and set off that script's
 * baseline joins it, in raised or lowered characters ("K⁻¹"), when it is smaller than the
 * script (by the script ratio) or, at the script's own size (TeX's smallest), set off it
 * towards the main baseline but not past it (a subscript's superscript). Of scripts stacked before it, the
 * one whose end it starts nearest is its base. Runs are in reading order; the result keeps it.
 */
export function nestScripts<R extends Run>(
  runs: R[],
  isScript: (r: R) => boolean,
  baseline: number,
): R[] {
  const out = [...runs];
  for (let k = 1; k < out.length; k++) {
    const b = out[k] as R;
    // A fraction made of scripts (W-1343) stays a run of its own.
    if (!b.text.trim() || b.text.includes("/")) continue;
    let base: R | undefined;
    let best = Number.POSITIVE_INFINITY;
    for (let m = k - 1; m >= 0 && m >= k - 3; m--) {
      const a = out[m] as R;
      if (!isScript(a) || DELIMITER_ONLY.test(a.text)) break;
      const gap = Math.abs(b.x - (a.x + a.width));
      if (gap > NEST_GAP_EM * a.size) continue;
      const shift = a.baseline - b.baseline;
      if (Math.abs(shift) <= SUPSUB_MIN_SHIFT_EM * a.size) continue;
      const smaller = b.size <= SUPSUB_SIZE_RATIO * a.size;
      // Towards the main baseline but not past it (a limit under a sum is no script of the
      // one over it).
      const side = (r: R) => Math.sign(r.baseline - baseline);
      const towardsMain =
        Math.sign(shift) === side(a) &&
        (side(b) === side(a) || Math.abs(b.baseline - baseline) <= SUPSUB_MIN_SHIFT_EM * a.size);
      if (!smaller && !(b.size <= a.size * 1.05 && towardsMain)) continue;
      if (gap < best) {
        best = gap;
        base = a;
      }
    }
    if (!base) continue;
    const kind = base.baseline > b.baseline ? "sup" : "sub";
    const at = out.indexOf(base);
    const text = base.text.trimEnd() + scriptText(b.text, kind);
    const joined = {
      ...base,
      text,
      width: Math.max(base.x + base.width, b.x + b.width) - base.x,
    };
    if (hasAlphabet(base) || hasAlphabet(b)) {
      joined.mathReading = {
        source: text,
        text: mathReading(base).trimEnd() + scriptText(mathReading(b), kind),
      };
    }
    out[at] = joined;
    out.splice(k, 1);
    k--;
  }
  return out;
}
