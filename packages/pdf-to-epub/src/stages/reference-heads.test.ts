import { describe, expect, it } from "vitest";
import type { Block, Line, ParagraphBlock, VerseBlock } from "../types.ts";
import { settleHeadings } from "./s14-headings.ts";
import { referenceTitle } from "./s16-references.ts";

const stats = { bodySize: 10, linePitch: 12, paraPitch: 12 };

const line = (text: string, y: number, size: number, bold = false): Line =>
  ({
    pageIndex: 7,
    text,
    size,
    baseline: y,
    box: { x: 50, y, width: text.length * 5, height: size },
    runs: [
      {
        text,
        font: "F",
        size,
        x: 50,
        width: text.length * 5,
        style: { bold, italic: false, mono: false, serif: true, smallCaps: false },
      },
    ],
  }) as unknown as Line;

let y = 700;
const para = (id: string, text: string, size = 10, bold = false): ParagraphBlock => {
  y -= 14;
  return {
    kind: "paragraph",
    id,
    pageIndex: 7,
    lines: [line(text, y, size, bold)],
    content: [{ kind: "text", text }],
  };
};
const head = (id: string, text: string, size: number, level = 1): Block => ({
  ...para(id, text, size, true),
  align: undefined,
  className: undefined,
  kind: "heading",
  level,
  navLabel: text,
  chapterStart: false,
  source: "style",
});
const entries = () => [
  para("r1", "1. Hill A, Lake B (2004) A study of things. J Things 30: 425–437.", 8),
  para("r2", "2. Marsh C, Field D (2004) Another study. J Things 61: 541–547.", 8),
  para("r3", "3. Stone E (2003) A third study of things. J Things 60: 4.", 8),
];
const settle = (blocks: Block[]) =>
  settleHeadings({ blocks, outline: [], outlineUsable: false, stats });
const heads = (blocks: Block[]) =>
  blocks.flatMap((b) => (b.kind === "heading" ? [[b.navLabel, b.level]] : []));
const labels = (nav: ReturnType<typeof settle>["nav"]): string[] =>
  nav.flatMap((e) => [e.label, ...labels(e.children)]);

describe("W-2180 the heading of a reference list", () => {
  it("is made of a line that only names the list, at its siblings' level", () => {
    const r = settle([
      head("a", "Methods", 12),
      para("p1", "The samples were taken in the morning and kept cold."),
      head("b", "Results", 12),
      para("p2", "The samples were the same in the evening as before."),
      para("h", "References", 12, true),
      ...entries(),
    ]);
    const all = heads(r.blocks);
    expect(all.at(-1)).toEqual(["References", all[0]?.[1]]);
    expect(labels(r.nav)).toEqual(["Methods", "Results", "References"]);
    expect(r.rules["W-2180"]).toBe(1);
  });

  it("stands over a numbered list of names with one initial", () => {
    const names = [
      "Hill A, Lake B (2004) Things.",
      "Marsh C (2004) Others.",
      "Stone E (2003) More.",
    ];
    const list: Block = {
      kind: "list",
      id: "l",
      pageIndex: 7,
      ordered: true,
      items: names.map((text, i) => ({
        marker: `${i + 1}.`,
        content: [{ kind: "text", text }],
      })),
    };
    const r = settle([
      head("a", "Results", 12),
      para("p2", "The samples were the same in the evening as before."),
      para("h", "References", 12, true),
      list,
    ]);
    expect(heads(r.blocks).at(-1)?.[0]).toBe("References");
  });

  it("is not made where no entries follow", () => {
    const r = settle([
      head("a", "Methods", 12),
      para("p1", "The samples were taken in the morning and kept cold."),
      para("h", "References", 10),
      para("p2", "Two people who know the applicant should be named here."),
      para("p3", "They may be asked for a letter."),
      para("p4", "Both should have an address in the country."),
    ]);
    expect(r.rules["W-2180"]).toBeUndefined();
  });

  it("is not made over the rest of a sentence from the page before", () => {
    const r = settle([
      para("p1", "The samples were taken in the morning and kept cold.", 12),
      para("h", "References", 10),
      para("p2", "pursued. Another paper looked at the things and their use.", 12),
      para("r1", "1. Hill, A. A study of things. Things 2001, 3, 1-9."),
      para("r2", "2. Lake, B. Another study. Things 2002, 4, 1-9."),
      para("r3", "3. Marsh, C. A third study. Things 2003, 5, 1-9."),
    ]);
    expect(r.rules["W-2180"]).toBeUndefined();
  });

  it("comes off the first entry it was read with as verse", () => {
    const rows = ["r ef erenC e s", "Hill, Anna, and Bea Lake. 2008."];
    const verse: VerseBlock = {
      kind: "verse",
      id: "v",
      pageIndex: 7,
      lines: rows.map((t, i) => line(t, 300 - 12 * i, 8)),
      rows: rows.map((text) => [{ kind: "text", text }]),
    };
    const r = settle([
      para("p1", "The samples were taken in the morning and kept cold."),
      verse,
      para("r1", "“A study of things.” Journal of Things 43(1): 139–72.", 8),
      para("r2", "Marsh, Carl, and Dora V. Field. 2014. “Another.” Things 344: 856.", 8),
      para("r3", "Stone, Eve, and F. Brook. 2011. “A third.” Things 25(3): 153–72.", 8),
      para("r4", "Wood, G., and H. Dale. 2013. “A fourth.” Things 12: 1–9.", 8),
    ]);
    expect(heads(r.blocks)).toEqual([["References", 1]]);
    const text = r.blocks.map((b) =>
      b.kind === "paragraph"
        ? b.content.map((i) => (i.kind === "text" ? i.text : "")).join("")
        : "",
    );
    expect(text).toContain("Hill, Anna, and Bea Lake. 2008.");
  });

  it("reads letters drawn apart, and leaves names that also head prose", () => {
    expect(referenceTitle("R E F E R E N C E S")).toBe("REFERENCES");
    expect(referenceTitle("6. References")).toBe("6. References");
    expect(referenceTitle("Sources")).toBeUndefined();
    expect(referenceTitle("References are given in full")).toBeUndefined();
  });
});
