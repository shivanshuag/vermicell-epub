// WP-BI: lines that begin a new item stay apart. W-1103 (changed: verse that ends its lines on
// clauses), W-38 (changed: set-in blocks), W-115 (changed: entries that open with a number),
// W-1142 (changed: author rows under a contents entry, one a line).
import { describe, expect, it } from "vitest";
import { type LineOpts, line, para, stats as streamStats } from "../../test/stream.ts";
import { type LineSpec, line as sline, stats as synthStats } from "../../test/synthetic-lines.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import type { Block, ContentsBlock, Line, PageZones, ParagraphBlock, Region } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { joinPages } from "./s12-joins.ts";
import { type ContentsRow, linkContents } from "./s16-contents.ts";
import { markReferences } from "./s16-references.ts";

// ---------------------------------------------------------------------------------------------
// W-1142 (changed in WP-BI, S16)

const row = (text: string, x: number, y: number, number?: string, opts: LineOpts = {}) => {
  const l = line(text, x, y, { page: 4, size: 10, ...opts });
  return { pageIndex: 4, text, number, entry: !!number, box: l.box, lines: [l], links: [] };
};
const html = (rows: ContentsRow[]) => {
  const block = linkContents({ pages: [4], title: "Contents", rows }, []).block as ContentsBlock;
  return renderBlocks([block], { images: {}, language: "en" });
};

describe("W-1142 (changed) rows kept under a contents entry", () => {
  it("sets each author and affiliation on a line of its own (should fire)", () => {
    const out = html([
      row("Social economy and higher education in the region", 71, 100, "13"),
      row("Ana Pérez Gómez", 71, 113, undefined, { size: 9 }),
      row("Universidad del Valle", 71, 124, undefined, { size: 9, italic: true }),
      row("Juan Ruiz", 71, 135, undefined, { size: 9 }),
      row("Concluding notes", 71, 160, "30"),
    ]);
    expect(out).toContain("Ana Pérez Gómez <br/>Universidad del Valle <br/>Juan Ruiz");
  });

  it("keeps a subtitle's turnover on its line (should not fire)", () => {
    const out = html([
      row("Memory and its places", 71, 100, "13"),
      // the first row runs to the entry's measure: no room for the next row's first word
      row("Archives, monuments and the politics of", 71, 113, undefined, { size: 9, width: 230 }),
      row("Remembrance", 71, 124, undefined, { size: 9 }),
      row("A subtitle that runs on to", 71, 150, "20"),
      row("Concluding notes", 71, 180, "30"),
    ]);
    expect(out).toContain("Archives, monuments and the politics of Remembrance");
  });

  it("joins a row that opens in lower case (should not fire)", () => {
    const out = html([
      row("Memory and its places in the twentieth century", 71, 100, "13"),
      row("Archives and monuments", 71, 113, undefined, { size: 9 }),
      row("in the city", 71, 124, undefined, { size: 9 }),
      row("Concluding notes", 71, 150, "30"),
    ]);
    expect(out).toContain("Archives and monuments in the city");
  });
});

// ---------------------------------------------------------------------------------------------
// W-1103 and W-38 (changed in WP-BI, S9)

const regionOf = (ls: Line[]): Region => {
  const x = Math.min(...ls.map((l) => l.box.x));
  const y = Math.min(...ls.map((l) => l.box.y));
  const r = Math.max(...ls.map((l) => l.box.x + l.box.width));
  const b = Math.max(...ls.map((l) => l.box.y + l.box.height));
  return {
    pageIndex: 0,
    kind: "column",
    band: 0,
    column: 0,
    box: { x, y, width: r - x, height: b - y },
    lines: ls,
  };
};
type Row = [string, LineSpec];
const paras = (rows: Row[]) => {
  const ls = rows.map(([c, s], i) => sline(c, { y: 100 + 12 * i, ...s }));
  const zones: PageZones = {
    pageIndex: 0,
    regions: [regionOf(ls)],
    notes: [],
    continuesNote: false,
  };
  return buildParagraphs(zones, synthStats()).map((p) => ({
    kind: p.kind,
    text: p.lines.map((l) => l.text).join(" "),
  }));
};
// The column runs from 50 to 350, set justified.
const bodyRows: Row[] = [
  ["The constitution sets out the rights of every person and how far", { right: 350 }],
  ["the state may limit them; the articles that matter here read:", { right: 330 }],
];

