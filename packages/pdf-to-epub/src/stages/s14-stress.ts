/** W-2277 (new in WP-HX): how often a text sets words within its sentences in bold. */

import type { Block } from "../types.ts";

/** One or two bold words are a term or a name; more are stressed. */
const STRESS_MIN_WORDS = 3;

const stresses = (before: string, phrase: string, after: string) =>
  phrase.trim().split(/\s+/u).length >= STRESS_MIN_WORDS &&
  /\p{L}{2}[,;:]?\s+$/u.test(before + (/^\s*/u.exec(phrase)?.[0] ?? "")) &&
  /^(?:\s*[\p{L}(]|[,.;:]|$)/u.test(after);

/** The paragraphs that have a phrase in bold in the middle or at the end of a sentence. */
export function stressedPlaces(blocks: Block[]): number {
  return blocks.filter((b) => {
    if (b.kind !== "paragraph" || b.className) return false;
    let before = "";
    let phrase = "";
    for (const x of b.content) {
      const text = x.kind === "text" ? x.text : "";
      if (x.kind === "text" && (x.style?.bold || (phrase && !text.trim()))) {
        phrase += text;
        continue;
      }
      if (stresses(before, phrase, text)) return true;
      before += phrase + text;
      phrase = "";
    }
    return stresses(before, phrase, "");
  }).length;
}
