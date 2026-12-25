import {
  HANGING_INDENT_TOL,
  SAME_LEFT_TOL,
  SPEECH_CLOSED_SHARE,
  SPEECH_HANGING_MAX_SHARE,
  SPEECH_MARKS_SHARE,
  SPEECH_MIN_LINES,
  SPEECH_OPEN_SHARE,
} from "../constants.ts";
import type { BookStats, Line, PageLayout } from "../types.ts";
import { hadRoom, listMarker, regionFrame, textWithoutTrailingSup } from "./s9-paragraphs.ts";

/** Any dash a speech may open with, with or without a space after it. */
const DASH = /^[-‐‒–—―−]\s*/u;
/** What a speech opens on: a capital, with the marks that may stand before it. */
const OPENS = /^[¿¡«“‘„"'(…. ]*\p{Lu}/u;
/** How a paragraph of speech closes: a stop, a mark, or the colon or comma that leads on. */
const CLOSES = /[.?!…:,][”’“‘"'»)\]]*$/u;

/** W-2085: the line opens with a dash and then as a speech does. */
export function speechOpening(line: Line): boolean {
  const text = line.text.trimStart();
  const dash = DASH.exec(text);
  return !!dash && OPENS.test(text.slice(dash[0].length));
}

/** W-2085: the line after a dash line stands under the text after the dash, as an item's does. */
export function hangsUnder(line: Line, next: Line): boolean {
  const item = listMarker(line);
  const tol = Math.max(SAME_LEFT_TOL, HANGING_INDENT_TOL * next.size);
  return (
    !!item &&
    Math.abs(next.box.x - item.hangingIndent) <= tol &&
    next.box.x - line.box.x > SAME_LEFT_TOL
  );
}

/**
 * W-2085 (new in WP-HR): the book sets its speech with dashes, as French, Spanish, Italian,
 * Polish and Russian books do. Read from every line of the book that opens with a dash: most go
 * on with a capital, their second line goes back to the margin and does not hang under the
 * first word, their paragraphs close as sentences, and some of them ask or exclaim. A list set
 * with dashes hangs its second lines, or opens its entries in lower case, or closes them with
 * no stop, and no list asks questions all through a book.
 */
export function speechDashes(layouts: PageLayout[], stats: BookStats): boolean {
  let all = 0;
  let opens = 0;
  let wraps = 0;
  let hangs = 0;
  let closes = 0;
  let marks = 0;
  for (const layout of layouts)
    for (const region of layout.regions) {
      const lines = region.lines.filter((l) => !l.furniture && l.text.trim());
      if (!lines.some((l) => DASH.test(l.text.trimStart()))) continue;
      const frame = regionFrame(region, stats, lines);
      for (let k = 0; k < lines.length; k++) {
        const line = lines[k] as Line;
        if (line.dir === "rtl" || !DASH.test(line.text.trimStart())) continue;
        all++;
        if (!speechOpening(line)) continue;
        opens++;
        // The paragraph: up to a line with room for the next word, or the next dash.
        let end = k;
        let next = lines[end + 1];
        while (next && !hadRoom(lines[end] as Line, next, frame) && !speechOpening(next)) {
          end++;
          next = lines[end + 1];
        }
        if (end > k) {
          wraps++;
          if (hangsUnder(line, lines[k + 1] as Line)) hangs++;
        }
        if (CLOSES.test(textWithoutTrailingSup(lines[end] as Line))) closes++;
        if (lines.slice(k, end + 1).some((l) => /[?!]/.test(l.text))) marks++;
      }
    }
  return (
    opens >= SPEECH_MIN_LINES &&
    opens >= SPEECH_OPEN_SHARE * all &&
    hangs <= SPEECH_HANGING_MAX_SHARE * wraps &&
    closes >= SPEECH_CLOSED_SHARE * opens &&
    marks >= SPEECH_MARKS_SHARE * opens
  );
}
