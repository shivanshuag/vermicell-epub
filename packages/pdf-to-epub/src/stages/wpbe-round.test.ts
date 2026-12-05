// WP-BE: other-language PDFs. W-1120 (kana marks unspaced; cell, note and caption lines join
// without a space in CJK), W-1121 (Thai keeps its spaces), W-1122 (contents titles in other
// scripts, labels in the book's language), W-1123 (other leader dots; right-to-left contents rows),
// W-1124 (Thai, Lao, Khmer and Myanmar paragraphs set ragged).
import { describe, expect, it } from "vitest";
import { line, run as lineRun } from "../../test/lines.ts";
import { candidate, para, line as sline, stats } from "../../test/stream.ts";
import { contentsLabel, notesLabel } from "../epub/labels.ts";
import { stylesheet } from "../epub/writer.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import type { Block, HeadingBlock, Line } from "../types.ts";
import { cleanText, insertSpaces } from "./s2-characters.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";
import { findContentsPages, isContentsTitle, linkContents, pageForLabel } from "./s16-contents.ts";
import { cleanLabel } from "./s18-assemble.ts";
import { linesToInlines } from "./s18-inlines.ts";
import { joinsWithoutSpace } from "./scripts.ts";

const text = (inl: ReturnType<typeof linesToInlines>) =>
  inl.map((i) => (i.kind === "text" ? i.text : "")).join("");

describe("W-1120: CJK joins in cells, notes and captions", () => {
  it("a kana word broken after or before the prolonged sound mark joins without a space", () => {
    expect(joinsWithoutSpace("グロ", "ーバル")).toBe(true);
    expect(joinsWithoutSpace("エネルギー", "を中心")).toBe(true);
    expect(joinsWithoutSpace("ｴﾈﾙｷﾞｰ", "ｦ")).toBe(true);
  });
  it("lines of a cell or note join as a paragraph's do", () => {
    const lines = [line("与膳食风险有关的健康和气候", 0, 100), line("变化成本", 0, 112)];
    expect(text(linesToInlines(lines))).toBe("与膳食风险有关的健康和气候变化成本");
    const head = [line("消費者物価指数", 0, 100), line("（除く生鮮食品）", 0, 112)];
    expect(text(linesToInlines(head))).toBe("消費者物価指数（除く生鮮食品）");
    const latin = [line("Consumer price", 0, 100), line("index", 0, 112)];
    expect(text(linesToInlines(latin))).toBe("Consumer price index");
    const dots = [line("Looking back now…", 0, 100), line("Daniel: Well", 0, 112)];
    expect(text(linesToInlines(dots))).toBe("Looking back now… Daniel: Well");
    const ja = [line("考える…", 0, 100), line("。そして", 0, 112)];
    expect(text(linesToInlines(ja))).toBe("考える…。そして");
  });
});

describe("W-1121: Thai keeps its spaces", () => {
  const run = (t: string, x: number, width: number) => ({
    ...lineRun(t, x, 100, { width }),
    gapBefore: undefined as never,
  });
  it("a space inside a Thai run parts phrases and stays; one between Han is letter-spacing", () => {
    expect(cleanText("วิสัยทัศน์ พันธกิจ")).toBe("วิสัยทัศน์ พันธกิจ");
    expect(cleanText("中 华 人 民")).toBe("中华人民");
  });
  it("a pen-move space beside Thai is a space; never before a following vowel sign", () => {
    const a = insertSpaces([run("ถนนราชดำเนินนอก", 0, 60), run("แขวง", 62.5, 20)]);
    expect(a[1]?.gapBefore).toBe("space");
    const b = insertSpaces([run("ณ", 0, 5), run("Anaheim", 7.5, 30)]);
    expect(b[1]?.gapBefore).toBe("space");
    const c = insertSpaces([run("ส", 0, 5), run("านัก", 7.5, 20)]);
    expect(c[1]?.gapBefore).toBe("none");
    expect(cleanText("ส านักงาน")).toBe("สานักงาน");
    const han = insertSpaces([run("中华", 0, 20), run("人民", 22.5, 20)]);
    expect(han[1]?.gapBefore).toBe("none");
  });
});

