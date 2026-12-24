// WP-K: the content-lost check (PDF words − EPUB words − drop ledger) and the ledger audit.
import { describe, expect, it } from "vitest";
import {
  checkLost,
  inOrderCount,
  joinSpaced,
  type LedgerDrop,
  splitSpaced,
  tokens,
  wordlike,
} from "./checks.ts";
import { bodyLines, fakeBook, fakePdf } from "./fake.ts";

const drop = (pageIndex: number, text: string, more: Partial<LedgerDrop> = {}): LedgerDrop => ({
  rule: "W-19",
  kind: "running-head",
  pageIndex,
  text,
  size: 10,
  ...more,
});

describe("content-lost", () => {
  const pdf = fakePdf([
    [["The Book Title", 72, 300, 20], ...bodyLines(3, "Some body text")],
    [["The Book Title", 72, 300, 20], ...bodyLines(3, "More body text")],
  ]);
  const body = [0, 1, 2].map((i) => `Some body text ${i}`).join(" ");
  const more = [0, 1, 2].map((i) => `More body text ${i}`).join(" ");

  it("an invisible letter read as one word with a shown one is explained by its drop", () => {
    const glued = fakePdf([[["The nTranstorno study", 72, 300, 10]]]);
    const book = fakeBook({ chapters: ["<p>The Transtorno study</p>"] });
    const white = { rule: "W-1784", kind: "clipped" as const };
    expect(checkLost(book, glued, { drops: [drop(0, "n", white)] }).unexplained).toBe(0);
    // another rule's drop, or a rest the EPUB lacks, explains nothing
    expect(checkLost(book, glued, { drops: [drop(0, "n")] }).unexplained).toBe(1);
    const other = fakeBook({ chapters: ["<p>The Other study</p>"] });
    expect(checkLost(other, glued, { drops: [drop(0, "n", white)] }).unexplained).toBe(1);
  });

  it("a running head the ledger lists is explained; a lost line is not", () => {
    const book = fakeBook({ chapters: [`<p>${body}</p><p>${more}</p>`] });
    const ledger = { drops: [drop(0, "The Book Title"), drop(1, "The Book Title")], bodySize: 10 };
    const r = checkLost(book, pdf, ledger);
    expect(r.unexplained).toBe(0);
    expect(r.explained).toBe(6);
    expect(r.suspicious).toEqual([]);
    const lostLine = fakeBook({ chapters: [`<p>${body}</p><p>More body text 0</p>`] });
    const r2 = checkLost(lostLine, pdf, ledger);
    expect(r2.missing.map((f) => `${f.detail}×${f.count}`)).toEqual(["body×2", "more×2", "text×2"]);
  });

  it("a drop's word explains the two pieces the PDF's text layer cut it into", () => {
    const cut = fakePdf([[["Fouch e and Moreau", 72, 300, 20], ...bodyLines(3, "Some body text")]]);
    const book = fakeBook({ chapters: [`<p>${body}</p>`] });
    const ledger = { drops: [drop(0, "Fouché and Moreau")], bodySize: 10 };
    expect(checkLost(book, cut, ledger).unexplained).toBe(0);
  });

  it("a dropped head the two readers cut into words differently is explained", () => {
    // Small capitals read as pieces by the check, and as two drops by the converter.
    const heads = fakePdf([
      [["Le Re GARD É T RAN GER", 72, 300, 30], ...bodyLines(3, "Some body text")],
      [["FACULTAD DE CIENCIAS EXACTAS", 72, 300, 30], ...bodyLines(3, "More body text")],
    ]);
    const book = fakeBook({ chapters: [`<p>${body}</p><p>${more}</p>`] });
    const ledger = {
      drops: [drop(0, "LE REGARD ÉTRANGER"), drop(1, "FACULTAD DE CIENCIAS E"), drop(1, "XACTAS")],
      bodySize: 10,
    };
    expect(checkLost(book, heads, ledger).unexplained).toBe(0);
    // A body line the drops do not hold is still lost.
    const lostLine = fakeBook({ chapters: [`<p>${body}</p>`] });
    expect(checkLost(lostLine, heads, ledger).unexplained).toBeGreaterThan(0);
  });

  it("a long word the PDF prints with no spaces is found in the spaced EPUB", () => {
    const glued = fakePdf([[["TheResultsandEffects Achieved", 72, 300, 100]]]);
    const book = fakeBook({ chapters: ["<p>The Results and Effects Achieved</p>"] });
    expect(checkLost(book, glued, { drops: [] }).unexplained).toBe(0);
    const gone = fakeBook({ chapters: ["<p>Achieved</p>"] });
    expect(checkLost(gone, glued, { drops: [] }).unexplained).toBe(1);
  });

  it("without the ledger the furniture is unexplained", () => {
    const book = fakeBook({ chapters: [`<p>${body}</p><p>${more}</p>`] });
    expect(checkLost(book, pdf, { drops: [] }).unexplained).toBe(6);
  });

  it("letter-spaced words compare as words", () => {
    expect(joinSpaced(tokens("C H A P T E R One a b"))).toEqual(["chapter", "one", "a", "b"]);
    const vocab = new Set(["chapter", "ii"]);
    expect(joinSpaced(tokens("C H A P T E R I I"), vocab)).toEqual(["chapter", "ii"]);
    expect(splitSpaced("together", new Set(["to"]))).toEqual(["together"]);
    // Kerned pairs inside the run; a real two-letter word after it stays a word.
    const words = new Set(["comparisons", "introduction", "of"]);
    expect(joinSpaced(tokens("C o m pa r i s o n s of"), words)).toEqual(["comparisons", "of"]);
    expect(joinSpaced(tokens("I n t ro d u c t i o n"), words)).toEqual(["introduction"]);
    // A formula's letters and pairs are no word the other side has: as before.
    expect(joinSpaced(tokens("l a b ij k"), words)).toEqual(["lab", "ij", "k"]);
    expect(joinSpaced(tokens("a to be in"))).toEqual(["a", "to", "be", "in"]);
    const spaced = fakePdf([[["C H A P T E R I I", 72, 300, 100], ...bodyLines(2)]]);
    const book = fakeBook({
      chapters: [
        `<h1>Chapter II</h1><p>Lorem ipsum dolor sit amet consectetur 0 Lorem ipsum dolor sit amet consectetur 1</p>`,
      ],
    });
    expect(checkLost(book, spaced, { drops: [] }).unexplained).toBe(0);
  });

  it("words run together, or a Hebrew final letter apart, are found, not lost", () => {
    const glued = fakePdf([
      [
        ["the book title", 72, 300, 100],
        ["הספר ם טוב", 72, 300, 120],
      ],
    ]);
    const book = fakeBook({ chapters: ["<p>thebook title</p><p>הספרם טוב</p>"] });
    expect(checkLost(book, glued, { drops: [] }).unexplained).toBe(0);
    // A Hebrew word in drawing order is its EPUB word reversed; a tatweel is no letter.
    const drawn = fakePdf([
      [
        ["ךל שלום", 72, 300, 100],
        ["كـــتاب", 72, 300, 120],
      ],
    ]);
    const kept = fakeBook({ chapters: ["<p>לך שלום</p><p>كتاب</p>"] });
    expect(checkLost(kept, drawn, { drops: [] }).unexplained).toBe(0);
    // A compound broken at a line-end hyphen, kept hyphenated in the EPUB.
    const broken = fakePdf([
      [
        ["at tea-", 72, 300, 100],
        ["time today", 72, 300, 112],
      ],
    ]);
    expect(
      checkLost(fakeBook({ chapters: ["<p>at tea-time today</p>"] }), broken, { drops: [] })
        .unexplained,
    ).toBe(0);
    // Lone letters and numbers (maths variables, subscripts) are not counted; words are.
    const lone = fakePdf([[["x 2 t is lost", 72, 300, 100]]]);
    const r = checkLost(fakeBook({ chapters: ["<p>t</p>"] }), lone, { drops: [] });
    expect([r.unexplained, r.pdfWords]).toEqual([2, 2]);
  });

  it("a drop explains the run-together pieces of a line the PDF lost its spaces in", () => {
    const glued = fakePdf([
      [["Chapter 2.Womeninthelab ourmarket", 72, 300, 20], ...bodyLines(3, "Some body text")],
    ]);
    const book = fakeBook({ chapters: [`<p>${body}</p>`] });
    const ledger = { drops: [drop(0, "Chapter 2. Women in the labour market")], bodySize: 10 };
    expect(checkLost(book, glued, ledger).unexplained).toBe(0);
    expect(checkLost(book, glued, { drops: [] }).unexplained).toBe(3);
  });

  it("tells word-like tokens from symbol runs and table marks", () => {
    expect(["sentation", "rhythm", "économie", "λόγος", "слово", "日本"].map(wordlike)).toEqual([
      true,
      true,
      true,
      true,
      true,
      true,
    ]);
    expect(["φφ", "εε", "ooo", "xxx", "αiγtεit", "dhφ", "pkg"].map(wordlike)).toEqual([
      false,
      false,
      false,
      false,
      false,
      false,
      false,
    ]);
  });

  it("a compound counts as found only where the PDF breaks it at a line-end hyphen", () => {
    // "nowhere" lost, with "no" and "where" elsewhere in the book: still lost.
    const pdf = fakePdf([
      [
        ["it was nowhere near", 72, 300, 100],
        ["no one knew where", 72, 300, 112],
      ],
    ]);
    const book = fakeBook({ chapters: ["<p>it was near</p><p>no one knew where</p>"] });
    const r = checkLost(book, pdf, { drops: [] });
    expect(r.missing.map((m) => m.detail)).toEqual(["nowhere"]);
    // Broken "no-" over "where" in the PDF and kept as "no-where": found.
    const broken = fakePdf([
      [
        ["it was no-", 72, 300, 100],
        ["where near", 72, 300, 112],
      ],
    ]);
    const kept = fakeBook({ chapters: ["<p>it was no-where near</p>"] });
    expect(checkLost(kept, broken, { drops: [] }).unexplained).toBe(0);
  });

  it("maths letters split differently on the two sides are found; a lost word is not", () => {
    const pdf = fakePdf([[["so ln b = a b c + x y z holds", 72, 300, 100]]]);
    const book = fakeBook({ chapters: ["<p>so lnb = abc + xyz holds</p>"] });
    expect(checkLost(book, pdf, { drops: [] }).unexplained).toBe(0);
    const joined = fakePdf([[["so lnb = abc + xyz holds", 72, 300, 100]]]);
    const apart = fakeBook({ chapters: ["<p>so ln b = a b c + x y z holds</p>"] });
    expect(checkLost(apart, joined, { drops: [] }).unexplained).toBe(0);
    // The words after the formula are still lost.
    const more = fakePdf([[["so lnb = abc + xyz where the kernel holds", 72, 300, 100]]]);
    const r = checkLost(apart, more, { drops: [] });
    expect(r.missing.map((m) => m.detail).sort()).toEqual(["kernel", "the", "where"]);
    // Not in a prose line: "ab" lost from a line with no maths sign stays lost.
    const prose = fakePdf([[["the ab line of plain words here", 72, 300, 100]]]);
    const r2 = checkLost(fakeBook({ chapters: ["<p>the line of plain words here</p>"] }), prose, {
      drops: [],
    });
    expect(r2.unexplained).toBe(1);
  });

  it("a drop with a PDF line's letters in another order explains that line", () => {
    const tab = "Chapter 2.Womeninthelab ourmarket:trends,gapsandoutcomes";
    const pdf = fakePdf([[[tab, 20, 30, 300], ...bodyLines(3, "Some body text")]]);
    const book = fakeBook({
      chapters: [`<p>${[0, 1, 2].map((i) => `Some body text ${i}`).join(" ")}</p>`],
    });
    // Read in another order, with two letters lost to an overprint.
    const scrambled = [...tab].reverse().join("").replace("s", "").replace("o", "");
    const ledger = {
      drops: [drop(0, scrambled, { rule: "W-05", kind: "artifact" })],
      bodySize: 10,
    };
    expect(checkLost(book, pdf, ledger).unexplained).toBe(0);
    expect(checkLost(book, pdf, { drops: [] }).unexplained).toBeGreaterThan(0);
  });

  it("CJK compares character by character", () => {
    const zh = fakePdf([[["呐喊鲁迅", 72, 300, 100]], [["狂人日记", 72, 300, 100]]]);
    const book = fakeBook({ chapters: ["<p>狂人日记</p>"] });
    const r = checkLost(book, zh, { drops: [] });
    expect(r.unexplained).toBe(4);
  });
});

