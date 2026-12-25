// Step 1: wide tables. A table that fits the line stays a table; a wider one becomes one block per
// row, each cell a "Column: value" line labelled from the header row; a table used for layout
// (one column, no header) is unwrapped.

import {
  addClass,
  append,
  attr,
  childEls,
  clone,
  type El,
  el,
  findAll,
  insertBefore,
  local,
  type Node,
  parseXml,
  replaceWith,
  serialize,
  setAttr,
  text,
  textOf,
} from "./xml.ts";

export interface TableStats {
  /** Tables that fit and were left alone. */
  kept: number;
  /** Tables rewritten as row blocks. */
  rows: number;
  /** Layout tables unwrapped. */
  unwrapped: number;
  /** Per rewritten table: where, columns, and the width it needed in characters. */
  details: Array<{ where: string; columns: number; needed: number }>;
}

export const newTableStats = (): TableStats => ({ kept: 0, rows: 0, unwrapped: 0, details: [] });

/** Characters an image in a cell is counted as (it shrinks with its column). */
const IMAGE_CHARS = 6;
/** A photo in a cell (marked `data-kind="photo"`) is counted as half a line: smaller shows little. */
const PHOTO_CHARS = 20;
/** A column wants its longest word, and its text up to this many characters before wrapping. */
const COLUMN_SOFT_CHARS = 8;
/** Padding and rule between columns, in characters. */
const COLUMN_GAP_CHARS = 1.5;
/** Table text is set a little smaller than body text. */
const TABLE_FONT_SCALE = 0.9;

const BLOCKS = new Set([
  "p",
  "div",
  "figure",
  "figcaption",
  "ul",
  "ol",
  "li",
  "dl",
  "dt",
  "dd",
  "blockquote",
  "pre",
  "table",
  "section",
  "aside",
  "header",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
]);

interface Row {
  tr: El;
  section: "thead" | "tbody" | "tfoot";
}

/** The rows of `table` in display order (thead, then body rows, then tfoot), not nested ones. */
function rowsOf(table: El): Row[] {
  const head: Row[] = [];
  const body: Row[] = [];
  const foot: Row[] = [];
  for (const c of childEls(table)) {
    const n = local(c);
    if (n === "tr") body.push({ tr: c, section: "tbody" });
    else if (n === "thead" || n === "tbody" || n === "tfoot") {
      const list = n === "thead" ? head : n === "tfoot" ? foot : body;
      for (const tr of childEls(c)) if (local(tr) === "tr") list.push({ tr, section: n });
    }
  }
  return [...head, ...body, ...foot];
}

const cellsOf = (tr: El) => childEls(tr).filter((c) => local(c) === "td" || local(c) === "th");

function span(cell: El, name: string, max: number): number {
  const v = Number(attr(cell, name));
  return Number.isInteger(v) && v > 1 ? Math.min(v, max) : 1;
}

/** Each row's cells laid out on the column grid (a spanning cell fills every slot it covers). */
function gridOf(rows: Row[]): El[][] {
  const grid: El[][] = rows.map(() => []);
  rows.forEach((r, ri) => {
    let c = 0;
    for (const cell of cellsOf(r.tr)) {
      while (grid[ri]?.[c]) c++;
      const cs = span(cell, "colspan", 1000);
      const rs = Math.min(span(cell, "rowspan", 1000), rows.length - ri);
      for (let dr = 0; dr < rs; dr++)
        for (let dc = 0; dc < cs; dc++) {
          const line = grid[ri + dr];
          if (line) line[c + dc] = cell;
        }
      c += cs;
    }
  });
  return grid;
}

const norm = (s: string) => s.replace(/[\s ]+/g, " ").trim();
const plain = (n: Node) => norm(textOf(n));

/** Chinese and Japanese characters: a reader may break a line before or after any of them. */
const CJK = "[\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Bopomofo}ー]";
/** W-2098: scripts with spaces between phrases only: a reader finds the ends of words itself. */
const PHRASED = "[\\p{Script=Thai}\\p{Script=Lao}\\p{Script=Khmer}\\p{Script=Myanmar}]";
const BREAK = new RegExp(
  `[ \\t\\r\\n]+|(?<=[-/–—])|(?<=${CJK})|(?=${CJK})|(?<=${PHRASED})(?=(?!\\p{M})${PHRASED})`,
  "u",
);

/**
 * The longest run a reader cannot break (it may break after a hyphen, dash or slash, and
 * beside a Chinese or Japanese character: a run of them, written without spaces, is no word).
 * W-2098: a Thai, Lao, Khmer or Burmese phrase is no word either; COLUMN_SOFT_CHARS still gives
 * its column about the width of one.
 */