describe("W-1103 (changed) verse that ends its lines on clauses stays verse", () => {
  // Each box is its own region here, as in W-1103's own tests: its widest line is the measure.
  it("keeps a stanza that ends lines on clauses more than in a word as verse (should fire)", () => {
    const stanza: Row[] = [
      ["the sea was calm and silver in the night,", {}],
      ["and every star had fallen in its", {}],
      ["while we were sleeping on the shore,", {}],
      ["and dreaming of the land beyond.", {}],
    ];
    expect(paras(stanza).map((p) => p.kind)).toEqual(["verse"]);
  });

  it("counts a web or mail address as one word (should fire)", () => {
    const address: Row[] = [
      ["Faculty of Social Sciences, University of the Valley", {}],
      ["https://orcid.org/0000-0002-1825-0097", {}],
      ["e-mail ana.perez@univalle.example.edu", {}],
    ];
    expect(paras(address).map((p) => p.kind)).toEqual(["verse"]);
  });

  it("still reads a deck that runs on mid-clause as prose (should not fire)", () => {
    const deck: Row[] = [
      ["If found early, the outlook for the disease is good.", { right: 236 }],
      ["A new scanner is meant to speed up the work and", { right: 250 }],
      ["make the diagnosis better in the future.", { right: 200 }],
    ];
    expect(paras(deck).map((p) => p.kind)).not.toContain("verse");
  });
});

describe("W-38 (changed) a line with room in a set-in block ends its paragraph", () => {
  it("cuts an article's title from its first clause (should fire)", () => {
    const out = paras([
      ...bodyRows,
      ["Art. 7 Freedom of speech", { x: 80 }],
      ["1 Everyone has the right to speak and to write freely in public.", { x: 80, right: 345 }],
      ["2 Nobody may be made to say what they do not believe, nor to", { x: 80, right: 345 }],
      ["keep silent about what they do.", { x: 80 }],
    ]);
    expect(out.map((p) => p.text)).toContain("Art. 7 Freedom of speech");
  });

  it("keeps a set-in quotation wrapped to its own measure whole (should not fire)", () => {
    const out = paras([
      ...bodyRows,
      ["He told the crowd that the works would go on until the", { x: 80, right: 300 }],
      ["Minister came back to the town and said what he would do", { x: 80, right: 300 }],
      ["for them.", { x: 80 }],
    ]);
    expect(out.some((p) => p.text.startsWith("He told") && p.text.endsWith("for them."))).toBe(
      true,
    );
  });
});

// ---------------------------------------------------------------------------------------------
// W-115 (changed in WP-BI, S16)

const ref = (id: string, text: string, x: number, y: number): ParagraphBlock => {
  const l = sline(text, { x, y }, 5);
  return {
    kind: "paragraph",
    id,
    pageIndex: 5,
    content: [{ kind: "text", text }],
    lines: [l],
    box: l.box,
  };
};
const refHeading: Block = {
  kind: "heading",
  id: "h",
  pageIndex: 5,
  level: 1,
  navLabel: "References",
  source: "style",
  chapterStart: false,
  content: [{ kind: "text", text: "References" }],
};
const refTexts = (blocks: Block[]) =>
  markReferences([refHeading, ...blocks], 10)
    .blocks.filter((b) => b.kind === "paragraph" && b.className === "reference")
    .map((b) => ("content" in b ? b.content.map((i) => ("text" in i ? i.text : "")).join("") : ""));
const authors = [
  ref("r1", "Adams, J. (2001). Archives of the north. Exeter: Kingsgate.", 50, 100),
  ref("r2", "Baker, K. (2004). Shelf marks. London: Arbor.", 50, 112),
  ref("r3", "Cole, M. (2010). Rows of things. Paris: Plume.", 50, 124),
];

