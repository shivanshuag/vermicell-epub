// W-150 drop ledger: every rule that leaves PDF text out of the book says what it left out,
// with its rule id and page. The report carries counts per rule and a capped sample; the full
// list goes to `inspect("ledger")`, so a checker can tell a deliberate drop from lost text
// (missing = PDF words − EPUB words − ledger). The ledger never changes the EPUB.

import { LEDGER_SAMPLE_MAX, ROTATION_TOL } from "../constants.ts";
import type { Line, PageLines, Run } from "../types.ts";
import { normaliseAngle } from "./s1-page-triage.ts";
import { turnedBox } from "./s16-floats.ts";

export interface Drop {
  /** The rule that removed the text ("W-19"). */
  rule: string;
  /** What kind of drop: furniture kind, "cover", "contents", "overprint", "clipped", … */
  kind: string;
  pageIndex: number;
  text: string;
  /** The text's size (points), when known. */
  size?: number;
  /** One drop for a whole page (a cover, a contents page) rather than for a line. */
  wholePage?: boolean;
  /** A furniture line at the top, bottom or side of the page. */
  edge?: boolean;
}

/** The outer share of the page height, top and bottom, that marks a drop as at the edge. */
export const LEDGER_EDGE_SHARE = 0.1;

export interface LedgerReport {
  /** Per rule: the drops and the words (space-separated pieces) they hold. */
  rules: Record<string, { kind: string; drops: number; words: number }>;
  drops: number;
  words: number;
  /** The first LEDGER_SAMPLE_MAX drops (page order), text cut to 120 characters. */
  sample: Array<{ rule: string; kind: string; page: number; text: string }>;
  /** The book's body size, for an audit of what size of text was dropped. */
  bodySize?: number;
  /**
   * Pictures drawn on the pages that are not in the book, by reason (W-80 filters: "mask",
   * "furniture", "background", "tiny"; W-132: "not shown", "one colour", "text"; W-1284:
   * "repeat", a picture drawn again at a place already shown; and
   * "unreadable", a picture that could not be decoded or drawn, which is lost), plus
   * "inline": pictures inside a text line, not placed.
   */
  images?: Record<string, number>;
  /** Up to LEDGER_SAMPLE_MAX lost pictures ("unreadable", "inline" aside): page and id. */
  lostImages?: Array<{ page: number; id: string; reason: string }>;
}

/** W-150: pictures left out, as S16 reports them. */
export interface ImageDrop {
  pageIndex: number;
  id: string;
  reason: string;
}

/** Reasons for leaving a picture out that lose it (the others are decoration or furniture). */
const LOST_IMAGE = new Set(["unreadable"]);

const words = (t: string) => t.split(/\s+/).filter(Boolean).length;

// W-1600: turn and position alone would also match figure labels. Both identifier
// formats have a version suffix, and the stamp ends with its publication date.
const ARCHIVE_STAMP =
  /^[\p{L}][\p{L}\d.-]*:\s*(?:\d{4}\.\d{4,5}|[a-z][a-z.-]*\/\d{7})v\d+\s+(?:\[[\w.-]+\]\s+)?\d{1,2}\s+[a-z]{3}\s+\d{4}$/iu;

export function marginStampDrops(pages: PageLines[], seen?: Set<Run>): Drop[] {
  const drops: Drop[] = [];
  for (const page of pages) {
    if (!page.lines.length || !page.rotated.length) continue;
    let left = Infinity;
    let right = -Infinity;
    for (const { box } of page.lines) {
      left = Math.min(left, box.x);
      right = Math.max(right, box.x + box.width);
    }
    for (const run of page.rotated) {
      if (
        run.angle === undefined ||
        Math.abs(Math.abs(normaliseAngle(run.angle)) - 90) > ROTATION_TOL ||
        !ARCHIVE_STAMP.test(run.text.trim())
      )
        continue;
      const box = turnedBox(run);
      if (box.x < right && box.x + box.width > left) continue;
      if (
        page.floats?.some(
          ({ box: float }) =>
            box.x < float.x + float.width &&
            box.x + box.width > float.x &&
            box.y < float.y + float.height &&
            box.y + box.height > float.y,
        )
      )
        continue;
      seen?.add(run);
      drops.push({
        rule: "W-1600",
        kind: "margin-stamp",
        pageIndex: page.index,
        text: run.text,
        size: run.size,
        edge: true,
      });
    }
  }
  return drops;
}

/** W-1853: pieces of one turned line further apart than this (in its sizes) are words apart. */
const TURNED_SPACE_EM = 0.15;

/**
 * W-1853: every turned run that is in no picture of the book and was not written or named
 * already (`seen`): sideways running heads, licence lines, tabs and stamps, and any text no rule
 * placed. The runs of one turned line are one drop.
 */
