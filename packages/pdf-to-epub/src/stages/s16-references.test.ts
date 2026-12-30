import { describe, expect, it } from "vitest";
import type { Block, HeadingBlock, Line, ParagraphBlock, VerseBlock } from "../types.ts";
import { markReferences, unlinkReferenceNumbers } from "./s16-references.ts";

const para = (id: string, text: string, extra: Partial<ParagraphBlock> = {}): ParagraphBlock => ({
  kind: "paragraph",
  id,
  pageIndex: 5,
  content: [{ kind: "text", text }],
  ...extra,
});
const heading = (text: string): Block => ({
  kind: "heading",
  id: "h",
  pageIndex: 5,
  level: 1,
  navLabel: text,
  source: "style",
  chapterStart: false,
  content: [{ kind: "text", text }],
});
const text = (b: Block) =>
  "content" in b ? b.content.map((i) => ("text" in i ? i.text : "")).join("") : "";

describe("W-115 reference lists (new in paper round)", () => {
  it("makes one block per entry after the heading and joins split entries", () => {
    const blocks: Block[] = [
      para("a", "Body text before the list."),
      heading("References"),
      para("r1", "[1] A. Smith, “A study of things,” in Proc. of the"),
      para("r1b", "Conference on Stuff, 2020."),
      para("r2", "[2] B. Jones, “Another study,” J. Things, vol. 3, pp. 1–9, 2021."),
      para("r3", "[3] C. Lee, “More,” arXiv:2101.0001, 2021."),
    ];
    const r = markReferences(blocks, 10);
    const refs = r.blocks.filter((b) => b.kind === "paragraph" && b.className === "reference");
    expect(refs.map(text)).toEqual([
      "[1] A. Smith, “A study of things,” in Proc. of the Conference on Stuff, 2020.",
      "[2] B. Jones, “Another study,” J. Things, vol. 3, pp. 1–9, 2021.",
      "[3] C. Lee, “More,” arXiv:2101.0001, 2021.",
    ]);
    expect(r.entries).toBe(3);
    expect(r.blocks[0]).toMatchObject({ id: "a" });
    expect((r.blocks[0] as ParagraphBlock).className).toBeUndefined();
  });

  it("W-2276: joins no paragraph to the entry above that the outline lists", () => {
    const blocks: Block[] = [
      heading("References"),
      para("r1", "Lake Office, 2025. Register of waters. Available at: https://example.org/pdf/"),
      para("r2", "LOWA, 2023. The analysis of a lake in the north.", { listed: true }),
    ];
    expect(markReferences(blocks, 10).entries).toBe(2);
    const plain = { ...blocks[2], listed: undefined } as Block;
    expect(markReferences([...blocks.slice(0, 2), plain], 10).entries).toBe(1);
    // Nor another reference to an entry that the outline lists.
    const first = { ...blocks[1], listed: true } as Block;
    expect(markReferences([blocks[0] as Block, first, plain], 10).entries).toBe(2);
  });

  it("W-2263: a copyright notice after the list joins no part of it", () => {
    const at = (id: string, x: number, y: number, words: string) => {
      const box = { x, y, width: 200, height: 8 };
      const own = { pageIndex: 5, text: words, size: 8, baseline: y + 8, box, runs: [] };
      return para(id, words, { lines: [own as unknown as Line] });
    };
    const notice = "© 2026 by the authors. This is an open article.";
    const blocks: Block[] = [
      heading("References"),
      at("r1", 50, 100, "[1] A. Smith, “A study of things,” J. Things, 2020."),
      at("e1", 50, 200, "Editor of this article: B. Jones, PhD (EIC)"),
      // Set further in, as the turnover of an entry is.
      at("c1", 120, 660, notice),
    ];
    expect(markReferences(blocks, 10).blocks.map(text)).toContain(notice);
  });

  it("W-2320: parts the next entry from one that ends in the slash of an address", () => {
    const whole = "Banks, A. (2025). A study. https://example.org/~banks/slp3/";
    const entries = (next: string) =>
      markReferences([heading("References"), para("r1", whole), para("r2", next)], 10).entries;
    expect(entries("Cheng, H. (2021). Another.")).toBe(2);
    expect(entries("Report_2021.pdf")).toBe(1);
  });

  it("W-2320: parts the next entry from one that came over from the column before", () => {
    const at = (words: string, pageIndex: number, x: number, y: number) =>
      ({ pageIndex, text: words, size: 8, box: { x, y, width: 200, height: 8 } }) as Line;
    const whole = "Banks, A. (2025). A study. https://example.org/~banks/ slp3/";
    const blocks = (x: number): Block[] => [
      heading("References"),
      para("r1", whole, { lines: [at("Banks, A.", 5, 50, 500), at("slp3/", 6, x, 50)] }),
      para("r2", "Cheng, H. (2021). Another.", { lines: [at("Cheng, H.", 6, 50, 62)] }),
    ];
    expect(markReferences(blocks(62), 10).entries).toBe(2);
    expect(markReferences(blocks(50), 10).entries).toBe(1);
  });

  it("W-2320: a repeated author returns to the margin after a page turn", () => {
    const at = (text: string, pageIndex: number, x: number, y: number) =>
      ({ pageIndex, text, size: 8, box: { x, y, width: 200, height: 8 } }) as Line;
    const title = "——The Next Study. London, 2021.";
    const entries = (x: number, end = "London, 2018.", start = "Banks, A. The Study.") =>
      markReferences(
        [
          heading("References"),
          para("r1", `${start} ${end}`, { lines: [at(start, 5, 54, 500), at(end, 6, 66, 50)] }),
          para("r2", title, { lines: [at(title, 6, x, 62)] }),
        ],
        10,
      ).entries;
    expect(entries(50)).toBe(2);
    expect(entries(66)).toBe(1);
    expect(entries(50, "Reprinted in")).toBe(1);
    expect(entries(50, "London, 2018.", "[1] Banks, A. The Study.")).toBe(1);
  });

  it("keeps the rest of a numbered item whole at a line that opens like an author (W-1907)", () => {
    const line = (t: string, y: number) =>
      ({
        text: t,
        pageIndex: 5,
        size: 10,
        baseline: y,
        runs: [],
        box: { x: 80, y, width: 300, height: 10 },
      }) as unknown as Line;
    const rows = ["Hölder inequality for solutions, Comm.", "Pure Appl. Math. 48 (1995), 539–570."];
    const list = (marker: string): Block => ({
      kind: "list",
      id: "l",
      pageIndex: 5,
      ordered: true,
      items: [1, 2, 3].map((n) => ({
        marker: marker.replace("1", String(n)),
        content: [{ kind: "text", text: `B. Jones, Another study, J. Things, 202${n}` }],
      })),
    });
    const pieces = (marker: string) =>
      markReferences(
        [
          heading("References"),
          list(marker),
          para("r", rows.join(" "), { lines: rows.map((t, k) => line(t, 200 + 12 * k)) }),
        ],
        10,
      ).blocks.filter((b) => b.kind === "paragraph").length;
    expect(pieces("[1]")).toBe(1);
    // A list with bullets has no numbers to tell (as before).
    expect(pieces("•")).toBe(2);
  });

  it("finds an unheaded run of numbered entries at the end", () => {
    const body = Array.from({ length: 10 }, (_, i) =>
      para(`b${i}`, `Body paragraph ${i} goes on.`),
    );
    const refs = Array.from({ length: 8 }, (_, i) =>
      para(`r${i}`, `[${i + 1}] Author ${i}, Title, 2020.`),
    );
    const r = markReferences([...body, ...refs], 10);
    expect(
      r.blocks.filter((b) => b.kind === "paragraph" && b.className === "reference"),
    ).toHaveLength(8);
  });

  it("drops internal links on bare numbers inside entries but keeps URLs", () => {
    const blocks: Block[] = [
      heading("References"),
      {
        ...para("r1", ""),
        content: [
          { kind: "text", text: "[1] A. Smith, Things, vol. " },
          { kind: "text", text: "12", href: "#p3-b2" },
          { kind: "text", text: ", https://x.org", href: "https://x.org" },
        ],
      },
    ];
    const out = unlinkReferenceNumbers(blocks);
    expect(out.removed).toBe(1);
    const c = (out.blocks[1] as ParagraphBlock).content;
    expect(c.filter((i) => "href" in i && i.href)).toHaveLength(1);
  });

  it("leaves a book without a reference list alone", () => {
    const blocks: Block[] = [para("a", "One."), para("b", "Two.")];
    expect(markReferences(blocks, 10).blocks).toBe(blocks);
  });
});

