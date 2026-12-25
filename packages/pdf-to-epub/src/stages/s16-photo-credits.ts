// W-1775 Photo credits printed up the side of a picture. S16, after the pictures are placed.

import { ROTATION_TOL } from "../constants.ts";
import type { Block, Box, FigureBlock, PageLines, ParagraphBlock, Run } from "../types.ts";
import { normaliseAngle } from "./s1-page-triage.ts";
import { inlinesText } from "./s14-headings.ts";
import { turnedBox } from "./s16-floats.ts";
import { afterSentence } from "./s16-sideways.ts";
import type { Drop } from "./s19-ledger.ts";

/** W-1775: a turned line continues the credit beside it within this many of its sizes. */
const CREDIT_STEP_EM = 1.7;
/** W-1775: a credit belongs to a picture it is drawn on, or stands this near, in its sizes. */
const CREDIT_REACH_EM = 2;

/** W-1775: a gap wider than this (in the line's sizes) parts two words. */
const WORD_GAP_EM = 0.1;
/** W-2029: …but this in a letter-spaced line, whose letters stand up to that far apart. */
const SPACED_WORD_GAP_EM = 0.25;
/** W-2029: a letter-spaced line has this many such gaps at least… */
const SPACED_MIN_GAPS = 4;
/** W-2029: …and this many letters or fewer to a piece, on average. */
const SPACED_PIECE_LETTERS = 3;

/** W-1775: what opens a credit: a word for a picture and a colon or "by", or a copyright sign. */
const CREDIT_LEAD =
  /^(?:©|\(c\)\s|(?:photo(?:graph)?|foto(?:graf[ií]a|grafie)?|fotografia|bild(?:er)?|image|imagen|immagine|illustration|picture|credit|cr[ée]dit(?:o|os)?)s?(?:\s[^:]{1,40})?\s?:|(?:photo(?:graph)?|image|illustration|picture)s?\sby\s)/iu;

/**
 * W-1852: a credit in any language by its shape: a word or two, a colon and a name, with no figure
 * or address in it.
 */
const CREDIT_SHAPE = /^\p{L}[\p{L}\p{M}\s/&+,-]{1,40}:\s?\p{L}[^\d@]*$/u;
const ADDRESS = /https?:|www\.|\d{4}|\d[.,/:]\d|@/iu;
/** W-1852: such a line is smaller than the text, by this share of its size. */
const CREDIT_SMALL = 0.85;
/** W-1852: …and stands at the edge of a picture, or in this outer share of the page's width. */
const CREDIT_PAGE_EDGE = 0.06;
/** W-1852: a picture is this many of the line's sizes wide and high at least. */
const CREDIT_PICTURE_EM = 10;
/** W-1852: a line printed on this many pages is a running line, not a credit. */
const CREDIT_REPEATS = 3;

type CreditPage = Pick<PageLines, "index" | "rotated" | "floats"> &
  Partial<Pick<PageLines, "images" | "width" | "lines">>;

/** The letters of a text, for comparing two printings of it. */
const letters = (t: string) =>
  t
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}]+/gu, "");

interface Credit {
  /** The turned runs it is made of. */
  runs: Run[];
  text: string;
  box: Box;
  size: number;
}

/**
 * W-2029: a turned line's pieces as text. In a letter-spaced line the gaps between letters are no
 * spaces: "G R A F I K" is one word, and only its wider gaps part words.
 */
function joinPieces(pieces: Array<{ text: string; gap: number }>): string {
  const narrow = pieces.filter((p) => p.gap > WORD_GAP_EM && p.gap <= SPACED_WORD_GAP_EM);
  const spaced =
    narrow.length >= SPACED_MIN_GAPS &&
    pieces.some((p) => p.gap > SPACED_WORD_GAP_EM) &&
    letters(pieces.map((p) => p.text).join("")).length <= SPACED_PIECE_LETTERS * pieces.length;
  const least = spaced ? SPACED_WORD_GAP_EM : WORD_GAP_EM;
  let text = "";
  for (const p of pieces) text += (p.gap > least && text && !/\s$/u.test(text) ? " " : "") + p.text;
  return text;
}

