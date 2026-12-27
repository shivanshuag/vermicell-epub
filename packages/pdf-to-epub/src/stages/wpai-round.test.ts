// WP-AI: press books, second round. Notes' line-end hyphens decided like the body's (W-700),
// link-target outlines (W-701), display titles under chapter labels (W-702, W-703), caption
// entries in other languages (W-704), lone undecodable ornaments (W-705), chapter titles cut
// into two regions (W-706), compound halves written in lower case (W-707), a hyphen repeated
// at the next line's start (W-708).

import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import { candidate, para, line as streamLine, stats as streamStats } from "../../test/stream.ts";
import type { Block, HeadingBlock, Line, NoteBlock, OutlineEntry } from "../types.ts";
import { resolveHyphens } from "./s13-hyphenation.ts";
import { settleHeadings } from "./s14-headings.ts";
import { linkFootnotes } from "./s15-footnotes.ts";
import { dropLinkIcons, dropLoneOrnaments, inlineText } from "./s18-inlines.ts";

describe("W-700: a note's line-end hyphens are decided like the body's", () => {
  const marked = (y: number, marker: string, text: string): Line => {
    const runs = [
      run(marker, 61, y, { size: 6, script: "sup" }),
      run(text, 73, y, { size: 8.5, gapBefore: "none" }),
    ];
    return { ...line(text, 61, y, { runs, pageIndex: 0 }), text: `${marker}${text}` };
  };
  const para = (id: string, text: string, ref?: string): Block => ({
    kind: "paragraph",
    id,
    pageIndex: 0,
    content: [
      { kind: "text", text },
      ...(ref ? [{ kind: "text" as const, text: ref, style: { sup: true } }] : []),
    ],
  });
  // The body uses "make" and "up" as words and "organization" whole; "makeup" never.
  const body: Block[] = [
    para("p1", "They make it up as they go. Make sure to look it up, make the most of it", "1"),
    para("p2", "The organization of the work. The organization grew. Make it up.", "2"),
  ];
  const noteText = (lines: Line[]) => {
    const out = linkFootnotes({ blocks: body, zones: [{ pageIndex: 0, lines }] });
    resolveHyphens(out.blocks);
    return out.blocks
      .filter((b): b is NoteBlock => b.kind === "note")
      .map((b) => inlineText(b.content));
  };

  it("keeps a compound's hyphen and joins a broken word (should fire)", () => {
    const lines = [
      marked(500, "1", "On the make-"),
      line("up of the board, see the report.", 61, 510),
      marked(520, "2", "On its organi-"),
      line("zation, see the report.", 61, 530),
    ];
    const [one, two] = noteText(lines);
    expect(one).toContain("make-up of the board");
    expect(two).toContain("organization, see");
  });

  it("leaves a note without line-end hyphens as it was (should not fire)", () => {
    const lines = [marked(500, "1", "See the report of the board"), line("for the year.", 61, 510)];
    const [one] = noteText(lines);
    expect(one).toContain("See the report of the board for the year.");
  });

  it("decides the hyphens in a note's further paragraphs too (should fire)", () => {
    const note: NoteBlock = {
      kind: "note",
      id: "n1",
      pageIndex: 0,
      noteId: "fn-1",
      marker: "1",
      content: [{ kind: "text", text: "See the report." }],
      more: [
        [
          { kind: "text", text: "On its organi-" },
          { kind: "join", mark: "hyphen" },
          { kind: "text", text: "zation, see the report." },
        ],
      ],
    };
    const blocks = [...body, note];
    resolveHyphens(blocks);
    expect(inlineText(note.more?.[0] ?? [])).toBe("On its organization, see the report.");
  });
});

const heads = (blocks: Block[]) =>
  blocks.filter((b): b is HeadingBlock => b.kind === "heading").map((h) => [h.level, h.navLabel]);