describe("W-115 entry markers (changed in WP-H round)", () => {
  it("does not start an entry at a year on its own line", () => {
    const blocks: Block[] = [
      heading("References"),
      para("r1", "1. A. Smith, A study of things. In Proc. of the Conference"),
      para("r1b", "(2016). Pages 1–9."),
      para("r2", "2. B. Jones, Another study."),
    ];
    const refs = markReferences(blocks, 10).blocks.filter(
      (b) => b.kind === "paragraph" && b.className === "reference",
    );
    expect(refs.map(text)).toEqual([
      "1. A. Smith, A study of things. In Proc. of the Conference (2016). Pages 1–9.",
      "2. B. Jones, Another study.",
    ]);
  });
});

const line = (text: string, x: number, y: number): Line => ({
  pageIndex: 5,
  runs: [],
  text,
  box: { x, y, width: 300, height: 10 },
  baseline: y + 8,
  size: 10,
  dir: "ltr",
  row: y,
  tabBefore: false,
});
const refs = (bs: Block[]) =>
  bs.filter((b) => b.kind === "paragraph" && b.className === "reference").map(text);

describe("W-1060 every reference list (new in WP-BB)", () => {
  const chapter = (n: number, head: string): Block[] => [
    { ...(heading(`Chapter ${n}`) as HeadingBlock), id: `c${n}` },
    para(`p${n}`, "Body text of the chapter, which cites a few works."),
    { ...(heading(head) as HeadingBlock), id: `h${n}`, level: 2 },
    para(`a${n}`, "Allen, M. 2017. Islands and extraction. Political Geography, 57, 81–90."),
    para(`b${n}`, "Barles, S. 2009. Urban metabolism of Paris. J. Ind. Ecol. 13, 898–913."),
    para(`d${n}`, "Dennett, D. (1991). Consciousness explained. Little, Brown."),
  ];

  it("marks a list under each chapter's heading, in the book's language", () => {
    const blocks = [...chapter(1, "Bibliographie"), ...chapter(2, "Referências bibliográficas")];
    const r = markReferences(blocks, 10);
    expect(refs(r.blocks)).toHaveLength(6);
    expect(r.rules["W-1060"]).toBe(6);
  });

  it("leaves prose under a heading that only names sources alone", () => {
    const blocks: Block[] = [
      heading("Sources"),
      para("s1", "The archive holds letters from the period, most of them never printed."),
      para("s2", "Several of the diaries were read in the reading room in Lisbon."),
      para("s3", "Interviews were recorded with the families who agreed to take part."),
    ];
    expect(refs(markReferences(blocks, 10).blocks)).toHaveLength(0);
  });
});

