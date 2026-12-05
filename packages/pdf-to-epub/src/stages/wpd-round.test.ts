// WP-D round: text the clip only seems to hide (W-133), a title inside a picture's pieces
// (W-210), a run set out into the gutter (W-211), a formula's loose scripts (W-212), a hanging
// sign with a wide limit (W-213), appendix-numbered captions (W-114).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { outsideClip } from "../extract/pdfjs.ts";
import type { Line, LineRun, PathBox } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { orderPage, outdented } from "./s6-reading-order.ts";
import { attachScripts, CAPTION_START, detectPageFloats, floatMetrics } from "./s16-floats.ts";

describe("W-133 text is hidden only when its glyphs miss the clip (WP-D)", () => {
  const clip = { x0: 50, y0: 34, x1: 145, y1: 44, rect: true };

  it("keeps a run whose baseline is under a line-box clip but whose glyphs are in it", () => {
    // Baseline at y 47 (y down), em box up to 37: the clip ends at 44.
    expect(outsideClip(clip, 64, 47, 37)).toBe(false);
  });

  it("still hides a run wholly below or beside the clip (should fire)", () => {
    expect(outsideClip(clip, 64, 70, 60)).toBe(true);
    expect(outsideClip(clip, 300, 40, 30)).toBe(true);
    // With no height given, the baseline alone decides, as before.
    expect(outsideClip(clip, 64, 47)).toBe(true);
  });
});

describe("W-213 a hanging sign reaches as far as its limits (WP-D)", () => {
  const hanging = (text: string, x: number, top: number) =>
    item(text, x, top, { y: top, height: 10, width: 7 });

  it("keeps a sum with a wide limit at a line's start on its row", () => {
    const got = buildLines(
      cleanRuns(
        itemsPage([
          item("Suppose that each edge has a weight; and let", 20, 86, { width: 200 }),
          hanging("∑", 20, 91),
          item("e∈E(G)", 27.5, 104, { size: 7, width: 22 }),
          item("w(e). The weight of the cut is defined here.", 52, 100, { width: 160 }),
        ]),
      ),
      0,
    );
    const row = got.find((l) => l.text.includes("w(e)"));
    expect(row?.text).toContain("∑");
    expect(got.some((l) => l.text.trim() === "∑")).toBe(false);
  });

  it("leaves a sign with a word-spaced full-size run after it alone (should not fire)", () => {
    const got = buildLines(
      cleanRuns(
        itemsPage([
          hanging("∑", 20, 91),
          item("far away text set on its own row", 120, 100, { width: 150 }),
        ]),
      ),
      0,
    );
    expect(got.some((l) => l.text.trim() === "∑")).toBe(true);
  });

  it("does not take a small run by the sign's top as a limit (should not fire)", () => {
    const got = buildLines(
      cleanRuns(
        itemsPage([
          item("Suppose that each edge has a weight; and let", 20, 86, { width: 200 }),
          hanging("∑", 20, 91),
          item("d", 27.5, 90, { size: 7, width: 30 }),
          item("w(e). The weight of the cut is defined here.", 60, 100, { width: 160 }),
        ]),
      ),
      0,
    );
    expect(got.some((l) => l.text.trim() === "∑")).toBe(true);
  });
});

describe("W-211 a run set out into the gutter stays in its column (WP-D)", () => {
  // Two columns of entries; each right-hand entry's first line starts 15 pt left of the
  // column's other lines (a hanging number).
  const lines: Line[] = [];
  for (let k = 0; k < 36; k++) {
    const y = 80 + 12 * k;
    lines.push(line(`L${k} ${bodyText(0, k, 36)}`, 72, y, { width: 219 }));
    const first = k % 6 === 0;
    lines.push(
      line(`R${k} ${bodyText(1, k, 36)}`, first ? 320 : 338, y, { width: first ? 219 : 201 }),
    );
  }

  it("reads the left column whole before the right one", () => {
    const layout = orderPage(page(0, lines, { width: 600, height: 800 }));
    const order = layout.regions.flatMap((r) => r.lines.map((l) => l.text.split(" ")[0]));
    const lastLeft = order.lastIndexOf("L35");
    const firstRight = order.indexOf("R0");
    expect(lastLeft).toBeLessThan(firstRight);
  });

  it("takes a run past the gutter's middle, clear of the run before it, as outdented", () => {
    const g = { mid: 314.5 };
    const alone = line("32. Fujisawa Y, Yoshino K", 320, 70);
    expect(outdented(alone, alone.runs[0] as LineRun, g, 10)).toBe(true);
    const left = run("Soufir N,", 240, 70, { width: 51 });
    const right = run("32. Fujisawa Y,", 320, 70, { width: 80 });
    const both = line("", 240, 70, { runs: [left, right] });
    expect(outdented(both, right, g, 10)).toBe(true);
  });

  it("does not take a line across the gutter apart (should not fire)", () => {
    const g = { mid: 314.5 };
    // A word space before it: the line runs on across the gutter.
    const a = run("a heading set across", 200, 70, { width: 117 });
    const b = run("both columns", 319, 70, { width: 70 });
    const across = line("", 200, 70, { runs: [a, b] });
    expect(outdented(across, b, g, 10)).toBe(false);
    // A run that starts before the middle.
    const c = run("crosses", 300, 70, { width: 40 });
    expect(outdented(line("", 300, 70, { runs: [c] }), c, g, 10)).toBe(false);
  });
});

