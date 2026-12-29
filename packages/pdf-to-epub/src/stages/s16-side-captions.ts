// W-261 A short caption beside the text is tied to its picture (WP-I). S16, before S6.

import { COLUMN_MIN_GUTTER_EM, SAME_LEFT_TOL } from "../constants.ts";
import type { Box, Line, PageLines } from "../types.ts";

/** W-261: a picture (or its empty frame) is at least this many ems wide and tall. */
const SIDE_PICTURE_MIN_EM = 3;
/** W-261: a caption starts within this many of its sizes under (or over) its picture. */
const SIDE_CAPTION_GAP = 1.5;
/** W-261: a caption's lines follow each other within this many of their sizes. */
const SIDE_CAPTION_STEP = 1.6;
/** W-261: a caption block is at most this many lines; a longer one is a column (W-23). */
const SIDE_CAPTION_MAX_LINES = 4;
/** W-261: a caption is set this many points smaller than the text beside it, at least
 * (W-81's test of a smaller caption). */
const SIDE_CAPTION_SMALLER_PT = 0.5;

/** W-261: a shared picture width needs repeated lines in both groups. */
const SHARED_MIN_LINES = 2;

/** W-261: let W-81 recognise the exact picture across one intervening paragraph. */
export const sharedCaptionId = (image: string) => `side-caption-image-${image}`;

/** A narrow caption starts first. The rest of a column continues under the same picture. */
function sharedCaption(cands: Line[], first: Line, pic: Box, em: number): Line[] | undefined {
  if (Math.abs(first.box.x + first.box.width - pic.x - pic.width) > em) return undefined;
  const block = [first];
  for (const l of cands.slice(cands.indexOf(first) + 1)) {
    const last = block.at(-1) as Line;
    if (l.baseline - last.baseline > SIDE_CAPTION_STEP * first.size) break;
    if (Math.abs(l.box.x - first.box.x) > SAME_LEFT_TOL) continue;
    if (Math.abs(l.size - first.size) > SIDE_CAPTION_SMALLER_PT || l.baseline <= last.baseline)
      return undefined;
    block.push(l);
  }
  if (block.length < SHARED_MIN_LINES || block.length > SIDE_CAPTION_MAX_LINES) return undefined;
  const last = block.at(-1) as Line;
  const beside = cands.filter(
    (l) =>
      !block.includes(l) &&
      l.box.y < last.box.y + last.box.height &&
      l.box.y + l.box.height > first.box.y,
  );
  const start = beside[0];
  if (
    !start ||
    beside.length < SHARED_MIN_LINES ||
    start.box.y <= first.box.y ||
    !/^\p{Ll}/u.test(start.text.trim())
  )
    return undefined;
  return beside.every(
    (l) =>
      Math.abs(l.box.x - pic.x) <= SAME_LEFT_TOL &&
      l.size >= first.size + SIDE_CAPTION_SMALLER_PT &&
      l.box.x + l.box.width + COLUMN_MIN_GUTTER_EM * em <= first.box.x,
  )
    ? block
    : undefined;
}

const inside = (a: Box, b: Box) =>
  a.x >= b.x - 1 &&
  a.y >= b.y - 1 &&
  a.x + a.width <= b.x + b.width + 1 &&
  a.y + a.height <= b.y + b.height + 1;

/**
 * W-261 (WP-I): a picture set beside a column of text, with a caption of a line or two under
 * it, gets its caption woven into the text line by line: the caption shares the column's rows,
 * and is too short to be a column of its own (W-23 asks COLUMN_MIN_ROWS). Pictures are the
 * page's images and its empty drawn frames (a frame whose picture did not print), at least
 * SIDE_PICTURE_MIN_EM ems each way. A caption is a block of up to SIDE_CAPTION_MAX_LINES lines
 * starting within SIDE_CAPTION_GAP of its size under the picture (or ending that close over
 * it), each line inside the picture's width (an em of slack), at one size SIDE_CAPTION_SMALLER_PT
 * smaller than a line of text beside it on its rows, wholly to one side of the picture. Each
 * such block gets a caption id (`Line.caption`), so S6 reads it whole (captionsWhole) and S9
 * keeps it a paragraph of its own. A column can also end under the picture, beside a narrow caption (sharedCaption).
 */
export function sideCaptions(page: PageLines): number {
  const free = page.lines.filter((l) => !l.furniture && !l.caption && l.text.trim());
  if (free.length < 2) return 0;
  const sizes = free.map((l) => l.size).sort((a, b) => a - b);
  const em = sizes[Math.floor(sizes.length / 2)] as number;
  const min = SIDE_PICTURE_MIN_EM * em;
  const frames = (page.paths ?? []).filter(
    (p) =>
      p.box.width >= min &&
      p.box.height >= min &&
      !page.lines.some((l) => !l.furniture && inside(l.box, p.box)),
  );
  const pictures: { box: Box; id?: string }[] = [
    ...page.images.filter((i) => !i.mask && i.box.width >= min && i.box.height >= min),
    ...frames.map(({ box }) => ({ box })),
  ];
  let tied = 0;
  pictures.forEach(({ box: pic, id: image }, k) => {
    const within = (l: Line) =>
      l.box.x >= pic.x - em && l.box.x + l.box.width <= pic.x + pic.width + em;
    const rowsOf = (l: Line) => (o: Line) =>
      o.box.y < l.box.y + l.box.height && o.box.y + o.box.height > l.box.y;
    const besideOf = (l: Line) =>
      free.filter(
        (o) =>
          o !== l &&
          !o.caption &&
          rowsOf(l)(o) &&
          (o.box.x + o.box.width <= pic.x || o.box.x >= pic.x + pic.width),
      );
    for (const below of [true, false]) {
      const cands = free
        .filter((l) => !l.caption && within(l))
        .sort((a, b) => (below ? a.box.y - b.box.y : b.box.y - a.box.y));
      const first = cands.find((l) =>
        below
          ? l.box.y >= pic.y + pic.height - 0.5 * l.size &&
            l.box.y - (pic.y + pic.height) <= SIDE_CAPTION_GAP * l.size
          : l.box.y + l.box.height <= pic.y + 0.5 * l.size &&
            pic.y - (l.box.y + l.box.height) <= SIDE_CAPTION_GAP * l.size,
      );
      if (!first) continue;
      const shared = below && image && sharedCaption(cands, first, pic, em);
      if (shared) {
        for (const l of shared) l.caption = sharedCaptionId(image);
        tied++;
        break;
      }
      const block = [first];
      for (const l of cands.slice(cands.indexOf(first) + 1)) {
        const last = block.at(-1) as Line;
        const step = Math.abs(l.baseline - last.baseline);
        if (
          step > SIDE_CAPTION_STEP * last.size ||
          Math.abs(l.size - first.size) > SIDE_CAPTION_SMALLER_PT
        )
          break;
        block.push(l);
      }
      if (block.length > SIDE_CAPTION_MAX_LINES) continue;
      // Nothing else within the picture's width on the block's rows: the block is all there is.
      if (free.some((o) => !block.includes(o) && within(o) && block.some((b) => rowsOf(b)(o))))
        continue;
      const beside = block.flatMap(besideOf);
      if (!beside.length || !beside.every((o) => o.size >= first.size + SIDE_CAPTION_SMALLER_PT))
        continue;
      const id = `side-caption-p${page.index + 1}-${k + 1}${below ? "b" : "a"}`;
      for (const l of block) l.caption = id;
      tied++;
      break;
    }
  });
  return tied;
}