describe("W-1061 entries run together at a hanging indent (new in WP-BB)", () => {
  it("cuts a paragraph where a line back at the list's margin starts an entry", () => {
    const lines = [
      line("Bergman, L. R., & Nysted, L. (2000). Developmental science and", 50, 100),
      line("the holistic approach. Hartley.", 62, 112),
      line("Barlow, H. (1994). The location of gardens. Northgate.", 50, 124),
    ];
    const blocks: Block[] = [
      heading("References"),
      para(
        "r1",
        "Bergman, L. R., & Nysted, L. (2000). Developmental science and the holistic approach. Hartley. Barlow, H. (1994). The location of gardens. Northgate.",
        { lines },
      ),
    ];
    const r = markReferences(blocks, 10);
    expect(refs(r.blocks)).toEqual([
      "Bergman, L. R., & Nysted, L. (2000). Developmental science and the holistic approach. Hartley.",
      "Barlow, H. (1994). The location of gardens. Northgate.",
    ]);
    expect(r.rules["W-1061"]).toBe(1);
  });

  it("does not cut a flush paragraph with no hanging indent", () => {
    const lines = [
      line("Bergman, L. R. (2000). Developmental science and the holistic", 50, 100),
      line("Approach. Hartley, New York.", 50, 112),
    ];
    const blocks: Block[] = [
      heading("References"),
      para(
        "r1",
        "Bergman, L. R. (2000). Developmental science and the holistic Approach. Hartley, New York.",
        { lines },
      ),
    ];
    expect(refs(markReferences(blocks, 10).blocks)).toHaveLength(1);
  });
});

