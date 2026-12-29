// A maths paper's second audit: a big radical's radicand bracketed (W-1380), scripts with no
// Unicode form as markup (W-1381), a fraction's ink (W-1382), a wrapped line nudged in
// (W-1383), a step opened by tall ink (W-1384), a line's baseline set by standing type
// (W-1385), a display row's closing piece (W-1386), display rows in no column (W-1387), a
// sum's lower limit beside its row (W-1388), a mark drawn over a letter (W-1389), a display
// between two list items (W-1390), a number whose row an earlier display took (W-1391).

import { describe, expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, page as linesPage, line as textLine, run as textRun } from "../../test/lines.ts";
import { full, region, stack, stats, words } from "../../test/synthetic-lines.ts";
import { escapeXml } from "../epub/xhtml.ts";
import type {
  Block,
  FloatRegion,
  ItemsPage,
  Line,
  ListBlock,
  PageLines,
  PathBox,
} from "../types.ts";
import { cleanRuns } from "./s2-characters.ts";
import { buildLines } from "./s3-lines.ts";
import { plainScripts, scriptPieces, scriptText } from "./s3-scripts.ts";
import { buildParagraphs } from "./s9-paragraphs.ts";
import {
  detectPageFloats,
  floatMetrics,
  frames,
  insertAt,
  rowMate,
  splitListAt,
} from "./s16-floats.ts";
import { linesToInlines } from "./s18-inlines.ts";

const bar = (x: number, y: number, width: number): PathBox => ({
  box: { x, y, width, height: 0.4 },
  stroke: true,
  fill: false,
});
const lines = (p: ItemsPage): Line[] => buildLines(cleanRuns(p), 0);
const texts = (p: ItemsPage): string[] => lines(p).map((l) => l.text);

describe("W-1380 a big radical's radicand is bracketed", () => {
  // "√(2/P)": an extension font's radical hanging from its top (its box under its baseline),
  // the rule over a stacked fraction whose bar lies under it.
  const page = (stacked: boolean) => {
    const p = itemsPage([
      item("the scale is", 50, 128, { width: 50 }),
      item("√", 104, 113, { width: 9, height: 22, y: 113 }),
      item("2", 114.5, 122, { size: 7, width: 3.5 }),
      item("P", 114, 133, { size: 7, width: 5 }),
      item("for all inputs here.", 126, 128, { width: 80 }),
    ]);
    p.paths = stacked ? [bar(113, 113.4, 9), bar(113.5, 125.5, 6)] : [bar(113, 113.4, 9)];
    return p;
  };

  it("brackets a stacked fraction under a hanging radical (should fire)", () => {
    const got = texts(page(true)).join(" | ");
    expect(got).toContain("√(2/P)");
  });

  it("leaves one symbol under the root unbracketed (should not fire)", () => {
    const p = itemsPage([
      item("the scale is", 50, 128, { width: 50 }),
      item("√", 104, 113, { width: 9, height: 22, y: 113 }),
      item("P", 113.5, 128, { width: 7 }),
      item("for all inputs here.", 124, 128, { width: 80 }),
    ]);
    p.paths = [bar(113, 117.4, 8)];
    const got = texts(p).join(" | ");
    expect(got).not.toContain("√(");
  });
});

describe("W-1381 a script with no Unicode form is markup", () => {
  it("marks the script, then writes it as a span (should fire)", () => {
    const t = `d${scriptText("K", "sub")}`;
    expect(t).not.toContain("_");
    expect(scriptPieces(t)).toEqual([{ text: "d" }, { text: "K", script: "sub" }]);
    const l = textLine("", 50, 100, { runs: [textRun(t, 50, 100)] });
    const got = linesToInlines([l]).flatMap((i) => ("text" in i ? [i] : []));
    expect(got.some((i) => i.text === "K" && i.style?.sub)).toBe(true);
    expect(got.map((i) => i.text).join("")).toBe("dK");
  });

  it("nests a script's own script, and writes text with no markup in the plain form", () => {
    const t = `E${scriptText(`D${scriptText("n", "sup").replace("ⁿ", scriptText("Q", "sup"))}`, "sub")}`;
    expect(scriptPieces(t)).toEqual([
      { text: "E" },
      { text: "D", script: "sub" },
      { text: "Q", script: "sup", outer: "sub" },
    ]);
    expect(plainScripts(`d${scriptText("K", "sub")}`)).toBe("d_K");
    expect(escapeXml(`a${scriptText("Qx", "sup")} < b`)).toBe("a^(Qx) &lt; b");
  });

  it("keeps a subscript's own subscript a level down (should fire)", () => {
    // "δ_{p ≤ p_I}": the subscript run's text holds its own marked subscript.
    const t = `p${scriptText("I", "sub")}`;
    const l = textLine("", 50, 100, { runs: [textRun(t, 50, 102, { script: "sub", size: 7 })] });
    const got = linesToInlines([l]).flatMap((i) => ("text" in i ? [i] : []));
    expect(got).toEqual([
      { kind: "text", text: "p", style: { sub: true } },
      { kind: "text", text: "I", style: { sub: true, inner: "sub" } },
    ]);
  });

  it("still writes a script Unicode has characters for as those (should not fire)", () => {
    expect(scriptText("2", "sup")).toBe("²");
    expect(scriptPieces("x²")).toEqual([{ text: "x²" }]);
  });
});

