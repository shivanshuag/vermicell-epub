// WP-T round: close justified columns measured by their rows (W-421), titles in pieces across
// a gutter (W-422), blocks that keep their own gutters (W-423), insets in another size set into
// the middle of two columns (W-424).

import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { pullQuotes } from "./s6-boxes.ts";
import { type ColumnGrid, orderPage } from "./s6-reading-order.ts";

const texts = (lines: Line[]) => lines.map((l) => l.text);

describe("W-421 two justified columns a word space apart (WP-T)", () => {
  // S3 built each row as one line of two runs; the columns meet 8 pt apart (0.84 em at 9.5 pt),
  // and on one row the left column runs a little further (6.5 pt).
  const rows = (gapOn: (k: number) => number) =>
    Array.from({ length: 12 }, (_, k) => {
      const y = 100 + 10.5 * k;
      const end = 200.5 + (8 - gapOn(k));
      const a = run(bodyText(0, k, 30), 50, y, { size: 9.5, width: end - 50 });
      const b = run(bodyText(1, k, 30), 208.5, y, { size: 9.5, width: 140 });
      return line("", 50, y, { runs: [a, b] });
    });

  it("reads the columns one after the other (should fire)", () => {
    const lines = rows((k) => (k === 4 ? 6.5 : 8));
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(2);
    const first = layout.regions[0]?.lines ?? [];
    expect(first.length).toBe(12);
    expect(first.every((l) => l.box.x + l.box.width < 205)).toBe(true);
  });

  it("keeps a gap most rows leave narrower than 0.8 em one column (should not fire)", () => {
    const lines = rows((k) => (k === 4 ? 6.5 : 6));
    const layout = orderPage(page(0, lines));
    expect(layout.columns).toBe(1);
  });
});

describe("W-422 a title in pieces across a gutter (WP-T)", () => {
  const body = (x: number, p: number) =>
    Array.from({ length: 10 }, (_, k) => line(bodyText(p, k, 30), x, 160 + 12 * k, { width: 150 }));

  it("reads every piece of a title as one band (should fire)", () => {
    const left = body(50, 0);
    const right = body(240, 1);
    // A 20 pt title S3 left in three pieces; the middle one runs across the gutter.
    const title = [
      line("Alpha", 120, 120, { size: 20, width: 78 }),
      line("Bravo", 198, 120, { size: 20, width: 62 }),
      line("Charlie", 262, 120, { size: 20, width: 70 }),
    ];
    const layout = orderPage(page(0, [...title, ...left, ...right]));
    const first = layout.regions[0];
    expect(texts(first?.lines ?? []).join(" ")).toContain("Alpha");
    expect(texts(first?.lines ?? []).join(" ")).toContain("Charlie");
    expect(layout.regions[1]?.lines[0]?.text).toBe(left[0]?.text);
  });

  it("leaves a body-size line beside a spanning line in its column (should not fire)", () => {
    const left = body(50, 0);
    const right = body(240, 1);
    const across = line(bodyText(2, 0, 40), 50, 148, { width: 200 });
    const beside = line(bodyText(3, 0, 20), 262, 148, { width: 100 });
    const layout = orderPage(page(0, [across, beside, ...left, ...right]));
    const band = layout.regions.find(
      (r) => r.lines.includes(across) || r.lines.some((l) => l.text === across.text),
    );
    expect(band?.lines.some((l) => l.text === beside.text)).toBe(false);
  });
});

describe("W-423 a block that the page's gutters cut keeps its own (WP-T)", () => {
  it("reads two columns of prose over three columns of notes (should fire)", () => {
    const lines: Line[] = [];
    for (let k = 0; k < 8; k++) {
      lines.push(line(bodyText(0, k, 44), 40, 80 + 12 * k, { width: 200 }));
      lines.push(line(bodyText(1, k, 44), 270, 80 + 12 * k, { width: 200 }));
    }
    for (let k = 0; k < 16; k++)
      for (const [i, x] of [40, 200, 360].entries())
        lines.push(line(bodyText(2 + i, k, 26), x, 230 + 12 * k, { width: 130 }));
    const grid: ColumnGrid = {
      gutters: [
        { mid: 185, left: 170, right: 200 },
        { mid: 345, left: 330, right: 360 },
      ],
      pages: [5, 5],
      eligible: 6,
    };
    const layout = orderPage(page(0, lines), { grid });
    const top = layout.regions[0]?.lines ?? [];
    expect(top.length).toBe(8);
    expect(top.every((l) => l.box.x === 40 && l.box.width === 200)).toBe(true);
  });
});

