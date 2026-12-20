// W-1540: CMEX delimiters whose text is their slot in the font.
import {
  AXIS_EM,
  GUTTER_MIN_EM,
  HANG_MIN_BELOW,
  OVERPRINT_TOL,
  SPACE_MIN_EM,
} from "../constants.ts";
import type { CleanRuns, ItemsPage, Line, LineRun, RawItem } from "../types.ts";

// TeX's three bracket heights, centred on a maths axis 0.25 em above the row.
const SLOTS = [
  { first: 0, brackets: "()[]⌊⌋⌈⌉", height: 1.2 },
  { first: 16, brackets: "()", height: 1.8 },
  { first: 18, brackets: "()[]⌊⌋⌈⌉", height: 2.4 },
  { first: 104, brackets: "[]", height: 1.8 },
];

function decode(item: RawItem, codes: string) {
  const input = item.text.trim();
  if (
    !input ||
    item.dir !== "ltr" ||
    item.angle !== 0 ||
    item.artifact ||
    item.height <= 0 ||
    item.y + item.height - item.baseline <= HANG_MIN_BELOW * item.height
  )
    return;
  const first = input.charCodeAt(0);
  const row = SLOTS.find((r) => r.brackets[first - r.first]);
  if (!row) return;
  let text = "";
  for (const c of input) {
    const bracket = row.brackets[c.charCodeAt(0) - row.first];
    if (!bracket || !codes.includes(c)) return;
    text += bracket;
  }
  return { item, text, baseline: item.y + (row.height / 2 + AXIS_EM) * item.size };
}

type Bracket = NonNullable<CleanRuns["delimiters"]>[number];

function balanced(group: readonly { text: string }[]) {
  const stack: string[] = [];
  for (const { text } of group) {
    for (const c of text) {
      const i = "([⌊⌈".indexOf(c);
      if (i >= 0) stack.push(")]⌋⌉"[i] as string);
      else if (")]⌋⌉".includes(c) && stack.pop() !== c) return false;
    }
  }
  return stack.length === 0;
}

/** Save only original slot values. The source lines remain unchanged. */
export function inlineDelimiters(page: ItemsPage) {
  if (!Object.values(page.fonts).some((f) => f.delimiterCodes)) return;
  const candidates: Bracket[] = [];
  for (const [order, item] of page.items.entries()) {
    const font = page.fonts[item.font];
    if (!font?.delimiterCodes || !/^(?:[A-Z]{6}\+)?CMEX10$/.test(font.name)) continue;
    const bracket = decode(item, font.delimiterCodes);
    if (bracket) candidates.push({ ...bracket, order });
  }
  return candidates;
}

// A gap left by a stripped bracket may have split the row at a tab. Consider
// neighbouring pieces of the same row, stopping at a column gutter.
function rowOf(lines: Line[], b: Bracket): Line[] {
  const { x, width, size } = b.item;
  const reach = GUTTER_MIN_EM * size;
  const level = lines
    .filter((l) => l.dir === "ltr" && Math.abs(l.baseline - b.baseline) <= OVERPRINT_TOL * size)
    .sort((a, b) => a.box.x - b.box.x);
  const at = level.findIndex(
    (l) => l.box.x <= x + width + reach && l.box.x + l.box.width >= x - reach,
  );
  if (at < 0) return [];
  let start = at,
    end = at;
  const touches = (l: Line, r: Line) => l.row === r.row && r.box.x - l.box.x - l.box.width < reach;
  while (start > 0 && touches(level[start - 1] as Line, level[start] as Line)) start--;
  while (end + 1 < level.length && touches(level[end] as Line, level[end + 1] as Line)) end++;
  return level.slice(start, end + 1);
}

const PROSE = /\p{L}{2,}[,;:]?\s+\p{L}{2,}/u;

// Require nearby text inside every pair, plus prose outside the formula.
// Only after checking the whole group may we replace a displaced h or i.
function placeGroup(lines: Line[], row: Line[], group: Bracket[]) {
  const first = group[0],
    last = group.at(-1);
  if (!first || !last || !balanced(group)) return;
  const displaced: LineRun[] = [];
  for (const b of group) {
    if (!/[hi]/.test(b.item.text)) continue;
    const old = lines.flatMap((l) => l.runs).filter((r) => r.order === b.order);
    if (old.length !== 1 || old[0]?.text.trim() !== b.item.text.trim()) return;
    displaced.push(old[0]);
  }
  const runs = row.flatMap((l) => l.runs).filter((r) => !displaced.includes(r));
  if (
    !runs.some(
      (r) =>
        (r.order < first.order || r.order > last.order) &&
        !r.script &&
        !r.style.math &&
        PROSE.test(r.text),
    )
  )
    return;
  const pending: Array<() => void> = [];
  const starts: number[] = [];
  let previous = -1;
  for (const b of group) {
    const { x, width, size } = b.item;
    const open = /^[([⌊⌈]+$/u.test(b.text);
    if (!open && !/^[)\]⌋⌉]+$/u.test(b.text)) return;
    const i = open
      ? runs.findIndex((r) => r.order > b.order)
      : runs.findLastIndex((r) => r.order < b.order);
    const run = runs[i];
    if (
      !run ||
      i < previous ||
      Math.abs(open ? run.x - x - width : x - run.x - run.width) > GUTTER_MIN_EM * size
    )
      return;
    // A script without its base or an unmatched inner delimiter can be a
    // fragment of a formula split across rows. Do not wrap just that fragment.
    if (open) {
      if (run.script) return;
      for (const _ of b.text) starts.push(i);
    } else {
      for (const _ of b.text) {
        const start = starts.pop();
        if (start === undefined || !balanced(runs.slice(start, i + 1))) return;
      }
    }
    previous = i;
    const next = runs[i + 1],
      prev = runs[i - 1];
    pending.push(() => {
      if (open) {
        run.openBracket = (run.openBracket ?? "") + b.text;
        if (prev && x - prev.x - prev.width < SPACE_MIN_EM * size) run.tightBracket = true;
      } else {
        run.closeBracket = (run.closeBracket ?? "") + b.text;
        if (next && next.x - x - width < SPACE_MIN_EM * size) next.tightBracket = true;
      }
    });
  }
  for (const apply of pending) apply();
  for (const run of displaced) run.movedBracket = true;
}

/** W-1540: record the inline reading without changing line text, boxes or display selection. */
export function placeDelimiters(lines: Line[], candidates: Bracket[]) {
  const groups = new Map<Line, { row: Line[]; marks: Bracket[] }>();
  for (const b of candidates) {
    const row = rowOf(lines, b);
    const key = row[0];
    if (!key) continue;
    const group = groups.get(key) ?? { row, marks: [] };
    group.marks.push(b);
    groups.set(key, group);
  }
  for (const { row, marks } of groups.values()) placeGroup(lines, row, marks);
}
