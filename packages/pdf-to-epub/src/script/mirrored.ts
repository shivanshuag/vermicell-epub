// W-2133: bookmarks of a right-to-left book stored in the order their letters stand on the page,
// from the left, so that every word is spelled backwards. The book's own words tell which.

import type { OutlineEntry } from "../types.ts";
import { bidiUnits } from "./bidi.ts";
import { writtenNumbers } from "./number-order.ts";

const RTL_WORD = /[\p{Script=Hebrew}\p{Script=Arabic}]{3,}/gu;
const RTL_LETTER = /(?=\p{L})[\p{Script=Hebrew}\p{Script=Arabic}]/u;

const wordsOf = (text: string): string[] =>
  text
    .normalize("NFKC")
    .replace(/[\p{M}ـ]/gu, "")
    .match(RTL_WORD) ?? [];
const backwards = (word: string) => [...word].reverse().join("");

/**
 * Puts the titles that are stored backwards in reading order and returns how many there were. A title
 * is one when more letters of its words are found in the book's words read backwards than as they
 * stand; a word that reads the same or is found both ways says nothing.
 */
export function readMirroredTitles(outline: OutlineEntry[], text: () => Iterable<string>): number {
  const titles: OutlineEntry[] = [];
  const collect = (list: OutlineEntry[]) => {
    for (const e of list) {
      if (RTL_LETTER.test(e.title)) titles.push(e);
      collect(e.children);
    }
  };
  collect(outline);
  if (!titles.length) return 0;
  const words = new Set<string>();
  for (const line of text()) for (const w of wordsOf(line)) words.add(w);
  let turned = 0;
  for (const e of titles) {
    let ahead = 0;
    let back = 0;
    for (const w of wordsOf(e.title)) {
      if (words.has(w)) ahead += w.length;
      if (words.has(backwards(w))) back += w.length;
    }
    if (back <= ahead) continue;
    const read = bidiUnits([...e.title]).units.join("");
    e.title = writtenNumbers([{ text: read, dir: "rtl" }])[0]?.text ?? read;
    turned++;
  }
  return turned;
}
