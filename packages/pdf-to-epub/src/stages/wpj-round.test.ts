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
