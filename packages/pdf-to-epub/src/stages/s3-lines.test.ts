import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { makePdf, readPages, textWidth } from "../../test/pdf.ts";
import type { ItemsPage, RawItem } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";

const lines = (items: RawItem[]) => buildLines(cleanRuns(itemsPage(items)), 0);

async function pdfLines(texts: Parameters<typeof makePdf>[0][number]["texts"]) {
  const [page] = await readPages(await makePdf([{ texts }]));
  return buildLines(cleanRuns(page as ItemsPage), 0);
}

describe("S3 lines (W-11)", () => {
  it("groups words drawn separately into lines sorted by position", async () => {
    const w = await textWidth("Second ", 11);
    const got = await pdfLines([
      { text: "line", x: 50 + w, y: 130 },
      { text: "First line here", x: 50, y: 100 },
      { text: "Second ", x: 50, y: 130 },
    ]);
    expect(got.map((l) => l.text)).toEqual(["First line here", "Second line"]);
  });

  it("puts a word drawn as single letters back together", async () => {
    const letters = [..."word"];
    let x = 50;
    const texts = [];
    for (const ch of letters) {
      texts.push({ text: ch, x, y: 100 });
      x += await textWidth(ch, 11);
    }
    texts.push({ text: "next", x: x + 3, y: 100 });
    expect((await pdfLines(texts)).map((l) => l.text)).toEqual(["word next"]);
  });

  it("keeps a superscript at the start of a line on that line", async () => {
    const got = await pdfLines([
      { text: "12", x: 50, y: 96, size: 7 },
      { text: "The note text follows here.", x: 58, y: 100 },
      { text: "A second line of text.", x: 50, y: 114 },
    ]);
    expect(got.map((l) => l.text)).toEqual([
      "12The note text follows here.",
      "A second line of text.",
    ]);
    expect(got[0]?.runs[0]).toMatchObject({ text: "12", script: "sup" });
  });

  it("W-2290: a column's title under a caption is no script of the caption", () => {
    const body = [0, 1, 2, 3].map((k) =>
      item("Text of the page in its own size, longer than the caption is", 50, 100 + 12 * k),
    );
    const size = (n: number) => n * (body[0]?.size ?? 10);
    const got = (at: number, small: number) =>
      lines([
        ...body,
        item("Table 1 Effects by theme", 50, 338, { size: size(0.85), width: 200 }),
        // a maths font's box is far taller than its type
        item("B±SE", 150, at, { size: size(small), width: 20, y: at - 21, height: 34 }),
      ]).map((l) => l.text);
    expect(got(338 + size(0.95), 0.8).slice(-2)).toEqual(["Table 1 Effects by theme", "B±SE"]);
    // a real script is smaller and nearer
    expect(got(338 + size(0.2), 0.55)).toHaveLength(5);
  });

  it("W-2290: the halves of a row stand level when only rounding parts their baselines", () => {
    const small = { size: 6 };
    const got = lines([
      item("which sees the matched load", 50, 100.4, { width: 120 }),
      item("P", 230, 100.3, { width: 6 }),
      item("load", 236, 102.1, { width: 10, ...small }),
      item("R", 246, 100.3, { width: 6 }),
      item("L,opt", 252, 102.1, { width: 12, ...small }),
    ]);
    expect(got.map((l) => l.text)).toEqual(["which sees the matched load", "PloadRL,opt"]);
    expect(got[1]?.baseline).toBe(got[0]?.baseline);
  });

  it("W-2063: a label over a title in huge type is a line of its own", () => {
    const over = (x: number, y: number) =>
      lines([
        item("PART 1", x, y, { size: 32, width: 90 }),
        // Its font's ascent is taller than the size: the em box reaches the label.
        item("Overview", 29, 517, { size: 106, width: 390, y: 390, height: 140 }),
      ]).map((l) => l.text);
    expect(over(45, 411)).toEqual(["PART 1", "Overview"]);
    // Lower: raised on it.
    expect(over(45, 460)).toHaveLength(1);
  });

  it("W-1860: keeps a long list of note numbers on the line it is raised over", () => {
    const got = lines([
      item("a full line of body text set across the whole column", 50, 100, { width: 380 }),
      item("the last words end.", 50, 112, { width: 120 }),
      item("7,14,29,30,35 ", 170, 108, { size: 6.7, width: 40 }),
      item("The next sentence starts here.", 214, 112, { width: 150 }),
    ]);
    expect(got.map((l) => l.text)).toEqual([
      "a full line of body text set across the whole column",
      "the last words end.7,14,29,30,35 The next sentence starts here.",
    ]);
    expect(got[1]?.runs.find((r) => r.text.startsWith("7,14"))?.script).toBe("sup");
  });

  it("W-1860: the note list never sets the size of a short piece before a wide space", () => {
    const got = lines([
      item("a full line of body text set across the whole column", 50, 100, { width: 380 }),
      item("67.8%)", 50, 112, { width: 29 }),
      item("7,14-16,29,30,35", 79, 108, { size: 6.7, width: 50 }),
      item(".", 129, 112, { width: 3 }),
      item("Among these ten samples", 162, 112, { width: 150 }),
    ]);
    const piece = got.find((l) => l.text.startsWith("67.8%)"));
    expect(piece?.runs.map((r) => r.script)).toEqual([undefined, "sup", undefined]);
  });

  it("W-1860: leaves rows of small digits that are not a mark after a word's end", () => {
    // a table row in small type under a line, starting at the column's edge
    const table = lines([
      item("a full line of body text set across the whole column", 50, 100, { width: 380 }),
      item("12 34 56 78 90 11", 50, 108, { size: 6.7, width: 60 }),
      item("the next line of body text.", 50, 120, { width: 140 }),
    ]);
    expect(table.map((l) => l.text)).toEqual([
      "a full line of body text set across the whole column",
      "12 34 56 78 90 11",
      "the next line of body text.",
    ]);
    // raised over the middle of a word (a numerator's place), not after its end
    const over = lines([
      item("a full line of body text set across the whole column", 50, 100, { width: 380 }),
      item("the last words end.", 50, 112, { width: 120 }),
      item("1,234,567,890", 80, 108, { size: 6.7, width: 40 }),
    ]);
    expect(over.find((l) => l.text.includes("last words"))?.text).toBe("the last words end.");
    // a footnote's own long number at the start of its line, before its words
    const note = lines([
      item("a full line of body text set across the whole column", 50, 100, { width: 380 }),
      item("12,13,14,15,16 ", 50, 108, { size: 6.7, width: 40 }),
      item("The note's own text follows.", 92, 112, { width: 150 }),
    ]);
    expect(note.find((l) => l.text.includes("note's"))?.runs[0]?.text).not.toMatch(/^12,13/);
  });

  it("marks a subscript (H₂O)", () => {
    const got = lines([
      item("H", 50, 100, { width: 7 }),
      item("2", 57, 102.5, { size: 7, width: 3.5 }),
      item("O", 60.5, 100, { width: 7 }),
      item("is water", 70, 100, { width: 36 }),
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]?.runs.find((r) => r.text === "2")?.script).toBe("sub");
    expect(got[0]?.baseline).toBe(100);
  });

  it("orders right-to-left runs from the right", () => {
    const got = lines([
      item("עולם", 57, 100, { dir: "rtl", width: 20 }),
      item("שלום", 80, 100, { dir: "rtl", width: 20 }),
    ]);
    expect(got[0]).toMatchObject({ dir: "rtl", text: "שלום עולם" });
  });

  it("splits a row at a tab gap into pieces that share the row", async () => {
    const got = await pdfLines([
      { text: "Left column words", x: 40, y: 100 },
      { text: "Right column words", x: 230, y: 100 },
    ]);
    expect(got.map((l) => [l.text, l.row, l.tabBefore])).toEqual([
      ["Left column words", 0, false],
      ["Right column words", 0, true],
    ]);
  });

  it("re-attaches a drop cap to the first line it reaches (W-10)", async () => {
    const got = await pdfLines([
      { text: "T", x: 50, y: 124, size: 36 },
      { text: "HE first line of the chapter", x: 76, y: 100 },
      { text: "and the second line", x: 76, y: 112 },
      { text: "and the third one", x: 76, y: 124 },
    ]);
    expect(got[0]).toMatchObject({ text: "THE first line of the chapter", dropcap: true });
    expect(got.map((l) => l.text)).toHaveLength(3);
  });

  it("re-attaches a raised initial and keeps an opening quote before it (W-107)", async () => {
    const got = await pdfLines([
      { text: '"W', x: 50, y: 100, size: 30 },
      { text: 'HEN the day came," she said.', x: 92, y: 100 },
      { text: "The next line carries on.", x: 50, y: 114 },
    ]);
    expect(got[0]).toMatchObject({ text: '"WHEN the day came," she said.', dropcap: true });
  });

  it("puts a heading's first letter drawn on its own back on its word (W-443, WP-U)", () => {
    const got = lines([
      item("K", 50, 100, { size: 20 }),
      item("iCad files and folders", 60, 100, { size: 20 }),
      item("The body text of the page, set in its own size.", 50, 130),
      item("A second line of the body text on the page.", 50, 142),
    ]);
    expect(got.map((l) => l.text)).toContain("KiCad files and folders");
    expect(got.some((l) => l.text === "K")).toBe(false);
  });

  it("does not join lines whose baselines are a line apart", () => {
    const got = lines([item("one", 50, 100), item("two", 50, 112)]);
    expect(got.map((l) => l.text)).toEqual(["one", "two"]);
  });

  it("keeps a long line of small type in the next column off a body line (W-11, paper round)", () => {
    // A body line, and a footnote line in 7.5 pt starting just after it on a baseline 2 pt lower.
    const got = lines([
      item("the body text of the left column, the line above", 0, 288, { size: 10 }),
      item("the body text of the left column, which runs", 0, 300, { size: 10 }),
      item("1 A footnote set in small type at the foot.", 222, 302, { size: 7.5 }),
    ]);
    expect(got.map((l) => l.text)).toEqual([
      "the body text of the left column, the line above",
      "the body text of the left column, which runs",
      "1 A footnote set in small type at the foot.",
    ]);
  });

  it("keeps a run that carries on past an overstated width on its line (changed in X4 round)", () => {
    // "GLLCL" with its subscript measured at full size runs over "(s)".
    const got = lines([
      item("transfer function ", 200, 260, { width: 160 }),
      item("GLLCL", 363.5, 260, { width: 29 }),
      item("(", 386.8, 260, { width: 3.4 }),
      item("s", 390.2, 260, { width: 3.4 }),
      item(") may be derived", 393.5, 260, { width: 80 }),
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]?.text).toBe("transfer function GLLCL(s) may be derived");
  });
});

