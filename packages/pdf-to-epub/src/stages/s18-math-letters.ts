// W-123 (new in X4 round): mathematical alphanumeric letters (U+1D400–1D7FF) in running text.
// Readers whose font lacks the block show boxes, and search for "k" never finds "𝑘". Only the
// variants that lose nothing are rewritten: maths italic, bold and bold italic letters (Latin and
// Greek) and bold digits become plain letters in <i>/<b>; the italic h (U+210E) counts as maths
// italic. Script, fraktur, sans-serif, monospace and double-struck stay as they are: they carry
// meaning (𝒜 is not A), and the double-struck letters that have a BMP form (ℝ ℤ ℕ ℚ ℂ ℙ ℍ) are
// already BMP characters. Applied to the block tree just before assembly (S18), so the earlier
// stages still see the maths characters (W-03, W-92).

import type { Inline, InlineStyle } from "../types.ts";
import { PICTURE_MARK } from "./s3-inline-pictures.ts";

export type MathLetterKind =
  | "italic"
  | "bold"
  | "boldItalic"
  | "boldDigit"
  | "script"
  | "fraktur"
  | "doubleStruck"
  | "sans"
  | "mono"
  | "other";

/** Kinds that are rewritten; the rest are counted and kept. */
const MAPPED = new Set<MathLetterKind>(["italic", "bold", "boldItalic", "boldDigit"]);

/** The kind of a mathematical alphanumeric code point, or undefined for any other character. */
export function mathLetterKind(cp: number): MathLetterKind | undefined {
  if (cp === 0x210e) return "italic";
  if (cp < 0x1d400 || cp > 0x1d7ff) return undefined;
  const latin = [
    "bold",
    "italic",
    "boldItalic",
    "script",
    "script", // bold script
    "fraktur",
    "doubleStruck",
    "fraktur", // bold fraktur
    "sans",
    "sans", // sans bold
    "sans", // sans italic
    "sans", // sans bold italic
    "mono",
  ] as const;
  if (cp <= 0x1d6a3) return latin[Math.floor((cp - 0x1d400) / 52)];
  if (cp <= 0x1d6a5) return "italic"; // dotless ı ȷ
  if (cp >= 0x1d6a8 && cp <= 0x1d7c9) {
    const greek = ["bold", "italic", "boldItalic", "sans", "sans"] as const;
    return greek[Math.floor((cp - 0x1d6a8) / 58)];
  }
  if (cp === 0x1d7ca || cp === 0x1d7cb) return "bold"; // bold digamma
  if (cp >= 0x1d7ce && cp <= 0x1d7d7) return "boldDigit";
  if (cp >= 0x1d7d8 && cp <= 0x1d7e1) return "doubleStruck";
  if (cp >= 0x1d7e2 && cp <= 0x1d7f5) return "sans";
  if (cp >= 0x1d7f6) return "mono";
  return "other";
}

const MATH_RE = /[\u{1D400}-\u{1D7FF}ℎ]/u;

export interface MathLetterCounts {
  mapped: Partial<Record<MathLetterKind, number>>;
  kept: Partial<Record<MathLetterKind, number>>;
}

const newCounts = (): MathLetterCounts => ({ mapped: {}, kept: {} });

interface Piece {
  text: string;
  italic: boolean;
  bold: boolean;
}

/** Splits text into pieces of plain characters and rewritten maths letters with their style.
 * W-123 (changed with W-2290): the mark of a formula's picture stays whole, its alternative text
 * in plain letters: a mark cut at a letter is no picture, and the sign it shows was lost. */
