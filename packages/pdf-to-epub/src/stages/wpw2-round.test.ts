// WP-W2 round: a column's measure with hanging punctuation and a caption beside its foot
// (W-460), verse breaks no word (W-461), outline entries that name files (W-462), an ornament
// after a label (W-463), short verse blocks as outline heads (W-464), a label extension after
// a section number (W-465), a run-in head is no colon head (W-467).

import { describe, expect, it } from "vitest";
import { candidate, para, line as sline, stats as sstats } from "../../test/stream.ts";
import { line, region, stack, stats } from "../../test/synthetic-lines.ts";
import type { Block, HeadingBlock, OutlineEntry } from "../types.ts";
import {
  brokenWord,
  measureEdge,
  reachesEdge,
  regionFrame,
  regionParagraphs,
} from "./s9-paragraphs.ts";
import { inlinesText, settleHeadings } from "./s14-headings.ts";

const words = (k: number, n: number) =>
  Array.from({ length: n }, (_, i) => ["alpha", "beta", "gamma", "delta", "omega"][(i + k) % 5])
    .join(" ")
    .replace(/^./, (c) => c.toUpperCase());

describe("W-460 a justified column's measure (WP-W2)", () => {
  // A justified column to 350; lines ending in a hyphen or a comma hang theirs about 3 pt past
  // it; two caption lines beside the column's foot run to 420.
  const column = () =>
    stack([
      ...Array.from({ length: 12 }, (_, k) => {
        const hang = k % 3 === 1 ? "-" : k % 3 === 2 ? "," : "";
        const text = `${words(k, 9)}${hang}`;
        // Every character is the same width; a hanging one sits past the measure.
        const per = (350 - 50) / (text.length - hang.length);
        return { c: text, s: { right: 350 + per * hang.length } };
      }),
      { c: "Its last line ends short.", s: {} },
      { c: "A caption set beside the foot of the column runs further", s: { right: 420 } },
      { c: "out than the column's measure does on its two lines here", s: { right: 420 } },
    ]);

  it("takes the edge most lines reach, hanging ends allowed (should fire)", () => {
    const lines = column();
    const tol = 1.5;
    const m = measureEdge(lines, tol);
    expect(m.right).toBeCloseTo(350, 0);
    expect(m.count).toBeGreaterThanOrEqual(12);
    const hung = lines[1];
    expect(hung && reachesEdge(hung, 350, tol)).toBe(true);
    const frame = regionFrame(region(lines), stats());
    expect(frame.right).toBeCloseTo(350, 0);
    expect(frame.justified).toBe(true);
  });

  it("reads the column as prose, not verse", () => {
    const lines = column();
    const paras = regionParagraphs(region(lines), 0, stats());
    expect(paras.some((p) => p.kind === "verse")).toBe(false);
  });

  it("does not take a ragged column's few long lines for its measure (should not fire)", () => {
    const lines = stack(
      [300, 260, 330, 280, 240, 310, 270, 350, 290, 250].map((r, k) => ({
        c: words(k, Math.round((r - 50) / 30)),
        s: { right: r },
      })),
    );
    const m = measureEdge(lines, 1.5);
    expect(2 * m.count).toBeLessThan(lines.length);
  });

  it("keeps a stanza whose lines all end in punctuation as verse (should not fire)", () => {
    // Four lines of a ballad, alternately indented; three end in a comma or a stop a few
    // points apart, so each lies within a hang of the others.
    const lines = stack([
      { c: "I gave her one, they gave him two,", s: { x: 71, right: 225.8 } },
      { c: "You gave us three or more;", s: { x: 87.5, right: 207.8 } },
      { c: "They all returned from him to you,", s: { x: 71, right: 227.8 } },
      { c: "Though they were mine before.", s: { x: 87.5, right: 228.8 } },
    ]);
    const m = measureEdge(lines, 1.6);
    expect(m.plain).toBeLessThan(2);
    // Set between two prose paragraphs to the full measure.
    const prose = (y: number, k: number) =>
      stack(
        [
          { c: words(k, 9), s: { x: 65, right: 350 } },
          { c: words(k + 1, 9), s: { right: 350 } },
          { c: "and the paragraph ends here.", s: {} },
        ],
        { y },
      );
    const stanza = lines.map((l, k) =>
      line(l.text, { x: l.box.x, right: l.box.x + l.box.width, y: 150 + 12 * k }),
    );
    const all = [...prose(100, 0), ...stanza, ...prose(210, 2)];
    const paras = regionParagraphs(region(all), 0, stats());
    const verse = paras.filter((p) => p.kind === "verse");
    expect(verse.map((p) => p.lines.length)).toEqual([4]);
  });
});

