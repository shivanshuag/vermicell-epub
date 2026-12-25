import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { bodyText, line, page, run } from "../../test/lines.ts";
import { makePdf, type PageSpec, type TextSpec } from "../../test/pdf.ts";
import { pdfjsExtractor } from "../extract/pdfjs.ts";
import { convertPdf } from "../index.ts";
import type { Block, FloatRegion, Run } from "../types.ts";
import { type QuarterTurn, turnBox, turnBoxBack } from "./s2-sideways.ts";
import {
  afterSentence,
  gridComplete,
  holdsSentence,
  rowsCut,
  turnedProse,
} from "./s16-sideways.ts";
import { turnedTextDrops } from "./s19-ledger.ts";

const W = 620;
const H = 800;

/** A place on the turned page, on the page as printed. */
const back = (turn: QuarterTurn, x: number, y: number): [number, number] =>
  turn === 90 ? [y, H - x] : [W - y, x];

/** Upright text in one column, and a table printed sideways in the other. */
function sidewaysTable(turn: QuarterTurn, rows: string[][], extra: PageSpec = {}): PageSpec {
  const put = (text: string, x: number, y: number, size = 9): TextSpec => {
    const [px, py] = back(turn, x, y);
    return { text, x: px, y: py, size, rotate: turn === 90 ? 90 : -90 };
  };
  const top = 60;
  const level = (y: number) => ({ from: back(turn, 60, y), to: back(turn, 700, y) });
  const left = turn === 90 ? 330 : 40;
  return {
    width: W,
    height: H,
    texts: [
      ...Array.from({ length: 40 }, (_, k) => ({
        text: bodyText(0, k, 46),
        x: left,
        y: 60 + 14 * k,
        size: 10,
      })),
      put("Table 2. Yields of the four fields", 60, top),
      ...rows.flatMap((row, r) =>
        row.map((cell, c) => put(cell, 64 + 210 * c, top + 22 + 14 * r + (r ? 4 : 0))),
      ),
      ...(extra.texts ?? []),
    ],
    rules: [level(top + 10), level(top + 28), level(top + 22 + 14 * rows.length)],
  };
}
const ROWS = [
  ["Field", "Wheat", "Barley"],
  ["North", "10.5", "3.25"],
  ["South", "12.4", "4.75"],
  ["East", "15.1", "5.50"],
  ["West", "17.8", "6.00"],
];
async function book(spec: PageSpec) {
  const plain: PageSpec = {
    width: W,
    height: H,
    texts: Array.from({ length: 40 }, (_, k) => ({
      text: bodyText(1, k, 90),
      x: 60,
      y: 60 + 14 * k,
      size: 10,
    })),
  };
  const r = await convertPdf(await makePdf([spec, plain]), { extractor: pdfjsExtractor() });
  expect(r.gaveUp).toBeUndefined();
  const files = unzipSync(r.epub as Uint8Array);
  const text = Object.entries(files)
    .filter(([name]) => /ch\d+\.xhtml$/.test(name))
    .map(([, bytes]) => new TextDecoder().decode(bytes))
    .join("\n");
  return { text, words: text.replace(/<[^>]*>/g, " ").replace(/\s+/g, " "), report: r.report };
}

