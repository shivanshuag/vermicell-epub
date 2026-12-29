// S15 Footnote linking (W-71…W-76), whole book. Takes the body block stream (after S12/S13)
// and the raw note-zone lines S8 removed from each page, splits the zones into notes, finds each
// note's reference marker in the same page's body, and links them as pop-up footnotes.
//
// Notes come out as `note` blocks placed right after the block holding their reference; S18
// moves them to the end of the chapter file (W-75, W-86). If too few notes find a reference, the
// zones were probably not notes (W-73), and their text goes back as small paragraphs.

import { FRONT_MATTER_PAGES, LINK_RECT_OVERLAP, NOTE_MATCH_MIN } from "../constants.ts";
import type { Block, Box, Inline, Line, NoteBlock, ParagraphBlock, PdfLink } from "../types.ts";
import { lineText } from "./s2-characters.ts";
import { cutsPictureMark } from "./s3-inline-pictures.ts";
import { REFERENCE_HEADING_ANY } from "./s16-references.ts";
import { isByline } from "./s16-title.ts";
import { blockPages, blockText, inlineLists, inlineText, linesToInlines } from "./s18-inlines.ts";

/** W-668: fewest lines off the margin, and their share, for a zone's hanging edge. */
const HANG_MIN_LINES = 2;
const HANG_SHARE = 0.6;
/** W-668: fewest zones with a hanging edge of their own for the book's edge to stand. */
const HANG_MIN_ZONES = 3;

/** The lines S8 took from one page's foot (W-33), in reading order. */
export interface NoteZone {
  pageIndex: number;
  lines: Line[];
  /** S8 found the zone's top continues the previous page's last note (W-74, W-1210). */
  continues?: boolean;
}

export interface FootnoteInput {
  /** The body block stream; paragraphs that run over a page carry `page` inlines (W-48). */
  blocks: Block[];
  zones: NoteZone[];
  /** Each page's PDF links and body lines, so marker → note links pair first (W-72, W-103). */
  pages?: Array<{
    index: number;
    links: PdfLink[];
    lines: Line[];
    /** The lines inside the page's tables and pictures (W-2091). */
    floatLines?: Line[];
  }>;
  /** The first note number for `fn-k` ids (W-75). */
  firstNote?: number;
}

export interface FootnoteResult {
  blocks: Block[];
  /** Notes found in the zones (continuations of a previous page's note are not counted). */
  found: number;
  linked: number;
  /** W-73: at least NOTE_MATCH_MIN of the notes found a reference. */
  trusted: boolean;
  /** PDF links used as note pairs or note back links; W-103 must not place them again. */
  usedLinks: Set<PdfLink>;
  warnings: string[];
}

/** A note as split from its zone (W-71), possibly continued from the next page (W-74). */
interface RawNote {
  pageIndex: number;
  /** Empty for zone text with no marker that continues nothing. */
  marker: string;
  /** W-1904: the marker with its own stop ("12."), for a note put back in the text. */
  printed?: string;
  paragraphs: Line[][];
  /** Runs to skip on the first line: a superscript marker run. */
  skipRuns: number;
  /** A text prefix to strip from the first line: a plain marker such as "1." or "*". */
  stripPrefix?: RegExp;
  /** A PDF link points from a body marker to this note. */
  linked?: boolean;
}

const SYMBOLS = "*†‡§¶‖";

/** The value of a number written in any script's decimal digits ("१२" → 12). */
export function digitValue(text: string): number {
  let v = 0;
  for (const c of text) {
    const cp = c.codePointAt(0) as number;
    let zero = cp;
    while (zero > cp - 9 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;
    v = v * 10 + (cp - zero);
  }
  return v;
}
// (Changed in language round) note numbers in any script's digits: १, ٣ as well as 1.
// W-666 (WP-AG): law books and theses number their notes through the whole book, past 999.
// (Changed in WP-AT) a raised marker may have any number of digits: being raised sets it apart.
// A plain number at a line's start stays at three (a year opens many a note's second line).
const SUP_MARKER_TOKEN = /^(?:\p{Nd}+|[*†‡§¶‖]{1,3}|[a-z])$/u;

/** W-71: a note marker at the start of a line — superscript, or followed by ".", ")" or a space. */
function lineMarker(
  line: Line,
): Pick<RawNote, "marker" | "printed" | "skipRuns" | "stripPrefix"> | undefined {
  const first = line.runs[0];
  if (!first) return undefined;
  if (first.script === "sup") {
    const token = first.text.trim().replace(/[.)]$/, "");
    if (SUP_MARKER_TOKEN.test(token)) return { marker: token, skipRuns: 1 };
  }
  // W-71: a decimal or version at the start of a wrapped line is not a note number.
  if (/^\s*\p{Nd}+\.\p{Nd}/u.test(line.text)) return undefined;
  const m = /^\s*(\p{Nd}{1,3}|[*†‡§¶‖]{1,3}|[a-z])([.)]\s*|\s+)/u.exec(line.text);
  if (!m?.[1]) return undefined;
  // A bare letter must be followed by "." or ")", not just a space ("a man…").
  if (/^[a-z]$/.test(m[1]) && !/[.)]/.test(m[2] ?? "")) return undefined;
  const symbol = SYMBOLS.includes(m[1][0] ?? "");
  // A symbol may be glued to the text ("*It is…"); numbers need their separator.
  return {
    marker: m[1],
    printed: `${m[1]}${(m[2] ?? "").trim()}`,
    skipRuns: 0,
    stripPrefix: new RegExp(`^\\s*${escapeRegExp(m[1])}${symbol ? "" : "[.)]?"}\\s*`),
  };
}

/** W-2179: a word of one right-to-left letter, which is written onto the number after it. */
const JOINED_WORD =
  /(?<![\p{L}\p{M}\p{N}])[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]$/u;

const endsSentence = (text: string) => /[.!?…][”’"')\]]*\s*$/.test(text);

/**
 * W-668: the hanging edge of a note zone, where the lines after a marker line start when the notes
 * hang their text past the marker ("1110 Chiti, … / ····2005, 54 …"): most of the zone's lines
 * without a marker that are not at the margin start there, and they are most of those lines.
 */
export function hangingEdge(
  lines: Line[],
  left: number,
  tol: number,
  startOf: (l: Line) => number = (l) => l.box.x,
): number | undefined {
  const rest = lines.filter((l, i) => i > 0 && !lineMarker(l));
  const off = rest.filter((l) => startOf(l) > left + tol).map(startOf);
  if (off.length < HANG_MIN_LINES || off.length < HANG_SHARE * rest.length) return undefined;
  const edge = median(off);
  const at = off.filter((x) => Math.abs(x - edge) <= tol).length;
  return at >= HANG_SHARE * off.length ? edge : undefined;
}

/** W-2179: most of the lines, or of the notes whatever script their sources are in, open right. */
function openFromRight(lines: Line[]): boolean {
  const mostly = (some: Line[]) => some.filter((l) => l.dir === "rtl").length * 2 > some.length;
  return mostly(lines) || mostly(lines.filter((l) => lineMarker(l)));
}

/**
 * W-2179: among right-to-left notes, does `line`, written from the left, start a paragraph? The
 * line above it, of such a source too, stopped though the first word of this one had room there.
 */
function hadRoomAbove(line: Line, above: Line, width: number, em: number): boolean {
  if (line.dir !== "ltr" || above.dir !== "ltr") return false;
  const text = line.text.trim();
  const word = (line.box.width * (text.split(/\s/u)[0] ?? "").length) / Math.max(1, text.length);
  return width - above.box.width > word + 2 * em;
}

/**
 * W-1918: where a note line starts, measured from the left. The notes of a right-to-left page start
 * at the right, so their lines are measured from there, mirrored; one in another script there may
 * start at either edge.
 */
function lineStarts(lines: Line[]): (l: Line) => number {
  if (!openFromRight(lines)) return (l) => l.box.x;
  const left = Math.min(...lines.map((l) => l.box.x));
  const edge = Math.max(...lines.map((l) => l.box.x + l.box.width));
  return (l) => {
    const fromRight = edge - (l.box.x + l.box.width);
    return l.dir === "rtl" ? fromRight : Math.min(fromRight, l.box.x - left);
  };
}

/**
 * W-1845: line `i` of a zone is a number alone on its row that wrapped from the note above
 * ("… London, 2019, p." / "157."), not a marker: the line above had no room for it, a new note or
 * the zone's end follows it, and it is not the number that comes after the note's own.
 */
function wrappedNumber(
  lines: Line[],
  i: number,
  note: RawNote,
  startOf: (l: Line) => number,
): boolean {
  const line = lines[i] as Line;
  const above = lines[i - 1];
  const next = lines[i + 1];
  const m = /^\s*(\p{Nd}{1,3})\s?[.)]?\s*$/u.exec(line.text);
  if (!m?.[1] || !above || line.runs[0]?.script === "sup") return false;
  if (!/^\p{Nd}+$/u.test(note.marker) || digitValue(m[1]) === digitValue(note.marker) + 1)
    return false;
  if (lines.some((l) => l !== line && l.row === line.row) || (next && !lineMarker(next)))
    return false;
  // The column's measure, from the zone's lines that lie over this one.
  const right = (l: Line) => l.box.x + l.box.width;
  const end = (l: Line) => startOf(l) + l.box.width;
  const edge = Math.max(
    ...lines.filter((l) => l.box.x <= right(line) && right(l) > line.box.x).map(end),
  );
  return line.box.y > above.box.y && end(above) + line.box.width > edge - line.size;
}

