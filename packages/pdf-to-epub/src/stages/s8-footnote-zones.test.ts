import { describe, expect, it } from "vitest";
import { hasCorpus, realPages, truth } from "../../test/corpus.ts";
import { full, line, region, short, stack, stats, words } from "../../test/synthetic-lines.ts";
import type { Line, Region } from "../types.ts";
import { bookNoteSize, findNoteZone, noteOpen, startsWithNoteMarker } from "./s8-footnote-zones.ts";

const body = () => stack([full(words(60)), full(words(60)), short("ends here.")]);
const note = (items: Parameters<typeof stack>[0], y = 160) => stack(items, { y, lp: 10 });

describe("S8 note markers (W-33)", () => {
  it("accepts superscripts, symbols and numbers with punctuation", () => {
    expect(
      startsWithNoteMarker(
        line([
          { text: "1", script: "sup" },
          { text: "A note.", gap: "none" },
        ]),
      ),
    ).toBe(true);
    expect(startsWithNoteMarker(line("* See above."))).toBe(true);
    expect(startsWithNoteMarker(line("12. Ibid."))).toBe(true);
    expect(startsWithNoteMarker(line("a) Compare."))).toBe(true);
    expect(startsWithNoteMarker(line("A plain sentence."))).toBe(false);
  });
  it("rejects an amount whose thousands stand apart (W-2084)", () => {
    expect(startsWithNoteMarker(line("1 880 000"))).toBe(false);
    expect(startsWithNoteMarker(line("54 000 68 000 11%"))).toBe(false);
    // A chart's scale is no amount: with the caption under it, it stays out of the text.
    expect(startsWithNoteMarker(line("160 180 200 220 240"))).toBe(true);
    expect(startsWithNoteMarker(line("1 880 people were asked."))).toBe(true);
  });
  it("rejects an amount with its unit (W-2321)", () => {
    expect(startsWithNoteMarker(line("3.200m: effects of age and expertise."))).toBe(false);
    expect(startsWithNoteMarker(line("2.5% of the people were asked."))).toBe(false);
    expect(startsWithNoteMarker(line("3. A note of the text."))).toBe(true);
    expect(startsWithNoteMarker(line("3.See the first part."))).toBe(true);
  });
});

