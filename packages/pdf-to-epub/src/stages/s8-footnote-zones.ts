// S8 Footnote zones (W-33, with W-74): split each page's body lines from the small-print notes
// at its foot. The notes are kept as raw lines in reading order; S15 splits and links them.

import { NOTE_GAP_LP, NOTE_STEP_LP, RULE_ASPECT, SAME_SIZE_TOL } from "../constants.ts";
import type { BookStats, Line, PageLayout, PageZones, RawImage, Region } from "../types.ts";
import { isSmallType } from "./s7-statistics.ts";
import { endsSentence } from "./s9-paragraphs.ts";
import { REFERENCE_HEADING } from "./s16-references.ts";

/**
 * W-1210: the book's note size counts only when this many pages show it: a run at a page's foot,
 * smaller than the text above it, that opens with a marker the text above raises as a reference.
 * One or two such feet may be a table or a list that happens to match; three pages make a
 * convention of the book's.
 */
const NOTE_SIZE_MIN_PAGES = 3;

export interface NoteZoneContext {
  /** W-74: the previous page's last note did not end a sentence (see `noteOpen`). */
  previousNoteOpen?: boolean;
  /** W-1210: the previous page has a note zone. */
  previousHadNotes?: boolean;
  /** W-1210: the book's note size (`bookNoteSize`). */
  noteSize?: number;
  /** The page's images, for a thin rule above the zone (W-33, W-79). */
  images?: RawImage[];
}

/**
 * W-1210: the size a line's text is set in: the size carrying most of its characters outside
 * raised and lowered runs (a note's marker is often a run of its own at a smaller size).
 */
export function textSize(line: Line): number {
  const chars = new Map<number, number>();
  for (const r of line.runs) {
    if (r.script) continue;
    const n = r.text.replace(/\s/g, "").length;
    if (n) chars.set(r.size, (chars.get(r.size) ?? 0) + n);
  }
  let best = line.size;
  let most = 0;
  for (const [s, n] of chars)
    if (n > most) {
      best = s;
      most = n;
    }
  return best;
}

/** W-1210: the marker a note line opens with ("12", "*"), when it has one (W-33). */
function markerText(line: Line): string | undefined {
  if (!startsWithNoteMarker(line)) return undefined;
  return /^(\p{Nd}+|[*†‡§¶‖]+)/u.exec(line.text.trimStart())?.[1];
}

/** W-1210: the references the given lines raise: superscript numbers and note symbols. */
function raisedReferences(lines: Line[]): Set<string> {
  const refs = new Set<string>();
  for (const l of lines)
    for (const r of l.runs) {
      if (r.script !== "sup") continue;
      // A run may hold two references or a reference and a comma ("3,4").
      for (const t of r.text.split(/[\s,;–-]+/)) if (/^(\p{Nd}+|[*†‡§¶‖]+)$/u.test(t)) refs.add(t);
    }
  return refs;
}

const sameSize = (a: number, b: number) => Math.abs(a - b) <= SAME_SIZE_TOL * Math.max(a, b);

/**
 * W-1210: where a region's foot shows a note at size `size` or (with no size) at any one size:
 * the index of the first line that opens with a marker the page's text above raises as a
 * reference, when that line and every line below it are set in one size smaller than the line
 * above it. Lines above the marker line at the same size are left to the caller.
 */
function referencedFoot(
  regions: Region[],
  ri: number,
  size?: number,
): { first: number; top: number; size: number } | undefined {
  const lines = regions[ri]?.lines ?? [];
  const n = lines.length;
  if (n < 2) return undefined;
  const last = textSize(lines[n - 1] as Line);
  const noteSize = size ?? last;
  // W-1210: the final bullet of a footnote may switch back to body
  // type. Require a colon in note type and an indented bullet in note type.
  const tail = lines[n - 1] as Line;
  const lead = lines[n - 2] as Line;
  const bullet = tail.runs[0];
  const listed =
    size !== undefined &&
    bullet &&
    /^[-–•]$/u.test(bullet.text.trim()) &&
    tail.box.x > lead.box.x &&
    /:$/u.test(lead.text.trim()) &&
    sameSize(bullet.size, size) &&
    sameSize(textSize(lead), size);
  if (!listed && !sameSize(last, noteSize)) return undefined;
  // The run of bottom lines at the note size.
  let top = listed ? n - 1 : n;
  while (top > 0 && sameSize(textSize(lines[top - 1] as Line), noteSize)) top--;
  if (top === 0) return undefined;
  // The step down in size from the text above is the zone's separation.
  if (textSize(lines[top - 1] as Line) <= noteSize * (1 + SAME_SIZE_TOL)) return undefined;
  // Quick out: no line at the foot opens with a marker.
  const marks = lines.slice(top).map(markerText);
  if (marks.every((m) => m === undefined)) return undefined;
  const others = regions.flatMap((r, i) => (i === ri ? [] : r.lines));
  const refs = raisedReferences([...others, ...lines.slice(0, top)]);
  for (let k = top; k < n; k++) {
    const m = marks[k - top];
    if (m !== undefined && refs.has(m)) return { first: k, top, size: noteSize };
    for (const r of raisedReferences([lines[k] as Line])) refs.add(r);
  }
  return undefined;
}