describe("W-424 an inset in another size set into the middle of two columns (WP-T)", () => {
  // Two columns 50–250 and 270–470 at 10 pt; rows 8–17 are set narrower (left to 180, right
  // from 340) round an inset in 8.8 pt at 195–325: a title in body size and two paragraphs.
  const columns = () => {
    const lines: Line[] = [];
    for (let k = 0; k < 26; k++) {
      const narrow = k >= 8 && k <= 17;
      const y = 100 + 12 * k;
      const words = narrow ? 24 : 36;
      lines.push(line(`L${k} ${bodyText(0, k, words)}`, 50, y, { width: narrow ? 130 : 200 }));
      lines.push(
        line(`R${k} ${bodyText(1, k, words)}`, narrow ? 340 : 270, y, {
          width: narrow ? 130 : 200,
        }),
      );
    }
    return lines;
  };
  const inset = (size: number) => [
    line("In brief", 195, 200, { width: 50 }),
    ...[0, 1, 2, 3, 4, 5].map((k) =>
      line(`I${k} ${bodyText(2, k, 22)}`, 195, 212 + 11 * k + (k >= 3 ? 7 : 0), {
        size,
        width: 130,
      }),
    ),
  ];
  const textOf = (lines: Line[]) =>
    orderPage(page(0, lines)).regions.flatMap((r) => r.lines.map((l) => l.text.split(" ")[0]));
  const seq = (c: string) => Array.from({ length: 26 }, (_, k) => `${c}${k}`);

  it("reads each column whole and the inset on its own (should fire)", () => {
    const t = textOf([...columns(), ...inset(8.8)]);
    const at = (s: string) => t.indexOf(s);
    expect(t.slice(at("L0"), at("L0") + 26)).toEqual(seq("L"));
    expect(t.filter((s) => s?.startsWith("R"))).toEqual(seq("R"));
    expect(t.slice(at("In"), at("In") + 7)).toEqual(["In", "I0", "I1", "I2", "I3", "I4", "I5"]);
  });

  it("takes no inset beside text on one side only (should not fire)", () => {
    // A column of small notes beside one column of text, set narrower beside them: a gloss.
    const lines: Line[] = [];
    for (let k = 0; k < 20; k++) {
      const narrow = k >= 6 && k <= 12;
      lines.push(
        line(`B${k} ${bodyText(0, k, 40)}`, 50, 100 + 12 * k, { width: narrow ? 250 : 400 }),
      );
    }
    for (let k = 0; k < 5; k++)
      lines.push(line(`G${k} ${bodyText(3, k, 20)}`, 320, 175 + 11 * k, { size: 8.8, width: 130 }));
    expect(pullQuotes(page(0, lines), 10, [])).toEqual([]);
  });

  it("takes no inset from marks inside lines: numbers and subscripts (should not fire)", () => {
    // Two columns at 10 pt; the right one holds a numbered algorithm whose lines carry their
    // number in 8 pt and a subscript in 7 pt, with body text between them; the rest of the
    // row is a line of its own beside them.
    const lines: Line[] = [];
    for (let k = 0; k < 24; k++) {
      const y = 100 + 12 * k;
      lines.push(line(`L${k} ${bodyText(0, k, 36)}`, 50, y, { width: 240 }));
      if (k < 6 || k > 14) {
        lines.push(line(`R${k} ${bodyText(1, k, 36)}`, 310, y, { width: 240 }));
        continue;
      }
      const runs = [
        run(`${k - 5}:`, 310, y, { size: 8, width: 6 }),
        run(`Compute ${bodyText(1, k, 14)}`, 320, y, { width: 120 }),
        run("local", 442, y + 2, { size: 7, width: 14 }),
      ];
      lines.push(line("", 310, y, { runs }));
      lines.push(line(`and ${bodyText(2, k, 10)}`, 470, y, { width: 80 }));
    }
    expect(pullQuotes(page(0, lines), 10, [])).toEqual([]);
  });

  it("takes no inset from a stack of formulas (W-2290, should not fire)", () => {
    const stack = (text: string) =>
      pullQuotes(
        page(0, [
          ...columns(),
          ...[0, 1, 2, 3].map((k) => line(text, 195, 212 + 12 * k, { size: 8.8, width: 130 })),
        ]),
        10,
        [],
      );
    expect(stack("a quote of a few words")).toHaveLength(1);
    expect(stack("𝑡 = −6.854, 𝑝 = 7.657×10−12")).toEqual([]);
  });
});
