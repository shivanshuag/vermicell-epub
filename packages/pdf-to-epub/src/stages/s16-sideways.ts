// W-1850/W-1851 Tables and captioned figures printed sideways on a page of upright text. After
// S16 has found the upright page's floats, the lines of s2-sideways.ts are looked through for
// floats as an upright page's are; each one kept is a float of the page, written after the text
// it stands in, with its text upright.

import { ROTATION_TOL } from "../constants.ts";
import type { EpubImage } from "../epub/model.ts";
import type {
  Block,
  Box,
  FloatRegion,
  Line,
  PageLines,
  PageRenderer,
  ParagraphBlock,
  Run,
  TableGrid,
} from "../types.ts";
import { normaliseAngle } from "./s1-page-triage.ts";
import { type SidewaysLines, turnBox, turnBoxBack } from "./s2-sideways.ts";
import { inlinesText } from "./s14-headings.ts";
import {
  CAPTION_START,
  detectPageFloats,
  type FloatMetrics,
  floatsAfterSentence,
  insertAt,
  placeFloats,
  turnedBox,
  union,
} from "./s16-floats.ts";
import { linesToInlines } from "./s18-inlines.ts";

/** W-1850: a line this near a sideways table (in its sizes) is one of its notes. */
const NOTE_REACH_EM = 3;
/** W-1850: fewer lines than this under a caption with no rules found are no table. */
const TABLE_MIN_LINES = 4;
/** W-1850: a picture's padding round what it shows, points. */
const PAD_PT = 3;

/** W-2061: fewer turned lines than this are a running head, a stamp or a label, not a paragraph. */
const PROSE_MIN_LINES = 3;
/** W-2061: a paragraph's lines start at most this far (in their sizes) below one another. */
const PROSE_PITCH_EM = 2;
/** W-2061: text smaller than this (× B) is a stamp, a credit or a licence line. */
const PROSE_MIN_SIZE = 0.85;
/** W-2061: a line of a paragraph, but for its last, fills this share of the widest one. */
const PROSE_FILL = 0.7;
/** W-2061, W-2062: letters of a sentence that only running text has; labels and titles end sooner. */
const SENTENCE_LETTERS = 120;
/** W-2061, W-2062: a Han, kana or Hangul sign says as much as this many letters. */
const LETTERS_PER_SIGN = 3;

const TABLE_CAPTION = /^(?:tab|cuadro|quadro)/iu;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const middle = (b: Box) => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
/** Whether the middle of `b` lies in `o`. */
export const centred = (b: Box, o: Box, by = 0): boolean => {
  const m = middle(b);
  return m.x >= o.x - by && m.x <= right(o) + by && m.y >= o.y - by && m.y <= bottom(o) + by;
};
const xOverlap = (a: Box, b: Box) => Math.min(right(a), right(b)) - Math.max(a.x, b.x);
const yOverlap = (a: Box, b: Box) => Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);

/** One table, figure or caption printed sideways, to be written into the book. */
export interface SidewaysFloat {
  turn: 90 | 270;
  /** The region on the turned page; none for a caption whose figure is upright or not found. */
  region?: FloatRegion;
  caption: Line[];
  /** Where it stands on the page as it is read. */
  box: Box;
  /** The page's turned runs it shows. */
  runs: Run[];
  /** W-2061: a paragraph, and where it stands to the rest of the page as it is printed. */
  prose?: "before" | "after" | "beside";
}

/** W-2061, W-2062: whether a text holds a whole sentence of running text. */
export function holdsSentence(text: string): boolean {
  return (text.match(/[^.!?。！？؟।]+[.!?。！？؟।]/gu) ?? []).some((s) => {
    const letters = s.match(/\p{L}/gu)?.length ?? 0;
    const signs = s.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/gu)?.length ?? 0;
    return letters + (LETTERS_PER_SIGN - 1) * signs >= SENTENCE_LETTERS;
  });
}