describe("S3 stacked scripts and accents (W-12, check round)", () => {
  it("reads stacked subscripts before superscripts", () => {
    const got = lines([
      item("defining the weighted boundary", 20, 653, { width: 78 }),
      item("W", 100, 653, { width: 8 }),
      item("k", 109, 657, { size: 7, width: 4 }),
      item("−", 104 + 9, 657, { size: 7, width: 5 }),
      item("1", 118, 657, { size: 7, width: 4 }),
      item("−", 109, 650, { size: 7, width: 5 }),
      item("1", 114, 650, { size: 7, width: 4 }),
      item("B", 123, 653, { width: 6 }),
    ]);
    expect(got).toHaveLength(1);
    const scripts = got[0]?.runs.map((r) => `${r.script ?? ""}${r.text}`).join(" ");
    expect(scripts).toMatch(/subk.*sub−.*sub1.*sup−.*sup1.*B/);
  });

  it.each(["⊤", "⊥", "∥", "∗", "†"])("keeps a lower index together under %s (W-1520)", (sign) => {
    const [line] = lines([
      item("we obtain", 20, 653, { width: 78 }),
      item("B", 100, 653, { width: 8 }),
      item("k", 109, 657, { size: 7, width: 4 }),
      item(sign, 110, 650, { size: 7, width: 6 }),
      item("+1", 113, 657, { size: 7, width: 9 }),
    ]);
    expect(line?.runs.filter((r) => r.script).map((r) => [r.script, r.text, r.gapBefore])).toEqual([
      ["sub", "k", "none"],
      ["sub", "+1", "none"],
      ["sup", sign, "none"],
    ]);
  });

  it.each(["×", "/", "⊗", "•"])("keeps an upper index containing %s together (W-1520)", (sign) => {
    const [line] = lines([
      item("we obtain", 20, 653, { width: 78 }),
      item("E", 100, 653, { width: 8 }),
      item("n", 109, 650, { size: 7, width: 4 }),
      item("[i]", 110, 657, { size: 7, width: 7 }),
      item(sign, 113, 650, { size: 7, width: 5 }),
      item("d", 118, 650, { size: 7, width: 4 }),
    ]);
    expect(line?.runs.filter((r) => r.script).map((r) => r.text)).toEqual(["[i]", "n", sign, "d"]);
  });

  it("leaves an adjacent script alone when only two upper runs overlap (W-1520)", () => {
    const [line] = lines([
      item("we obtain", 20, 653, { width: 78 }),
      item("B", 100, 653, { width: 8 }),
      item("n", 109, 650, { size: 7, width: 5 }),
      item("∗", 113, 650, { size: 7, width: 5 }),
      item("i", 120, 657, { size: 7, width: 4 }),
    ]);
    expect(line?.runs.filter((r) => r.script).map((r) => r.text)).toEqual(["n", "∗", "i"]);
  });

  it("keeps a separate index after a word gap outside an operator stack (W-1520)", () => {
    const [line] = lines([
      item("we obtain", 20, 653, { width: 78 }),
      item("B", 100, 653, { width: 8 }),
      item("k", 109, 657, { size: 7, width: 4 }),
      item("∗", 110, 650, { size: 7, width: 5 }),
      item("j", 120, 657, { size: 7, width: 4 }),
    ]);
    expect(line?.runs.filter((r) => r.script).map((r) => r.text)).toEqual(["k", "∗", "j"]);
    expect(line?.runs.at(-1)?.gapBefore).toBe("space");
  });

  it.each([
    { gap: 13, drawn: 0 },
    { gap: 13, drawn: 13 },
    { gap: 1, drawn: 0.4 },
  ])(
    "respects a lower gap hidden by a wide upper index (gap $gap, drawn $drawn, W-1520)",
    ({ gap, drawn }) => {
      const [line] = lines([
        item("we obtain", 20, 653, { width: 78 }),
        item("B", 100, 653, { width: 8 }),
        item("k", 109, 657, { size: 7, width: 4 }),
        item("[wide]", 110, 650, { size: 7, width: 23 }),
        ...(drawn ? [item(" ", 113, 657, { size: 7, width: drawn })] : []),
        item("j", 113 + gap, 657, { size: 7, width: 4 }),
        item("etc", 155, 653, { width: 17 }),
      ]);
      expect(line?.runs.filter((r) => r.script).map((r) => r.text)).toEqual(["k", "[wide]", "j"]);
    },
  );

  it("leaves two lower runs on different baselines apart (W-1520)", () => {
    const [line] = lines([
      item("we obtain", 20, 653, { width: 78 }),
      item("α", 100, 653, { width: 8 }),
      item("n", 109, 656, { size: 7, width: 5, height: 14 }),
      item("⋆", 110, 650, { size: 7, width: 4 }),
      item("⋆", 112, 662, { size: 7, width: 4 }),
    ]);
    expect(line?.runs.filter((r) => r.script).map((r) => [r.script, r.text])).toEqual([
      ["sub", "n"],
      ["sup", "⋆"],
      ["sub", "⋆"],
    ]);
  });

  it("allows slight offsets between neighbouring upper indices (W-1520)", () => {
    const [line] = lines([
      item("we obtain", 20, 653, { width: 78 }),
      item("B", 100, 653, { width: 8 }),
      item("⋆", 109, 650, { size: 7, width: 4 }),
      item("0", 110, 656, { size: 7, width: 4 }),
      item("2", 113, 649, { size: 7, width: 4 }),
    ]);
    expect(line?.runs.filter((r) => r.script).map((r) => r.text)).toEqual(["0", "⋆", "2"]);
  });

  it("leaves a big delimiter piece among scripts where it is", () => {
    const got = lines([
      item("where", 20, 653, { width: 78 }),
      item("ρ", 100, 653, { width: 8 }),
      item("i", 109, 657, { size: 7, width: 4 }),
      item("⎛", 112, 657, { size: 7, width: 5 }),
      item("f", 114, 650, { size: 7, width: 4 }),
      item("static", 123, 653, { width: 20 }),
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]?.runs.map((r) => r.text).join("")).toMatch(/ρi⎛f/);
  });

  it("sets an ogonek drawn before its letter under it, and none under a figure (W-2077)", () => {
    const read = (under: string) =>
      lines([
        item("words ˛", 50, 653, { width: 50 }),
        item(under, 95, 653, { width: 6 }),
        item("more", 104, 653, { width: 20 }),
      ])[0]?.text;
    expect(read("a")).toBe("words ą more");
    expect(read("3")).not.toContain("\u0328");
  });

  it("puts a spacing tilde over its letter as a combining mark", () => {
    const got = lines([
      item("matrix ˜", 50, 653, { width: 100 }),
      item("B", 145, 653, { width: 6 }),
      item("= W", 153, 653, { width: 20 }),
    ]);
    expect(got).toHaveLength(1);
    expect(got[0]?.text).toContain("matrix B̃");
  });

  it("keeps a letter under a run that ends in an accent on its line (changed in WP-M)", () => {
    // "ϕ(˜x)": the PDF draws "(˜" and then "x" under its tilde, overlapping.
    const got = lines([
      item("only since ϕ", 50, 653, { width: 60 }),
      item("(˜", 110, 653, { width: 9.5 }),
      item("x", 114, 653, { width: 5.7 }),
      item(") is", 120, 653, { width: 13 }),
    ]);
    expect(got).toHaveLength(1);
  });
});

