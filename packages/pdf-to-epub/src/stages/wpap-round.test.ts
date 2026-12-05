// WP-AP: typeset books, round 4 (W-840 … W-849): outline sections on early pages, bare chapter
// labels, credit lines, index turnovers, numbered section heads, contents turnovers and titles
// stacked in display capitals.

import { describe, expect, it } from "vitest";
import { candidate, line, para, stats as streamStats } from "../../test/stream.ts";
import {
  full,
  type Item,
  type LineSpec,
  type RunSpec,
  region,
  short,
  line as sline,
  stack,
  stats,
} from "../../test/synthetic-lines.ts";
import type { Block, HeadingBlock, Line, OutlineEntry, PageZones } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { type BlockContext, classifyBlocks } from "./s10-block-types.ts";
import { inlineText } from "./s11-inline-styles.ts";
import { inlinesText, labelled, settleHeadings } from "./s14-headings.ts";
import { type ContentsRow, linkContents } from "./s16-contents.ts";

const ctx = (over: Partial<BlockContext> = {}): BlockContext => ({
  pageCount: 100,
  width: 400,
  height: 800,
  ...over,
});
const zonesOf = (lines: Line[], pageIndex = 0): PageZones => ({
  pageIndex,
  regions: [{ ...region(lines, pageIndex), box: { x: 50, y: 90, width: 300, height: 610 } }],
  notes: [],
  continuesNote: false,
});
const classify = (lines: Line[], pageIndex = 0) => {
  const zones = zonesOf(lines, pageIndex);
  return classifyBlocks(zones, buildParagraphs(zones, stats()), stats(), ctx());
};
const paraTexts = (lines: Line[]) =>
  buildParagraphs(zonesOf(lines), stats()).map((p) => ({
    kind: p.kind,
    text: p.lines.map((l) => l.text).join(" / "),
  }));
const blockText = (b: Block) =>
  b.kind === "paragraph" || b.kind === "heading" ? inlineText(b.content) : "";
type Row = [string | RunSpec[], LineSpec];
const rows = (items: Row[], y0 = 100, lp = 12) =>
  items.map(([c, s], i) => sline(c, { y: y0 + lp * i, ...s }));

const long = (page: number, y = 300) =>
  para([
    line(
      "This paragraph runs on for long enough to be body text and not any kind of heading at all, with more than forty words in it so that the page it sits on is a page of text and never a title page, whatever else is on it.",
      50,
      y,
      { page, width: 300 },
    ),
    line("and more words.", 50, y + 12, { page }),
  ]);
const head = (text: string, page: number, y = 100, size = 14, bold = true) =>
  candidate([line(text, 50, y, { page, size, bold })], { align: undefined });
const entry = (title: string, pageIndex: number): OutlineEntry => ({
  title,
  target: { pageIndex },
  children: [],
});
const settle = (blocks: Block[], outline: OutlineEntry[] = []) =>
  settleHeadings({
    blocks,
    outline,
    outlineUsable: outline.length > 0,
    stats: streamStats(),
  });
const headings = (blocks: Block[]) =>
  blocks.filter((b): b is HeadingBlock => b.kind === "heading").map((h) => inlinesText(h.content));

describe("W-840 outline sections on an early page of body text", () => {
  it("takes a section in the outline's style on page 3 once a matched heading came before", () => {
    const blocks = [
      head("Planning Cities for People", 0, 100, 20),
      long(0),
      head("1. Introduction", 2),
      long(2),
      head("7. Discussion", 8),
      long(8),
      head("8. Conclusions", 9),
      long(9),
    ];
    const outline = [
      entry("Planning Cities for People", 0),
      entry("7. Discussion", 8),
      entry("8. Conclusions", 9),
    ];
    expect(headings(settle(blocks, outline).blocks)).toContain("1. Introduction");
  });
});

