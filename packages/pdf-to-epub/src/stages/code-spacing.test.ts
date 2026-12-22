import { expect, it } from "vitest";
import { line, region, stats } from "../../test/synthetic-lines.ts";
import { stylesheet } from "../epub/writer.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { classifyBlocks } from "./s10-block-types.ts";

function example(offset: number, step: number) {
  const row = (text: string, y: number) => line([{ text, mono: true }], { y });
  const pair = line(
    [
      { text: "x", mono: true },
      { text: "= 2", mono: true, gap: "tab" },
    ],
    { x: 60, y: 112 },
  );
  const second = pair.runs[1];
  if (second) second.x = 65 + offset;
  pair.box.width = 20 + offset;
  const lines = [row("if (x < 1) {", 100), pair, row("}", 124), row("end()", 124 + step)];
  const zones = { pageIndex: 0, regions: [region(lines)], notes: [], continuesNote: false };
  const s = stats();
  return classifyBlocks(zones, buildParagraphs(zones, s), s, {
    pageCount: 1,
    width: 400,
    height: 600,
  }).blocks;
}

it("W-41 preserves columns and an empty row in fixed-pitch code", () => {
  const blocks = example(15, 24);
  expect(blocks).toMatchObject([{ kind: "code", text: "if (x < 1) {\n  x   = 2\n}\n\nend()" }]);
  const html = renderBlocks(blocks, { images: {} });
  expect(html).toContain("<code>if (x &lt; 1) {\n  x   = 2\n}\n\nend()</code></pre>");
  expect(stylesheet()).toContain("pre, pre code { font-family: monospace; }");
});

it("keeps ordinary spaces and does not turn uneven leading into an empty row", () => {
  expect(example(7.5, 17)).toMatchObject([
    { kind: "code", text: "if (x < 1) {\n  x = 2\n}\nend()" },
  ]);
});

it("does not fill a column gutter with alignment spaces", () => {
  expect(example(120, 12)).toMatchObject([
    { kind: "code", text: "if (x < 1) {\n  x = 2\n}\nend()" },
  ]);
});

it("uses the measured cell width for several alignments", () => {
  for (const cells of [2, 4, 8, 12]) {
    expect(example(5 * cells, 12)).toMatchObject([
      { kind: "code", text: expect.stringContaining(`x${" ".repeat(cells)}= 2`) },
    ]);
  }
});
