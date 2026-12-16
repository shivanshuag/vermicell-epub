import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, LineRun } from "../types.ts";
import { runsOn } from "./s6-flow.ts";
import { flowBlocks, orderPage, overrun } from "./s6-reading-order.ts";

const textOf = (layout: ReturnType<typeof orderPage>) =>
  layout.regions.flatMap((r) => r.lines.map((l) => l.text));

// Running text cut into lines: each line ends mid-sentence and the next starts in lower case,
// the last ends with a stop.
const SENTENCE =
  "when the storm comes you should stay inside the nearest building and keep away from the windows and the outer walls until the local authorities tell you that it is safe to go out again and walk home";
function flowing(tag: string, n: number, widths: number[]): string[] {
  const words = SENTENCE.split(" ");
  const out: string[] = [];
  let w = 0;
  for (let k = 0; k < n; k++) {
    const want = widths[k % widths.length] as number;
    const take: string[] = [];
    while (take.join(" ").length < want) take.push(words[w++ % words.length] as string);
    out.push(take.join(" "));
  }
  out[0] = `${tag} ${out[0]}`;
  out[n - 1] = `${out[n - 1]}.`;
  return out;
}

/**
 * Two ragged columns 12 pt apart (1.2 em of 10 pt type), the left at x 50, the right at 262,
 * each of short paragraphs whose breaks fall on different rows, so the right column's lines
 * leave the left's baselines after its first break.
 */
function narrowColumns(top: number, paras: [number[], number[]]): Line[] {
  const out: Line[] = [];
  paras.forEach((sizes, side) => {
    let y = top;
    sizes.forEach((n, p) => {
      const text = flowing(
        side ? `Right${p}` : `Left${p}`,
        n,
        side ? [34, 38, 29, 37] : [36, 30, 38, 33],
      );
      text.forEach((t, k) => {
        const width = side ? 190 - 11 * (k % 3) : 200 - 9 * (k % 4);
        // The right column sets its paragraphs in by 1.5 em.
        const x = side ? (k === 0 ? 277 : 262) : 50;
        out.push(line(t, x, y, { width: x === 277 ? width - 15 : width, row: Math.round(y) }));
        // S3 joins the two columns' lines on a shared baseline into one line of two runs.
        const twin = out.findIndex((l) => side && l.baseline === y && l.box.x === 50);
        if (twin >= 0) {
          const [a, b] = [out[twin] as Line, out.pop() as Line];
          const runs = [...a.runs, { ...(b.runs[0] as LineRun), gapBefore: "tab" as const }];
          out[twin] = line("", 50, y, { runs, row: a.row });
        }
        y += 12;
      });
      y += 9;
    });
  });
  return out;
}
const COLS: [number[], number[]] = [
  [4, 5],
  [3, 4, 2],
];

/** A paragraph that runs across the whole width over the columns. */
const across = (top: number) =>
  flowing("Across", 3, [82]).map((t, k) => line(t, 50, top + 12 * k, { width: 400 }));

describe("W-1268 lines that run on", () => {
  it("runs on from a line with no stop into one in lower case", () => {
    expect(runsOn("stay inside the nearest", "building and keep away")).toBe(true);
    expect(runsOn("stay inside the nearest building.", "and keep away")).toBe(false);
    expect(runsOn("Total cost", "Shipping")).toBe(false);
    expect(runsOn("Name:", "address of the owner")).toBe(false);
  });
});

