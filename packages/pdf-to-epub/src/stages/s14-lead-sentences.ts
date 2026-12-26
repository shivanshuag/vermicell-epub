/** W-2330: a paragraph's bold first sentence, cut where its first lines are bold throughout. */

import { SAME_SIZE_TOL } from "../constants.ts";
import type { Block, Line, ParagraphBlock } from "../types.ts";
import { asPrinted } from "./s14-take-back.ts";

type Fire = (rule: string, n?: number) => void;

/** W-2330: how far the step onto the next line may differ from the paragraph's own (share). */
const STEP_TOL = 0.1;
/** W-2330: scripts that set no space between words: the word that would not fit is not known. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;
/** W-2330: the end of a sentence or a clause, or a hyphen, whose word goes on. */
const ENDS = /[.:;!?…。؟۔।‐­-]["”’»)\]]*$/u;

const visible = (l: Line) => l.runs.filter((r) => r.text.trim());

/**
 * Whether the bold line `a` runs on into `lines`, a paragraph that opens in the same bold: at the
 * paragraph's own line pitch (else the book's), with no room left for the next word, and in no new sentence.
 */
function runsOn(a: Line, lines: Line[], linePitch: number): boolean {
  const [first, second] = lines;
  const lead = first && visible(first)[0];
  const last = visible(a).at(-1);
  if (!first || !lead?.style.bold || lead.font !== last?.font) return false;
  if (Math.abs(a.size - first.size) > SAME_SIZE_TOL * first.size) return false;
  // The paragraph's second line may stand on the next page.
  const own = second ? second.baseline - first.baseline : 0;
  const step = own > 0 ? own : linePitch;
  if (Math.abs(first.baseline - a.baseline - step) > STEP_TOL * step) return false;
  const text = a.text.trim();
  const next = first.text.trim();
  if (ENDS.test(text) || UNSPACED.test(text) || !/^\p{L}/u.test(next) || /^\p{Lu}/u.test(next))
    return false;
  const word = next.split(/\s+/u)[0] ?? "";
  const room = Math.max(...lines.map((l) => l.box.width)) - a.box.width;
  return room < ((word.length + 1) * first.box.width) / next.length;
}

/**
 * A paragraph that sets its first sentence in bold is cut where the lines that are bold throughout
 * end: those lines became a heading, and the rest of the sentence opened the paragraph below. The
 * two are one paragraph again.
 */
export function leadSentences(blocks: Block[], linePitch: number, fire: Fire): void {
  for (let i = blocks.length - 1; i > 0; i--) {
    const [h, p] = [blocks[i - 1] as Block, blocks[i] as Block];
    if (p.kind !== "paragraph" || p.pageIndex !== h.pageIndex || !p.lines?.length) continue;
    if (h.kind !== "heading" && h.kind !== "paragraph") continue;
    if (h.kind === "heading" && (h.source !== "style" || h.label)) continue;
    if (!h.lines?.length || !h.lines.every((l) => visible(l).every((r) => r.style.bold))) continue;
    if (p.lines.every((l) => visible(l).every((r) => r.style.bold))) continue;
    if (!runsOn(h.lines.at(-1) as Line, p.lines, linePitch)) continue;
    const whole: ParagraphBlock = {
      ...p,
      id: h.id,
      box: h.box,
      lines: [...h.lines, ...p.lines],
      content: [...asPrinted(h), { kind: "text", text: " " }, ...p.content],
    };
    if (p.box && h.box) {
      const x = Math.min(h.box.x, p.box.x);
      const y = Math.min(h.box.y, p.box.y);
      whole.box = {
        x,
        y,
        width: Math.max(h.box.x + h.box.width, p.box.x + p.box.width) - x,
        height: Math.max(h.box.y + h.box.height, p.box.y + p.box.height) - y,
      };
    }
    blocks.splice(i - 1, 2, whole);
    fire("W-2330");
  }
}
