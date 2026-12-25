// W-2115 The lettered panels of a figure. Called when a page's floats are found, before their
// pictures are cut, and again when they are placed among the blocks.

import type {
  Block,
  BookStats,
  Box,
  FigureBlock,
  FloatRegion,
  Inline,
  Line,
  ListBlock,
  ListItem,
  PageLines,
} from "../types.ts";
import { inlineContent } from "./s11-inline-styles.ts";
import { linesToInlines } from "./s18-inlines.ts";

/** W-2115: a figure is taken apart by its letters when it has this many panels or more. */
const PANELS_MIN = 3;
/** W-2115: a label stands at most this far under its picture (× the label's size). */
const PANEL_LABEL_GAP = 2.5;
/** W-2115: the lines of one label are at most this far apart, baseline to baseline (× the size). */
const PANEL_LABEL_PITCH = 1.6;
/** W-2115: a label's next line is at most this much wider than its first (×): no caption. */
const PANEL_LABEL_WIDER = 1.5;
/** W-2115: the parts of a drawn panel are at most this far apart (× the label's size). */
const PANEL_INK_GAP = 2.5;
/** W-2115: words that make a line in the way of a panel the page's text. */
const PANEL_TEXT_WORDS = 6;

/** W-2115: a panel whose drawing was not read has at least this many words and marks. */
const PANEL_WORDS_MIN = 5;

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const middle = (b: Box) => b.x + b.width / 2;
const xOverlap = (a: Box, b: Box) => Math.min(right(a), right(b)) - Math.max(a.x, b.x);
const union = (bs: Box[]): Box => {
  const x = Math.min(...bs.map((b) => b.x));
  const y = Math.min(...bs.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...bs.map(right)) - x,
    height: Math.max(...bs.map(bottom)) - y,
  };
};
const centreIn = (l: Box, b: Box) => {
  const x = middle(l);
  const y = l.y + l.height / 2;
  return x >= b.x && x <= right(b) && y >= b.y && y <= bottom(b);
};
const wordsOf = (l: Line) => (l.text.match(/\p{L}{2,}/gu) ?? []).length;

interface Label {
  /** The letters' places in the alphabet: more than one when a line holds two labels. */
  letters: number[];
  line: Line;
  lines: Line[];
}

/** "(b) PV array", or "(f) one (g) another" when two labels were read as one line. */
function lettersOf(text: string): number[] {
  const t = text.trim();
  if (!/^\([a-z]\)(?:\s|$)/u.test(t)) return [];
  const out: number[] = [];
  for (const m of t.matchAll(/(?:^|\s)\(([a-z])\)(?=\s|$)/gu)) {
    const n = (m[1] as string).charCodeAt(0) - 97;
    if (out.length && n !== (out.at(-1) as number) + 1) break;
    out.push(n);
  }
  return out;
}

interface Panel {
  label: Label;
  box: Box;
  raster: boolean;
}

/** The labels of the page, each with its second line, parted into runs of following letters. */
function labelRuns(page: PageLines): Label[][][] {
  const free = page.lines.filter(
    (l) => l.text.trim() && !l.caption && (!l.furniture || l.furniture === "float"),
  );
  const heads = free.flatMap((line): Label[] => {
    const letters = lettersOf(line.text);
    return letters.length ? [{ letters, line, lines: [line] }] : [];
  });
  heads.sort((a, b) => a.line.baseline - b.line.baseline || a.line.box.x - b.line.box.x);
  const rows: Label[][] = [];
  for (const h of heads) {
    const row = rows.at(-1);
    const first = row?.[0];
    if (row && first && h.line.baseline - first.line.baseline <= 0.5 * h.line.size) row.push(h);
    else rows.push([h]);
  }
  const runs: Label[][][] = [];
  let last: Label | undefined;
  for (const row of rows) {
    row.sort((a, b) => a.line.box.x - b.line.box.x);
    const follows =
      !!last &&
      row[0]?.letters[0] === (last.letters.at(-1) as number) + 1 &&
      Math.abs(row[0].line.size - last.line.size) <= 0.5;
    if (follows) runs.at(-1)?.push(row);
    else runs.push([row]);
    last = row.at(-1);
  }
  for (const h of heads)
    for (let at = h.line; ; ) {
      const next = free.find(
        (l) =>
          !h.lines.includes(l) &&
          !lettersOf(l.text).length &&
          l.baseline > at.baseline + 0.5 &&
          l.baseline - at.baseline <= PANEL_LABEL_PITCH * at.size &&
          Math.abs(l.size - at.size) <= 0.5 &&
          middle(l.box) > h.line.box.x - at.size &&
          middle(l.box) < right(h.line.box) + at.size &&
          l.box.width <= PANEL_LABEL_WIDER * h.line.box.width,
      );
      if (!next) break;
      h.lines.push(next);
      at = next;
    }
  // Every letter in its turn, and rows of them.
  return runs.filter((rows) => {
    const letters = rows.flat().flatMap((l) => l.letters);
    return (
      letters.length >= PANELS_MIN &&
      rows.length >= 2 &&
      rows.some((r) => r.length >= 2) &&
      letters.every((n, i) => i === 0 || n === (letters[i - 1] as number) + 1)
    );
  });
}