describe("W-1269 two columns of prose with a narrow gutter (new in WP-CT)", () => {
  it("reads a ragged two-column block under a paragraph across it column by column", () => {
    const cols = narrowColumns(150, COLS);
    const p = page(0, [...across(100), ...cols], { width: 612, height: 792 });
    const t = textOf(orderPage(p));
    const left = t.findIndex((s) => s.startsWith("Left0"));
    const right = t.findIndex((s) => s.startsWith("Right0"));
    expect(right - left).toBe(9);
    expect(t.slice(left, left + 9).every((s) => !s.includes("Right"))).toBe(true);
    expect(t.slice(right, right + 9).every((s) => !s.includes("Left"))).toBe(true);
  });

  it("finds the block and its gutter", () => {
    const blocks = flowBlocks([...across(100), ...narrowColumns(150, COLS)], 10);
    expect(blocks).toHaveLength(1);
    const g = blocks[0]?.gutter;
    expect(g?.left).toBeGreaterThan(200);
    expect(g?.right).toBeLessThanOrEqual(262);
  });

  it("leaves a label and value table alone (should not fire)", () => {
    const labels = ["Name of applicant", "Street address", "City and state", "Telephone", "Email"];
    const values = [
      "the owner of the house",
      "twelve oak lane",
      "springfield",
      "five five five",
      "none given",
    ];
    const lines = labels.flatMap((l, k) => [
      line(l, 50, 150 + 12 * k),
      line(values[k] as string, 200, 150 + 12 * k),
    ]);
    expect(flowBlocks(lines, 10)).toHaveLength(0);
  });

  it("leaves a form of three fields a row alone (should not fire)", () => {
    const lines = Array.from({ length: 6 }, (_, k) => [
      line(`field number ${k} of the form`, 50, 150 + 12 * k),
      line(`another field ${k} on the row`, 220, 150 + 12 * k),
      line(`and a third box ${k} here`, 390, 150 + 12 * k),
    ]).flat();
    expect(flowBlocks(lines, 10)).toHaveLength(0);
  });

  it("leaves a glossary of terms and definitions alone (should not fire)", () => {
    const terms = ["Fallout", "Shelter in place", "Decay", "Blast wave", "Radiation"];
    const lines = terms.flatMap((term, k) => [
      line(term, 50, 150 + 24 * k),
      line(`the material that falls after the event and`, 200, 150 + 24 * k),
      line(`settles on the ground around the site.`, 200, 162 + 24 * k),
    ]);
    expect(flowBlocks(lines, 10)).toHaveLength(0);
  });

  it("leaves a table of prose cells that start side by side alone (should not fire)", () => {
    const lines: Line[] = [];
    for (let r = 0; r < 4; r++) {
      const y = 150 + 30 * r;
      const a = flowing("Cell", 2, [34, 30]);
      const b = flowing("Note", 2, [32, 36]);
      for (let k = 0; k < 2; k++) {
        lines.push(line(a[k] as string, 50, y + 12 * k, { row: y + k }));
        lines.push(line(b[k] as string, 262, y + 12 * k, { row: y + k }));
      }
    }
    expect(flowBlocks(lines, 10)).toHaveLength(0);
  });

  it("ends the block at blank space: notes set under the columns stay out of it", () => {
    const cols = narrowColumns(150, COLS);
    const rows = new Set(cols.map((l) => l.baseline)).size;
    const bottom = Math.max(...cols.map((l) => l.baseline));
    const notes = [
      line("1 For more on the storm plan see the city's notes.", 50, bottom + 50, {
        width: 150,
        size: 8,
      }),
      line("2 For the shelters see the county's list of sites.", 50, bottom + 60, {
        width: 150,
        size: 8,
      }),
    ];
    const blocks = flowBlocks([...cols, ...notes], 10);
    expect(blocks).toHaveLength(1);
    expect(blocks[0]?.to).toBeLessThanOrEqual(rows);
  });

  it("reads two columns whose blank on a shared baseline falls a little under the gutter", () => {
    // Justified lines that end a point and a half either way: on some rows the blank between
    // the columns' lines (one line of two runs, as S3 joins them) is under the gap's width.
    const left = flowing("Left", 8, [36, 34, 38, 33]);
    const right = flowing("Right", 8, [30, 33, 29, 31]);
    const lines = left.map((t, k) => {
      const end = k % 2 ? 251.5 : 250;
      const a = line(t, 50, 150 + 12 * k, { width: end - 50 });
      const b = line(right[k] as string, 259, 150 + 12 * k, { width: 140 });
      const runs = [...a.runs, { ...(b.runs[0] as LineRun), gapBefore: "tab" as const }];
      return line("", 50, 150 + 12 * k, { runs });
    });
    const p = page(0, [...across(100), ...lines], { width: 612, height: 792 });
    const t = textOf(orderPage(p));
    const l = t.findIndex((s) => s.startsWith("Left"));
    const r = t.findIndex((s) => s.startsWith("Right"));
    expect(r - l).toBe(8);
    expect(t.slice(l, l + 8).every((s) => !s.includes("Right"))).toBe(true);
  });
});

describe("W-1270 a ragged line that reaches into the gutter (new in WP-CT)", () => {
  const g = { left: 119, right: 155, mid: 137 };
  it("keeps a line that ends before the gutter's middle in the left column", () => {
    const l = line("regions like Europe can be", 35, 374, { width: 101 });
    expect(overrun(l, l.runs[0] as LineRun, g, 10)).toBe(true);
  });
  it("does not take a line that passes the middle, or goes on across the gutter", () => {
    const past = line("Br", 63, 107, { width: 80 });
    expect(overrun(past, past.runs[0] as LineRun, g, 10)).toBe(false);
    const a = line("a line that goes", 35, 374, { width: 95 });
    const b = line("on across", 134, 374, { width: 60 });
    const both = line("", 35, 374, { runs: [...a.runs, b.runs[0] as LineRun] });
    expect(overrun(both, both.runs[0] as LineRun, g, 10)).toBe(false);
  });
  it("does not take a title in large type that ends at the gutter", () => {
    const title = line("Who feeds", 35, 120, { width: 101, size: 40 });
    expect(overrun(title, title.runs[0] as LineRun, g, 10)).toBe(false);
  });
});