describe("W-1382 a fraction's terms are the line's ink", () => {
  // "K = 1/P U": the terms stand 0.4 em over and under the line's letters.
  const p = itemsPage([
    item("and set", 50, 128, { width: 30 }),
    item("K =", 84, 128, { width: 16 }),
    item("1", 102, 123, { size: 7, width: 3.5 }),
    item("P", 102, 134, { size: 7, width: 3.5 }),
    item("U and so on.", 108, 128, { width: 60 }),
  ]);
  p.paths = [bar(101.8, 125.5, 4)];

  it("keeps the terms' reach on the fraction's run (should fire)", () => {
    const run = lines(p)[0]?.runs.find((r) => r.text.includes("/"));
    expect(run?.ink).toBeDefined();
    expect(run?.ink?.top ?? 999).toBeLessThan(118);
    expect(run?.ink?.bottom ?? 0).toBeGreaterThan(134);
  });
});

describe("W-1383 a wrapped line nudged in goes on", () => {
  // A line that ran out of room ending no sentence, then the next line set 2 pt further in
  // (TeX's null-delimiter space before a fraction opening the line).
  const build = (nudge: number, end = "") => {
    const ls = stack([
      full(words(60)),
      full(`${words(56)} the right side${end}`),
      { c: `Q(x)/P is small ${words(40)}`, s: { x: 50 + nudge, right: 350 } },
      full(words(60, "ut enim ad minim veniam quis nostrud")),
    ]);
    return buildParagraphs(
      { pageIndex: 0, regions: [region(ls)], notes: [], continuesNote: false },
      stats(),
    );
  };

  it("keeps the nudged line in the paragraph (should fire)", () => {
    expect(build(2.4)).toHaveLength(1);
  });

  it("still starts a paragraph at an indent, or after a sentence's end (should not fire)", () => {
    expect(build(15)).toHaveLength(2);
    expect(build(2.4, ".")).toHaveLength(2);
  });
});

describe("W-1384 a step opened by tall ink", () => {
  // "… when the right hand side" then "Q(x)/P is small …", the step 6 pt wider than the
  // pitch because a fraction's terms reach under L1's letters.
  const build = (deep: number, end = "") => {
    const ls = stack([
      full(words(60)),
      full(`${words(56)} the side${end}`),
      full(`Q(x) is small ${words(44)}`),
      full(words(60, "ut enim ad minim veniam quis nostrud")),
    ]);
    const l1 = ls[1] as Line;
    const l2 = ls[2] as Line;
    for (const l of ls.slice(2))
      for (const r of [l, ...l.runs]) {
        r.baseline += 6;
        if ("y" in r) r.y += 6;
      }
    for (const l of ls.slice(2)) l.box.y += 6;
    // A fraction set on L1, its denominator reaching `deep` under the line's letters.
    const last = l1.runs.at(-1);
    if (last && deep) last.ink = { top: last.y, bottom: l1.baseline + deep };
    void l2;
    return buildParagraphs(
      { pageIndex: 0, regions: [region(ls)], notes: [], continuesNote: false },
      stats(),
    );
  };

  it("keeps a line opening with maths in the paragraph (should fire)", () => {
    expect(build(7)).toHaveLength(1);
  });

  it("still splits with no tall ink, or after a sentence's end (should not fire)", () => {
    expect(build(0)).toHaveLength(2);
    expect(build(7, ".")).toHaveLength(2);
  });
});

describe("W-1385 a line stands on its standing type", () => {
  // A row's closing piece cut off at a tab: two big brackets hanging from their tops, an
  // exponent, and a comma on the row's baseline.
  const page = (comma: boolean) =>
    itemsPage([
      item(")", 300, 110, { width: 5, height: 24, y: 110 }),
      item("2", 306, 112, { size: 7, width: 3.5 }),
      item("]", 311, 110, { width: 5, height: 24, y: 110 }),
      ...(comma ? [item(",", 318, 128, { width: 3 })] : []),
    ]);

  it("sets the line's baseline on the comma, not the brackets (should fire)", () => {
    const l = lines(page(true)).find((x) => x.text.includes(","));
    expect(l?.baseline).toBe(128);
    expect(l?.runs.find((r) => r.text.includes(","))?.script).toBeUndefined();
  });

  it("keeps the brackets' baseline when nothing else stands (should not fire)", () => {
    const l = lines(page(false))[0];
    expect(l?.baseline).toBe(110);
  });
});

