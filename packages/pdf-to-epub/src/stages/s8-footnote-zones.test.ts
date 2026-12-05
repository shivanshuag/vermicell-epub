import { describe, expect, it } from "vitest";
import { hasCorpus, realPages, truth } from "../../test/corpus.ts";
import { full, line, region, short, stack, stats, words } from "../../test/synthetic-lines.ts";
import { findNoteZone, noteOpen, startsWithNoteMarker } from "./s8-footnote-zones.ts";

const body = () => stack([full(words(60)), full(words(60)), short("ends here.")]);
const note = (items: Parameters<typeof stack>[0], y = 160) => stack(items, { y, lp: 10 });

describe("S8 note markers (W-33)", () => {
  it("accepts superscripts, symbols and numbers with punctuation", () => {
    expect(
      startsWithNoteMarker(
        line([
          { text: "1", script: "sup" },
          { text: "A note.", gap: "none" },
        ]),
      ),
    ).toBe(true);
    expect(startsWithNoteMarker(line("* See above."))).toBe(true);
    expect(startsWithNoteMarker(line("12. Ibid."))).toBe(true);
    expect(startsWithNoteMarker(line("a) Compare."))).toBe(true);
    expect(startsWithNoteMarker(line("A plain sentence."))).toBe(false);
  });
});

describe("S8 note zones", () => {
  const s = stats();
  it("splits small lines after a gap that start with a marker", () => {
    const notes = note([
      {
        c: [
          { text: "1", script: "sup", size: 6 },
          { text: "It is probable that no more", gap: "none" },
        ],
        s: { size: 8 },
      },
      { c: "was meant by those.", s: { size: 8 } },
    ]);
    const z = findNoteZone(0, [region([...body(), ...notes])], s);
    expect(z.notes.map((l) => l.text)).toEqual([
      "1It is probable that no more",
      "was meant by those.",
    ]);
    expect(z.regions[0]?.lines).toHaveLength(3);
    expect(noteOpen(z)).toBe(false);
  });
  it("needs a gap", () => {
    const notes = note([{ c: "1. A note.", s: { size: 8 } }], 136 + 2);
    expect(findNoteZone(0, [region([...body(), ...notes])], s).notes).toHaveLength(0);
  });
  it("needs a marker unless the previous page's note is open (W-74)", () => {
    const notes = note([{ c: "well as thoughts. Now in this sense", s: { size: 8 } }]);
    const lines = [...body(), ...notes];
    expect(findNoteZone(0, [region(lines)], s).notes).toHaveLength(0);
    const z = findNoteZone(0, [region(lines)], s, { previousNoteOpen: true });
    expect(z.notes).toHaveLength(1);
    expect(z.continuesNote).toBe(true);
    expect(noteOpen(z)).toBe(true); // still no sentence end
  });
  it("leaves a page of all small text alone", () => {
    const lines = stack([
      { c: "1. Small", s: { size: 8 } },
      { c: "text", s: { size: 8 } },
    ]);
    expect(findNoteZone(0, [region(lines)], s).notes).toHaveLength(0);
  });
});

describe.skipIf(!hasCorpus("hume"))("S8 on hume", () => {
  it("puts notes 1–5 in the note zones of pages 13–15", async () => {
    const { pages, stats: st } = await realPages("hume", 13, 15);
    let open = false;
    const zones = pages.map((p) => {
      const z = findNoteZone(p.page.index, p.regions, st, {
        previousNoteOpen: open,
        images: p.page.images,
      });
      open = noteOpen(z);
      return z;
    });
    const norm = (t: string) => t.replace(/[^\p{L}]/gu, "").toLowerCase();
    const noteText = norm(zones.flatMap((z) => z.notes.map((l) => l.text)).join(" "));
    const bodyText = norm(
      zones.flatMap((z) => z.regions.flatMap((r) => r.lines.map((l) => l.text))).join(" "),
    );
    for (const n of truth("hume").footnotes.notes.slice(0, 5))
      expect(noteText).toContain(norm(n.start));
    expect(bodyText).not.toContain(norm(truth("hume").footnotes.notes[0].start));
    expect(zones[1]?.continuesNote).toBe(true);
  });
});
