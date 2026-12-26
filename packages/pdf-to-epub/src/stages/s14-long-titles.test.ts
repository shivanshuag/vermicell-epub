import { describe, expect, it } from "vitest";
import { candidate, line, para, stats } from "../../test/stream.ts";
import type { Block, OutlineEntry, ParagraphBlock } from "../types.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";

const LONG = [
  "Telling parents of a grave illness of their child in the hospitals of",
  "three regions: what the nurses and doctors of the wards have learned",
  "from their own practice and what the families of the children say",
  "about the first weeks after they heard of it",
];
const title = (rows = LONG, look: { size?: number; bold?: boolean } = { size: 16 }) =>
  para(rows.map((r, i) => line(r, 50, 100 + 20 * i, { page: 1, ...look })));
const body = (page: number) =>
  para(
    [0, 1, 2].map((i) =>
      line("The text of the chapter runs on. ".repeat(2), 50, 300 + 12 * i, { page }),
    ),
  );
const entry = (text: string, page: number): OutlineEntry => ({
  title: text,
  target: { pageIndex: page, y: 95 },
  children: [],
});
const heads = (b: Block, name = LONG.join(" ")) => {
  const first = candidate([line("Introduction", 50, 100, { size: 16 })]);
  const last = candidate([line("Conclusion", 50, 100, { size: 16, page: 2 })]);
  const { blocks } = settleHeadings({
    blocks: [first, body(0), b, body(1), last, body(2)],
    outline: [entry("Introduction", 0), entry(name, 1), entry("Conclusion", 2)],
    outlineUsable: true,
    stats: stats(),
  });
  return blocks.flatMap((x) => (x.kind === "heading" ? [inlinesText(x.content)] : []));
};
const rest = ["Introduction", "Conclusion"];

describe("W-2279 a long title the outline names", () => {
  it("is a heading in larger type or in bold", () => {
    expect(heads(title())).toEqual([rest[0], LONG.join(" "), rest[1]]);
    expect(heads(title(LONG, { bold: true }))).toHaveLength(3);
  });

  it("is one with a note's mark at its end", () => {
    const p: ParagraphBlock = title();
    p.content.push({ kind: "text", text: "1", style: { sup: true } });
    expect(heads(p)).toHaveLength(3);
  });

  it("is text in the text's own type, which a writer copied into the outline", () => {
    expect(heads(title(LONG, {}))).toEqual(rest);
  });

  it("is text where it ends as a sentence, or has more words than the entry", () => {
    const stop = [...LONG.slice(0, 3), `${LONG[3]}.`];
    expect(heads(title(stop), stop.join(" "))).toEqual(rest);
    expect(heads(title(), LONG.slice(0, 3).join(" "))).toEqual(rest);
  });
});