describe("W-1122: contents titles in other scripts, labels in the book's language", () => {
  it("knows the printed title in other scripts", () => {
    for (const t of [
      "目录",
      "目 录",
      "目錄",
      "目次",
      "차례",
      "목차",
      "สารบัญ",
      "المحتويات",
      "فهرست",
      "תוכן עניינים",
      "विषय सूची",
      "Περιεχόμενα",
    ])
      expect(isContentsTitle(t), t).toBe(true);
    expect(isContentsTitle("中国人民银行")).toBe(false);
  });
  it("takes the printed title as the block's title, kept as printed, not as its first entry", () => {
    const at = (t: string, x: number, y: number) => line(t, x, y, { pageIndex: 2 });
    const rows = [
      at("目录", 150, 50),
      at("第一章 总论 . . . . . . . . 3", 60, 80),
      at("第二章 方法 . . . . . . . . 17", 60, 95),
      at("第三章 结果 . . . . . . . . 30", 60, 110),
    ];
    const [page] = findContentsPages([{ index: 2, lines: rows, links: [] }]);
    expect(page?.title).toBe("目录");
    expect(page?.rows.map((r) => r.text)).toEqual(["第一章 总论", "第二章 方法", "第三章 结果"]);
    const he = [
      { ...at("תוכן עניינים", 150, 50), dir: "rtl" as const },
      { ...at("מבוא . . . . . . . . 3", 60, 80), dir: "rtl" as const },
      { ...at("שיטות . . . . . . . . 17", 60, 95), dir: "rtl" as const },
    ];
    const [hp] = findContentsPages([{ index: 2, lines: he, links: [] }]);
    expect(hp?.title).toBe("תוכן עניינים");
  });
  it("leaves an unprinted contents title unset, for the book's language to name", () => {
    const at = (t: string, x: number, y: number) => line(t, x, y, { pageIndex: 2 });
    const rows = [
      at("目录", 150, 50),
      at("第一章 总论 . . . . . . . . 3", 60, 80),
      at("第二章 方法 . . . . . . . . 17", 60, 95),
      at("第三章 结果 . . . . . . . . 30", 60, 110),
    ];
    const [found] = findContentsPages([{ index: 2, lines: rows, links: [] }]);
    // The same page with its title not found (drawn as a picture, say).
    const page = { ...found, title: undefined };
    const heads = [
      { id: "h1", pageIndex: 5, text: "第一章 总论" },
      { id: "h2", pageIndex: 19, text: "第二章 方法" },
      { id: "h3", pageIndex: 32, text: "第三章 结果" },
    ];
    const labels = Array.from({ length: 60 }, (_, i) => (i >= 2 ? String(i - 2) : ""));
    const out = linkContents(page as never, heads, { pageForNumber: pageForLabel(labels) });
    expect(out.block).toBeDefined();
    expect(out.block?.title).toBeUndefined();
  });
  it("names an unprinted contents title and the gathered notes in the book's language", () => {
    expect(contentsLabel("zh-CN")).toBe("目录");
    expect(contentsLabel("zh-TW")).toBe("目錄");
    expect(contentsLabel("he-IL")).toBe("תוכן עניינים");
    expect(contentsLabel("en")).toBe("Contents");
    expect(contentsLabel("de")).toBe("Contents");
    expect(notesLabel("ja")).toBe("注");
    expect(notesLabel("en-GB")).toBe("Notes");
    const html = renderBlocks(
      [
        {
          kind: "contents",
          id: "toc",
          pageIndex: 1,
          entries: [{ content: [{ kind: "text", text: "总论" }] }],
        },
      ] as never,
      { images: {}, language: "zh" },
    );
    expect(html).toContain("<h1>目录</h1>");
  });
});