describe("S8 note zones", () => {
  const s = stats();
  it("does not go on in larger type than the notes under it (W-2084)", () => {
    const lines = [
      ...body(),
      ...note([{ c: "Table - Banks and their branches, 2025", s: { size: 9 } }]),
      ...note([{ c: "10 Taking out cash", s: { size: 7 } }], 200),
    ];
    const open = { previousNoteOpen: true };
    expect(findNoteZone(0, [region(lines)], s, open).notes.map((l) => l.text)).toEqual([
      "10 Taking out cash",
    ]);
    // In the notes' own size it is the last page's note going on.
    const same = [
      ...body(),
      ...note([{ c: "and the branches of 2025", s: { size: 7 } }]),
      ...note([{ c: "10 Taking out cash", s: { size: 7 } }], 200),
    ];
    expect(findNoteZone(0, [region(same)], s, open).notes).toHaveLength(2);
    // Also when one of the notes opens in small capitals.
    const capitals = [...same, ...note([{ c: "11 KEYNES, A Tract", s: { size: 5 } }], 220)];
    expect(findNoteZone(0, [region(capitals)], s, open).notes).toHaveLength(3);
  });
  it("takes the page's foot line for no note that the next page's captions go on (W-1768)", () => {
    const folio = note([{ c: "18 > 19", s: { size: 7 } }], 300);
    const captions = note([{ c: "The magnet of the first ring.", s: { size: 7 } }], 200);
    const pages = (pageFoot: boolean) => {
      for (const l of folio) l.pageFoot = pageFoot;
      const foot: Region = { ...region(folio), kind: "band", band: 1 };
      const first = findNoteZone(0, [region(body()), foot], s);
      const next = [region([...body(), ...captions], 1)];
      return [first, findNoteZone(1, next, s, { previousNoteOpen: noteOpen(first) })] as const;
    };
    const [was, wasNext] = pages(false);
    expect(was.notes).toEqual(folio);
    expect(wasNext.notes).toEqual(captions);
    const [now, next] = pages(true);
    expect(now.notes).toEqual([]);
    expect(now.regions.at(-1)?.lines).toEqual(folio);
    expect(next.notes).toEqual([]);
  });
  it("finds the notes at the columns' feet over the page's foot line (W-1768)", () => {
    const folio = note([{ c: "18 > 19", s: { size: 7 } }], 300);
    for (const l of folio) l.pageFoot = true;
    const notes = note([{ c: "3 See the second table.", s: { size: 7 } }], 200);
    const zones = findNoteZone(
      0,
      [region([...body(), ...notes]), { ...region(folio), kind: "band", band: 1 }],
      s,
    );
    expect(zones.notes.map((l) => l.text)).toEqual(["3 See the second table."]);
    expect(zones.regions.at(-1)?.lines).toEqual(folio);
  });
  it("takes no labels of a plan, all numbers and measures (W-2084)", () => {
    const labels = (last: string) => [
      ...body(),
      ...note([{ c: "15", s: { size: 7 } }]),
      ...note([{ c: "3.60m", s: { size: 7 } }], 200),
      ...note([{ c: last, s: { size: 7 } }], 220),
    ];
    expect(findNoteZone(0, [region(labels("8 ±0.00m"))], s).notes).toEqual([]);
    // A note whose number is set close to its first word, and notes of numbers alone, stay.
    expect(findNoteZone(0, [region(labels("29Goldberg (2006: 42)."))], s).notes).toHaveLength(3);
    expect(
      findNoteZone(0, [region([...body(), ...note([{ c: "15", s: { size: 7 } }])])], s).notes,
    ).toHaveLength(1);
  });
  it("splits small lines after a gap that start with a marker", () => {
    const notes = note([
      {
        c: [
          { text: "1", script: "sup", size: 6 },
          { text: "It is probable that no more", gap: "none" },
        ],
        s: { size: 8 },
      },
      { c: "was meant by those.", s: { size: 8 } },
    ]);
    const z = findNoteZone(0, [region([...body(), ...notes])], s);
    expect(z.notes.map((l) => l.text)).toEqual([
      "1It is probable that no more",
      "was meant by those.",
    ]);
    expect(z.regions[0]?.lines).toHaveLength(3);
    expect(noteOpen(z)).toBe(false);
  });
  it("needs a gap", () => {
    const notes = note([{ c: "1. A note.", s: { size: 8 } }], 136 + 2);
    expect(findNoteZone(0, [region([...body(), ...notes])], s).notes).toHaveLength(0);
  });
  it("needs a marker unless the previous page's note is open (W-74)", () => {
    const notes = note([{ c: "well as thoughts. Now in this sense", s: { size: 8 } }]);
    const lines = [...body(), ...notes];
    expect(findNoteZone(0, [region(lines)], s).notes).toHaveLength(0);
    const z = findNoteZone(0, [region(lines)], s, { previousNoteOpen: true });
    expect(z.notes).toHaveLength(1);
    expect(z.continuesNote).toBe(true);
    expect(noteOpen(z)).toBe(true); // still no sentence end
  });
  it("leaves a reference list at the foot of two columns in the text (changed with W-2088)", () => {
    const entry = (t: string) => ({ c: t, s: { size: 8 } });
    const page = (head: string, second: string) => {
      const left = [
        ...note([head], 160),
        ...note([entry("1. Berx G (1998) Cells."), entry("2. Chen W (1991) Contacts.")], 190),
      ];
      const right = note([entry(`${second} Boyer B (2000) Transitions.`)], 190);
      return findNoteZone(0, [region([...body(), ...left], 0), region([...body(), ...right], 1)], s)
        .notes.length;
    };
    expect(page("References", "3.")).toBe(0);
    // A foot that does not count on is a note, and so is a small list under other words.
    expect(page("References", "1.")).toBe(1);
    expect(page("He agreed.", "3.")).toBe(3);
  });
  it("runs no note on into a small caption (W-1840)", () => {
    const [caption, marked] = note([
      { c: "Table 7: Costs in the first year", s: { size: 8 } },
      { c: "31 An estimate.", s: { size: 8 } },
    ]);
    const lines = [...body(), caption, marked] as Line[];
    const page = [region(lines)];
    expect(findNoteZone(0, page, s, { previousNoteOpen: true }).notes).toHaveLength(2);
    const ctx = { previousNoteOpen: true, captions: new Set([caption as Line]) };
    expect(findNoteZone(0, page, s, ctx).notes).toEqual([]);
    const apart = {
      ...(marked as Line),
      ...note([{ c: "31 An estimate.", s: { size: 8 } }], 200)[0],
    };
    const z = findNoteZone(0, [region([...body(), caption as Line, apart as Line])], s, ctx);
    expect(z.notes.map((l) => l.text)).toEqual(["31 An estimate."]);
  });
  it("reads a note with a Latin address from the right on a right-to-left page (W-1840)", () => {
    const text = body().map((l) => ({ ...l, dir: "rtl" as const }));
    const foot = line(
      [
        { text: "(בתאריך" },
        { text: "www.example.org" },
        { text: "48", script: "sup", size: 5, gap: "none" },
      ],
      { size: 8, y: 160 },
    );
    const z = findNoteZone(0, [region([...text, foot])], s);
    expect(z.notes.map((l) => [l.text, l.dir])).toEqual([["48www.example.org (בתאריך", "rtl"]]);
    // W-2179: a number that is only smaller than the word beside it is one too; a year is not.
    const last = (size: number) =>
      line(
        [
          { text: "A Report, 2023." },
          { text: "انظر:", size: 10 },
          { text: "12", size, gap: "none" },
        ],
        { size: 8, y: 160 },
      );
    const texts = (l: Line) =>
      findNoteZone(0, [region([...text, l])], s).notes.map((n) => [n.text, n.dir]);
    expect(texts(last(6.5))).toEqual([["12انظر: A Report, 2023.", "rtl"]]);
    expect(texts(last(10))).toEqual([]);
    // On a page read from the left the raised number at the end is a reference.
    expect(findNoteZone(0, [region([...body(), foot])], s).notes).toEqual([]);
  });
  it("takes the bands under a foot that short and wide notes cut up (W-1840)", () => {
    const small = (c: string, y: number) => note([{ c, s: { size: 8 } }], y);
    const at = (band: number, lines: ReturnType<typeof stack>) => ({ ...region(lines), band });
    const page = (last: string) => [
      at(0, [...body(), ...small("7 A short note.", 160)]),
      at(1, small("8 A note as wide as the page.", 172)),
      at(2, small(last, 184)),
    ];
    const z = findNoteZone(0, page("9 Another short one."), s);
    expect(z.notes.map((l) => l.text.slice(0, 1))).toEqual(["7", "8", "9"]);
    // The text keeps its sentence: no note is left between it and the next page's.
    expect(z.regions.map((r) => r.lines.length)).toEqual([body().length]);
    // A credit, a table or its notes, a caption and a list with numbers of its own are not.
    for (const other of [
      "Printed on plain paper.",
      "12 340 5 100",
      "a) Per head.",
      "* p < 0.05",
      "1. A source.",
    ])
      expect(findNoteZone(0, page(other), s).notes).toHaveLength(0);
    // Nor are marked lines under a page that has no note of its own above them.
    const bare = [at(0, body()), ...page("9 Another short one.").slice(1)];
    expect(findNoteZone(0, bare, s).notes).toHaveLength(0);
  });
  it("takes a band that ends the sentence of the full line above it (W-2178)", () => {
    const small = (c: string, y: number) => note([{ c, s: { size: 8 } }], y);
    const at = (band: number, lines: ReturnType<typeof stack>) => ({ ...region(lines), band });
    const wide = (l: Line): Line => ({ ...l, box: { ...l.box, width: 400 } });
    const first = small("7 A long title that goes on to the end of the line, edited by", 160);
    const page = (above: Line[], below: Line[]) => [
      at(0, [...body(), ...above]),
      at(1, below),
      at(2, small("8 Another note.", 182)),
    ];
    const end = small("A. Editor, pp. 5-7.", 171);
    const read = (above: Line[], below: Line[]) =>
      findNoteZone(0, page(above, below), s).notes.map((l) => l.text.slice(0, 2));
    expect(read(first.map(wide), end)).toEqual(["7 ", "A.", "8 "]);
    // Not under a line that ends short or ends its sentence, nor further down.
    expect(read(first, end)).not.toContain("A.");
    const whole = small("7 A long title that ends with the line, 2019.", 160).map(wide);
    expect(read(whole, end)).not.toContain("A.");
    const apart = small("A. Editor, pp. 5-7.", 176);
    expect(read(first.map(wide), apart)).not.toContain("A.");
  });
  it("keeps one final band with the open note it wraps (W-2178)", () => {
    const small = (c: string, y: number) => note([{ c, s: { size: 8 } }], y);
    const first = small(
      "7 A long title that goes on to the end of the line, edited by",
      160,
    )[0] as Line;
    const wide = { ...first, box: { ...first.box, width: 400 } };
    const read = (above: Line, below: Line[]) =>
      findNoteZone(0, [region([...body(), above]), { ...region(below), band: 1 }], s).notes.map(
        (l) => l.text,
      );

    expect(read(wide, small("the editor, pp. 5-7.", 169))).toEqual([
      first.text,
      "the editor, pp. 5-7.",
    ]);
    expect(read(first, small("the editor, pp. 5-7.", 169))).toEqual([]);
    expect(read(wide, small("the editor, pp. 5-7.", 181))).toEqual([]);
    expect(read(wide, small("8 Another note.", 182))).toEqual(["8 Another note."]);
  });

  it("reads a blank page, which has no bands (W-1840)", () => {
    expect(findNoteZone(0, [], s)).toMatchObject({ regions: [], notes: [], continuesNote: false });
  });
  it("carries an open note on beside or below it, never in text above it", () => {
    const small = (c: string, y: number) => note([{ c, s: { size: 8 } }], y);
    const count = (y: number) =>
      findNoteZone(
        0,
        [
          region([...body(), ...small("1. Source: the second report", 300)]),
          region([...body(), ...small("labels of a chart", y)]),
        ],
        s,
      ).notes.length;
    expect(count(300)).toBe(2);
    expect(count(200)).toBe(1);
  });
  it("leaves a list to the text whose numbers the notes count again in smaller type (W-1895)", () => {
    const at = (texts: string[], y: number, lp: number, size: number) =>
      stack(
        texts.map((c) => ({ c, s: { size } })),
        { y, lp },
      );
    const list = at(["1. a passport", "2. a card", "3. a permit"], 160, 11, 8.5);
    const under = ["1. The passport may be out of date.", "2. The card is the new one."];
    const zone = (notes: ReturnType<typeof at>) =>
      findNoteZone(0, [region([...body(), ...list, ...notes])], s).notes.map((l) => l.text);
    expect(zone(at(under, 215, 9, 7))).toEqual(under);
    // In one size they are all notes, though a number comes again.
    expect(zone(at(under, 193, 11, 8.5))).toHaveLength(5);
    // Nor does a scan whose sizes vary part its notes at a number that comes again.
    const uneven = [
      ...at(["1. The card is new."], 193, 11, 7),
      ...at(["2. So is this."], 204, 11, 8.5),
    ];
    expect(zone(uneven)).toHaveLength(5);
    // A symbol before each of a note's dates counts nothing.
    const dates = at(["* Received: May", "* Revised: June"], 160, 11, 8.5);
    const all = [...body(), ...dates, ...at(["* Accepted: July"], 193, 9, 7)];
    expect(findNoteZone(0, [region(all)], s).notes).toHaveLength(3);
  });
  it("leaves a page of all small text alone", () => {
    const lines = stack([
      { c: "1. Small", s: { size: 8 } },
      { c: "text", s: { size: 8 } },
    ]);
    expect(findNoteZone(0, [region(lines)], s).notes).toHaveLength(0);
  });
});

