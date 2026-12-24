import { describe, expect, it } from "vitest";
import type { Block, Line, PdfMetadata } from "../types.ts";
import {
  authorNames,
  isbnRows,
  isPrintedTitle,
  ownDoi,
  printedOn,
  printedTitle,
  referenceLines,
  repairField,
} from "./book-details.ts";
import { resolveMetadata, usableTitle } from "./metadata.ts";

let y = 0;
const line = (text: string, size = 10, extra: Partial<Line> & { bold?: boolean } = {}): Line => {
  const { bold = false, ...rest } = extra;
  y = rest.baseline ?? y + 1.2 * size;
  return {
    pageIndex: 0,
    text,
    size,
    baseline: y,
    box: { x: 60, y: y - size, width: text.length * size * 0.5, height: size },
    dir: "ltr",
    row: 0,
    tabBefore: false,
    runs: [{ text, style: { bold, sizeRatio: 1 } }],
    ...rest,
  } as unknown as Line;
};
const page = (...lines: Line[]) => ({ lines });
const prose = Array.from({ length: 6 }, () =>
  line("The harbour was quiet that morning and the boats lay still on the flat grey water."),
);
const hash = new Uint8Array(32).fill(7);

describe("the title the pages print (W-1990)", () => {
  it("goes on past three lines and past a side column's lines between two of them", () => {
    y = 100;
    const first = line("The slow recovery of tidal", 18);
    const side = line("OPEN ACCESS", 8, { baseline: y + 10, box: { x: 400 } as Line["box"] });
    const lines = [
      first,
      side,
      line("marshes after storms:", 18, { baseline: 143 }),
      line("evidence from forty years", 18),
      line("of repeated aerial", 18),
      line("photographs", 18),
      line("A. Writer", 11),
      ...prose,
    ];
    expect(printedTitle([page(...lines)], 10)).toBe(
      "The slow recovery of tidal marshes after storms: evidence from forty years of repeated aerial photographs",
    );
  });

  it("stops at a wider gap: the title in a second language is not part of it", () => {
    y = 100;
    const lines = [line("Quiet harbours", 18), line("Ports tranquilles", 18, { baseline: 175 })];
    expect(printedTitle([page(...lines, ...prose)], 10)).toBe("Quiet harbours");
  });

  it("passes over the name of a part of the document", () => {
    y = 100;
    const lines = [line("References", 20), line("Boats of the northern coast", 16)];
    expect(printedTitle([page(...lines, ...prose)], 10)).toBe("Boats of the northern coast");
    y = 100;
    expect(printedTitle([page(line("References", 20), ...prose)], 10)).toBeUndefined();
  });

  it("passes over a publisher's name, a periodical's own name and a long sentence", () => {
    for (const above of [
      "Harbour Press",
      "Journal of Boats",
      "This book is given to all who kept the lamps of the outer harbour burning through the long winters of the war and to their children.",
    ]) {
      y = 100;
      const lines = [line(above, 20), line("Boats of the northern coast", 16)];
      const cite = line("Journal of Boats 2008, 9:19", 8);
      expect(printedTitle([page(...lines, ...prose, cite)], 10), above).toBe(
        "Boats of the northern coast",
      );
    }
  });

  it("takes nothing from below a contents heading, nor from a title page all of one size", () => {
    y = 100;
    const contents = [line("Contents", 20), line("Leaving the harbour", 16)];
    expect(printedTitle([page(...prose), page(...contents)], 10)).toBeUndefined();
    y = 100;
    const thesis = [
      line("University of the Coast", 16),
      line("Doctor of Boats", 16, { baseline: 200 }),
    ];
    expect(printedTitle([page(...thesis, ...prose)], 10)).toBeUndefined();
  });

  it("takes nothing that hardly stands out once larger text was passed over", () => {
    y = 100;
    const lines = [line("Contents", 20), line("Books of this series", 11.5)];
    expect(printedTitle([page(...lines, ...prose)], 10)).toBeUndefined();
  });

  it("keeps to the first of two titles side by side", () => {
    const at = (x: number, width: number) => ({ x, y: 80, width, height: 16 }) as Line["box"];
    const lines = [
      line("Boats of the north", 16, { baseline: 100, box: at(60, 150) }),
      line("Lamps of the south", 16, { baseline: 100, box: at(320, 150) }),
      line("and their crews", 16, { baseline: 119, box: at(60, 130) }),
      line("and their keepers", 16, { baseline: 119, box: at(320, 130) }),
    ];
    expect(printedTitle([page(...lines, ...prose)], 10)).toBe("Boats of the north and their crews");
  });

  it("gives nothing when letters of the title stand apart from their words", () => {
    const lines = [
      line("Taxon- pecific boats", 16, { baseline: 100 }),
      line("S", 16, {
        baseline: 100,
        box: { x: 110, y: 84, width: 9, height: 16 } as Line["box"],
      }),
    ];
    expect(printedTitle([page(...lines, ...prose)], 10)).toBeUndefined();
  });
});

