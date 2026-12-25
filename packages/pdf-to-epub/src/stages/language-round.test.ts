// Language round: CJK, Devanagari and Arabic rules (W-02, W-03, W-07, W-08, W-12, W-34, W-35,
// W-40, W-41, W-42, W-43, W-52, W-59, W-72, W-109, and the new W-119…W-122).
import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { sampleBook } from "../../test/book.ts";
import { item, itemsPage } from "../../test/items.ts";
import { run } from "../../test/lines.ts";
import { region, stats, line as synthLine } from "../../test/synthetic-lines.ts";
import { writeEpub } from "../epub/writer.ts";
import { applyActualText, dropClusterCopies, lostNonJoiners } from "../extract/pdfjs.ts";
import { convertPdf } from "../index.ts";
import type {
  Box,
  ExtractorSession,
  Line,
  PageKind,
  PageTriage,
  PageZones,
  RawItem,
} from "../types.ts";
import { fontStyle } from "./fonts.ts";
import { scriptSignals, triagePage } from "./s1-page-triage.ts";
import { cleanRuns, cleanText } from "./s2-characters.ts";
import { markSmallCaps } from "./s2-smallcaps.ts";
import { buildLines } from "./s3-lines.ts";
import { brokenTextLayer, triageBook } from "./s4-book-triage.ts";
import { buildParagraphs, endsSentenceText, sceneSymbol } from "./s9-paragraphs.ts";
import { buildLexicon, decideHyphen } from "./s13-hyphenation.ts";
import { digitValue } from "./s15-footnotes.ts";
import {
  firstWord,
  isAllCaps,
  isScriptChapter,
  isScriptLabel,
  joinsWithoutSpace,
  wordCount,
} from "./scripts.ts";

describe("script helpers", () => {
  it("W-40: no join space between CJK characters or beside CJK punctuation", () => {
    expect(joinsWithoutSpace("我們", "之間")).toBe(true);
    expect(joinsWithoutSpace("他說：", "Hello")).toBe(true);
    expect(joinsWithoutSpace("the", "end")).toBe(false);
    expect(joinsWithoutSpace("拉到", "S")).toBe(false);
  });
  it("W-42: all caps needs cased letters; CJK counts half a word per character", () => {
    expect(isAllCaps("CHAPTER ONE")).toBe(true);
    expect(isAllCaps("一件小事")).toBe(false);
    expect(isAllCaps("अध्याय")).toBe(false);
    expect(wordCount("一件小事")).toBe(2);
    expect(wordCount("The Storm")).toBe(2);
  });
  it("W-34: the next word of a CJK line is its first character", () => {
    expect(firstWord("我從鄕下跑到京城裏")).toBe("我");
    expect(firstWord("next words here")).toBe("next");
  });
  it("W-43: chapter labels in Chinese, Hindi and Arabic", () => {
    for (const t of ["第一章", "第十二回", "第3話", "अध्याय १", "भाग 2", "الفصل الأول", "الباب ٣"]) {
      expect(isScriptLabel(t), t).toBe(true);
    }
    expect(isScriptChapter("第一章 孔乙己")).toBe(true);
    expect(isScriptChapter("अध्याय १: बड़े घर की बेटी")).toBe(true);
    expect(isScriptChapter("第一個人走了")).toBe(false);
    expect(isScriptLabel("第一章 孔乙己")).toBe(false);
  });
});

describe("S1 signals (W-02, W-03)", () => {
  const base = (items: ReturnType<typeof item>[]) => triagePage(itemsPage(items));
  it("W-02: Devanagari vowel signs count as letters", () => {
    const t = base([item("हिन्दी में किताबें पढ़ी जाती हैं और लोग उन्हें प्यार करते हैं", 50, 100)]);
    expect(t.letters / t.chars).toBeGreaterThan(0.8);
  });
  it("W-03: stacked upright CJK glyphs are vertical text", () => {
    const column = [..."縦書きの文章です"].map((c, i) => item(c, 300, 100 + 11 * i, { width: 10 }));
    expect(base(column).verticalChars).toBeGreaterThan(0);
    const row = [..."横書きの文章です"].map((c, i) => item(c, 50 + 10 * i, 100, { width: 10 }));
    expect(base(row).verticalChars).toBe(0);
  });
  it("W-03: zero-width letters are counted", () => {
    const t = base([item("ب", 50, 100, { width: 0 }), item("كتاب", 60, 100)]);
    expect(t.zeroWidthLetters).toBe(1);
  });
  it("W-03: Devanagari matra order and odd Latin words", () => {
    expect(scriptSignals("किताब हिन्दी").badMatras).toBe(0);
    expect(scriptSignals("िकताब ि").badMatras).toBe(2);
    const legacy = scriptSignals("dk,dkM Hkh vkSj gS");
    expect(legacy.oddLatinWords).toBeGreaterThanOrEqual(2);
    expect(scriptSignals("an ordinary English sentence").oddLatinWords).toBe(0);
  });
});

