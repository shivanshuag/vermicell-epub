import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import type { Line, PathBox } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const text = (n: number, x: number, y: number, width: number, from = 0): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(1, from + k, width / 5), x, y + 12 * k, { size: 10, width }),
  );

/** A drawn chart: a frame, and pieces of every size in it. */
const chart = (x: number, y: number, width: number, height: number): PathBox[] => [
  { box: { x, y, width, height }, stroke: true, fill: false },
  ...Array.from({ length: 6 }, (_, i) => ({
    box: {
      x: x + 8 + (i * (width - 20)) / 6,
      y: y + 10 + 9 * i,
      width: width / 9,
      height: height - 20 - 9 * i,
    },
    stroke: false,
    fill: true,
  })),
];

const captions = (lines: Line[], paths: PathBox[], width = 595) => {
  const p = page(0, lines, { width, height: 842, paths });
  return detectPageFloats(p, floatMetrics([p]))
    .filter((f) => f.kind === "figure")
    .sort((a, b) => a.box.y - b.box.y)
    .map((f) => f.caption?.map((l) => l.text) ?? []);
};

describe("W-2165 small print beside a title is no part of the title", () => {
  const title = [
    line("Networks of friends and the", 200, 100, { size: 20, width: 260 }),
    line("ranking of popular people", 200, 124, { size: 20, width: 250 }),
  ];
  const print = [
    line("Left: the network drawn as", 40, 92, { size: 7, width: 90 }),
    line("a graph, with a dot for each", 40, 100, { size: 7, width: 90 }),
    line("person and a line for each", 40, 108, { size: 7, width: 90 }),
  ];
  const read = (lines: Line[]) =>
    orderPage(page(0, lines, { width: 595, height: 842 })).regions.flatMap((r) =>
      r.lines.map((l) => l.text),
    );
  // S3 gives lines that overlap in height one row.
  const rows = (lines: Line[], row: number) => lines.map((l) => ({ ...l, row }));

  it("reads the title alone, then the block whole", () => {
    const out = read([
      ...rows([title[0] as Line, print[1] as Line], 1),
      print[0] as Line,
      print[2] as Line,
      title[1] as Line,
      ...text(20, 200, 170, 300),
    ]);
    const at = out.indexOf("Networks of friends and the");
    expect(out.slice(at, at + 5)).toEqual([...title, ...print].map((l) => l.text));
  });

  it("leaves a paragraph that wraps around the title alone", () => {
    const on = line("in every town of the land", 20, 116, { size: 7, width: 110 });
    const out = read([
      ...rows([title[0] as Line, print[1] as Line], 1),
      print[0] as Line,
      print[2] as Line,
      on,
      ...text(20, 200, 170, 300),
    ]);
    expect(out).toContain(`${print[1]?.text} ${title[0]?.text}`);
  });

  it("leaves a tag of one line on the title's row", () => {
    const tag = line("for the third time", 40, 100, { size: 7, width: 60 });
    const out = read([
      ...rows([title[0] as Line, tag], 1),
      title[1] as Line,
      ...text(20, 200, 170, 300),
    ]);
    expect(out[0]).toBe("for the third time Networks of friends and the");
  });
});

describe("W-2166 a caption whose lines hang from the text after its label", () => {
  const cut = (second: number | Line, more: Line[] = [], marks: PathBox[] = []) => {
    const first = line("", 60, 330, {
      runs: [
        run("Figure 1:", 60, 330, { width: 45 }),
        run("Accuracy of every model on all of the questions, by the length", 112, 330, {
          width: 400,
          gapBefore: "space",
        }),
      ],
    });
    return captions(
      [
        first,
        typeof second === "number"
          ? line("of the prompt and the number of worked examples.", second, 349.5, { width: 250 })
          : second,
        ...more,
        ...text(20, 60, 400, 460),
      ],
      [...chart(100, 100, 380, 210), ...marks],
    );
  };
  it("takes the widely spaced lines that hang", () => {
    expect(cut(112)[0]).toHaveLength(2);
  });
  it("stops at a row of cells, the header of a table", () => {
    expect(cut(112, [line("Tokens", 400, 349.5, { width: 40 })])[0]).toHaveLength(1);
  });
  it("leaves a line with a mark drawn between its words, which the text would lose", () => {
    const parted = line("", 112, 349.5, {
      runs: [
        run("of the prompt.", 112, 349.5, { width: 70 }),
        run(": the first model", 200, 349.5, { width: 80, gapBefore: "space" }),
      ],
    });
    const mark = { box: { x: 187, y: 341.5, width: 8, height: 8 }, stroke: false, fill: true };
    expect(cut(parted)[0]).toHaveLength(2);
    expect(cut(parted, [], [mark])[0]).toHaveLength(1);
  });
  it("stops at a line that starts elsewhere", () => {
    expect(cut(150)[0]).toHaveLength(1);
  });
});
