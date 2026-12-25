// W-1894: the words on a labelled picture (W-1832), for its alt text.

import { SAME_SIZE_TOL } from "../constants.ts";
import type { FloatRegion, Line, LineRun, PageLines } from "../types.ts";
import { lineText } from "./s2-characters.ts";
import { orderPage } from "./s6-reading-order.ts";
import { COLUMN_GAP_EM } from "./s16-tables.ts";
import { UNSPACED_CHAR } from "./scripts.ts";

const flat = (t: string) => t.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const right = (b: { x: number; width: number }) => b.x + b.width;

/** Part of a line: one label of several that stand level. */
interface Piece {
  text: string;
  x: number;
  end: number;
  baseline: number;
  size: number;
}

function pieces(line: Line): Piece[] {
  const parts: LineRun[][] = [];
  for (const r of line.runs) {
    const last = parts.at(-1);
    const before = last?.at(-1);
    if (last && before && r.x - right(before) < COLUMN_GAP_EM * line.size) last.push(r);
    else parts.push([r]);
  }
  return parts
    .map((runs) => ({
      text: lineText(runs).trim(),
      x: (runs[0] as LineRun).x,
      end: right(runs.at(-1) as LineRun),
      baseline: line.baseline,
      size: line.size,
    }))
    .filter((p) => p.text);
}

/** The next line of the label a piece opens: close under it in its size, centred or flush with it. */
function under(p: Piece, free: Piece[]): Piece | undefined {
  const off = (q: Piece) =>
    Math.min(Math.abs(q.x - p.x), Math.abs((q.x + q.end) / 2 - (p.x + p.end) / 2));
  return free
    .filter(
      (q) =>
        q.baseline > p.baseline + 0.5 * p.size &&
        q.baseline < p.baseline + 1.5 * p.size &&
        Math.abs(q.size - p.size) <= SAME_SIZE_TOL * p.size &&
        off(q) <= p.size,
    )
    .sort((a, b) => off(a) - off(b))[0];
}

/** Two texts as one, with a space between them where their script has one. */
function put(a: string, b: string): string {
  const joined = UNSPACED_CHAR.test(a.at(-1) ?? "") && UNSPACED_CHAR.test(b[0] ?? "");
  return a && !joined ? `${a} ${b}` : a + b;
}

/**
 * W-1894: the words drawn in a picture, label by label, in the order S6 reads their lines were they
 * the page's text. What the text beside it holds is left out: lines given back to the page are no
 * longer the float's, and a label the caption says again would be read twice.
 */
export function labelWords(page: PageLines, f: FloatRegion): string {
  const lines: Line[] = page.lines
    .filter((l) => l.float === f.id && l.text.trim())
    .map((l) => ({ ...l, float: undefined, furniture: undefined }));
  if (!lines.length) return "";
  const { regions } = orderPage({ ...page, lines, floats: [] }, { nested: true });
  const free = regions.flatMap((r) => r.lines).flatMap(pieces);
  const caption = ` ${flat((f.caption ?? []).map((l) => l.text).join(" "))} `;
  let out = "";
  for (let first = free.shift(); first; first = free.shift()) {
    let label = first.text;
    for (let next = under(first, free); next; next = under(next, free)) {
      free.splice(free.indexOf(next), 1);
      label = put(label, next.text);
    }
    if (!caption.includes(` ${flat(label)} `)) out = put(out, label);
  }
  return out;
}
