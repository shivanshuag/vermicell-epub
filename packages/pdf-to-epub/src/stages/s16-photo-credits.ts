// W-1775 Photo credits printed up the side of a picture. S16, after the pictures are placed.

import { ROTATION_TOL } from "../constants.ts";
import type { Block, Box, FigureBlock, PageLines, Run } from "../types.ts";
import { normaliseAngle } from "./s1-page-triage.ts";
import { turnedBox } from "./s16-floats.ts";
import type { Drop } from "./s19-ledger.ts";

/** W-1775: a turned line continues the credit beside it within this many of its sizes. */
const CREDIT_STEP_EM = 1.7;
/** W-1775: a credit belongs to a picture it is drawn on, or stands this near, in its sizes. */
const CREDIT_REACH_EM = 2;

/** W-1775: what opens a credit: a word for a picture and a colon or "by", or a copyright sign. */
const CREDIT_LEAD =
  /^(?:©|\(c\)\s|(?:photo(?:graph)?|foto(?:graf[ií]a|grafie)?|fotografia|bild(?:er)?|image|imagen|immagine|illustration|picture|credit|cr[ée]dit(?:o|os)?)s?(?:\s[^:]{1,40})?\s?:|(?:photo(?:graph)?|image|illustration|picture)s?\sby\s)/iu;

interface Credit {
  text: string;
  box: Box;
  size: number;
}

/** A page's turned lines that open as a credit does, each with the lines set right after it. */
export function turnedCredits(runs: Run[]): Credit[] {
  const lines: Array<Credit & { up: boolean; across: number; along: number }> = [];
  for (const run of runs) {
    const angle = run.angle === undefined ? 0 : normaliseAngle(run.angle);
    if (!run.text.trim() || Math.abs(Math.abs(angle) - 90) > ROTATION_TOL) continue;
    const up = angle > 0;
    const box = turnedBox(run);
    // How far the line has run at the run's start, and how far down the block it stands.
    const along = up ? -run.baseline : run.baseline;
    const across = up ? run.x : -run.x;
    const line = lines.at(-1);
    const gap = line ? along - (line.along + (line.box.height ?? 0)) : 0;
    if (
      line &&
      line.up === up &&
      Math.abs(line.across - across) <= 1 &&
      Math.abs(gap) <= CREDIT_STEP_EM * run.size
    ) {
      line.text += (gap > 0.1 * run.size && !/\s$/u.test(line.text) ? " " : "") + run.text;
      line.box = union(line.box, box);
    } else lines.push({ text: run.text, box, size: run.size, up, across, along });
  }
  const credits: Credit[] = [];
  let last: (typeof lines)[number] | undefined;
  for (const line of lines) {
    const credit = credits.at(-1);
    const step = last ? line.across - last.across : 0;
    if (CREDIT_LEAD.test(line.text.trim())) {
      credits.push({ text: line.text.trim(), box: line.box, size: line.size });
      last = line;
    } else if (
      credit &&
      last &&
      line.up === last.up &&
      Math.abs(line.size - last.size) <= 0.1 * last.size &&
      step > 0 &&
      step <= CREDIT_STEP_EM * last.size &&
      Math.min(bottom(line.box), bottom(last.box)) > Math.max(line.box.y, last.box.y)
    ) {
      credit.text += ` ${line.text.trim()}`;
      credit.box = union(credit.box, line.box);
      last = line;
    } else last = undefined;
  }
  return credits;
}

const bottom = (b: Box) => b.y + b.height;
const right = (b: Box) => b.x + b.width;
function union(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(right(a), right(b)) - x,
    height: Math.max(bottom(a), bottom(b)) - y,
  };
}
/** How far the middle of `b` stands from `o`, the larger of the two ways; 0 inside it. */
const distance = (o: Box, b: Box) => {
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  return Math.max(0, o.x - x, x - right(o), o.y - y, y - bottom(o));
};
const holds = (o: Box, b: Box, by: number) => {
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  return x >= o.x - by && x <= right(o) + by && y >= o.y - by && y <= bottom(o) + by;
};

/**
 * W-1775: each credit becomes text under a picture of its page: the smallest one it is drawn on,
 * else the nearest it stands beside, else the page's last (a page's one credit for all of its pictures). A credit
 * a drawn region (W-114) shows is left there; one with no picture or no name goes to the ledger.
 */
export function placePhotoCredits(
  blocks: Block[],
  pages: Array<Pick<PageLines, "index" | "rotated" | "floats">>,
): { blocks: Block[]; placed: number; drops: Drop[] } {
  const drops: Drop[] = [];
  let placed = 0;
  const out = [...blocks];
  // Where each page's pictures stand, found once: a long book can have a credit on every page.
  const at = new Map<number, number[]>();
  for (const [i, b] of blocks.entries())
    if (
      b.kind === "figure" &&
      b.box !== undefined &&
      !b.table &&
      !b.grid &&
      (b.float === undefined || b.float === "figure")
    )
      at.set(b.pageIndex, [...(at.get(b.pageIndex) ?? []), i]);
  for (const page of pages) {
    if (!page.rotated.length) continue;
    const pictures = at.get(page.index) ?? [];
    const boxOf = (i: number) => (out[i] as FigureBlock).box as Box;
    for (const credit of turnedCredits(page.rotated)) {
      if (page.floats?.some((f) => holds(f.box, credit.box, 0))) continue;
      // One between two photos belongs to the nearer: it is set against its own photo's edge.
      const away = (i: number) => distance(boxOf(i), credit.box);
      const near = pictures
        .filter((i) => away(i) <= CREDIT_REACH_EM * credit.size)
        .sort((a, b) => away(a) - away(b) || area(boxOf(a)) - area(boxOf(b)))[0];
      // A label with no name after it ("Photos:") credits nobody.
      const under = /:$/u.test(credit.text) ? undefined : (near ?? pictures.at(-1));
      if (under === undefined) {
        drops.push({
          rule: "W-1775",
          kind: "photo-credit",
          pageIndex: page.index,
          text: credit.text,
          size: credit.size,
          edge: true,
        });
        continue;
      }
      const text = { kind: "text" as const, text: credit.text };
      const picture = out[under] as FigureBlock;
      out[under] = {
        ...picture,
        caption: picture.caption?.length ? [...picture.caption, { kind: "break" }, text] : [text],
      };
      placed++;
    }
  }
  return { blocks: out, placed, drops };
}

const area = (b: Box) => b.width * b.height;
