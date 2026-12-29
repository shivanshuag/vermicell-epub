import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import type { Block, Inline, Line, NoteBlock, ParagraphBlock } from "../types.ts";
import { linkFootnotes, noteText, textInBox } from "./s15-footnotes.ts";

/** A paragraph from inline pieces; `^x` makes a superscript "x". */
function para(id: string, page: number, ...pieces: string[]): ParagraphBlock {
  const content: Inline[] = pieces.map((p) =>
    p.startsWith("^")
      ? { kind: "text", text: p.slice(1), style: { sup: true } }
      : { kind: "text", text: p },
  );
  return { kind: "paragraph", id, pageIndex: page, content };
}

/** A note line at the page foot: an optional superscript marker run, then the text. */
function noteLine(page: number, y: number, marker: string | undefined, text: string, x = 61): Line {
  const runs = marker
    ? [
        run(marker, x, y, { size: 6, script: "sup" }),
        run(text, x + 6, y, { size: 8.5, gapBefore: "none" }),
      ]
    : [run(text, x, y, { size: 8.5 })];
  return {
    ...line(text, x, y, { runs, pageIndex: page }),
    text: marker ? `${marker}${text}` : text,
  };
}

const notes = (blocks: Block[]) => blocks.filter((b): b is NoteBlock => b.kind === "note");
const refs = (block: Block) =>
  block.kind === "paragraph" ? block.content.filter((i) => i.kind === "noteref") : [];