export function longestWord(s: string): number {
  let best = 0;
  for (const w of s.split(BREAK)) best = Math.max(best, [...w].length);
  return best;
}

/**
 * Each column's width in characters: `min`, the least it can be read at (its longest word, and
 * its text up to COLUMN_SOFT_CHARS), and `natural`, its widest cell on one line; both with the
 * gap. `longestCell` is the longest body cell's text outside the first column (header rows
 * left out): row labels may wrap in a table of short values.
 */
export function columnWidths(table: El): { min: number[]; natural: number[]; longestCell: number } {
  const rows = rowsOf(table);
  const grid = gridOf(rows);
  const head = new Set(headerRows(rows, grid));
  const columns = Math.max(0, ...grid.map((g) => g.length));
  const min: number[] = [];
  const natural: number[] = [];
  let longestCell = 0;
  for (let c = 0; c < columns; c++) {
    let word = 0;
    let soft = 0;
    let line = 0;
    grid.forEach((cells, ri) => {
      const cell = cells[c];
      if (!cell) return;
      // A cell spanning columns shares its width among them.
      const share = 1 / span(cell, "colspan", 1000);
      const t = plain(cell);
      const images = findAll(cell, (e) => local(e) === "img" || local(e) === "svg");
      const photo = images.some((e) => attr(e, "data-kind") === "photo");
      const pictured = photo ? PHOTO_CHARS : images.length ? IMAGE_CHARS : 0;
      const n = [...t].length;
      word = Math.max(word, Math.max(longestWord(t), pictured) * share);
      soft = Math.max(soft, Math.min(n, COLUMN_SOFT_CHARS) * share);
      line = Math.max(line, Math.max(n, pictured) * share);
      if (c > 0 && !head.has(ri) && span(cell, "colspan", 1000) < columns)
        longestCell = Math.max(longestCell, n);
    });
    min.push(Math.max(word, soft) + COLUMN_GAP_CHARS);
    natural.push(Math.max(word, soft, line) + COLUMN_GAP_CHARS);
  }
  return { min, natural, longestCell };
}

/** The width in characters `table` needs to be read as a table. */
export function neededChars(table: El): { columns: number; needed: number } {
  const { min } = columnWidths(table);
  const needed = min.reduce((a, b) => a + b, 0);
  return { columns: min.length, needed: Math.round(needed * 10) / 10 };
}

/** The rows that make up the header: the thead, else the leading rows made only of th. */
function headerRows(rows: Row[], grid: El[][]): number[] {
  let head = rows.flatMap((r, i) => (r.section === "thead" ? [i] : []));
  if (!head.length) {
    for (let i = 0; i < rows.length - 1; i++) {
      const cells = cellsOf((rows[i] as Row).tr);
      if (cells.length && cells.every((c) => local(c) === "th")) head.push(i);
      else break;
    }
  }
  head = head.filter((i) => (grid[i]?.length ?? 0) > 0);
  return head;
}

/**
 * A label is the header's own text the first time; every later label is a copy, marked
 * `narrow-repeat` so a word count can leave the repeats out (they are not new text).
 */
export const REPEAT_CLASS = "narrow-repeat";
const labelClass = (again: boolean) => (again ? `narrow-label ${REPEAT_CLASS}` : "narrow-label");

const isPicture = (e: El) => local(e) === "img" || local(e) === "svg";

const isNoteRef = (e: El) =>
  /\bnoteref\b/.test(attr(e, "epub:type") ?? "") || attr(e, "role") === "doc-noteref";

/** `nodes` as inline content: blocks give way to their children; images and breaks to spaces. */
function inline(nodes: Node[], copy: boolean): Node[] {
  const out: Node[] = [];
  for (const n of nodes) {
    if (n.kind !== "el") {
      out.push(copy ? clone(n) : n);
      continue;
    }
    const name = local(n);
    if (name === "br" || name === "hr") {
      out.push(text(" "));
      continue;
    }
    if (copy && (isNoteRef(n) || (name === "sup" && findAll(n, isNoteRef).length))) continue;
    if (copy && (name === "img" || name === "svg" || name === "figure")) continue;
    if (BLOCKS.has(name)) {
      const inner = inline([...n.children], copy);
      const id = copy ? undefined : attr(n, "id");
      out.push(text(" "), ...(id ? [el("span", { id }, inner)] : inner), text(" "));
      continue;
    }
    if (copy && name === "a") {
      // A repeated label is plain text: its link is in the first copy.
      out.push(...inline([...n.children], true));
      continue;
    }
    if (copy) {
      const c = clone(n);
      for (const e of findAll(c)) setAttr(e, "id", undefined);
      out.push(c);
    } else out.push(n);
  }
  return out;
}