describe("W-1061 entries run together in a flush list (new in WP-BB)", () => {
  it("cuts at a line that opens with an author and the year after a stop", () => {
    const lines = [
      line("Blumenberg, Hans (2002): Zu den Sachen und zurück. Regensburg: Lindhorst.", 50, 100),
      line("Buber, Martin (1995): Ich und Du. Stuttgart: Kessel.", 50, 112),
      line("Butler, Judith (2015): Psyche der Macht. Frankfurt a. M.: Lindhorst.", 50, 124),
    ];
    const blocks: Block[] = [
      heading("Literatur"),
      para("r1", lines.map((l) => l.text).join(" "), { lines }),
    ];
    const r = markReferences(blocks, 10);
    expect(refs(r.blocks)).toEqual(lines.map((l) => l.text));
  });
});

describe("W-1061 an entry whose journal and volume open a line (new in WP-HX)", () => {
  it("stays whole", () => {
    const lines = [
      line("HART, L; LAKE, B. Mobile tools for the care of gardens: a review in Brazil.", 50, 100),
      line("Garden Notes, v. 40, n. 7, p. 2601–2609, jul. 2021. Disponível em:", 50, 112),
      line("https://example.org/33389312/.", 50, 124),
    ];
    const blocks: Block[] = [
      heading("References"),
      para("r1", lines.map((l) => l.text).join(" "), { lines }),
    ];
    expect(refs(markReferences(blocks, 10).blocks)).toHaveLength(1);
  });
});

describe("W-1061 a labelled entry whose journal opens a line (new in WP-HI)", () => {
  const list = (rows: string[]) => {
    const lines = rows.map((t, k) => line(t, 50, 100 + 12 * k));
    const p = para("r1", rows.join(" "), { lines });
    return refs(markReferences([heading("References"), p], 10).blocks);
  };

  it("is not cut before the journal's name (should not fire)", () => {
    const rows = [
      "2. Tanner J, Yule K. Two cases of obstruction due to a mushroom.",
      "Surgery Rep. 2019;7(4):298-300.",
    ];
    expect(list(rows)).toEqual([rows.join(" ")]);
  });

  it("is still cut before the next label", () => {
    const rows = [
      "2. Tanner J, Yule K. Two cases of obstruction. Surgery Rep. 2019;7(4):298-300.",
      "3. Newman G, Tolley L. A case series. Case Rep. 2020;10:328.",
    ];
    expect(list(rows)).toEqual(rows);
  });
});