describe("W-701: an outline of link-target names is no outline", () => {
  const blocks = () => [
    candidate([streamLine("Chapter 1 Origins", 50, 100, { page: 3, size: 16 })]),
    para([streamLine("Body text of the first chapter runs on here.", 50, 140, { page: 3 })]),
    candidate([streamLine("Chapter 2 Growth", 50, 100, { page: 9, size: 16 })]),
    para([streamLine("Body text of the second chapter runs on here.", 50, 140, { page: 9 })]),
  ];
  const entry = (title: string, pageIndex: number): OutlineEntry => ({
    title,
    target: { pageIndex },
    children: [],
  });
  const settle = (outline: OutlineEntry[]) =>
    settleHeadings({ blocks: blocks(), outline, outlineUsable: true, stats: streamStats() });

  it("falls back to style ranking when every entry is a target name (should fire)", () => {
    const out = settle([entry("ref28", 5), entry("ref29", 12), entry("ref30", 20)]);
    expect(out.source).toBe("style");
    expect(heads(out.blocks).map((h) => h[1])).toEqual(["Chapter 1 Origins", "Chapter 2 Growth"]);
  });

  it("keeps an outline of titles (should not fire)", () => {
    const out = settle([
      entry("Chapter 1 Origins", 3),
      entry("Chapter 2 Growth", 9),
      entry("Index", 20),
    ]);
    expect(out.source).toBe("outline");
  });
});

describe("W-702, W-703: a display title under a chapter label", () => {
  const settle = (blocks: Block[]) =>
    settleHeadings({ blocks, outline: [], outlineUsable: false, stats: streamStats() });

  it("a large label takes the bold title paragraph below it (should fire)", () => {
    const chapter = (n: number, page: number, title: string[]) => [
      candidate([streamLine(`Capítulo ${n}`, 50, 60, { page, size: 25 })], { align: undefined }),
      para(title.map((t, i) => streamLine(t, 50, 121 + 19.5 * i, { page, size: 16, bold: true }))),
      para([streamLine("O texto do capítulo começa aqui e segue.", 50, 300, { page })]),
    ];
    const out = settle([
      ...chapter(1, 10, ["AÇÕES DO PROGRAMA", "NAS EMPRESAS"]),
      ...chapter(2, 20, ["OFICINAS DE PRODUTOS", "DE LIMPEZA"]),
    ]);
    expect(heads(out.blocks).map((h) => h[1])).toEqual([
      "Capítulo 1: AÇÕES DO PROGRAMA NAS EMPRESAS",
      "Capítulo 2: OFICINAS DE PRODUTOS DE LIMPEZA",
    ]);
  });

  it("a body-text paragraph below a label stays body text (should not fire)", () => {
    const out = settle([
      candidate([streamLine("Capítulo 1", 50, 60, { page: 10, size: 25 })], { align: undefined }),
      para([streamLine("O texto do capítulo começa aqui e segue,", 50, 121, { page: 10 })]),
    ]);
    expect(heads(out.blocks).map((h) => h[1])).toEqual(["Capítulo 1"]);
  });

  it("a body-size chapter label over a large title ranks over bold sections (should fire)", () => {
    const chapter = (n: number, page: number) =>
      candidate(
        [
          streamLine(`Capítulo ${n}.`, 50, 60, { page, size: 10, bold: true }),
          streamLine(`Title of chapter ${n}`, 50, 84, { page, size: 19 }),
        ],
        {
          align: undefined,
          label: [{ kind: "text", text: `Capítulo ${n}.` }],
          content: [{ kind: "text", text: `Title of chapter ${n}` }],
          navLabel: `Capítulo ${n}: Title of chapter ${n}`,
        },
      );
    const section = (t: string, page: number) =>
      candidate([streamLine(t, 50, 200, { page, size: 11, bold: true })], { align: undefined });
    const out = settle([
      chapter(1, 10),
      section("1.1. First section", 12),
      section("1.2. Second section", 14),
      chapter(2, 20),
      section("2.1. Third section", 22),
    ]);
    expect(heads(out.blocks).map((h) => h[0])).toEqual([1, 2, 2, 1, 2]);
  });
});