/**
 * W-2114: a zone can run over two columns. The next number, raised, to the right of all of the
 * note before it opens a note at the head of the next column.
 */
function inNextColumn(line: Line, note: RawNote): boolean {
  const mark = line.runs[0]?.script === "sup" ? lineMarker(line)?.marker : undefined;
  if (!mark || !/^\p{Nd}+$/u.test(mark) || !/^\p{Nd}+$/u.test(note.marker)) return false;
  return (
    digitValue(mark) === digitValue(note.marker) + 1 &&
    note.paragraphs.flat().every((l) => l.box.x + l.box.width < line.box.x)
  );
}

/**
 * W-2177: does line `i` open with a number that is no note's ("… accessed" / "10 July 2023." / "9 …")?
 * The note above, on this page or the one before, is open, and its next number comes further down
 * or among the notes of the next page (`overleaf`).
 */
function goesOnWithNumber(
  lines: Line[],
  i: number,
  above: RawNote | undefined,
  startOf: (l: Line) => number,
  overleaf: Line[],
): boolean {
  const line = lines[i] as Line;
  const mark = lineMarker(line);
  const [value, before] = [noteValue(mark), noteValue(above)];
  if (!mark || mark.skipRuns > 0 || value === undefined || before === undefined) return false;
  if (value === before + 1 || endsSentence(above?.paragraphs.at(-1)?.at(-1)?.text ?? ""))
    return false;
  const next = (l: Line) => noteValue(lineMarker(l)) === before + 1;
  return (
    lines.slice(i + 1).some((l) => next(l) && Math.abs(startOf(l) - startOf(line)) <= line.size) ||
    overleaf.some(next)
  );
}

/** A note number at a line's start, when its marker is one. */
function noteValue(mark: Pick<RawNote, "marker"> | undefined): number | undefined {
  return mark && /^\p{Nd}+$/u.test(mark.marker) ? digitValue(mark.marker) : undefined;
}

const xOverlaps = (a: Line, b: Line) =>
  a.box.x < b.box.x + b.box.width && b.box.x < a.box.x + a.box.width;

/**
 * W-2177: where the notes of a zone start when their first lines are set in from the other lines:
 * plain numbers at one place right of the margin that count up, or one alone that opens the zone or
 * comes after the last note (`last`). Not when a number at the margin comes next as well, nor when
 * the lines at the margin are not the notes' own: a page number far under a figure's numbered labels.
 */
function notesSetIn(
  lines: Line[],
  startOf: (l: Line) => number,
  left: number,
  tol: number,
  last: number | undefined,
): number | undefined {
  const marks = lines.flatMap((l, i) => {
    const value = noteValue(lineMarker(l));
    return value === undefined ? [] : [{ i, x: startOf(l), value }];
  });
  const turn = (value: number, before: number | undefined) =>
    before !== undefined && value === before + 1;
  const atLeft = (l: Line) => startOf(l) <= left + tol;
  const nextRow = (a: Line, b: Line) => {
    const step = Math.abs(a.baseline - b.baseline);
    return step > 0.5 * a.size && step <= 2 * a.size;
  };
  const own = lines.some((l) => atLeft(l) && lines.some((o) => !atLeft(o) && nextRow(l, o)));
  if (!own) return undefined;
  for (const a of marks) {
    if (a.x <= left + tol) continue;
    // At the head of the next column, beside all the lines before it (W-2114), is not set in.
    if (a.i > 0 && lines.slice(0, a.i).every((l) => !xOverlaps(l, lines[a.i] as Line))) continue;
    const inTurn = [a];
    for (const b of marks)
      if (b.i > a.i && Math.abs(b.x - a.x) <= tol && turn(b.value, inTurn.at(-1)?.value))
        inTurn.push(b);
    if (inTurn.length < 2 && a.i > 0 && !turn(a.value, last)) continue;
    const atMargin = marks.filter((b) => b.x <= left + tol);
    if (
      atMargin.some(
        (b, k) =>
          (turn(b.value, last) && !turn(a.value, last)) ||
          turn(b.value, atMargin[k - 1]?.value) ||
          turn(b.value, inTurn.findLast((c) => c.i < b.i)?.value ?? last),
      )
    )
      return undefined;
    return a.x;
  }
  return undefined;
}

/**
 * W-2177: the lines of a zone centred on one axis, three or more in a row: they have no margin.
 * Not lines that start or end under each other: a full note with its first line set in has one middle too.
 */
function centredLines(lines: Line[], tol: number): Set<Line> {
  const out = new Set<Line>();
  const right = (l: Line) => l.box.x + l.box.width;
  const middle = (l: Line) => l.box.x + l.box.width / 2;
  for (let from = 0; from < lines.length; ) {
    const first = lines[from] as Line;
    let to = from + 1;
    for (; to < lines.length; to++) {
      const [above, line] = [lines[to - 1] as Line, lines[to] as Line];
      const step = line.baseline - above.baseline;
      if (
        step <= 0 ||
        step > 2 * line.size ||
        Math.abs(middle(line) - middle(first)) > 0.1 * line.size
      )
        break;
      if (Math.abs(line.box.x - above.box.x) <= tol) break;
      if (Math.abs(right(line) - right(above)) <= tol) break;
    }
    const row = lines.slice(from, to);
    // The widest lines fill a measure when two of them start at one place: "84 …", its short end, "85 …".
    const edge = Math.min(...row.map((l) => l.box.x));
    const full = row.filter((l) => l.box.x - edge <= tol).length > 1;
    if (row.length > 2 && !full) for (const l of row) out.add(l);
    from = to;
  }
  return out;
}

/**
 * W-2179: a note's number read as a line of its own beside its text ("28 | …", one row) goes on the
 * text's line, before it in the text's direction.
 */
