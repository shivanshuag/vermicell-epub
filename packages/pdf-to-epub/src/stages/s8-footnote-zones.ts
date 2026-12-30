// S8 Footnote zones (W-33, with W-74): split each page's body lines from the small-print notes
// at its foot. The notes are kept as raw lines in reading order; S15 splits and links them.

import { NOTE_GAP_LP, NOTE_STEP_LP, RULE_ASPECT, SAME_SIZE_TOL } from "../constants.ts";
import type { BookStats, Line, PageLayout, PageZones, RawImage, Region } from "../types.ts";
import { lineText } from "./s2-characters.ts";
import { leftToRightRuns } from "./s3-lines.ts";
import { isSmallType } from "./s7-statistics.ts";
import { endsSentence } from "./s9-paragraphs.ts";
import { digitValue } from "./s15-footnotes.ts";
import { REFERENCE_HEADING, REFERENCE_HEADING_ANY } from "./s16-references.ts";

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
  /** W-1840: the lines of the page's captions (W-81). */
  captions?: ReadonlySet<Line>;
  /** The page's images, for a thin rule above the zone (W-33, W-79). */
  images?: RawImage[];
  /** W-2260: the text of the page before, without its notes. */
  previousText?: Line[];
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
  // W-2084: "1 880 000" at the foot of a table is an amount, no note 1.
  if (/^\p{Nd}{1,3}(?:\s\p{Nd}{3})+(?:\s[\p{Nd}.,%–-]+)*$/u.test(t.trimEnd()) && !evenSteps(t))
    return false;
  // W-2321: nor is an amount with its unit ("3.200m: …", "2.5% of …") a note 3 or 2.
  if (/^\p{Nd}{1,3}\.\p{Nd}+(?:\p{Ll}{1,2}\b|%)/u.test(t)) return false;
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

/** W-2260: the lines of an entry that are read for its year. */
const ENTRY_LINES = 6;
/** W-2260: a year, and what a source has besides: a page range, an address, a volume. */
const YEAR = /(?<!\p{Nd})(?:1[5-9]|20)\d\d(?!\p{Nd})/u;
const SOURCE =
  /\d\s?[-–]\s?\d|https?:|\bdoi\b|\bet al\b|\bpp?\.\s?\d|\d\s?\(\d+\)|\bvol\.|\d\s?:\s?e?\d/iu;

/**
 * W-2260: the numbered entries of these lines, when they count up and most name a year and a
 * source: the number of the first and of the last. A line that opens with another number goes
 * on with the entry above it.
 */
function sourcedEntries(lines: Line[]): { first: number; last: number } | undefined {
  const texts: string[] = [];
  let first: number | undefined;
  for (const l of lines) {
    const n = noteNumber(l);
    if (n !== undefined && (first === undefined || n === first + texts.length)) {
      first ??= n;
      texts.push(l.text);
    } else if (texts.length) texts.push(`${texts.pop()} ${l.text}`);
  }
  const sourced = texts.filter((t) => YEAR.test(t) && SOURCE.test(t)).length;
  if (first === undefined || sourced * 2 <= texts.length) return undefined;
  return { first, last: first + texts.length - 1 };
}

/**
 * W-2260: a zone's lines are part of a list of references, not notes: they are numbered entries,
 * the page's text raises few of their numbers, and the list shows outside the zone. Its number
 * before stands in the text read before (this page's or the last one's); or it starts at 1 under
 * the list's heading, or with three entries or more that the text after the zone counts on from.
 */
function isReferenceList(notes: Line[], before: Line[], after: Line[], page: Line[]): boolean {
  const top = notes[0] as Line;
  if (noteNumber(top) === undefined) return false;
  const entries = sourcedEntries(notes);
  if (!entries) return false;
  const { first, last } = entries;
  const heading = (l?: Line) => l !== undefined && REFERENCE_HEADING_ANY.test(l.text.trim());
  if (first === 1 && (heading(top) || heading(before.at(-1)))) return true;
  const refs = raisedReferences(page);
  let raised = 0;
  for (let n = first; n <= last; n++) if (refs.has(String(n))) raised++;
  if (raised * 2 >= last - first + 1) return false;
  // One entry may be a book, with a year and no pages. A list has one size: "2.2.3 Title" is no entry.
  const size = textSize(top);
  const goesOn = (lines: Line[], n: number) => {
    const at = lines.findLastIndex((l) => noteNumber(l) === n && sameSize(textSize(l), size));
    return at >= 0 && lines.slice(at, at + ENTRY_LINES).some((l) => YEAR.test(l.text));
  };
  if (first > 1) return goesOn(before, first - 1);
  if (before.some(heading)) return true;
  return last >= 3 && goesOn(after, last + 1);
}

