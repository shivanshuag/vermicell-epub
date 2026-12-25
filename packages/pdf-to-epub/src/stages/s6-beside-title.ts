// W-2165 Small print beside a title is no part of the title. S6, before pieces of a row are joined.

import type { Box, Line } from "../types.ts";

/** W-2165: a title is set at least this many times the size of the print beside it. */
const TITLE_RATIO = 1.5;
/** W-2165: the blank between a title and the print beside it, in the title's ems, at least. */
const TITLE_GAP_EM = 2;
/** W-2165: a block's lines (and a title's own) follow each other within this many of their sizes. */
const BLOCK_STEP = 1.6;
/** W-2165: a block's lines start within this many of their ems of each other. */
const BLOCK_FLUSH_EM = 0.5;
/** W-2165: a block's lines are of one size, within this many points. */
const BLOCK_SIZE_TOL_PT = 0.6;
/** W-2165: a line that a title may take in has this many words; fewer is a tag or a number. */
const BLOCK_MIN_WORDS = 3;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const gap = (a: Box, b: Box) => Math.max(a.x - right(b), b.x - right(a));

/** The lines of one size and one left edge that follow each other through `l`, top to bottom. */
function stack(l: Line, lines: Line[]): Line[] {
  const own = lines
    .filter(
      (o) =>
        Math.abs(o.size - l.size) <= BLOCK_SIZE_TOL_PT &&
        Math.abs(o.box.x - l.box.x) <= BLOCK_FLUSH_EM * l.size,
    )
    .sort((a, b) => a.baseline - b.baseline);
  const at = own.indexOf(l);
  let first = at;
  let last = at;
  const follows = (a: Line, b: Line) => b.baseline - a.baseline <= BLOCK_STEP * l.size;
  while (first > 0 && follows(own[first - 1] as Line, own[first] as Line)) first--;
  while (last + 1 < own.length && follows(own[last] as Line, own[last + 1] as Line)) last++;
  return own.slice(first, last + 1);
}

/** Text of the block's size goes on over or under it from another left edge: it wraps the title. */
function wrapped(block: Line[], lines: Line[]): boolean {
  const [first, last] = [block[0] as Line, block.at(-1) as Line];
  return lines.some((o) => {
    if (block.includes(o) || Math.abs(o.size - first.size) > BLOCK_SIZE_TOL_PT) return false;
    const step = Math.max(first.baseline - o.baseline, o.baseline - last.baseline);
    const over = Math.min(right(o.box), right(first.box)) - Math.max(o.box.x, first.box.x);
    return step > 0 && step <= BLOCK_STEP * first.size && over > 0;
  });
}

/**
 * W-2165: a block of small print (a caption, a source note) set beside a title shares a row
 * with it. Joined into one line, the title took in the block's line on its row, up to the
 * contents list, and the block lost that line. The print is a block of its own when a line of at
 * least BLOCK_MIN_WORDS words has a title TITLE_RATIO × its size on its row, TITLE_GAP_EM or more
 * away, the block has two lines or more of one size and left edge, and nothing but such titles
 * stands beside it (text of nearly its own size is a column or a table's cells). Its lines get a
 * caption id, which keeps them apart from the title and in one paragraph.
 */
export function besideTitles(lines: Line[]): { lines: Line[]; blocks: number } {
  const ids = new Map<Line, string>();
  let blocks = 0;
  for (const l of lines) {
    if (l.caption || ids.has(l) || l.text.trim().split(/\s+/).length < BLOCK_MIN_WORDS) continue;
    const titleOf = (t: Line, o: Line) =>
      t.size >= TITLE_RATIO * o.size &&
      gap(t.box, o.box) >= TITLE_GAP_EM * t.size &&
      /\p{L}{2}/u.test(t.text);
    if (!lines.some((t) => t.row === l.row && titleOf(t, l))) continue;
    const block = stack(l, lines);
    if (block.length < 2 || block.some((o) => o.caption || ids.has(o))) continue;
    if (wrapped(block, lines)) continue;
    const top = Math.min(...block.map((o) => o.box.y));
    const foot = Math.max(...block.map((o) => bottom(o.box)));
    const beside = lines.filter((o) => !block.includes(o) && o.box.y < foot && bottom(o.box) > top);
    if (!beside.length || !beside.every((o) => titleOf(o, l))) continue;
    const id = `beside-title-p${l.pageIndex + 1}-${++blocks}-${Math.round(l.box.x)}`;
    for (const o of block) ids.set(o, id);
  }
  if (!ids.size) return { lines, blocks };
  return {
    lines: lines.map((l) => (ids.has(l) ? { ...l, caption: ids.get(l) as string } : l)),
    blocks,
  };
}

/** W-2165: each such block is read whole, after the title beside it (the title's last line). */
export function afterTitles(lines: Line[]): Line[] {
  let out = lines;
  for (const id of new Set(lines.map((l) => l.caption))) {
    if (!id?.startsWith("beside-title-")) continue;
    const block = out.filter((l) => l.caption === id);
    const rest = out.filter((l) => l.caption !== id);
    const top = Math.min(...block.map((l) => l.box.y));
    const foot = Math.max(...block.map((l) => bottom(l.box)));
    let at = -1;
    rest.forEach((l, i) => {
      if (l.box.y < foot && bottom(l.box) > top) at = i;
    });
    for (let next = rest[at + 1]; at >= 0 && next; next = rest[at + 1]) {
      const last = rest[at] as Line;
      if (
        next.baseline - last.baseline > BLOCK_STEP * last.size ||
        Math.abs(next.size - last.size) > BLOCK_SIZE_TOL_PT
      )
        break;
      at++;
    }
    out = [...rest.slice(0, at + 1), ...block, ...rest.slice(at + 1)];
  }
  return out;
}
