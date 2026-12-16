// W-150 drop ledger: every rule that leaves PDF text out of the book says what it left out,
// with its rule id and page. The report carries counts per rule and a capped sample; the full
// list goes to `inspect("ledger")`, so a checker can tell a deliberate drop from lost text
// (missing = PDF words − EPUB words − ledger). The ledger never changes the EPUB.

import { LEDGER_SAMPLE_MAX } from "../constants.ts";
import type { Line } from "../types.ts";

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
  /** A line in the page's outer LEDGER_EDGE_SHARE, top or bottom, where furniture sits. */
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
