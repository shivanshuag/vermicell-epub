// WP-M (third round): side boxes read as blocks of their own (W-170), and right-to-left column
// order from the script profile (W-171).
import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Line, PathBox } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";

const textOf = (layout: ReturnType<typeof orderPage>) =>
  layout.regions.flatMap((r) => r.lines.map((l) => l.text));

/**
 * Two columns (x 50–250 and 280–480) of 20 lines; rows 8–11 hold a pull quote in 14 pt over
 * the gutter (x 160–370), the columns running short beside it. Each of those rows comes from
 * S3 as one line: left text, quote, right text.
 */
function pullQuotePage(withBox: boolean) {
  const lines: Line[] = [];
  for (let k = 0; k < 20; k++) {
    const y = 100 + 12 * k;
    const quote = k >= 8 && k <= 11;
    if (!quote) {
      lines.push(line(`L${k} ${bodyText(0, k, 36)}`, 50, y, { width: 200, row: k }));
      lines.push(line(`R${k} ${bodyText(1, k, 36)}`, 280, y, { width: 200, row: k }));
      continue;
    }
    const left = run(`L${k} ${bodyText(0, k, 14)}`, 50, y, { width: 90 });
    const q = run(`Q${k} the quoted words go here`, 165, y, { width: 200, size: 14 });
    const right = run(`R${k} ${bodyText(1, k, 14)}`, 390, y, { width: 90 });
    lines.push(line("", 50, y, { runs: [left, q, right], row: k }));
  }
  const paths: PathBox[] = withBox
    ? [{ box: { x: 158, y: 182, width: 214, height: 60 }, fill: true, stroke: false }]
    : [];
  return page(0, lines, { width: 530, paths });
}

describe("W-170 a pull quote over the gutter (WP-M)", () => {
  it("reads both columns whole and the quote as a block of its own", () => {
    const t = textOf(orderPage(pullQuotePage(true)));
    const l = t.filter((s) => s.startsWith("L"));
    const r = t.filter((s) => s.startsWith("R"));
    const q = t.filter((s) => s.startsWith("Q"));
    expect(l).toHaveLength(20);
    expect(r).toHaveLength(20);
    expect(q).toHaveLength(4);
    // The left column, then the right one, each in order; the quote never inside a column.
    const iL = l.map((s) => t.indexOf(s));
    const iR = r.map((s) => t.indexOf(s));
    expect(Math.max(...iL)).toBeLessThan(Math.min(...iR));
    for (const s of q) {
      const i = t.indexOf(s);
      expect(i < Math.min(...iL) || i > Math.max(...iL)).toBe(true);
    }
    expect(iR.every((v, i) => i === 0 || v > (iR[i - 1] as number))).toBe(true);
  });

  it("without the tint the rows across the gutter weave the columns (should fire)", () => {
    const t = textOf(orderPage(pullQuotePage(false)));
    // Some line holds words of both columns.
    expect(t.some((s) => /L\d+ /.test(s) && /R\d+ /.test(s))).toBe(true);
  });
});

/** A grid of tinted cards, two by two, each of four lines, under a title. */
function cardsPage(withBox: boolean) {
  const lines: Line[] = [line("Cards about the data we hold", 50, 60, { size: 20 })];
  const paths: PathBox[] = [];
  const corners: Array<[number, number]> = [
    [50, 100],
    [270, 100],
    [50, 200],
    [270, 200],
  ];
  for (const [ci, [x, y0]] of corners.entries()) {
    // The cards' rows are not on the same baselines (each card sets its text from its top).
    const top = y0 + ci * 3;
    for (let k = 0; k < 4; k++)
      lines.push(line(`C${ci}.${k} ${bodyText(ci, k, 26)}`, x + 8, top + 12 * k, { row: 0 }));
    if (withBox)
      paths.push({ box: { x, y: y0 - 12, width: 200, height: 80 }, fill: true, stroke: false });
  }
  return page(0, lines, { width: 530, paths });
}