/** The number a note line opens with, or undefined for another mark or none. */
function noteNumber(line: Line): number | undefined {
  const m = markerText(line);
  return m && /^\p{Nd}+$/u.test(m) ? digitValue(m) : undefined;
}

/**
 * W-1840: a page's notes that S6 cut into bands (short notes under each column, then one as wide
 * as the page, then a short one again): the last band with a note zone of its own (W-33) and the
 * regions below it, when each is wholly in small type and opens with the number that comes after
 * the last note's above it. A table or a caption under the notes, or a mark that is no number,
 * leaves the page as it was.
 */
function splitFoot(regions: Region[], stats: BookStats, ctx: NoteZoneContext) {
  // (0 for a page without regions)
  const last = Math.max(0, ...regions.map((r) => r.band));
  const inBand = (band: number) => regions.flatMap((r, i) => (r.band === band ? [i] : []));
  const smallOnly = (i: number) =>
    regions[i]?.lines.length !== 0 && regions[i]?.lines.every((l) => isSmallType(l.size, stats));
  let band = last;
  while (band > 0 && inBand(band).every(smallOnly)) band--;
  if (last === band) return undefined;
  // W-2178: a single trailing band can be the unmarked wrap of a note above it.
  const oneTrailingBand = last - band === 1;
  const notes: Line[] = [];
  const cut = new Map<number, number>();
  let continues = false;
  let open = ctx.previousNoteOpen === true;
  for (const ri of inBand(band)) {
    const zone = zoneIn(regions, ri, stats, ctx, open);
    if (!zone) continue;
    if (notes.length === 0) continues = zone.continues;
    notes.push(...zone.notes);
    cut.set(ri, zone.at);
    open = !endsSentence(zone.notes.at(-1) as Line);
  }
  let number = notes.map(noteNumber).findLast((n) => n !== undefined);
  const page = regions.flatMap((r) => r.lines);
  for (let b = band + 1; b <= last; b++)
    for (const ri of inBand(b)) {
      const lines = regions[ri]?.lines ?? [];
      const next =
        !oneTrailingBand && number !== undefined && noteNumber(lines[0] as Line) === number + 1;
      if (!next && !wraps(notes, lines[0] as Line, page)) return undefined;
      number = lines.map(noteNumber).findLast((n) => n !== undefined) ?? number;
      notes.push(...lines);
      cut.set(ri, 0);
    }
  return { notes, cut, continues };
}

/**
 * W-2178: the last note's sentence goes on in `line`, which has no mark: it is set right under it in
 * the same size, and the line above is full (`page`, the page's lines).
 */
function wraps(notes: Line[], line: Line, page: Line[]): boolean {
  const above = notes.at(-1);
  if (!above || endsSentence(above)) return false;
  // An author's initial ("A. Editor") is no mark.
  if (startsWithNoteMarker(line) && !/^\p{Lu}\.\s/u.test(line.text)) return false;
  const step = line.baseline - above.baseline;
  if (!sameSize(above.size, line.size) || step < 0.5 * line.size || step > 1.5 * line.size)
    return false;
  const right = (l: Line) => l.box.x + l.box.width;
  const over = page.filter((l) => l.box.x < right(above) && right(l) > above.box.x);
  const spare =
    above.dir === "rtl"
      ? above.box.x - Math.min(...over.map((l) => l.box.x))
      : Math.max(...over.map(right)) - right(above);
  return spare <= 2 * line.size;
}

const RTL_LETTER =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/**
 * W-1840: a note of a right-to-left page with more Latin letters than its own (a web address) was
 * read from the left (W-13), which leaves its raised number at its end. It is read from the right.
 * W-2179: so is one whose number is only smaller than the right-to-left word beside it, not raised.
 */
function readFromMark(line: Line): Line {
  const mark = line.runs.at(-1);
  const beside = line.runs.at(-2);
  if (line.dir !== "ltr" || !beside || !mark) return line;
  if (!/^\p{Nd}{1,4}$/u.test(mark.text.trim())) return line;
  const small = RTL_LETTER.test(beside.text) && mark.size < 0.8 * beside.size;
  if (mark.script !== "sup" && !small) return line;
  if (!RTL_LETTER.test(line.text)) return line;
  // The space before a run stands after it from the other side.
  const back = line.runs
    .map((run, i) => ({ ...run, gapBefore: line.runs[i + 1]?.gapBefore ?? "none" }))
    .reverse();
  const first = { ...(back[0] as Line["runs"][number]), script: "sup" as const };
  const runs = [first, ...leftToRightRuns(back.slice(1))];
  return { ...line, runs, text: lineText(runs), dir: "rtl" };
}