const hasBlocks = (nodes: Node[]) =>
  nodes.some(
    (n) =>
      n.kind === "el" && (BLOCKS.has(local(n)) || findAll(n, (e) => BLOCKS.has(local(e))).length),
  );

/** Trims leading and trailing white space text nodes. */
function trimNodes(nodes: Node[]): Node[] {
  const isBlank = (n: Node | undefined) => n?.kind === "text" && !/\S/.test(textOf(n));
  while (nodes.length && isBlank(nodes[0])) nodes.shift();
  while (nodes.length && isBlank(nodes[nodes.length - 1])) nodes.pop();
  return nodes;
}

/** The ids inside `table` (its own too), each with the row it belongs to, before it is taken apart. */
function idsOf(table: El): Array<{ id: string; tr?: El }> {
  const rows = rowsOf(table);
  const own = new Map<El, El>();
  for (const { tr } of [...rows].reverse()) {
    if (tr.parent && tr.parent !== table) own.set(tr.parent, tr);
    for (const e of findAll(tr)) own.set(e, tr);
    own.set(tr, tr);
  }
  return [table, ...findAll(table)].flatMap((e) => {
    const id = attr(e, "id");
    return id ? [{ id, tr: own.get(e) }] : [];
  });
}

/**
 * W-1993: an id whose element went with the table (a section of rows, a row, an empty cell)
 * goes on the block that stands for its row, so that a link to it still works; an id of the
 * header goes to the start of the whole.
 */
function keepIds(ids: Array<{ id: string; tr?: El }>, out: El, blocks: Map<El, El>): void {
  const kept = new Set([out, ...findAll(out)].map((e) => attr(e, "id")));
  for (const { id, tr } of ids.reverse()) {
    if (kept.has(id)) continue;
    kept.add(id);
    const block = (tr && blocks.get(tr)) ?? out;
    if (!attr(block, "id")) {
      setAttr(block, "id", id);
      continue;
    }
    // The mark goes inside the block's first line, never bare in the block.
    let into = block;
    for (let c: El | undefined = into; c && /^(p|div)$/.test(local(c)); c = childEls(c)[0])
      into = c;
    const mark = el("span", { id });
    mark.parent = into;
    into.children.unshift(mark);
  }
}

/**
 * W-2017: the rows of a table of pictures without headings, in bands: a row with a picture and no
 * words in every column, then the rows of text under it. Undefined for any other table.
 */
function pictureBands(grid: El[][], width: number): number[][] | undefined {
  const bands: number[][] = [];
  if (width < 2) return undefined;
  for (const [ri, line] of grid.entries()) {
    // Each cell must belong to one picture: none may span rows or columns.
    if (line.length !== width || new Set(line).size !== width) return undefined;
    if (line.some((c) => !c || local(c) === "th" || grid[ri - 1]?.includes(c))) return undefined;
    const pictures = line.filter((c) => findAll(c, isPicture).length && !plain(c)).length;
    if (pictures === width) bands.push([ri]);
    else if (pictures || !bands.length) return undefined;
    else bands[bands.length - 1]?.push(ri);
  }
  // Pictures alone keep the order of their rows.
  return bands.some((b) => b.length > 1) ? bands : undefined;
}

/** Whole numbers, each as far from the one before as `step`, or undefined. */
function counting(words: string[], step?: number): { next: number; step: number } | undefined {
  if (words.length < 2 || !words.every((w) => /^\d{1,9}$/.test(w))) return undefined;
  const n = words.map(Number);
  const by = step ?? (n[1] as number) - (n[0] as number);
  if (!by || n.some((v, i) => i > 0 && v - (n[i - 1] as number) !== by)) return undefined;
  return { next: (n[n.length - 1] as number) + by, step: by };
}

/**
 * W-2144: the rows that begin the table anew with headings of their own: the header row once more,
 * or its first cell again before numbers that count on from the header's ("Data year, 2006 ...
 * 2014", then "Data year, 2015 ... 2022"). Their words name the values of the rows below them.
 */
function newHeads(grid: El[][], head: number[], width: number): Set<number> {
  const out = new Set<number>();
  if (head.length !== 1 || head[0] !== 0 || width < 3) return out;
  const alone = (ri: number) => new Set(grid[ri]).size === width && grid[ri]?.length === width;
  const wordsOf = (ri: number) => (grid[ri] ?? []).map((c) => (c ? plain(c) : ""));
  if (!alone(0)) return out;
  let last = wordsOf(0);
  if (!last[0]) return out;
  for (let ri = 2; ri < grid.length - 1; ri++) {
    const now = wordsOf(ri);
    if (now[0] !== last[0] || !alone(ri) || out.has(ri - 1)) continue;
    // No cell of it may belong to a row beside it as well.
    if (grid[ri]?.some((c) => grid[ri - 1]?.includes(c) || grid[ri + 1]?.includes(c))) continue;
    // One word alone in the row is a label like any other, not the header again.
    const same =
      now.filter(Boolean).length > 1 &&
      now.every((w, c) => w === last[c] && (!w || /\p{L}/u.test(w)));
    const filled = (words: string[]) => words.slice(1).join("\0").replace(/\0+$/, "").split("\0");
    const before = counting(filled(last));
    const goesOn = before && counting(filled(now), before.step);
    if (!same && !(goesOn && Number(now[1]) === before.next)) continue;
    out.add(ri);
    last = now;
  }
  return out;
}

