// W-1268 (WP-CT): whether one line of running text goes on into the next. Two columns read as
// one weave their lines (each row "left half + right half"); what tells columns apart from a
// table, a form or a glossary laid out the same way is that each side's text runs on down the
// side, line into line, where cells, labels and terms start every line afresh.

/** A text that ends a sentence or a clause (a stop, colon or semicolon, closing marks). */
const SENTENCE_END = /[.!?:;…]["'”’»)\]]*$/u;
/** A line that runs on ends in a letter, or in a comma or hyphen after one. */
const RUN_ON_END = /\p{L}[,\-‐–]?$/u;
/** The next line goes on with a lower-case word. */
const LOWER_START = /^\p{Ll}\p{L}/u;

/**
 * W-1268: `upper` runs on into `lower`, the line below it in the same column: it ends in a
 * letter (or a comma or hyphen after one), not at a sentence's end, and `lower` starts with a
 * lower-case word.
 */
export function runsOn(upper: string, lower: string): boolean {
  const a = upper.trim();
  const b = lower.trim();
  return !SENTENCE_END.test(a) && RUN_ON_END.test(a) && LOWER_START.test(b);
}