describe("S8 notes set close under the text (W-1210)", () => {
  // Body at 10 pt on a 12 pt pitch raising reference n; the notes at 8 pt start one pitch under
  // the last body line (no gap, a baseline step of 1 LP: W-33's separation fails).
  const page = (n: string, marker = n, noteSize = 8, pageIndex = 0) => {
    const body = stack(
      [
        full(words(60)),
        {
          c: [{ text: "the text raises a reference" }, { text: n, script: "sup", size: 6 }],
          s: {},
        },
        short("and goes on."),
      ],
      { pageIndex },
    );
    const notes = stack(
      [
        { c: [{ text: marker }, { text: "A note on the matter." }], s: { size: noteSize } },
        { c: "that runs on a line.", s: { size: noteSize } },
      ],
      { y: 136, lp: 10, pageIndex },
    );
    return [...body, ...notes];
  };
  const layout = (lines: ReturnType<typeof page>, pageIndex = 0) => ({
    pageIndex,
    regions: [region(lines, pageIndex)],
    columns: 1,
    gutters: [],
  });

  it("keeps the indented clause of a referenced foot ending with a colon", () => {
    const lines = page("3");
    const lead = lines.at(-1);
    if (lead) lead.text = "the following:";
    const tail = stack(
      [{ c: [{ text: "-", size: 8 }, { text: "the final condition." }], s: { size: 10 } }],
      { y: 156 },
    );
    const bullet = tail[0];
    if (bullet) bullet.box.x += 15;
    const z = findNoteZone(0, [region([...lines, ...tail])], stats(), { noteSize: 8 });
    expect(z.notes).toHaveLength(3);
  });

  it("learns the book's note size from three pages of referenced feet", () => {
    const three = [0, 1, 2].map((i) => layout(page(String(i + 1), String(i + 1), 8, i), i));
    expect(bookNoteSize(three)).toBe(8);
    expect(bookNoteSize(three.slice(0, 2))).toBeUndefined();
    // A foot whose number the text does not raise is no note.
    const unraised = [0, 1, 2].map((i) => layout(page(String(i + 1), "9", 8, i), i));
    expect(bookNoteSize(unraised)).toBeUndefined();
  });

  it("takes a referenced foot in the note size with no gap above it", () => {
    const s = stats();
    const lines = page("3");
    expect(findNoteZone(0, [region(lines)], s).notes).toHaveLength(0);
    const z = findNoteZone(0, [region(lines)], s, { noteSize: 8 });
    expect(z.notes.map((l) => l.text)).toEqual(["3 A note on the matter.", "that runs on a line."]);
    // Not when the text does not raise the marker, or the foot is not in the note size.
    expect(findNoteZone(0, [region(page("3", "4"))], s, { noteSize: 8 }).notes).toHaveLength(0);
    expect(findNoteZone(0, [region(page("3", "3", 7))], s, { noteSize: 8 }).notes).toHaveLength(0);
  });

  it("takes the notes of a book whose notes outweigh its text (B is the note size)", () => {
    const s = stats({ bodySize: 8, smallSize: 7.5 });
    const z = findNoteZone(0, [region(page("3"))], s, { noteSize: 8 });
    expect(z.notes).toHaveLength(2);
  });

  it("takes the unmarked top as a running-over note only after a page with notes", () => {
    const s = stats();
    const body = stack([
      full(words(60)),
      {
        c: [{ text: "the text raises a reference" }, { text: "5", script: "sup", size: 6 }],
        s: {},
      },
      short("and ends."),
    ]);
    const notes = stack(
      [
        { c: "Paris, 1990, p. 13.", s: { size: 8 } },
        { c: [{ text: "5" }, { text: "The next note." }], s: { size: 8 } },
      ],
      { y: 136, lp: 10 },
    );
    const lines = [...body, ...notes];
    expect(findNoteZone(0, [region(lines)], s, { noteSize: 8 }).notes).toHaveLength(0);
    const z = findNoteZone(0, [region(lines)], s, { noteSize: 8, previousHadNotes: true });
    expect(z.notes).toHaveLength(2);
    expect(z.continuesNote).toBe(true);
  });
});

