// W-1690, W-1691. Some printed grids have an independent source of row associations.
import type {
  BlankWidget,
  Box,
  Line,
  LineRun,
  PageBlocks,
  PageLines,
  ParagraphBlock,
} from "../types.ts";
import { union } from "./s16-floats.ts";

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const down = (a: Line, b: Line) => a.row - b.row || a.box.x - b.box.x;
const MIN_PAIRS = 4;
const MIN_FIELDS = 4;
const RULE_SHARE = 0.5;
const MAX_LABEL_DISTANCE = 2;
const COLUMN_GAP = 1;
const WRAP_PITCH = 1.4;

type LocatedParagraph = ParagraphBlock & { box: Box; lines: Line[] };
function paragraph(lines: Line[]): LocatedParagraph {
  const first = lines[0];
  if (!first) throw new Error("Empty reference paragraph");
  const pageIndex = first.pageIndex;
  return {
    kind: "paragraph",
    pageIndex,
    id: "",
    box: union(lines.map((l) => l.box)),
    lines,
    content: [{ kind: "text", text: lines.map((l) => l.text.trim()).join(" ") }],
    align: "left",
    flow: { region: 0, endsSentence: true, lastLineSpare: 0, noJoin: true },
  };
}

// The action and input may share a line with the beginning of the next action.
// Consume every run exactly once. Only a whole row of alternating actions and
// keyboard inputs is evidence, with at most a heading row before each grid.
function shortcuts(page: PageLines): ParagraphBlock[] | undefined {
  const banners = page.images
    .map((i) => i.box)
    .filter((b) => b.width > page.width * RULE_SHARE && b.width > b.height)
    .sort((a, b) => a.y - b.y);
  const first = banners[0];
  if (!first || banners.length < 2) return;
  const lines = page.lines.filter((l) => !l.furniture && !/^[-\s]+$/u.test(l.text));
  if (lines.some((l) => l.baseline < bottom(first))) return;
  const result: ParagraphBlock[] = [];
  for (const [i, b] of banners.entries()) {
    const band = lines
      .filter((l) => l.baseline >= bottom(b) && l.baseline < (banners[i + 1]?.y ?? Infinity))
      .sort(down);
    const cells: LocatedParagraph[] = [];
    let pairs = 0;
    const rows = new Map<number, Line[]>();
    for (const l of band) {
      const r = rows.get(l.row) ?? [];
      r.push(l);
      rows.set(l.row, r);
    }
    for (const [row, group] of rows) {
      const source = group[0];
      if (!source) return;
      const runs = group.flatMap((l) => l.runs).sort((a, b) => a.x - b.x);
      if (row === band[0]?.row && runs.every((r) => !r.style.bold)) {
        for (const l of group) cells.push({ ...paragraph([l]), className: "heading-like" });
        continue;
      }
      let action: LineRun[] = [];
      for (const r of runs) {
        if (!r.style.bold) {
          action.push(r);
          continue;
        }
        if (
          !action.length ||
          !/^(?:(?:(?:ctrl|shift|alt|cmd|meta)\s*\+\s*)+\S+|F\d+|Pg(?:Up|Dn))$/iu.test(
            r.text.trim(),
          )
        )
          return;
        const label = action
          .map((a, i) => (i && a.gapBefore !== "none" ? " " : "") + a.text)
          .join("")
          .trim();
        const parts = [...action, r];
        const line = { ...source, text: `${label} ${r.text}`, runs: parts, box: union(parts) };
        const cell = paragraph([line]);
        cell.content = [
          { kind: "text", text: `${label} ` },
          { kind: "text", text: r.text, style: { keyboard: true, bold: true } },
        ];
        cells.push(cell);
        pairs++;
        action = [];
      }
      if (action.length) return;
    }
    if (pairs < MIN_PAIRS) return;
    const lanes = new Map<number, LocatedParagraph[]>();
    for (const cell of cells.sort((a, b) => a.box.x - b.box.x)) {
      const x = cell.box.x;
      const source = cell.lines[0];
      if (!source) return;
      const anchor = [...lanes.keys()].find((k) => x - k < source.size) ?? x;
      const members = lanes.get(anchor) ?? [];
      members.push(cell);
      lanes.set(anchor, members);
    }
    for (const members of lanes.values()) result.push(...members.sort((a, b) => a.box.y - b.box.y));
  }
  for (const l of page.lines)
    if (!l.furniture && /^[-\s]+$/u.test(l.text)) {
      l.furniture = "artifact";
      l.furnitureRule = "W-1691";
    }
  return result;
}