function numbersOnRows(lines: Line[]): Line[] {
  const out: Line[] = [];
  for (let i = 0; i < lines.length; i++) {
    const number = lines[i] as Line;
    const text = lines[i + 1];
    const mark = number.runs[0];
    const first = text?.runs[0];
    const end = (l: Line) => l.box.x + l.box.width;
    const gap = text && (text.dir === "rtl" ? number.box.x - end(text) : text.box.x - end(number));
    if (
      !text ||
      !mark ||
      !first ||
      gap === undefined ||
      number.runs.length !== 1 ||
      !/^\s*\p{Nd}{1,4}\s*$/u.test(number.text) ||
      lineMarker(text) ||
      gap < -1 ||
      gap > 3 * text.size ||
      Math.min(number.box.y + number.box.height, text.box.y + text.box.height) -
        Math.max(number.box.y, text.box.y) <
        0.5 * number.box.height
    ) {
      out.push(number);
      continue;
    }
    const x = Math.min(number.box.x, text.box.x);
    const y = Math.min(number.box.y, text.box.y);
    out.push({
      ...text,
      runs: [{ ...mark, script: "sup" }, { ...first, gapBefore: "space" }, ...text.runs.slice(1)],
      text: `${number.text.trim()} ${text.text}`,
      box: {
        x,
        y,
        width: Math.max(end(number), end(text)) - x,
        height: Math.max(number.box.y + number.box.height, text.box.y + text.box.height) - y,
      },
    });
    i++;
  }
  return out;
}

/**
 * W-2179: among right-to-left notes, one written from the left has its number after it, at the right
 * edge ("FAO. 2025. Damage … 10"). A raised or small number that ends such a line goes before the
 * text, when it stands where the numbers of the right-to-left notes do and counts on from the mark
 * before it or up to the one after it. One in the text's own size must be of the size of those
 * numbers, and apart from the text by more than a space or in turn with the marks on both sides.
 */
function numbersAtRight(lines: Line[]): Line[] {
  const end = (b: { x: number; width: number }) => b.x + b.width;
  const places = lines.flatMap((l) => {
    const mark = l.dir === "rtl" ? l.runs[0] : undefined;
    return mark && noteValue(lineMarker(l)) !== undefined && /^\s*\p{Nd}+[.)]?\s*$/u.test(mark.text)
      ? [mark]
      : [];
  });
  if (!places.length) return lines;
  const atRight = (l: Line) => {
    const mark = l.runs.at(-1);
    const beside = l.runs.at(-2);
    if (!mark || !beside || lineMarker(l) || !/^\s*\p{Nd}{1,4}\s*$/u.test(mark.text))
      return undefined;
    const small = mark.script === "sup" || mark.size < 0.8 * beside.size;
    const tol = 0.3 * l.size;
    const near = (a: number, b: number) => Math.abs(a - b) <= tol;
    if (!near(end(mark), end(l.box))) return undefined;
    if (
      !places.some(
        (at) =>
          near(end(at), end(mark)) && (small || Math.abs(at.size - mark.size) <= 0.1 * l.size),
      )
    )
      return undefined;
    return {
      value: digitValue(mark.text.trim()),
      apart: small || mark.x - Math.max(...l.runs.slice(0, -1).map(end)) > 0.5 * l.size,
    };
  };
  const marks = lines.flatMap((line) => {
    const last = atRight(line);
    const value = last?.value ?? (line.dir === "rtl" ? noteValue(lineMarker(line)) : undefined);
    return value === undefined ? [] : [{ line, value, last }];
  });
  const moved = new Set(
    marks
      .filter(({ value, last }, i) => {
        const after = marks[i - 1]?.value === value - 1;
        const before = marks[i + 1]?.value === value + 1;
        return last && (last.apart ? after || before : after && before);
      })
      .map((m) => m.line),
  );
  return lines.map((l) => {
    if (!moved.has(l)) return l;
    const mark = l.runs.at(-1) as Line["runs"][number];
    const rest = l.runs.slice(0, -1);
    const runs = [
      { ...mark, script: "sup" as const, gapBefore: "none" as const },
      { ...(rest[0] as Line["runs"][number]), gapBefore: "space" as const },
      ...rest.slice(1),
    ];
    // The note opens from the right, as the others do.
    return { ...l, runs, text: lineText(runs), dir: "rtl" as const };
  });
}

