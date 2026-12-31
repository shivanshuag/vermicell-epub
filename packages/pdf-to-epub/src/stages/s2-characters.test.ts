import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { makePdf, readPages } from "../../test/pdf.ts";
import type { ItemsPage } from "../types.ts";
import { cleanRuns, cleanText, composeAccents, insertSpaces } from "./s2-characters.ts";

describe("W-07 character cleanup", () => {
  it("expands ligatures", () => {
    expect(cleanText("ﬁnal ofﬁce ﬂow ﬀ ﬃ ﬄ ﬅ ﬆ")).toBe("final office flow ff ffi ffl st st");
  });

  it("folds exotic spaces and deletes control characters", () => {
    expect(cleanText("a b\tc d\u0007e")).toBe("a b c de");
  });

  it("keeps only a trailing soft hyphen", () => {
    expect(cleanText("co­op")).toBe("coop");
    expect(cleanText("exam­")).toBe("exam­");
  });

  it("attaches a combining mark drawn on its own to the letter before it", () => {
    const { runs } = cleanRuns(itemsPage([item("cafe", 50, 100), item("́", 68, 100)]));
    expect(runs.map((r) => r.text)).toEqual(["café"]);
  });
});

describe("W-2590 detached math accents", () => {
  const prose = item("word", 50, 100);
  const gap = item(" ", 70, 100, { width: 2 });
  const base = item("u", 72, 100, { font: "italic" });
  const mark = item("\u0307", 74, 99, { font: "math", width: 0 });

  function cleaned(items: ItemsPage["items"]) {
    const page = itemsPage(items);
    page.fonts.math = { id: "math", name: "ExampleMath-Regular" };
    page.fonts.italic = { id: "italic", name: "Example-Italic" };
    return cleanRuns(page).runs.map((run) => run.text);
  }

  it("attaches a zero-advance dot through a space to the following italic letter", () => {
    expect(cleaned([prose, mark, gap, base])).toEqual(["word", "u̇"]);
    expect(cleaned([prose, mark, gap, { ...base, text: "u " }])).toEqual(["word", "u̇ "]);
  });

  it("handles a wide hat preceding the letter's origin and an earlier space", () => {
    expect(cleaned([prose, gap, { ...mark, text: "̂", x: 71.8, width: 5 }, base])).toEqual([
      "word",
      "û",
    ]);
  });

  it("allows a zero-advance hat just beyond the base advance", () => {
    expect(cleaned([prose, { ...mark, text: " ̂", x: 77.3 }, gap, base])).toEqual(["word", "û"]);
  });

  it("keeps W-07 ownership if the mark still overlaps the preceding run", () => {
    expect(cleaned([prose, { ...mark, text: "̂", x: 69, width: 9 }, gap, base])).toEqual([
      "word̂",
      "u",
    ]);
  });

  it("keeps W-07 ownership if the next letter is on another baseline", () => {
    expect(cleaned([prose, mark, gap, { ...base, baseline: 110 }])).toEqual(["worḋ", "u"]);
  });

  it("keeps W-07 ownership for a following ordinary word or distant letter", () => {
    expect(cleaned([prose, mark, gap, { ...base, text: "term" }])).toEqual(["worḋ", "term"]);
    expect(cleaned([prose, mark, gap, { ...base, x: 105 }])).toEqual(["worḋ", "u"]);
  });
});

describe("W-04 rotated text", () => {
  it("sets rotated text aside", async () => {
    const pdf = await makePdf([
      {
        texts: [
          { text: "Body text on the page", x: 50, y: 100 },
          { text: "SPINE TEXT", x: 400, y: 500, rotate: 90 },
        ],
      },
    ]);
    const [page] = await readPages(pdf);
    const clean = cleanRuns(page as ItemsPage);
    expect(clean.runs.map((r) => r.text)).toEqual(["Body text on the page"]);
    expect(clean.rotated.map((r) => r.text)).toEqual(["SPINE TEXT"]);
  });
});