describe("S3 accents raised over a tall letter (W-11, W-12, changed in WP-BM)", () => {
  // TeX raises an accent over a capital by the capital's height over the x-height: the tilde's
  // baseline sits 2.5 pt over the letter's, its box hanging under it, over the letter's top.
  const before = item("for these values,", 20, 100, { width: 76 });
  const letter = item("Q", 100, 100, { width: 8 });
  // The accent comes from a maths font (TeX's extension font, as in the papers seen), the
  // scripts from a smaller one; TeX draws the accent first, then the letter, then its scripts.
  const accent = item("˜", 101.5, 97.5, { y: 97.1, height: 6.4, width: 5.5, font: "fx" });
  const after = item("admits a form", 114, 100, { width: 50 });
  const sup = (text: string, x = 108) => item(text, x, 96.5, { size: 7, width: 3, font: "fs" });
  const sub = (text: string, x = 108) => item(text, x, 101.5, { size: 7, width: 3, font: "fs" });
  const lines = (items: RawItem[]) => {
    const page = itemsPage(items);
    page.fonts.fx = { id: "fx", name: "CMEX10" };
    page.fonts.fs = { id: "fs", name: "CMMI7" };
    return buildLines(cleanRuns(page), 0);
  };
  const scripts = (got: ReturnType<typeof lines>) =>
    got[0]?.runs.map((r) => `${r.script ?? ""}${r.text}`).join(" ");

  it("keeps an accented letter with a superscript in its sentence", () => {
    const got = lines([before, accent, letter, sup("t"), after]);
    expect(got).toHaveLength(1);
    expect(got[0]?.text).toBe("for these values, Q̃t admits a form");
    expect(scripts(got)).toContain("Q̃ supt");
    expect(got[0]?.runs.find((r) => r.text === "t")?.gapBefore).toBe("none");
  });

  it("keeps an accented letter with a subscript in its sentence", () => {
    // Drawn after its letter this time: the order the PDF draws them in does not matter.
    const got = lines([before, letter, accent, sub("t"), after]);
    expect(got).toHaveLength(1);
    expect(got[0]?.text).toBe("for these values, Q̃t admits a form");
    expect(scripts(got)).toContain("Q̃ subt");
  });

  it("keeps an accented letter with stacked scripts in its sentence, subscript first", () => {
    const got = lines([before, accent, letter, sup("Q"), sub("r"), after]);
    expect(got).toHaveLength(1);
    expect(scripts(got)).toContain("Q̃ subr supQ");
    expect(got[0]?.runs.some((r) => r.text.includes("˜"))).toBe(false);
  });

  it("puts a lone accent on its letter, never as a script", () => {
    const got = lines([before, accent, letter, after]);
    expect(got.map((l) => l.text)).toEqual(["for these values, Q̃ admits a form"]);
    expect(got[0]?.runs.find((r) => r.text.startsWith("Q"))?.script).toBeUndefined();
  });

  it("leaves a line of small text above a line as a line of its own", () => {
    const got = lines([
      item("a small note set over the line", 20, 88, { size: 7, width: 90 }),
      before,
      letter,
      after,
    ]);
    expect(got.map((l) => l.text)).toEqual([
      "a small note set over the line",
      "for these values, Q admits a form",
    ]);
  });

  it("leaves an accent on the line above, a line pitch over the letter, on that line", () => {
    const got = lines([
      item("the line above ends in", 20, 88, { width: 80 }),
      item("ˆ", 103, 88, { width: 5, font: "fx" }),
      before,
      letter,
      after,
    ]);
    expect(got.map((l) => l.text)).toEqual([
      "the line above ends in ˆ",
      "for these values, Q admits a form",
    ]);
  });
});

