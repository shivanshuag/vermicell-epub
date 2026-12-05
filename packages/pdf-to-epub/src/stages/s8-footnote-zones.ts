// S8 Footnote zones (W-33, with W-74): split each page's body lines from the small-print notes
// at its foot. The notes are kept as raw lines in reading order; S15 splits and links them.

import { NOTE_GAP_LP, NOTE_STEP_LP, RULE_ASPECT, SAME_SIZE_TOL } from "../constants.ts";
import type { BookStats, Line, PageZones, RawImage, Region } from "../types.ts";
import { isSmallType } from "./s7-statistics.ts";
import { endsSentence } from "./s9-paragraphs.ts";

export interface NoteZoneContext {
  /** W-74: the previous page's last note did not end a sentence (see `noteOpen`). */
  previousNoteOpen?: boolean;
  /** The page's images, for a thin rule above the zone (W-33, W-79). */
  images?: RawImage[];
}

/** W-33: a note marker at the start of a line. */
export function startsWithNoteMarker(line: Line): boolean {
  const first = line.runs.find((r) => r.text.trim());
  if (!first) return false;
  const t = line.text.trimStart();
  // A superscript number, symbol or letter (W-666, changed in WP-AT: a raised number of any
  // length; its being raised, not its digit count, sets it apart from a year or an amount).
  if (first.script === "sup" && /^(\p{Nd}+|[*†‡§¶‖]+|[a-zA-Z])$/u.test(first.text.trim()))
    return true;
  // A symbol, a number followed by ".", ")" or a space, or a letter followed by "." or ")".
  // Our reading: a plain letter followed only by a space is not a marker ("A note…").
  return /^([*†‡§¶‖]+|\p{Nd}{1,3}[.)\s]|\p{Nd}{1,3}$|[a-zA-Z][.)]\s)/u.test(t);
}

/** W-74 for the next page: this page has notes and its last note did not end a sentence. */
export function noteOpen(zones: PageZones): boolean {
  const last = zones.notes.at(-1);
  return last !== undefined && !endsSentence(last);
}

/** The region whose foot holds the notes: the last column of the last band. */
function footRegion(regions: Region[]): number {
  let best = -1;
  regions.forEach((r, i) => {
    const b = regions[best];
    if (!b || r.band > b.band || (r.band === b.band && r.column >= b.column)) best = i;
  });
  return best;
}

/**
 * W-33 (changed in paper round): the regions whose feet may hold notes. On a multi-column page
 * every column of the last band of columns has its own foot zone (two-column papers put each
 * column's notes at its foot), read in column order; the last region of the page (a full-width
 * foot band) is looked at too.
 */
function footRegions(regions: Region[]): number[] {
  const last = footRegion(regions);
  const columnBands = regions.filter((r) => r.kind === "column").map((r) => r.band);
  if (columnBands.length === 0) return last >= 0 ? [last] : [];
  const band = Math.max(...columnBands);
  const cols = regions.flatMap((r, i) => (r.kind === "column" && r.band === band ? [i] : []));
  if (cols.length < 2) return last >= 0 ? [last] : [];
  return last >= 0 && !cols.includes(last) ? [...cols, last] : cols;
}

/** S8 for one page. Regions are in reading order (S6); stats come from S7. */
export function findNoteZone(
  pageIndex: number,
  regions: Region[],
  stats: BookStats,
  ctx: NoteZoneContext = {},
): PageZones {
  const notes: Line[] = [];
  let continuesNote = false;
  let open = ctx.previousNoteOpen === true;
  const cut = new Map<number, number>();
  for (const ri of footRegions(regions)) {
    const zone = zoneIn(regions, ri, stats, ctx.images ?? [], open);
    if (!zone) continue;
    if (notes.length === 0) continuesNote = zone.continues;
    notes.push(...zone.notes);
    cut.set(ri, zone.at);
    open = !endsSentence(zone.notes.at(-1) as Line);
  }
  if (notes.length === 0) return { pageIndex, regions, notes: [], continuesNote: false };
  return {
    pageIndex,
    regions: regions.flatMap((r, i) => {
      const at = cut.get(i);
      if (at === undefined) return [r];
      return at > 0 ? [{ ...r, lines: r.lines.slice(0, at) }] : [];
    }),
    notes,
    continuesNote,
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
};

/**
 * W-642: the zone's type (the median of its lines' sizes) is smaller than the page's other text
 * (the median over the other regions' lines and the lines above the zone in its own), by more
 * than `SAME_SIZE_TOL`. A page with no other text passes.
 */
function smallerThanPage(zone: Line[], regions: Region[], ri: number, above: Line[]): boolean {
  const rest = [...regions.flatMap((r, i) => (i === ri ? [] : r.lines)), ...above];
  if (!rest.length || !zone.length) return true;
  const page = median(rest.map((l) => l.size));
  return median(zone.map((l) => l.size)) < page * (1 - SAME_SIZE_TOL);
}

/** W-33 in one region: the index of the zone's first line, or nothing. */
function zoneIn(
  regions: Region[],
  ri: number,
  stats: BookStats,
  images: RawImage[],
  previousNoteOpen: boolean,
): { at: number; notes: Line[]; continues: boolean } | undefined {
  const region = regions[ri];
  if (!region) return undefined;
  const lines = region.lines;
  const small = (l: Line) => isSmallType(l.size, stats);
  // The run of small bottom lines.
  let top = lines.length;
  while (top > 0 && small(lines[top - 1] as Line)) top--;
  if (top === lines.length) return undefined;
  // Our reading of W-33 on multi-column pages: S6 may give a full-width foot zone a band of its
  // own. Its "body above" is then the lowest line of the regions above it.
  const aboveRegion = regions
    .filter((r, i) => i !== ri && r.box.y + r.box.height <= region.box.y + 1)
    .flatMap((r) => r.lines)
    .sort((a, b) => b.box.y + b.box.height - (a.box.y + a.box.height))[0];
  if (top === 0 && !aboveRegion) return undefined;
  const rules = images.filter((im) => im.box.width >= RULE_ASPECT * im.box.height);
  // The largest qualifying zone: the topmost small line that is separated from the line above
  // and starts with a marker (or continues the previous page's note at the zone's top).
  for (let k = top; k < lines.length; k++) {
    const line = lines[k] as Line;
    const above = (k > 0 ? lines[k - 1] : aboveRegion) as Line;
    const gap = line.box.y - (above.box.y + above.box.height);
    const ruled = rules.some(
      (im) => im.box.y >= above.box.y + above.box.height - 1 && im.box.y <= line.box.y + 1,
    );
    // (Changed in integration) W-33: a baseline step of NOTE_STEP_LP × LP also separates the
    // zone; a raised marker otherwise eats the white space and the extractor reports no rules.
    const step = line.baseline - above.baseline;
    if (gap < NOTE_GAP_LP * stats.linePitch && step < NOTE_STEP_LP * stats.linePitch && !ruled)
      continue;
    const continues = k === top && !startsWithNoteMarker(line) && previousNoteOpen;
    if (!startsWithNoteMarker(line) && !continues) continue;
    // W-642: a note running over from the last page is set smaller than the page's other text.
    if (continues && !smallerThanPage(lines.slice(k), regions, ri, lines.slice(0, k))) continue;
    return { at: k, notes: lines.slice(k), continues };
  }
  return undefined;
}
