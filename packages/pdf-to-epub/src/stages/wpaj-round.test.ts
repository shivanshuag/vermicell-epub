// WP-AJ: wrong give-ups on multilingual born-digital PDFs (W-720 to W-723).
import { describe, expect, it } from "vitest";
import { itemsPage, item as pageItem } from "../../test/items.ts";
import { applyActualText, spaceGlyphs } from "../extract/pdfjs.ts";
import { turnVerticalPage } from "../script/vertical.ts";
import type { RawItem } from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";

describe("W-720 a blank ActualText span is no cluster", () => {
  const glyph = (str: string, x: number, width: number) => ({
    str,
    dir: "rtl",
    transform: [10, 0, 0, 10, x, 200],
    width,
    height: 10,
    fontName: "f",
    hasEOL: false,
  });
  const begin = { type: "beginMarkedContentProps", tag: "Span", id: null } as const;
  const end = { type: "endMarkedContent" } as const;
  type Entries = Parameters<typeof applyActualText>[0];

  it("two blank spans in a row read without throwing (should fire)", () => {
    const entries = [
      begin,
      glyph("\u0001", 100, 0),
      end,
      begin,
      glyph("\u0002", 100, 0),
      end,
      begin,
      glyph("\u0003", 110, 5),
      end,
    ] as Entries;
    const out = applyActualText(entries, [" ", " ", "ש"]);
    expect(out.filter((e) => "str" in e).map((e) => (e as { str: string }).str)).toEqual(["ש"]);
  });
  it("a repeated cluster still merges (should not fire)", () => {
    const entries = [begin, glyph("\u0001", 100, 5), end, begin, glyph("\u0002", 101, 5), end];
    const out = applyActualText(entries as Entries, ["कि", "कि"]);
    expect(out.filter((e) => "str" in e).map((e) => (e as { str: string }).str)).toEqual(["कि"]);
  });
});

describe("W-721 a TrueType font's unmapped glyph 3 is its space", () => {
  const item = (text: string, font = "f1"): RawItem => ({
    text,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    baseline: 10,
    size: 10,
    angle: 0,
    font,
    dir: "ltr",
  });
  const tt = (font: string) => font !== "t1";

  it("reads U+0003 in a TrueType font as a space (should fire)", () => {
    const out = spaceGlyphs([item("第一部門\u0003倉橋"), item("\u0003")], tt);
    expect(out.map((i) => i.text)).toEqual(["第一部門 倉橋", " "]);
  });
  it("leaves other fonts, and fonts that also give U+0001 or U+0002 (should not fire)", () => {
    expect(spaceGlyphs([item("a\u0003b", "t1")], tt)[0]?.text).toBe("a\u0003b");
    const numbered = [item("\u0001\u0002\u0003\u0001"), item("\u0003\u0004")];
    expect(spaceGlyphs(numbered, tt).map((i) => i.text)).toEqual([
      "\u0001\u0002\u0003\u0001",
      "\u0003\u0004",
    ]);
    const plain = [item("no codes here")];
    expect(spaceGlyphs(plain, tt)).toBe(plain);
  });
});

describe("W-722 the glyphs after the space follow the standard order", () => {
  const item = (text: string, font = "f1"): RawItem => ({
    text,
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    baseline: 10,
    size: 10,
    angle: 0,
    font,
    dir: "ltr",
  });
  const tt = () => true;

  it("reads digits and capital-coded Latin in glyph order (should fire)", () => {
    const out = spaceGlyphs(
      [item("5DGLR\u0003*D\u0003*D"), item("\u0014\u0016"), item("QXPEHU")],
      tt,
    );
    expect(out.map((i) => i.text)).toEqual(["Radio Ga Ga", "13", "number"]);
  });
  it("keeps mapped Latin with lowercase letters; only its control codes move (should not fire)", () => {
    const out = spaceGlyphs([item("CHAPTER\u0003One\u0014")], tt);
    expect(out[0]?.text).toBe("CHAPTER One1");
    const cjk = [item("第一部門\u0003"), item(" ")];
    expect(spaceGlyphs(cjk, tt).map((i) => i.text)).toEqual(["第一部門 ", " "]);
  });
  it("keeps the digits of a font that gives letters past the ASCII run (should not fire)", () => {
    // Right-to-left text: no Latin lowercase, the space left out of the map, digits mapped.
    const out = spaceGlyphs([item("שנת\u00032014"), item("7 הערה")], tt);
    expect(out.map((i) => i.text)).toEqual(["שנת 2014", "7 הערה"]);
    // Kana and a mapped digit in one font.
    expect(spaceGlyphs([item("第\u00037章")], tt)[0]?.text).toBe("第 7章");
  });
  it("leaves a font that is glyph-ordered only in part as it is (should not fire)", () => {
    // Capitals in glyph order beside accented glyphs past the run: unreadable, so W-92 judges it.
    const raw = "5,&+$5'-&$/9( %ODLVH, mb)UDJPHQW G\u025bXQH OHWWUH, PRLUH \u00abFROH";
    const out = spaceGlyphs([item(`${raw}\u0003`, "g"), item("Le texte courant", "t")], tt);
    expect(out[0]?.text).toBe(`${raw}\u0003`);
  });

  it("keeps a font that gives only figures and its space (should not fire)", () => {
    // A font of note numbers, beside the text's own font.
    const out = spaceGlyphs([item("1\u0003", "n"), item("7\u0003", "n"), item("הגדרת", "h")], tt);
    expect(out.map((i) => i.text)).toEqual(["1 ", "7 ", "הגדרת"]);
  });
});