function triage(extra: Partial<PageTriage>, kind: PageKind = "text"): PageTriage {
  return {
    index: 0,
    kind,
    chars: 1000,
    letters: 800,
    garble: { replacement: 0, privateUse: 0, control: 0, unmapped: 0 },
    mathChars: 0,
    verticalRuns: 0,
    verticalChars: 0,
    largestImageArea: 0,
    imageArea: 0,
    ...extra,
  };
}
const signals = { devanagari: 0, badMatras: 0, latinLetters: 0, latinWords: 0, oddLatinWords: 0 };

describe("W-121 broken text layer", () => {
  it("gives up on Devanagari with vowel signs out of order", () => {
    const pages = [triage({ script: { ...signals, devanagari: 1000, badMatras: 10 } })];
    const g = brokenTextLayer(pages, 800);
    expect(g?.code).toBe("broken-text");
    expect(g?.message).toContain("The PDF's text layer is broken");
    expect(brokenTextLayer([triage({ script: { ...signals, devanagari: 1000 } })], 800)).toBe(
      undefined,
    );
  });
  describe("a book with joined signs read only in part (W-1750)", () => {
    const line = "हिंदी में लिखी हुई एक किताब और उसकी कहानी जो सब लोग पढ़ते हैं";
    /** Twelve pages read from the fonts' tables, and the text the PDF itself gives. */
    const convert = (own: string, extra: Partial<RawItem>, unread?: string[]) => {
      const pages = (text: string, more: Partial<RawItem>) =>
        Array.from({ length: 12 }, (_, index) => ({
          ...itemsPage(
            Array.from({ length: 20 }, (_, i) =>
              item(text, 40, 60 + 14 * i, { width: 300, ...more }),
            ),
          ),
          index,
        }));
      const read = pages(line, {}).map((p) => ({ ...p, reread: true, ...(unread && { unread }) }));
      const session: ExtractorSession = {
        info: {
          pageCount: 12,
          marked: false,
          outline: [],
          metadata: { xmp: {} } as ExtractorSession["info"]["metadata"],
        },
        async *pages(_signal, ownText) {
          yield* ownText ? pages(own, extra) : read;
        },
        image: async () => undefined,
        close: async () => {},
      };
      return convertPdf(new Uint8Array(1), {
        extractor: { name: "synthetic", open: async () => session },
      });
    };
    const orphans = line.replaceAll("ि", " ि");
    it("stays refused when the PDF's own text is broken, whichever test says so", async () => {
      expect((await convert(orphans, {}, ["ि"])).gaveUp?.code).toBe("broken-text");
      expect((await convert(line, { width: 0 }, ["ि"])).gaveUp?.code).toBe("broken-text");
      const lost = line.replace(/\S+/g, (w) => (w.length > 4 ? "\ue000" : w));
      expect((await convert(lost, {}, ["ि"])).gaveUp?.code).toBe("garbled");
    });
    it("converts when that text is sound, or when every sign was read", async () => {
      const kept = await convert(line, {}, ["ि"]);
      expect(kept.gaveUp).toBeUndefined();
      expect(kept.report.dropped?.rules["W-1750"]).toMatchObject({ kind: "sign-in-part" });
      expect((await convert(orphans, {})).gaveUp).toBeUndefined();
    });
  });
  it("gives up on a legacy font only when the PDF says the book is not in Latin script", () => {
    const script = { ...signals, latinLetters: 790, latinWords: 200, oddLatinWords: 40 };
    expect(brokenTextLayer([triage({ script })], 800, "hi")?.code).toBe("broken-text");
    expect(brokenTextLayer([triage({ script })], 800, "en-US")).toBe(undefined);
    expect(brokenTextLayer([triage({ script })], 800)).toBe(undefined);
  });
  it("gives up when many letters have no width, and triageBook runs it", () => {
    const pages = [triage({ zeroWidthLetters: 50 })];
    expect(brokenTextLayer(pages, 800)?.code).toBe("broken-text");
    expect(triageBook({ pages, outline: [] }).giveUp?.rule).toBe("W-121");
    expect(brokenTextLayer([triage({ zeroWidthLetters: 1 })], 800)).toBe(undefined);
  });
});

