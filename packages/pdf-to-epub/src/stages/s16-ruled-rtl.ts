// W-1560. The page frame can join independent ruled tables into one picture.
import { TABLE_MIN_ROWS, RULE_MAX_THICK_PT as tol } from "../constants.ts";
import type { Box, FloatRegion, Line, PageLines, TableGrid } from "../types.ts";

type Cell = TableGrid["rows"][number][number];
const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const near = (a: number, b: number) => Math.abs(a - b) <= tol;
const bold = (l: Line) => l.runs.every((r) => r.style.bold);
const overlaps = (a: Box, b: Box) =>
  a.x < right(b) && right(a) > b.x && a.y < bottom(b) && bottom(a) > b.y;

// Each choice must have its own label immediately to its left, on one baseline.
// The box itself may also have been read as a square in the text layer.
function choices(lines: Line[], marks: Box[]): Cell["choices"] {
  const runs = lines
    .flatMap((l) => l.runs)
    .filter((r) => !(r.text.trim() === "□" && marks.some((b) => overlaps(b, r))))
    .sort((a, b) => b.x - a.x);
  if (runs.length !== marks.length) return;
  const result = [];
  for (const [i, box] of marks.sort((a, b) => b.x - a.x).entries()) {
    const run = runs[i],
      next = marks[i + 1];
    if (
      !near(box.width, box.height) ||
      !run ||
      !/^\p{L}+$/u.test(run.text) ||
      right(run) > box.x ||
      run.baseline < box.y ||
      run.baseline > bottom(box) ||
      (next && run.x < right(next))
    )
      return;
    result.push({ box, label: run.text });
  }
  return result;
}

export function ruledRtlTables(
  page: PageLines,
  f: FloatRegion,
  B: number,
): FloatRegion[] | undefined {
  if (
    f.kind !== "table" ||
    f.grid ||
    f.caption ||
    page.rotated.length ||
    page.lines.some((l) => !l.furniture)
  )
    return;
  const lines = page.lines.filter((l) => l.float === f.id);
  if (!lines.length || lines.some((l) => l.dir !== "rtl")) return;
  const paths = page.paths ?? [];
  const vertical = paths
    .map((p) => p.box)
    .filter((b) => b.width <= tol && b.height >= B)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const horizontal = paths.map((p) => p.box).filter((b) => b.height <= tol && b.width >= B);
  const groups: { box: Box; edges: number[]; grid: TableGrid }[] = [];
  const used = new Set<Line>();
  for (let i = 0; i < vertical.length; ) {
    const a = vertical[i++] as Box;
    const edges = [a.x];
    while (i < vertical.length) {
      const b = vertical[i] as Box;
      if (!near(a.y, b.y) || !near(bottom(a), bottom(b))) break;
      edges.push(b.x);
      i++;
    }
    if (edges.length < 3) continue;
    edges.sort((a, b) => a - b);
    if (edges.some((v, j) => j > 0 && near(v, edges[j - 1] as number))) continue;
    const left = edges[0] as number;
    const box = { x: left, y: a.y, width: (edges.at(-1) as number) - left, height: a.height };
    if (!lines.some((l) => l.baseline >= box.y && l.baseline < bottom(box))) continue;
    if (page.images.some((im) => overlaps(im.box, box))) return;
    const cells: Cell[] = [];
    for (let j = edges.length - 1; j > 0; j--) {
      const x = edges[j - 1] as number,
        end = edges[j] as number;
      const ruled = (y: number) =>
        horizontal.some((h) => near(h.y, y) && near(h.x, x) && near(right(h), end));
      if (!ruled(a.y) || !ruled(bottom(a))) return;
      const inside = lines.filter(
        (l) => l.baseline >= a.y && l.baseline < bottom(a) && l.box.x >= x && right(l.box) <= end,
      );
      if (
        inside.some((l) => used.has(l)) ||
        !inside.length ||
        (!cells.length && !inside.every(bold))
      )
        return;
      const cell: Cell = { lines: inside };
      const shapes = paths.filter(
        (p) =>
          p.box.width > tol &&
          p.box.height > tol &&
          p.box.x > x &&
          right(p.box) < end &&
          p.box.y >= a.y &&
          bottom(p.box) <= bottom(a),
      );
      const marks = shapes.filter((p) => p.stroke).map((p) => p.box);
      // A filled square may have a separate outline. Do not drop the ink
      // when only its fill is available and cannot be paired with an outline.
      if (
        shapes.some(
          ({ box: b }) =>
            near(b.width, b.height) &&
            !marks.some(
              (m) =>
                near(m.x, b.x) &&
                near(m.y, b.y) &&
                near(m.width, b.width) &&
                near(m.height, b.height),
            ),
        )
      )
        return;
      if (marks.length) {
        cell.choices = choices(inside, marks);
        if (!cell.choices) return;
      }
      cells.push(cell);
      for (const l of inside) used.add(l);
    }
    const prev = groups.at(-1);
    if (
      prev &&
      near(bottom(prev.box), box.y) &&
      prev.edges.length === edges.length &&
      edges.every((v, i) => near(v, prev.edges[i] as number))
    ) {
      prev.box.height = bottom(box) - prev.box.y;
      prev.grid.rows.push(cells);
    } else groups.push({ box, edges, grid: { head: 0, rows: [cells] } });
  }
  const heads = lines.filter((l) => !used.has(l));
  if (
    !groups.length ||
    heads.length !== groups.length ||
    groups.some(({ box, grid }, i) => {
      const h = heads[i],
        prev = groups[i - 1];
      return (
        grid.rows.length < TABLE_MIN_ROWS ||
        !h ||
        !bold(h) ||
        h.baseline >= box.y ||
        (prev && h.baseline <= bottom(prev.box))
      );
    })
  )
    return;
  // Commit only after accounting for the entire page.
  for (const h of heads) {
    h.furniture = undefined;
    h.float = undefined;
  }
  return groups.map(({ box, grid }, i) => {
    const id = `${f.id}-${i + 1}`;
    const elements = grid.rows.flatMap((row) => row.flatMap((c) => c.lines));
    for (const l of elements) l.float = id;
    return {
      id,
      pageIndex: page.index,
      kind: "table",
      box,
      crop: box,
      text: elements.map((l) => l.text).join(" "),
      grid,
      spanning: true,
    };
  });
}