describe("W-704: outline entries naming figures and tables in other languages", () => {
  const entry = (title: string, pageIndex: number): OutlineEntry => ({
    title,
    target: { pageIndex },
    children: [],
  });
  const blocks = () => [
    candidate([streamLine("Metodología", 50, 100, { page: 3, size: 16 })]),
    para([streamLine("El texto del capítulo.", 50, 140, { page: 3 })]),
    candidate([
      streamLine("Tabla 1. Ficha técnica de las encuestas", 50, 200, { page: 3, size: 16 }),
    ]),
    candidate([streamLine("Resultados", 50, 100, { page: 9, size: 16 })]),
    candidate([streamLine("Figura 1. Tipo de acreditación", 50, 300, { page: 9, size: 16 })]),
    candidate([streamLine("Conclusiones", 50, 100, { page: 15, size: 16 })]),
  ];
  it("makes no heading of a caption entry (should fire)", () => {
    const out = settleHeadings({
      blocks: blocks(),
      outline: [
        entry("Metodología", 3),
        entry("Tabla 1. Ficha técnica de las encuestas", 3),
        entry("Resultados", 9),
        entry("Figura 1. Tipo de acreditación", 9),
        entry("Conclusiones", 15),
      ],
      outlineUsable: true,
      stats: streamStats(),
    });
    expect(out.source).toBe("outline");
    expect(heads(out.blocks).map((h) => h[1])).toEqual([
      "Metodología",
      "Resultados",
      "Conclusiones",
    ]);
  });
  it("reads the caption words of right-to-left languages too", () => {
    const captions = ["תרשים 6: שיעור הנבדקים", "الجدول 2: النتائج", "نمودار ۳: نتایج"];
    const [head, text, , next, , last] = blocks() as [Block, Block, Block, Block, Block, Block];
    const caption = (k: number) =>
      candidate([streamLine(captions[k] as string, 50, 400, { page: 6 * k + 3, size: 16 })]);
    const out = settleHeadings({
      blocks: [head, text, caption(0), next, caption(1), last, caption(2)],
      outline: [
        entry("Metodología", 3),
        entry("Resultados", 9),
        entry("Conclusiones", 15),
        ...captions.map((t, k) => entry(t, 6 * k + 3)),
      ],
      outlineUsable: true,
      stats: streamStats(),
    });
    expect(heads(out.blocks).filter((h) => captions.includes(h[1] as string))).toEqual([]);
  });
});

describe("W-705: lone undecodable ornaments", () => {
  const p = (id: string, text: string): Block => ({
    kind: "paragraph",
    id,
    pageIndex: 0,
    content: [{ kind: "text", text }],
  });
  const text = (b: Block | undefined) =>
    b?.kind === "paragraph" ? inlineText(b.content) : b?.kind;

  it("drops a lone ornament and makes a paragraph of them a break (should fire)", () => {
    const blocks = [
      p("a", "Contents \uFFFD"),
      p("b", "\uFFFD"),
      p("c", "SECTION I \uFFFD The Start"),
    ];
    expect(dropLoneOrnaments(blocks)).toBe(3);
    expect(blocks.map(text)).toEqual(["Contents", "scene-break", "SECTION I The Start"]);
  });

  it("keeps U+FFFD in undecodable text and inside words (should not fire)", () => {
    const blocks = [
      p("a", "Die \uFFFD\uFFFD\uFFFD blieb \uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD"),
      p("b", "L\uFFFDeducazione \uFFFD"),
    ];
    expect(dropLoneOrnaments(blocks)).toBe(0);
    expect(blocks.map(text)).toEqual([
      "Die \uFFFD\uFFFD\uFFFD blieb \uFFFD\uFFFD\uFFFD\uFFFD\uFFFD\uFFFD",
      "L\uFFFDeducazione \uFFFD",
    ]);
  });

  it("keeps a lone U+FFFD beside a formula's sign (W-1861, should not fire)", () => {
    const blocks = [p("a", "across scales \uFFFD = \uFFFD\uFFFD to 1000 samples")];
    expect(dropLoneOrnaments(blocks)).toBe(0);
    expect(text(blocks[0])).toBe("across scales \uFFFD = \uFFFD\uFFFD to 1000 samples");
  });
});