/**
 * W-1210: the book's note size: the size of the referenced feet (`referencedFoot`) on the most
 * pages, when at least NOTE_SIZE_MIN_PAGES pages show it. It is measured against the text above
 * each foot, not against the body size, so a book whose notes outweigh its text has one too.
 */
export function bookNoteSize(layouts: PageLayout[]): number | undefined {
  const pages = new Map<number, number>();
  for (const layout of layouts) {
    const sizes = new Set<number>();
    for (const ri of footRegions(layout.regions)) {
      const foot = referencedFoot(layout.regions, ri);
      if (foot) sizes.add(Math.round(foot.size * 4) / 4);
    }
    for (const s of sizes) pages.set(s, (pages.get(s) ?? 0) + 1);
  }
  let best: number | undefined;
  let most = 0;
  for (const [s, n] of pages)
    if (n > most || (n === most && best !== undefined && s < best)) {
      best = s;
      most = n;
    }
  return most >= NOTE_SIZE_MIN_PAGES ? best : undefined;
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

/**
 * W-33 (changed with W-2088): the plain number that a line opens with, as an entry of a reference
 * list does. A small numbered list under the heading "References" at the foot of a column is no
 * note zone, nor is the foot of the next column when it counts on from there.
 */
function entryNumber(line: Line): number | undefined {
  if (line.runs.find((r) => r.text.trim())?.script) return undefined;
  const number = /^(\d{1,3})[.)]\s/u.exec(line.text.trimStart())?.[1];
  return number ? Number(number) : undefined;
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
  let entry = 0;
  for (const ri of footRegions(regions)) {
    const zone =
      zoneIn(regions, ri, stats, ctx.images ?? [], open) ??
      closeZone(regions, ri, ctx, notes.length === 0 && ctx.previousHadNotes === true);
    if (!zone) continue;
    const first = entryNumber(zone.notes[0] as Line);
    const above = regions[ri]?.lines[zone.at - 1];
    if (first === entry + 1 && (entry > 0 || REFERENCE_HEADING.test(above?.text.trim() ?? ""))) {
      for (const l of zone.notes) if (entryNumber(l) === entry + 1) entry++;
      continue;
    }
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

/**
 * W-1210 in one region, when W-33 found no zone there: notes set close under the text (no gap,
 * baseline step or rule apart from it) are still a zone when they are set in the book's note size,
 * smaller than the line above them, and open with a marker the page's text raises as a
 * reference. Lines at the note size above that first marker continue the previous page's last
 * note when that page has notes (whether or not it seemed to end a sentence); else they stay text
 * and the zone starts at the marker only if nothing at the note size sits above it.
 */
function closeZone(
  regions: Region[],
  ri: number,
  ctx: NoteZoneContext,
  mayContinue: boolean,
): { at: number; notes: Line[]; continues: boolean } | undefined {
  if (ctx.noteSize === undefined) return undefined;
  const foot = referencedFoot(regions, ri, ctx.noteSize);
  if (!foot) return undefined;
  const lines = regions[ri]?.lines ?? [];
  if (foot.first === foot.top)
    return { at: foot.top, notes: lines.slice(foot.top), continues: false };
  if (!mayContinue) return undefined;
  // W-642: a running-over note is set smaller than the page's other text.
  const above = lines.slice(0, foot.top);
  if (!smallerThanPage(lines.slice(foot.top), regions, ri, above)) return undefined;
  return { at: foot.top, notes: lines.slice(foot.top), continues: true };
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
