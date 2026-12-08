// WP-BK round: digits and leaders in W-92's letter share (and W-450's rest), Thai marks and
// pieces (W-157).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import {
  repeatedThaiMarkDropped,
  settleDoubledTones,
  splitSaraAm,
  undoubleThaiMarks,
} from "../script/thai.ts";
import type { PageTriage } from "../types.ts";
import { triagePage } from "./s1-page-triage.ts";
import { cleanRuns, cleanText } from "./s2-characters.ts";
import { textLayerGiveUp, triageBook } from "./s4-book-triage.ts";

describe("W-450: the pages left over get no allowance for numerals", () => {
  const triage = (index: number, extra: Partial<PageTriage> = {}): PageTriage => ({
    index,
    kind: "text",
    chars: 1000,
    letters: 500,
    numerals: 300,
    garble: { replacement: 0, privateUse: 0, control: 0, unmapped: 0 },
    mathChars: 0,
    verticalRuns: 0,
    verticalChars: 0,
    largestImageArea: 0,
    imageArea: 0,
    ...extra,
  });
  it("converts a book of numbers whose fonts are right", () => {
    const pages = Array.from({ length: 10 }, (_, i) => triage(i));
    expect(triageBook({ pages, outline: [] }).giveUp).toBeUndefined();
  });
  it("gives up when some pages show wrong fonts and the rest are short of letters", () => {
    const pages = Array.from({ length: 10 }, (_, i) =>
      triage(i, i < 2 ? { zeroWidthLetters: 400 } : {}),
    );
    const t = triageBook({ pages, outline: [] });
    expect(t.giveUp?.rule).toBe("W-121");
    expect(t.pictured).toBeUndefined();
  });
});

describe("W-92: digits and dot leaders are no sign of a garbled text layer", () => {
  it("passes a statistics table in good text, full of numbers", () => {
    const rows = Array.from({ length: 12 }, (_, i) =>
      item(`年度 ${2010 + i} 人口 1,234,567 比率 12.34 指數 98.76`, 40, 60 + 14 * i),
    );
    const t = triagePage(itemsPage(rows));
    expect(t.letters / t.chars).toBeLessThan(0.6);
    expect(textLayerGiveUp([t])).toBeUndefined();
  });

  it("passes a contents page of dot leaders", () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      item(`第${i + 1}章 概要 …………………………………… ${10 * i + 3}`, 40, 60 + 14 * i),
    );
    expect(textLayerGiveUp([triagePage(itemsPage(rows))])).toBeUndefined();
  });

  it("counts digits in any script and leaders set close or spaced, not single stops", () => {
    const close = triagePage(itemsPage([item("Contents.......... 12", 40, 60)]));
    expect(close.numerals).toBe(12);
    const spaced = triagePage(itemsPage([item("Index . . . . . ๑๒", 40, 60)]));
    expect(spaced.numerals).toBe(7);
    const prose = triagePage(itemsPage([item("End. Then.. more, 3", 40, 60)]));
    expect(prose.numerals).toBe(1);
  });

  it("passes a parts list of spaced leaders to numbers", () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      item(`Bolt ${i + 1} . . . . . . . . . . . . . . 40${i}-${i}7`, 40, 60 + 14 * i),
    );
    const t = triagePage(itemsPage(rows));
    expect(t.letters / t.chars).toBeLessThan(0.6);
    expect(textLayerGiveUp([t])).toBeUndefined();
  });

  it("gives no allowance to a book with too little scripted text to judge by", () => {
    // pictures with a page number each and a short masthead: 6 text pages, 5 letters
    const first = triagePage(itemsPage([item("Vol 9 No 12 1983", 40, 60)]));
    const rest = Array.from({ length: 5 }, (_, i) =>
      triagePage(itemsPage([item(`${i + 2}`, 300, 560)])),
    );
    expect(textLayerGiveUp([first, ...rest])?.code).toBe("garbled");
  });

  it("still gives up on symbols that stand for letters", () => {
    const rows = Array.from({ length: 10 }, (_, i) =>
      item("#$%& *+=< >@^~ |{}[ ab ]/\\ 12", 40, 60 + 14 * i),
    );
    expect(textLayerGiveUp([triagePage(itemsPage(rows))])?.code).toBe("garbled");
  });
});