describe("drop ledger audit", () => {
  const pdf = fakePdf([
    [
      ["A Title Of Some Length", 72, 400, 200],
      ["By An Author", 72, 300, 240],
    ],
    bodyLines(30),
    [
      ["Journal of Things", 72, 300, 20],
      ["A footer printed once only here", 72, 400, 780],
      ...bodyLines(3),
    ],
  ]);
  const text = (n: number) =>
    Array.from({ length: n }, (_, i) => `Lorem ipsum dolor sit amet consectetur ${i}`).join(" ");
  const book = fakeBook({ chapters: [`<p>${text(30)} ${text(3)}</p>`] });

  it("flags a whole page dropped, body text on page 1, furniture printed once", () => {
    const r = checkLost(book, pdf, {
      bodySize: 10,
      drops: [
        drop(0, "A Title Of Some Length\nBy An Author", {
          rule: "W-82",
          kind: "cover",
          wholePage: true,
        }),
        drop(2, "Journal of Things"),
        drop(2, "A footer printed once only here"),
      ],
    });
    expect(r.unexplained).toBe(0);
    const whys = r.suspicious.map((s) => `${s.where}: ${s.detail.split(":")[0]}`);
    expect(whys).toEqual([
      "page 3 W-19 running-head: furniture printed on one page only",
      "page 3 W-19 running-head: furniture printed on one page only",
      "page 1 W-82 cover: body-size text on page 1 or 2",
    ]);
  });

  it("a line at the page's edge is furniture by its place, even printed once", () => {
    const r = checkLost(book, pdf, {
      bodySize: 10,
      drops: [
        drop(2, "Journal of Things", { edge: true }),
        drop(2, "A footer printed once only here", { edge: true }),
      ],
    });
    expect(r.suspicious).toEqual([]);
  });

  it("a head beside a sequenced folio is furniture by its pattern, printed once (W-311)", () => {
    const r = checkLost(book, pdf, {
      bodySize: 10,
      drops: [
        drop(2, "Journal of Things", { rule: "W-311" }),
        drop(2, "A footer printed once only here", { rule: "W-311" }),
      ],
    });
    expect(r.suspicious).toEqual([]);
  });

  it("text kept in the cover picture is not suspicious", () => {
    const r = checkLost(book, pdf, {
      bodySize: 10,
      drops: [
        drop(0, "A Title Of Some Length\nBy An Author", {
          rule: "W-82",
          kind: "cover-picture",
          wholePage: true,
        }),
      ],
    });
    expect(r.suspicious).toEqual([]);
  });

  it("a long single drop is suspicious", () => {
    const r = checkLost(fakeBook({ chapters: [`<p>${text(3)}</p>`] }), pdf, {
      bodySize: 10,
      drops: [
        drop(
          1,
          bodyLines(30)
            .map((l) => l[0])
            .join("\n"),
          { rule: "W-05", kind: "artifact" },
        ),
      ],
    });
    expect(r.suspicious[0]?.detail).toMatch(/^one drop of \d+ words/);
  });

  it("a drop of text painted in the paper's colour is not suspicious", () => {
    const lines = bodyLines(30)
      .map((l) => l[0])
      .join("\n");
    const r = checkLost(fakeBook({ chapters: [`<p>${text(3)}</p>`] }), pdf, {
      bodySize: 10,
      drops: [drop(1, lines, { rule: "W-1784", kind: "clipped" })],
    });
    expect(r.suspicious).toEqual([]);
  });
});

