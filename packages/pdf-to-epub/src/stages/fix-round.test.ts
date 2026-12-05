import { describe, expect, it } from "vitest";
import { line, page as pageOf, run } from "../../test/lines.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import type { Block, FigureBlock } from "../types.ts";
import { inlineText } from "./s11-inline-styles.ts";
import { equationBreaks } from "./s16-floats.ts";
import { tableGrid } from "./s16-tables.ts";
import { markTitleBlocks } from "./s16-title.ts";

describe("W-128 (fix round): an author list with no title in the flow", () => {
  it("makes two side-by-side authors, a stanza and a paragraph, one byline of rows", () => {
    const first = {
      kind: "verse",
      id: "p1-b1",
      pageIndex: 0,
      align: "center",
      lines: [line("Florence Example", 143, 119), line("Example Technical University", 130, 131)],
      rows: [
        [{ kind: "text", text: "Florence Example" }],
        [{ kind: "text", text: "Example Technical University" }],
      ],
    } as Block;
    const lines = [
      line("Michael T. Sample", 385, 119),
      line("Example Technical University", 376, 131),
    ];
    const second = {
      kind: "paragraph",
      id: "p1-b2",
      pageIndex: 0,
      align: "center",
      lines,
      content: [{ kind: "text", text: "Michael T. Sample Example Technical University" }],
    } as Block;
    const got = markTitleBlocks([first, second], "A Title Drawn Elsewhere");
    expect(got).toHaveLength(1);
    const by = got[0] as Extract<Block, { kind: "paragraph" }>;
    expect(by).toMatchObject({ role: "byline", id: "p1-b1" });
    expect(by.content.filter((x) => x.kind === "break")).toHaveLength(3);
    expect(inlineText(by.content)).toContain("Michael T. Sample");
  });

  it("leaves an opening paragraph of names alone without an affiliation", () => {
    const p = {
      kind: "paragraph",
      id: "p1-b1",
      pageIndex: 0,
      lines: [line("Alice Smith and Bob Jones", 100, 100)],
      content: [{ kind: "text", text: "Alice Smith and Bob Jones" }],
    } as Block;
    expect(markTitleBlocks([p], "Elsewhere")).toEqual([p]);
  });
});

describe("W-131: equation break points", () => {
  it("breaks at top-level = and +, not inside brackets or after another sign", () => {
    // h = (I − P) h + P h      and      J = −1/N
    const main = line("", 0, 100, {
      runs: [
        run("h", 100, 100),
        run("=", 120, 100),
        run("(I", 140, 100),
        run("−", 155, 100),
        run("P)h", 170, 100),
        run("+", 200, 100),
        run("Ph", 220, 100),
        run("−", 260, 100),
        run("x", 280, 100),
      ],
    });
    expect(equationBreaks([main]).map(Math.round)).toEqual([120, 200, 260].map(Math.round));
    const unary = line("", 0, 100, {
      runs: [
        run("J", 100, 100),
        run("=", 130, 100),
        run("−", 140, 100),
        run("1", 160, 100),
        run("N", 200, 100),
      ],
    });
    expect(equationBreaks([unary])).toEqual([130]);
  });

  it("does not break under a fraction's numerator", () => {
    const main = line("", 0, 110, {
      runs: [
        run("a", 100, 110),
        run("+", 140, 110),
        run("bb", 160, 110),
        run("=", 200, 110),
        run("c", 240, 110),
      ],
    });
    const over = line("x+y", 130, 100, { row: 1 });
    expect(equationBreaks([main, over])).toEqual([200]);
  });
});

describe("W-130 (fix round): group headings over cmidrules", () => {
  it("writes a row of group headings and the column headings under it as the header", () => {
    const rule = (x: number, y: number, width: number) => ({
      box: { x, y, width, height: 0 },
      stroke: true,
      fill: false,
    });
    const tline = (cells: Array<[string, number]>, baseline: number) => ({
      ...line("", 0, baseline, { runs: cells.map(([t, x]) => run(t, x, baseline)) }),
      float: "t",
    });
    const lines = [
      tline(
        [
          ["IC SWE", 140],
          ["Mgr", 260],
        ],
        100,
      ),
      tline(
        [
          ["Task", 60],
          ["A", 120],
          ["B", 180],
          ["A", 240],
          ["B", 300],
        ],
        116,
      ),
      tline(
        [
          ["UI", 60],
          ["1%", 120],
          ["2%", 180],
          ["3%", 240],
          ["4%", 300],
        ],
        132,
      ),
      tline(
        [
          ["Server", 60],
          ["5%", 120],
          ["6%", 180],
          ["7%", 240],
          ["8%", 300],
        ],
        144,
      ),
    ];
    const pg = pageOf(0, lines, {
      paths: [
        rule(55, 88, 290),
        rule(115, 104, 80),
        rule(235, 104, 80),
        rule(55, 120, 290),
        rule(55, 150, 290),
      ],
    });
    const g = tableGrid(pg, "t", { x: 50, y: 80, width: 300, height: 80 }, 10);
    expect(g?.head).toBe(2);
    const text = g?.rows.map((r) => r.map((c) => c.lines.map((l) => l.text).join(" ")));
    expect(text?.[0]).toEqual(["", "IC SWE", "Mgr"]);
    expect(g?.rows[0]?.map((c) => c.span ?? 1)).toEqual([1, 2, 2]);
    expect(text?.[1]).toEqual(["Task", "A", "B", "A", "B"]);
    expect(text?.[3]).toEqual(["Server", "5%", "6%", "7%", "8%"]);
  });
});

describe("W-131: hints on the markup", () => {
  it("writes data-kind, data-text-pt, data-px-per-pt and data-breaks on an equation", () => {
    const eq: FigureBlock = {
      kind: "figure",
      id: "e1",
      pageIndex: 0,
      imageId: "e1",
      width: 1,
      alt: "Equation",
      float: "equation",
      widthEm: 10,
      hints: { kind: "equation", textPt: 10, pxPerPt: 3, breaks: [45, 219] },
    };
    const html = renderBlocks([eq], {
      images: { e1: { href: "images/e1.png", mediaType: "image/png", bytes: new Uint8Array() } },
    } as never);
    expect(html).toContain(
      'data-kind="equation" data-text-pt="10" data-px-per-pt="3" data-breaks="45 219"',
    );
  });
});