describe("W-157: Thai marks mapped twice and pieces mapped to U+FFFD", () => {
  it("keeps one of a doubled mark and drops a U+FFFD beside a Thai letter", () => {
    expect(undoubleThaiMarks("วันปีีสำคััญที่่�กำหนด")).toBe("วันปีสำคัญที่กำหนด");
    expect(undoubleThaiMarks("คำำนำำ")).toBe("คำนำ");
    expect(cleanText("�กับ ที่่�เรา")).toBe("กับ ที่เรา");
  });

  it("leaves Thai spelling alone", () => {
    for (const ok of ["ประเทศไทย", "เศรษฐกิจ", "น้ำ", "กิ่งก้าน", "ก็"])
      expect(undoubleThaiMarks(ok)).toBe(ok);
  });

  it("drops a piece item and a repeated mark across items", () => {
    expect(repeatedThaiMarkDropped("ที่", "�")).toBe("");
    expect(repeatedThaiMarkDropped("ที่", "่ยง")).toBe("ยง");
    expect(repeatedThaiMarkDropped("text", "�")).toBe("�");
    // a different mark after the letter is spelling ("ก" + "็" is not "ก็็")
    expect(repeatedThaiMarkDropped("ที่", "้ง")).toBe("้ง");
  });

  it("counts U+FFFD away from Thai and Devanagari as garble", () => {
    const page = itemsPage([item("Latin text � here", 40, 100), item("�", 120, 100)]);
    expect(triagePage(page).garble.replacement).toBe(2);
  });

  it("does not count Thai pieces as garble, nor keep them as text", () => {
    const items = [item("ที่", 40, 100), item("�", 55, 100, { width: 0 })];
    for (let i = 0; i < 4; i++) items.push(item("�", 55 + i, 100, { width: 0 }));
    items.push(item("สำคัญ", 60, 100));
    const page = itemsPage(items);
    expect(triagePage(page).garble.replacement).toBe(0);
    const text = cleanRuns(page)
      .runs.map((r) => r.text)
      .join("");
    expect(text).not.toContain("�");
  });

  it("gives a sara am drawn as a ring mapped to U+FFFD and sara aa", () => {
    expect(undoubleThaiMarks("จ�านวน น�าทฤษฎี")).toBe("จำนวน นำทฤษฎี");
    expect(undoubleThaiMarks("ร�่า")).toBe("ร่ำ");
    expect(splitSaraAm("ศึกษา จ�", "านวน")).toEqual(["ศึกษา จ", "ำนวน"]);
    expect(splitSaraAm("ศึกษา จ", "านวน")).toBeUndefined();
    const page = itemsPage([item("ศึกษา จ�", 40, 100), item("า", 90, 100), item("นวน", 95, 100)]);
    const text = cleanRuns(page)
      .runs.map((r) => r.text)
      .join("");
    expect(text).toBe("ศึกษา จำนวน");
  });

  it("settles a tone mark twice before sara aa by the page's fonts", () => {
    expect(undoubleThaiMarks("ว่่า")).toBe("ว่่า");
    expect(settleDoubledTones("ว่่า", true)).toBe("ว่า");
    expect(settleDoubledTones("น้้า ต่่า", false)).toBe("น้ำ ต่ำ");
    const run = (texts: string[]) =>
      cleanRuns(itemsPage(texts.map((t, i) => item(t, 40, 100 + 20 * i))))
        .runs.map((r) => r.text)
        .join(" ");
    expect(run(["ปีี วิิธีี", "ว่่าน้้า"])).toBe("ปี วิธี ว่าน้า");
    expect(run(["การแช่งน้้า", "ซ้้ารอย"])).toBe("การแช่งน้ำ ซ้ำรอย");
    expect(repeatedThaiMarkDropped("ซ้", "้ารอย", false)).toBe("ำรอย");
    expect(repeatedThaiMarkDropped("ว่", "่า", true)).toBe("า");
  });
});