/** W-2061: the paragraphs among lines that no float took. */
export function turnedProse(lines: Line[], bodySize: number): Line[][] {
  const stacks: Line[][] = [];
  for (const l of [...lines].sort((a, b) => a.box.y - b.box.y)) {
    if (l.size < PROSE_MIN_SIZE * bodySize) continue;
    const stack = stacks.find((s) => {
      const last = s.at(-1) as Line;
      const step = l.box.y - last.box.y;
      return (
        Math.abs(l.size - last.size) <= 0.1 * last.size &&
        step > 0.5 * l.size &&
        step <= PROSE_PITCH_EM * l.size &&
        xOverlap(l.box, last.box) >= 0.5 * Math.min(l.box.width, last.box.width)
      );
    });
    if (stack) stack.push(l);
    else stacks.push([l]);
  }
  return stacks.filter((s) => {
    const text = s.map((l) => l.text).join(" ");
    const letters = text.match(/[\p{L}\p{M}]/gu)?.length ?? 0;
    const widest = Math.max(...s.map((l) => l.box.width));
    return (
      s.length >= PROSE_MIN_LINES &&
      s.slice(0, -1).every((l) => l.box.width >= PROSE_FILL * widest) &&
      // Words, not rows of numbers, and no label or cell set in three lines.
      2 * letters >= text.replace(/\s/g, "").length &&
      holdsSentence(text)
    );
  });
}

/** The signs of a text and how often each stands in it, spaces aside. */
function signs(texts: string[]): string {
  return [...texts.join("").normalize("NFKC").replace(/\s+/gu, "")].sort().join("");
}

/**
 * W-1850: whether a table's cells, notes and caption hold exactly the signs of the runs printed
 * there: a sign more or less, and the table is drawn instead.
 */
export function gridComplete(region: FloatRegion, caption: Line[], runs: Run[]): boolean {
  const grid = region.grid;
  if (!grid) return false;
  const lines = [
    ...caption,
    ...(grid.lead ?? []),
    ...(grid.notes ?? []),
    ...grid.rows.flatMap((row) => row.flatMap((c) => c.lines)),
  ];
  return signs(lines.map((l) => l.text)) === signs(runs.map((r) => r.text));
}

/**
 * W-1850: whether a table's rows are cut inside a cell: a row with an empty cell, and one that
 * goes on in lower case or in a bracket from the cell over it. Such a table is drawn.
 */