describe("S3 signs that hang from their baseline (W-11, WP-M)", () => {
  // TeX's big operators hang from the baseline: the run's box is all below it, and the
  // baseline sits well over the row's.
  const hanging = (text: string, x: number, top: number, h = 10) =>
    item(text, x, top, { y: top, height: h, width: 7 });

  it("puts a text-style sum on the row it is drawn across", () => {
    const got = lines([
      item("the sum", 20, 100, { width: 35 }),
      hanging("∑", 58, 91),
      item("x is small.", 68, 100, { width: 50 }),
      item("Next line of text here.", 20, 114, { width: 100 }),
    ]);
    expect(got.map((l) => l.text)).toEqual(["the sum ∑ x is small.", "Next line of text here."]);
    expect(got[0]?.runs.find((r) => r.text === "∑")?.script).toBeUndefined();
  });

  it("reads an extension font's unmapped P hanging in a sentence as ∑", () => {
    const page = itemsPage([
      item("the sum", 20, 100, { width: 35 }),
      { ...hanging("P", 58, 91), font: "fx" },
      item("x is small.", 68, 100, { width: 50 }),
    ]);
    page.fonts.fx = { id: "fx", name: "CMEX10" };
    const got = buildLines(cleanRuns(page), 0);
    expect(got.map((l) => l.text)).toEqual(["the sum ∑ x is small."]);
  });

  it("reads an extension font's wide hat over a letter as an accent on it (W-180, WP-P)", () => {
    // TeX's \\widehat comes as "b" in the extension font, hanging from the row's baseline
    // over the "μ" it accents. It was a second line on the row, cutting the sentence in two.
    const page = itemsPage([
      item("the estimator", 20, 100, { width: 60 }),
      item("μ", 83, 100, { width: 6 }),
      { ...item("b", 83.5, 100, { y: 99.5, height: 7, width: 5.5 }), font: "fx" },
      item("has the form", 93, 100, { width: 55 }),
    ]);
    page.fonts.fx = { id: "fx", name: "CMEX10" };
    const got = buildLines(cleanRuns(page), 0);
    expect(got.map((l) => l.text)).toEqual(["the estimator μ̂ has the form"]);
  });

  it("leaves a plain b in a text font alone (W-180)", () => {
    const got = lines([item("a", 20, 100, { width: 6 }), item("b", 28, 100, { width: 6 })]);
    expect(got.map((l) => l.text)).toEqual(["a b"]);
  });

  it("puts a private-use brace piece on the row it hangs across, not the line above", () => {
    // A cases brace's top piece (no Unicode value) hangs from a baseline 3 pt under the
    // heading's: by baseline it joined the heading ("Example 3.4.The …").
    const got = lines([
      item("Example 3.4. The problem.", 20, 100, { width: 120 }),
      item("", 60, 103.5, { y: 103.5 - 9, height: 30, width: 9 }),
      item("u(t, x) = 0,", 72, 113, { width: 50 }),
    ]);
    expect(got[0]?.text).toBe("Example 3.4. The problem.");
  });

  it("reads TeX's \\not slash and the sign under it as one negated sign (W-12)", () => {
    const got = lines([
      item("for x̸", 20, 100, { width: 30 }),
      item("=", 52, 100, { width: 8 }),
      item("y and 0̸ ∈ A.", 64, 100, { width: 50 }),
    ]);
    expect(got[0]?.text).toBe("for x ≠ y and 0 ∉ A.");
  });

  it("puts limits stacked over and under a sum in a sentence after the sign (W-270)", () => {
    // "∑" hangs from 91 across the row at 100; "k=0" sits under its ink, "n" over its top.
    const got = lines([
      item("where t :=", 20, 100, { width: 36 }),
      { ...hanging("∑", 58, 91, 12), width: 10 },
      item("n", 61, 90, { size: 7, width: 4 }),
      item("k=0", 58.5, 111, { size: 7, width: 9 }),
      item("Tk. If for", 72, 100, { width: 40 }),
      item("some natural n we obtain", 20, 122, { width: 110 }),
    ]);
    expect(got.map((l) => l.text)).toEqual([
      "where t := ∑k=0nTk. If for",
      "some natural n we obtain",
    ]);
    const runs = got[0]?.runs ?? [];
    expect(runs.find((r) => r.text === "k=0")?.script).toBe("sub");
    expect(runs.find((r) => r.text === "n")?.script).toBe("sup");
    expect(runs.find((r) => r.text === "∑")?.script).toBeUndefined();
  });

  it("remembers where a limit moved to its sign's end is drawn (W-1410)", () => {
    const got = lines([
      item("where t :=", 20, 100, { width: 36 }),
      { ...hanging("∑", 58, 91, 12), width: 10 },
      item("n", 61, 90, { size: 7, width: 4 }),
      item("k=0", 58.5, 111, { size: 7, width: 9 }),
      item("Tk. If for", 72, 100, { width: 40 }),
    ]);
    const runs = got[0]?.runs ?? [];
    const lower = runs.find((r) => r.text === "k=0");
    expect(lower?.x).toBeGreaterThan(65);
    expect(lower?.drawnX).toBe(58.5);
    expect(runs.find((r) => r.text === "n")?.drawnX).toBe(61);
  });

  it("leaves a small run off to the side of a sum where it was (W-270)", () => {
    const got = lines([
      item("where t :=", 20, 100, { width: 36 }),
      { ...hanging("∑", 58, 91, 12), width: 10 },
      item("Tk. If for", 72, 100, { width: 40 }),
      item("note", 90, 111, { size: 7, width: 14 }),
    ]);
    expect(got[0]?.text).toBe("where t := ∑ Tk. If for");
  });

  it("puts a Type 3 font's unmeasured X with its limit over it on the row (W-270)", () => {
    // No glyph box: the "X" gets a letter's box over its baseline (91), which sits over the
    // row's axis like a hanging sum's; "k+1" ends at its top.
    const page = itemsPage([
      item("we have", 20, 100, { width: 34 }),
      { ...item("X", 58, 91, { width: 10 }), font: "t3" },
      item("k+1", 59, 89.5, { size: 7, width: 8 }),
      item("yi = kS,", 72, 100, { width: 34 }),
    ]);
    page.fonts.t3 = { id: "t3", name: "" };
    const got = buildLines(cleanRuns(page), 0);
    expect(got.map((l) => l.text)).toEqual(["we have ∑k+1yi = kS,"]);
  });

  it("leaves a lone X with nothing stacked on it alone (W-270)", () => {
    const page = itemsPage([
      item("we have", 20, 100, { width: 34 }),
      { ...item("X", 58, 91, { width: 10 }), font: "t3" },
      item("yi = kS,", 72, 100, { width: 34 }),
    ]);
    page.fonts.t3 = { id: "t3", name: "" };
    const got = buildLines(cleanRuns(page), 0);
    expect(got.map((l) => l.text)).toContain("X");
  });

  it("reads an extension font's hanging p as a radical sign (W-270)", () => {
    const page = itemsPage([
      item("the coefficient is", 20, 100, { width: 70 }),
      { ...item("p", 93, 91, { y: 90.5, height: 10, width: 8 }), font: "fx" },
      item("μ(1 − μ).", 101, 100, { width: 36 }),
    ]);
    page.fonts.fx = { id: "fx", name: "CMEX10" };
    const got = buildLines(cleanRuns(page), 0);
    expect(got.map((l) => l.text)).toEqual(["the coefficient is √μ(1 − μ)."]);
  });

  it("leaves a sign over the row alone when its axis is far from the row's", () => {
    // 3 em over the row: a piece of another line, not this row's sign.
    const got = lines([item("the sum", 20, 100, { width: 35 }), hanging("∑", 58, 70)]);
    expect(got).toHaveLength(2);
  });
});