describe("W-170 a grid of tinted cards (WP-M)", () => {
  it("reads each card whole, row by row of cards", () => {
    const t = textOf(orderPage(cardsPage(true)));
    expect(t[0]).toMatch(/^Cards/);
    const cards = t.slice(1).map((s) => s.slice(0, 2));
    expect(cards).toEqual([
      ...Array(4).fill("C0"),
      ...Array(4).fill("C1"),
      ...Array(4).fill("C2"),
      ...Array(4).fill("C3"),
    ]);
  });
});

/** A one-column flow with a framed box holding two columns of references. */
function refBoxPage(withBox: boolean) {
  const lines: Line[] = [];
  for (let k = 0; k < 6; k++) lines.push(line(`T${k} ${bodyText(0, k, 80)}`, 50, 100 + 12 * k));
  // Inside the box: two columns of six entries, on shared rows, 1.2 em apart, so the page's
  // own tests (its rows run on one pitch through the box) do not part them.
  for (let k = 0; k < 6; k++) {
    const y = 184 + 12 * k;
    lines.push(
      line("", 60, y, {
        runs: [
          run(`A${k} ${bodyText(2, k, 38)}`, 60, y, { width: 190 }),
          run(`B${k} ${bodyText(3, k, 38)}`, 262, y, { width: 190 }),
        ],
      }),
    );
  }
  for (let k = 0; k < 6; k++) lines.push(line(`U${k} ${bodyText(4, k, 80)}`, 50, 268 + 12 * k));
  const paths: PathBox[] = withBox
    ? [{ box: { x: 54, y: 172, width: 404, height: 78 }, fill: false, stroke: true }]
    : [];
  return page(0, lines, { width: 530, paths });
}

describe("W-170 a two-column box in a one-column flow (WP-M)", () => {
  it("reads the box's left column, then its right", () => {
    const t = textOf(orderPage(refBoxPage(true)));
    const a = t.filter((s) => s.startsWith("A")).map((s) => t.indexOf(s));
    const b = t.filter((s) => s.startsWith("B")).map((s) => t.indexOf(s));
    expect(a).toHaveLength(6);
    expect(b).toHaveLength(6);
    expect(Math.max(...a)).toBeLessThan(Math.min(...b));
    // The page's own text stays in order around it.
    const tu = t.filter((s) => /^[TU]/.test(s)).map((s) => s.split(" ")[0]);
    expect(tu).toEqual(["T0", "T1", "T2", "T3", "T4", "T5", "U0", "U1", "U2", "U3", "U4", "U5"]);
  });

  it("without the frame the entries are read row by row (should fire)", () => {
    const t = textOf(orderPage(refBoxPage(false)));
    expect(t.some((s) => /A\d+ /.test(s) && /B\d+ /.test(s))).toBe(true);
  });
});

/**
 * Two columns of a Hebrew report (x 50–250 and 280–480), each line of words followed by a line
 * of figures (a table's years): most lines have no letters, most letters are Hebrew.
 */
function hebrewPage() {
  const HE = "שלום עולם זה טקסט בעברית על המערכת הפיננסית והיציבות שלה";
  const lines: Line[] = [];
  for (let k = 0; k < 24; k++) {
    const y = 100 + 12 * k;
    for (const [side, x] of [
      ["R", 280],
      ["L", 50],
    ] as const) {
      const text =
        k % 3 === 0 ? `${side}${k} ${HE}` : `${side}${k} 2019 2020 2021 2022 2023 2024 2025`;
      const l = line(text, x, y, { width: 200, row: k });
      if (k % 3 === 0) {
        l.dir = "rtl";
        for (const r of l.runs) r.dir = "rtl";
      }
      lines.push(l);
    }
  }
  return page(0, lines, { width: 530 });
}

describe("W-171 right-to-left column order from the script (WP-M)", () => {
  it("reads the right column first when most letters run right to left", () => {
    const layout = orderPage(hebrewPage());
    expect(layout.columns).toBe(2);
    const t = textOf(layout);
    expect(t[0]?.startsWith("R")).toBe(true);
    expect(t.slice(0, 24).every((s) => s.startsWith("R"))).toBe(true);
  });
});
