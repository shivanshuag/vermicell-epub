// W-2306 / W-1782. A fraction can be printed entirely with glyphs the
// file calls spaces. When their text is uncertain, keep the ink together.
import { AXIS_EM } from "../constants.ts";
import type { Box, PathBox, RawItem } from "../types.ts";
import { UNREAD_GLYPH } from "./math-fonts.ts";
import { MATH_RULE_MAX_PT, mathRules } from "./math-glyphs.ts";

export interface UnreadInk extends Box {
  font: string;
  marks: number;
}

/** W-2306. A row has a letter and at least one other sign, often a script. */
const FRACTION_ROW_GLYPHS = 2;
/** W-2306. The whole fraction must fit the ordinary reach of an inline picture. */
const FRACTION_REACH_EM = 1;

export function keepUnreadFractions(items: RawItem[], paths: PathBox[], ink: UnreadInk[]) {
  const near = (a: number, b: number) => Math.abs(a - b) <= MATH_RULE_MAX_PT;
  for (const { x0, x1, y } of mathRules(paths)) {
    const host = items.find(
      (i) =>
        !i.artifact &&
        i.dir === "ltr" &&
        i.angle === 0 &&
        /^[.,;:!?)](?:\s|$)/u.test(i.text) &&
        near(i.x, x1) &&
        near(i.baseline - AXIS_EM * i.size, y),
    );
    if (!host) continue;
    const reach = FRACTION_REACH_EM * host.size;
    const signs = ink.filter(
      (i) =>
        i.x >= x0 - MATH_RULE_MAX_PT &&
        i.x + i.width <= x1 + MATH_RULE_MAX_PT &&
        i.y >= y - reach &&
        i.y + i.height <= y + reach,
    );
    if (
      !signs.length ||
      signs.some((i) => i.font !== signs[0]?.font || i.marks !== signs[0]?.marks)
    )
      continue;
    const row = (set: UnreadInk[]) =>
      set.length >= FRACTION_ROW_GLYPHS &&
      near(
        (Math.min(...set.map((i) => i.x)) + Math.max(...set.map((i) => i.x + i.width))) / 2,
        (x0 + x1) / 2,
      );
    if (!row(signs.filter((i) => i.y + i.height < y)) || !row(signs.filter((i) => i.y > y)))
      continue;
    const top = Math.min(...signs.map((i) => i.y)),
      foot = Math.max(...signs.map((i) => i.y + i.height));
    if (
      items.some(
        (i) =>
          i !== host &&
          i.text.trim() &&
          i.x < x1 &&
          i.x + i.width > x0 &&
          i.y < foot &&
          i.y + i.height > top,
      )
    )
      continue;
    items.splice(items.indexOf(host), 0, {
      ...host,
      text: UNREAD_GLYPH,
      x: x0,
      width: x1 - x0,
      y: top,
      height: foot - top,
    });
  }
}