/** What is drawn over each label, up to the row before or the page's text. */
function panelsOver(
  page: PageLines,
  rows: Label[][],
  regions: FloatRegion[],
  B: number,
): Panel[] | undefined {
  const own = new Set(rows.flat().flatMap((l) => l.lines));
  const text = page.lines.filter(
    (l) => !own.has(l) && l.size >= 0.95 * B && wordsOf(l) >= PANEL_TEXT_WORDS,
  );
  const ink = [
    ...page.images.map((im) => ({ box: im.box, raster: true })),
    // A region holds what is drawn and its upright text; one that reaches a label is no panel.
    ...regions
      .filter((r) => r.kind === "figure" && ![...own].some((l) => overlaps(l.box, r.box)))
      .map((r) => ({ box: r.box, raster: false })),
    ...(page.paths ?? []).filter((p) => !p.furniture).map((p) => ({ box: p.box, raster: false })),
    ...page.lines
      .filter((l) => !own.has(l) && !text.includes(l) && !l.caption && l.text.trim())
      .map((l) => ({ box: l.box, raster: false })),
  ].sort((a, b) => bottom(b.box) - bottom(a.box));
  const clear = (box: Box) => !text.some((l) => overlaps(l.box, box));
  const grid: Array<Array<{ label: Label; box?: Box; raster: boolean }>> = [];
  let limit = Number.NEGATIVE_INFINITY;
  for (const row of rows) {
    const cells = row.map((label, i) => {
      const at = label.line;
      const before = row[i - 1]?.line.box;
      const after = row[i + 1]?.line.box;
      const from = before ? (right(before) + at.box.x) / 2 : Number.NEGATIVE_INFINITY;
      const to = after ? (right(at.box) + after.x) / 2 : Number.POSITIVE_INFINITY;
      return ink.filter(
        ({ box: b }) =>
          middle(b) > from &&
          middle(b) < to &&
          b.y >= limit - 1 &&
          bottom(b) <= at.box.y + 0.5 * at.size,
      );
    });
    const made = row.map((label, i): { label: Label; box?: Box; raster: boolean } => {
      const at = label.line;
      let box: Box | undefined;
      let raster = false;
      for (const { box: b, raster: photo } of cells[i] ?? []) {
        const near = box
          ? bottom(b) >= box.y - PANEL_INK_GAP * at.size
          : at.box.y - bottom(b) <= PANEL_LABEL_GAP * at.size;
        if (!near) break;
        const grown: Box = box ? union([box, b]) : b;
        if (!clear(grown)) break;
        box = grown;
        raster ||= photo;
      }
      return { label, raster, ...(box ? { box } : {}) };
    });
    // A drawing past the most paths read of a page shows only its words: it is as high as the
    // panel beside it.
    const beside = made.flatMap((m) => (m.box ? [m.box] : []));
    let high = beside.length ? union(beside) : undefined;
    // Or as the row before it stands over its labels.
    const above = grid.at(-1);
    if (!high && above?.[0]?.box && row[0]) {
      const was = union(above.flatMap((m) => (m.box ? [m.box] : [])));
      high = { ...was, y: was.y + row[0].line.baseline - above[0].label.line.baseline };
    }
    if (!high) return undefined;
    for (const [i, m] of made.entries()) {
      if (m.box) continue;
      const words = (cells[i] ?? []).filter(
        ({ box: b }) => b.y >= high.y - m.label.line.size && bottom(b) <= bottom(high) + 1,
      );
      if (words.length < PANEL_WORDS_MIN) return undefined;
      m.box = { ...union(words.map((w) => w.box)), y: high.y, height: high.height };
      // As wide as the panel above it or below it.
      const wide = [...grid, made]
        .flat()
        .find(
          (o) =>
            o !== m &&
            o.box &&
            Math.abs(middle(o.label.line.box) - middle(m.label.line.box)) <= 2 * o.label.line.size,
        )?.box;
      if (wide) m.box = { ...union([m.box, { ...wide, y: high.y, height: high.height }]) };
      if (!clear(m.box)) return undefined;
    }
    grid.push(made);
    limit = Math.max(...row.flatMap((l) => l.lines.map((q) => bottom(q.box))));
  }
  const out: Panel[] = [];
  for (const { label, box, raster } of grid.flat()) {
    const at = label.line;
    if (!box || box.width < 4 * at.size || box.height < 2 * at.size) return undefined;
    // The label stands under its own picture, not beside it.
    if (xOverlap(box, at.box) < 0.5 * Math.min(box.width, at.box.width)) return undefined;
    out.push({ label, box, raster });
  }
  // Pictures that reach into each other are one drawing.
  if (out.some((p, i) => out.slice(i + 1).some((q) => overlaps(p.box, q.box)))) return undefined;
  return out;
}