describe("W-2131 letters of a joined script drawn one by one", () => {
  it("keeps the spaces round a word of one letter, and a big title whole", () => {
    // "نوع و سن", big, each letter an item, from the right.
    let x = 300;
    const items: RawItem[] = [];
    for (const ch of "نوع و سن") {
      x -= ch === " " ? 6 : 10;
      if (ch !== " ") items.push(item(ch, x, 100, { dir: "rtl", width: 10, size: 24 }));
    }
    for (let y = 200; y < 260; y += 14) items.push(item("ادبيات", 100, y, { dir: "rtl" }));
    expect(buildLines(cleanRuns(itemsPage(items)), 0)[0]?.text).toBe("نوع و سن");
  });
  it("reads a line of single letters with even gaps as one word", () => {
    const items = [..."ارا"].map((ch, k) => item(ch, 300 - 14 * k, 100, { dir: "rtl", width: 5 }));
    expect(buildLines(cleanRuns(itemsPage(items)), 0)[0]?.text).toBe("ارا");
  });
  it("does not take letters pulled wide for words of their own", () => {
    const items = [..."ارا"].map((ch, k) => item(ch, 300 - 11 * k, 100, { dir: "rtl", width: 5 }));
    items.push(item("ادبيات", 232, 100, { dir: "rtl", width: 40 }));
    expect(buildLines(cleanRuns(itemsPage(items)), 0)[0]?.text).toBe("ارا ادبيات");
  });
});

describe("W-119 ActualText", () => {
  const glyph = (str: string, x: number, width: number) => ({
    str,
    dir: "ltr",
    transform: [10, 0, 0, 10, x, 200],
    width,
    height: 10,
    fontName: "f",
    hasEOL: false,
  });
  const begin = { type: "beginMarkedContentProps", tag: "Span", id: null } as const;
  const end = { type: "endMarkedContent" } as const;
  type Entries = Parameters<typeof applyActualText>[0];

  it("replaces a span's glyphs with its ActualText", () => {
    const entries = [begin, glyph("\u0001", 100, 5), glyph("\u0002", 105, 6), end] as Entries;
    const out = applyActualText(entries, ["क्ष"]);
    const glyphs = out.filter((e) => "str" in e) as Array<{ str: string; width: number }>;
    expect(glyphs.map((g) => g.str)).toEqual(["क्ष"]);
    expect(glyphs[0]?.width).toBeCloseTo(11);
  });
  it("writes a non-joiner that only the ActualText of a blank glyph holds (W-2132)", () => {
    // A browser draws "می", the blank and "شود" letter by letter, from the left.
    const read = (x: number, actual: string) => {
      const entries = [glyph("ش", 100, 5), begin, end, glyph("ی", x, 5)] as Entries;
      const text = (out: Entries) => out.flatMap((e) => ("str" in e ? [e.str] : []));
      expect(text(lostNonJoiners(entries, [actual]))).toEqual(
        text(applyActualText(entries, [actual])),
      );
      return text(applyActualText(entries, [actual]));
    };
    expect(read(105, "\u200C")).toEqual(["ش", "ی\u200C"]);
    expect(read(110, "\u200C"), "a word space apart").toEqual(["ش", "ی"]);
    expect(read(105, "\u00AD"), "another sign").toEqual(["ش", "ی"]);
  });
  it("drops Typst's repeated clusters and leaves the page alone when counts disagree", () => {
    const entries = [
      begin,
      glyph("\u0001", 100, 5),
      end,
      begin,
      glyph("\u0002", 101, 5),
      end,
    ] as Entries;
    const out = applyActualText(entries, ["कि", "कि"]);
    expect(out.filter((e) => "str" in e).map((e) => (e as { str: string }).str)).toEqual(["कि"]);
    expect(applyActualText(entries, ["कि"])).toBe(entries);
  });
  it("drops a zero-width copy of a cluster's tail (changed in X4 round)", () => {
    const entries = [
      begin,
      glyph("\u0001", 161.14, 19.93),
      end,
      begin,
      glyph("\u0002", 178.98, 0),
      end,
    ] as Entries;
    const out = applyActualText(entries, ["बड़े", "ड़े"]);
    expect(out.filter((e) => "str" in e).map((e) => (e as { str: string }).str)).toEqual(["बड़े"]);
  });
  it("drops a zero-width copy drawn just past its cluster, where the nukta sits (X4 round)", () => {
    const pair = (gap: number) =>
      [
        begin,
        glyph("\u0001", 262.11, 4.36),
        end,
        begin,
        glyph("\u0002", 262.11 + 4.36 + gap, 0),
        end,
      ] as Entries;
    const strs = (e: Entries) =>
      applyActualText(e, ["ढे़", "ढे़"])
        .filter((x) => "str" in x)
        .map((x) => (x as { str: string }).str);
    expect(strs(pair(1.64))).toEqual(["ढे़"]);
    // Far past the cluster it is a letter of its own.
    expect(strs(pair(8))).toEqual(["ढे़", "ढे़"]);
  });
  it("drops zero-width cluster copies that come without ActualText (X4 round)", () => {
    const raw = (text: string, x: number, width: number) =>
      ({
        text,
        x,
        y: 190,
        width,
        height: 11,
        baseline: 200,
        size: 11,
        angle: 0,
        font: "f",
        dir: "ltr",
      }) as RawItem;
    const items = [
      raw("ब", 150.46, 5.58),
      raw("डे़", 156.04, 4.37),
      raw("डे़", 161.89, 0),
      raw("जो", 164.59, 10),
    ];
    expect(dropClusterCopies(items).map((i) => i.text)).toEqual(["ब", "डे़", "जो"]);
    // Latin letters and real repeats keep their place.
    const latin = [raw("a", 10, 5), raw("a", 15, 0)];
    expect(dropClusterCopies(latin)).toBe(latin);
    const dada = [raw("दा", 10, 5), raw("दा", 15, 5)];
    expect(dropClusterCopies(dada)).toBe(dada);
  });
});