export function splitMathLetters(text: string, counts: MathLetterCounts = newCounts()): Piece[] {
  const out: Piece[] = [];
  const push = (t: string, italic: boolean, bold: boolean) => {
    const last = out.at(-1);
    if (last && last.italic === italic && last.bold === bold) last.text += t;
    else out.push({ text: t, italic, bold });
  };
  const marks = [...text.matchAll(PICTURE_MARK)];
  if (marks.length) {
    const pieces = (part: string) => {
      for (const p of splitMathLetters(part, counts)) push(p.text, p.italic, p.bold);
    };
    let at = 0;
    for (const m of marks) {
      pieces(text.slice(at, m.index));
      const alt = splitMathLetters(m[2] as string, counts).map((p) => p.text);
      push(`\uFFF9${m[1]}\uFFFA${alt.join("")}\uFFFB`, false, false);
      at = m.index + m[0].length;
    }
    pieces(text.slice(at));
    return out;
  }
  for (const ch of text) {
    const kind = mathLetterKind(ch.codePointAt(0) ?? 0);
    // W-123 (changed in check round): a combining mark stays with the letter before it ("𝑩̃" is
    // <b><i>B̃</i></b>), so the accent is drawn over that letter.
    if (!kind && /^\p{M}$/u.test(ch) && out.length) {
      (out.at(-1) as Piece).text += ch;
      continue;
    }
    if (!kind) {
      push(ch, false, false);
      continue;
    }
    if (!MAPPED.has(kind)) {
      counts.kept[kind] = (counts.kept[kind] ?? 0) + 1;
      push(ch, false, false);
      continue;
    }
    counts.mapped[kind] = (counts.mapped[kind] ?? 0) + 1;
    // NFKC gives the plain Latin or Greek letter (or digit) for every mapped kind.
    const plain = ch === "ℎ" ? "h" : ch.normalize("NFKC");
    push(plain, kind === "italic" || kind === "boldItalic", kind !== "italic");
  }
  return out;
}

/** The same text with the mapped kinds as plain letters and no markup (labels, alt text). */
export function plainMathLetters(text: string, counts?: MathLetterCounts): string {
  if (!MATH_RE.test(text)) return text;
  return splitMathLetters(text, counts)
    .map((p) => p.text)
    .join("");
}

function mapInlines(list: Inline[], counts: MathLetterCounts): Inline[] {
  const out: Inline[] = [];
  for (const inline of list) {
    if (inline.kind !== "text" || !MATH_RE.test(inline.text)) {
      out.push(inline);
      continue;
    }
    for (const p of splitMathLetters(inline.text, counts)) {
      const style: InlineStyle = { ...inline.style };
      if (p.italic) style.italic = true;
      if (p.bold) style.bold = true;
      const piece: Inline = { ...inline, text: p.text };
      if (p.italic || p.bold || inline.style) piece.style = style;
      out.push(piece);
    }
  }
  return out;
}

/** Keys whose values are never text a reader sees. */
const SKIP = new Set(["lines", "box", "id", "href", "imageId", "target", "noteId", "flow"]);

/**
 * W-123 over the block tree (and any other value given, such as the nav): inline text runs are
 * split so rewritten letters carry italic/bold; every other string becomes plain letters.
 * Returns new values where something changed; the input is not changed.
 */
export function mapMathLetters<T>(value: T, counts: MathLetterCounts = newCounts()): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return MATH_RE.test(v) ? plainMathLetters(v, counts) : v;
    if (Array.isArray(v)) {
      let changed = false;
      let list: unknown[] = v;
      if (
        v.some(
          (x) =>
            (x as Inline | null)?.kind === "text" &&
            MATH_RE.test((x as Inline & { text: string }).text),
        )
      ) {
        list = mapInlines(v as Inline[], counts);
        changed = true;
      }
      const mapped = list.map((x) => {
        const y = (x as Inline | null)?.kind === "text" ? x : walk(x);
        if (y !== x) changed = true;
        return y;
      });
      return changed ? mapped : v;
    }
    if (v && typeof v === "object") {
      let out: Record<string, unknown> | undefined;
      for (const [k, x] of Object.entries(v)) {
        if (SKIP.has(k)) continue;
        const y = walk(x);
        if (y !== x) {
          out ??= { ...(v as Record<string, unknown>) };
          out[k] = y;
        }
      }
      return out ?? v;
    }
    return v;
  };
  return walk(value) as T;
}

/** The report's view: rule counts per kind, "W-123.<kind>" for mapped, "W-123.kept-<kind>". */
export function mathLetterRules(counts: MathLetterCounts): Record<string, number> {
  const rules: Record<string, number> = {};
  for (const [k, n] of Object.entries(counts.mapped)) if (n) rules[`W-123.${k}`] = n;
  for (const [k, n] of Object.entries(counts.kept)) if (n) rules[`W-123.kept-${k}`] = n;
  return rules;
}