describe("W-841 a bare chapter word over a title in display type", () => {
  const lines = [
    sline([{ text: "Chapter", bold: true }], { y: 100, size: 11 }),
    sline("Revisiting the Science of", { y: 128, size: 24 }),
    sline("Human Settlements in a", { y: 158, size: 24 }),
    sline("Century of Fast Growing", { y: 188, size: 24 }),
    sline("Cities", { y: 218, size: 24 }),
  ];

  it("lets the title run past HEADING_MAX_LINES and pairs it with the label", () => {
    const pb = classify(lines);
    const title = pb.blocks.find((b) => blockText(b).startsWith("Revisiting"));
    expect(title?.kind === "paragraph" && title.flow?.heading).toBeTruthy();
  });

  it("names the nav entry by the title alone", () => {
    expect(labelled("Chapter", "Revisiting the Science")).toBe("Revisiting the Science");
  });
});

describe("W-842 credit lines each open with a lead-in", () => {
  it("breaks before each lead-in at the line's left", () => {
    const lines = rows([
      ["Satz: Florian Hartmann, Martina Weber, Paul Krause und Team", { right: 350 }],
      ["Umschlaggestaltung: Jutta Pabst, Anna Klein, Maria Schulz", { right: 350 }],
      ["Frontcover: Photo of the river at night by Anna Klein", { right: 350 }],
      ["Backcover: Photo of the old town hall", { right: 240 }],
    ]);
    expect(paraTexts(lines)).toHaveLength(4);
  });

  it("leaves a title turned over onto a line that opens with a word and a colon", () => {
    const lines = rows([
      ["[31] Jamie Sun, Yuliana Xie, Hui Zhang and Christa Falkenberg. Less Is", { right: 350 }],
      ["More: Sparse Graph Mining with Compact Matrix Decomposition. Statistical", { right: 350 }],
      ["Analysis and Data Mining: The Open Data Science Journal 1, 1, 6–22.", { right: 340 }],
    ]);
    expect(paraTexts(lines)).toHaveLength(1);
  });

  it("takes no sentence before a cue for a lead-in", () => {
    const lines = rows([
      [
        "Kuschel, Karl Josef: Die Aktualität Katharina Mommsens „Goethe und Nacht“.",
        { right: 350 },
      ],
      [
        "Vorwort zur Neuausgabe. In: Mommsen, Katharina: Goethe und 1001 Nacht.",
        {
          right: 350,
        },
      ],
      ["Berlin: Lindenau, 2006, XIV–XXI.", { right: 200 }],
    ]);
    expect(paraTexts(lines)).toHaveLength(1);
  });

  it("takes no line under one ending in a colon for a credit", () => {
    const lines = rows([
      [
        "Smend, Rudolf: Johann David Michaelis und Eichhorn – zwei Orientalisten am",
        { right: 350 },
      ],
      ["Rande der Theologie in Göttingen. In: Moeller, Bernd (Hrsg.):", { right: 350 }],
      ["Theologie in Göttingen: Eine Vorlesungsreihe. (= Universitätsschriften,", { right: 350 }],
      ["Serie A: Schriften, Band 1). Göttingen: Vandenhoeck & Ruprecht, 1987.", { right: 340 }],
    ]);
    expect(paraTexts(lines)).toHaveLength(1);
  });

  it("takes no word ending a sentence before a cue for a lead-in", () => {
    const lines = rows([
      ["CUNHA, Angélica; COSTA, Marcos Antonio; MARTELOTTA, Mário Eduardo.", { right: 350 }],
      [
        "Linguística. In: MARTELOTTA, Mário (Org.). Manual de Linguística. 2ª ed. São",
        {
          right: 350,
        },
      ],
      ["Paulo: Contexto, 2013. p. 15-30.", { right: 200 }],
    ]);
    expect(paraTexts(lines)).toHaveLength(1);
  });

  it("takes a reference's access date for no credit", () => {
    const lines = rows([
      [
        "SILVA, Paulo. Exercise and pain in older adults. Test Journal, v. 8, n. 3, 2018.",
        {
          right: 350,
        },
      ],
      ["Disponível em: https://journal.example.com/content/8/3/e018195.", { right: 330 }],
      ["Acesso em: 18 set. 2025.", { right: 180 }],
    ]);
    expect(paraTexts(lines)).toHaveLength(1);
  });
});

