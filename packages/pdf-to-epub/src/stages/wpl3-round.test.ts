// WP-L3 round: Hebrew table cells and number seams, Indic vowel signs (W-155 to W-157).

import { describe, expect, it } from "vitest";
import { item } from "../../test/items.ts";
import { bengali } from "../script/bengali.ts";
import { repeatedSignDropped, undoubleSigns } from "../script/devanagari.ts";
import { tamil } from "../script/tamil.ts";
import { scriptSignals } from "./s1-page-triage.ts";
import { cleanText, insertSpaces } from "./s2-characters.ts";

const run = (text: string, x: number, width: number) => ({
  ...item(text, x, 100, { width }),
  style: { bold: false, italic: false, mono: false, smallCaps: false, math: false },
  order: 0,
  dir: "rtl" as const,
});

describe("W-156: a Hebrew line parted at a number keeps its spaces", () => {
  it("takes a drawn space in a small gap between right-to-left runs as a word space", () => {
    // Read right to left: "בשנת" at the right, then "2021", then "התרחבה".
    const runs = [run("בשנת", 200, 30), run("2021", 169, 29.8), run("התרחבה", 121, 46.8)];
    const spaces = [
      { x: 199.3, y: 95, width: 0.3, height: 0 },
      { x: 168.2, y: 95, width: 0.3, height: 0 },
    ];
    const got = insertSpaces(runs, true, spaces);
    expect(got.map((r) => r.gapBefore)).toEqual(["none", "space", "space"]);
    // Without the drawn spaces, the same small gaps stay joined.
    expect(insertSpaces(runs, true).map((r) => r.gapBefore)).toEqual(["none", "none", "none"]);
  });
});

describe("W-157: Devanagari vowel signs mapped twice", () => {
  it("removes a sign given twice, the doubled consonant under a reph and U+FFFD pieces", () => {
    expect(undoubleSigns("कीी मूूल्य")).toBe("की मूल्य");
    expect(undoubleSigns("वर्षष कीी")).toBe("वर्ष की");
    expect(cleanText("मूूल्यांं � कन")).toBe("मूल्यांकन");
    expect(cleanText("वृद्धि� (एक")).toBe("वृद्धि (एक");
  });

  it("leaves correct text alone, a reph on a doubled consonant included", () => {
    for (const ok of ["किताब हिन्दी में", "धर्ममय", "उत्तर प्रदेश"]) expect(undoubleSigns(ok)).toBe(ok);
  });

  it("drops a repeat drawn as an item of its own", () => {
    expect(repeatedSignDropped("ता", "ा, ब")).toBe(", ब");
    expect(repeatedSignDropped("रिपोर्ट", "ट", true)).toBe("");
    expect(repeatedSignDropped("रिपोर्ट", "ट", false)).toBe("ट");
    expect(repeatedSignDropped("श्चि", "�")).toBe("");
    expect(repeatedSignDropped("the", "e", true)).toBe("e");
  });
});

describe("W-157: Bengali and Tamil vowel signs with nothing to sit on", () => {
  it("counts a sign after a consonant as placed, a two-part vowel's second part too", () => {
    expect(scriptSignals("தமிழ் கொடு பெண்").badIndicSigns ?? 0).toBe(0);
    expect(scriptSignals("বাংলা ভাষা কোথায়").badIndicSigns ?? 0).toBe(0);
    expect(tamil.orphanSign?.([..."கொ"], 1)).toBe(false);
  });

  it("counts a sign at a word start or after another sign", () => {
    const ta = scriptSignals("நற்ைாய் ைகாடு");
    expect(ta.badIndicSigns).toBe(3);
    expect(bengali.orphanSign?.([..." া"], 1)).toBe(true);
  });
});