describe("W-1062 a hanging-indent list read as verse (new in WP-BB)", () => {
  it("rejoins each entry from its rows", () => {
    const lines = [
      line(
        "Angelo H., Wachsmuth D., 2015. Urbanizing urban political ecology: a critique of",
        50,
        100,
      ),
      line("cityism. Int. J. Urban Reg. Res., 39 (1), 16-27.", 62, 112),
      line("Arboleda M., 2016. In the nature of the non-city. Antipode, 48 (2), 233-251.", 50, 124),
      line("Barles S., 2009. Urban metabolism of Paris and its region. Journal of", 50, 136),
      line("Industrial Ecology, 13 (6), 898-913.", 62, 148),
    ];
    const verse: VerseBlock = {
      kind: "verse",
      id: "v",
      pageIndex: 5,
      lines,
      rows: lines.map((l) => [{ kind: "text", text: l.text }]),
      indents: [0, 1, 0, 0, 1],
    };
    const r = markReferences([heading("Bibliographie"), verse], 10);
    expect(refs(r.blocks)).toEqual([
      "Angelo H., Wachsmuth D., 2015. Urbanizing urban political ecology: a critique of cityism. Int. J. Urban Reg. Res., 39 (1), 16-27.",
      "Arboleda M., 2016. In the nature of the non-city. Antipode, 48 (2), 233-251.",
      "Barles S., 2009. Urban metabolism of Paris and its region. Journal of Industrial Ecology, 13 (6), 898-913.",
    ]);
    expect(r.blocks.some((b) => b.kind === "verse")).toBe(false);
  });
});

describe("W-1064 a list ends at a page with no entry (new in WP-BB)", () => {
  it("leaves the next chapter's text alone when its title is no heading", () => {
    const blocks: Block[] = [
      { ...(heading("Chapter 1") as HeadingBlock), id: "c1" },
      para("p1", "Body text of the chapter, which cites a few works."),
      { ...(heading("Referências") as HeadingBlock), id: "h1", level: 2 },
      para("a", "Allen, M. 2017. Islands and extraction. Political Geography, 57, 81–90."),
      para("b", "Barles, S. 2009. Urban metabolism of Paris. J. Ind. Ecol. 13, 898–913."),
      para("d", "Dennett, D. (1991). Consciousness explained. Little, Brown.", { pageIndex: 6 }),
      para("t", "A SECOND STUDY OF THE SAME THINGS", { pageIndex: 7 }),
      para("x", "The pain in the hip takes away much of what a person can do in a day.", {
        pageIndex: 7,
      }),
      para("y", "Treatment without surgery is what the guidelines advise first.", {
        pageIndex: 7,
      }),
    ];
    const r = markReferences(blocks, 10);
    expect(refs(r.blocks)).toHaveLength(3);
    expect(r.rules["W-1064"]).toBe(1);
  });
});

describe("W-2014 a reference list goes on through its parts (new in WP-HD)", () => {
  const sub = (id: string, t: string): Block => ({ ...(heading(t) as HeadingBlock), id, level: 2 });
  const entries = (k: string) => [
    para(`${k}1`, "Abbott, DB 1969, The politics of schools, North Press, Leeds."),
    para(`${k}2`, "Baker, Carla: Growing up in towns. Bern 2012."),
    para(`${k}3`, "Coleman, R & Dean, P 2021, ‘Parents and teachers’, School Review, vol. 4."),
  ];
  const ids = (blocks: Block[]) =>
    markReferences(blocks, 10)
      .blocks.filter((b) => b.kind === "paragraph" && b.className === "reference")
      .map((b) => b.id);

  it("keeps the entries under each deeper heading", () => {
    const blocks = [
      heading("References"),
      sub("s1", "Chapter 1"),
      ...entries("a"),
      sub("s2", "Chapter 2"),
      ...entries("b"),
    ];
    expect(ids(blocks)).toEqual(["a1", "a2", "a3", "b1", "b2", "b3"]);
  });

  it("keeps a part of laws before a part of entries", () => {
    const laws = para("l1", "Civil Code of 10 December 1907.");
    const blocks = [heading("Bibliography"), sub("s1", "Laws"), laws, sub("s2", "Works")];
    expect(ids([...blocks, ...entries("a")])).toEqual(["l1", "a1", "a2", "a3"]);
  });

  it("still ends at an appendix", () => {
    const prose = ["p1", "p2", "p3"].map((id) => para(id, "In 2019 the survey was held again."));
    const blocks = [heading("References"), ...entries("a"), sub("s1", "The survey"), ...prose];
    expect(ids(blocks)).toEqual(["a1", "a2", "a3"]);
  });
});

