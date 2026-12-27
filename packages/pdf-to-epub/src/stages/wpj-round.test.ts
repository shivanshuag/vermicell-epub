// WP-J round: wrong quality-joins give-ups (W-84) and text lost as Artifact (W-05).
import { describe, expect, it } from "vitest";
import { first, full, region, short, stack, stats, words } from "../../test/synthetic-lines.ts";
import type { Block, PageZones } from "../types.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import { joinHealth } from "./s17-quality.ts";

const para = (text: string, extra: Partial<Block> = {}): Block =>
  ({
    kind: "paragraph",
    id: text.slice(0, 8),
    pageIndex: 0,
    content: [{ kind: "text", text }],
    ...extra,
  }) as Block;

describe("W-84 judges our joins only (WP-J)", () => {
  it("does not count a paragraph the printer began at the indent (should not fire)", () => {
    const h = joinHealth([
      para("ne la sua magrezza, e molte genti fé già viver grame,"),
      para("questa mi porse tanto di gravezza con la paura", { indented: true } as Partial<Block>),
    ]);
    expect(h.broken).toBe(0);
  });

  it("does not count entries of a list opening on the same word (should not fire)", () => {
    const h = joinHealth([
      para("instructor's solutions manual for A First Course in Probability by Ross"),
      para("instructor's solutions manual for A First Course in Abstract Algebra by Fraleigh"),
    ]);
    expect(h.broken).toBe(0);
  });

  it("still counts a sentence split between paragraphs (should fire)", () => {
    const h = joinHealth([
      para("the odd modes could not be"),
      para("resolved well under current experimental conditions."),
    ]);
    expect(h.broken).toBe(1);
  });
});

describe("W-36 (a) a double-spaced region keeps its lines together (WP-J)", () => {
  const zonesOf = (lines: ReturnType<typeof stack>): PageZones => ({
    pageIndex: 0,
    regions: [region(lines)],
    notes: [],
    continuesNote: false,
  });
  const manuscript = [
    first(words(56)),
    full(words(60)),
    full(words(60)),
    short("and it ends."),
    first(words(56)),
    full(words(60)),
    short("the end."),
  ];

  it("splits only at the indents when every step is the wide one (should fire)", () => {
    // A manuscript set at twice the pitch of the book's single-spaced references.
    const ps = buildParagraphs(zonesOf(stack(manuscript, { lp: 24 })), stats());
    expect(ps).toHaveLength(2);
  });

  it("still splits a spaced list of short entries (should not fire)", () => {
    const list = stack(["Alpha one.", "Beta two.", "Gamma three.", "Delta four."], { lp: 24 });
    expect(buildParagraphs(zonesOf(list), stats())).toHaveLength(4);
  });
});

describe("W-2450 double-spaced text beside single-spaced quotations", () => {
  const zonesOf = (lines: ReturnType<typeof stack>): PageZones => ({
    pageIndex: 0,
    regions: [region(lines)],
    notes: [],
    continuesNote: false,
  });
  /** A full line of N characters that opens on a word of its own, as lines of prose do. */
  const prose = (k: number, n = 60) =>
    `${["of", "and", "in", "that", "for"][k % 5]} ${words(n - 5)}`;
  const quoted = (text: string, y: number) => full(text, { x: 65, y });
  const quotation = (y: number) => [
    quoted("Another writer has said it at more length and more kindly", y),
    ...[1, 2, 3, 4].map((k) => quoted(words(54), y + 12 * k)),
    short("so it was.", { x: 65, y: y + 60 }),
  ];

  it("keeps the text's lines together and the quotation apart (should fire)", () => {
    const lines = stack(
      [
        first(words(56)),
        ...[0, 1, 2].map((k) => full(prose(k))),
        short("and it ends."),
        ...quotation(220),
        first(words(56), { y: 304 }),
        full("Nobody asked, and they went on with it as before and"),
        full(words(60)),
        short("the end."),
      ],
      { lp: 24 },
    );
    const texts = buildParagraphs(zonesOf(lines), stats()).map((p) => p.lines.length);
    expect(texts).toEqual([5, 6, 4]);
  });

  it("leaves a spaced list of entries that wrap at the closer step (should not fire)", () => {
    const entry = (name: string, y: number) => [
      full(`${name} ${words(50)}`, { y }),
      full(words(60), { y: y + 12 }),
    ];
    const lines = stack(
      ["Alpha", "Beta", "Gamma", "Delta"].flatMap((n, i) => entry(n, 100 + 36 * i)),
    );
    expect(buildParagraphs(zonesOf(lines), stats())).toHaveLength(4);
  });

  it("leaves a list whose full entries all open on the same word (should not fire)", () => {
    const entry = (k: number) => `answers to the exercises of ${words(28)} volume ${k}`;
    const lines = stack([...[1, 2, 3, 4, 5, 6].map((k) => full(entry(k))), ...quotation(260)], {
      lp: 24,
    });
    expect(buildParagraphs(zonesOf(lines), stats())).toHaveLength(7);
  });

  it("does not run a full quotation on into the text under it (should not fire)", () => {
    const lines = stack(
      [
        first(words(56)),
        ...[1, 2, 3, 4].map((k) => full(prose(k))),
        short("he wrote:"),
        ...[0, 1, 2, 3, 4, 5].map((k) => quoted(words(54), 244 + 12 * k)),
        full(words(60), { y: 328 }),
        short("the end."),
      ],
      { lp: 24 },
    );
    const sizes = buildParagraphs(zonesOf(lines), stats()).map((p) => p.lines.length);
    expect(sizes).toEqual([6, 6, 2]);
  });
});
