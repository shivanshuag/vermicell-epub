import { describe, expect, it } from "vitest";
import type { Block, Line, ParagraphBlock } from "../types.ts";
import { inlinesText } from "./s14-headings.ts";
import { speakerLabels } from "./s14-speaker-labels.ts";

const line = (text: string, y: number, size: number, bold: boolean): Line =>
  ({
    pageIndex: 7,
    text,
    size,
    baseline: y,
    box: { x: 50, y, width: text.length * 5, height: size },
    runs: [
      {
        text,
        font: bold ? "FB" : "F",
        size,
        x: 50,
        width: text.length * 5,
        style: { bold, italic: false, mono: false, serif: true, smallCaps: false },
      },
    ],
  }) as unknown as Line;

let n = 0;
const para = (text: string, size = 10, bold = false): ParagraphBlock => {
  n++;
  return {
    kind: "paragraph",
    id: `b${n}`,
    pageIndex: 7,
    lines: [line(text, 14 * n, size, bold)],
    content: [{ kind: "text", text }],
  };
};
const head = (text: string, level = 1, size = 16): Block => ({
  ...para(text, size, true),
  align: undefined,
  className: undefined,
  kind: "heading",
  level,
  navLabel: text,
  chapterStart: false,
  source: "outline",
});
const prose = () =>
  para("The samples were taken in the morning and kept cold until the evening of that day.");
const heads = (blocks: Block[]) =>
  blocks.flatMap((b) => (b.kind === "heading" ? [`${b.level} ${b.navLabel}`] : []));

describe("W-2272 the names of speakers", () => {
  const talk = (names: string[]) => names.flatMap((t) => [head(t, 2, 11), prose()]);
  const labels = (blocks: Block[]) => {
    const nav = blocks.flatMap((b) => (b.kind === "heading" ? [{ target: b.id }] : []));
    const left = speakerLabels(blocks, nav, () => {});
    expect(left).toHaveLength(heads(blocks).length);
    return heads(blocks);
  };

  it("take with them who speaks once in another talk", () => {
    const first = talk(["AB:", "Lake:", "AB:", "AB:", "Lake:", "Hill:"]);
    const second = talk(["AB:", "Moor:", "AB:"]);
    const last = talk(["Methods:", "Results:"]);
    const blocks = [...first, head("Later"), ...second, head("Study"), ...last];
    expect(labels(blocks)).toEqual(["1 Later", "1 Study", "2 Methods:", "2 Results:"]);
  });

  it("go back to the start of the paragraph they were cut off", () => {
    const blocks = talk(["AB:", "Lake:", "AB:", "Lake:", "Lake:", "Hill:"]);
    for (const [i, b] of blocks.entries()) {
      if (b.kind === "heading") b.className = "run-in";
      else b.id = `${blocks[i - 1]?.id}-r`;
    }
    const ids = blocks.filter((b) => b.kind === "heading").map((b) => b.id);
    expect(labels(blocks)).toEqual([]);
    expect(blocks.map((b) => b.id)).toEqual(ids);
    expect(blocks.map((b) => inlinesText((b as ParagraphBlock).content).slice(0, 9))).toEqual([
      "AB: The s",
      "Lake: The",
      "AB: The s",
      "Lake: The",
      "Lake: The",
      "Hill: The",
    ]);
    // The name stays bold, as printed; what they say does not become so.
    const [name, , said] = (blocks[0] as ParagraphBlock).content;
    expect(name).toMatchObject({ text: "AB:", style: { bold: true } });
    expect(said).not.toHaveProperty("style.bold");
  });

  it("are no headings where they take turns", () => {
    const blocks = [head("A talk"), ...talk(["AB:", "Lake:", "AB:", "AB:", "Lake:", "Hill:"])];
    expect(labels(blocks)).toEqual(["1 A talk"]);
    expect(blocks[1]).toMatchObject({ kind: "paragraph", className: "bold" });
  });

  it("take no other label with them", () => {
    const heads = [
      "Isabel:",
      "Raúl:",
      "Excerpt 2:",
      "Isabel:",
      "Raúl:",
      "Raúl:",
      "Isabel:",
      "Raúl:",
    ];
    const blocks = heads.map((t) => head(t, 3));
    speakerLabels(blocks, [], () => {});
    expect(blocks.flatMap((b) => (b.kind === "heading" ? [b.navLabel] : []))).toEqual([
      "Excerpt 2:",
    ]);
  });

  it("differ from sections in one order and from a field that comes back", () => {
    const order = ["Context:", "Methods:", "Results:"];
    expect(labels(talk([...order, ...order]))).toHaveLength(6);
    expect(labels(talk(["Summary:", "Summary:", "China:", "Summary:", "Peru:"]))).toHaveLength(5);
  });
});
