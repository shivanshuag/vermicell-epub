import { describe, expect, it } from "vitest";
import { line, stats } from "../../test/synthetic-lines.ts";
import { inlineContent, inlineRows, inlineText } from "./s11-inline-styles.ts";

describe("S11 inline styles", () => {
  const s = stats();
  describe("W-1470 a maths letter and its script", () => {
    function sample(text: string, script: "sub" | "sup", math = true, gap = 1.5) {
      const l = line([
        { text, italic: true },
        { text: "2", size: 7, script },
      ]);
      const [base, index] = l.runs;
      if (!base || !index) throw new Error("missing runs");
      base.style.math = math;
      index.x = base.x + base.width + gap;
      return inlineContent([l], s);
    }
    it("keeps the index or power attached across the italic correction", () => {
      for (const script of ["sub", "sup"] as const) {
        expect(sample("P", script)).toEqual([
          { kind: "text", text: "P", style: { italic: true } },
          { kind: "text", text: "2", style: { [script]: true } },
        ]);
      }
    });
    it("keeps spaces before note markers in prose and across a full word gap", () => {
      expect(inlineText(sample("I", "sup", false))).toBe("I 2");
      expect(inlineText(sample("word", "sup", false))).toBe("word 2");
      expect(inlineText(sample("P", "sub", true, 2.5))).toBe("P 2");
      expect(inlineText(sample("log", "sup"))).toBe("log 2");
    });
  });

  describe("W-2581 inline function parentheses", () => {
    function indexedCall() {
      return line([
        { text: "Q" },
        { text: "j", script: "sub", size: 7, gap: "none" },
        { text: "(" },
        { text: "P", gap: "none" },
        { text: ") is the result" },
      ]);
    }

    it("keeps both parentheses against an indexed function and its argument", () => {
      expect(inlineContent([indexedCall()], s)).toEqual([
        { kind: "text", text: "Q" },
        { kind: "text", text: "j", style: { sub: true } },
        { kind: "text", text: "(P) is the result" },
      ]);
    });

    it("attaches a short parenthesized differential argument to its function", () => {
      const l = line([
        { text: "g" },
        { text: "(" },
        { text: "∂", gap: "none" },
        { text: "A", gap: "none" },
        { text: "k", script: "sub", size: 7, gap: "none" },
        { text: ")", gap: "none" },
      ]);
      expect(inlineText(inlineContent([l], s))).toBe("g(∂Ak)");
    });

    it("preserves prose, separate columns, wide gaps and unbalanced notation", () => {
      for (const change of [
        (l: ReturnType<typeof indexedCall>) => {
          delete l.runs[1]?.script;
        },
        (l: ReturnType<typeof indexedCall>) => {
          const run = l.runs[2];
          if (run) run.gapBefore = "tab";
        },
        (l: ReturnType<typeof indexedCall>) => {
          const run = l.runs[2];
          if (run) run.x += l.size;
        },
        (l: ReturnType<typeof indexedCall>) => {
          const run = l.runs[4];
          if (run) run.text = " is the result";
        },
        (l: ReturnType<typeof indexedCall>) => {
          const run = l.runs[3];
          if (run) run.text = "see above";
        },
        (l: ReturnType<typeof indexedCall>) => {
          l.dir = "rtl";
        },
      ]) {
        const l = indexedCall();
        change(l);
        expect(inlineText(inlineContent([l], s))).toMatch(/^Qj\s+\(/);
      }
    });
  });

  it("marks an italic phrase and merges across spaces", () => {
    const l = line([
      { text: "She was" },
      { text: "very", italic: true },
      { text: "tired", italic: true },
      { text: "indeed." },
    ]);
    expect(inlineContent([l], s)).toEqual([
      { kind: "text", text: "She was " },
      { kind: "text", text: "very tired", style: { italic: true } },
      { kind: "text", text: " indeed." },
    ]);
  });
  it("does not mark bold on a wholly bold paragraph (W-60)", () => {
    const l = line([
      { text: "CHAPTER", bold: true },
      { text: "I", bold: true },
    ]);
    expect(inlineContent([l], s)).toEqual([{ kind: "text", text: "CHAPTER I" }]);
  });
  it("keeps a wholly italic paragraph italic, but not when the body is italic", () => {
    const l = line([{ text: "To Mrs. Saville, England.", italic: true }]);
    expect(inlineContent([l], s)[0]).toMatchObject({ style: { italic: true } });
    expect(inlineContent([l], stats({ bodyItalic: true }))[0]).toEqual({
      kind: "text",
      text: "To Mrs. Saville, England.",
    });
  });
  it("never styles punctuation alone", () => {
    const l = line([{ text: "word" }, { text: ",", italic: true, gap: "none" }, { text: "more" }]);
    expect(inlineContent([l], s)).toEqual([{ kind: "text", text: "word, more" }]);
  });
  it("marks superscripts, mono and small caps", () => {
    const l = line([
      { text: "derived" },
      { text: "1", script: "sup", gap: "none" },
      { text: "printf", mono: true },
      { text: "Lord", smallCaps: true },
    ]);
    const out = inlineContent([l], s);
    expect(out).toContainEqual({ kind: "text", text: "1", style: { sup: true } });
    expect(out).toContainEqual({ kind: "text", text: "printf", style: { mono: true } });
    expect(out).toContainEqual({ kind: "text", text: "Lord", style: { smallCaps: true } });
  });
  it("W-60 (WP-F): a piece inside a word takes the word's style", () => {
    const l = line([
      { text: "identi" },
      { text: "fi", mono: true, gap: "none" },
      { text: "ed", gap: "none" },
      { text: "in" },
      { text: "Nature", italic: true },
      { text: "s", gap: "none" },
      { text: "code", mono: true },
    ]);
    expect(inlineContent([l], s)).toEqual([
      { kind: "text", text: "identified in " },
      { kind: "text", text: "Natures", style: { italic: true } },
      { kind: "text", text: " " },
      { kind: "text", text: "code", style: { mono: true } },
    ]);
  });
  it("W-60 (WP-F): a piece partly in a word splits at the word's edge", () => {
    const l = line([
      { text: "a b", bold: true },
      { text: "older", gap: "none" },
      { text: "claim" },
    ]);
    expect(inlineContent([l], s)).toEqual(
      [
        { kind: "text", text: "a" },
        { kind: "text", text: " bolder claim" },
      ].map((t, i) => (i === 0 ? { ...t, style: { bold: true } } : t)),
    );
  });
  it("joins an address over four lines, and not the sentence after it (W-2322)", () => {
    const lines = [
      "at https://example.org/files/shared/",
      "pdf/other/",
      "report.",
      "en.pdf. The",
      "next",
    ];
    expect(
      inlineText(
        inlineContent(
          lines.map((t) => line(t)),
          s,
        ),
      ),
    ).toBe("at https://example.org/files/shared/pdf/other/report.en.pdf. The next");
    const after = ["at https://example.org/files/", "a/report.", "in the next"];
    expect(
      inlineText(
        inlineContent(
          after.map((t) => line(t)),
          s,
        ),
      ),
    ).toBe("at https://example.org/files/a/report. in the next");
  });
  it("joins lines with a space, or a join marker at a hyphen (W-40)", () => {
    const out = inlineContent([line("a long"), line("line with a hy-"), line("phen")], s);
    expect(out).toEqual([
      { kind: "text", text: "a long line with a hy-" },
      { kind: "join", mark: "hyphen" },
      { kind: "text", text: "phen" },
    ]);
    expect(inlineText(out)).toBe("a long line with a hy-phen");
  });
  it("gives verse one span list per line", () => {
    const rows = inlineRows(
      [line("How doth"), line([{ text: "the" }, { text: "little", italic: true }])],
      s,
    );
    expect(rows).toHaveLength(2);
    expect(rows[1]).toContainEqual({ kind: "text", text: "little", style: { italic: true } });
  });
});

describe("W-1490 mathematical ellipses", () => {
  function read(text: string, math = true, mono = false) {
    const l = line([{ text, mono }]);
    const run = l.runs[0];
    if (!run) throw new Error("missing run");
    run.style.math = math;
    const result = inlineText(inlineContent([l], stats()));
    expect(run.text).toBe(text);
    expect(l.text).toBe(text);
    return result;
  }

  it("keeps each list ellipsis together with its comma", () => {
    expect(read(", . . . , x, . . . , y")).toBe(", …, x, …, y");
  });

  it("keeps the dots of a product at operator height", () => {
    expect(read("× · · · ×")).toBe("× ⋯ ×");
  });

  it("leaves prose, code, decimals, products and longer leaders alone", () => {
    const text = "a, . . . , b · · · c";
    expect(read(text, false)).toBe(text);
    expect(read(text, true, true)).toBe(text);
    const other = "1.25, . . . . , x · y · z · · · ·";
    expect(read(other)).toBe(other);
  });
});