export function rowsCut(grid: TableGrid): boolean {
  const text = (c: { lines: Line[] } | undefined) =>
    (c?.lines ?? [])
      .map((l) => l.text)
      .join(" ")
      .trim();
  return grid.rows.some((row, i) => {
    const above = grid.rows[i - 1];
    if (!above || i <= grid.head || row.length !== above.length) return false;
    const cells = row.map(text);
    return (
      cells.includes("") &&
      cells.some((t, j) => /^(?:\p{Ll}{2,}\s|\()/u.test(t) && !/^$|[.!?;]$/u.test(text(above[j])))
    );
  });
}

/**
 * W-1850/W-1851: the tables and captioned figures among a page's sideways lines. Axis titles and
 * labels of an upright figure lie in its float and are left there; a region with upright text in
 * it is not turned. Adds each region's place to the page's floats and takes its runs out of the
 * page's turned ones.
 */
export function findSidewaysFloats(
  page: PageLines,
  sideways: SidewaysLines[],
  m: FloatMetrics,
): SidewaysFloat[] {
  const found: SidewaysFloat[] = [];
  const { width, height } = page;
  for (const { turn, page: source } of sideways) {
    const real = (b: Box) => turnBoxBack(b, turn, width, height);
    const upright = page.lines.filter((l) => l.text.trim() && l.furniture !== "page-number");
    // An upright float holds its own labels, unless it is nothing but this sideways text.
    const own = (page.floats ?? []).filter(
      (f) => f.caption?.length || upright.some((l) => l.float === f.id || centred(l.box, f.box)),
    );
    const lines = source.lines.filter(
      (l) => l.text.trim() && !own.some((f) => centred(real(l.box), f.crop ?? f.box)),
    );
    if (!lines.length) continue;
    const outside = <T extends { box: Box }>(list: T[]) =>
      list.filter((x) => !own.some((f) => centred(real(x.box), f.crop ?? f.box, 2)));
    // Upright text in the drawing means the drawing is upright.
    const drawn = (b: Box) =>
      upright.some((l) => !l.furniture && centred(l.box, real(b))) ||
      page.images.some((im) => im.box.width >= 0.9 * width && im.box.height >= 0.9 * height);
    const view: PageLines = {
      ...source,
      lines,
      images: outside(source.images),
      paths: outside(source.paths ?? []),
    };
    const floats = detectPageFloats(view, m);
    const used = new Set<Line>();
    const put = (
      region: FloatRegion | undefined,
      caption: Line[],
      extra: Line[],
      prose?: SidewaysFloat["prose"],
    ) => {
      const boxes = [...(region ? [region.box] : []), ...caption, ...extra].map((x) =>
        "runs" in x ? x.box : x,
      );
      const box = real(union(boxes));
      const mine = page.rotated.filter((r) => {
        const angle = r.angle === undefined ? 0 : normaliseAngle(r.angle);
        return (
          Math.abs(angle - (turn === 90 ? 90 : -90)) <= ROTATION_TOL &&
          boxes.some((b) => centred(turnBox(turnedBox(r), turn, width, height), b, 1))
        );
      });
      const n = (page.floats ?? []).length + 1;
      if (region) {
        if (region.grid && extra.length)
          region.grid.notes = [...(region.grid.notes ?? []), ...extra];
        if (region.grid && (rowsCut(region.grid) || !gridComplete(region, caption, mine)))
          region.grid = undefined;
        region.id = `float-p${page.index + 1}-s${n}`;
        region.caption = caption.length ? caption : undefined;
        if (!region.grid) {
          const b = union([region.box, ...extra.map((l) => l.box)]);
          // The caption is text; it is not drawn again where it stands clear of the picture.
          let top = b.y - PAD_PT;
          let foot = bottom(b) + PAD_PT;
          for (const c of caption) {
            if (bottom(c.box) <= b.y + 1) top = Math.max(top, bottom(c.box));
            if (c.box.y >= bottom(b) - 1) foot = Math.min(foot, c.box.y);
          }
          region.box = b;
          region.crop = {
            x: b.x - PAD_PT,
            y: top,
            width: b.width + 2 * PAD_PT,
            height: foot - top,
          };
          region.mask = region.keep = undefined;
        }
        page.floats = (page.floats ?? []).filter((f) => own.includes(f) || !centred(f.box, box, 0));
        // Its place on the page as it is read: text is set round it, its pictures are its own.
        page.floats.push({
          id: region.id,
          pageIndex: page.index,
          kind: region.kind,
          box,
          text: region.text,
          ...(region.grid ? { grid: region.grid } : {}),
        });
      }
      for (const l of [...caption, ...extra]) used.add(l);
      const taken = new Set(mine);
      page.rotated = page.rotated.filter((r) => !taken.has(r));
      found.push({ turn, region, caption, box, runs: mine, ...(prose ? { prose } : {}) });
    };

    for (const f of floats) {
      const caption = f.caption ?? [];
      if (f.kind === "equation" || !(caption.length || (f.kind === "table" && f.grid))) continue;
      if (drawn(f.box)) continue;
      const mine = lines.filter((l) => l.float === f.id && !caption.includes(l));
      for (const l of mine) used.add(l);
      // Notes and strays: lines set right under it, or beside it.
      const extra: Line[] = [];
      let reach = union([f.box, ...caption.map((l) => l.box)]);
      for (const l of [...lines].sort((a, b) => a.box.y - b.box.y)) {
        if (used.has(l) || caption.includes(l) || (l.float && l.float !== f.id)) continue;
        if (CAPTION_START.test(l.text) || f.grid?.notes?.includes(l)) continue;
        const beside =
          yOverlap(l.box, reach) > 0.5 * l.box.height &&
          Math.max(-xOverlap(l.box, reach), 0) <= NOTE_REACH_EM * l.size;
        const under =
          l.box.y >= f.box.y &&
          l.box.y - bottom(reach) <= NOTE_REACH_EM * l.size &&
          xOverlap(l.box, reach) > 0;
        if (!beside && !under) continue;
        extra.push(l);
        reach = union([reach, l.box]);
      }
      put(f, caption, extra);
    }
    // A caption no region was found for: what is set under a table's is drawn with it.
    for (const c of lines) {
      if (used.has(c) || !CAPTION_START.test(c.text.trim())) continue;
      const block: Line[] = [];
      let reach = c.box;
      for (const l of [...lines].sort((a, b) => a.box.y - b.box.y)) {
        if (l === c || used.has(l) || l.box.y < c.box.y) continue;
        if (CAPTION_START.test(l.text.trim())) break;
        if (l.box.y - bottom(reach) > NOTE_REACH_EM * l.size) continue;
        block.push(l);
        reach = union([reach, l.box]);
      }
      if (TABLE_CAPTION.test(c.text) && block.length >= TABLE_MIN_LINES && !drawn(reach)) {
        const text = block.map((l) => l.text).join("\n");
        const box = union(block.map((l) => l.box));
        put({ id: "", pageIndex: page.index, kind: "table", box, text }, [c], []);
        for (const l of block) used.add(l);
      } else if (!TABLE_CAPTION.test(c.text)) {
        // W-1851: a caption alone is text all the same, with the lines of its own size under it.
        const rest = block.filter((l) => Math.abs(l.size - c.size) <= 0.1 * c.size);
        put(undefined, [c, ...rest], []);
        for (const l of [c, ...rest]) used.add(l);
      }
    }
    // W-2061: running text, set the other way than the rest of the page.
    const left = lines.filter((l) => !used.has(l) && !l.float);
    for (const prose of turnedProse(left, m.bodySize)) {
      const box = union(prose.map((l) => l.box));
      if (drawn(box)) continue;
      const others = upright.map((l) => turnBox(l.box, turn, width, height));
      const place = others.every((o) => bottom(box) <= o.y + 1)
        ? "before"
        : others.every((o) => box.y >= bottom(o) - 1)
          ? "after"
          : "beside";
      put(undefined, prose, [], place);
    }
  }
  return found;
}

const paragraph = (id: string, pageIndex: number, box: Box, lines: Line[]): ParagraphBlock => ({
  kind: "paragraph",
  id,
  pageIndex,
  box,
  lines,
  content: linesToInlines(lines),
});

/** W-2025: a line this near (em) its paragraph's right edge fills the column. */
const FULL_LINE_EM = 2;

/** W-2025: running text (two lines or more) that stops at the end of a full line. */
function runsOn(b: Block | undefined): boolean {
  if (b?.kind !== "paragraph" || b.align === "center") return false;
  const last = b.lines?.at(-1);
  if (!last || (b.lines?.length ?? 0) < 2) return false;
  // The column's edge where the paragraph ends: that of its lines around the last one.
  const near = (b.lines ?? []).filter(
    (l) =>
      l.pageIndex === last.pageIndex &&
      l.box.x < last.box.x + last.box.width &&
      last.box.x < l.box.x + l.box.width,
  );
  const edge = Math.max(...near.map((l) => l.box.x + l.box.width));
  return near.length > 1 && last.box.x + last.box.width >= edge - FULL_LINE_EM * last.size;
}

/**
 * W-1850: the first place at or after `at` that is not inside a sentence. W-2025: running text
 * that stops with no full stop at the end of a full line goes on, whatever comes next: a heading,
 * the caption of the picture across the page, or a noun's capital. The place is then after the
 * first paragraph that ends its sentence, on that page or the next; with none, before the text.
 */
export function afterSentence(blocks: Block[], at: number): number {
  const text = (b: Block | undefined) =>
    b?.kind === "paragraph" ? inlinesText(b.content).trim() : "";
  const closed = (b: Block | undefined) => {
    const t = text(b).replace(/[”’"'»)\]}\s\p{So}]+$/u, "");
    return /[.!?…:;。！？।؟]$/u.test(t);
  };
  let from = at - 1;
  while (from >= 0 && blocks[from]?.kind === "figure") from--;
  const cut = blocks[from];
  if (cut && !closed(cut) && runsOn(cut)) {
    const page = ("lines" in cut && cut.lines?.at(-1)?.pageIndex) || cut.pageIndex;
    for (let i = at; i < blocks.length; i++) {
      const b = blocks[i] as Block;
      if (b.kind !== "note" && b.pageIndex > page + 1) break;
      if (closed(b)) return i + 1;
    }
    while (from > 0 && blocks[from - 1]?.kind === "heading") from--;
    return from;
  }
  for (let i = at; i < blocks.length; i++) {
    let before = i - 1;
    while (before >= 0 && blocks[before]?.kind === "figure") before--;
    let after = i;
    while (after < blocks.length && blocks[after]?.kind === "figure") after++;
    const open = !/(?:^|[.!?…:;。！？।؟])$/u.test(
      text(blocks[before]).replace(/[”’"'»)\]}]+$/u, ""),
    );
    if (!open || !/^\p{Ll}/u.test(text(blocks[after]))) return i;
  }
  return blocks.length;
}

/** W-2061: the paragraphs of a stack of lines; a new one starts at an indent after a full stop. */
function paragraphsOf(lines: Line[]): Line[][] {
  const edge = Math.min(...lines.map((l) => l.box.x));
  const out: Line[][] = [];
  for (const l of lines) {
    const last = out.at(-1)?.at(-1);
    const starts =
      last && l.box.x > edge + l.size && /[.!?…:;。！？।؟][”’"'»)\]]*$/u.test(last.text.trim());
    if (!last || starts) out.push([l]);
    else out.at(-1)?.push(l);
  }
  return out;
}

/** W-2061: where text above or below the rest of its page goes among the blocks. */
function proseAt(blocks: Block[], pageIndex: number, prose: "before" | "after"): number {
  const at = blocks.findIndex(
    (b) => b.kind !== "note" && b.pageIndex >= pageIndex + (prose === "after" ? 1 : 0),
  );
  if (at >= 0) return at;
  let end = blocks.length;
  while (end > 0 && blocks[end - 1]?.kind === "note") end--;
  return end;
}

/** W-2061: puts paragraphs at a place, one with the text before it when that breaks off there. */
function joinProse(blocks: Block[], at: number, made: ParagraphBlock[]): Block[] {
  const before = blocks[at - 1];
  const first = made[0];
  if (before?.kind !== "paragraph" || !first) return blocks.toSpliced(at, 0, ...made);
  const open = !/[.!?…:;。！？।؟][”’"'»)\]}\s]*$/u.test(inlinesText(before.content));
  if (!open || !/^\p{Ll}/u.test(inlinesText(first.content)))
    return blocks.toSpliced(at, 0, ...made);
  const content = [...before.content, { kind: "text" as const, text: " " }, ...first.content];
  return blocks.toSpliced(at - 1, 1, { ...before, content }, ...made.slice(1));
}

/** W-1850/W-1851: writes the floats found into the book, each after the text it stands in. */
export async function placeSideways(
  blocks: Block[],
  found: Array<SidewaysFloat & { pageIndex: number }>,
  options: { render?: PageRenderer; bodySize: number; overTime?: () => boolean },
): Promise<{
  blocks: Block[];
  images: Record<string, EpubImage>;
  placed: number;
  /** Floats that could not be drawn; their text is not in the book. */
  failed: Array<SidewaysFloat & { pageIndex: number }>;
  warnings: string[];
  stopped?: boolean;
}> {
  const images: Record<string, EpubImage> = {};
  const failed: Array<SidewaysFloat & { pageIndex: number }> = [];
  const warnings: string[] = [];
  let out = blocks;
  let placed = 0;
  for (const [n, s] of found.entries()) {
    const { pageIndex, region, caption, turn, box, prose } = s;
    if (prose) {
      const made = paragraphsOf(caption).map((lines, k) => {
        const p = paragraph(`sideways-p${pageIndex + 1}-${n + 1}-${k + 1}`, pageIndex, box, lines);
        return { ...p, lines: undefined };
      });
      const place = { id: "", pageIndex, kind: "figure" as const, box, text: "" };
      out =
        prose === "beside"
          ? out.toSpliced(afterSentence(out, insertAt(out, place)), 0, ...made)
          : joinProse(out, proseAt(out, pageIndex, prose), made);
      placed++;
      continue;
    }
    const words = caption.length
      ? [paragraph(`sideways-p${pageIndex + 1}-${n + 1}`, pageIndex, box, caption)]
      : [];
    let made: Block[] = words;
    if (region) {
      const render = options.render;
      const drawn = await placeFloats({
        blocks: words,
        floats: [region],
        render: render && ((i, o) => render(i, { ...o, turn })),
        bodySize: options.bodySize,
        // The region is as wide as the page it is turned on.
        columnWidth: () => region.box.width,
        overTime: options.overTime,
      });
      if (drawn.stopped) return { blocks: out, images, placed, failed, warnings, stopped: true };
      warnings.push(...drawn.warnings);
      if (!drawn.placed) failed.push(s);
      else Object.assign(images, drawn.images);
      made = drawn.blocks;
    }
    if (!made.length) continue;
    // On the page as it is read: later stages compare boxes with the upright page's.
    made = made.map((b) => ({ ...b, box, ...("lines" in b ? { lines: undefined } : {}) }) as Block);
    const place = { id: "", pageIndex, kind: "figure" as const, box, text: "" };
    const at = afterSentence(out, insertAt(out, place));
    out = floatsAfterSentence([...out.slice(0, at), ...made, ...out.slice(at)]);
    placed++;
  }
  return { blocks: out, images, placed, failed, warnings };
}
