import { describe, expect, it } from "vitest";
import { leftToRightRuns } from "../stages/s3-lines.ts";
import { arabic } from "./arabic.ts";
import { bidiString } from "./bidi.ts";
import { reorderByGlyphs } from "./glyph-units.ts";
import { hebrew } from "./hebrew.ts";
import { latin } from "./latin.ts";
import {
  blockMarkup,
  dominantProfile,
  normaliseText,
  PROFILES,
  scriptOfLanguage,
} from "./registry.ts";

/** What pdf.js does to a chunk drawn glyph by glyph, left to right. */
const pdfjsItem = (visualGlyphs: string[]) => ({
  str: bidiString(visualGlyphs.join("")),
  dir: "rtl",
});

describe("W-142 glyph units (WP-L2)", () => {
  it("reverses a right-to-left chunk the way pdf.js does", () => {
    expect(bidiString("cba")).toBe("cba");
    // Arabic letters drawn left to right come back in reading order.
    expect(bidiString("بتث")).toBe("ثتب");
    // Digits inside right-to-left text keep their order.
    expect(bidiString("2019 بتثجحخ")).toBe("خحجثتب 2019");
  });

  it("keeps a lam-alef ligature's letters in reading order", () => {
    // "الإقليمي" drawn left to right: ي م ي ل ق [لإ] ا — the ligature is one glyph.
    const glyphs = ["ي", "م", "ي", "ل", "ق", "لإ", "ا"];
    const item = pdfjsItem(glyphs);
    expect(item.str).toBe("اإلقليمي"); // pdf.js alone: the ligature's letters swapped
    const [fixed] = reorderByGlyphs([item], glyphs);
    expect(fixed?.str).toBe("الإقليمي");
  });

  it("handles several words and other two-letter glyphs (lam-meem)", () => {
    // "المتاحة هذا" drawn left to right: ا ذ ه ␠ ة ح ا ت [لم] ا
    const glyphs = ["ا", "ذ", "ه", " ", "ة", "ح", "ا", "ت", "لم", "ا"];
    const item = pdfjsItem(glyphs);
    const [fixed] = reorderByGlyphs([item], glyphs);
    expect(fixed?.str).toBe("المتاحة هذا");
  });

  it("leaves items alone when the page has no multi-letter right-to-left glyph", () => {
    const items = [{ str: "abc", dir: "ltr" }, pdfjsItem(["ب", "ت"])];
    expect(reorderByGlyphs(items, ["a", "b", "c", "ب", "ت"])).toBe(items);
    // Latin ligatures ("fi") are not right-to-left glyphs.
    const latinItems = [{ str: "fine", dir: "ltr" }];
    expect(reorderByGlyphs(latinItems, ["fi", "n", "e"])).toBe(latinItems);
  });

  it("leaves an item it cannot find among the glyphs as pdf.js gave it", () => {
    const item = pdfjsItem(["ق", "لإ", "ا"]);
    const [same] = reorderByGlyphs([item], ["ب", "لإ", "ت"]);
    expect(same).toBe(item);
  });
});

describe("W-143 script profiles (WP-L2)", () => {
  it("lists each script once and makes Latin the identity", () => {
    expect(new Set(PROFILES.map((p) => p.code)).size).toBe(PROFILES.length);
    expect(latin.normalise("ﬁne Ünïcode")).toBe("ﬁne Ünïcode");
    expect(normaliseText("plain Latin text, 2019 – “quoted”")).toBe(
      "plain Latin text, 2019 – “quoted”",
    );
  });

  it("Arabic: presentation forms become base letters, lam-alef in reading order", () => {
    // ﻻ (U+FEFB, lam-alef isolated) and the shaped letters of "سلام".
    expect(arabic.normalise("ﺳﻼﻡ")).toBe("سلام");
    expect(arabic.normalise("ﻻ")).toBe("لا");
    // Honorifics stay one character.
    expect(arabic.normalise("ﷺ")).toBe("ﷺ");
    expect(normaliseText("ﺇﺻﺪار")).toBe("إصدار");
  });

  it("Hebrew: presentation forms become letters and points", () => {
    expect(hebrew.normalise("שׁ")).toBe("שׁ".normalize("NFKC"));
  });

  it("finds the dominant script of a block", () => {
    expect(dominantProfile("The quick brown fox").code).toBe("Latn");
    expect(dominantProfile("التقرير السنوي 2019").code).toBe("Arab");
    expect(dominantProfile("日本語のテキストです").code).toBe("Kana");
    expect(dominantProfile("中华人民共和国").code).toBe("Hani");
    expect(dominantProfile("한국어 문장").code).toBe("Hang");
    expect(dominantProfile("தமிழ்").code).toBe("Taml");
  });

  it("maps language tags to scripts", () => {
    expect(scriptOfLanguage("fa-IR")?.code).toBe("Arab");
    expect(scriptOfLanguage("he")?.code).toBe("Hebr");
    expect(scriptOfLanguage("en")).toBeUndefined();
  });
});

describe("W-144 block lang and dir (WP-L2)", () => {
  it("adds nothing for a block in the book's own script", () => {
    expect(blockMarkup("Plain English", "en")).toEqual({});
    expect(blockMarkup("نص عربي", "ar")).toEqual({});
    expect(blockMarkup("中国の漢字", "ja")).toEqual({});
  });

  it("tags a block in another script with its language and direction", () => {
    expect(blockMarkup("نص عربي", "en")).toEqual({ lang: "ar", dir: "rtl" });
    expect(blockMarkup("An English note", "ar")).toEqual({ dir: "ltr" });
    expect(blockMarkup("中文段落", "en")).toEqual({ lang: "zh" });
  });
});

describe("W-146 left-to-right runs in a right-to-left row (WP-L2)", () => {
  it("puts Latin words drawn as separate runs back in their order", () => {
    // Right to left: the Arabic word, then "2019", "Bank", "World" (rightmost first).
    const runs = [
      { text: "انظر", gapBefore: "none" as const },
      { text: "2019", gapBefore: "space" as const },
      { text: "Bank", gapBefore: "space" as const },
      { text: "World", gapBefore: "space" as const },
      { text: "تقرير", gapBefore: "space" as const },
    ];
    expect(leftToRightRuns(runs).map((r) => r.text)).toEqual([
      "انظر",
      "World",
      "Bank",
      "2019",
      "تقرير",
    ]);
  });

  it("reads two numbers either side of a kashida from the right, as printed", () => {
    // A table's number, chapter first: "(7 ـ 5)" with the 7 on the right.
    const runs = ["(", "7", "\u0640", "5", ")"].map((text) => ({
      text,
      gapBefore: "none" as const,
    }));
    expect(leftToRightRuns(runs)).toEqual(runs);
  });

  it("leaves rows without two left-to-right runs in a row unchanged", () => {
    const runs = [
      { text: "انظر", gapBefore: "none" as const },
      { text: "2019", gapBefore: "space" as const },
      { text: "تقرير", gapBefore: "space" as const },
    ];
    expect(leftToRightRuns(runs)).toEqual(runs);
  });
});