describe("W-301: a hidden copy explains only text the EPUB keeps", () => {
  const caption = "Joint density of the scaled model";
  const hidden = (pageIndex: number, text: string): LedgerDrop => ({
    rule: "W-133",
    kind: "clipped",
    pageIndex,
    text,
    size: 10,
  });
  // The shown caption and its hidden copy a point under it (the check reads them as one).
  const pdf = fakePdf([
    [...bodyLines(3, "Some body text"), [caption, 72, 300, 300], [caption, 72, 300, 301]],
  ]);
  const body = [0, 1, 2].map((i) => `Some body text ${i}`).join(" ");
  const ledger = { drops: [hidden(0, caption)], bodySize: 10 };

  it("the shown copy kept: nothing is lost", () => {
    const book = fakeBook({ chapters: [`<p>${body}</p><p>${caption}</p>`] });
    expect(checkLost(book, pdf, ledger).unexplained).toBe(0);
  });

  it("the shown copy lost: its hidden twin does not explain it", () => {
    const book = fakeBook({ chapters: [`<p>${body}</p>`] });
    const r = checkLost(book, pdf, ledger);
    expect(r.missing.map((f) => f.detail)).toEqual(
      expect.arrayContaining(["joint", "density", "scaled", "model"]),
    );
  });

  it("hidden text with no shown copy is still explained", () => {
    const alone = fakePdf([[...bodyLines(3, "Some body text"), [caption, 72, 300, 300]]]);
    const book = fakeBook({ chapters: [`<p>${body}</p>`] });
    expect(checkLost(book, alone, ledger).unexplained).toBe(0);
  });

  it("a front-page hidden copy whose shown copy is kept is not suspicious", () => {
    const text = "the receptor binds the hormone in the cell";
    const two = fakePdf([
      bodyLines(3, "Some body text"),
      [...bodyLines(3, "More body text"), [text, 72, 400, 300], [text, 72, 400, 301]],
    ]);
    const more = [0, 1, 2].map((i) => `More body text ${i}`).join(" ");
    const led = { drops: [hidden(1, text)], bodySize: 10 };
    const kept = fakeBook({
      chapters: [
        `<p>${body}</p><span epub:type="pagebreak" id="page-2"/><p>${more}</p><p>The receptor binds the hor-mone in the cell.</p>`,
      ],
    });
    expect(checkLost(kept, two, led).suspicious).toEqual([]);
    // Hidden text the page never shows, dropped from page 2: the audit still asks about it.
    const once = fakePdf([
      bodyLines(3, "Some body text"),
      [...bodyLines(3, "More body text"), [text, 72, 400, 300]],
    ]);
    const lacking = fakeBook({ chapters: [`<p>${body}</p><p>${more}</p>`] });
    expect(checkLost(lacking, once, led).suspicious[0]?.detail).toMatch(/^body-size text/);
  });

  it("inOrderCount allows a few words between and a word joined on one side", () => {
    expect(inOrderCount(["dnabinding", "domain"], ["dna", "binding", "the", "domain"])).toBe(1);
    expect(inOrderCount(["dna", "binding", "domain"], ["dnabinding", "domain"])).toBe(1);
    expect(
      inOrderCount(["joint", "density"], ["joint", "fw", "density", "joint", "density"], 2),
    ).toBe(2);
    expect(inOrderCount(["joint", "density"], ["joint", "a", "b", "c", "density"])).toBe(0);
  });
});