describe("W-723 a number past the column block's foot is no column piece", () => {
  const SIZE = 10;
  const box = { width: SIZE, height: SIZE, size: SIZE };
  const column = (text: string, x: number, top = 60): RawItem[] =>
    [...text].map((ch, i) => pageItem(ch, x, top + (i + 1) * 1.05 * SIZE, box));
  const A = "吾輩は猫である。名前はまだ無い。どこで生れたかとんと見当が";
  const B = "何でも薄暗いじめじめした所でニャーニャー泣いていた事だけは記";
  const read = (items: RawItem[]) => {
    const page = turnVerticalPage(itemsPage(items))?.page ?? itemsPage([]);
    return buildLines(cleanRuns(page), 0).map((l) => l.text);
  };

  it("keeps a page number under a column out of its line (should fire)", () => {
    // Under the longer column, a line pitch and a little past its last glyph.
    const foot = 60 + [...B].length * 1.05 * SIZE;
    const pageNo = pageItem("22", 340, foot + 2 * SIZE, box);
    const items = [...column(A, 360), ...column(B, 340), pageNo];
    const turned = turnVerticalPage(itemsPage(items))?.page.items ?? [];
    // It keeps its upright place under the turned page's columns, not the end of a line.
    const no = turned.find((i) => i.text === "22");
    expect(no?.x).toBeCloseTo((340 * 595) / 420);
    expect(read(items).slice(0, 2)).toEqual([A, B]);
  });
  it("keeps it out when it is set just under a stop hung below the column (should fire)", () => {
    const foot = 60 + [...B].length * 1.05 * SIZE;
    // The stop takes the cell past the column's last letter; the number starts just under it.
    const pageNo = pageItem("22", 340, foot + 2.15 * SIZE, box);
    const items = [...column(A, 360), ...column(`${B}。`, 340), pageNo];
    const no = turnVerticalPage(itemsPage(items))?.page.items.find((i) => i.text === "22");
    expect(no?.x).toBeCloseTo((340 * 595) / 420);
    expect(read(items).slice(0, 2)).toEqual([A, `${B}。`]);
  });
  it("keeps a number set across inside a column in its line (should not fire)", () => {
    const rest = "回の会議が開かれた。そこで生れたかとんと見当がつかぬ。";
    const num = pageItem("22", 360, 60 + 2 * 1.05 * SIZE, box);
    const got = read([
      ...column("第", 360),
      num,
      ...column(rest, 360, 60 + 2 * 1.05 * SIZE),
      ...column(B, 340),
    ]);
    expect(got[0]).toBe(`第22${rest}`);
  });
  it("keeps note numbers at the head of every column in their lines (should not fire)", () => {
    // Each column opens with a number in brackets, so no letter stands above them.
    const notes = ["（７）", "（８）", "（９）"];
    const texts = notes.map((n, i) => `${n}${i === 1 ? B : A}`);
    const items = texts.flatMap((t, i) => column(t, 360 - 20 * i));
    const got = read(items);
    expect(got.slice(0, 3)).toEqual(texts);
    // …and past a blank cell before the note's text: still set on the column's line.
    const gapped = notes.flatMap((n, i) => [
      ...column(n, 360 - 20 * i),
      ...column(i === 1 ? B : A, 360 - 20 * i, 60 + 4 * 1.05 * SIZE),
    ]);
    const turned = turnVerticalPage(itemsPage(gapped))?.page.items ?? [];
    const head = turned.find((t) => t.text === "７");
    const body = turned.find((t) => t.text === "吾");
    expect(head?.baseline).toBeCloseTo(body?.baseline ?? Number.NaN);
  });
  it("keeps note numbers set across at the head of every column in their lines (should not fire)", () => {
    const step = 1.05 * SIZE;
    // Full-width brackets around half-width figures.
    for (const [open, close] of [["（", "）"]] as const) {
      const note = (n: string, body: string, x: number) => [
        ...column(open, x),
        pageItem(n, x, 60 + 2 * step, box),
        ...column(`${close}${body}`, x, 60 + 2 * step),
      ];
      const got = read([...note("11", A, 360), ...note("12", B, 340), ...note("13", A, 320)]);
      expect(got.slice(0, 3)).toEqual([
        `${open}11${close}${A}`,
        `${open}12${close}${B}`,
        `${open}13${close}${A}`,
      ]);
    }
  });
});
