import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { line, type RunSpec, stats } from "../../test/synthetic-lines.ts";
import { delimiterCodes } from "../extract/pdfjs.ts";
import { cleanRuns } from "./s2-characters.ts";
import { placeDelimiters } from "./s2-delimiters.ts";
import { buildLines } from "./s3-lines.ts";
import { inlineContent, inlineText } from "./s11-inline-styles.ts";

describe("W-1540 large delimiters", () => {
  function read(
    left: string,
    right: string,
    name = "ABCDEF+CMEX10",
    hanging = true,
    codes = left + right,
  ) {
    const code = left.charCodeAt(0);
    const top = 100 - (code < 8 ? 8.5 : code >= 18 && code < 26 ? 14.5 : 11.5);
    const bracket = (text: string, x: number) =>
      item(text, x, hanging ? top + 0.4 : 100, { font: "cm", width: 5, y: hanging ? top : 92 });
    const page = itemsPage([
      item("we obtain 1/", 30, 100, { width: 60 }),
      bracket(left, 90),
      item("x−1", 95, 100, { width: 15 }),
      bracket(right, 110),
      item(" in this case", 115, 100),
    ]);
    page.fonts.cm = { id: "cm", name, delimiterCodes: codes };
    const lines = buildLines(cleanRuns(page), 0);
    return inlineText(inlineContent(lines, stats())).replace(/ /g, "");
  }
  it.each([
    ["\u0000", "\u0001", "(x−1)"],
    ["\u0002\u0006", "\u0007\u0003", "[⌈x−1⌉]"],
    ["\u0004", "\u0005", "⌊x−1⌋"],
    ["\u0010", "\u0011", "(x−1)"],
    ["\u0012", "\u0013", "(x−1)"],
    ["\u0014", "\u0015", "[x−1]"],
    ["\u0016", "\u0017", "⌊x−1⌋"],
    ["\u0018", "\u0019", "⌈x−1⌉"],
    ["h", "i", "[x−1]"],
  ])("reads %j and %j on the row of their contents", (left, right, expected) => {
    expect(read(left, right)).toBe(`weobtain1/${expected}inthiscase`);
  });
  it("does not put parentheses around displaced scripts or half an expression", () => {
    function marked(...contents: RunSpec[]) {
      const l = line([{ text: "we obtain" }, ...contents]);
      const first = l.runs[1] as (typeof l.runs)[number];
      for (const run of l.runs) run.order *= 2;
      const markers = [
        { order: 1, text: "(", x: first.x - 5 },
        { order: l.runs.length * 2 - 1, text: ")", x: l.box.x + l.box.width },
      ];
      placeDelimiters(
        [l],
        markers.map(({ text, x, order }) => ({
          order,
          text,
          baseline: l.baseline,
          item: item(text, x, l.baseline, { width: 5 }),
        })),
      );
      return first.openBracket;
    }
    expect(marked({ text: "−1", script: "sub" }, { text: "−2", script: "sup" })).toBeUndefined();
    expect(marked({ text: "σ" }, { text: "(k)", script: "sup" }, { text: ")−y" })).toBeUndefined();
    expect(marked({ text: "σ(" }, { text: "k", script: "sup" })).toBeUndefined();
    expect(marked({ text: "σ" }, { text: "(k)", script: "sup" }, { text: "−y" })).toBe("(");
  });

  it("does not infer a bracket from letters, another face or unverified codes", () => {
    for (const name of ["CMEX10-Regular", "NotCMEX10", "CMMI10", "Times-Roman"]) {
      expect(read("h", "i", name)).not.toContain("[");
    }
    expect(read("h", "i", "CMEX10", false)).toContain("hx−1i");
    expect(read("h", "i", "CMEX10", true, "")).not.toContain("[");
    expect(read("(", ")", "CMEX10", true, "hi")).toContain("(x−1)");
  });

  it("does not disturb a display or transfer words across a column gutter", () => {
    const page = itemsPage([
      item("in the next column", 250, 100),
      item(" ", 50, 100, { width: 200 }),
      item("max", 10, 100),
      item("\u0000", 25, 91.9, { font: "cm", y: 91.5 }),
      item("x−1", 30, 100),
      item("\u0001", 45, 91.9, { font: "cm", y: 91.5 }),
    ]);
    page.fonts.cm = { id: "cm", name: "CMEX10", delimiterCodes: "\u0000\u0001" };
    const measured = buildLines(cleanRuns(page), 0);
    delete page.fonts.cm.delimiterCodes;
    expect(measured).toEqual(buildLines(cleanRuns(page), 0));
  });
  it("leaves an unpaired delimiter untouched", () => {
    expect(read("h", "x")).not.toContain("[");
  });

  it("requires an unambiguous original slot, ignoring other fonts", () => {
    const glyphs = [
      { font: "a", text: "h", originalCharCode: 104 },
      { font: "a", text: "i", originalCharCode: 105 },
      { font: "a", text: "h", originalCharCode: 164 },
      { font: "a", text: "\u0000", originalCharCode: 0 },
      { font: "other", text: "i", originalCharCode: 33 },
    ];
    expect(delimiterCodes(glyphs, "a", new Map([[0, "custom"]]))).toBe("i");
  });
  it("keeps prose inside a displayed formula from qualifying as surrounding words", () => {
    const page = itemsPage([
      item("=", 10, 100),
      item("\u0000", 15, 91.9, { font: "cm", y: 91.5 }),
      item("all other terms", 20, 100, { width: 75 }),
      item("\u0001", 95, 91.9, { font: "cm", y: 91.5 }),
    ]);
    page.fonts.cm = { id: "cm", name: "CMEX10", delimiterCodes: "\u0000\u0001" };
    expect(inlineText(inlineContent(buildLines(cleanRuns(page), 0), stats()))).not.toContain("(");
  });
  it("leaves line measurements and the source text intact while restoring a pair", () => {
    const page = itemsPage([
      item("the argument", 10, 100),
      item("\u0000", 70, 91.9, { font: "cm", y: 91.5 }),
      item("x", 75, 100),
      item("\u0001", 80, 91.9, { font: "cm", y: 91.5 }),
    ]);
    page.fonts.cm = { id: "cm", name: "CMEX10", delimiterCodes: "\u0000\u0001" };
    const lines = buildLines(cleanRuns(page), 0);
    const measured = lines.map(({ text, box }) => ({ text, box }));
    expect(inlineText(inlineContent(lines, stats()))).toContain("(x)");
    delete page.fonts.cm.delimiterCodes;
    expect(measured).toEqual(
      buildLines(cleanRuns(page), 0).map(({ text, box }) => ({ text, box })),
    );
  });
});