/** W-71 and W-74: split every zone into notes, carrying unfinished notes over the page break. */
function splitZones(zones: NoteZone[]): RawNote[] {
  const notes: RawNote[] = [];
  let open: RawNote | undefined; // the last note of the previous page with notes
  const geometry = (zone: NoteZone) => {
    const lines = numbersAtRight(numbersOnRows(zone.lines.filter((l) => l.text.trim() !== "")));
    const startOf = lineStarts(lines);
    const left = lines.length ? Math.min(...lines.map(startOf)) : 0;
    const em = median(lines.map((l) => l.size)) || 10;
    const tol = Math.max(1.5, 0.3 * em);
    const hang = lines.length ? hangingEdge(lines, left, tol, startOf) : undefined;
    return { lines, left, em, tol, hang, startOf, fromRight: openFromRight(lines) };
  };
  const shapes = new Map(zones.map((z) => [z, geometry(z)]));
  // W-668: a zone with too few lines to show its hanging edge takes the book's, as an offset
  // from its margin, when enough zones show one and a line of its own sits there.
  const offsets = [...shapes.values()].flatMap((s) =>
    s.hang === undefined ? [] : [s.hang - s.left],
  );
  const bookOffset = offsets.length >= HANG_MIN_ZONES ? median(offsets) : undefined;
  // W-1904: each column of a zone is measured on its own.
  const parts = [...zones]
    .sort((a, b) => a.pageIndex - b.pageIndex)
    .flatMap((zone) => {
      const columns = noteColumns(zone);
      return columns.map((part, k) => ({
        zone: part,
        column: k,
        narrow: columns.length > 1,
      }));
    });
  for (const { zone, column, narrow } of parts) {
    const {
      lines,
      left,
      em,
      tol,
      hang: own,
      startOf,
      fromRight,
    } = shapes.get(zone) ?? geometry(zone);
    if (!lines.length) continue;
    // The first-line indent: where marker lines start, if not at the margin.
    const centred = centredLines(lines, tol);
    const aligned = lines.filter((l) => !centred.has(l));
    const markerXs = aligned.filter((l) => lineMarker(l)).map(startOf);
    const before = notes.map(noteValue).findLast((n) => n !== undefined);
    const setIn = notesSetIn(aligned, startOf, left, tol, before);
    const indent = setIn ?? (markerXs.length ? Math.min(...markerXs) : left);
    let number: number | undefined;
    const borrowed = own === undefined && bookOffset !== undefined ? left + bookOffset : undefined;
    const hang =
      own ??
      (borrowed !== undefined &&
      lines.some((l, i) => i > 0 && !lineMarker(l) && Math.abs(startOf(l) - borrowed) <= tol)
        ? borrowed
        : undefined);
    const edge = Math.max(...lines.map((l) => l.box.x + l.box.width));
    const width = edge - Math.min(...lines.map((l) => l.box.x));
    let current: RawNote | undefined = column ? open : undefined;
    const continuesFrom = open && open.pageIndex === zone.pageIndex - 1 ? open : undefined;
    // W-1846: a note that reached the page before from an earlier one runs on from there.
    const reached =
      open?.paragraphs.at(-1)?.at(-1)?.pageIndex === zone.pageIndex - 1 ? open : undefined;
    const overleaf = zones
      .filter((z) => z.pageIndex === zone.pageIndex + 1)
      .flatMap((z) => shapes.get(z)?.lines ?? []);
    lines.forEach((line, i) => {
      const marker =
        (current && wrappedNumber(lines, i, current, startOf)) ||
        goesOnWithNumber(lines, i, current ?? (i === 0 ? reached : undefined), startOf, overleaf) ||
        (narrow && wrappedLetter(line, lines[i - 1], current))
          ? undefined
          : lineMarker(line);
      const atStart =
        Math.abs(startOf(line) - left) <= tol || Math.abs(startOf(line) - indent) <= tol;
      const value = noteValue(marker);
      // W-2177: among notes set in, a number at the margin is the end of a sentence above it.
      const inTurn =
        setIn !== undefined &&
        Math.abs(startOf(line) - setIn) <= tol &&
        (number === undefined || value === number + 1 || startOf(line) <= left + 3 * em);
      // A wider number of the same column starts a little before the others ("9", "10").
      const wider =
        setIn !== undefined &&
        number !== undefined &&
        value === number + 1 &&
        startOf(line) > left + tol &&
        startOf(line) < setIn;
      if (
        marker &&
        ((current && inNextColumn(line, current)) ||
          (centred.has(line) && value !== undefined
            ? number === undefined || value === number + 1
            : (atStart || wider) &&
              (setIn === undefined
                ? startOf(line) <= left + 3 * em
                : marker.skipRuns > 0 || value === undefined || inTurn || wider)))
      ) {
        current = { pageIndex: zone.pageIndex, paragraphs: [[line]], ...marker };
        notes.push(current);
        number = value ?? number;
        return;
      }
      const indented = startOf(line) > left + tol;
      // W-2177: the last centred note ends where the centred lines end.
      if (current?.marker && i > 0 && !centred.has(line) && centred.has(lines[i - 1] as Line)) {
        current = { pageIndex: zone.pageIndex, marker: "", paragraphs: [[line]], skipRuns: 0 };
        notes.push(current);
        return;
      }
      if (!current) {
        if (i === 0 && continuesFrom) {
          // W-74: the top of the zone has no marker. It continues the previous page's last
          // note when that note did not end a sentence. Our extension: an indented first line
          // (a new paragraph) also continues it, for multi-paragraph notes split at a
          // paragraph end.
          const lastPara = continuesFrom.paragraphs.at(-1) ?? [];
          const lastText = lastPara.at(-1)?.text ?? "";
          // W-1210: S8 found the zone's top runs on from that note (a marker it references
          // follows below), so a sentence end before it ("…, p. 13.") does not part them.
          if (!endsSentence(lastText) || (zone.continues && !indented)) {
            lastPara.push(line);
            current = continuesFrom;
            return;
          }
          if (indented) {
            continuesFrom.paragraphs.push([line]);
            current = continuesFrom;
            return;
          }
        }
        const last = reached?.paragraphs.at(-1);
        if (i === 0 && reached && last && !endsSentence(last.at(-1)?.text ?? "")) {
          last.push(line);
          current = reached;
          return;
        }
        current = { pageIndex: zone.pageIndex, marker: "", paragraphs: [[line]], skipRuns: 0 };
        notes.push(current);
        return;
      }
      // An indented line without a marker starts a new paragraph of the same note. W-668
      // (WP-AG): in notes set with a hanging indent, a line at the hanging edge runs on.
      // W-2084: nor does a line of a quotation set in from the note: the line before it starts
      // there too, and is full. A line with a number of its own ("6 Ibid.") is another note.
      const before = i > 0 ? (lines[i - 1] as Line) : undefined;
      const quoted =
        !!before &&
        !lineMarker(line) &&
        current.paragraphs.at(-1)?.at(-1) === before &&
        Math.abs(startOf(before) - startOf(line)) <= tol &&
        edge - (before.box.x + before.box.width) <= 3 * em;
      const parted =
        fromRight && current.marker !== "" && !!before && hadRoomAbove(line, before, width, em);
      if (parted || (indented && !quoted && (hang === undefined || startOf(line) > hang + tol)))
        current.paragraphs.push([line]);
      else (current.paragraphs.at(-1) as Line[]).push(line);
    });
    open = current;
  }
  return notes;
}

/**
 * W-1904: a numbered note's sentence that wraps before "p. 305" opens no note "p". Asked only of
 * the columns of a zone, whose wrapped lines all start where their numbers do.
 */
function wrappedLetter(line: Line, before: Line | undefined, current: RawNote | undefined) {
  return (
    !!before &&
    /^\p{Nd}+$/u.test(current?.marker ?? "") &&
    /^\s*[a-z]\.\s/u.test(line.text) &&
    line.runs[0]?.script !== "sup" &&
    !endsSentence(before.text)
  );
}

/**
 * W-1904: the columns of a note zone. Measured from the zone's left edge, every line of a second
 * column was "indented", so each line without a marker began a paragraph of its note: reference
 * lists and long notes set in two or three columns came out one line to a paragraph. A column
 * starts where the reading order goes back up the page to a line that starts right of every line
 * of the column before; all have two lines or more, about one width, and numbered notes that
 * count on from column to column, or one by one in each where a column between them is a zone of
 * its own (a chart's labels, a listing's line numbers, the page numbers
 * of a contents list and table cells do not).
 */
function noteColumns(zone: NoteZone): NoteZone[] {
  const columns: Line[][] = [];
  for (const line of zone.lines) {
    if (line.text.trim() === "") continue;
    const at = columns.at(-1);
    const prev = at?.at(-1);
    if (
      !at ||
      !prev ||
      (line.box.y < prev.box.y - 0.5 * line.size &&
        line.box.x >= Math.max(...at.map((l) => l.box.x + l.box.width)) - 1)
    )
      columns.push([line]);
    else at.push(line);
  }
  if (columns.length < 2 || columns.some((c) => c.length < 2)) return [zone];
  const widths = columns.map(
    (c) => Math.max(...c.map((l) => l.box.x + l.box.width)) - Math.min(...c.map((l) => l.box.x)),
  );
  if (Math.min(...widths) < 0.5 * Math.max(...widths)) return [zone];
  const numbers = columns.map((c) =>
    c.flatMap((l) => {
      const marker = lineMarker(l)?.marker ?? "";
      return /^\p{Nd}+$/u.test(marker) ? [digitValue(marker)] : [];
    }),
  );
  const counts = (own: number[]) => own.length > 2 && own.every((n, i) => n === (own[0] ?? 0) + i);
  const follows = (own: number[], before: number[]) => {
    const gap = (own[0] ?? 0) - (before.at(-1) ?? 0);
    return gap === 1 || (gap > 1 && counts(own) && counts(before));
  };
  if (numbers.some((own, k) => !own.length || (k && !follows(own, numbers[k - 1] ?? []))))
    return [zone];
  return columns.map((lines, k) => ({ ...zone, lines, continues: k ? undefined : zone.continues }));
}

/** Where a marker token sits in the block stream. */
interface Spot {
  block: number;
  list: number;
  inline: number;
  start: number;
  end: number;
}

const spotKey = (s: Spot) => `${s.block}:${s.list}:${s.inline}:${s.start}`;

/** W-2091: does `a` come after `b` in the block stream? */
const isAfter = (a: Spot, b: Spot) =>
  (a.block - b.block || a.list - b.list || a.inline - b.inline || a.start - b.end) >= 0;

/**
 * W-1901, W-2037: a paragraph joined from two pages holds no mark of the second where another block
 * opens that page (a figure, a rule under the running header, a box): the mark stands before that
 * block. Which characters of such a paragraph are `page`'s, or undefined when it has no such part.
 */