describe("W-706: a chapter title cut into two regions runs on", () => {
  const settle = (blocks: Block[]) =>
    settleHeadings({ blocks, outline: [], outlineUsable: false, stats: streamStats() });
  const chapter = (n: number, page: number, gap: number) => [
    candidate(
      [
        streamLine(`Capítulo ${n}`, 300, 80, { page, size: 15 }),
        streamLine("Importancia del Mercadeo de", 50, 110, { page, size: 27 }),
      ],
      {
        align: undefined,
        label: [{ kind: "text", text: `Capítulo ${n}` }],
        content: [{ kind: "text", text: "Importancia del Mercadeo de" }],
        navLabel: `Capítulo ${n}: Importancia del Mercadeo de`,
      },
    ),
    candidate(
      [
        streamLine("Contenidos para el Sector", 50, 110 + gap, { page, size: 27 }),
        streamLine("Hostelero en Cali", 50, 144 + gap, { page, size: 27 }),
      ],
      { align: undefined },
    ),
    para([streamLine("El texto del capítulo empieza aquí.", 50, 300, { page })]),
  ];

  it("joins the title's second part to the labelled heading (should fire)", () => {
    const out = settle([...chapter(1, 10, 34), ...chapter(2, 20, 34)]);
    expect(heads(out.blocks).map((h) => h[1])).toEqual([
      "Capítulo 1: Importancia del Mercadeo de Contenidos para el Sector Hostelero en Cali",
      "Capítulo 2: Importancia del Mercadeo de Contenidos para el Sector Hostelero en Cali",
    ]);
  });

  it("keeps a heading set apart from the title (should not fire)", () => {
    const out = settle([...chapter(1, 10, 80), ...chapter(2, 20, 80)]);
    expect(heads(out.blocks).map((h) => h[1])).not.toContain(
      "Capítulo 1: Importancia del Mercadeo de Contenidos para el Sector Hostelero en Cali",
    );
  });
});

describe("W-707: a compound's free half is a word written in lower case", () => {
  const split = (head: string, tail: string, words: string): Block[] => [
    { kind: "paragraph", id: "w", pageIndex: 0, content: [{ kind: "text", text: words }] },
    {
      kind: "paragraph",
      id: "s",
      pageIndex: 0,
      content: [
        { kind: "text", text: `Die ${head}-` },
        { kind: "join", mark: "hyphen" },
        { kind: "text", text: `${tail} in der Zeit.` },
      ],
    },
  ];
  const joined = (blocks: Block[]) => {
    resolveHyphens(blocks);
    const b = blocks[1];
    return b?.kind === "paragraph" ? inlineText(b.content) : "";
  };

  it("joins a noun the book only capitalises (should fire)", () => {
    const blocks = split(
      "Welt",
      "wirtschaft",
      "Die Welt und die Welt. Die Wirtschaft, die Wirtschaft.",
    );
    expect(joined(blocks)).toContain("Weltwirtschaft");
  });

  it("keeps two lower-case words as a compound (should not fire)", () => {
    const blocks = split("self", "aware", "Be self and self. Be aware and aware.");
    expect(joined(blocks)).toContain("self-aware");
  });
});

describe("W-708: a hyphen repeated at the next line's start is one hyphen", () => {
  const joined = (a: string, b: string) => {
    const block: Block = {
      kind: "paragraph",
      id: "p",
      pageIndex: 0,
      content: [
        { kind: "text", text: a },
        { kind: "join", mark: "hyphen" },
        { kind: "text", text: b },
      ],
    };
    resolveHyphens([block]);
    return inlineText((block as Extract<Block, { kind: "paragraph" }>).content);
  };

  it("keeps one hyphen (should fire)", () => {
    expect(joined("uma realização bem-", "-sucedida e não")).toBe(
      "uma realização bem-sucedida e não",
    );
  });

  it("leaves a line-start dash after a word as a dash (should not fire)", () => {
    expect(joined("the end of the line-", "- and more")).not.toContain("line-and");
  });
});

describe("W-2361 an icon that is a link", () => {
  const url = "https://people.example/0001";
  const t = (text: string, href?: string) => ({
    kind: "text" as const,
    text,
    ...(href ? { href } : {}),
  });
  const para = (...content: ReturnType<typeof t>[]): Block => ({
    kind: "paragraph",
    id: "a",
    pageIndex: 0,
    content,
  });
  const read = (b: Block) => (b.kind === "paragraph" ? inlineText(b.content) : "");

  it("goes after each name (should fire)", () => {
    const b = para(t("Ann Lee1"), t("\uFFFD", url), t(", Bo Ek2"), t("\uFFFD", `${url}2`));
    expect(dropLinkIcons([b])).toBe(2);
    expect(read(b)).toBe("Ann Lee1, Bo Ek2");
  });

  it("stays as a letter lost from a word, a longer link or unlinked text (should not fire)", () => {
    const kept = [
      para(t("see "), t("\uFFFD", url), t("ducation")),
      para(t("see "), t("\uFFFD", url), t("the site", url)),
      para(t("see "), t("L\uFFFDage", url)),
      para(t("at 4"), t("\uFFFD"), t(" (top row)")),
      para(t("at 4"), t("\uFFFD", "#p4"), t(" (top row)")),
    ];
    expect(dropLinkIcons(kept)).toBe(0);
  });
});