describe("W-1301 fractions set in a line (new in WP-DN)", () => {
  const withBar = (bar?: { x: number; y: number; width: number }) => {
    const page = itemsPage([
      item("so T =", 50, 100),
      item("N", 82, 103, { size: 7, width: 5 }),
      item("1", 83, 96.5, { size: 7, width: 3.5 }),
      item("Tr K", 90, 100),
    ]);
    if (bar) page.paths = [{ box: { ...bar, height: 0 }, stroke: true, fill: false }];
    return buildLines(cleanRuns(page), 0).map((l) => l.text);
  };

  it("reads stacked terms with a bar between them as one fraction", () => {
    expect(withBar({ x: 82, y: 97.6, width: 5 })).toEqual(["so T = 1/N Tr K"]);
  });

  it("keeps stacked scripts with no bar as scripts", () => {
    expect(withBar()[0]).not.toContain("1/N");
  });
});

describe("W-2136 a vector arrow goes on the symbol under it", () => {
  const text = (items: RawItem[]) => buildLines(cleanRuns(itemsPage(items)), 0)[0]?.text;
  it("moves an arrow drawn before its letter onto it, from a word or a comma", () => {
    expect(
      text([item("We write\u20d7", 100, 200, { width: 40 }), item("x", 142, 200, { width: 5 })]),
    ).toBe("We write x\u20d7");
    expect(
      text([
        item("(x\u20d7,\u20d7", 100, 200, { width: 12 }),
        item("y", 114, 200, { width: 5 }),
        item(")", 119, 200, { width: 3 }),
      ]),
    ).toBe("(x\u20d7, y\u20d7)");
  });

  it("keeps an arrow on the single letter before it, and one with no letter after it", () => {
    expect(
      text([
        item("is", 100, 200, { width: 10 }),
        item("x\u20d7", 114, 200, { width: 5 }),
        item("here", 123, 200, { width: 20 }),
      ]),
    ).toBe("is x\u20d7 here");
    expect(text([item("end\u20d7", 100, 200, { width: 20 }), item("12", 124, 200)])).toBe(
      "end\u20d7 12",
    );
  });

  it("keeps an arrow on a single letter that already has a mark, such as a dot", () => {
    expect(
      text([
        item("Drehimpulses", 100, 200, { width: 60 }),
        item("L\u0307\u20d7", 164, 200, { width: 6 }),
        item("mit", 173, 200, { width: 14 }),
      ]),
    ).toBe("Drehimpulses L\u0307\u20d7 mit");
  });
});

