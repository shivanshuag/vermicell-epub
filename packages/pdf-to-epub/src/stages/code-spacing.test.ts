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

it("W-2067 parts a listing at a table between two of its lines", () => {
  const row = (text: string, y: number) => line([{ text, mono: true }], { y });
  const lines = [
    row("> head(x)", 100),
    row("id  size", 112),
    row("# 25 more", 172),
    row("> y", 184),
  ];
  const zones = { pageIndex: 0, regions: [region(lines)], notes: [], continuesNote: false };
  const texts = (y: number, height: number) =>
    buildParagraphs(zones, stats(), [{ x: 50, y, width: 100, height }]).map((p) => [
      p.kind,
      p.lines.map((l) => l.text),
    ]);
  expect(texts(116, 42)).toEqual([
    ["code", ["> head(x)", "id  size"]],
    ["code", ["# 25 more", "> y"]],
  ]);
  expect(texts(190, 42)).toHaveLength(1);
  // A part of one line is still code.
  expect(texts(170, 8).map(([kind]) => kind)).toEqual(["code", "code"]);
});

it("W-2068 keeps the columns of a listing in line across a wide gap", () => {
  // Characters are 5 points wide here; the second list starts 30 characters in.
  const row = (left: string, right: string, y: number) => {
    const l = line(
      [
        { text: left, mono: true },
        { text: right, mono: true, gap: "tab" },
      ],
      { x: 50, y },
    );
    const second = l.runs[1];
    if (second) second.x = 200;
    l.box.width = 150 + 5 * right.length;
    return l;
  };
  const text = (rows: [string, string][]) => {
    const lines = rows.map(([a, b], i) => row(a, b, 100 + 12 * i));
    const zones = { pageIndex: 0, regions: [region(lines)], notes: [], continuesNote: false };
    const s = stats();
    const { blocks } = classifyBlocks(zones, buildParagraphs(zones, s), s, {
      pageCount: 1,
      width: 400,
      height: 600,
    });
    return blocks.map((b) => (b.kind === "code" ? b.text : b.kind)).join("|");
  };
  expect(
    text([
      ["a1", "a1"],
      ["a120", "a2"],
      ["a13", "a120"],
    ]),
  ).toBe("a1    a1\na120  a2\na13   a120");
  // Rows that would not fit on a small screen keep one space there.
  const long = "a note that is set well out to the right";
  expect(
    text([
      ["one()", long],
      ["a_longer_name()", "next"],
    ]),
  ).toBe(`one() ${long}\na_longer_name()${" ".repeat(15)}next`);
  // A row that fits on one line there stays on one, whatever the others do.
  const wide = "=".repeat(60);
  expect(
    text([
      ["one.py", "[ 50%] 0.12 s"],
      ["two.py", "[100%] 0.14 s"],
      [wide, "="],
    ]),
  ).toBe(`one.py [ 50%] 0.12 s\ntwo.py [100%] 0.14 s\n${wide} =`);
});

it("W-2146 counts the columns of a grid wider than its characters", () => {
  // Characters 5 wide in columns of 6; a word stands in the middle of its columns.
  const row = (words: [number, string][], y: number) => {
    const l = line(
      words.map(([, text]) => ({ text, mono: true })),
      { y },
    );
    words.forEach(([column, text], i) => {
      const run = l.runs[i];
      if (run) Object.assign(run, { x: 50 + 6 * column + 0.5, width: 6 * text.length - 1 });
    });
    const [first, last] = [l.runs[0], l.runs.at(-1)];
    if (first && last) l.box = { ...l.box, x: first.x, width: last.x + last.width - first.x };
    return l;
  };
  const code = [
    "def f(a, b):",
    "    if a == b:",
    "        return a",
    "    x   = [a, b]",
    "    y   = 2",
  ];
  const lines = code.map((text, i) =>
    row(
      [...text.matchAll(/\S+/gu)].map((m) => [m.index, m[0]]),
      100 + 12 * i,
    ),
  );
  const zones = { pageIndex: 0, regions: [region(lines)], notes: [], continuesNote: false };
  const s = stats();
  const { blocks } = classifyBlocks(zones, buildParagraphs(zones, s), s, {
    pageCount: 1,
    width: 400,
    height: 600,
  });
  expect(blocks).toMatchObject([{ kind: "code", text: code.join("\n") }]);
});