describe("W-1850 a table printed sideways on a page of upright text", () => {
  it("a place turned and turned back is the same place", () => {
    const box = { x: 10, y: 20, width: 30, height: 5 };
    expect(turnBox(box, 90, 100, 200)).toEqual({ x: 175, y: 10, width: 5, height: 30 });
    expect(turnBox(box, 270, 100, 200)).toEqual({ x: 20, y: 60, width: 5, height: 30 });
    for (const turn of [90, 270] as const)
      expect(turnBoxBack(turnBox(box, turn, 100, 200), turn, 100, 200)).toEqual(box);
  });

  for (const turn of [90, 270] as const)
    it(`is a table of cells under its caption, read ${turn === 90 ? "upwards" : "downwards"}`, async () => {
      const { text, words, report } = await book(sidewaysTable(turn, ROWS));
      expect(report.rules["W-1850"]).toBe(1);
      expect(text).toMatch(/<figcaption>(?:<b>)?Table 2\./);
      for (const cell of ROWS.flat()) expect(words).toContain(cell);
      expect(words.match(/17\.8/g)).toHaveLength(1);
      expect(report.dropped?.sample.filter((d) => d.rule === "W-1853")).toEqual([]);
    });

  it("a table's cells must hold every sign printed there, in any script", () => {
    const cell = (text: string) => ({ lines: [line(text, 0, 0)] });
    const region = {
      grid: {
        head: 1,
        rows: [
          [cell("الحقل"), cell("القمح")],
          [cell("شمال"), cell("12")],
        ],
      },
    } as unknown as FloatRegion;
    const runs = ["الحقل", "القمح", "شمال", "12"].map((t) => run(t, 0, 0) as Run);
    expect(gridComplete(region, [], runs)).toBe(true);
    expect(gridComplete(region, [], [...runs, run("†", 0, 0) as Run])).toBe(false);
    expect(gridComplete(region, [], runs.slice(1))).toBe(false);
  });

  it("rows cut inside a cell are no cells to read", () => {
    const grid = (rows: string[][]) => ({
      head: 1,
      rows: rows.map((r) => r.map((t) => ({ lines: t ? [line(t, 0, 0)] : [] }))),
    });
    const head = ["Place", "Notes"];
    expect(rowsCut(grid([head, ["Barn A", "near the"], ["", "old gate"]]))).toBe(true);
    expect(rowsCut(grid([head, ["Barn A", "near"], ["Barn B", "far off"]]))).toBe(false);
    expect(rowsCut(grid([head, ["Barn A", "Near."], ["", "far off"]]))).toBe(false);
  });

  it("nothing is put inside a sentence", () => {
    const p = (text: string): Block => ({
      kind: "paragraph",
      id: text,
      pageIndex: 0,
      content: [{ kind: "text", text }],
    });
    const cut = [p("It was"), p("a long"), p("road."), p("They walked.")];
    expect(afterSentence(cut, 1)).toBe(3);
    expect(afterSentence(cut, 3)).toBe(3);
    expect(afterSentence([p("It was"), p("a long road")], 1)).toBe(2);
  });

  describe("W-2025 text that stops at the end of a full line goes on", () => {
    const block = (kind: string, pageIndex: number, text: string, widths = [200, 200]) =>
      ({
        kind,
        id: text,
        pageIndex,
        content: [{ kind: "text", text }],
        lines: widths.map((width, i) => ({
          ...line(text, 50, 100 + 12 * i, { size: 10, pageIndex }),
          box: { x: 50, y: 100 + 12 * i, width, height: 10 },
        })),
      }) as unknown as Block;
    const p = (page: number, text: string, widths?: number[]) =>
      block("paragraph", page, text, widths);
    const open = p(0, "Die Wellen laufen durch die");

    it("past a heading and a caption, to the first sentence that ends", () => {
      const rest = [
        block("heading", 1, "Aus der Forschung"),
        p(1, "Zwei Sterne"),
        p(1, "kreisen (Bild)."),
        p(2, "Raumzeit fort."),
      ];
      expect(afterSentence([open, ...rest], 1)).toBe(4);
      const hyphen = p(0, "Die Mitarbeitenden er-");
      expect(afterSentence([hyphen, p(1, "Das Schloss."), p(2, "kunden es.")], 1)).toBe(2);
    });
    it("with no such place on the next page, before the text and its heading", () => {
      const blocks = [
        p(0, "Ein Satz."),
        block("heading", 0, "Wellen"),
        open,
        p(1, "Zwei Sterne"),
        p(2, "Raumzeit fort."),
      ];
      expect(afterSentence(blocks, 3)).toBe(1);
    });
    it("not after a short last line, one line, or an end sign (should not fire)", () => {
      for (const last of [
        p(0, "Photo by the Example Agency", [200, 90]),
        p(0, "Example Agency", [200]),
        p(0, "So it stays.” ■"),
      ])
        expect(afterSentence([last, p(1, "The next story."), p(1, "More.")], 1)).toBe(1);
    });
  });
});

describe("W-1851 a figure's caption printed sideways", () => {
  const photo = (spec: PageSpec): PageSpec => ({
    ...spec,
    images: [{ x: 70, y: 100, width: 200, height: 500, pixels: [40, 100] }],
  });
  const text = Array.from({ length: 40 }, (_, k) => ({
    text: bodyText(0, k, 46),
    x: 330,
    y: 60 + 14 * k,
    size: 10,
  }));
  it("turns the figure upright with it", async () => {
    const caption = { text: "Figure 3. The harbour", x: 285, y: 400, size: 9, rotate: 90 };
    const r = await book(photo({ width: W, height: H, texts: [...text, caption] }));
    expect(r.report.rules["W-1851"]).toBe(1);
    expect(r.text).toMatch(/<img[^>]*float-p1-s\d[\s\S]*?<figcaption>(?:<b>)?Figure 3\./);
  });
  it("an axis title alone turns nothing", async () => {
    const label = { text: "Height (km)", x: 64, y: 400, size: 9, rotate: 90 };
    const r = await book(photo({ width: W, height: H, texts: [...text, label] }));
    expect(r.report.rules["W-1851"]).toBeUndefined();
    expect(r.text).not.toContain("float-p1-s");
  });
});

