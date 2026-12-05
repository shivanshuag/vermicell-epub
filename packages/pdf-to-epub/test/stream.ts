// Hand-built lines, blocks and book statistics for the whole-book passes (S12–S14).

import { lineJoin } from "../src/stages/s13-hyphenation.ts";
import type {
  BookStats,
  HeadingBlock,
  Inline,
  Line,
  MarginStats,
  ParagraphBlock,
} from "../src/types.ts";

export interface LineOpts {
  page?: number;
  size?: number;
  /** Width; by default half an em per character. */
  width?: number;
  bold?: boolean;
  italic?: boolean;
}

/** A line whose top is at `y`. */
export function line(text: string, x: number, y: number, opts: LineOpts = {}): Line {
  const size = opts.size ?? 10;
  const width = opts.width ?? [...text].length * size * 0.5;
  const style = {
    bold: !!opts.bold,
    italic: !!opts.italic,
    mono: false,
    smallCaps: false,
    math: false,
  };
  return {
    pageIndex: opts.page ?? 0,
    runs: [
      {
        text,
        x,
        y,
        width,
        height: size,
        baseline: y + 0.8 * size,
        size,
        font: "f1",
        style,
        dir: "ltr",
        order: 0,
        gapBefore: "none",
      },
    ],
    text,
    box: { x, y, width, height: size },
    baseline: y + 0.8 * size,
    size,
    dir: "ltr",
    row: 0,
    tabBefore: false,
  };
}

/** Joins lines into paragraph content the way S9 does (W-40, with W-50 join markers). */
export function joinLines(lines: Line[]): Inline[] {
  const out: Inline[] = [];
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    if (prev) {
      const join = lineJoin(prev.text, l.text);
      out.push(join ?? { kind: "text", text: " " });
    }
    out.push({ kind: "text", text: l.text.trim() });
  });
  return out;
}

let counter = 0;

export function para(lines: Line[], attrs: Partial<ParagraphBlock> = {}): ParagraphBlock {
  return {
    kind: "paragraph",
    id: `p${++counter}`,
    pageIndex: lines[0]?.pageIndex ?? 0,
    box: lines[0]?.box,
    lines,
    content: joinLines(lines),
    ...attrs,
  };
}

/** A paragraph of plain text with no geometry. */
export function textPara(text: string, page = 0): ParagraphBlock {
  return {
    kind: "paragraph",
    id: `p${++counter}`,
    pageIndex: page,
    content: [{ kind: "text", text }],
  };
}

/** A heading candidate (S10 output) from its lines. */
export function candidate(lines: Line[], attrs: Partial<HeadingBlock> = {}): HeadingBlock {
  const content = joinLines(lines);
  return {
    kind: "heading",
    id: `h${++counter}`,
    pageIndex: lines[0]?.pageIndex ?? 0,
    box: lines[0]?.box,
    lines,
    level: 1,
    content,
    navLabel: lines.map((l) => l.text).join(" "),
    chapterStart: false,
    source: "style",
    align: "center",
    ...attrs,
  };
}

/** The text of an inline list, with page markers as "|n|" and join markers as "^". */
export function show(inlines: Inline[]): string {
  return inlines
    .map((i) =>
      i.kind === "text"
        ? i.text
        : i.kind === "page"
          ? `|${i.pageIndex}|`
          : i.kind === "join"
            ? "^"
            : "",
    )
    .join("");
}

/** Body 10 pt, line pitch 12, text block 50–350 × 60–540, indented 15 pt. */
export function stats(overrides: Partial<BookStats> = {}): BookStats {
  const m: MarginStats = { left: 50, indent: 65, right: 350, width: 300 };
  return {
    bodySize: 10,
    bodyFont: "f1",
    bodyItalic: false,
    linePitch: 12,
    paraPitch: 12,
    spaced: false,
    odd: m,
    even: m,
    pages: {},
    bodyTop: { odd: 60, even: 60 },
    bodyBottom: { odd: 540, even: 540 },
    ...overrides,
  };
}