describe("the PDF's title against the pages (W-1990)", () => {
  const printed = printedOn([page(line("Boats of the Northern Coast", 20), ...prose)]);

  it("refuses names of jobs and of parts", () => {
    for (const t of ["ABC-260116 1..28", "XY26-11001.fm", "cover.cdr", "Annual 13:Layout 1"])
      expect(usableTitle(t), t).toBeUndefined();
    for (const t of ["Contents", "References", "Artigo de Revisão"])
      expect(usableTitle(t), t).toBeUndefined();
    expect(usableTitle("Contents of a Broken Heart")).toBe("Contents of a Broken Heart");
  });

  it("gives way to the printed title when the pages do not print it", () => {
    expect(isPrintedTitle("Boats of the northern coast: a history", printed)).toBe(true);
    expect(isPrintedTitle("Green and Blue Modern Annual Report", printed)).toBe(false);
    const title = (t: string, detected?: string) =>
      resolveMetadata({}, { title: t, xmp: {} }, hash, { title: detected, printed }).metadata.title;
    expect(title("Green Modern Report", "Boats of the Northern Coast")).toBe(
      "Boats of the Northern Coast",
    );
    // Nothing better: the PDF's stays.
    expect(title("Green Modern Report")).toBe("Green Modern Report");
  });

  it("gives no proof on pages without text, or in scripts without spaces", () => {
    expect(isPrintedTitle("Anything at All", printedOn([page()]))).toBe(true);
    expect(isPrintedTitle("港の静かな朝", printed)).toBe(true);
    expect(isPrintedTitle("Тихая гавань утром", printed)).toBe(true);
  });
});

describe("fields as they were meant (W-1990, W-1991)", () => {
  it("reads escapes and mis-stored letters, and a doubled value once", () => {
    expect(repairField("HgCl&#x2084; &amp; water")).toBe("HgCl₄ & water");
    expect(repairField("FrÃ©dÃ©ric")).toBe("Frédéric");
    expect(repairField("Camp#x000E9; dric")).toBe("Cédric");
    expect(repairField("A long titleA long title")).toBe("A long title");
    expect(repairField("Bora Bora")).toBe("Bora Bora");
    expect(repairField("Ã la carte — née")).toBe("Ã la carte — née");
  });
});

describe("authors (W-1991)", () => {
  const printed = printedOn([
    page(
      line("Ann Writer1, Ben Poet2 and Carla Smith"),
      line("Gabriel José García Pérez"),
      ...prose,
    ),
  ]);

  it("names each person once and parts comma lists of people", () => {
    expect(authorNames(["Ann Writer", "Ben Poet", "Ann Writer"], printed)).toEqual([
      "Ann Writer",
      "Ben Poet",
    ]);
    expect(authorNames(["Ann Writer, Ben Poet, Carla Smith"], printed)).toEqual([
      "Ann Writer",
      "Ben Poet",
      "Carla Smith",
    ]);
    expect(authorNames(["Ann Writer, Ben Poet"], printed)).toEqual(["Ann Writer", "Ben Poet"]);
  });

  it("keeps a name written family name first, and an organisation's, whole", () => {
    expect(authorNames(["García Pérez, Gabriel José"], printed)).toEqual([
      "García Pérez, Gabriel José",
    ]);
    expect(authorNames(["Ministry of Boats, Harbour Department"])).toEqual([
      "Ministry of Boats, Harbour Department",
    ]);
  });

  it("keeps a public body's name whole and looks further in for a person's", () => {
    expect(authorNames(["Department for Boats and Harbours"], printed)).toEqual([
      "Department for Boats and Harbours",
    ]);
    const scanned = printedOn([
      page(...prose),
      page(),
      page(),
      page(),
      page(),
      page(line("By Walter Elsewhere")),
    ]);
    expect(authorNames(["Walter Elsewhere"], scanned)).toEqual(["Walter Elsewhere"]);
  });

  it("finds a name printed with accents, and a body by its initials", () => {
    const front = [line("José Esteban Hernández"), line("Scientific Council for Old Boats")];
    const pages = printedOn([page(...prose, ...front)], "10.1234/abc");
    expect(authorNames(["Jose"], pages)).toEqual(["Jose"]);
    expect(authorNames(["scob"], pages)).toEqual(["scob"]);
    expect(authorNames(["xyzq"], pages)).toEqual([]);
    expect(repairField("(In\\352s)")).toBe("Inês");
  });

  it("parts two copies of the field run together", () => {
    expect(authorNames(["Carla SmithAnn Writer", "Ann Writer"], printed)).toEqual([
      "Carla Smith",
      "Ann Writer",
    ]);
  });

  it("drops placeholders, sentences and names the pages do not print", () => {
    expect(authorNames(["Firstname Lastname", "Windows User"])).toEqual([]);
    expect(
      authorNames(["The findings in this report are those of the authors alone"], printed),
    ).toEqual([]);
    expect(authorNames(["Compaq"], printed)).toEqual([]);
    // A paper or a thesis names its authors; other pages may name nobody ("these" is no thesis).
    const paper = printedOn([page(...prose)], "10.1234/abc");
    const thesis = printedOn([page(...prose, line("A Thesis Submitted for the Degree of PhD"))]);
    expect(authorNames(["Walter Elsewhere"], paper)).toEqual([]);
    expect(authorNames(["Walter Elsewhere"], thesis)).toEqual([]);
    const report = printedOn([page(...prose, line("These boats"))]);
    expect(authorNames(["Walter Elsewhere"], report)).toEqual(["Walter Elsewhere"]);
    expect(authorNames(["Maria Fuentes de Oro"], report)).toEqual(["Maria Fuentes de Oro"]);
    expect(authorNames(["maria di oro"], report)).toEqual([]);
    // Scans behind a page of text, or no text to check by: a full name stays.
    const scans = printedOn([page(...prose), page(), page()]);
    expect(authorNames(["Walter Elsewhere"], scans)).toEqual(["Walter Elsewhere"]);
    expect(authorNames(["Walter Elsewhere"], printedOn([page()]))).toEqual(["Walter Elsewhere"]);
  });
});