function unmarkedTail(block: Block, page: number): { from: number; to: number } | undefined {
  if (block.kind !== "paragraph" || block.pageIndex >= page) return undefined;
  const lines = block.lines ?? [];
  if (!lines.some((l) => l.pageIndex === page)) return undefined;
  if (inlineLists(block).some((l) => l.some((x) => x.kind === "page" && x.pageIndex === page)))
    return undefined;
  const before = lines.filter((l) => l.pageIndex < page);
  // A line-end hyphen that went away takes one character with it.
  const from = before.reduce((n, l) => n + l.text.length, 0) - before.length;
  if (!lines.some((l) => l.pageIndex > page)) return { from, to: Number.POSITIVE_INFINITY };
  const upTo = lines.filter((l) => l.pageIndex <= page);
  return { from, to: upTo.reduce((n, l) => n + l.text.length + 1, 0) };
}

/**
 * W-72: candidate places for `marker` in page `page`'s body, in reading order. Superscripts
 * first-class; plain symbols glued to a word; plain numbers glued to a word only when allowed.
 */
function findMarker(
  blocks: Block[],
  page: number,
  marker: string,
  allowPlainNumber: boolean,
  used: Set<string>,
  /** W-2091: only places after this one, in reading order. */
  after?: Spot,
): Spot | undefined {
  return (
    markerOn(blocks, page, marker, allowPlainNumber, used, after, false) ??
    markerOn(blocks, page, marker, allowPlainNumber, used, after, true)
  );
}

/** `tails`: look in the parts of joined paragraphs that no mark says are on the page. */
function markerOn(
  blocks: Block[],
  page: number,
  marker: string,
  allowPlainNumber: boolean,
  used: Set<string>,
  after: Spot | undefined,
  tails: boolean,
): Spot | undefined {
  const isSymbol = SYMBOLS.includes(marker[0] ?? "");
  const isNumber = /^\p{Nd}+$/u.test(marker);
  const esc = escapeRegExp(marker);
  for (let b = after?.block ?? 0; b < blocks.length; b++) {
    const block = blocks[b] as Block;
    if (block.kind === "note" || used.has(`block:${b}`)) continue;
    const span = blockPages(block);
    const tail = tails ? unmarkedTail(block, page) : undefined;
    if (tails ? tail === undefined : page < span.first || page > span.last) continue;
    const lists = inlineLists(block);
    // W-1901, W-2163: a list that goes on over the page stays on that page: its later items carry
    // no page mark of their own.
    let current = block.pageIndex;
    for (let l = 0; l < lists.length; l++) {
      const list = lists[l] as Inline[];
      let read = 0;
      for (let i = 0; i < list.length; i++) {
        const inline = list[i] as Inline;
        if (inline.kind === "page") current = inline.pageIndex;
        const from = read;
        if (inline.kind === "text") read += inline.text.length;
        if (tail) current = read > tail.from && from < tail.to ? page : -1;
        if (inline.kind !== "text" || current !== page || inline.href) continue;
        const candidates: Array<[number, number]> = [];
        if (inline.style?.sup) {
          // W-2114: after a minus the number is an exponent ("cm⁻²").
          const re = new RegExp(`(?<![\\p{L}\\p{N}−]|^\\s*[-–])${esc}(?![\\p{L}\\p{N}])`, "gu");
          for (const m of inline.text.matchAll(re))
            candidates.push([m.index, m.index + m[0].length]);
        } else if (isSymbol) {
          const sym = escapeRegExp(marker[0] as string);
          const re = new RegExp(`(?<=[\\p{L}\\p{N}\\p{P}])${esc}(?!${sym})`, "gu");
          for (const m of inline.text.matchAll(re))
            candidates.push([m.index, m.index + m[0].length]);
        } else if (isNumber && allowPlainNumber) {
          const re = new RegExp(`(?<=\\p{L}[.,;:!?’”"')]?)${esc}(?=[\\s.,;:!?’”"')]|$)`, "gu");
          for (const m of inline.text.matchAll(re)) {
            // W-2179: "and 24" of a right-to-left script is one letter and the number (و24).
            if (JOINED_WORD.test(inline.text.slice(0, m.index))) continue;
            candidates.push([m.index, m.index + m[0].length]);
          }
        }
        for (const [start, end] of candidates) {
          // W-2027: a digit of a picture's mark is no note number of the text.
          if (cutsPictureMark(inline.text, start, end)) continue;
          if (tail && (from + start < tail.from || from + start >= tail.to)) continue;
          const spot = { block: b, list: l, inline: i, start, end };
          if (after && !isAfter(spot, after)) continue;
          if (!used.has(spotKey(spot))) return spot;
        }
      }
    }
  }
  return undefined;
}

/** W-2091: does a page's note stand under the heading of a reference list? */
function underReferences(blocks: Block[], note: RawNote): boolean {
  const top = note.paragraphs[0]?.[0]?.box.y ?? 0;
  const head = blocks.findLast(
    (b) =>
      b.kind === "heading" &&
      (b.pageIndex < note.pageIndex || (b.pageIndex === note.pageIndex && (b.box?.y ?? 0) <= top)),
  );
  // The heading's own number may have parts ("5.0 References").
  const title =
    head &&
    blockText(head)
      .trim()
      .replace(/^\d+(?:\.\d+)+\.?\s+/, "");
  return !!title && REFERENCE_HEADING_ANY.test(title);
}

/** W-2091: does a link on an earlier page lead to this note's first line? */
const linkedByPdf = (pages: NonNullable<FootnoteInput["pages"]>, note: RawNote) => {
  const line = note.paragraphs[0]?.[0];
  return pages.some(
    (p) =>
      p.index < note.pageIndex &&
      p.links.some(
        (l) =>
          l.target?.pageIndex === note.pageIndex &&
          l.target.y !== undefined &&
          !!line &&
          Math.abs(l.target.y - line.box.y) <= 2 * line.box.height,
      ),
  );
};

/** W-2091: does a row of a table open with this number and go on in words? A cell is a line. */
const numberedRow = (lines: Line[], value: number) =>
  lines.some((l) => {
    const m = /^\s*[[(]?(\p{Nd}{1,3})[\])]?\.?(\s+\p{L}|\s*$)/u.exec(l.text);
    if (!m || digitValue(m[1] as string) !== value) return false;
    if (m[2]?.trim()) return true;
    return lines.some(
      (r) =>
        r.box.x > l.box.x &&
        Math.abs(r.baseline - l.baseline) <= l.box.height / 2 &&
        /^\s*\P{N}*\p{L}{2}/u.test(r.text),
    );
  });

/**
 * W-2091: does a block of this page or the next open with this number, as a list's entry? A
 * list read as a table there counts too: its lines are in no block yet.
 */