function rightToLeftFeet(regions: Region[], stats: BookStats): Region[] {
  const lines = regions.flatMap((r) => r.lines);
  if (2 * lines.filter((l) => l.dir === "rtl").length <= lines.length) return regions;
  return regions.map((r) => ({
    ...r,
    lines: r.lines.map((l) => (isSmallType(l.size, stats) ? readFromMark(l) : l)),
  }));
}

/** W-2084: three numbers or more in even steps ("160 180 200"): the scale of a chart, no amount. */
function evenSteps(text: string): boolean {
  const n = text.trim().split(/\s+/).map(Number);
  const step = (n[1] as number) - (n[0] as number);
  return n.length > 2 && n.every((v, i) => i === 0 || v - (n[i - 1] as number) === step);
}

/** W-2084: only numbers and measures, one with its unit at least ("15", "±0.00m"): a plan's labels. */
function measures(lines: Line[]): boolean {
  const words = lines.flatMap((l) => l.text.trim().split(/\s+/));
  return (
    words.every((w) => /^[±+−–-]?\p{Nd}[\p{Nd}.,]*\p{Ll}{0,2}$/u.test(w)) &&
    words.some((w) => /\p{Nd}\p{Ll}{1,2}$/u.test(w))
  );
}

/**
 * W-2260: a list under one column's text goes on under the text of the next one: the line there it
 * goes on at, when that region opens in larger type. Read in place, it would stand inside the text.
 */
function goesOnUnderText(list: Line[], next: Region | undefined): number | undefined {
  const last = sourcedEntries(list)?.last;
  const top = next?.lines[0];
  if (last === undefined || !next || !top) return undefined;
  if (textSize(list[0] as Line) >= textSize(top) * (1 - SAME_SIZE_TOL)) return undefined;
  const at = next.lines.findLastIndex((l) => noteNumber(l) === last + 1);
  if (at <= 0) return undefined;
  // The end of the list's last entry stands above the next one, in the list's type.
  const size = textSize(list[0] as Line);
  let rest = at;
  while (rest > 0 && sameSize(textSize(next.lines[rest - 1] as Line), size)) rest--;
  return rest > 0 && /^\p{Ll}/u.test(next.lines[rest]?.text.trim() ?? "") ? rest : at;
}

/**
 * S8 for one page. Regions are in reading order (S6); stats come from S7. The page's foot line
 * (W-1768) is no note, though a folio ("18 > 19") opens as one does and stands apart in small
 * type: with no stop at its end, the next page's captions ran on in it. The notes are looked for
 * without it.
 */
export function findNoteZone(
  pageIndex: number,
  pageRegions: Region[],
  stats: BookStats,
  ctx: NoteZoneContext = {},
): PageZones {
  const isFoot = (r: Region) => r.lines.length > 0 && r.lines.every((l) => l.pageFoot);
  const feet = pageRegions.filter(isFoot);
  if (!feet.length) return noteZone(pageIndex, pageRegions, stats, ctx);
  const rest = pageRegions.filter((r) => !isFoot(r));
  const zones = noteZone(pageIndex, rest, stats, ctx);
  return { ...zones, regions: [...zones.regions, ...feet] };
}