describe("S15 footnotes (W-71…W-76)", () => {
  it("links notes set at a chapter's end to markers on earlier pages (W-72, X4 round)", () => {
    const blocks = [
      para("p1", 0, "ताल्लुकेदार", "^१", " थे।"),
      para("p2", 1, "Chapter text."),
      para("p3", 2, "दारोगा", "^२", " पद"),
      para("p4", 3, "कम्मल", "^३", " कहाँ"),
    ];
    const zones = [
      { pageIndex: 1, lines: [noteLine(1, 500, "१", " ताल्लुकेदार : मालिक।")] },
      { pageIndex: 3, lines: [noteLine(3, 500, "२", " दारोगा : निरीक्षक।")] },
      { pageIndex: 3, lines: [noteLine(3, 520, "३", " कम्मल : कम्बल।")] },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.found).toBe(3);
    expect(out.linked).toBe(3);
    expect(refs(out.blocks.find((b) => b.id === "p1") as Block)).toHaveLength(1);
  });

  it("finds a mark in a joined paragraph whose second page another block opens (W-2037)", () => {
    const joined = (mark: string) => ({
      ...para("p1", 0, "The rule was called", "^4", " by them a crossed", mark, " rule."),
      lines: [line("The rule was called", 60, 480), line("rule.", 60, 80, { pageIndex: 1 })],
    });
    const zone = { pageIndex: 1, lines: [noteLine(1, 500, "5", " See the talk.")] };
    const out = linkFootnotes({ blocks: [joined("^5"), para("p2", 1, "Header")], zones: [zone] });
    expect(out.linked).toBe(1);
    expect(refs(out.blocks[0] as Block)).toHaveLength(1);
    // Only a raised mark, and only where the paragraph has lines on the note's page.
    const plain = linkFootnotes({ blocks: [joined("5"), para("p2", 1, "Header")], zones: [zone] });
    expect(plain.linked).toBe(0);
    const { lines: _, ...alone } = joined("^5");
    expect(linkFootnotes({ blocks: [alone, para("p2", 1, "Header")], zones: [zone] }).linked).toBe(
      0,
    );
  });

  it("links a note in a later item of a list that goes on over the page (W-2163)", () => {
    const item = (...content: Inline[]) => ({ marker: "•", content });
    const text = (t: string, sup = false): Inline => ({
      kind: "text",
      text: t,
      ...(sup ? { style: { sup } } : {}),
    });
    const list: Block = {
      kind: "list",
      id: "l1",
      pageIndex: 0,
      items: [
        item(text("The first")),
        item({ kind: "page", pageIndex: 1 } as Inline, text("the second")),
        item(text("the third"), text("4", true)),
      ],
    } as Block;
    const zones = [{ pageIndex: 1, lines: [noteLine(1, 500, "4", " A note.")] }];
    const out = linkFootnotes({ blocks: [list], zones });
    expect(out.linked).toBe(1);
  });

  it("links an article's notes that stand together on its last page (W-2091)", () => {
    const article = (id: string, page: number) => [
      para(`${id}1`, page, "One", "^1", " and two", "^2", " of 5 km", "^1", "."),
      para(`${id}2`, page + 1, "Three", "^3", "."),
      para(`${id}3`, page + 2, "The end of ALFA2."),
    ];
    const zone = (page: number) => ({
      pageIndex: page,
      lines: ["1", "2", "3"].map((n, i) => noteLine(page, 500 + 10 * i, n, `${page} note ${n}.`)),
    });
    const blocks = [...article("a", 0), ...article("b", 3)];
    const out = linkFootnotes({ blocks, zones: [zone(2), zone(5)] });
    expect(out.linked).toBe(6);
    const first = out.blocks.find((b) => b.id === "a1") as Block;
    const second = out.blocks.find((b) => b.id === "b1") as Block;
    expect(refs(first).map((r) => r.kind === "noteref" && r.marker)).toEqual(["1", "2"]);
    expect(refs(second).map((r) => r.kind === "noteref" && r.noteId)).toEqual(["fn-4", "fn-5"]);
  });

  it("leaves a list whose numbers are not all in the text, or one of sources (W-2091)", () => {
    const zone = (n: number) => ({
      pageIndex: 2,
      lines: Array.from({ length: n }, (_, i) => noteLine(2, 500 + 10 * i, `${i + 1}`, "Source.")),
    });
    const text = [
      para("p1", 0, "Ann Lee", "^1", " and Bo Wu", "^2", " on a grid of 20", "^3", "."),
      para("p2", 2, "The end."),
    ];
    expect(linkFootnotes({ blocks: text, zones: [zone(4)] }).linked).toBeLessThan(3);
    const head = {
      kind: "heading",
      id: "h",
      pageIndex: 2,
      level: 1,
      content: [{ kind: "text", text: "5.0 References" }],
      box: { x: 60, y: 300, width: 100, height: 12 },
    } as unknown as Block;
    const out = linkFootnotes({ blocks: [...text, head], zones: [zone(3)] });
    expect(out.linked).toBeLessThan(3);
  });

  it("leaves notes that the PDF links, or that go on in the text (W-2091)", () => {
    const lines = ["1", "2", "3"].map((n, i) => noteLine(2, 500 + 10 * i, n, `Note ${n}.`));
    const blocks = [
      para("p1", 0, "One", "^1", " and two", "^2", " and three", "^3", "."),
      para("p2", 2, "The end."),
    ];
    const zones = [{ pageIndex: 2, lines }];
    expect(linkFootnotes({ blocks, zones }).linked).toBe(3);
    const box = { x: 60, y: 100, width: 5, height: 10 };
    const links = [{ box, target: { pageIndex: 2, x: 60, y: 498 } }];
    const pages = [{ index: 0, lines: [], links }];
    expect(linkFootnotes({ blocks, zones, pages }).linked).toBeLessThan(3);
    const more = [...blocks, para("p3", 3, "4 The next note of the list.")];
    expect(linkFootnotes({ blocks: more, zones }).linked).toBeLessThan(3);
    // The rest of the list was read as a table, on the next page.
    const table = (...cells: string[]) => {
      const floatLines = cells.map((t, i) => noteLine(3, 60, undefined, t, 61 + 20 * i));
      return [{ index: 3, lines: [], links: [], floatLines }];
    };
    expect(linkFootnotes({ blocks, zones, pages: table("4 Ibid.") }).linked).toBeLessThan(3);
    expect(linkFootnotes({ blocks, zones, pages: table("4", "Ibid.") }).linked).toBeLessThan(3);
    expect(linkFootnotes({ blocks, zones, pages: table("9", "Ibid.") }).linked).toBe(3);
    expect(linkFootnotes({ blocks, zones, pages: table("4", "17.2") }).linked).toBe(3);
  });

  it("takes the numbers nearest before the notes (W-2091)", () => {
    const blocks = [
      para("a1", 0, "Another article", "^1", " and", "^2", "."),
      para("b1", 1, "One", "^1", " and two", "^2", "."),
      para("b2", 2, "The end."),
    ];
    const lines = ["1", "2"].map((n, i) => noteLine(2, 500 + 10 * i, n, `Note ${n}.`));
    const out = linkFootnotes({ blocks, zones: [{ pageIndex: 2, lines }] });
    expect(refs(out.blocks.find((b) => b.id === "b1") as Block)).toHaveLength(2);
  });

  it("takes no exponent for a note's number (W-2114)", () => {
    const text = (second: string) =>
      para("p1", 0, "A flux in cm", second, " Hz at a wavelength", "^2", ".");
    const zone = { pageIndex: 0, lines: [noteLine(0, 500, "2", " In the rest frame.")] };
    for (const exponent of ["^−2", "^-2"]) {
      const out = linkFootnotes({ blocks: [text(exponent)], zones: [zone] });
      expect(out.linked).toBe(1);
      const content = (out.blocks[0] as ParagraphBlock).content;
      expect(content[1]).toEqual({ kind: "text", text: exponent.slice(1), style: { sup: true } });
      expect(content[3]?.kind).toBe("noteref");
    }
  });

  it("opens the next note at the head of the next column (W-2114)", () => {
    const text = para("p1", 0, "One", "^1", " and two", "^2", ".");
    const linked = (second: Line) =>
      linkFootnotes({
        blocks: [text],
        zones: [{ pageIndex: 0, lines: [noteLine(0, 500, "1", " First note."), second] }],
      });
    const out = linked(noteLine(0, 500, "2", " Second.", 320));
    expect(notes(out.blocks).map(noteText)).toEqual(["First note.", "Second."]);
    // Plain numbers in the next column are at no set-in place of the first one's notes (W-2177).
    const plain = linkFootnotes({
      blocks: [text],
      zones: [
        {
          pageIndex: 0,
          lines: [
            noteLine(0, 500, undefined, "1 First note."),
            noteLine(0, 500, undefined, "2 Second.", 320),
            noteLine(0, 510, undefined, "3 Third.", 320),
          ],
        },
      ],
    });
    expect(notes(plain.blocks).map(noteText)[0]).toMatch(/^First note\./);
    // Under the note it is a raised number of that note's text.
    expect(linked(noteLine(0, 510, "2", " Second.", 110)).linked).toBe(1);
  });

  it("no digit of an inline picture's mark is a note's number (W-2027)", () => {
    const mark = "\uFFF9m9-1\uFFFA1 x\uFFFB";
    const zones = [{ pageIndex: 0, lines: [noteLine(0, 500, "1", "First note.")] }];
    const alone = linkFootnotes({ blocks: [para("p1", 0, "A claim", `^${mark}`)], zones });
    expect(alone.linked).toBe(0);
    const out = linkFootnotes({ blocks: [para("p1", 0, "A claim", `^${mark}`, "^1")], zones });
    expect(out.linked).toBe(1);
    expect(JSON.stringify(out.blocks[0])).toContain(mark);
  });

  it("links two superscript markers to two notes, after the reference block (W-72, W-75)", () => {
    const blocks = [
      para("p1", 0, "A claim", "^1", " and another", "^2", "."),
      para("p2", 0, "More text."),
    ];
    const zones = [
      {
        pageIndex: 0,
        lines: [noteLine(0, 500, "1", "First note."), noteLine(0, 510, "2", "Second note.")],
      },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.found).toBe(2);
    expect(out.linked).toBe(2);
    expect(out.trusted).toBe(true);
    expect(out.blocks.map((b) => b.kind)).toEqual(["paragraph", "note", "note", "paragraph"]);
    const [n1, n2] = notes(out.blocks);
    expect(n1?.noteId).toBe("fn-1");
    expect(noteText(n1 as NoteBlock)).toContain("First note.");
    expect(n2?.marker).toBe("2");
    expect(refs(out.blocks[0] as Block)).toEqual([
      { kind: "noteref", noteId: "fn-1", marker: "1" },
      { kind: "noteref", noteId: "fn-2", marker: "2" },
    ]);
    // The input is left alone.
    expect(refs(blocks[0] as Block)).toEqual([]);
  });

  it("counts the notes the file links from a picture's mark among those found (W-73, W-103)", () => {
    const blocks = [para("p1", 0, "A claim", "^1", ".")];
    const lines = ["1", "2", "3"].map((m, i) => noteLine(0, 500 + 10 * i, m, "A note."));
    const zones = [{ pageIndex: 0, lines }];
    const page = (targets: number[], index = 0) => ({
      index,
      lines: [],
      links: targets.map((y) => ({
        box: { x: 100, y: 100, width: 5, height: 5 },
        target: { pageIndex: 0, y },
      })),
    });
    const y = (i: number) => (lines[i] as Line).box.y + 1;
    expect(linkFootnotes({ blocks, zones }).trusted).toBe(false);
    const out = linkFootnotes({ blocks, zones, pages: [page([y(1), y(2)])] } as Parameters<
      typeof linkFootnotes
    >[0]);
    expect(out.trusted).toBe(true);
    expect(out.linked).toBe(1);
    expect(notes(out.blocks).map((n) => n.marker)).toEqual(["1"]);
    // Notes at a chapter's end, with their marks on other pages, stay together there.
    const away = { blocks, zones, pages: [page([y(1), y(2)], 3)] };
    expect(linkFootnotes(away as Parameters<typeof linkFootnotes>[0]).trusted).toBe(false);
  });

  it("continues a note that runs onto the next page as one aside (W-74)", () => {
    const blocks = [para("p1", 0, "Body", "^1", " text."), para("p2", 1, "Next page body.")];
    const zones = [
      { pageIndex: 0, lines: [noteLine(0, 500, "1", "This note is long and runs on to")] },
      { pageIndex: 1, lines: [noteLine(1, 500, undefined, "the next page, where it ends.")] },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.found).toBe(1);
    expect(out.linked).toBe(1);
    const [n] = notes(out.blocks);
    expect(noteText(n as NoteBlock)).toContain("runs on to the next page, where it ends.");
  });

  it("keeps a page number that wrapped alone onto a line in its note (W-1845)", () => {
    const long = "A. Author, The ironic title of a rather long book, London, 2019, p.";
    // A right-to-left page is the same, mirrored.
    const mirrored = (l: Line): Line => ({
      ...l,
      dir: "rtl",
      box: { ...l.box, x: 600 - l.box.x - l.box.width },
    });
    const link = (
      number: string,
      first = long,
      last = noteLine(0, 520, "19", "Ibid."),
      place = (l: Line) => l,
    ) =>
      linkFootnotes({
        blocks: [para("p1", 0, "A claim", "^18", " and another", "^19", ".")],
        zones: [
          {
            pageIndex: 0,
            lines: [
              noteLine(0, 490, "17", `${long} 1`),
              noteLine(0, 500, "18", first),
              noteLine(0, 510, undefined, number),
              last,
            ].map(place),
          },
        ],
      });
    const out = link("157.");
    expect(out.found).toBe(3);
    expect(noteText(notes(out.blocks)[0] as NoteBlock)).toContain("2019, p. 157.");
    // The number that comes next is a marker, whatever stands after it.
    expect(link("19.").found).toBe(4);
    // So is a number under a line that had room for it, or with its text on the next line.
    expect(link("157.", "Ibid.").found).toBe(4);
    expect(link("157.", long, noteLine(0, 520, undefined, "Another source.")).found).toBe(3);
    expect(link("157.", long, undefined, mirrored).found).toBe(3);
    expect(link("157.", "Ibid.", undefined, mirrored).found).toBe(4);
  });

  it("reads notes whose first lines are set in far from the margin (W-2177)", () => {
    const far = (y: number, marker: string, text: string) => {
      const l = noteLine(0, y, undefined, `${marker} ${text}`, 101);
      return l;
    };
    const link = (lines: Line[], text = ["^95", "^96", "^97"]) =>
      linkFootnotes({
        blocks: [para("p1", 0, ...text.flatMap((t) => ["A claim", t]), ".")],
        zones: [{ pageIndex: 0, lines }],
      });
    const zone = [
      far(490, "95", "A source with a long title, 347-351; another source, in"),
      noteLine(0, 500, undefined, "13 (January 2013), 202-210."),
      far(510, "96", "Ibid., 265-298."),
      far(520, "97", "A third source, 344-361; a history of the same place, 274-"),
      noteLine(0, 530, undefined, "300."),
    ];
    const out = link(zone);
    expect([out.found, out.linked]).toEqual([3, 3]);
    expect(notes(out.blocks).map((n) => noteText(n))).toEqual([
      expect.stringMatching(/in 13 \(January 2013\), 202-210\.$/),
      expect.stringContaining("Ibid., 265-298."),
      expect.stringMatching(/274- ?300\.$/),
    ]);
    // Its last line may end before the place where the numbers stand.
    const short = [far(490, "95", "A source, pp. 20 and"), noteLine(0, 500, undefined, "23.")];
    expect(link(short, ["^95"])).toMatchObject({ found: 1, linked: 1 });
    // One such number that opens the zone is a note; one inside a note, out of turn, is not.
    expect(link([far(490, "95", "A source.")], ["^95"]).linked).toBe(1);
    const inside = [noteLine(0, 490, "95", " He said that"), far(500, "300", "people came.")];
    expect(link(inside, ["^95"]).found).toBe(1);
    const lone = [
      far(490, "95", "Sayings of comfort: Dan 6 (Interviews 5 and"),
      noteLine(
        0,
        500,
        undefined,
        "13), Matt 16 (Interview 3), Rom 8 (Interview 19), Rom 9 (Interview",
      ),
      noteLine(0, 510, undefined, "30 (Interview 21), 1 Pet 1 (Interview 4)."),
    ];
    expect(link(lone, ["^95"])).toMatchObject({ found: 1, linked: 1 });
    // Where notes start at the margin, a paragraph set in is no note though its number is next.
    const margin = [
      noteLine(0, 490, undefined, "95 One."),
      far(500, "96", "people came."),
      noteLine(0, 510, undefined, "96 Two."),
    ];
    expect(link(margin).found).toBe(2);
    // Nor when the book's next number stands at the margin, below lines set in (a table's notes).
    const under = linkFootnotes({
      blocks: [para("p1", 0, "One", "^94", "."), para("p2", 1, "Two", "^95", ".")],
      zones: [
        { pageIndex: 0, lines: [noteLine(0, 490, "94", " A source.")] },
        {
          pageIndex: 1,
          lines: [
            noteLine(1, 490, undefined, "1 Two regions.", 101),
            noteLine(1, 500, undefined, "2 No change.", 101),
            noteLine(1, 510, "95", " Another source."),
          ],
        },
      ],
    });
    expect(notes(under.blocks).at(-1)?.marker).toBe("95");
    // Numbers of one column that end at one place: the wider one starts before the others.
    const wide = [
      far(490, "9", "A source that goes on in the"),
      noteLine(0, 500, undefined, "next line."),
      noteLine(0, 510, "10", "Another.", 97),
    ];
    expect(link(wide, ["^9", "^10"])).toMatchObject({ found: 2, linked: 2 });
  });

  it("takes no place from a page number far under numbered labels (W-2177)", () => {
    const label = (y: number, text: string) => noteLine(0, y, undefined, text, 67);
    const out = linkFootnotes({
      blocks: [para("p1", 0, "The coils (2) lie between the poles.")],
      zones: [
        {
          pageIndex: 0,
          lines: [
            label(200, "1. a tank of cold gas"),
            label(211, "2. two wound coils"),
            label(222, "3. a pole"),
            noteLine(0, 700, undefined, "28 > 29"),
          ],
        },
      ],
    });
    const texts = out.blocks.map((b) => ("content" in b ? noteText(b as NoteBlock) : ""));
    expect(texts.join("|")).toMatch(/1\. a tank.*2\. two wound.*3\. a pole/);
    expect(texts).toContain("28 > 29");
  });
  it("opens a note at each number of centred lines (W-2177)", () => {
    const names = ["1. A Department of Skin, Town", "2. An Institute, Town", "3. A Hospital, Hill"];
    const mid = (text: string, y: number) => {
      const l = noteLine(0, y, undefined, text, 0);
      return noteLine(0, y, undefined, text, 200 - l.box.width / 2);
    };
    const link = (lines: string[]) =>
      linkFootnotes({
        blocks: [para("p1", 0, "One", "^1", ", Two", "^2", ", Three", "^3")],
        zones: [{ pageIndex: 0, lines: lines.map((t, i) => mid(t, 400 + 11 * i)) }],
      });
    expect(link(names)).toMatchObject({ found: 3, linked: 3 });
    // The page's last lines, at the margin, are none of theirs.
    const foot = linkFootnotes({
      blocks: [para("p1", 0, "One", "^1", ", Two", "^2", ", Three", "^3")],
      zones: [
        {
          pageIndex: 0,
          lines: [
            ...names.map((t, i) => mid(t, 400 + 11 * i)),
            noteLine(0, 700, undefined, "Copyright of the authors."),
            noteLine(0, 710, undefined, "Printed in a town."),
          ],
        },
      ],
    });
    expect(foot.linked).toBe(3);
    expect(notes(foot.blocks).map(noteText)[2]).toMatch(/A Hospital, Hill$/);
    // A full note whose first line is set in as far on both sides is not centred.
    const span = (y: number, text: string, x: number, width: number) => {
      const l = noteLine(0, y, undefined, text, x);
      return { ...l, box: { ...l.box, x, width } };
    };
    const full = linkFootnotes({
      blocks: [para("p1", 0, "One", "^17", ", Two", "^18")],
      zones: [
        {
          pageIndex: 0,
          lines: [
            span(400, "17 A short source.", 90, 80),
            span(410, "18 A source with a long title that goes", 90, 228),
            span(420, "on over all of the next line of the note", 60, 288),
            span(430, "and over the one after it, as far as the", 60, 288),
            span(440, "last.", 60, 20),
          ],
        },
      ],
    });
    expect(full.linked).toBe(2);
    expect(notes(full.blocks).map(noteText)[1]).toMatch(/as far as the last\.$/);
    // Nor is a note's short end between two full lines, though its middle is theirs.
    const between = linkFootnotes({
      blocks: [para("p1", 0, "One", "^84", ", Two", "^85")],
      zones: [
        {
          pageIndex: 0,
          lines: [
            span(400, "84 A letter from the office of the town to the regis-", 71, 317),
            span(410, "try of the town, of the same month of that year.", 100, 259),
            span(420, "85 A letter from the office of the town to the regis-", 71, 317),
            span(430, "try of the next town, of the month after.", 100, 200),
          ],
        },
      ],
    });
    expect(between.linked).toBe(2);
    expect(notes(between.blocks).map(noteText)[1]).toMatch(/the month after\.$/);
    // Nor are right-to-left lines that end one right after the other.
    const ragged = [
      {
        ...span(400, "17 \u05de\u05e7\u05d5\u05e8 \u05d0\u05e8\u05d5\u05da", 60, 280),
        dir: "rtl" as const,
      },
      {
        ...span(410, "\u05d5\u05e2\u05d5\u05d3 \u05de\u05e7\u05d5\u05e8", 64, 276),
        dir: "rtl" as const,
      },
      { ...span(420, "\u05d5\u05e2\u05d5\u05d3 \u05d0\u05d7\u05d3", 60, 280), dir: "rtl" as const },
      { ...span(430, "\u05e1\u05d5\u05e3.", 300, 40), dir: "rtl" as const },
    ];
    const right = linkFootnotes({
      blocks: [para("p1", 0, "One", "^17", ".")],
      zones: [{ pageIndex: 0, lines: ragged }],
    });
    expect(right).toMatchObject({ found: 1, linked: 1 });
    // A number out of turn goes on with the line above.
    expect(link([...names.slice(0, 2), "50 Long Street, Town and Country"]).found).toBe(2);
  });
  it("ends an open note with a date before the next number (W-2177)", () => {
    const zone = (pageIndex: number, lines: Line[]) => ({ pageIndex, lines });
    const plain = (page: number, y: number, text: string) => noteLine(page, y, undefined, text);
    const out = linkFootnotes({
      blocks: [para("p1", 0, "One", "^7", " two", "^8", "."), para("p2", 1, "Three", "^9", ".")],
      zones: [
        zone(0, [plain(0, 490, "7 A source."), plain(0, 500, "8 A page of the web, accessed")]),
        zone(1, [plain(1, 490, "10 July 2023."), plain(1, 500, "9 See above.")]),
      ],
    });
    expect([out.found, out.linked]).toEqual([3, 3]);
    expect(notes(out.blocks).map(noteText)[1]).toMatch(/accessed 10 July 2023\.$/);
    // The date ends its page, and the next number opens the page after.
    const foot = linkFootnotes({
      blocks: [para("p1", 0, "One", "^8", "."), para("p2", 1, "Two", "^9", ".")],
      zones: [
        zone(0, [plain(0, 490, "8 A page of the web, accessed"), plain(0, 500, "10 July 2023.")]),
        zone(1, [plain(1, 490, "9 See above.")]),
      ],
    });
    expect([foot.found, foot.linked]).toEqual([2, 2]);
    expect(notes(foot.blocks).map(noteText)[0]).toMatch(/accessed 10 July 2023\.$/);
    // Not after a whole sentence, nor when the note's next number does not follow.
    const found = (first: string, last: string) =>
      linkFootnotes({
        blocks: [para("p1", 0, "One", "^7", ".")],
        zones: [zone(0, [plain(0, 490, first), plain(0, 500, "10 July."), plain(0, 510, last)])],
      }).found;
    expect(found("7 A source.", "8 See.")).toBe(3);
    expect(found("7 A page, accessed", "11 See.")).toBe(3);
  });

  it("starts a note at a number after its text, in the right-to-left notes' place (W-2179)", () => {
    const EDGE = 540;
    const arabic = (y: number, mark: string, size = 6): Line => ({
      ...line(`${mark} منظمة دولية`, 400, y, {
        pageIndex: 0,
        runs: [
          run(mark, EDGE - 6, y, { size, width: 6, script: size < 9 ? "sup" : undefined }),
          run("منظمة دولية", 400, y, { size: 9, width: 130, gapBefore: "space" }),
        ],
      }),
      dir: "rtl",
      box: { x: 400, y, width: EDGE - 400, height: 9 },
    });
    const latin = (
      y: number,
      text: string,
      mark?: string,
      over: Partial<Line["runs"][number]> = {},
    ) => {
      const runs = [run(text, 150, y, { size: 9, width: 380 })];
      if (mark)
        runs.push(
          run(mark, EDGE - 6, y, { size: 6, width: 6, script: "sup", gapBefore: "space", ...over }),
        );
      return {
        ...line(mark ? `${text} ${mark}` : text, 150, y, { pageIndex: 0, runs }),
        box: { x: 150, y, width: EDGE - 150, height: 9 },
      };
    };
    const found = (lines: Line[]) => {
      const out = linkFootnotes({
        blocks: [para("p1", 0, "نص", "^4", " نص", "^5", " نص", "^6", " نص", "^7", ".")],
        zones: [{ pageIndex: 0, lines }],
      });
      return notes(out.blocks).map((n) => `${n.marker}: ${noteText(n)}`);
    };
    const lines = (five: Line) => [
      arabic(500, "4"),
      latin(510, "https://example.org/river-report"),
      five,
      latin(530, "https://example.org/wells"),
      latin(540, "Second review of the wells. Rome.", "6", { script: undefined }),
      arabic(550, "7"),
    ];
    const all = found(lines(latin(520, "First review of the wells, 2031.", "5")));
    expect(all.map((t) => t[0])).toEqual(["4", "5", "6", "7"]);
    expect(all[1]).toContain("First review of the wells, 2031.");
    expect(all[1]).toContain("example.org/wells");
    expect(all[1]).not.toContain("2031. 5");
    // A source under a line that had room for its first word is a paragraph of its own.
    const short = { ...latin(520, "Rome."), box: { x: 500, y: 520, width: EDGE - 500, height: 9 } };
    const parted = linkFootnotes({
      blocks: [para("p1", 0, "نص", "^4", " نص", "^7", ".")],
      zones: [
        {
          pageIndex: 0,
          lines: [
            arabic(500, "4"),
            latin(510, "A long line of the first source,"),
            short,
            latin(530, "Another source of the same foot"),
            arabic(540, "7"),
          ],
        },
      ],
    });
    expect(notes(parted.blocks)[0]?.more).toHaveLength(1);
    // Not a number out of turn, one in the text's own type, or one that stands elsewhere.
    const marks = (five: Line) => found(lines(five)).map((t) => t[0]);
    expect(marks(latin(520, "Review of 10", "2"))).toEqual(["4", "6", "7"]);
    const pages = latin(520, "Pages 4 and", "5", { size: 9, script: undefined });
    expect(found([arabic(500, "4"), pages, arabic(530, "7")]).map((t) => t[0])).toEqual(["4", "7"]);
    // In the text's own size it stands apart from the text.
    const plain = latin(520, "First review, p. 9", "5", { size: 9, script: undefined });
    const [text, mark] = plain.runs as [Line["runs"][number], Line["runs"][number]];
    const apart = { ...plain, runs: [{ ...text, width: text.width - 5 }, mark] };
    const own = (five: Line) =>
      found([arabic(500, "4", 9), five, arabic(530, "7", 9)]).map((t) => t[0]);
    expect(own(apart)).toEqual(["4", "5", "7"]);
    expect(own(plain)).toEqual(["4", "7"]);
    expect(marks(apart)).toEqual(["4", "6", "7"]);
    // So does one after a source that opens with words written from the right.
    expect(own({ ...apart, dir: "rtl" })).toEqual(["4", "5", "7"]);
    const inside = latin(520, "First review", "5", { x: 480 });
    expect(marks({ ...inside, box: { ...inside.box, width: 336 } })).toEqual(["4", "6", "7"]);
  });

  it("reads right-to-left notes on mostly Latin sources, and a number beside its text (W-2179)", () => {
    const rtl = (l: Line, x: number, width: number): Line => ({
      ...l,
      dir: "rtl",
      box: { ...l.box, x, width },
    });
    const latin = (y: number, text: string) => noteLine(0, y, undefined, text, 56);
    const full = latin(500, "A source in English with a long title, and another source, 2022.");
    const number = rtl(line("35", 532, 540, { pageIndex: 0, size: 6.5 }), 532, 7);
    const lines = [
      rtl(noteLine(0, 490, "33", " انظر:"), 510, 29),
      // A full line, which its second line goes on from.
      { ...full, box: { ...full.box, width: 480 } },
      latin(510, "Its second line."),
      rtl(noteLine(0, 520, "34", " انظر:"), 510, 29),
      latin(530, "One more source in English with a long title, 2023."),
      number,
      rtl(noteLine(0, 540, undefined, "منظمة العمل الدولية."), 400, 128),
    ];
    const out = linkFootnotes({
      blocks: [para("p1", 0, "نص", "^33", " نص", "^34", " نص", "^35", ".")],
      zones: [{ pageIndex: 0, lines }],
    });
    expect([out.found, out.linked]).toEqual([3, 3]);
    const all = notes(out.blocks);
    expect(all.map((n) => n.more ?? [])).toEqual([[], [], []]);
    expect(noteText(all[2] as NoteBlock)).toContain("منظمة العمل الدولية.");
    // "And 35" is written as one word: its number is no reference.
    const joined = linkFootnotes({
      blocks: [para("p1", 0, "نص", "^33", " نص", "^34", " بين 15 و35 نص", "^35", ".")],
      zones: [{ pageIndex: 0, lines }],
    });
    const body = joined.blocks[0] as ParagraphBlock;
    expect(body.content.map((i) => (i.kind === "text" ? i.text : "")).join("")).toContain("و35");
    // A number on a row of its own stays as it was.
    const alone = lines.map((l) => (l === number ? { ...l, box: { ...l.box, y: 580 } } : l));
    expect(
      linkFootnotes({
        blocks: [para("p1", 0, "نص", "^33", " نص", "^34", ".")],
        zones: [{ pageIndex: 0, lines: alone }],
      }).found,
    ).toBe(2);
  });

  it("puts small text of a page's foot after a sentence that goes on overleaf (W-1846)", () => {
    const zones = [{ pageIndex: 0, lines: [noteLine(0, 500, "35", "Testori 1954, 45.")] }];
    const order = (...texts: string[]) =>
      linkFootnotes({ blocks: texts.map((t, i) => para(`p${i}`, i, t)), zones }).blocks.map((b) =>
        b.id.slice(0, 3),
      );
    expect(order("dal sudore, che il sole faceva", "diventare come delle viti.", "Poi.")).toEqual([
      "p0",
      "p1",
      "fnz",
      "p2",
    ]);
    expect(order("The sentence ends.", "then more.")).toEqual(["p0", "fnz", "p1"]);
    expect(order("Dobamo testifies,", "The word came.")).toEqual(["p0", "p1", "fnz"]);
    expect(order("aged 16, 17 and", "18 years old.")).toEqual(["p0", "p1", "fnz"]);
    // A colon ends the paragraph: a quotation follows.
    expect(order("In his interview he", "remembers that:", "We were young.")).toEqual([
      "p0",
      "p1",
      "fnz",
      "p2",
    ]);
    // The next paragraph runs on too: no place near is outside a sentence.
    expect(order("subordina-", "ta di un", "contesto.")).toEqual(["p0", "fnz", "p1", "p2"]);
    expect(order("sull’isola", "di uno e di", "Graziano.")).toEqual(["p0", "fnz", "p1", "p2"]);
    expect(order("A line with no stop", "Another paragraph.")).toEqual(["p0", "fnz", "p1"]);
    // A list of notes that goes on overleaf with the next number, under its heading.
    expect(order("Notes", "36. Ibid., p. 7.", "37. Ibid.")).toEqual(["p0", "fnz", "p1", "p2"]);
    // Small text that is broken off itself goes on overleaf, and stays before its own end.
    const broken = "8 Some might argue that it is so. Nevertheless, I would";
    const after = (text: string) =>
      linkFootnotes({
        blocks: [
          para("p1", 0, text),
          para("p2", 1, "argue that it is not."),
          para("p3", 1, "9 Yes."),
        ],
        zones: [{ pageIndex: 0, lines: [noteLine(0, 500, undefined, broken)] }],
      }).blocks.map((b) => b.id.slice(0, 3));
    expect(after("Notes")).toEqual(["p1", "fnz", "p2", "p3"]);
    // Unless the text itself is broken inside a word.
    expect(after("They would not re-")).toEqual(["p1", "p2", "fnz", "p3"]);
  });

  it("keeps the lines of a quotation set into a note together (W-2084)", () => {
    const long = "a line of the quotation that is as long as the measure";
    const lines = [
      noteLine(0, 480, "1", " A first note, which goes on in a second line, at the"),
      ...[485, 488, 491, 494].map((y) => noteLine(0, y, undefined, "left edge of the notes,")),
      noteLine(0, 500, "2", " See there."),
      noteLine(0, 510, undefined, long, 100),
      noteLine(0, 520, undefined, long, 100),
      noteLine(0, 530, undefined, "and its end.", 100),
      noteLine(0, 540, undefined, "Another paragraph.", 100),
    ];
    const { blocks } = linkFootnotes({
      blocks: [para("p1", 0, "Text", "^1", " goes on", "^2", " here.")],
      zones: [{ pageIndex: 0, lines }],
    });
    const note = notes(blocks)[1] as NoteBlock;
    expect(note.more).toHaveLength(2);
  });

  it("keeps notes set in from the margin apart when each has its number (W-2084)", () => {
    const lines = [
      noteLine(0, 480, "1", " A first note, which goes on in a second line, at the"),
      ...[485, 488, 491, 494].map((y) => noteLine(0, y, undefined, "left edge of the notes,")),
      noteLine(0, 500, "2", " See there."),
      noteLine(0, 510, undefined, "5 See for one the case of this town: Miller 2010.", 100),
      noteLine(0, 520, undefined, "6 Miller 2022, p. 479, and the pages after it.", 100),
    ];
    const { blocks } = linkFootnotes({
      blocks: [para("p1", 0, "Text", "^1", " goes on", "^2", " here.")],
      zones: [{ pageIndex: 0, lines }],
    });
    const all = JSON.stringify(blocks);
    expect(all).toContain("6 Miller 2022");
    expect(all).not.toMatch(/Miller 2010\.\s*6 Miller/);
    expect((notes(blocks)[1] as NoteBlock).more).toHaveLength(2);
  });

  it("puts each part of an unlinked note on its own page, and runs it on again (W-1846)", () => {
    const blocks = [para("p1", 0, "One."), para("p2", 1, "Two."), para("p3", 2, "Three.")];
    const zones = [
      { pageIndex: 0, lines: [noteLine(0, 500, "8", "A first note.")] },
      // Set in so far that the page's note is not known by its number.
      {
        pageIndex: 1,
        lines: [
          noteLine(1, 500, "9", "A second note that", 101),
          noteLine(1, 510, undefined, "goes on and is not"),
        ],
      },
      { pageIndex: 2, lines: [noteLine(2, 500, undefined, "done before this.")] },
    ];
    const out = linkFootnotes({ blocks, zones }).blocks;
    expect(out.map((b) => b.pageIndex)).toEqual([0, 0, 1, 1, 2]);
    expect(JSON.stringify(out[3])).toMatch(/A second note that.*goes on and is not.*done before/);
  });

  it("continues a note S8 found running on, though it seemed to end a sentence (W-1210)", () => {
    const blocks = [para("p1", 0, "Body", "^1", " text."), para("p2", 1, "More", "^2", " text.")];
    const zones = [
      { pageIndex: 0, lines: [noteLine(0, 500, "1", "See the edition of 1990, p. 13.")] },
      {
        pageIndex: 1,
        continues: true,
        lines: [
          noteLine(1, 500, undefined, "Later editions differ."),
          noteLine(1, 510, "2", "A second note."),
        ],
      },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.found).toBe(2);
    const [n1, n2] = notes(out.blocks);
    expect(noteText(n1 as NoteBlock)).toContain("p. 13. Later editions differ.");
    expect(noteText(n2 as NoteBlock)).toContain("A second note.");
    // Without S8's finding the first note ends at its sentence end (W-74).
    const apart = linkFootnotes({
      blocks,
      zones: zones.map((z) => ({ pageIndex: z.pageIndex, lines: z.lines })),
    });
    expect(noteText(notes(apart.blocks)[0] as NoteBlock)).not.toContain("Later");
  });

  it("links symbol markers glued to a word (W-72)", () => {
    const blocks = [para("p1", 0, "It was so,* and also so.†")];
    const zones = [
      {
        pageIndex: 0,
        lines: [
          noteLine(0, 500, undefined, "* A star note."),
          noteLine(0, 510, undefined, "† A dagger note."),
        ],
      },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.linked).toBe(2);
    expect(notes(out.blocks).map((n) => n.marker)).toEqual(["*", "†"]);
  });

  it("keeps an unmarked zone (an epigraph) as small text when nothing links (W-73)", () => {
    const blocks = [para("p1", 0, "Body text.")];
    const zones = [
      { pageIndex: 0, lines: [noteLine(0, 500, undefined, "Brevity is the soul of wit.")] },
    ];
    const out = linkFootnotes({ blocks, zones });
    expect(out.linked).toBe(0);
    expect(notes(out.blocks)).toHaveLength(0);
    const small = out.blocks.find((b) => b.kind === "paragraph" && b.small);
    expect(small).toBeDefined();
  });

  it("does not take a plain year as a marker; a true superscript links (W-72)", () => {
    const blocks = [para("p1", 0, "In 1984 he wrote", "^1", ".")];
    const zones = [{ pageIndex: 0, lines: [noteLine(0, 500, "1", "A note.")] }];
    const out = linkFootnotes({ blocks, zones });
    expect(out.linked).toBe(1);
    const p = out.blocks[0] as ParagraphBlock;
    expect(p.content.find((i) => i.kind === "text" && i.text.includes("1984"))).toBeDefined();
    expect(refs(p)).toHaveLength(1);
  });

  it("keeps shared letter destinations for all their PDF links, even beside a real note", () => {
    const shared = noteLine(0, 500, "a", " Department of History");
    const contact = noteLine(0, 530, "*", " Write to the editor.");
    const first = line("a", 80, 100);
    const second = line("a", 150, 100);
    const star = line("*", 160, 100);
    const to = (from: Line, dest: Line) => ({
      box: from.box,
      target: { pageIndex: 0, y: dest.box.y + 1 },
    });
    const links = [to(first, shared), to(second, shared), to(star, contact)];
    const out = linkFootnotes({
      blocks: [
        para("a", 0, "A. Lane", "^a"),
        para("b", 0, ", J. Post", "^a", "*"),
        para("p", 0, "Text", "^1"),
      ],
      zones: [{ pageIndex: 0, lines: [shared, contact, noteLine(0, 560, "1", " A citation.")] }],
      pages: [{ index: 0, links, lines: [first, second, star] }],
    });
    expect(notes(out.blocks).map((b) => b.marker)).toEqual(["1"]);
    expect(out.usedLinks.size).toBe(0);
    expect(out.blocks.filter((b) => b.kind === "paragraph" && b.small)).toHaveLength(2);
  });

  it("keeps a single linked letter as a note, including duplicate annotations", () => {
    const body = line("a", 80, 100);
    const foot = noteLine(0, 500, "a", " A clarification.");
    const link = { box: body.box, target: { pageIndex: 0, y: foot.box.y + 1 } };
    const out = linkFootnotes({
      blocks: [para("p", 0, "Text", "^a")],
      zones: [{ pageIndex: 0, lines: [foot] }],
      pages: [{ index: 0, links: [link, { ...link }], lines: [body] }],
    });
    expect(notes(out.blocks).map((b) => b.marker)).toEqual(["a"]);
    expect(out.usedLinks.size).toBe(2);
  });

  it.each([
    ["1", 0],
    ["a", 20],
  ] as const)(
    "leaves repeated footnote %s on page %i under the usual matching rules",
    (mark, pageIndex) => {
      const lines = [line(mark, 80, 100, { pageIndex }), line(mark, 120, 100, { pageIndex })];
      const foot = noteLine(pageIndex, 500, mark, " A clarification.");
      const links = lines.map(({ box }) => ({ box, target: { pageIndex, y: foot.box.y + 1 } }));
      const out = linkFootnotes({
        blocks: [para("p", pageIndex, "See", `^${mark}`, " again", `^${mark}`)],
        zones: [{ pageIndex, lines: [foot] }],
        pages: [{ index: pageIndex, links, lines }],
      });
      expect(notes(out.blocks).map((b) => b.marker)).toEqual([mark]);
    },
  );

  it("prefers the PDF's own marker → note link (W-72, W-103)", () => {
    const body = line("A claim1 here.", 61, 100);
    const blocks = [para("p1", 0, "A claim1 here.")];
    const zone = noteLine(0, 500, undefined, "1. The note.");
    const link = {
      box: { x: 61 + 7 * 5, y: 92, width: 5, height: 10 },
      target: { pageIndex: 0, y: zone.box.y + 1 },
    };
    const out = linkFootnotes({
      blocks,
      zones: [{ pageIndex: 0, lines: [zone] }],
      pages: [{ index: 0, links: [link], lines: [body] }],
    });
    expect(out.linked).toBe(1);
    expect(out.usedLinks.has(link)).toBe(true);
  });

  it("takes only the link on a note's number as its way back (W-2090)", () => {
    const zone = noteLine(0, 500, "1", "See Appendix Table 15.");
    const text = zone.runs[1] as Line["runs"][number];
    const w = text.width / text.text.length;
    const box = (x: number, width: number) => ({ x, y: text.y, width, height: text.height });
    const target = { pageIndex: 0, y: 92 };
    const back = { box: box(61, 5), target };
    const table = { box: box(text.x + 19 * w, 2 * w), target: { pageIndex: 7, y: 80 } };
    const out = linkFootnotes({
      blocks: [para("p1", 0, "A claim", "^1", " here.")],
      zones: [{ pageIndex: 0, lines: [zone] }],
      pages: [{ index: 0, links: [back, table], lines: [] }],
    });
    expect(out.linked).toBe(1);
    expect(out.usedLinks.has(back)).toBe(true);
    expect(out.usedLinks.has(table)).toBe(false);
  });

  it("finds the way back at the right of a right-to-left note (W-2090)", () => {
    const zone = { ...noteLine(0, 500, "1", "ראו לוח בנספח"), dir: "rtl" as const };
    const right = zone.box.x + zone.box.width;
    const box = (x: number) => ({ x, y: zone.box.y, width: 5, height: zone.box.height });
    const target = { pageIndex: 0, y: 92 };
    const back = { box: box(right - 5), target };
    const table = { box: box(zone.box.x + 12), target: { pageIndex: 7, y: 80 } };
    const out = linkFootnotes({
      blocks: [para("p1", 0, "טענה", "^1", " כאן.")],
      zones: [{ pageIndex: 0, lines: [zone] }],
      pages: [{ index: 0, links: [back, table], lines: [] }],
    });
    expect(out.usedLinks.has(back)).toBe(true);
    expect(out.usedLinks.has(table)).toBe(false);
  });

  it("reads the text under a link rectangle by character position (W-103)", () => {
    const l = line("Hello world", 0, 10);
    expect(textInBox([l], { x: 30, y: 0, width: 25, height: 12 })).toBe("world");
  });
});

it("keeps a wrapped version number inside the footnote", () => {
  const out = linkFootnotes({
    blocks: [para("x", 0, "See", "^2")],
    zones: [
      {
        pageIndex: 0,
        lines: [noteLine(0, 500, "2", "Version"), noteLine(0, 510, undefined, "4.0 applies here.")],
      },
    ],
  });
  expect(out.found).toBe(1);
  expect(out.linked).toBe(1);
});