describe("language and identifiers (W-1992)", () => {
  const language = (tag: string, detected?: string) =>
    resolveMetadata({}, { language: tag, xmp: {} }, hash, { language: detected }).metadata.language;

  it("writes language tags in their standard form", () => {
    expect(language("EN")).toBe("en");
    expect(language("iw", "he")).toBe("he");
    expect(language("en_us")).toBe("en-US");
    expect(language("English", "en")).toBe("en");
  });

  const pdf = (xmp: Record<string, string> = {}): PdfMetadata => ({ xmp });

  it("takes the document's own DOI, never one of its references", () => {
    const own = line("https://doi.org/10.1234/boats.2026.17", 7, { furniture: "footer" as never });
    const cited = line("2. Writer A. Boats. doi:10.9999/other.1");
    expect(ownDoi(pdf({ "prism:doi": "10.1234/abc" }), undefined, new Set())).toBe("10.1234/abc");
    expect(ownDoi(pdf(), page(own, cited), new Set([cited]))).toBe("10.1234/boats.2026.17");
    // Two different ones: no telling which.
    expect(ownDoi(pdf(), page(own, cited), new Set())).toBeUndefined();
    for (const d of ["10.1234/abc.xxxx", "10.1145/nnnnnnn.nnnnnnn", "10.1234/2527-2179."])
      expect(ownDoi(pdf({ "prism:doi": d }), page(line(d)), new Set()), d).toBeUndefined();
  });

  it("knows the lines of the reference list, up to the next heading of its level", () => {
    const entry = line("Writer A. Boats. ISBN 978-0-00-000000-2");
    const after = line("ISBN 978-0-00-000001-9");
    const text = (t: string) => [{ kind: "text", text: t }];
    const blocks = [
      { kind: "heading", level: 1, content: text("References") },
      { kind: "paragraph", content: text(entry.text), lines: [entry] },
      { kind: "heading", level: 1, content: text("About this book") },
      { kind: "paragraph", content: text(after.text), lines: [after] },
    ] as unknown as Block[];
    const found = referenceLines(blocks);
    expect(found.has(entry)).toBe(true);
    expect(found.has(after)).toBe(false);
  });

  it("leaves the ISBN of a catalogue card after the reference list", () => {
    const entry = [line("Writer A. Boats. Harbour Press."), line("ISBN 978-0-00-000000-2")];
    const card = [line("Digital file"), line("ISBN 978-0-00-000001-9")];
    const text = (t: string) => [{ kind: "text", text: t }];
    const blocks = [
      { kind: "heading", level: 1, content: text("References") },
      { kind: "paragraph", content: text("Writer A. Boats."), lines: entry },
      { kind: "verse", rows: card.map((l) => text(l.text)), lines: card },
    ] as unknown as Block[];
    const found = referenceLines(blocks);
    expect(entry.every((l) => found.has(l))).toBe(true);
    expect(found.has(card[1] as Line)).toBe(false);
    // The list's words count only beside such a row; a bare number is no such row.
    const bare = line("9780000000019");
    expect(isbnRows([...entry, ...card], new Set(entry))).toHaveLength(4);
    expect(isbnRows([...entry, bare], new Set(entry))).toEqual([bare.text]);
  });
});