describe("S2 and S3 (W-07, W-08, W-12, W-59, W-109)", () => {
  it("W-07: Kangxi radicals, radicals supplement and vertical forms become ideographs", () => {
    expect(cleanText("⼀個⼈")).toBe("一個人");
    expect(cleanText("⻑⺠")).toBe("長民");
    expect(cleanText("說︓")).toBe("說：");
  });
  it("W-08: spaces between CJK characters are letter-spacing", () => {
    expect(cleanText("老 太 太 。 信 是 早")).toBe("老太太。信是早");
    expect(cleanText("拉到 S 門")).toBe("拉到 S 門");
  });
  it("W-12: Arabic dots and Devanagari signs are never sub- or superscript", () => {
    const got = buildLines(
      cleanRuns(
        itemsPage([item("كتاب", 100, 100, { dir: "rtl" }), item("ب", 90, 103, { size: 7 })]),
      ),
      0,
    );
    expect(got.flatMap((l) => l.runs).some((r) => r.script)).toBe(false);
  });
  it("W-11: a squeezed CJK closing quote stays on its line", () => {
    const got = buildLines(
      cleanRuns(
        itemsPage([
          item("『是的。", 68.6, 100, { width: 40.2 }),
          item("』", 103.8, 100, { width: 10 }),
        ]),
      ),
      0,
    );
    expect(got.map((l) => l.text)).toEqual(["『是的。』"]);
  });
  it("W-59: SC in a CJK font name is Simplified Chinese", () => {
    expect(fontStyle({ id: "f", name: "NotoSerifCJKsc-Regular" }).smallCaps).toBe(false);
    expect(fontStyle({ id: "f", name: "SourceHanSans-SC" }).smallCaps).toBe(false);
    expect(fontStyle({ id: "f", name: "Minion-SC" }).smallCaps).toBe(true);
  });
  it("W-109: a Latin capital beside Han text is not small caps", () => {
    const out = markSmallCaps([
      run("剛近", 60, 100, { size: 10, font: "Song" }),
      run("S", 80, 100, { size: 7, font: "Song" }),
    ]);
    expect(out[1]?.style.smallCaps).toBe(false);
  });
  it("W-41: CJK text in a fixed-pitch font is not mono", () => {
    const page = itemsPage([item("我從鄕下跑到京城裏", 50, 100, { font: "m" })]);
    page.fonts = { m: { id: "m", name: "Courier-CJK" } };
    expect(cleanRuns(page).runs.some((r) => r.style.mono)).toBe(false);
  });
});

