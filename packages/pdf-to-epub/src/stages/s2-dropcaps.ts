// W-107 Drop caps, the book-level half. S3 (W-10) already finds a big initial and glues it to
// the first line beside it with no space. Here, with the whole book's text in hand, we apply
// the space exception ("A" + "large" is "A large", not "Alarge") and mark the lines beside the
// cap so their indent is not read as a paragraph or quote cue (W-36b, W-39).

import type { Line, LineRun, PageLines } from "../types.ts";
import { lineText } from "./s2-characters.ts";

export interface DropcapOptions {
  /** One-letter words of the book's language (English: A, I, O). */
  oneLetterWords?: string[];
  /** The book lexicon (W-51), case-folded; built from the pages' own text when not given. */
  lexicon?: Set<string>;
}

export interface DropcapResult {
  pages: PageLines[];
  /** Drop caps found (lines S3 marked). */
  dropcaps: number;
  /** Of those, how many kept a space after the letter. */
  spaced: number;
  /** Lines marked as sitting beside a drop cap. */
  beside: number;
}

const WORD = /\p{L}[\p{L}\p{M}'’]*/gu;
const OPENING_QUOTE = /^[“‘"'«„‚]+/u;

/** Case-folded word set from the book's lines (a stand-in for W-51 before S12 runs). */
export function bookLexicon(pages: PageLines[]): Set<string> {
  const words = new Set<string>();
  for (const page of pages) {
    for (const line of page.lines) {
      // A drop-cap line's first word is the very thing being judged; leave it out.
      const text = line.dropcap ? line.text.replace(/^\S+/, "") : line.text;
      for (const w of text.match(WORD) ?? []) words.add(w.toLowerCase());
    }
  }
  return words;
}

export function finishDropcaps(input: PageLines[], options: DropcapOptions = {}): DropcapResult {
  const oneLetter = new Set(
    (options.oneLetterWords ?? ["A", "I", "O"]).map((w) => w.toUpperCase()),
  );
  const lexicon = options.lexicon ?? bookLexicon(input);
  const result: DropcapResult = { pages: [], dropcaps: 0, spaced: 0, beside: 0 };
  for (const page of input) {
    const lines = page.lines.map((l) => ({ ...l }));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i] as Line;
      if (!line.dropcap || line.runs.length < 2) continue;
      result.dropcaps++;
      const cap = line.runs[0] as LineRun;
      const next = line.runs[1] as LineRun;
      // Space exception: the letter is a word, the rest is a word, and the two glued are not.
      const letter = cap.text.replace(OPENING_QUOTE, "");
      const rest = next.text.match(/^\p{L}[\p{L}\p{M}'’]*/u)?.[0] ?? "";
      const joined = `${letter}${rest}`.toLowerCase();
      if (
        next.gapBefore === "none" &&
        oneLetter.has(letter.toUpperCase()) &&
        rest !== "" &&
        lexicon.has(rest.toLowerCase()) &&
        !lexicon.has(joined)
      ) {
        const runs = [cap, { ...next, gapBefore: "space" as const }, ...line.runs.slice(2)];
        lines[i] = { ...line, runs, text: lineText(runs) };
        result.spaced++;
      }
      // Effects: the lines below that sit beside the cap.
      const capBottom = cap.y + cap.height;
      const capRight = cap.x + cap.width;
      for (let j = 0; j < lines.length; j++) {
        const other = lines[j] as Line;
        if (j === i || other.furniture || other.baseline <= line.baseline) continue;
        if (other.box.y >= capBottom) continue;
        if (other.box.x < capRight - cap.size * 0.1 || other.box.x > capRight + line.size) continue;
        lines[j] = { ...other, besideDropcap: true };
        result.beside++;
      }
    }
    result.pages.push({ ...page, lines });
  }
  return result;
}
