import { describe, expect, it } from "vitest";
import { candidate, line, para, stats } from "../../test/stream.ts";
import type { Block, Line } from "../types.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";

const RIGHT = 350;
const set = (text: string, page: number, y: number, bold: boolean, right = RIGHT): Line => {
  const l = line(text, 0, y, { page, size: 12, bold });
  const runs = l.runs.map((r) => ({
    ...r,
    dir: /\p{Script=Latin}/u.test(text) ? ("ltr" as const) : ("rtl" as const),
  }));
  return { ...l, runs, box: { ...l.box, x: right - l.box.width } };
};
const head = (text: string, page: number) =>
  candidate([set(text, page, 100, true)], { align: undefined });
const body = (page: number) =>
  para(
    [0, 1, 2, 3].map((i) => set("نص الفقرة الطويل ".repeat(6).trim(), page, 200 + 15 * i, false)),
  );
const verse = (rows: string[], bold = true, rights = rows.map(() => RIGHT)): Block =>
  ({
    kind: "verse",
    id: "v",
    pageIndex: 2,
    box: { x: 50, y: 100, width: 300, height: 30 },
    lines: rows.map((r, i) => set(r, 2, 100 + 16 * i, bold, rights[i])),
    rows: rows.map((r) => [{ kind: "text", text: r }]),
  }) as Block;
const heads = (v: Block, before: Block[] = []) => {
  const out = settleHeadings({
    blocks: [
      head("مقدمة البحث", 1),
      body(1),
      ...before,
      v,
      body(2),
      head("خاتمة البحث", 3),
      body(3),
    ],
    outline: [],
    outlineUsable: false,
    stats: { ...stats(), bodySize: 12 },
  });
  return out.blocks.flatMap((b) => (b.kind === "heading" ? [inlinesText(b.content)] : []));
};

describe("W-1746 a section's title over its first subsection's, right to left", () => {
  const pair = ["قائمة المراجع", "المراجع بالعربية"];
  it("is two headings, not verse", () => {
    expect(heads(verse(pair))).toEqual(["مقدمة البحث", ...pair, "خاتمة البحث"]);
  });
  it("is two inside a page when the second has its own number", () => {
    const rows = ["2- تساؤلات الدراسة", "1-2 التساؤل الرئيس"];
    expect(heads(verse(rows), [body(2)])).toEqual(["مقدمة البحث", ...rows, "خاتمة البحث"]);
  });
  it("stays as it is inside a page with no number (should not fire)", () => {
    expect(heads(verse(pair), [body(2)])).toEqual(["مقدمة البحث", "خاتمة البحث"]);
  });
  it.each([
    ["in the body's weight", verse(pair, false)],
    ["of three lines", verse([...pair, "سطر ثالث"])],
    ["set to two edges", verse(pair, true, [RIGHT, RIGHT - 30])],
    ["with a line half the measure wide", verse([pair[0] as string, "كلمة ".repeat(12).trim()])],
    ["with a letter alone on a line", verse(["أ", pair[1] as string])],
    ["ending in a stop", verse([pair[0] as string, `${pair[1]}.`])],
    ["after a label's colon", verse([`${pair[0]}:`, pair[1] as string])],
    ["with the longer line first", verse([`${pair[1]} والأجنبية`, pair[0] as string])],
    ["set from left to right", verse(["List of works", "Works in English"])],
  ])("stays as it is %s (should not fire)", (_, v) => {
    expect(heads(v)).toEqual(["مقدمة البحث", "خاتمة البحث"]);
  });
});