describe("W-461 verse breaks no word (WP-W2)", () => {
  it("finds a word broken across two lines (should fire)", () => {
    expect(brokenWord(line("the column goes on to the end of the meas-"), line("ure here"))).toBe(
      true,
    );
  });
  it("leaves a dash or a capital after a hyphen (should not fire)", () => {
    expect(brokenWord(line("a line that ends in a dash -"), line("and goes on"))).toBe(false);
    expect(brokenWord(line("the north-"), line("South line"))).toBe(false);
  });
});

const body = (page: number, y = 200) =>
  para([
    sline("Some ordinary words of the body text run on.", 50, y, { page, width: 300 }),
    sline("and more of them.", 50, y + 12, { page }),
  ]);
const entry = (title: string, pageIndex: number, y?: number): OutlineEntry => ({
  title,
  target: { pageIndex, y },
  children: [],
});
const run = (blocks: Block[], outline: OutlineEntry[]) =>
  settleHeadings({ blocks, outline, outlineUsable: true, stats: sstats() });
const headings = (blocks: Block[]) => blocks.filter((b): b is HeadingBlock => b.kind === "heading");
const verse = (rows: string[], page: number, y: number): Block =>
  ({
    kind: "verse",
    id: `v${page}-${y}`,
    pageIndex: page,
    box: { x: 50, y, width: 300, height: 12 * rows.length },
    lines: rows.map((r, i) => sline(r, 50, y + 12 * i, { page })),
    rows: rows.map((r) => [{ kind: "text", text: r }]),
  }) as Block;

describe("W-462 outline entries that name files (WP-W2)", () => {
  const name = "FINAL ARTWORK TO CLIENT 12-8-21 FullSet_05192021 11-19-2021";
  it("takes long file names and their stems for no contents (should fire)", () => {
    const out = run(
      [0, 1, 2].flatMap((p) => [body(p)]),
      [entry(`${name}.pdf`, 0, 0), entry(`${name}_original.pdf`, 1, 0), entry(name, 2, 0)],
    );
    expect(out.source).not.toBe("outline");
  });
  it("keeps entries that are no file's stem (should not fire)", () => {
    const hs = ["Shelter in place", "Before you go", "After the event"].map((t, p) =>
      candidate([sline(t, 150, 100, { page: p + 1, size: 14 })]),
    );
    const out = run(
      [body(0), ...hs.flatMap((h, p) => [h, body(p + 1)])],
      [
        entry("Report 2021.pdf", 0, 0),
        entry("Shelter in place", 1, 95),
        entry("Before you go", 2, 95),
        entry("After the event", 3, 95),
      ],
    );
    expect(out.nav.map((e) => e.target)).toEqual(expect.arrayContaining(hs.map((h) => h.id)));
  });
});

describe("W-463 an ornament after a label (WP-W2)", () => {
  const long = (page: number, y: number) =>
    para([
      sline(
        "This paragraph runs on for long enough to be body text and not any kind of heading at all, with more than forty words in it so that the page it sits on is a page of text and never a title page, whatever else is on it.",
        50,
        y,
        { page, width: 300 },
      ),
    ]);
  const names = ["one", "two", "three"];
  it("joins the title under a label that ends in an ornament (should fire)", () => {
    const blocks = [0, 1, 2].flatMap((p) => [
      candidate([sline(`SECTION ${["I", "II", "III"][p]} �`, 150, 100, { page: p, size: 20 })]),
      verse(["INTRO DUCTION TO", `THE PART ${names[p]?.toUpperCase()}`], p, 130),
      long(p, 300),
    ]);
    const out = run(
      blocks,
      [0, 1, 2].map((p) =>
        entry(`Section ${["I", "II", "III"][p]} · Introduction to the part ${names[p]}`, p, 100),
      ),
    );
    expect(out.rules["W-341"]).toBe(3);
  });
});

