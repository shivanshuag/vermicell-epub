import { describe, expect, it } from "vitest";
import { line, para, stats } from "../../test/stream.ts";
import type { Block, OutlineEntry } from "../types.ts";
import { romanValue } from "./s14-chapter-series.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";

const LONG = "Some ordinary words of the text run on to the end of this printed line, and on";
const body = (page: number, lines = 25) =>
  para(Array.from({ length: lines }, (_, k) => line(LONG, 50, 100 + 12 * k, { page, width: 400 })));
const title = (text: string, page: number) => para([line(text, 60, 80, { page, width: 120 })]);
const run = (blocks: Block[], outline: OutlineEntry[] = []) =>
  settleHeadings({ blocks, outline, outlineUsable: outline.length > 0, stats: stats() });
const heads = (blocks: Block[]) =>
  blocks.flatMap((b) => (b.kind === "heading" ? [[b.level, inlinesText(b.content)]] : []));
const TITLES = ["I. The Harbour", "II. A Machine", "III. The Return", "IV. Explanation"];

describe("chapter titles set like the text (W-2129)", () => {
  it("reads roman numbers", () => {
    expect(["IV", "XIX", "XXXII", "XLIX"].map(romanValue)).toEqual([4, 19, 32, 49]);
    expect(romanValue("IIX")).toBeUndefined();
  });

  it("are headings when their numbers go up with a chapter's text between", () => {
    const r = run(TITLES.flatMap((t, k) => [title(t, k), body(k)]));
    expect(heads(r.blocks)).toEqual(TITLES.map((t) => [1, t]));
    expect(r.nav.map((e) => e.label)).toEqual(TITLES);
  });

  it("are cut off the paragraph they were run into, and no word is lost", () => {
    const joined = para([
      line("II. A Machine", 60, 80, { page: 1, width: 90 }),
      ...(body(1).lines ?? []),
    ]);
    const blocks = TITLES.flatMap((t, k) => (k === 1 ? [joined] : [title(t, k), body(k)]));
    const r = run(blocks);
    expect(heads(r.blocks)).toEqual(TITLES.map((t) => [1, t]));
    const at = r.blocks.findIndex((b) => b.id === joined.id);
    const rest = r.blocks[at + 1] as Block;
    expect(rest.kind === "paragraph" && inlinesText(rest.content).startsWith("Some ordinary")).toBe(
      true,
    );
  });

  it("take the second line of a title that had no room, or that is set in capitals", () => {
    const wide = "II. A Machine that the reader will not find in any of the older";
    const make = (first: string, second: string, width: number) =>
      TITLES.flatMap((t, k) =>
        k === 1
          ? [
              para([line(first, 50, 76, { page: k, width })]),
              para([line(second, 50, 88, { page: k, width: 60 })]),
              body(k),
            ]
          : [title(t, k), body(k)],
      );
    const second = (blocks: Block[]) => heads(run(blocks).blocks)[1]?.[1];
    expect(second(make(wide, "Books", 390))).toBe(`${wide} Books`);
    expect(second(make("II. A MACHINE FROM", "OLDER BOOKS", 120))).toBe(
      "II. A MACHINE FROM OLDER BOOKS",
    );
    // There was room for the word: a line of its own. A numbered section is one too.
    expect(second(make("II. A Machine", "Books", 120))).toBe("II. A Machine");
    expect(second(make(wide, "2.1 Introduction", 390))).toBe(wide);
  });

  it("stay lines of a list with nothing between them, and when only three", () => {
    expect(heads(run([...TITLES.map((t) => title(t, 0)), body(0)]).blocks)).toEqual([]);
    const three = TITLES.slice(0, 3).flatMap((t, k) => [title(t, k), body(k)]);
    expect(heads(run(three).blocks)).toEqual([]);
  });

  it("stay lines of a contents list, whatever stands between them", () => {
    const listed = TITLES.flatMap((t, k) => [
      title(`${t} ${".".repeat(20)} ${9 * k + 1}`, 0),
      body(0),
    ]);
    expect(heads(run(listed).blocks)).toEqual([]);
    // A summary with the chapters' names, then the chapters.
    const summary = TITLES.flatMap((t) => [title(t, 0), body(0, 20)]);
    const book = TITLES.flatMap((t, k) => [title(t, k + 1), body(k + 1, 40)]);
    const r = run([...summary, ...book]);
    expect(heads(r.blocks)).toEqual(TITLES.map((t) => [1, t]));
    expect(r.blocks.find((b) => b.kind === "heading")?.pageIndex).toBe(1);
  });

  it("keep a chapter word on a line of its own with the title under it", () => {
    const names = ["The Harbour", "A Machine", "The Return", "An Explanation"];
    const blocks = names.flatMap((t, k) => [
      para([
        line(`Chapter ${k + 1}`, 60, 80, { page: k, width: 60 }),
        line(t, 60, 92, { page: k, width: 160 }),
      ]),
      body(k),
    ]);
    const r = run(blocks);
    expect(heads(r.blocks)).toEqual(names.map((t) => [1, t]));
    expect(r.nav.map((e) => e.label)).toEqual(names.map((t, k) => `Chapter ${k + 1}: ${t}`));
  });

  it("drop the line break between the chapter word and its title", () => {
    const text = (t: string) => ({ kind: "text", text: t }) as const;
    const blocks = ["One Harbour", "Two Machines", "Three Returns", "Four Ends"].flatMap((t, k) => {
      const lines = [`Chapter ${k + 1}`, t].map((x, j) =>
        line(x, 60, 80 + 14 * j, { page: k, width: j ? 160 : 60 }),
      );
      const both = para(lines);
      if (both.kind === "paragraph")
        both.content = [text(`Chapter ${k + 1}`), { kind: "break" }, text(t)];
      return [both, body(k)];
    });
    const made = run(blocks).blocks.filter((b) => b.kind === "heading");
    expect(made).toHaveLength(4);
    for (const h of made) expect(h.kind === "heading" && h.content[0]?.kind).toBe("text");
  });

  it("stay whole when the block's text no longer opens with its first line", () => {
    const joined = para([
      line("II. A Mach", 60, 80, { page: 1, width: 90 }),
      ...(body(1).lines ?? []),
    ]);
    const first = joined.kind === "paragraph" ? joined.content[0] : undefined;
    if (first?.kind === "text") first.text = `II. A Longer Machine ${LONG}`;
    const blocks = TITLES.flatMap((t, k) => (k === 1 ? [joined] : [title(t, k), body(k)]));
    expect(heads(run(blocks).blocks).map(([, t]) => t)).toEqual(TITLES.filter((_, k) => k !== 1));
  });

  it("stay a contents list when its lines are rows", () => {
    const rows = (k: number): Block => {
      const p = title(`CHAPTER ${k + 1}`, 0);
      const row = (text: string) => [{ kind: "text" as const, text }];
      return {
        kind: "verse",
        id: `${p.id}-v`,
        pageIndex: 0,
        box: p.box,
        lines: p.lines,
        rows: [row(`CHAPTER ${k + 1}`), row(`Introduction ${".".repeat(20)} ${k + 1}-1`)],
      } as Block;
    };
    const blocks = [0, 1, 2, 3].flatMap((k) => [rows(k), body(k)]);
    expect(heads(run(blocks).blocks)).toEqual([]);
  });

  it("go under the parts of an outline that names only those", () => {
    const parts = ["The Old Town", "The New Town"];
    const blocks = [
      title(parts[0] as string, 0),
      ...TITLES.slice(0, 2).flatMap((t, k) => [title(t, k + 1), body(k + 1)]),
      title(parts[1] as string, 3),
      ...TITLES.slice(2).flatMap((t, k) => [title(t, k + 4), body(k + 4)]),
    ];
    const outline = parts.map((t, k) => ({
      title: t,
      target: { pageIndex: 3 * k, y: 70 },
      children: [],
    }));
    const r = run(blocks, outline);
    expect(r.nav.map((e) => [e.label, e.children.map((c) => c.label)])).toEqual([
      [parts[0], TITLES.slice(0, 2)],
      [parts[1], TITLES.slice(2)],
    ]);
  });
});