export function turnedTextDrops(pages: PageLines[], seen: Set<Run>): Drop[] {
  const drops: Drop[] = [];
  for (const page of pages) {
    let last: { run: Run; end: number; across: number; drop: Drop } | undefined;
    for (const run of page.rotated) {
      if (!run.text.trim() || seen.has(run)) continue;
      const box = turnedBox(run);
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const drawn = page.floats?.some((f) => {
        const b = f.crop ?? f.box;
        return !f.grid && x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height;
      });
      if (drawn) continue;
      // Places along and across the line, as it is read.
      const angle = run.angle === undefined ? -90 : run.angle;
      const t = (angle * Math.PI) / 180;
      const start = run.x * Math.cos(t) - run.baseline * Math.sin(t);
      const across = run.x * Math.sin(t) + run.baseline * Math.cos(t);
      const end = start + run.width;
      const gap = last ? start - last.end : 0;
      if (
        last &&
        last.run.angle === run.angle &&
        Math.abs(last.across - across) <= 0.2 * run.size &&
        gap >= -0.5 * run.size &&
        gap <= 2 * run.size
      ) {
        last.drop.text += `${gap > TURNED_SPACE_EM * run.size ? " " : ""}${run.text}`;
        last = { ...last, run, end };
        continue;
      }
      const quarter = Math.abs(Math.abs(normaliseAngle(angle)) - 90) <= ROTATION_TOL;
      const edge =
        x <= LEDGER_EDGE_SHARE * page.width ||
        x >= (1 - LEDGER_EDGE_SHARE) * page.width ||
        y <= LEDGER_EDGE_SHARE * page.height ||
        y >= (1 - LEDGER_EDGE_SHARE) * page.height;
      const drop: Drop = {
        rule: "W-1853",
        kind: quarter ? "sideways-text" : "turned-text",
        pageIndex: page.index,
        text: run.text,
        size: run.size,
        ...(edge ? { edge } : {}),
      };
      drops.push(drop);
      last = { run, end, across, drop };
    }
  }
  return drops;
}

/** Drops for S5's furniture lines (not floats: their text is drawn in the float's picture). */
export function furnitureDrops(
  pages: Array<{ index: number; height?: number; lines: Line[] }>,
): Drop[] {
  const out: Drop[] = [];
  for (const p of pages)
    for (const l of p.lines)
      if (l.furniture && l.furniture !== "float" && !l.floatTail && l.text.trim())
        out.push({
          rule: l.furnitureRule ?? "W-20",
          kind: l.furniture,
          pageIndex: p.index,
          text: l.text,
          size: l.size,
          ...(p.height &&
          (l.box.y + l.box.height <= LEDGER_EDGE_SHARE * p.height ||
            l.box.y >= (1 - LEDGER_EDGE_SHARE) * p.height)
            ? { edge: true }
            : {}),
        });
  return out;
}

/** One drop for a page whose (body) lines a rule took out whole. */
export function pageDrop(rule: string, kind: string, pageIndex: number, lines: Line[]): Drop[] {
  const text = lines
    .map((l) => l.text)
    .filter((t) => t.trim())
    .join("\n");
  if (!text) return [];
  const size = Math.max(0, ...lines.map((l) => l.size));
  return [{ rule, kind, pageIndex, text, size, wholePage: true }];
}

export function ledgerReport(
  drops: Drop[],
  bodySize?: number,
  images: ImageDrop[] = [],
  inlineImages = 0,
): LedgerReport {
  const sorted = [...drops].sort((a, b) => a.pageIndex - b.pageIndex);
  const rules: LedgerReport["rules"] = {};
  let total = 0;
  for (const d of sorted) {
    const n = words(d.text);
    total += n;
    const r = rules[d.rule] ?? { kind: d.kind, drops: 0, words: 0 };
    r.drops++;
    r.words += n;
    rules[d.rule] = r;
  }
  return {
    rules,
    drops: sorted.length,
    words: total,
    sample: sorted.slice(0, LEDGER_SAMPLE_MAX).map((d) => ({
      rule: d.rule,
      kind: d.kind,
      page: d.pageIndex + 1,
      text: d.text.replace(/\s+/g, " ").slice(0, 120),
    })),
    ...(bodySize ? { bodySize } : {}),
    ...imagePart(images, inlineImages),
  };
}

function imagePart(images: ImageDrop[], inline: number): Partial<LedgerReport> {
  if (!images.length && !inline) return {};
  const by: Record<string, number> = {};
  for (const d of images) by[d.reason] = (by[d.reason] ?? 0) + 1;
  if (inline) by.inline = inline;
  const lost = images.filter((d) => LOST_IMAGE.has(d.reason));
  return {
    images: by,
    ...(lost.length
      ? {
          lostImages: lost
            .slice(0, LEDGER_SAMPLE_MAX)
            .map((d) => ({ page: d.pageIndex + 1, id: d.id, reason: d.reason })),
        }
      : {}),
  };
}