describe("W-1122: W-765 counts Chinese and Japanese running text by wordCount", () => {
  const head = (t: string, page: number, y = 100, size = 14) =>
    candidate([sline(t, 150, y, { page, size })]);
  const prose =
    "今年以来我国经济持续恢复发展主要宏观指标处于合理区间经济保持较好发展态势韧性持续显现";
  const long = (page: number, y = 300) =>
    para([sline(prose, 50, y, { page, width: 300 }), sline(prose, 50, y + 12, { page })]);
  it("keeps a heading on a page of Chinese running text before a 目录 page", () => {
    const chapters = [0, 1, 2].flatMap((i) => [
      head(`第${i + 1}章`, 4 + i, 100, 20),
      long(4 + i, 200),
    ]);
    const blocks: Block[] = [
      head("内容摘要", 1, 100, 24),
      long(1),
      head("前言", 2, 100, 24),
      long(2),
      head("目录", 3, 100, 18),
      ...chapters,
    ];
    const out = settleHeadings({ blocks, outline: [], outlineUsable: false, stats: stats() });
    const heads = out.blocks
      .filter((b): b is HeadingBlock => b.kind === "heading")
      .map((h) => inlinesText(h.content));
    expect(heads).toContain("内容摘要");
  });
});

describe("W-1123: other leader dots; right-to-left contents rows", () => {
  const at = (t: string, x: number, y: number, extra: Partial<Line> = {}): Line => ({
    ...line(t, x, y, { pageIndex: 2 }),
    ...extra,
  });
  it("takes the page number after leaders of ellipses or middle dots", () => {
    const rows = [
      at("Оглавление", 150, 50),
      at("Введение………………………… 5", 60, 80),
      at("Глава 1……………………………… 12", 60, 95),
      at("제1절 지역적 기초여건 ·················· 27", 60, 110),
      at("「枝を接ぐ」･････････････ 31", 60, 125),
      at("Theorems, Lemmas, … . . . . . . . 54", 60, 140),
    ];
    const [page] = findContentsPages([{ index: 2, lines: rows, links: [] }]);
    expect(page?.rows.map((r) => [r.text, r.number])).toEqual([
      ["Введение", "5"],
      ["Глава 1", "12"],
      ["제1절 지역적 기초여건", "27"],
      ["「枝を接ぐ」", "31"],
      ["Theorems, Lemmas, …", "54"],
    ]);
    expect(cleanLabel("Введение……………… 5")).toBe("Введение");
    expect(cleanLabel("「枝を接ぐ」･････････")).toBe("「枝を接ぐ」");
  });
  it("reads a right-to-left row from its right edge: section number first, page number last", () => {
    const rtl = { dir: "rtl" as const };
    const rows = [
      at("תוכן עניינים", 300, 50, rtl),
      { ...at("הערכה מסכמת . . . . . . . . . . 5", 73, 80, rtl), row: 1, tabBefore: true },
      { ...at("1.", 330, 80, rtl), row: 1 },
      { ...at("ערוצי החשיפה לסיכון . . . . . . . 8", 73, 95, rtl), row: 2, tabBefore: true },
      { ...at("2.", 330, 95, rtl), row: 2 },
    ];
    const [page] = findContentsPages([{ index: 2, lines: rows, links: [] }]);
    expect(page?.rows.map((r) => [r.text, r.number])).toEqual([
      ["1. הערכה מסכמת", "5"],
      ["2. ערוצי החשיפה לסיכון", "8"],
    ]);
  });
});

describe("W-1124: Thai, Lao, Khmer and Myanmar paragraphs are set ragged", () => {
  const p = (t: string, align?: string) =>
    ({
      kind: "paragraph",
      id: "b1",
      pageIndex: 0,
      content: [{ kind: "text", text: t }],
      ...(align ? { align } : {}),
    }) as never;
  const render = (b: never, language = "th") => renderBlocks([b], { images: {}, language });
  it("marks a paragraph whose letters are mostly Thai or Lao, and styles the mark", () => {
    expect(render(p("ในปี 2565 นี้ หลาย ๆ หน่วยงาน (research article) ได้ร่วมมือกัน"))).toContain(
      'class="ragged"',
    );
    expect(render(p("ສະບາຍດີ ປະເທດລາວ"), "lo")).toContain('class="ragged"');
    expect(stylesheet()).toContain(".ragged { text-align: left; }");
  });
  it("leaves Latin and Chinese paragraphs and aligned ones alone", () => {
    expect(render(p("An English paragraph quoting สวัสดี once."), "en")).not.toContain("ragged");
    expect(render(p("今年以来，我国经济持续恢复发展。"), "zh")).not.toContain("ragged");
    expect(render(p("สารบัญ ของ รายงาน", "center"))).not.toContain("ragged");
  });
});