describe("W-212 a formula's loose scripts go back onto their line (WP-D)", () => {
  it("puts a limit wider than its operator after the operator, in one piece", () => {
    const host = line("", 100, 200, {
      runs: [
        run("|P| =", 100, 200, { width: 25 }),
        run("max", 130, 200, { width: 18, gapBefore: "space" }),
        run("|v − u|,", 152, 200, { width: 35, gapBefore: "space" }),
      ],
    });
    const script = line("[u,v]∈P", 126, 207, { size: 7, width: 26 });
    const body = Array.from({ length: 30 }, (_, k) => line(bodyText(0, k, 64), 50, 300 + 12 * k));
    const pages = [page(0, [host, script, ...body])];
    const p = pages[0] as (typeof pages)[number];
    attachScripts(p, p.lines.slice(0, 2), floatMetrics(pages));
    const got = p.lines[0]?.runs.map((r) => r.text);
    expect(got).toEqual(["|P| =", "max", "[u,v]∈P", "|v − u|,"]);
    expect(p.lines[0]?.runs[2]?.script).toBe("sub");
  });

  it("keeps x order when no host run starts under the script (should not change)", () => {
    const host = line("", 100, 200, {
      runs: [
        run("∫", 100, 200, { width: 6 }),
        run("T", 106, 200, { width: 6, gapBefore: "none" }),
        run("f dx", 125, 200, { width: 20, gapBefore: "space" }),
      ],
    });
    const script = line("d", 112, 196, { size: 6, width: 4 });
    const body = Array.from({ length: 30 }, (_, k) => line(bodyText(0, k, 64), 50, 300 + 12 * k));
    const pages = [page(0, [host, script, ...body])];
    const p = pages[0] as (typeof pages)[number];
    attachScripts(p, p.lines.slice(0, 2), floatMetrics(pages));
    const xs = p.lines[0]?.runs.map((r) => r.x) ?? [];
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });
});

describe("W-210 a title cuts a picture's pieces apart (WP-D)", () => {
  it("leaves a title between a bar of badges and a logo beside it as text", () => {
    const B = 10;
    const body = Array.from({ length: 40 }, (_, k) =>
      line(bodyText(0, k, 90), 57, 300 + 12 * k, { width: 470 }),
    );
    const t1 = line("The theoretical framework of", 57, 143, { size: 24, width: 330 });
    const t2 = line("acceptability: a questionnaire", 57, 169, { size: 24, width: 380 });
    const badges = [
      line("RESEARCH", 61, 104, { size: 13, width: 70 }),
      line("Open Access", 463, 104, { size: 13, width: 73 }),
    ];
    const path = (x: number, y: number, w: number, h: number): PathBox => ({
      box: { x, y, width: w, height: h },
      stroke: false,
      fill: true,
    });
    const paths = [
      path(57, 90, 481, 16),
      path(57, 90, 80, 16),
      path(510, 113, 28, 28),
      path(517, 115, 14, 14),
      path(517, 119, 13, 10),
      path(515, 131, 3, 3),
      path(520, 132, 2, 2),
      path(525, 131, 2, 3),
    ];
    const pages = [page(0, [...badges, t1, t2, ...body], { width: 595, height: 842, paths })];
    const p = pages[0] as (typeof pages)[number];
    const floats = detectPageFloats(p, floatMetrics(pages));
    const titleTaken = p.lines.filter((l) => l.size === 24 && l.float);
    expect(titleTaken).toEqual([]);
    expect(floats.every((f) => f.box.y + f.box.height <= 121 || f.box.y >= 175 - B)).toBe(true);
  });
});

describe("W-114 captions numbered in an appendix (WP-D)", () => {
  it("finds a caption whose number has a letter and a stop", () => {
    expect(CAPTION_START.test("Table F.1: Principal notation.")).toBe(true);
    expect(CAPTION_START.test("Figure A.2. Results")).toBe(true);
    expect(CAPTION_START.test("Table 2: Results")).toBe(true);
    expect(CAPTION_START.test("Tables are drawn below.")).toBe(false);
  });
});