const numberedBlock = (
  blocks: Block[],
  pages: NonNullable<FootnoteInput["pages"]>,
  page: number,
  value: number,
) =>
  pages.some(
    (p) => (p.index === page || p.index === page + 1) && numberedRow(p.floatLines ?? [], value),
  ) ||
  blocks.some((b) => {
    if (b.pageIndex < page || b.pageIndex > page + 1) return false;
    const starts =
      b.kind === "list"
        ? b.items.map((it) => `${it.marker} ${inlineText(it.content)}`)
        : b.kind === "paragraph"
          ? [blockText(b)]
          : [];
    return starts.some(
      (t) => digitValue(/^\s*[[(]?(\p{Nd}{1,3})(?!\p{Nd})/u.exec(t)?.[1] ?? "0") === value,
    );
  });

/** W-1304: the most paragraphs of names after a title page's heading. */
const AUTHOR_MAX_BLOCKS = 3;

/**
 * W-1304 (new in WP-DO): the author lines of a title page: up to AUTHOR_MAX_BLOCKS paragraphs
 * right after the book's first heading on a front-matter page that carry raised marks and,
 * without them, read as a line of names (W-126). Their marks ("Ann Lee *1 Bo Wu 1 2") point at
 * the affiliations in the page's foot, which are not notes: they never take a note link.
 */
function authorLines(blocks: Block[]): Set<number> {
  const out = new Set<number>();
  const at = blocks.findIndex((b) => b.kind === "heading");
  const head = blocks[at];
  if (!head || head.pageIndex >= FRONT_MATTER_PAGES) return out;
  for (let i = at + 1; i < blocks.length && i <= at + AUTHOR_MAX_BLOCKS; i++) {
    const b = blocks[i] as Block;
    if (b.kind !== "paragraph" || b.pageIndex !== head.pageIndex) break;
    if (!authorMarks(b).size) break;
    const names = b.content
      .map((x) => (x.kind === "text" && !x.style?.sup ? x.text : " "))
      .join("");
    if (!isByline(names)) break;
    out.add(i);
  }
  return out;
}

/** W-1304: the marks in a block's raised text, one by one ("*1" is "*" and "1"). */
function authorMarks(b: Block): Set<string> {
  const marks = new Set<string>();
  if (b.kind !== "paragraph") return marks;
  for (const x of b.content) {
    if (x.kind !== "text" || !x.style?.sup) continue;
    for (const m of x.text.matchAll(/\p{Nd}+|[*†‡§¶‖∗]|\p{L}/gu)) marks.add(m[0]);
  }
  return marks;
}

/** W-72: do the book's numeric markers count up (1, 2, 3…), possibly restarting per page? */
function sequential(notes: RawNote[]): boolean {
  const numeric = notes.filter((n) => n.marker !== "");
  if (!numeric.length || !numeric.every((n) => /^\p{Nd}+$/u.test(n.marker))) return false;
  let ok = 0;
  let prev: RawNote | undefined;
  for (const n of numeric) {
    const v = digitValue(n.marker);
    const pv = prev ? digitValue(prev.marker) : 0;
    if (v === pv + 1 || (v === 1 && prev?.pageIndex !== n.pageIndex)) ok++;
    prev = n;
  }
  return ok / numeric.length >= 0.9;
}

/** The part of each run inside `box`, by character position, in reading order (W-103). */
export function textInBox(lines: Line[], box: Box): string {
  const parts: string[] = [];
  for (const line of lines) {
    for (const run of line.runs) {
      const top = Math.max(run.y, box.y);
      const bottom = Math.min(run.y + run.height, box.y + box.height);
      if (bottom - top < LINK_RECT_OVERLAP * run.height) continue;
      const chars = [...run.text];
      if (!chars.length || run.width <= 0) continue;
      const w = run.width / chars.length;
      let picked = "";
      chars.forEach((c, k) => {
        const x0 = run.x + k * w;
        const covered = Math.min(x0 + w, box.x + box.width) - Math.max(x0, box.x);
        if (covered >= LINK_RECT_OVERLAP * w) picked += c;
      });
      if (picked) parts.push(picked);
    }
  }
  return parts.join(" ").trim();
}

function boxContainsY(box: Box, y: number, slack: number) {
  return y >= box.y - slack && y <= box.y + box.height + slack;
}

function overlaps(a: Box, b: Box) {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/**
 * W-2090: is a link in a note zone the way back to the note's reference? It is when it takes in
 * the number at a note's start, or lies on no letter or number (an arrow, a small picture).
 */
function isBackLink(notes: RawNote[], pageIndex: number, link: PdfLink): boolean {
  const here = notes.filter((n) => n.pageIndex === pageIndex);
  const heads = here.flatMap((n) => {
    const top = n.paragraphs[0]?.[0];
    return n.marker && top ? [{ marker: n.marker, top }] : [];
  });
  const end = (b: Box) => b.x + b.width;
  if (
    heads.some(({ marker, top }) => {
      if (!overlaps(top.box, link.box)) return false;
      // A right-to-left note has its number at the right.
      if (top.dir === "rtl")
        return (
          end(link.box) >= end(top.box) - top.size / 2 &&
          link.box.width <= (marker.length + 1) * top.size
        );
      return (
        link.box.x <= top.box.x + top.size / 2 &&
        textInBox([top], link.box)
          .replace(/^[\s([]+/, "")
          .startsWith(marker)
      );
    })
  )
    return true;
  // A note that runs over a page has its lines there too.
  const lines = notes.flatMap((n) => n.paragraphs.flat()).filter((l) => l.pageIndex === pageIndex);
  return !/[\p{L}\p{N}]/u.test(textInBox(lines, link.box));
}

export function linkFootnotes(input: FootnoteInput): FootnoteResult {
  const warnings: string[] = [];
  const usedLinks = new Set<PdfLink>();
  const notes = splitZones(input.zones);
  const blocks = input.blocks;

  // W-103 → W-72: a link from a body marker to a note's first line pairs them first.
  // W-73: the notes whose mark the file links on their own page.
  const markedHere = new Map<RawNote, PdfLink[]>();
  const zoneLines = new Map<number, Line[]>();
  for (const z of input.zones) zoneLines.set(z.pageIndex, z.lines);
  for (const page of input.pages ?? []) {
    for (const link of page.links) {
      if (!link.target) continue;
      const fromZone = (zoneLines.get(page.index) ?? []).some((l) => overlaps(l.box, link.box));
      const target = link.target;
      const note = notes.find((n) => {
        const top = n.paragraphs[0]?.[0];
        return (
          !!n.marker &&
          !!top &&
          n.pageIndex === target.pageIndex &&
          target.y !== undefined &&
          boxContainsY(top.box, target.y, top.size)
        );
      });
      if (fromZone) {
        // A back link from the note to its marker: the note's own markup replaces it. Any other
        // link in a note ("See Table 15") is an ordinary one, left to S18 (W-2090).
        if (isBackLink(notes, page.index, link)) usedLinks.add(link);
        continue;
      }
      if (!note) continue;
      const anchor = textInBox(page.lines, link.box).replace(/[\s.)]/g, "");
      if (anchor === note.marker || anchor === "") {
        note.linked = true;
        if (page.index === note.pageIndex) {
          const links = markedHere.get(note);
          if (links) links.push(link);
          else markedHere.set(note, [link]);
        }
        usedLinks.add(link);
      }
    }
  }

  // W-72: match each note to the first unused marker on its page.
  const allowPlain = sequential(notes);
  // W-1304: the marks after the names of a title page's author line are affiliations.
  const authors = authorLines(blocks);
  const used = new Set<string>();
  for (const b of authors) used.add(`block:${b}`);
  // W-72: names can straddle blocks. If separate PDF marks share a lettered
  // address, turning only the first into a pop-up strands the others.
  const shared = new Set<RawNote>();
  const sharedPages = new Set<number>();
  for (const [note, links] of markedHere) {
    const first = links[0];
    if (!first || note.pageIndex >= FRONT_MATTER_PAGES || !/^\p{L}$/u.test(note.marker)) continue;
    if (!links.some((link) => !overlaps(first.box, link.box))) continue;
    if (blocks.some((b) => b.pageIndex === note.pageIndex && authorMarks(b).has(note.marker))) {
      shared.add(note);
      sharedPages.add(note.pageIndex);
    }
  }
  // A note on that page whose marker is one of those marks is an affiliation, not a note: it
  // stays small text at the page's foot and is not counted (W-73).
  const affiliation = (n: RawNote) =>
    shared.has(n) ||
    [...authors].some(
      (b) => blocks[b]?.pageIndex === n.pageIndex && authorMarks(blocks[b] as Block).has(n.marker),
    );
  const matches = new Map<RawNote, Spot>();
  let previousPage = -1;
  // W-2091: the places of the notes that stand together after the text they belong to.
  let planned = new Map<RawNote, Spot>();
  let lastPlanned: { value: number; page: number; spot: Spot } | undefined;
  const numbered = notes.filter((n) => /^\p{Nd}+$/u.test(n.marker) && !affiliation(n));
  const planRun = (first: RawNote) => {
    planned = new Map();
    const run = [first];
    for (const n of numbered.slice(numbered.indexOf(first) + 1)) {
      const before = run.at(-1) as RawNote;
      if (n.pageIndex !== first.pageIndex) break;
      if (digitValue(n.marker) !== digitValue(before.marker) + 1) break;
      run.push(n);
    }
    if (run.length < 2 || underReferences(blocks, first)) return;
    // A foot of ordinary notes: the first has its number on the page.
    if (findMarker(blocks, first.pageIndex, first.marker, true, used)) return;
    // The PDF links its own numbers to these notes: S18 writes those links.
    if (linkedByPdf(input.pages ?? [], first)) return;
    // Part of a list that starts before these notes or goes on after them stays with the rest.
    const value = digitValue(first.marker);
    const goesOn = lastPlanned?.value === value - 1 ? lastPlanned : undefined;
    if (value !== 1 && !goesOn) return;
    if (numberedBlock(blocks, input.pages ?? [], first.pageIndex, value + run.length)) return;
    let at = goesOn;
    // An article's notes belong to the nearest number 1 before them that the others follow.
    const firstPage = goesOn?.page ?? Math.max(0, previousPage);
    for (let start = goesOn ? firstPage : first.pageIndex; start >= firstPage; start--) {
      planned.clear();
      at = goesOn;
      let page = start;
      for (const n of run) {
        let spot: Spot | undefined;
        for (; page <= n.pageIndex; page++) {
          spot = findMarker(blocks, page, n.marker, false, used, at?.spot);
          if (spot) break;
        }
        if (!spot) break;
        planned.set(n, spot);
        at = { value: digitValue(n.marker), page, spot };
      }
      if (planned.size === run.length) break;
    }
    // One number missing, and the raised numbers are something else: powers, author marks.
    if (planned.size < run.length) return planned.clear();
    lastPlanned = at;
  };
  let previousNote: RawNote | undefined;
  for (const note of notes) {
    if (!note.marker || affiliation(note)) continue;
    const numeric = /^\p{Nd}+$/u.test(note.marker);
    // W-2091 (new in WP-HS): an article's notes that stand together on its last page.
    const starts =
      previousNote?.pageIndex !== note.pageIndex ||
      digitValue(note.marker) !== digitValue(previousNote.marker) + 1;
    if (allowPlain && numeric && starts) planRun(note);
    previousNote = note;
    let spot =
      planned.get(note) ??
      findMarker(blocks, note.pageIndex, note.marker, allowPlain || !!note.linked, used);
    // W-72 (changed in X4 round): notes set at a chapter's end. In a book whose notes count
    // up, a note with no reference on its own page takes the first unused superscript with its
    // marker on the pages since the previous note's page.
    if (!spot && allowPlain && numeric) {
      for (let p = Math.max(0, previousPage); p < note.pageIndex && !spot; p++) {
        spot = findMarker(blocks, p, note.marker, false, used);
      }
    }
    previousPage = note.pageIndex;
    if (!spot) continue;
    used.add(spotKey(spot));
    matches.set(note, spot);
  }
  const found = notes.filter((n) => n.marker && !affiliation(n)).length;
  const linked = matches.size;
  // W-73: trust the zones only when most notes found their reference.
  // A note the file itself links its mark to (W-103) is one, though the mark is in a picture. Notes
  // whose marks are on other pages stand at a chapter's end, and stay together.
  const known = notes.filter((n) => matches.has(n) || (markedHere.has(n) && !affiliation(n)));
  const trusted = found > 0 && known.length / found >= NOTE_MATCH_MIN;
  if (found > 0 && !trusted) {
    warnings.push(
      `notes-unlinked: only ${linked} of ${found} notes found a reference; kept as small text`,
    );
  }

  // Build the output: notes after their reference's block, other zone text at the page foot.
  const after = new Map<number, Block[]>(); // block index → blocks inserted after it
  const insertAfter = (index: number, block: Block) => {
    const list = after.get(index) ?? [];
    list.push(block);
    after.set(index, list);
  };
  const lastBlockOfPage = (page: number): number => {
    let best = -1;
    blocks.forEach((b, i) => {
      if (b.kind === "note") return;
      if (blockPages(b).first <= page) best = i;
    });
    return best;
  };

  /** W-1846: the sentence `text` goes on in block `next`. */
  const goesOnIn = (text: string, next: Block | undefined): boolean => {
    if (next?.kind !== "paragraph") return false;
    if (/[\p{L}\p{N}][,،、\-‐]$/u.test(text)) return true;
    return !endsSentence(text) && /^[^\p{L}\p{N}]*[\p{Ll}\p{Nd}]/u.test(inlineText(next.content));
  };
  const textOf = (i: number): string => {
    const b = blocks[i];
    return b?.kind === "paragraph" ? inlineText(b.content).trimEnd() : "";
  };
  /** W-1846: the sentence at the end of block `i` goes on in the paragraph after it. */
  const runsOn = (i: number): boolean => {
    return blocks[i]?.kind === "paragraph" && goesOnIn(textOf(i), blocks[i + 1]);
  };
  // W-1846: the last small text of each page's foot, and its last note's number.
  const lastSmall = new Map<number, string>();
  const lastNumber = new Map<number, number>();
  for (const note of notes) {
    if (/^\p{Nd}+$/u.test(note.marker)) lastNumber.set(note.pageIndex, digitValue(note.marker));
    if (trusted && matches.has(note)) continue;
    for (const lines of note.paragraphs)
      lastSmall.set(lines[0]?.pageIndex ?? note.pageIndex, lines.at(-1)?.text.trimEnd() ?? "");
  }
  /**
   * W-1846: where small text of `page`'s foot stands: after the page's last block, or after the
   * paragraph overleaf that ends that block's sentence. Small text that is broken off itself may
   * be what goes on overleaf, and stays before it.
   */
  const footOfPage = (page: number): number => {
    const at = lastBlockOfPage(page);
    if (!runsOn(at)) return at;
    // A list of notes that goes on overleaf with the next number.
    const opening = /^\s*(\p{Nd}+)/u.exec(textOf(at + 1))?.[1];
    if (opening && digitValue(opening) - 1 === lastNumber.get(page)) return at;
    // (A page number or a year with no stop ends a note, and a word broken in two goes first.)
    const small = lastSmall.get(page) ?? "";
    const open = /[\p{L}\p{M},،、\-‐]$/u.test(small) && goesOnIn(small, blocks[at + 1]);
    if (open && !/[-‐]$/u.test(textOf(at))) return at;
    const [next, after] = [blocks[at + 1], blocks[at + 2]];
    if (next?.kind !== "paragraph" || after?.kind !== "paragraph") return at + 1;
    // A note's number may stand after the full stop. A colon closes it too: a quotation follows.
    const end = inlineText(next.content)
      .trimEnd()
      .replace(/\p{Nd}+$/u, "");
    const closed = endsSentence(end) || /[:：]$/u.test(end);
    return closed && !runsOn(at + 1) ? at + 1 : at;
  };

  let counter = input.firstNote ?? 1;
  let small = 0;
  // Apply splits from the end of each inline list, so earlier spots keep their offsets.
  const refs: Array<{ spot: Spot; noteId: string; marker: string }> = [];
  // W-1455 (new in WP-DW, changes W-1304): the affiliations are the author line's notes. Each
  // part of the page's foot that opens with one of the line's marks ("*Equal contribution
  // ¹Chair of …", one run of text in the zone) becomes a note set just after the author line,
  // linked from the mark's first place in it.
  const authorList = [...authors].sort((a, b) => a - b);
  const lastAuthor = authorList.at(-1);
  const marks = new Set(authorList.flatMap((b) => [...authorMarks(blocks[b] as Block)]));
  const authorPage = lastAuthor === undefined ? -1 : (blocks[lastAuthor] as Block).pageIndex;
  const linkedMarks = new Set<string>();
  const affiliationNotes = (note: RawNote): boolean => {
    if (lastAuthor === undefined || note.pageIndex !== authorPage) return false;
    const inlines = note.paragraphs.flatMap((lines, k) =>
      noteInlines(lines, k === 0 ? note : undefined),
    );
    const parts: Array<{ mark: string; content: Inline[] }> = [];
    let current: { mark: string; content: Inline[] } = { mark: note.marker, content: [] };
    for (const x of inlines) {
      const t = x.kind === "text" && x.style?.sup ? x.text.trim() : "";
      if (t && marks.has(t) && !linkedMarks.has(t)) {
        if (current.mark || current.content.length) parts.push(current);
        current = { mark: t, content: [] };
        continue;
      }
      current.content.push(x);
    }
    parts.push(current);
    // Only text that opens with an author mark: a real note on the page keeps its own marker.
    if (!(parts[0]?.mark && marks.has(parts[0].mark))) return false;
    for (const part of parts) {
      const spot =
        part.mark && marks.has(part.mark) ? markSpot(blocks, authorList, part.mark) : undefined;
      const first = note.paragraphs[0]?.[0] as Line;
      const content = trimStart(part.content);
      if (!spot) {
        if (!content.length && !part.mark) continue;
        insertAfter(lastBlockOfPage(note.pageIndex), {
          kind: "paragraph",
          id: `fnz-${note.pageIndex + 1}-${++small}`,
          pageIndex: note.pageIndex,
          small: true,
          content: part.mark ? [{ kind: "text", text: `${part.mark} ` }, ...content] : content,
          box: first.box,
          lines: note.paragraphs.flat(),
        });
        continue;
      }
      linkedMarks.add(part.mark);
      const noteId = `fn-${counter++}`;
      refs.push({ spot, noteId, marker: part.mark });
      insertAfter(lastAuthor as number, {
        kind: "note",
        id: noteId,
        noteId,
        pageIndex: note.pageIndex,
        marker: part.mark,
        content,
        box: first.box,
        lines: note.paragraphs.flat(),
      });
    }
    return true;
  };
  for (const note of notes) {
    if (affiliationNotes(note)) continue;
    const spot = trusted ? matches.get(note) : undefined;
    const paragraphs = note.paragraphs.map((lines, k) =>
      noteInlines(lines, k === 0 ? note : undefined),
    );
    if (spot) {
      const noteId = `fn-${counter++}`;
      refs.push({ spot, noteId, marker: note.marker });
      const first = note.paragraphs[0]?.[0] as Line;
      const block: NoteBlock = {
        kind: "note",
        id: noteId,
        noteId,
        pageIndex: note.pageIndex,
        marker: note.marker,
        content: paragraphs[0] ?? [],
        box: first.box,
        lines: note.paragraphs.flat(),
      };
      if (paragraphs.length > 1) block.more = paragraphs.slice(1);
      insertAfter(spot.block, block);
    } else {
      // Leave links to shared addresses and unmatched correspondence marks
      // for S18 when their text stays on the page.
      if (sharedPages.has(note.pageIndex)) {
        for (const link of markedHere.get(note) ?? []) usedLinks.delete(link);
      }
      // W-73 (or an unmatched note): back in place as small text that never joins.
      note.paragraphs.forEach((lines, k) => {
        // W-1846: each paragraph on the page it is printed on.
        const page = lines[0]?.pageIndex ?? note.pageIndex;
        const content =
          k === 0 && note.marker
            ? [
                { kind: "text", text: `${note.printed ?? note.marker} ` } as Inline,
                ...(paragraphs[k] ?? []),
              ]
            : (paragraphs[k] ?? []);
        const p: ParagraphBlock = {
          kind: "paragraph",
          id: `fnz-${page + 1}-${++small}`,
          pageIndex: page,
          small: true,
          content,
          box: (lines[0] as Line).box,
          lines,
        };
        insertAfter(footOfPage(page), p);
      });
    }
  }
  const out = applyRefs(blocks, refs);
  const result: Block[] = [...(after.get(-1) ?? [])];
  out.forEach((b, i) => {
    result.push(b);
    result.push(...(after.get(i) ?? []));
  });
  return { blocks: result, found, linked: trusted ? linked : 0, trusted, usedLinks, warnings };
}

/** W-1455: inlines with the spaces at their start dropped. */
function trimStart(list: Inline[]): Inline[] {
  const out = [...list];
  while (out[0]?.kind === "text" && !out[0].text.trim()) out.shift();
  const head = out[0];
  if (head?.kind === "text") out[0] = { ...head, text: head.text.trimStart() };
  return out;
}

/** W-1455: the first place of an author mark in the author lines' raised text. */
function markSpot(blocks: Block[], authors: number[], mark: string): Spot | undefined {
  for (const b of authors) {
    const block = blocks[b] as Block;
    if (block.kind !== "paragraph") continue;
    for (let i = 0; i < block.content.length; i++) {
      const x = block.content[i] as Inline;
      if (x.kind !== "text" || !x.style?.sup) continue;
      for (const m of x.text.matchAll(/\p{Nd}+|[*†‡§¶‖∗]|\p{L}/gu))
        if (m[0] === mark)
          return { block: b, list: 0, inline: i, start: m.index, end: m.index + mark.length };
    }
  }
  return undefined;
}

function noteInlines(lines: Line[], first: RawNote | undefined): Inline[] {
  // W-700 (WP-AI): line-end hyphens get join markers; S13 decides them after S15.
  const inlines = linesToInlines(lines, first?.skipRuns ?? 0, true);
  if (first?.stripPrefix) {
    const head = inlines[0];
    if (head?.kind === "text") head.text = head.text.replace(first.stripPrefix, "");
  }
  return inlines.filter((i) => i.kind !== "text" || i.text !== "");
}

/** Replaces each matched marker with a noteref inline, on copies of the affected blocks. */
function applyRefs(
  blocks: Block[],
  refs: Array<{ spot: Spot; noteId: string; marker: string }>,
): Block[] {
  const out = [...blocks];
  const byList = new Map<string, typeof refs>();
  for (const r of refs) {
    const key = `${r.spot.block}:${r.spot.list}`;
    byList.set(key, [...(byList.get(key) ?? []), r]);
  }
  const cloned = new Set<number>();
  for (const [, group] of byList) {
    const { block: b, list: l } = (group[0] as (typeof refs)[number]).spot;
    if (!cloned.has(b)) {
      // Pure: copy the block before changing its inlines (`lines` are shared, not copied).
      const { lines, ...rest } = out[b] as Block;
      out[b] = { ...structuredClone(rest), lines } as Block;
      cloned.add(b);
    }
    const list = inlineLists(out[b] as Block)[l] as Inline[];
    group.sort((x, y) => y.spot.inline - x.spot.inline || y.spot.start - x.spot.start);
    for (const { spot, noteId, marker } of group) {
      const inline = list[spot.inline];
      if (inline?.kind !== "text") continue;
      const before = inline.text.slice(0, spot.start);
      const after = inline.text.slice(spot.end);
      const pieces: Inline[] = [];
      if (before) pieces.push({ ...inline, text: before });
      pieces.push({ kind: "noteref", noteId, marker });
      if (after) pieces.push({ ...inline, text: after });
      list.splice(spot.inline, 1, ...pieces);
    }
  }
  return out;
}

function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)] as number;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** For tests and the report: the plain text of a note. */
export function noteText(note: NoteBlock): string {
  return [note.content, ...(note.more ?? [])].map(inlineText).join("\n");
}