describe("W-115 (changed) entries that open with a number", () => {
  it("keeps shelf-mark entries at the entry's left apart (should fire)", () => {
    const out = refTexts([
      ...authors,
      ref("r4", "4’633 Adoption files (1863–1997)", 50, 136),
      ref("r5", "9’71 Guardianship records of the towns (1962–2012)", 50, 148),
    ]);
    expect(out).toContain("4’633 Adoption files (1863–1997)");
    expect(out).toContain("9’71 Guardianship records of the towns (1962–2012)");
  });

  it("joins a date at the hanging indent after a line that stopped in a word (should fire)", () => {
    const out = refTexts([
      ...authors,
      ref("r4", "Convention on the protection of children, in force since the", 50, 136),
      ref("r5", "1. 1. 2003, Official Collection 2003 415.", 75, 148),
    ]);
    expect(out).toContain(
      "Convention on the protection of children, in force since the 1. 1. 2003, Official Collection 2003 415.",
    );
  });

  it("still joins a number after an entry that runs on with a comma (should not fire)", () => {
    const out = refTexts([
      ...authors,
      ref("r4", "Dunn, P. (2012). Lists in the archive. Journal of Records,", 50, 136),
      ref("r5", "12(3), 45–67.", 50, 148),
    ]);
    expect(out).toContain(
      "Dunn, P. (2012). Lists in the archive. Journal of Records, 12(3), 45–67.",
    );
  });

  it("still joins a year that dates the entry above (should not fire)", () => {
    const out = refTexts([
      ...authors,
      ref("r4", "Dunn, Peter and Kate Evans.", 50, 136),
      ref("r5", "2012. Lists in the archive. Journal of Records 12, 45–67.", 50, 148),
    ]);
    expect(out).toContain(
      "Dunn, Peter and Kate Evans. 2012. Lists in the archive. Journal of Records 12, 45–67.",
    );
  });

  it("keeps numbered entries apart (should not fire)", () => {
    const out = refTexts([
      ref("n1", "1. Adams J. Archives of the north. Exeter: Kingsgate; 2001.", 50, 100),
      ref("n2", "2. Baker K. Shelf marks. London: Arbor; 2004.", 50, 112),
      ref("n3", "3. Cole M. Rows of things. Paris: Plume; 2010.", 50, 124),
    ]);
    expect(out).toHaveLength(3);
  });
});

describe("W-115 (changed) entries numbered with a bare number", () => {
  it("starts the next entry at its number, over a turn and after any ending (should fire)", () => {
    const out = refTexts([
      ref("n1", "52 Cody D Murray. On the hardness of things. In Proc. FOCS, 2017", 50, 100),
      ref("n2", "53 Rahul Ilango. Lower bounds for circuits – Archive", 320, 100),
      ref("n3", "54 Hanlin Ren. A note on proofs. Report 12, 2020.", 320, 112),
    ]);
    expect(out).toHaveLength(3);
  });

  it("joins a number that is not the next one (should not fire)", () => {
    const out = refTexts([
      ref("n1", "52 Cody D Murray. On the hardness of things. Journal of", 50, 100),
      ref("n2", "12 Problems in Complexity, 2017.", 320, 100),
    ]);
    expect(out).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------
// W-47 (changed in WP-BI, S12)

const FULL = "a line of words that runs all the way across the measure of text";
const endingPage = (page: number, last: string, lastWidth: number) => {
  const lines: Line[] = [line(FULL, 65, 60, { page, width: 285 })];
  for (let y = 72; y < 528; y += 12) lines.push(line(FULL, 50, y, { page, width: 300 }));
  lines.push(line(last, 50, 528, { page, width: lastWidth }));
  return para(lines, { indented: true });
};
const startingPage = (page: number, first: string) =>
  para([line(first, 50, 60, { page, width: 300 }), line(FULL, 50, 72, { page, width: 300 })]);
const joined = (a: ParagraphBlock, b: ParagraphBlock) =>
  joinPages({
    pages: [a, b].map((p, index) => ({ index, label: String(index + 1), blocks: [p] })),
    stats: streamStats(),
    targets: [],
  }).blocks.length === 1;

describe("W-47 (changed) a numbered item after a short last line starts anew", () => {
  it("keeps a numbered paragraph apart after a line with room (should fire)", () => {
    expect(
      joined(
        endingPage(0, "as the officers told us (paragraph 4.12)", 200),
        startingPage(1, "4.13 Witness evidence did identify a risk with home visits."),
      ),
    ).toBe(false);
  });

  it("keeps the next entry of a numbered list apart after a full line (should fire)", () => {
    const entries = (next: string) => {
      const p = endingPage(0, "https://www.example.org/plans-for-the-harbour-27-03-2025/", 300);
      p.content.unshift({ kind: "text", text: "14 Harbour News. (2025). " });
      return joined(p, startingPage(1, next));
    };
    expect(entries("15 Marsh, H. (2024). The ferry group and the towns it serves.")).toBe(false);
    expect(entries("2025 Marsh wrote that the ferry group served the towns.")).toBe(true);
  });

  it("still joins a number after a full line (should not fire)", () => {
    expect(
      joined(
        endingPage(0, "and the first report on the matter was published in", 300),
        startingPage(1, "2019 Smith wrote that the risk had not been measured."),
      ),
    ).toBe(true);
  });
});