describe("W-06 overprints", () => {
  it("keeps one copy of a heading drawn twice, marked bold", async () => {
    const pdf = await makePdf([
      {
        texts: [
          { text: "Chapter One", x: 50, y: 100, size: 18 },
          { text: "Chapter One", x: 50.3, y: 100, size: 18 },
          { text: "Plain words follow here", x: 50, y: 130 },
        ],
      },
    ]);
    const [page] = await readPages(pdf);
    const { runs } = cleanRuns(page as ItemsPage);
    expect(runs.map((r) => r.text)).toEqual(["Chapter One", "Plain words follow here"]);
    expect(runs[0]).toMatchObject({ fakeBold: true, style: { bold: true } });
    expect(runs[1]?.style.bold).toBe(false);
  });

  it("drops a single character re-drawn over the end of the run before it", () => {
    const { runs } = cleanRuns(itemsPage([item("word", 50, 100), item("d", 65, 100)]));
    expect(runs.map((r) => r.text)).toEqual(["word"]);
    expect(runs[0]?.fakeBold).toBe(true);
  });
});

describe("W-08 spaces", () => {
  const run = (text: string, x: number, width: number) => ({
    ...item(text, x, 100, { width }),
    style: { bold: false, italic: false, mono: false, smallCaps: false, math: false },
    order: 0,
    dir: "ltr" as const,
  });

  it("takes a sentence's end and the next start in reading order in a right-to-left row", () => {
    const gaps = (left: string, right: string) =>
      // from the right: the run read second, then the one read first, 0.03 em apart
      insertSpaces([run(right, 90.3, 30), run(left, 50, 40)], true).map((r) => r.gapBefore);
    expect(gaps("Global report on pay gaps", ", published. In March.")).toEqual(["none", "none"]);
    expect(gaps("The first report ends.", "The second starts")).toEqual(["none", "space"]);
  });

  it("measures gaps in em of the smaller size", () => {
    const gaps = insertSpaces([
      run("a", 0, 10),
      run("b", 10.5, 10),
      run("c", 22.5, 10),
      run("d", 42.5, 10),
    ]);
    // 0.05 em: kerning; 0.2 em: a space; 1 em: a tab gap.
    expect(gaps.map((g) => g.gapBefore)).toEqual(["none", "none", "space", "tab"]);
  });

  it("treats a wide gap that a drawn space fills as a word space (justified lines)", () => {
    const spaces = [{ x: 10, y: 95, width: 20, height: 0 }];
    const gaps = insertSpaces([run("Other", 0, 10), run("information", 30, 40)], false, spaces);
    expect(gaps[1]?.gapBefore).toBe("space");
  });

  it("keeps a small sentence gap as a space, and a zero gap joined (changed in WP-H round)", () => {
    // 0.05 em after "year." before "The": the producer's sentence space.
    const a = insertSpaces([run("the year.", 0, 40), run("The", 40.5, 15)]);
    expect(a[1]?.gapBefore).toBe("space");
    const b = insertSpaces([run("requests.", 0, 40), run("HTTPError", 40, 40)]);
    expect(b[1]?.gapBefore).toBe("none");
    const c = insertSpaces([run("e.g", 0, 15), run("Then", 15.5, 15)]);
    expect(c[1]?.gapBefore).toBe("none");
  });

  it("ends a sentence on a citation, a bracketed abbreviation or a number (changed in WP-M)", () => {
    for (const end of ["spacecraft [1].", "orbit (LEO).", "Table 1."]) {
      const g = insertSpaces([run(end, 0, 40), run("The", 40.5, 15)]);
      expect(g[1]?.gapBefore).toBe("space");
    }
    // Still not joined code or a decimal: no gap, or no capital after.
    expect(insertSpaces([run("[1].", 0, 20), run("The", 20, 15)])[1]?.gapBefore).toBe("none");
    expect(insertSpaces([run("3.", 0, 10), run("5 m", 10.5, 15)])[1]?.gapBefore).toBe("none");
  });

  it("never inserts spaces next to CJK", () => {
    const gaps = insertSpaces([run("漢字", 0, 20), run("かな", 23, 20)]);
    expect(gaps[1]?.gapBefore).toBe("none");
  });
});

describe("W-116 spacing accents (new in paper round)", () => {
  it("composes a LaTeX spacing accent with the next letter", () => {
    expect(composeAccents("Schr¨odinger")).toBe("Schrödinger");
    expect(composeAccents("Bou´e")).toBe("Boué");
    expect(composeAccents("´ecole")).toBe("école");
    expect(composeAccents("na¨ıve")).toBe("naïve");
    expect(composeAccents("Erd˝os")).toBe("Erdős");
  });

  it("leaves an accent with no precomposed letter alone", () => {
    expect(composeAccents("´Td")).toBe("´Td");
    expect(composeAccents("a ` b")).toBe("a ` b");
  });
});