describe.skipIf(!hasCorpus("hume"))("S8 on hume", () => {
  it("puts notes 1–5 in the note zones of pages 13–15", async () => {
    const { pages, stats: st } = await realPages("hume", 13, 15);
    let open = false;
    const zones = pages.map((p) => {
      const z = findNoteZone(p.page.index, p.regions, st, {
        previousNoteOpen: open,
        images: p.page.images,
      });
      open = noteOpen(z);
      return z;
    });
    const norm = (t: string) => t.replace(/[^\p{L}]/gu, "").toLowerCase();
    const noteText = norm(zones.flatMap((z) => z.notes.map((l) => l.text)).join(" "));
    const bodyText = norm(
      zones.flatMap((z) => z.regions.flatMap((r) => r.lines.map((l) => l.text))).join(" "),
    );
    for (const n of truth("hume").footnotes.notes.slice(0, 5))
      expect(noteText).toContain(norm(n.start));
    expect(bodyText).not.toContain(norm(truth("hume").footnotes.notes[0].start));
    expect(zones[1]?.continuesNote).toBe(true);
  });
});

describe("S8 reference lists that look like notes (W-2260)", () => {
  const s = stats();
  const small = (texts: string[], y?: number) =>
    note(
      texts.map((c) => ({ c, s: { size: 8 } })),
      y,
    );
  const entries = (from: number, to: number, mark = " ") =>
    Array.from(
      { length: to - from + 1 },
      (_, i) => `${from + i}${mark}Smith A, Jones B (2012) A study. J Test 24: 424–428.`,
    );
  const count = (page: Line[][], previousText?: Line[]) =>
    findNoteZone(
      0,
      page.map((l) => region(l)),
      s,
      { previousText },
    ).notes.length;

  it("keeps entries that go on from the page before", () => {
    const page = [[...body(), ...small(entries(8, 11))]];
    expect(count(page, small(entries(1, 7)))).toBe(0);
    expect(count(page)).toBe(4);
    expect(count(page, small(entries(1, 5)))).toBe(4);
    // A section's number, with a year in the text under it, is no entry of the list.
    const section = [line("7.2.3 The third village"), line("The map was drawn in June 2022.")];
    expect(count(page, section)).toBe(4);
  });
  it("keeps a list that opens under its heading, or that the text after it goes on with", () => {
    expect(count([[...body(), ...small(["References", ...entries(1, 4)], 140)]])).toBe(0);
    expect(count([[...body(), ...small(["Referências:", ...entries(1, 4)], 140)]])).toBe(0);
    const right = region([...body(), ...small(entries(4, 6))], 1);
    const left = region([...body(), ...small(entries(1, 3))]);
    const z = findNoteZone(0, [left, right], s);
    expect(z.notes).toHaveLength(0);
    expect(z.listed?.length).toBeGreaterThan(0);
    // The text of both columns first, then the list.
    expect(z.regions.map((r) => r.lines.length)).toEqual([body().length, body().length, 3, 3]);
    expect(z.regions[2]?.lines[0]?.text).toMatch(/^1 /);
    // The end of entry 3 goes with the list.
    const over = region([...body(), ...small(["test/online.pdf", ...entries(4, 6)])], 1);
    const y = findNoteZone(0, [left, over], s);
    expect(y.regions[3]?.lines[0]?.text).toBe("test/online.pdf");
    expect(findNoteZone(0, [left], s).notes).toHaveLength(3);
  });
  it("leaves notes the text raises, and notes without sources", () => {
    const raised = line([
      { text: "As was shown" },
      { text: "8", script: "sup", gap: "none" },
      { text: "and" },
      { text: "9", script: "sup", gap: "none" },
    ]);
    const before = small(entries(1, 7));
    expect(count([[raised, ...body(), ...small(entries(8, 9))]], before)).toBe(2);
    expect(count([[...body(), ...small(["8 See the letter above.", "9 Ibid."])]], before)).toBe(2);
  });
});