describe("W-464 a short verse block as the head an outline names (WP-W2)", () => {
  it("takes a title S9 set as verse for the entry's heading (should fire)", () => {
    const v = verse(["THE SHAPE OF", "THE WORK AND", "ITS PLACES IN", "THE CITY"], 1, 100);
    const out = run(
      [body(0), v, body(1, 200)],
      [entry("The Shape of the Work and Its Places in the City", 1, 95)],
    );
    const h = headings(out.blocks);
    expect(h.map((x) => x.id)).toEqual([v.id]);
    expect(inlinesText(h[0]?.content).trim()).toBe(
      "THE SHAPE OF THE WORK AND ITS PLACES IN THE CITY",
    );
  });
  it("leaves a long verse block alone (should not fire)", () => {
    const rows = Array.from({ length: 6 }, (_, k) => `the line of a poem that runs ${k}`);
    const v = verse(rows, 1, 100);
    const out = run([body(0), v, body(1, 200)], [entry("The line of a poem", 1, 95)]);
    expect(out.blocks.some((b) => b.id === v.id && b.kind === "verse")).toBe(true);
  });
});

describe("W-465 a label extension after a section number (WP-W2)", () => {
  it("labels the entry with the whole head (should fire)", () => {
    const a = para([
      sline("2.3 Empirical example: shifting frames in the context", 50, 100, {
        page: 1,
        size: 13,
      }),
    ]);
    const out = run([body(0), a, body(1, 200)], [entry("Empirical example", 1, 95)]);
    expect(out.nav[0]?.label).toBe("2.3 Empirical example: shifting frames in the context");
  });
  it("keeps the entry's label when the entry has its own number (should not fire)", () => {
    const a = para([
      sline("2.3 Empirical example: shifting frames in the context", 50, 100, {
        page: 1,
        size: 13,
      }),
    ]);
    const out = run([body(0), a, body(1, 200)], [entry("3.1 Empirical example", 1, 95)]);
    expect(out.nav[0]?.label).not.toBe("2.3 Empirical example: shifting frames in the context");
  });
  it("still extends a letter bookmark with the whole head (should fire)", () => {
    // A glossary's letter over its first term, one heading (W-44's label and title).
    const term = sline("Common Gateway Interface", 50, 100, { page: 1, size: 13 });
    const a = candidate([sline("C", 50, 80, { page: 1, size: 17 }), term], {
      label: [{ kind: "text", text: "C" }],
      content: [{ kind: "text", text: "Common Gateway Interface" }],
    });
    const out = run([body(0), a, body(1, 200)], [entry("C", 1, 75)]);
    expect(out.nav[0]?.label).toBe("C Common Gateway Interface");
  });
});

describe("W-467 a run-in head is no colon head (WP-W2)", () => {
  it("leaves a long paragraph that opens with the entry's words a paragraph (should not fire W-445)", () => {
    const p = para([
      sline("Purpose: the survey measured how often the young women of the region used", 50, 100, {
        page: 1,
      }),
      sline("any modern method, and which of their traits went with its use, across the", 50, 112, {
        page: 1,
      }),
      sline("two districts that took part in the study.", 50, 124, { page: 1 }),
    ]);
    const out = run([body(0), body(1, 60), p, body(2)], [entry("Purpose:", 1, 95)]);
    const h = headings(out.blocks)[0];
    expect(h && inlinesText(h.content).trim()).not.toMatch(/survey/);
  });
  it("still matches a head-sized text by its part before the colon (should fire W-445)", () => {
    const a = para([
      sline("2.3 Empirical example: shifting frames in the context", 50, 100, {
        page: 1,
        size: 13,
      }),
    ]);
    const out = run([body(0), a, body(1, 200)], [entry("Empirical example", 1, 95)]);
    expect(out.nav[0]?.target).toBe(a.id);
  });
});