// Horizontal rules separate bands. Persistent white gutters within each
// band separate the delivery address, instructions and neighbouring labels.
function columns(lines: Line[]): Line[][] {
  const groups: Line[][] = [];
  let end = -Infinity;
  for (const l of [...lines].sort((a, b) => a.box.x - b.box.x)) {
    const last = groups.at(-1);
    if (!last || l.box.x > end + COLUMN_GAP * l.size) groups.push([l]);
    else last.push(l);
    end = Math.max(end, right(l.box));
  }
  return groups.map((g) => g.sort(down));
}

function labelFor(field: BlankWidget, lines: Line[]) {
  const b = field.box;
  const option = field.kind === "checkbox" || field.kind === "radio";
  let best: Line | undefined,
    score = Infinity;
  for (const l of lines) {
    if (!/[\p{L}\p{N}]/u.test(l.text)) continue;
    const dy = Math.abs(l.baseline - l.size / 3 - (b.y + b.height / 2));
    const after = l.box.x - right(b);
    const before = b.x - right(l.box);
    const above = b.y - l.baseline;
    const max = MAX_LABEL_DISTANCE * l.size;
    let distance = Infinity;
    if (option && dy < l.size && after >= -l.size / 2 && after < max)
      distance = dy + Math.abs(after);
    else if (dy < Math.max(b.height / 2, l.size) && before >= -l.size / 2 && before < max)
      distance = dy + Math.abs(before) + (option ? max : 0);
    else if (!option && above >= 0 && above < max && right(l.box) >= b.x && l.box.x <= right(b))
      distance = above + Math.abs(b.x - l.box.x) / l.size + max;
    if (distance < score) {
      score = distance;
      best = l;
    }
  }
  return best;
}