describe("W-2126 a title's words of two letters are no drop caps", () => {
  const body = [120, 134, 148, 162].map((y) =>
    item("The body text of the page, set in its own size.", 50, y),
  );
  it("keeps such a word between its neighbours (should fire)", () => {
    const got = lines([
      item("Art", 50, 60, { size: 40, width: 80 }),
      item("of", 145, 60, { size: 40, width: 40, setApart: true }),
      item("War", 200, 60, { size: 40, width: 80 }),
      ...body,
    ]);
    expect(got[0]?.text).toBe("Art of War");
  });

  it("changes nothing where no letters were set apart (should not fire)", () => {
    const got = lines([
      item("Art", 50, 60, { size: 40, width: 80 }),
      item("of", 145, 60, { size: 40, width: 40 }),
      item("War", 200, 60, { size: 40, width: 80 }),
      ...body,
    ]);
    expect(got[0]?.text).not.toBe("Art of War");
  });

  it("still glues an initial to the smaller text beside it (should not fire)", () => {
    const got = lines([
      item("It", 50, 134, { size: 40, width: 30 }),
      item("was the best of times, it was the worst of", 84, 108),
      item("times, it was the age of wisdom, it was the", 84, 121),
      item("age of foolishness, it was the epoch of", 84, 134),
      ...[150, 164, 178].map((y) => item("The body text of the page, in its own size.", 50, y)),
    ]);
    expect(got[0]?.text).toMatch(/^It ?was the best/);
  });
});