describe("W-2182 entries run together, by their indents", () => {
  const at = (rows: Array<[number, string]>): ParagraphBlock => ({
    ...para("r1", rows.map(([, t]) => t).join(" ")),
    lines: rows.map(
      ([x, text], i) =>
        ({
          pageIndex: 5,
          text,
          size: 8,
          baseline: 100 + 10 * i,
          box: { x, y: 92 + 10 * i, width: 200, height: 8 },
          runs: [],
        }) as unknown as Line,
    ),
  });
  const cut = (rows: Array<[number, string]>) =>
    markReferences([heading("References"), at(rows)], 10)
      .blocks.slice(1)
      .map(text);

  it("cuts at first lines that are the indented ones", () => {
    expect(
      cut([
        [56, "Hill, B., Lake, P., Marsh, O., and Field, J. (2020). A study of"],
        [50, "things. J. Things 130, 1330–1335. doi:10.1000/129697"],
        [56, "Stone, P. J. (2001). Another study. Things 2, 64–65."],
        [50, "doi:10.1000/rr39"],
        [56, "Water Agency (2023). A report on"],
        [50, "rivers."],
      ]).map((t) => t.slice(0, 9)),
    ).toEqual(["Hill, B.,", "Stone, P.", "Water Age"]);
  });

  it("cuts between entries of the same authors, and after an entry of one line", () => {
    expect(
      cut([
        [56, "Hill, B. (2023). A study. Things 15, 2254."],
        [56, "Stone, P. J., and Lake, B. (2021b). Which study of"],
        [50, "things. Things 12, 10. doi:10.1000/12010010"],
        [56, "Stone, P. J., and Marsh, O. (2021a). Another"],
        [50, "study. Things 9, 1684."],
      ]).map((t) => t.slice(0, 32)),
    ).toEqual([
      "Hill, B. (2023). A study. Things",
      "Stone, P. J., and Lake, B. (2021",
      "Stone, P. J., and Marsh, O. (202",
    ]);
  });

  it("cuts a hanging list at full first names, bodies and dashes for the same author", () => {
    expect(
      cut([
        [54, "Hill, Anna, and Bea Lake. 2015. “A Study of What We Know"],
        [66, "About Things.” Annals of Things 657(1): 27–36."],
        [54, "———. 2018. “Another Study.” Things 115(38):"],
        [66, "9527–32."],
        [54, "National Things Council (NTC). 2005. Things."],
        [66, "Springfield: Press."],
      ]).map((t) => t.slice(0, 8)),
    ).toEqual(["Hill, An", "———. 201", "National"]);
  });

  it("cuts at repeated author dashes followed by the title before the year", () => {
    const rows: [number, string][] = [
      [54, "Hill, Anna. A History of"],
      [66, "Things. London, 2010."],
      [54, "——The New History of Things."],
      [66, "Oxford, 2012."],
      [54, "———. “The Next History.” Journal of"],
      [66, "Things 10 (2014)."],
    ];
    expect(cut(rows).map((s) => s.slice(0, 6))).toEqual(["Hill, ", "——The ", "———. “"]);
    const blocks = rows.map((row) => at([row]));
    expect(markReferences([heading("References"), ...blocks], 10).entries).toBe(3);
  });

  it("keeps a dash inside a hanging turnover or numbered item", () => {
    expect(
      cut([
        [54, "Hill, Anna. A History."],
        [66, "——The illustrated edition. London, 2010."],
      ]),
    ).toHaveLength(1);
    expect(
      cut([
        [54, "[1] Hill, Anna. A History."],
        [66, "London, 2010."],
        [54, "——The illustrated edition."],
      ]),
    ).toHaveLength(1);
  });

  it("joins an entry's link and lines set in sizes of their own", () => {
    const entry = at([
      [54, "Hill, A. (2001). A Study of Things, and"],
      [66, "of Others, pp. 1-9."],
    ]);
    const sized = (id: string, words: string, sizes: number[]) => {
      const p = at(sizes.map((_, i) => [66, `${words}${i}`]));
      return { ...p, id, lines: p.lines?.map((l, i) => ({ ...l, size: sizes[i] as number })) };
    };
    const own = entry.lines?.[0]?.size as number;
    const link = sized("r2", "http://example.org/", [own * 0.8]);
    const mixed = sized("r3", "and more of it ", [own * 1.07, own * 1.07, own]);
    expect(markReferences([heading("References"), entry, link, mixed], 10).blocks).toHaveLength(2);
  });

  it("does not join a running title that opens with a number to an entry", () => {
    const list = (id: string, markers: string[], words: string): Block => ({
      kind: "list",
      id,
      pageIndex: 5,
      ordered: true,
      items: markers.map((m) => ({
        marker: m,
        content: [{ kind: "text", text: `Hill A. ${words} ${m} 2001.` }],
      })),
    });
    const title = "2-Year Study of Things";
    const out = markReferences(
      [
        para("p1", title),
        heading("References"),
        list("l", ["1.", "2."], "Hills."),
        para("p2", title),
      ],
      10,
    ).blocks;
    expect(out.map(text)).toContain(title);
    expect(text(out.at(-1) as Block)).toBe(title);
  });

  it("keeps the next number of a numbered list as its own entry", () => {
    const item = (m: string) => ({
      marker: m,
      content: [{ kind: "text" as const, text: "Hill A. Hills. 2001." }],
    });
    const list = (id: string, ms: string[]): Block => ({
      kind: "list",
      id,
      pageIndex: 5,
      ordered: true,
      items: ms.map(item),
    });
    const out = markReferences(
      [
        heading("References"),
        list("l", ["73.", "74."]),
        para("t", "Lakes Nirvana, Spring Publications, Lakeside, 2010."),
        list("m", ["75."]),
      ],
      10,
    ).blocks;
    expect(out).toHaveLength(4);
  });

  it("cuts a hanging list whose first line here is a turnover", () => {
    expect(
      cut([
        [66, "Sandwiched Hills. Journal of Things, 25(3), pp. 252-267."],
        [54, "Marsh, L. A., & Field, P. (1999). A Study of"],
        [66, "Things: Hidden Costs. Things, 77(5), pp. 1004-1010."],
      ]).map((t) => t.slice(0, 8)),
    ).toEqual(["Sandwich", "Marsh, L"]);
  });

  it("keeps a publisher and the year on an entry's last line", () => {
    expect(
      cut([
        [54, "Hill, A. A Study of Things: Methods and Problems found"],
        [54, "in Schools of the Interior. Lakeside ."],
        [54, "Harbour Press, 2007"],
      ]),
    ).toHaveLength(1);
  });

  it("does not join a page's other matter, set in another size, to the last entry", () => {
    const entry = at([
      [54, "Hill, A. (2001). A Study of Things, and"],
      [66, "of Others. http://example.org/"],
    ]);
    const small = at([[54, "1Institute of Things, Springfield; 2Lake University."]]);
    const foot = { ...small, id: "r2", lines: small.lines?.map((l) => ({ ...l, size: 6 })) };
    const out = markReferences([heading("References"), entry, foot], 10).blocks;
    expect(out).toHaveLength(3);
    expect((out[2] as { className?: string }).className).toBeUndefined();
  });

  it("leaves an entry whose first line alone is set in whole", () => {
    expect(
      cut([
        [60, "Hill, A., Lake, B., Marsh, C., and Field, D., et al."],
        [54, "(2002). A study of things in adults."],
        [54, "Things Evid. 1 (1), 2003. doi:10.1000/1"],
      ]),
    ).toHaveLength(1);
  });

  it("does not take a journal and the year for an entry in a list with numbers", () => {
    expect(
      cut([
        [54, "23. Hill A, Lake B, Marsh C. A study of the quality of things."],
        [54, "Things Health. (2025) 25(1):2245. doi:10.1000/"],
        [66, "s12889-1"],
      ]),
    ).toHaveLength(1);
  });

  it("joins the rest of an entry that is printed again elsewhere", () => {
    const rest = "the Interior. Journal of Things, 22(1), 183-204.";
    const link = "https://example.org/things";
    const entry = (id: string) =>
      para(id, "Hill, A., & Lake, B. (2018). A framework in schools of");
    const out = markReferences(
      [entry("p1"), para("p2", rest), heading("References"), entry("r1"), para("r2", rest)],
      10,
    ).blocks;
    expect(out).toHaveLength(4);
    const line = (t: string, y: number): Line =>
      ({ ...(at([[66, t]]).lines?.[0] as Line), box: { x: 66, y, width: 300, height: 9 } }) as Line;
    const head = "Hill, A., & Lake, B. (2018). A framework in schools of the";
    const first = { ...para("r1", head), lines: [line(head, 100)] };
    const second = { ...para("r2", link), lines: [line(link, 112)] };
    const again = markReferences(
      [para("q1", "See also:"), para("q2", link), heading("References"), first, second],
      10,
    ).blocks;
    expect(again).toHaveLength(4);
    expect(text(again.at(-1) as Block)).toContain(link);
  });

  it("leaves a turnover that opens with a name whole", () => {
    expect(
      cut([
        [54, "Hill, Anna. 2015. “A Study.” Annals of Things 657."],
        [66, "Springfield, and at Lake University. Paper presented in"],
        [66, "Marsh, Ohio."],
      ]),
    ).toHaveLength(1);
  });
});