describe("S9, S13, S15", () => {
  it("W-35: CJK, Devanagari and Arabic sentence ends", () => {
    for (const t of ["他走了。", "『好！』", "वह चला गया।", "هل ذهب؟", "قال ذلك۔"]) {
      expect(endsSentenceText(t), t).toBe(true);
    }
    expect(endsSentenceText("他說，")).toBe(false);
  });
  it("W-68: a lone CJK full stop is not a scene break", () => {
    expect(sceneSymbol("。")).toBeUndefined();
    expect(sceneSymbol("* * *")).toBeTruthy();
  });
  it("W-52: a hyphen between Devanagari letters is kept", () => {
    const lex = buildLexicon([]);
    expect(decideHyphen("हाथी-", "घोड़ों", lex).join).toBe(false);
  });
  it("W-72: note numbers in any script's digits", () => {
    expect(digitValue("12")).toBe(12);
    expect(digitValue("१२")).toBe(12);
    expect(digitValue("٣")).toBe(3);
  });
  it("W-122: right-to-left paragraphs are found from the right edge", () => {
    // Mirror of an indented, justified paragraph: first lines end 15 pt short of the right
    // edge (the indent), last lines are short and flush right.
    const rtl = (l: Line): Line => ({
      ...l,
      dir: "rtl",
      runs: l.runs.map((r) => ({ ...r, dir: "rtl" })),
    });
    const lines = [
      synthLine("ا".repeat(57), { x: 50, y: 100, right: 335 }),
      synthLine("ب".repeat(60), { x: 50, y: 112, right: 350 }),
      synthLine("ج".repeat(20), { x: 250, y: 124 }),
      synthLine("د".repeat(57), { x: 50, y: 136, right: 335 }),
      synthLine("ه".repeat(60), { x: 50, y: 148, right: 350 }),
      synthLine("و".repeat(30), { x: 200, y: 160 }),
    ].map(rtl);
    const zones: PageZones = {
      pageIndex: 0,
      regions: [region(lines)],
      notes: [],
      continuesNote: false,
    };
    const ps = buildParagraphs(zones, stats());
    expect(ps.map((p) => p.lines.length)).toEqual([3, 3]);
    expect(ps.some((p) => p.attrs.align === "right")).toBe(false);
  });
  it("W-34: right-to-left lines beside a picture are measured against the measure there", () => {
    const line = (x: number, y: number): Line => {
      const l = synthLine("ب".repeat(Math.round((350 - x) / 5)), { x, y, right: 350 });
      return { ...l, dir: "rtl", runs: l.runs.map((r) => ({ ...r, dir: "rtl" })) };
    };
    const lines = Array.from({ length: 8 }, (_, k) => line(k < 5 ? 180 : 50, 100 + 12 * k));
    const zones: PageZones = {
      pageIndex: 0,
      regions: [region(lines)],
      notes: [],
      continuesNote: false,
    };
    const count = (obstacles: Box[]) => buildParagraphs(zones, stats(), obstacles).length;
    expect(count([{ x: 50, y: 80, width: 115, height: 74 }])).toBe(1);
  });
  it("W-34: a legend set flush left on a right-to-left page is no narrower measure", () => {
    const line = (x: number, right: number, y: number): Line => {
      const l = synthLine("بببب ".repeat(Math.round((right - x) / 25)).trim(), { x, y, right });
      return { ...l, dir: "rtl", runs: l.runs.map((r) => ({ ...r, dir: "rtl" })) };
    };
    const wide = [0, 1, 2, 3].map((k) => line(50, 350, 100 + 12 * k));
    const legend = [200, 230, 203, 245].map((right, k) => line(130, right, 170 + 12 * k));
    const zones: PageZones = {
      pageIndex: 0,
      regions: [region([...wide, ...legend])],
      notes: [],
      continuesNote: false,
    };
    const kinds = buildParagraphs(zones, stats(), []).map((p) => `${p.kind} ${p.lines.length}`);
    expect(kinds).toEqual(["prose 4", "verse 2", "verse 2"]);
  });
});

describe("W-122 EPUB direction", () => {
  it("writes dir=rtl and a right-to-left spine for Arabic", () => {
    const book = sampleBook();
    const epub = unzipSync(writeEpub({ ...book, metadata: { ...book.metadata, language: "ar" } }));
    const text = (p: string) => strFromU8(epub[p] as Uint8Array);
    expect(text("OEBPS/content.opf")).toContain('page-progression-direction="rtl"');
    const chapter = Object.keys(epub).find((p) => /ch\d+\.xhtml$/.test(p)) as string;
    expect(text(chapter)).toMatch(/<html[^>]*dir="rtl"/);
    expect(text(chapter)).toMatch(/<body[^>]*dir="rtl"/);
    const en = unzipSync(writeEpub(book));
    expect(strFromU8(en["OEBPS/content.opf"] as Uint8Array)).not.toContain("rtl");
  });
});
