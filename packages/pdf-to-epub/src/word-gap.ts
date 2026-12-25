// W-2097: a space the text layer has inside a word. The layout counts words by their spaces, and
// a script without spaces between words has only these to count, so the space stays through every
// stage as a character of its own and goes when the book is put together.

import type { LineRun } from "./types.ts";

/** The space inside a word: `\s` matches it, and no text this converter reads as words has it. */
export const WORD_GAP = " ";
const GAPS = / /g;

/** The space written before a run that `gapBefore` sets apart. */
export const spaceBefore = (run: LineRun) => (run.insideWord ? WORD_GAP : " ");

/** The text with a plain space for each space inside a word. */
export const asSpaces = (text: string) => text.replace(GAPS, " ");

/** The value (blocks, nav) without its spaces inside words; what has none is the same object. */
export function withoutWordGaps<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") return v.includes(WORD_GAP) ? v.replace(GAPS, "") : v;
    if (Array.isArray(v)) {
      const out = v.map(walk);
      return out.some((x, i) => x !== v[i]) ? out : v;
    }
    if (!v || typeof v !== "object" || ArrayBuffer.isView(v)) return v;
    let out: Record<string, unknown> | undefined;
    for (const [k, x] of Object.entries(v)) {
      if (k === "lines" || k === "box") continue;
      const y = walk(x);
      if (y !== x) {
        out ??= { ...(v as Record<string, unknown>) };
        out[k] = y;
      }
    }
    return out ?? v;
  };
  return walk(value) as T;
}