describe("W-1386 a display row's closing piece", () => {
  const box = { x: 100, y: 200, width: 200, height: 40 };
  const row = textLine("a + b + c", 110, 220);

  it("takes a piece with no letter starting at the display's right edge (should fire)", () => {
    expect(rowMate(textLine(")²] ,", 298, 220.5, { width: 30 }), [row], box, 10)).toBe(true);
  });

  it("not a piece with letters, nor one starting further out (should not fire)", () => {
    expect(rowMate(textLine("and so", 298, 220.5, { width: 30 }), [row], box, 10)).toBe(false);
    expect(rowMate(textLine(")²] ,", 320, 220.5, { width: 30 }), [row], box, 10)).toBe(false);
  });
});

describe("W-1387 a display row with a hanging sign is in no column", () => {
  // Body text in one column, and three centred display rows of body size each holding a
  // hanging sum, reaching past the column's right, between the paragraphs.
  const build = (hanging: boolean) => {
    const ls: Line[] = [];
    let y = 60;
    for (let p = 0; p < 3; p++) {
      for (let k = 0; k < 8; k++) {
        y += 12;
        ls.push(textLine(bodyText(p, k, 84), 60, y));
      }
      y += 24;
      const runs = [
        textRun("∑", 200, y - 10, { width: 12, height: 16, y: y - 10 }),
        textRun("δ(p, q) f(p) g(q) + h(p) − h(q) = A(P, Q) + B", 214, y, { width: 380 }),
      ];
      if (!hanging) runs.shift();
      ls.push(textLine("", 200, y, { runs }));
      y += 12;
    }
    return ls;
  };

  it("measures no frame from the display rows (should fire)", () => {
    const ls = build(true);
    const fs = frames(ls, floatMetrics([linesPage(0, ls)]));
    expect(fs.some((f) => f.x >= 190 && f.x <= 220)).toBe(false);
  });

  it("still counts a row with no hanging sign (should not fire)", () => {
    const ls = build(false);
    const fs = frames(ls, floatMetrics([linesPage(0, ls)]));
    expect(fs.some((f) => f.x >= 190 && f.x <= 220)).toBe(true);
  });
});

describe("W-1388 a sum's lower limit begun beside its row", () => {
  // "∑ δ(p, q) f(p) = A" with its lower limit "p ∈ S ∩ P₂(2k)" in script type: S3 kept
  // "P₂(2k)" on the row as its scripts and left "p ∈ S" a line of its own, 4 pt before the row.
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
  const prose = (from: number, n: number, y: number): Line[] =>
    Array.from({ length: n }, (_, k) =>
      textLine(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
    );
  const build = (limit: number) => {
    const row = textLine("", 170, 240, {
      runs: [
        textRun("∑", 170, 230, { width: 14, height: 18, y: 230, style: maths }),
        textRun("P₂(2k)", 172, 240 + limit, { size: 7, width: 20, script: "sub", style: maths }),
        textRun("δ(p, q) f(p) g(q) = A", 196, 240, { width: 90, style: maths }),
      ],
    });
    const piece = textLine("p ∈ S", 151, 248, { size: 7, width: 15, style: maths });
    const p: PageLines = linesPage(0, [...prose(0, 14, 60), row, piece, ...prose(20, 14, 280)]);
    return detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "equation");
  };

  it("takes the piece on its scripts' baseline into the display (should fire)", () => {
    const got = build(8);
    expect(got).toHaveLength(1);
    expect(got[0]?.box.x ?? 999).toBeLessThanOrEqual(152);
  });

  it("not when no script of the row stands on the piece's baseline (should not fire)", () => {
    const got = build(-4);
    expect(got.some((f) => f.box.x <= 152)).toBe(false);
  });
});