describe("W-1853 turned text left out is named in the ledger", () => {
  const turned = (text: string, x: number, from: number, angle = 90) =>
    run(text, x, from, { size: 8, angle } as Partial<Run>) as Run;
  const drops = (rotated: Run[], extra = {}) =>
    turnedTextDrops([page(0, [], { rotated, ...extra })], new Set());

  it("a running head, a licence line and a watermark, a line at a time", () => {
    const got = drops([
      turned("Downloaded", 410, 500),
      { ...turned("by a reader", 410, 456) },
      turned("Chapter two", 12, 100, -90),
      turned("DRAFT", 200, 300, 45),
    ]);
    expect(got.map((d) => [d.kind, d.text, d.edge ?? false])).toEqual([
      ["sideways-text", "Downloaded by a reader", true],
      ["sideways-text", "Chapter two", true],
      ["turned-text", "DRAFT", false],
    ]);
  });
  it("not what a picture shows, nor what is accounted for; a table of cells shows none", () => {
    const label = turned("Height", 100, 200);
    const box = { x: 50, y: 50, width: 200, height: 200 };
    const float = { id: "f", pageIndex: 0, kind: "figure", box, text: "" };
    expect(drops([label], { floats: [float] })).toEqual([]);
    expect(drops([label], { floats: [{ ...float, grid: { head: 0, rows: [] } }] })).toHaveLength(1);
    expect(turnedTextDrops([page(0, [], { rotated: [label] })], new Set([label]))).toEqual([]);
  });
});

describe("W-2061, W-2062 a whole sentence of running text", () => {
  it("is long and ends; a sign of Chinese counts for several letters", () => {
    const long = "The first of the two groups keeps to the north of the plain, and the second one ";
    expect(holdsSentence(`${long}${long.toLowerCase()}`)).toBe(false);
    expect(holdsSentence(`${long}${long.toLowerCase()}.`)).toBe(true);
    expect(holdsSentence(`${long}. Contents. Editorial.`)).toBe(false);
    expect(holdsSentence(`${"两个牧群在平原上分开居住，".repeat(4)}。`)).toBe(true);
    expect(holdsSentence("总人口中中度或重度粮食不安全发生率。")).toBe(false);
  });
});

describe("W-2061 a paragraph set the other way than most of its page", () => {
  // The page is read turned: its long table lies on its side, the paragraph stands upright.
  const words = [
    "The two groups keep apart on the plain, the first of",
    "them in the north, the second along the river, where",
    "their herds have come to drink since the old wells",
    "failed.",
  ];
  const sheet = (y: number, upright = words): PageSpec => ({
    width: W,
    height: H,
    texts: [
      ...upright.map((text, k) => ({ text, x: 60, y: y + 13 * k, size: 10 })),
      ...Array.from({ length: 14 }, (_, r) =>
        ["Parish", "Herds of the first group", "Herds of the second group", "Wells"].map(
          (text, c) => ({
            text: r ? `${text.slice(0, 6)} ${r}${c}` : text,
            x: 150 + 22 * r,
            y: 700 - 130 * c,
            size: 9,
            rotate: 90,
          }),
        ),
      ).flat(),
    ],
  });

  it("is written before the page's table when it stands above it", async () => {
    const { words: out, report } = await book(sheet(60));
    expect(out).toContain(`${words.join(" ")}`);
    expect(out.indexOf("The two groups")).toBeLessThan(out.indexOf("Parish"));
    expect(report.rules["W-2061"]).toBe(1);
  });

  it("and after it when it stands below", async () => {
    const { words: out } = await book(sheet(740));
    expect(out.indexOf("The two groups")).toBeGreaterThan(out.indexOf("Parish"));
  });

  it("a running head and a stamp stay in the ledger", async () => {
    const { words: out, report } = await book(sheet(60, words.slice(0, 1)));
    expect(out).not.toContain("The two groups");
    expect(report.dropped?.sample.some((d) => d.rule === "W-1853")).toBe(true);
  });

  it("rows of numbers, small print and ragged labels are no paragraph", () => {
    const stack = (texts: string[], size = 10) =>
      texts.map((t, k) => line(t, 60, 60 + 1.3 * size * k, { size }));
    expect(turnedProse(stack(words), 10)).toHaveLength(1);
    expect(turnedProse(stack(words, 7), 10)).toHaveLength(0);
    expect(turnedProse(stack(["North", "The far south of it", "East"]), 10)).toHaveLength(0);
    expect(turnedProse(stack(["12 14 18 21", "13 15 19 22", "14 16 10 23"]), 10)).toHaveLength(0);
    const label = ["Share of learners who did not", "reach the second level in both", "subjects."];
    expect(turnedProse(stack(label), 10)).toHaveLength(0);
  });
});