/**
 * The table as row blocks. Each cell's own content is moved (its ids and note marks stay
 * unique); a cell met again (a row or column span) and every header label after the first row
 * are copies without ids or note marks.
 */
function asRows(table: El, labelSep: string): El | undefined {
  const ids = idsOf(table);
  const blocks = new Map<El, El>();
  const rows = rowsOf(table);
  const grid = gridOf(rows);
  const width = Math.max(0, ...grid.map((g) => g.length));
  let head = headerRows(rows, grid);
  const heads = [...head];
  const anew = newHeads(grid, head, width);
  const body = rows.map((_, i) => i).filter((i) => !head.includes(i));
  // One data row (often a header row a converter left as data, its values outside the table)
  // reads no better as a block: the table is left as it is.
  if (body.length < 2) return undefined;

  // Neighbouring columns under the same header cells read as one ("Name and pronunciation").
  const groups: number[][] = [];
  const keyOf = (c: number) => head.map((h) => grid[h]?.[c]);
  for (let c = 0; c < width; c++) {
    const last = groups[groups.length - 1];
    const prev = last?.[last.length - 1];
    if (
      head.length &&
      last &&
      prev !== undefined &&
      keyOf(c).every((k, i) => k && k === keyOf(prev)[i])
    )
      last.push(c);
    else groups.push([c]);
  }

  // The groups that hold more than one text in some row (not a picture beside a name, or cells
  // with paragraphs of their own, which stand apart already).
  const shared = new Set(
    groups.filter(
      (g) =>
        !body.some((ri) => g.some((c) => grid[ri]?.[c] && hasBlocks(grid[ri][c].children))) &&
        body.some(
          (ri) => new Set(g.map((c) => grid[ri]?.[c]).filter((c) => c && plain(c))).size > 1,
        ),
    ),
  );

  /** Cells already used, with a copy of each taken before its content was moved. */
  const moved = new Map<El, El>();
  /** A cell's content: the original the first time, a copy after that. */
  const contentOf = (cell: El, asInline: boolean): Node[] => {
    const copy = moved.get(cell);
    if (copy) return trimNodes(inline([...clone(copy).children], true));
    moved.set(cell, clone(cell));
    const nodes = [...cell.children];
    const out = asInline ? inline(nodes, false) : nodes;
    // The cell's own id goes on a span (or div) around its content.
    const id = attr(cell, "id");
    if (id) {
      const wrapper = el(hasBlocks(out) ? "div" : "span", { id });
      for (const n of trimNodes(out)) append(wrapper, n);
      return [wrapper];
    }
    return trimNodes(out);
  };
  // W-2016: a value over several columns is named by the headings of all of them.
  const labelCells = (cols: number[]) => [
    ...new Set(head.flatMap((h) => cols.map((c) => grid[h]?.[c])).filter((c): c is El => !!c)),
  ];
  const label = (g: number[], again: boolean): Node[] => {
    const out: Node[] = [];
    let row: number | undefined;
    for (const c of labelCells(g)) {
      if (!plain(moved.get(c) ?? c)) continue;
      const at = head.find((h) => grid[h]?.includes(c));
      if (out.length) out.push(text(at === row ? " · " : " "));
      row = at;
      // A header cell over several columns ("Group" over "Model A" and "Model B") is a copy from
      // its second label on, even when the label's other cell is new.
      if (moved.has(c) && !again) out.push(el("span", { class: REPEAT_CLASS }, contentOf(c, true)));
      else out.push(...contentOf(c, true));
    }
    return out;
  };
  const cellsIn = (ri: number, g: number[], used: Set<El>) => [
    ...new Set(g.map((c) => grid[ri]?.[c]).filter((c): c is El => !!c && !used.has(c))),
  ];

  // W-1650: preserve association with the row header in measurement tables.
  // Each column heading remains visible beside the value it names. Avoid
  // claiming a rectangular table for grouped, empty or spanning cells.
  // W-1651: paired measurements repeat the shared stubs and marks. Keep
  // explicit empty positions so each variable stays in the same column.
  const paired =
    head.length === 2 &&
    body.length > 0 &&
    body.every((ri) => {
      const cells = cellsOf((rows[ri] as Row).tr);
      return (
        cells.length === width &&
        cells.filter((c) => attr(c, "scope") === "row").length === 2 &&
        cells.some((c) => /^[√✓✔]$/u.test(plain(c))) &&
        cells.every((c, i) =>
          i === 0
            ? attr(c, "scope") === "row"
            : local(c) === "td" || (i > 1 && attr(c, "scope") === "row"),
        )
      );
    });
  const measured =
    attr(table.parent as El, "data-kind") === "table" &&
    head.length > 0 &&
    groups.length === width &&
    (paired ||
      body.every((ri) => {
        const cells = cellsOf((rows[ri] as Row).tr);
        return (
          cells.length === width &&
          cells.every(
            (c, i) => plain(c) && (i === 0 ? attr(c, "scope") === "row" : local(c) === "td"),
          )
        );
      }));
  const out = el("div", { class: "narrow-table" });
  if (measured) setAttr(out, "role", "table");
  const id = attr(table, "id");
  if (id) setAttr(out, "id", id);
  const caption = childEls(table).find((c) => local(c) === "caption");
  if (caption) {
    const p = el(hasBlocks(caption.children) ? "div" : "p", { class: "narrow-caption" });
    const cid = attr(caption, "id");
    if (cid) setAttr(p, "id", cid);
    for (const n of [...caption.children]) append(p, n);
    append(out, p);
  }

  // W-2017: pictures side by side, each with its own text under it, are read one after the other.
  const bands = head.length ? undefined : pictureBands(grid, width);
  if (bands) {
    for (const band of bands)
      for (let c = 0; c < width; c++) {
        const row = el("div", { class: "narrow-row" });
        let last: { p: El; ended: boolean } | undefined;
        for (const ri of band) {
          const cell = grid[ri]?.[c] as El;
          const words = plain(cell);
          const rid = c === 0 ? attr((rows[ri] as Row).tr, "id") : undefined;
          const nodes = contentOf(cell, false);
          if (rid) nodes.unshift(el("span", { id: rid }));
          if (!nodes.length) continue;
          const block = hasBlocks(nodes);
          // A line that stops inside a sentence goes on in the next row's.
          if (last && !last.ended && words && !block) {
            if (!/\p{L}-$/u.test(plain(last.p))) append(last.p, text(" "));
          } else {
            last = { p: el(block ? "div" : "p", { class: "narrow-cell" }), ended: true };
            append(row, last.p);
          }
          for (const n of nodes) append(last.p, n);
          last.ended = block || !words || /[.!?:。！？]["'”’)\]]*$/u.test(words);
        }
        if (row.children.length) append(out, row);
      }
    return out;
  }

  // The lead of a row without header cells: the first column, and the second too when every
  // first cell is only a short label such as "I" or "1" (decided once, so every row reads alike).
  const firstShort = body.every((ri) => {
    const line = grid[ri] ?? [];
    const c = line[0];
    return !c || new Set(line).size === 1 || plain(c).length <= 4;
  });
  const defaultLead = firstShort && groups.length > 2 ? 2 : 1;
  // A short header over the lead column labels each lead ("Dataset: Dw") instead of heading
  // the table on a line of its own, where it reads as a stray word.
  const leadHeads = (n: number) =>
    groups
      .slice(0, n)
      .flatMap((g) => [...new Set(head.map((h) => grid[h]?.[g[0] as number]))])
      .filter((c): c is El => !!c && !!plain(moved.get(c) ?? c));
  const LEAD_LABEL_CHARS = 20;
  const labelLead = (n: number) => {
    const cells = [...new Set(leadHeads(n))];
    return (
      cells.length > 0 &&
      cells.map((c) => plain(moved.get(c) ?? c)).join(" · ").length <= LEAD_LABEL_CHARS &&
      cells.every(
        (c) => !findAll(moved.get(c) ?? c, (e) => local(e) === "a" || local(e) === "sup").length,
      )
    );
  };
  let newHead: El | undefined;
  for (const ri of body) {
    if (anew.has(ri)) {
      head = [ri];
      heads.push(ri);
      newHead = (rows[ri] as Row).tr;
      continue;
    }
    const line = grid[ri] ?? [];
    const row = el("div", { class: "narrow-row" });
    if (measured) setAttr(row, "role", "row");
    const rid = attr((rows[ri] as Row).tr, "id");
    if (rid) setAttr(row, "id", rid);
    append(out, row);
    blocks.set((rows[ri] as Row).tr, row);
    if (newHead) blocks.set(newHead, row);
    newHead = undefined;
    const distinct = [...new Set(line.filter(Boolean))];
    // A cell across the whole row (a note, a picture): as it is. So is the only text of a row,
    // set over columns with different headings: it names the rows below, not a value (W-2016).
    const filled = distinct.filter((c) => {
      const f = moved.get(c) ?? c;
      return plain(f) || findAll(f, isPicture).length;
    });
    const only = filled.length === 1 ? (filled[0] as El) : undefined;
    const title =
      only && line[0] !== only && groups.filter((g) => g.some((c) => line[c] === only)).length > 1;
    if (title || (distinct.length === 1 && distinct[0] && width > 1)) {
      const div = el("div", { class: "narrow-cell" });
      for (const c of distinct)
        if (c === only || distinct.length === 1 || attr(c, "id"))
          for (const n of contentOf(c, false)) append(div, n);
      append(row, div);
      continue;
    }
    // The lead: the row's own header cells, else the first column (and the second when the
    // first is only a short label such as "I" or "1").
    const used = new Set<El>();
    let leadGroups = 0;
    while (leadGroups < groups.length) {
      const g = groups[leadGroups] as number[];
      const cell = line[g[0] as number];
      if (cell && local(cell) === "th") leadGroups++;
      else break;
    }
    if (!leadGroups) leadGroups = defaultLead;
    const lead: Node[] = [];
    for (const g of groups.slice(0, leadGroups))
      for (const cell of cellsIn(ri, g, used)) {
        used.add(cell);
        const f = moved.get(cell) ?? cell;
        if (!plain(f) && !findAll(f, (e) => local(e) === "img").length) continue;
        if (lead.length) lead.push(text(" · "));
        lead.push(...contentOf(cell, false));
      }
    if (lead.length) {
      const block = hasBlocks(lead);
      const p = el(block || measured ? "div" : "p", { class: "narrow-lead" });
      if (measured) setAttr(p, "role", "rowheader");
      if (!block && labelLead(leadGroups)) {
        const lbl: Node[] = [];
        const heads = [...new Set(leadHeads(leadGroups))];
        const again = heads.every((c) => moved.has(c));
        for (const c of heads) {
          if (lbl.length) lbl.push(text(" · "));
          lbl.push(...contentOf(c, true));
        }
        append(p, el("span", { class: labelClass(again) }, [...lbl, text(labelSep)]));
        append(p, text(" "));
      }
      if (block) for (const n of lead) append(p, n);
      else append(p, el("b", {}, lead));
      append(row, p);
    }
    for (const g of groups.slice(leadGroups)) {
      const cells = cellsIn(ri, g, used);
      for (const c of cells) used.add(c);
      const value: Node[] = [];
      // W-2015: several values under one heading stay apart, each in its place: "2 · 75 · 3.6",
      // and "2 · · 3.6" where the second is empty.
      const apart = shared.has(g);
      const named = labelCells(g).some((c) => plain(moved.get(c) ?? c));
      let marks = 0;
      for (const c of cells) {
        const f = moved.get(c) ?? c;
        if (!plain(f) && !findAll(f, isPicture).length) {
          if (attr(c, "id")) value.push(...contentOf(c, false));
          if (named || marks) marks++;
          continue;
        }
        if (apart && plain(f)) value.push(text(marks ? `${" ·".repeat(marks)} ` : ""));
        else if (value.length) value.push(text(" "));
        marks = 1;
        value.push(...contentOf(c, false));
      }
      if (!value.length && !(measured && paired)) continue;
      const over = line.flatMap((c, i) => (cells.includes(c) ? [i] : []));
      const cols = [...new Set([...g, ...over])].sort((a, b) => a - b);
      const again =
        head.length > 0 &&
        labelCells(cols)
          .filter((c) => plain(moved.get(c) ?? c))
          .every((c) => moved.has(c));
      const lbl = head.length ? label(cols, again) : [];
      const block = hasBlocks(value);
      const p = el(block || measured ? "div" : "p", { class: "narrow-cell" });
      if (measured)
        setAttr(
          p,
          "role",
          paired && cells.some((c) => attr(c, "scope") === "row") ? "rowheader" : "cell",
        );
      if (lbl.length) {
        append(p, el("b", { class: labelClass(again) }, [...lbl, text(labelSep)]));
        append(p, text(" "));
      }
      for (const n of value) append(p, n);
      append(row, p);
    }
  }
  // Header cells that never became a label (those over the lead, or over no value) head the
  // table once, in a line of their own ("Step · Type"), so no header text or id is lost.
  const unused: El[] = [];
  for (const h of heads)
    for (const cell of grid[h] ?? [])
      if (
        !moved.has(cell) &&
        !unused.includes(cell) &&
        (plain(cell) ||
          findAll(cell, (e) => local(e) === "img").length > 0 ||
          findAll(cell, (e) => !!attr(e, "id")).length > 1)
      )
        unused.push(cell);
  if (unused.length) {
    const p = el("p", { class: "narrow-head" });
    for (const cell of unused) {
      if (p.children.length) append(p, text(" · "));
      for (const n of contentOf(cell, true)) append(p, n);
    }
    out.children.splice(caption ? 1 : 0, 0, p);
    p.parent = out;
  }
  keepIds(ids, out, blocks);
  return out;
}

/** A table that only lays out its content: one column and no header cells, or marked so. */
function isLayoutTable(table: El): boolean {
  const rows = rowsOf(table);
  if (!rows.length) return false;
  // A converter's marker (W-131): role="presentation" lays out; data-kind="table" holds data.
  const role = attr(table, "role");
  if (role === "presentation" || role === "none") return true;
  if (attr(table, "data-kind") === "table" || attr(table.parent as El, "data-kind") === "table")
    return false;
  if (findAll(table, (e) => local(e) === "th" || local(e) === "caption").length) return false;
  if (rows.some((r) => r.section === "thead")) return false;
  return rows.every((r) => cellsOf(r.tr).length <= 1);
}

function unwrap(table: El): void {
  const out: Node[] = [];
  const id = attr(table, "id");
  const ids = idsOf(table);
  const blocks = new Map<El, El>();
  const wrapper = el("div", { class: "narrow-unwrapped" });
  if (id) setAttr(wrapper, "id", id);
  for (const r of rowsOf(table))
    for (const cell of cellsOf(r.tr)) {
      const div = el("div");
      const cid = attr(cell, "id") ?? attr(r.tr, "id");
      if (cid) setAttr(div, "id", cid);
      for (const n of [...cell.children]) append(div, n);
      append(wrapper, div);
      if (!blocks.has(r.tr)) blocks.set(r.tr, div);
    }
  keepIds(ids, wrapper, blocks);
  out.push(wrapper);
  replaceWith(table, out);
}

/** Runs step 1 over a document's body. Returns true when anything changed. */
export function narrowTables(
  body: El,
  chars: number,
  stats: TableStats,
  where: string,
  labelSep = ":",
): boolean {
  let changed = false;
  // Innermost first, so a nested table is settled before the one around it is measured.
  const tables = findAll(body, (e) => local(e) === "table").reverse();
  const available = chars / TABLE_FONT_SCALE;
  for (const table of tables) {
    if (isLayoutTable(table)) {
      unwrap(table);
      stats.unwrapped++;
      changed = true;
      continue;
    }
    const { columns, needed } = neededChars(table);
    if (columns <= 1 || needed <= available) {
      stats.kept++;
      continue;
    }
    const rows = asRows(table, labelSep);
    if (!rows) {
      stats.kept++;
      continue;
    }
    replaceWith(table, [rows]);
    stats.rows++;
    stats.details.push({
      where: `${where}${attr(table, "id") ? `#${attr(table, "id")}` : ""}`,
      columns,
      needed,
    });
    changed = true;
  }
  return changed;
}

// ---------------------------------------------------------------------------------------------
// The fit pass: every table in a standard EPUB, for a 6-inch screen (W-135 in the converters'
// rules). A table that fits stays a table (its cells wrap at set column widths when it is wider
// than the line with each cell on one line); a table of short cells that fits in smaller type
// is set smaller; any other table too wide for the line becomes row blocks as above.

export interface FitStats {
  /** Data tables seen (layout tables are left alone). */
  tables: number;
  /** Tables that fit the line as they are. */
  fit: number;
  /** Tables that fit only with their cells wrapped at set column widths. */
  wrapped: number;
  /** Tables of short cells that fit in smaller type. */
  small: number;
  /** Tables too wide for the line, written as row blocks. */
  rows: number;
  /** Tables too wide for the line that stay tables (a single data row): wrapped, words broken. */
  wide: number;
  /** Per table that did not fit as it was: its columns, the width it needed and what was done. */
  details: Array<{ columns: number; needed: number; as: "small" | "rows" | "wide" }>;
}

export const newFitStats = (): FitStats => ({
  tables: 0,
  fit: 0,
  wrapped: 0,
  small: 0,
  rows: 0,
  wide: 0,
  details: [],
});

/** A table of short cells may be set this much smaller than body text. */
export const SMALL_TABLE_FONT_SCALE = 0.75;
/** A body cell is short when its text is at most two soft column widths. */
const SHORT_CELL_CHARS = 2 * COLUMN_SOFT_CHARS;

/** The stylesheet rules the fit pass relies on; a converter adds them to its own stylesheet. */
export const FIT_TABLE_CSS =
  "table.fit th, table.fit td { overflow-wrap: break-word; word-wrap: break-word; text-indent: 0; }\n" +
  // A paragraph's indent and justification inside a cell eat a narrow column's room.
  "table.fit th p, table.fit td p { text-indent: 0; text-align: left; margin: 0; }\n" +
  "table.fit-wrap { width: 100%; table-layout: fixed; }\n" +
  "table.fit.fit-small { font-size: 0.75em; }\n" +
  ".narrow-table { margin: 1em 0; text-align: left; }\n" +
  ".narrow-caption { font-size: 0.9em; margin: 0 0 0.4em; text-indent: 0; }\n" +
  ".narrow-row { margin: 0 0 0.5em; padding: 0.3em 0 0; border-top: thin solid; }\n" +
  ".narrow-row p, .narrow-row div { margin: 0.1em 0; text-indent: 0; text-align: left; }\n" +
  ".narrow-lead { font-weight: bold; }\n" +
  ".narrow-cell { padding-left: 1em; text-indent: -1em; }\n" +
  ".narrow-cell figure, .narrow-cell img { text-indent: 0; margin: 0.2em 0; }\n" +
  ".narrow-head { font-size: 0.85em; text-indent: 0; }\n";

/**
 * Sets `table` to wrap within `available` characters: full width, fixed layout, each column
 * its least width and a share of the room left in proportion to how much more it wants.
 */
function wrapColumns(table: El, min: number[], natural: number[], available: number): void {
  addClass(table, "fit-wrap");
  const want = natural.map((n, i) => n - (min[i] ?? 0));
  const room = Math.max(0, available - min.reduce((a, b) => a + b, 0));
  const totalWant = want.reduce((a, b) => a + b, 0);
  const widths = min.map((m, i) => m + (totalWant > 0 ? (room * (want[i] ?? 0)) / totalWant : 0));
  const total = widths.reduce((a, b) => a + b, 0) || 1;
  // Our column widths replace any the table had.
  for (const c of childEls(table))
    if (local(c) === "colgroup" || local(c) === "col") replaceWith(c, []);
  const group = el(
    "colgroup",
    {},
    widths.map((w) => {
      const col = el("col", { style: `width:${Math.round((1000 * w) / total) / 10}%` });
      col.selfClosing = true;
      return col;
    }),
  );
  const first = childEls(table).find((c) => local(c) !== "caption");
  if (first) insertBefore(first, group);
  else append(table, group);
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Runs the fit pass over `root` for a line of `chars` body characters. True when it changed. */
export function fitTables(root: El, chars: number, stats: FitStats, labelSep = ":"): boolean {
  let changed = false;
  // Innermost first, as narrowTables.
  const tables = findAll(root, (e) => local(e) === "table").reverse();
  const available = chars / TABLE_FONT_SCALE;
  const smallAvailable = chars / SMALL_TABLE_FONT_SCALE;
  for (const table of tables) {
    if (isLayoutTable(table)) continue;
    stats.tables++;
    changed = true;
    const { min, natural, longestCell } = columnWidths(table);
    const needed = sum(min);
    const detail = (as: "small" | "rows" | "wide") =>
      stats.details.push({ columns: min.length, needed: Math.round(needed * 10) / 10, as });
    addClass(table, "fit");
    if (min.length <= 1 || needed <= available) {
      if (sum(natural) > available) {
        wrapColumns(table, min, natural, available);
        stats.wrapped++;
      } else stats.fit++;
      continue;
    }
    // Short cells (numbers, codes, single words): smaller type, when that is enough.
    if (longestCell <= SHORT_CELL_CHARS && needed <= smallAvailable) {
      addClass(table, "fit-small");
      if (sum(natural) > smallAvailable) wrapColumns(table, min, natural, smallAvailable);
      stats.small++;
      detail("small");
      continue;
    }
    const rows = asRows(table, labelSep);
    if (rows) {
      // The table's width in columns, for a later count (data-columns).
      setAttr(rows, "data-columns", String(min.length));
      replaceWith(table, [rows]);
      stats.rows++;
      detail("rows");
      continue;
    }
    // Too wide, and not row blocks either (one data row): wrapped to the line, words broken.
    wrapColumns(table, min, min, available);
    stats.wide++;
    detail("wide");
  }
  return changed;
}

/**
 * The fit pass over a fragment of XHTML (a document's body content), for a converter that
 * writes its documents as text. Markup it cannot read is returned as it is.
 */
export function fitTablesXhtml(
  xhtml: string,
  chars: number,
  stats: FitStats = newFitStats(),
  labelSep = ":",
): string {
  if (!/<table[\s>]/.test(xhtml)) return xhtml;
  let root: El;
  try {
    root = parseXml(`<fit-root>${xhtml}</fit-root>`).root;
  } catch {
    return xhtml;
  }
  if (!fitTables(root, chars, stats, labelSep)) return xhtml;
  return serialize(root.children);
}
