// W-1850 Text printed sideways on a page of upright text, read turned back. Before S2: the items
// of each quarter turn, with the page's pictures and paths, as a page of their own on which that
// text is upright. S2 and S3 then read its lines like any other page's; S16 looks for tables and
// captioned figures among them (s16-sideways.ts).

import { ROTATION_TOL } from "../constants.ts";
import type { Box, ItemsPage, PageLines, RawItem } from "../types.ts";
import { normaliseAngle } from "./s1-page-triage.ts";

/** The quarter turn, clockwise, that sets the text upright: 90 for text that reads up the page. */
export type QuarterTurn = 90 | 270;

/** The lines of a page's text that is upright once the page is turned by `turn`. */
export interface SidewaysLines {
  turn: QuarterTurn;
  /** The page, turned: its size, lines, pictures and paths in turned page points. */
  page: PageLines;
}

/** A box of a page `width` × `height`, on the page turned clockwise by `turn`. */
export function turnBox(b: Box, turn: QuarterTurn, width: number, height: number): Box {
  return turn === 90
    ? { x: height - b.y - b.height, y: b.x, width: b.height, height: b.width }
    : { x: b.y, y: width - b.x - b.width, width: b.height, height: b.width };
}

/** The page's box of a box on the page turned by `turn` (`width` × `height`: the page's own). */
export function turnBoxBack(b: Box, turn: QuarterTurn, width: number, height: number): Box {
  return turn === 90
    ? { x: b.y, y: height - b.x - b.width, width: b.height, height: b.width }
    : { x: width - b.y - b.height, y: b.x, width: b.height, height: b.width };
}

/** W-1850: the page once per quarter turn its text is set at, holding that text alone. */
export function sidewaysPages(page: ItemsPage): Array<{ turn: QuarterTurn; page: ItemsPage }> {
  const out: Array<{ turn: QuarterTurn; page: ItemsPage }> = [];
  for (const turn of [90, 270] as const) {
    const angle = turn === 90 ? 90 : -90;
    const mine = (it: RawItem) =>
      it.dir !== "ttb" && Math.abs(normaliseAngle(it.angle - angle)) <= ROTATION_TOL;
    if (!page.items.some((it) => mine(it) && it.text.trim())) continue;
    const { width, height } = page;
    const items = page.items.filter(mine).map((it): RawItem => {
      const baseline = turn === 90 ? it.x : width - it.x;
      return {
        ...it,
        x: turn === 90 ? height - it.baseline : it.baseline,
        y: baseline - (it.baseline - it.y),
        baseline,
        angle: 0,
      };
    });
    const { mathGlyphs: _glyphs, widgets: _widgets, dropped: _dropped, ...rest } = page;
    out.push({
      turn,
      page: {
        ...rest,
        width: height,
        height: width,
        items,
        images: page.images.map((im) => ({ ...im, box: turnBox(im.box, turn, width, height) })),
        paths: page.paths?.map((p) => ({ ...p, box: turnBox(p.box, turn, width, height) })),
        links: [],
      },
    });
  }
  return out;
}
