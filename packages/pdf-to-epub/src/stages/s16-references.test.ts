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