function form(page: PageLines): ParagraphBlock[] | undefined {
  const fields = page.widgets;
  if (
    !fields ||
    fields.length < MIN_FIELDS ||
    !fields.some((f) => f.kind === "text") ||
    !fields.some((f) => f.kind === "checkbox" || f.kind === "radio")
  )
    return;
  const lines = page.lines.filter(
    (l) =>
      !l.furniture ||
      (l.furniture === "page-number" &&
        page.lines.some((other) => !other.furniture && other.row === l.row)),
  );
  for (const number of lines.filter((l) => /^\d+\.?$/u.test(l.text.trim()))) {
    // A previous merge on this row can have consumed this numbered fragment.
    if (!lines.includes(number)) continue;
    const next = lines.find(
      (l) =>
        l.row === number.row &&
        l.box.x >= right(number.box) &&
        l.box.x - right(number.box) <= MAX_LABEL_DISTANCE * l.size,
    );
    if (!next) continue;
    lines[lines.indexOf(next)] = {
      ...next,
      box: union([number.box, next.box]),
      runs: [...number.runs, ...next.runs],
      text: `${number.text} ${next.text}`,
    };
    lines.splice(lines.indexOf(number), 1);
  }
  // Leader dots bridge the gap from printed text to a trailing control.
  for (const dot of lines.filter((l) => l.text.trim() === ".")) {
    const prev = lines.findLast(
      (l) => l.row === dot.row && right(l.box) < dot.box.x && l.text.trim() !== ".",
    );
    if (!prev) continue;
    lines[lines.indexOf(prev)] = {
      ...prev,
      box: union([prev.box, dot.box]),
      runs: [...prev.runs, ...dot.runs],
      text: `${prev.text} .`,
    };
    lines.splice(lines.indexOf(dot), 1);
  }
  // W-1690: repeated line numbers beyond dot leaders belong to a calculation
  // grid. Reflowing the entire page as labels loses its section navigation.
  const numberedRows = new Set<number>();
  for (const l of lines) {
    if (!/(?:\.\s*){3,}$/u.test(l.text)) continue;
    if (
      lines.some(
        (n) => n.row === l.row && n.box.x >= right(l.box) && /^\d+[a-z]?$/iu.test(n.text.trim()),
      )
    ) {
      numberedRows.add(l.row);
      if (numberedRows.size > 1) return;
    }
  }
  const marks = new Map<Line, NonNullable<ParagraphBlock["fields"]>>();
  let previous: { field: BlankWidget; label: Line } | undefined;
  for (const f of [...fields].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x)) {
    // Segmented entries share a single label above a row of boxes with
    // printed dashes between them.
    const first = previous?.field;
    const dash =
      first && first.kind === "text" && f.kind === "text" && first.box.y === f.box.y
        ? lines.find(
            (l) =>
              /^[-–]$/u.test(l.text.trim()) &&
              l.box.x >= right(first.box) &&
              right(l.box) <= f.box.x &&
              l.baseline >= f.box.y &&
              l.baseline <= bottom(f.box),
          )
        : undefined;
    const l: Line | undefined = dash ? previous?.label : labelFor(f, lines);
    if (!l) return;
    previous = { field: f, label: l };
    const labels = marks.get(l) ?? [];
    if (dash) {
      labels.push(dash.text.trim() === "-" ? "-" : "–");
      lines.splice(lines.indexOf(dash), 1);
    }
    labels.push(f.kind);
    marks.set(l, labels);
  }
  const rules = (page.paths ?? [])
    .map((p) => p.box)
    .filter((b) => b.width > page.width * RULE_SHARE && b.height < 1)
    .map((b) => b.y)
    .sort((a, b) => a - b);
  const blocks: ParagraphBlock[] = [];
  let start = -Infinity;
  for (const y of [...rules, Infinity]) {
    const band = lines.filter((l) => l.baseline >= start && l.baseline < y);
    start = y;
    for (const col of columns(band)) {
      let group: Line[] = [];
      const flush = () => {
        if (!group.length) return;
        const p = paragraph(group);
        const kinds = group.flatMap((l) => marks.get(l) ?? []);
        if (kinds.length) p.fields = kinds;
        if (group.at(-1)?.runs.every((r) => r.style.bold)) p.className = "bold";
        blocks.push(p);
        group = [];
      };
      for (const l of col) {
        const prev = group.at(-1);
        const centered =
          prev && Math.abs(l.box.x + right(l.box) - (prev.box.x + right(prev.box))) < l.size;
        if (
          prev &&
          (prev.row === l.row ||
            l.baseline - prev.baseline > WRAP_PITCH * l.size ||
            (marks.has(l) && !marks.get(l)?.includes("text")) ||
            marks.get(prev)?.includes("text") ||
            (!centered && Math.abs(l.box.x - prev.box.x) > l.size * MAX_LABEL_DISTANCE) ||
            /^\d+\.\s/u.test(l.text))
        )
          flush();
        group.push(l);
      }
      flush();
    }
  }
  return blocks;
}

export function referencePage(page: PageLines): { blocks: PageBlocks; rule: string } | undefined {
  const formBlocks = form(page);
  const blocks = formBlocks ?? shortcuts(page);
  if (!blocks?.length) return;
  blocks.forEach((b, i) => {
    b.id = `ref-p${page.index + 1}-${i + 1}`;
  });
  return {
    rule: formBlocks ? "W-1690" : "W-1691",
    blocks: {
      pageIndex: page.index,
      blocks,
      notes: [],
      continuesNote: false,
      contentsPage: false,
      indexPage: false,
      short: false,
      endsMidSentence: false,
    },
  };
}