describe("W-843 an index entry's page numbers turned over to the next line", () => {
  const index: Item[] = [
    "achieve, 33, 54, 58, 61, 100, 118",
    "action, 58–62, 66, 92, 112, 115",
    "Africa, 9–10, 13, 15, 19–21, 25–29,",
    { c: "37, 42–43, 45, 47, 50", s: { x: 65 } },
    "African context, 25, 119",
    "agencies, 65–66, 73",
    "agency, 119, 129",
  ];

  it("goes on its entry", () => {
    const pb = classify(stack(index), 90);
    expect(pb.indexPage).toBe(true);
    const texts = pb.blocks.map(blockText);
    expect(texts).toContain("Africa, 9–10, 13, 15, 19–21, 25–29, 37, 42–43, 45, 47, 50");
    expect(texts).toHaveLength(6);
  });
});

describe("W-850 an index entry's words turned over at a hanging indent", () => {
  const index: Item[] = [
    { c: "desvios arbitrários 114, 118, 126, 128, 130", s: { right: 300 } },
    { c: "desvios decorrentes da própria natureza arbitrária do sistema", s: { right: 350 } },
    { c: "de convenções da escrita 186, 214, 331", s: { x: 85, right: 300 } },
    { c: "desvios de natureza fonológica 115, 129", s: { right: 280 } },
    { c: "ensino", s: { right: 110 } },
    { c: "da escrita 13, 14, 18, 53", s: { x: 85, right: 230 } },
    { c: "da ortografia 13, 15, 16", s: { x: 85, right: 220 } },
  ];

  it("goes on its entry; a head word's sub-entries stay apart", () => {
    const texts = classify(stack(index), 90).blocks.map(blockText);
    expect(texts).toContain(
      "desvios decorrentes da própria natureza arbitrária do sistema de convenções da escrita 186, 214, 331",
    );
    expect(texts).toContain("ensino");
    expect(texts).toContain("da escrita 13, 14, 18, 53");
  });
});

describe("W-844 an index whose page-number lists run long", () => {
  // Lines justified to the column, most ending in the list's comma.
  const index: Item[] = [
    { c: "aquisição 11, 12, 16, 17, 18, 25, 26, 28, 29, 30, 31, 32,", s: { right: 350 } },
    { c: "40, 41, 42, 43, 80, 192, 227, 230, 231, 236, 237, 243,", s: { x: 65, right: 350 } },
    { c: "244, 245, 249, 250, 251, 253, 254, 255, 258, 259, 260,", s: { x: 65, right: 350 } },
    { c: "261, 262, 266, 267, 274, 275, 283, 285, 286, 287, 290,", s: { x: 65, right: 350 } },
    { c: "291, 292, 299", s: { x: 65 } },
    { c: "aspecto 10, 23, 33, 61, 62, 63, 66, 67, 68, 71, 76, 77,", s: { right: 350 } },
    { c: "78, 79, 80, 82, 83, 85, 86, 87, 89, 90, 91, 93, 94, 95,", s: { x: 65, right: 350 } },
    { c: "96, 97, 98, 101", s: { x: 65 } },
  ];

  it("is an index page, one entry to a paragraph", () => {
    const pb = classify(stack(index), 90);
    expect(pb.indexPage).toBe(true);
    expect(pb.blocks.map(blockText).filter(Boolean)).toHaveLength(2);
  });
});

describe("W-844 a chart's decimal tick labels are no page list", () => {
  it("leaves a page of prose and a chart's axis an ordinary page", () => {
    const body = stack(
      [
        full("La mayoría de los empleadores considera que en los últimos años han sur-"),
        full("gido nuevas carreras que realizan en forma competente actividades que"),
        full("tradicionalmente eran asignadas a los profesionales de la empresa y"),
        short("(figura 153)."),
      ],
      { y: 400, pageIndex: 90 },
    );
    const ticks = stack(
      ["80,0", "70,0", "60,0", "50,0", "40,0", "30,0", "20,0", "10,0", "0,0"].map((c) => ({
        c,
        s: { x: 85 },
      })),
      { y: 120, lp: 20, pageIndex: 90 },
    );
    const zones: PageZones = {
      pageIndex: 90,
      regions: [
        { ...region(ticks, 90), column: 0 },
        { ...region(body, 90), box: { x: 50, y: 390, width: 300, height: 60 }, band: 1 },
      ],
      notes: [],
      continuesNote: false,
    };
    const pb = classifyBlocks(zones, buildParagraphs(zones, stats()), stats(), ctx());
    expect(pb.indexPage).toBe(false);
  });
});