/** A page's turned lines that open as a credit does, each with the lines set right after it. */
export function turnedCredits(
  runs: Run[],
  shaped: (line: Credit) => boolean = () => false,
): Credit[] {
  type TurnedLine = Credit & { up: boolean; across: number; along: number };
  const lines: Array<TurnedLine & { pieces: Array<{ text: string; gap: number }> }> = [];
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
      line.pieces.push({ text: run.text, gap: gap / run.size });
      line.box = union(line.box, box);
      line.runs.push(run);
    } else {
      const pieces = [{ text: run.text, gap: 0 }];
      lines.push({ runs: [run], text: "", pieces, box, size: run.size, up, across, along });
    }
  }
  for (const line of lines) line.text = joinPieces(line.pieces);
  const credits: Credit[] = [];
  let last: (typeof lines)[number] | undefined;
  for (const line of lines) {
    const credit = credits.at(-1);
    const step = last ? line.across - last.across : 0;
    if (CREDIT_LEAD.test(line.text.trim()) || shaped(line)) {
      credits.push({ runs: line.runs, text: line.text.trim(), box: line.box, size: line.size });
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
      credit.runs = [...credit.runs, ...line.runs];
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
  pages: CreditPage[],
  bodySize = 0,
): {
  blocks: Block[];
  placed: number;
  /** W-1852: credits kept as a paragraph of their own, or known by their shape. */
  kept: number;
  drops: Drop[];
  /** The turned runs accounted for here, in the book or in the ledger. */
  runs: Set<Run>;
} {
  const drops: Drop[] = [];
  const used = new Set<Run>();
  const loose: Array<{ credit: Credit; pageIndex: number }> = [];
  const pagesWith = new Map<string, number>();
  for (const page of pages)
    for (const t of new Set(page.rotated.map((r) => r.text.trim())))
      pagesWith.set(t, (pagesWith.get(t) ?? 0) + 1);
  const onPages = (r: Run) => pagesWith.get(r.text.trim()) ?? 0;
  const repeated = (c: Credit) => c.runs.some((r) => onPages(r) >= CREDIT_REPEATS);
  // W-1852: a chapter's title or running head that opens "Words: words" is no credit where it is
  // printed up the side of a wide page.
  const titles = new Set<string>();
  for (const page of pages)
    for (const l of page.lines ?? [])
      if (l.furniture && l.furniture !== "float") titles.add(letters(l.text));
  for (const b of blocks) if (b.kind === "heading") titles.add(letters(inlinesText(b.content)));
  let kept = 0;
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
    // W-1852: at the edge of a picture drawn on the page, in the book or not.
    const byPicture = (c: { box: Box; size: number }) =>
      (page.images ?? []).some(
        ({ box }) =>
          Math.min(box.width, box.height) >= CREDIT_PICTURE_EM * c.size &&
          distance(box, c.box) <= CREDIT_REACH_EM * c.size,
      );
    const byEdge = (c: { box: Box }) => {
      const width = page.width ?? 0;
      const x = c.box.x + c.box.width / 2;
      return width > 0 && (x <= CREDIT_PAGE_EDGE * width || x >= (1 - CREDIT_PAGE_EDGE) * width);
    };
    let shapes = 0;
    const shaped = (c: Credit) => {
      const is =
        c.size <= CREDIT_SMALL * bodySize &&
        CREDIT_SHAPE.test(c.text.trim()) &&
        !ADDRESS.test(c.text) &&
        !c.runs.every((r) => !letters(r.text) || onPages(r) >= CREDIT_REPEATS) &&
        !titles.has(letters(c.text)) &&
        (byPicture(c) || byEdge(c));
      if (is) shapes++;
      return is;
    };
    const credits = turnedCredits(page.rotated, shaped);
    kept += shapes;
    for (const credit of credits) {
      if (page.floats?.some((f) => holds(f.box, credit.box, 0))) continue;
      // One between two photos belongs to the nearer: it is set against its own photo's edge.
      const away = (i: number) => distance(boxOf(i), credit.box);
      const near = pictures
        .filter((i) => away(i) <= CREDIT_REACH_EM * credit.size)
        .sort((a, b) => away(a) - away(b) || area(boxOf(a)) - area(boxOf(b)))[0];
      // A label with no name after it ("Photos:") credits nobody.
      const under = /:$/u.test(credit.text) ? undefined : (near ?? pictures.at(-1));
      for (const r of credit.runs) used.add(r);
      // W-1852: a name with no picture of its own page in the book (its photo is the page's
      // backdrop, or on the facing page) is a line of its own; a licence line is not.
      if (
        under === undefined &&
        !/:$/u.test(credit.text) &&
        !ADDRESS.test(credit.text) &&
        !repeated(credit) &&
        (byPicture(credit) || (!/^(?:©|\(c\))/iu.test(credit.text) && byEdge(credit)))
      ) {
        loose.push({ credit, pageIndex: page.index });
        continue;
      }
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
  // After the pictures, whose places are numbered.
  for (const [n, { credit, pageIndex }] of loose.entries()) {
    const last = out.findLastIndex((b) => b.pageIndex <= pageIndex && b.kind !== "note");
    const line: ParagraphBlock = {
      kind: "paragraph",
      id: `credit-p${pageIndex + 1}-${n + 1}`,
      pageIndex,
      box: credit.box,
      content: [{ kind: "text", text: credit.text }],
    };
    out.splice(afterSentence(out, last + 1), 0, line);
    kept++;
  }
  return { blocks: out, placed, kept, drops, runs: used };
}

const area = (b: Box) => b.width * b.height;