describe("W-1391 a numbered row taken by the row above keeps its number", () => {
  // "= δ C_f" ends a row; its last step "= δ." stands to the right on the baseline of that
  // row's subscript, with the number "(42)" at the column's end. W-1388 takes the step into
  // the first row's display; the number goes with it.
  const maths = { bold: false, italic: true, mono: false, smallCaps: false, math: true };
  const prose = (from: number, n: number, y: number): Line[] =>
    Array.from({ length: n }, (_, k) =>
      textLine(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
    );
  const build = (step: boolean) => {
    const row = textLine("", 170, 240, {
      runs: [
        textRun("= δ C", 170, 240, { width: 40, style: maths }),
        textRun("f", 210, 244, { size: 7, width: 4, script: "sub", style: maths }),
      ],
    });
    const last = step
      ? [textLine("= δ.", 222, 244, { width: 22, style: maths })]
      : [textLine("= δ.", 222, 240, { width: 22, style: maths, row: 240 })];
    const num = textLine("(42)", 348, 244, { width: 18, row: step ? 244 : 240 });
    const p: PageLines = linesPage(0, [
      ...prose(0, 14, 60),
      row,
      ...last,
      num,
      ...prose(20, 14, 280),
    ]);
    return detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "equation");
  };

  it("gives the number to the display that took its row (should fire)", () => {
    const got = build(true);
    expect(got).toHaveLength(1);
    expect(got[0]?.number).toBe("42");
  });

  it("a row of its own keeps its number as before (should not fire)", () => {
    const got = build(false);
    expect(got.map((f) => f.number)).toContain("42");
  });
});

describe("W-1389 a mark drawn over a letter", () => {
  const page = (mark: string) =>
    itemsPage([
      item("if and only if p ∈", 50, 128, { width: 70 }),
      item("P", 123, 128, { width: 7 }),
      item(mark, 124, 128, { width: 3 }),
      item("(2k), interchanging the sums.", 131, 128, { width: 110 }),
    ]);

  it("keeps a lone ':' over a letter on the letter's line (should fire)", () => {
    expect(texts(page(":"))).toHaveLength(1);
  });

  it("still sets a letter overlapping another on a line of its own (should not fire)", () => {
    expect(texts(page("Q")).length).toBeGreaterThan(1);
  });
});

describe("W-1390 a display between two list items", () => {
  // Item 1 ends over a display; item 2 starts under it.
  const ln = (text: string, y: number) => textLine(text, 60, y);
  const list = (
    gap: number,
    one = [ln("• the first item ends in the sum", 100), ln("of two sets", 112)],
  ): ListBlock => {
    const two = [ln("• for any t we have all of it", 160 + gap), ln("and so on.", 172 + gap)];
    return {
      kind: "list",
      id: "p0-b1",
      pageIndex: 0,
      box: { x: 60, y: 90, width: 200, height: 90 + gap },
      lines: [...one, ...two],
      ordered: false,
      items: [
        { marker: "•", content: [{ text: "the first item" }], lines: one },
        { marker: "•", content: [{ text: "for any t" }], lines: two },
      ],
    } as unknown as ListBlock;
  };
  const float = (y: number): FloatRegion =>
    ({
      id: "float-p0-1",
      kind: "equation",
      pageIndex: 0,
      box: { x: 100, y, width: 160, height: 30 },
    }) as unknown as FloatRegion;

  it("splits the list round the display (should fire)", () => {
    const got = splitListAt([list(0)] as Block[], float(118));
    expect(got).toHaveLength(2);
    expect((got[0] as ListBlock).items).toHaveLength(1);
    expect((got[1] as ListBlock).items[0]?.content[0]).toMatchObject({ text: "for any t" });
    expect(got[1]?.id).not.toBe(got[0]?.id);
  });

  const wrapped = (lead: string) => list(0, [ln(lead, 100), ln("given by", 112)]);

  it("keeps a centred equation after an item ending in a short wrap (should fire)", () => {
    const f = float(118);
    f.box.x = 130;
    const got = splitListAt([wrapped("• the load at the terminals is")], f);
    expect(got).toHaveLength(2);
    expect(insertAt(got, f)).toBe(1);
  });

  it("keeps a short first item's equation ahead of the next one (should fire)", () => {
    const f = float(118);
    f.box = { ...f.box, x: 130, width: 60 };
    const got = splitListAt([list(0, [ln("• we find", 100)])], f);
    expect(got).toHaveLength(2);
    expect(insertAt(got, f)).toBe(1);
  });

  it("does not borrow another column's start for a short item (should not fire)", () => {
    const f = float(118);
    f.box = { ...f.box, x: 130, width: 60 };
    expect(splitListAt([list(0, [textLine("• we find", 10, 100)])], f)).toHaveLength(1);
  });

  it("leaves an equation to the right of the earlier item outside the list (should not fire)", () => {
    const f = float(118);
    f.box.x = 130;
    expect(splitListAt([wrapped("• the sum is")], f)).toHaveLength(1);
  });

  it("does not split for a picture beside a short final line (should not fire)", () => {
    const f = float(118);
    f.box.x = 130;
    expect(
      splitListAt([wrapped("• the load at the terminals is")], { ...f, kind: "figure" }),
    ).toHaveLength(1);
  });

  it("leaves a list whose display lies below it whole (should not fire)", () => {
    expect(splitListAt([list(0)] as Block[], float(200))).toHaveLength(1);
  });
});
