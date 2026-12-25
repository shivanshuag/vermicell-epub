import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line } from "../types.ts";
import { orderPage } from "./s6-reading-order.ts";

const text = (n: number, x: number, y: number, width: number, from = 0): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(1, from + k, width / 5), x, y + 12 * k, { size: 10, width }),
  );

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
