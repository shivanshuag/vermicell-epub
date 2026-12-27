// W-2397: letters that a later page's glyphs explain. The pages are read one after another, and what
// a font's letters are may show only on a page after the first that uses it.

import type { PageLines, Run } from "../types.ts";
import { lineText } from "./s2-characters.ts";

/** A letter of one font on the pages already read, and what it is. */
export interface LateLetter {
  font: string;
  given: string;
  text: string;
}

/** Puts right the lines of the pages before `end` whose fonts were explained too late. Returns how
 * many runs changed. */
export function readLateLetters(
  pages: Iterable<Pick<PageLines, "index" | "lines" | "rotated">>,
  late: readonly LateLetter[],
  end: number,
): number {
  const fonts = new Map<string, Map<string, string>>();
  for (const { font, given, text } of late)
    fonts.set(font, (fonts.get(font) ?? new Map()).set(given, text));
  if (!fonts.size) return 0;
  let changed = 0;
  const read = (run: Run) => {
    const letters = fonts.get(run.font);
    if (!letters) return false;
    const put = (s: string) => [...s].map((c) => letters.get(c) ?? c).join("");
    const text = put(run.text);
    if (text === run.text) return false;
    if (run.mathReading)
      run.mathReading = { source: put(run.mathReading.source), text: put(run.mathReading.text) };
    run.text = text;
    changed++;
    return true;
  };
  for (const page of pages) {
    if (page.index >= end) continue;
    for (const run of page.rotated) read(run);
    for (const line of page.lines)
      if (line.runs.filter(read).length) line.text = lineText(line.runs);
  }
  return changed;
}