function noteZone(
  pageIndex: number,
  pageRegions: Region[],
  stats: BookStats,
  ctx: NoteZoneContext,
): PageZones {
  const regions = rightToLeftFeet(pageRegions, stats);
  const notes: Line[] = [];
  let continuesNote = false;
  let open = ctx.previousNoteOpen === true;
  const cut = new Map<number, number>();
  let entry = 0;
  let noteTop = Number.NEGATIVE_INFINITY;
  let references = false;
  const under = new Map<number, { from: number; at: number }>();
  const listed: Line[] = [];
  for (const ri of footRegions(regions)) {
    // W-33 (changed with W-2130): a note goes on in a column beside it or below it, never in text
    // that ends above the note's own first line (the labels of a chart over its source line).
    const box = regions[ri]?.box;
    const reached = !!box && box.y + box.height > noteTop;
    const zone =
      zoneIn(regions, ri, stats, ctx, open && reached) ??
      closeZone(regions, ri, ctx, notes.length === 0 && ctx.previousHadNotes === true);
    if (!zone) continue;
    const first = entryNumber(zone.notes[0] as Line);
    const lineAbove = regions[ri]?.lines[zone.at - 1];
    if (
      first === entry + 1 &&
      (entry > 0 || REFERENCE_HEADING.test(lineAbove?.text.trim() ?? ""))
    ) {
      for (const l of zone.notes) if (entryNumber(l) === entry + 1) entry++;
      continue;
    }
    const own = regions[ri]?.lines ?? [];
    // (without the notes already found)
    const above = regions.slice(0, ri).flatMap((r, i) => r.lines.slice(0, cut.get(i)));
    const before = [...above, ...own.slice(0, zone.at)];
    const after = regions.slice(ri + 1).flatMap((r) => r.lines);
    const page = [...before, ...after];
    if (isReferenceList(zone.notes, [...(ctx.previousText ?? []), ...before], after, page)) {
      references = true;
      const at = goesOnUnderText(zone.notes, regions[ri + 1]);
      if (at !== undefined) under.set(ri, { from: zone.at, at });
      listed.push(...zone.notes);
      continue;
    }
    if (notes.length === 0) continuesNote = zone.continues;
    notes.push(...zone.notes);
    cut.set(ri, zone.at);
    open = !endsSentence(zone.notes.at(-1) as Line);
    noteTop = (zone.notes[0] as Line).box.y;
  }
  // W-1840: a foot cut into bands is read whole, or as before.
  const split = entry || references ? undefined : splitFoot(regions, stats, ctx);
  if (split) {
    notes.splice(0, notes.length, ...split.notes);
    continuesNote = split.continues;
    cut.clear();
    for (const [ri, at] of split.cut) cut.set(ri, at);
  }
  if (notes.length === 0 || measures(notes)) {
    if (!under.size) return { pageIndex, regions, notes: [], continuesNote: false, listed };
    notes.length = 0;
    continuesNote = false;
    cut.clear();
  }
  return {
    pageIndex,
    regions: regions.flatMap((r, i) => {
      const at = cut.get(i) ?? under.get(i)?.from ?? r.lines.length;
      const list = under.get(i - 1);
      const part = (of: Region, from: number, to?: number) => ({
        ...of,
        lines: of.lines.slice(from, to),
      });
      if (!list) return at === r.lines.length ? [r] : at > 0 ? [part(r, 0, at)] : [];
      return [
        part(r, 0, Math.min(list.at, at)),
        part(regions[i - 1] as Region, list.from),
        part(r, list.at, at),
      ].filter((p) => p.lines.length > 0);
    }),
    notes,
    continuesNote,
    listed,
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

/**
 * W-1895: the line that starts the notes when line k opens a list above them, or -1: further down
 * a line in smaller type opens with the same number. A page's notes are set in one size and count
 * once; a list in type a little smaller than the body's, with the notes under it, passed for notes
 * and moved to the end of its section.
 */
function restartsBelow(lines: Line[], k: number): number {
  const first = lines[k] as Line;
  const marker = markerText(first);
  // Symbols are repeated by a list of notes; they do not count.
  if (!marker || !/^\p{Nd}/u.test(marker)) return -1;
  const size = textSize(first) * (1 - SAME_SIZE_TOL);
  // All below is in the smaller type; a scan's sizes vary from one line to the next.
  let from = lines.length;
  while (from > k + 1 && textSize(lines[from - 1] as Line) < size) from--;
  return lines.findIndex((l, i) => i >= from && markerText(l) === marker);
}

/** W-33 in one region: the index of the zone's first line, or nothing. */
function zoneIn(
  regions: Region[],
  ri: number,
  stats: BookStats,
  ctx: NoteZoneContext,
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
  const rules = (ctx.images ?? []).filter((im) => im.box.width >= RULE_ASPECT * im.box.height);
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
    // W-1840: a caption set in small type runs no note on, whatever the note before it ends with.
    const continues =
      k === top && !startsWithNoteMarker(line) && previousNoteOpen && !ctx.captions?.has(line);
    if (!startsWithNoteMarker(line) && !continues) continue;
    // W-642: a note running over from the last page is set smaller than the page's other text.
    if (continues && !smallerThanPage(lines.slice(k), regions, ri, lines.slice(0, k))) continue;
    // W-1895: a numbered list above the page's notes, which start again below it.
    const restart = continues ? -1 : restartsBelow(lines, k);
    if (restart > 0) {
      k = restart - 1;
      continue;
    }
    // W-2084: nor in larger type than every note under it: that is a table's title or source line.
    const sizes = continues
      ? lines.filter((l, i) => i > k && startsWithNoteMarker(l)).map(textSize)
      : [];
    if (sizes.length > 0 && Math.max(...sizes) < textSize(line) * (1 - SAME_SIZE_TOL)) continue;
    return { at: k, notes: lines.slice(k), continues };
  }
  return undefined;
}
