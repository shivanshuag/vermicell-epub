import { describe, expect, it } from "vitest";
import { candidate, line, para, stats } from "../../test/stream.ts";
import { boldTitle } from "./s10-block-types.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";

const rows = (texts: string[], page: number, look: { size?: number; bold?: boolean }) =>
  texts.map((t, i) => line(t, 50, 100 + 20 * i, { page, ...look }));
const TITLE = { size: 16, bold: true };
const body = (page: number) =>
  para(
    [0, 1, 2].map((i) =>
      line("The text of the chapter runs on. ".repeat(2), 50, 300 + 12 * i, { page }),
    ),
  );
const chapter = (n: number) =>
  candidate([line(`Chapter ${n}`, 50, 100, { page: n, size: 14, bold: true })]);
const heads = (texts: string[], look = TITLE) => {
  const b = para(rows(texts, 5, look), { align: "center" });
  const { blocks } = settleHeadings({
    blocks: [
      ...[1, 2].flatMap((n) => [chapter(n), body(n)]),
      candidate(rows(["BOOK ONE", "THE ROAD TO THE SEA"], 3, TITLE)),
      ...[body(3), chapter(4), body(4), b, body(5), chapter(6), body(6)],
    ],
    outline: [],
    outlineUsable: false,
    stats: stats(),
  });
  return blocks.flatMap((x) =>
    x.kind === "heading" ? [`${x.level} ${inlinesText(x.content)}`] : [],
  );
};
const two = ["BOOK TWO", "THE LONG WAY BACK."];
const first = "1 BOOK ONE THE ROAD TO THE SEA";

describe("W-2333 a numbered title that ends in a full stop", () => {
  it("is a heading like the numbered title set like it", () => {
    expect(heads(two).filter((h) => /BOOK/.test(h))).toEqual([
      first,
      "1 BOOK TWO THE LONG WAY BACK.",
    ]);
  });

  it("is text in the text's own type, or with no number", () => {
    expect(heads(two, { size: 10, bold: false })).not.toContainEqual(
      expect.stringMatching(/TWO|LONG/),
    );
    expect(heads(["THE LONG WAY", "BACK TO THE COAST."])).not.toContainEqual(
      expect.stringMatching(/TWO|LONG/),
    );
  });

  it("is a title in large bold lines only", () => {
    expect(boldTitle(rows(two, 5, TITLE), 10)).toBe(true);
    expect(boldTitle(rows(two, 5, { size: 12, bold: true }), 10)).toBe(false);
    expect(boldTitle(rows(two, 5, { size: 16 }), 10)).toBe(false);
  });
});