describe("W-2203 an accent of another font goes on the letter it is drawn over", () => {
  const read = (items: ReturnType<typeof item>[]) =>
    cleanRuns(itemsPage(items))
      .runs.map((r) => r.text)
      .join("");
  const placed = (text: string, x: number, width: number) => ({ ...item(text, x, 100), width });

  it("takes the letter before when the accent stands over it", () => {
    expect(read([placed("Citta", 50, 25), placed("`", 71, 3), placed(",", 75, 2)])).toBe("Città,");
    expect(read([placed("ac¸o", 50, 20), placed("˜", 66, 3), placed("es", 70, 9)])).toBe("ações");
  });

  it("takes the letter after for a grave accent or a cedilla too", () => {
    expect(read([placed("Citt", 50, 20), placed("`", 71, 3), placed("a", 70, 5)])).toBe("Città");
    expect(read([placed("gar", 50, 15), placed("¸", 66, 3), placed("con", 65, 15)])).toBe("garçon");
  });

  it("leaves a sign beside a letter", () => {
    expect(read([placed("a", 50, 5), placed("`", 56, 3), placed("b", 60, 5)])).toBe("a`b");
  });
});

describe("W-1299 a cedilla drawn back under the item before (new in WP-DN)", () => {
  it("puts the mark on the last letter and closes the word up", () => {
    const { runs } = cleanRuns(
      itemsPage([item("Name S", 50, 100), item("¸ ims", 77, 100), item("¸ek", 93, 100)]),
    );
    expect(runs.map((r) => r.text).join("")).toBe("Name Şimşek");
  });

  it("keeps a cedilla that does not start inside the item before", () => {
    const { runs } = cleanRuns(itemsPage([item("Name S", 50, 100), item("¸ x", 200, 100)]));
    expect(runs.map((r) => r.text)).toEqual(["Name S", "¸ x"]);
  });
});

describe("W-1300 TeX symbol codes (new in WP-DN)", () => {
  const tex = (items: ReturnType<typeof item>[]) => {
    const page = itemsPage(items);
    page.fonts = {
      f1: { id: "f1", name: "Times-Roman" },
      sy: { id: "sy", name: "ABCDEF+CMSY10" },
      mi: { id: "mi", name: "ABCDEF+CMMI10" },
    };
    return cleanRuns(page).runs.map((r) => r.text);
  };

  it("reads the maps-to stem, the real and imaginary parts and ell", () => {
    expect(
      tex([
        item("x", 50, 100, { font: "mi" }),
        item("7", 58, 100, { font: "sy" }),
        item("→", 60, 100, { font: "sy" }),
        item("<", 80, 100, { font: "sy" }),
        item("`", 100, 100, { font: "mi" }),
      ]),
    ).toEqual(["x", "↦", "ℜ", "ℓ"]);
  });

  function mapsTo(name: string, width: number, arrow = "→", x = 58, y = 100) {
    const page = itemsPage([
      item("7", 58, 100, { font: "sy", width }),
      item(" ", 55, 100, { font: "sy", width: 3 }),
      item(arrow, x, y, { font: "sy" }),
    ]);
    page.fonts = { sy: { id: "sy", name } };
    return cleanRuns(page).runs.map((r) => r.text);
  }

  it("reads an overprinted maps-to stem in TX and PX symbol fonts", () => {
    expect(mapsTo("ABCDEF+txsys", 0)).toEqual(["↦"]);
    expect(mapsTo("txsy", 0, "→ x")).toEqual(["↦ x"]);
    expect(mapsTo("pxsy", 0)).toEqual(["↦"]);
  });

  it("keeps ordinary sevens, unrelated arrows and other symbol fonts", () => {
    expect(mapsTo("txsys", 5)).toEqual(["7", "→"]);
    expect(mapsTo("txsys", 0, "→", 62)).toEqual(["7", "→"]);
    expect(mapsTo("txsys", 0, "→", 58, 120)).toEqual(["7", "→"]);
    expect(mapsTo("txsys", 0, "=")).toEqual(["7", "="]);
    expect(mapsTo("txsya", 0)).toEqual(["7", "→"]);
    expect(mapsTo("Times", 0)).toEqual(["7", "→"]);
  });

  it("leaves the same characters alone in text fonts", () => {
    expect(tex([item("7 < 8", 50, 100), item("`a", 90, 100)])).toEqual(["7 < 8", "`a"]);
  });
});