describe("entries of a body that other lists hold too, and mixed indents", () => {
  const at = (id: string, x: number, y: number, words: string) => {
    const box = { x, y, width: 200, height: 9 };
    const own = { pageIndex: 5, text: words, size: 9, baseline: y + 9, box, runs: [] };
    return para(id, words, { lines: [own as unknown as Line] });
  };
  const office =
    "Teaching Office, Lake University (2018). Lesson plans. https://example.org/plans.pdf";
  const hill = "Hill, A. (2020). Lakes of the north. https://example.org/lakes";
  const orr = "Orr, M. (2010). Rivers in winter. Lake Press.";
  const list = (second: string, third: string) => [
    // The same words outside the lists, in a chapter with no heading for its sources.
    para("a", second),
    heading("References"),
    at("r1", 50, 100, hill),
    at("r2", 50, 130, second),
    at("r3", 60, 160, third),
  ];
  const refs = (blocks: Block[]) => {
    const got = markReferences(blocks, 9).blocks;
    return got.slice(got.findIndex((b) => b.kind === "heading") + 1).map(text);
  };

  it("W-2369: keeps a body's entry in its place, printed elsewhere too (should fire)", () => {
    expect(refs(list(office, orr))).toEqual([hill, office, orr]);
  });

  it("W-2369: still sets a running title apart (should not fire)", () => {
    const title = "Journal of Lakes (2018) 12:345";
    expect(refs(list(title, "Second edition, in the author's own words."))).toEqual([
      `${hill} Second edition, in the author's own words.`,
      title,
    ]);
  });

  it("W-2370: joins an indented part with no year of its own to its entry (should not fire)", () => {
    const rest = "Orr, M. and others in the winter school";
    expect(refs(list(office, rest))).toEqual([hill, `${office} ${rest}`]);
  });
});