/**
 * W-2115: a figure printed as rows of panels, each with its letter under it, whose pictures and
 * labels came out as several regions. Each panel becomes a figure of its own, from the row above
 * it to its label, so that no picture holds another one's label; `placeLetteredPanels` puts them
 * in the order of their letters, each with its label. A figure that is one picture stays one.
 */
export function letteredPanels(page: PageLines, regions: FloatRegion[], B: number): void {
  for (const rows of labelRuns(page)) {
    const panels = panelsOver(page, rows, regions, B);
    if (!panels) continue;
    const all = union(panels.map((p) => p.box));
    const labels = panels.flatMap((p) => p.label.lines);
    const area = union([all, ...labels.map((l) => l.box)]);
    const old = regions.filter((r) => panels.some((p) => overlaps(p.box, r.box)));
    if (old.some((r) => panels.every((p) => centreIn(p.box, r.box)))) continue;
    if (old.some((r) => r.kind !== "figure" || r.grid || !within(r.box, area, B))) continue;
    const captioned = old.filter((r) => r.caption?.length);
    const caption = captioned[0]?.caption;
    if (captioned.length > 1 || (caption && (caption[0] as Line).box.y < bottom(all))) continue;
    for (const r of old) {
      regions.splice(regions.indexOf(r), 1);
      for (const l of page.lines) {
        if (l.float === r.id) {
          l.float = undefined;
          if (l.furniture === "float") l.furniture = undefined;
        }
        if (l.caption === r.id) l.caption = undefined;
      }
    }
    let n = Math.max(0, ...regions.map((r) => Number(/\d+$/.exec(r.id)?.[0] ?? 0)));
    const group = `panels-p${page.index + 1}-${n + 1}`;
    for (const [i, p] of panels.entries()) {
      const id = `float-p${page.index + 1}-${++n}`;
      const inside = page.lines.filter(
        (l) => !labels.includes(l) && !l.caption && centreIn(l.box, p.box),
      );
      for (const l of inside) {
        l.float = id;
        l.furniture = "float";
      }
      for (const l of p.label.lines) l.caption = id;
      const region: FloatRegion = {
        id,
        pageIndex: page.index,
        kind: "figure",
        box: p.box,
        text: inside
          .map((l) => l.text)
          .join(" ")
          .replace(/\s+/g, " ")
          .trim(),
        panel: { group, label: p.label.lines },
      };
      if (p.raster) region.raster = true;
      if (caption && i === panels.length - 1) {
        region.caption = caption;
        for (const l of caption) l.caption = id;
      }
      regions.push(region);
    }
  }
}