describe("W-845 a bold numbered section head broken by hand over two lines", () => {
  it("is prose, not verse", () => {
    const lines = rows([
      [[{ text: "2.2. La Teoría Política y el Problema de la", bold: true }], { right: 270 }],
      [[{ text: "Voluntad del Pueblo", bold: true }], {}],
    ]);
    const out = paraTexts([
      ...lines,
      ...rows(
        [
          [
            "La idea de la centralidad política del oprimido marxista que se explicó",
            { right: 350 },
          ],
          ["en el inciso anterior es una de las bases de la discusión teórica.", { right: 330 }],
        ],
        130,
      ),
    ]);
    expect(out[0]).toEqual({
      kind: "prose",
      text: "2.2. La Teoría Política y el Problema de la / Voluntad del Pueblo",
    });
  });
});

describe("W-846 a numbered section head of more than HEADING_MAX_WORDS words", () => {
  it("is a heading candidate in bold over three lines", () => {
    const lines = [
      ...rows([
        [[{ text: "1.1. La Larga Data y la Política de los Pueblos", bold: true }], { right: 340 }],
        [
          [{ text: "Indígenas: una Interpretación de las Rebeldías de", bold: true }],
          { right: 345 },
        ],
        [[{ text: "los siglos XVI y XVIII", bold: true }], {}],
      ]),
      ...rows(
        [
          ["Uno de los antecedentes más importantes de los movimientos sociales", { right: 350 }],
          ["actuales es la larga data de rebeldías acontecidas en esos siglos.", { right: 320 }],
        ],
        150,
      ),
    ];
    const pb = classify(lines, 20);
    const h = pb.blocks[0];
    expect(h?.kind === "paragraph" && h.flow?.heading).toBeTruthy();
  });
});

describe("W-847 a contents title turned over onto a second row", () => {
  it("is one entry", () => {
    const row = (text: string, y: number, number?: string): ContentsRow => {
      const l = line(text, 93, y, { page: 6, size: 9 });
      return { pageIndex: 6, text, number, entry: !!number, box: l.box, lines: [l], links: [] };
    };
    const contents = {
      pages: [6],
      title: "Contenido",
      rows: [
        row("Resumen", 100, "11"),
        row("1.1. La larga data y la política de los pueblos indígenas: una de las", 120),
        row("rebeldías acontecidas entre los siglos XVI y XVIII", 134, "28"),
        row("1.2. De las luchas de independencia al proyecto de estado", 150, "35"),
      ],
    };
    const out = linkContents(contents, []);
    const texts = (out.block?.entries ?? []).map((e) => inlinesText(e.content));
    expect(texts).toEqual([
      "Resumen",
      "1.1. La larga data y la política de los pueblos indígenas: una de las rebeldías acontecidas entre los siglos XVI y XVIII",
      "1.2. De las luchas de independencia al proyecto de estado",
    ]);
  });
});

describe("W-848 a title in display capitals that passes the fixed-pitch test", () => {
  it("is no code block", () => {
    const lines = rows(
      [
        [[{ text: "TEORIA", mono: true }], { size: 48 }],
        [[{ text: "DE FALA", mono: true }], { size: 48 }],
      ],
      150,
      56,
    );
    expect(paraTexts(lines).map((p) => p.kind)).not.toContain("code");
  });
});

describe("W-849 a title stacked in display capitals of several sizes", () => {
  it("is one heading", () => {
    const blocks = [
      head("TEORIA", 0, 100, 48, false),
      head("DOS ATOS", 0, 150, 34, true),
      head("DE FALA", 0, 200, 64, true),
      long(0, 400),
    ];
    expect(headings(settle(blocks).blocks)).toEqual(["TEORIA DOS ATOS DE FALA"]);
  });
});