const overlaps = (a: Box, b: Box) =>
  xOverlap(a, b) > 1 && Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y) > 1;
const within = (a: Box, b: Box, by: number) =>
  a.x >= b.x - by && a.y >= b.y - by && right(a) <= right(b) + by && bottom(a) <= bottom(b) + by;

/** The line, or the part of it that a list made an item of ("(f) one (g) another"). */
const same = (l: Line, o: Line) =>
  l === o ||
  (l.pageIndex === o.pageIndex &&
    Math.abs(l.box.y - o.box.y) < 0.5 &&
    l.box.x > o.box.x - 0.5 &&
    l.box.x < right(o.box));

/** A list's items, those of the lists in it too. */
const itemsOf = (list: ListBlock): ListItem[] =>
  list.items.flatMap((i) => [i, ...(i.children ? itemsOf(i.children) : [])]);

/** A block's lines. Lists joined into one, or set in an item, keep them only with their items. */
const linesOf = (b: Block): Line[] =>
  b.kind === "list" && itemsOf(b).every((i) => i.lines)
    ? itemsOf(b).flatMap((i) => i.lines ?? [])
    : (b.lines ?? []);

/** The page numbers a block carries, to be kept when it goes. */
const pagesOf = (b: Block) => [
  ...(b.pageMarkers ?? []),
  ...(b.kind === "paragraph"
    ? b.content
    : b.kind === "list"
      ? itemsOf(b).flatMap((i) => i.content)
      : b.kind === "verse"
        ? b.rows.flat()
        : []
  ).flatMap((i) => (i.kind === "page" ? [{ pageIndex: i.pageIndex, label: i.label }] : [])),
];

/** W-2115: a group's figures one after the other, each with its label for a caption. */
export function placeLetteredPanels(
  blocks: Block[],
  floats: FloatRegion[],
  stats?: BookStats,
): Block[] {
  let out = blocks;
  const groups = new Map<string, FloatRegion[]>();
  for (const f of floats)
    if (f.panel) groups.set(f.panel.group, [...(groups.get(f.panel.group) ?? []), f]);
  for (const panels of groups.values()) {
    const figures = panels.map((p) =>
      out.find((b): b is FigureBlock => b.kind === "figure" && b.id === p.id),
    );
    if (figures.some((f) => !f)) continue;
    // The blocks that hold these labels and nothing else, whatever S9 made of them: paragraphs,
    // the items of a list, a label's second line set as a quotation.
    const labels = panels.flatMap((p) => p.panel?.label ?? []);
    const held = (b: Block) =>
      (b.kind === "paragraph" || b.kind === "list" || b.kind === "verse") &&
      linesOf(b).length > 0 &&
      linesOf(b).every((l) => labels.some((o) => same(l, o)));
    const gone = out.filter(held);
    const lines = gone.flatMap(linesOf);
    if (!labels.every((l) => lines.some((o) => same(o, l)))) continue;
    const pages = gone.flatMap(pagesOf);
    const next = out.filter((b) => !gone.includes(b));
    const captions = panels.map(({ panel }) =>
      stats
        ? inlineContent(panel?.label ?? [], stats)
        : linesToInlines(panel?.label ?? [], 0, true),
    );
    const first = Math.min(...figures.map((f) => next.indexOf(f as FigureBlock)));
    const done = figures.map((f, i): FigureBlock => {
      const fig = f as FigureBlock;
      const label = captions[i] as Inline[];
      const caption = fig.caption ? [...label, { kind: "break" } as Inline, ...fig.caption] : label;
      // A page's number that stood by a label goes before the first panel.
      if (i > 0 || !pages.length) return { ...fig, caption };
      return { ...fig, caption, pageMarkers: [...(fig.pageMarkers ?? []), ...pages] };
    });
    const rest = next.filter((b) => !figures.includes(b as FigureBlock));
    // With a caption, where that stood; else at the first of them.
    const end = figures.findIndex((f) => f?.caption);
    const at = end >= 0 ? next.indexOf(figures[end] as FigureBlock) : first;
    const before = next.slice(0, at).filter((b) => rest.includes(b)).length;
    out = [...rest.slice(0, before), ...done, ...rest.slice(before)];
  }
  return out;
}
