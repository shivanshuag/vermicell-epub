// WP-BW round: space characters in tightly justified lines (W-156), prefixes and suspended
// compounds at a line end (W-1220).

import { describe, expect, it } from "vitest";
import { item } from "../../test/items.ts";
import { line, para, show, textPara } from "../../test/stream.ts";
import type { Block } from "../types.ts";
import { insertSpaces, lineText } from "./s2-characters.ts";
import { resolveHyphens } from "./s13-hyphenation.ts";

const run = (text: string, x: number, width: number) => ({
  ...item(text, x, 100, { width }),
  style: { bold: false, italic: false, mono: false, smallCaps: false, math: false },
  order: 0,
  dir: "ltr" as const,
});

describe("W-156: a space character drawn in a narrow gap is a word space, left to right too", () => {
  // A justified line squeezed tight: each word an item of its own, a space character a twentieth
  // of a point wide between them, the next word starting half a point later.
  const runs = [run("Historians,", 100, 52), run("judges", 152.6, 31), run("and", 184.2, 17)];
  const spaces = [
    { x: 152, y: 95, width: 0.05, height: 0 },
    { x: 183.6, y: 95, width: 0.05, height: 0 },
  ];

  it("spaces the words when the page draws the space characters", () => {
    expect(lineText(insertSpaces(runs, false, spaces))).toBe("Historians, judges and");
  });

  it("leaves the same narrow gaps joined without them (kerning, a word split in two items)", () => {
    expect(lineText(insertSpaces(runs))).toBe("Historians,judgesand");
  });

  it("ignores a space character that lies outside the gap", () => {
    const away = [{ x: 140, y: 95, width: 0.05, height: 0 }];
    expect(lineText(insertSpaces(runs, false, away))).toBe("Historians,judgesand");
  });

  it("ignores a space as wide as its gap, which pdf.js makes up where maths changes font", () => {
    const maths = [run("f", 100, 5), run("(", 106.08, 4)];
    const filled = [{ x: 105, y: 95, width: 1.08, height: 0 }];
    expect(lineText(insertSpaces(maths, false, filled))).toBe("f(");
  });

  it("keeps a comma against the italic title before it", () => {
    const title = [run("Power", 100, 30), run(", Vol. 19", 130.9, 40)];
    const space = [{ x: 130.1, y: 95, width: 0.1, height: 0 }];
    expect(lineText(insertSpaces(title, false, space))).toBe("Power, Vol. 19");
  });

  it("keeps a compound whole where the page draws a space glyph after its hyphen", () => {
    const compound = [run("age-", 100, 18), run("standardized", 118.3, 50)];
    const space = [{ x: 118, y: 95, width: 0.03, height: 0 }];
    expect(lineText(insertSpaces(compound, false, space))).toBe("age-standardized");
  });

  it("keeps a raised reference against its word", () => {
    const raised = { ...run("6,7", 151, 10), baseline: 96.4, size: 7 };
    const space = [{ x: 150.2, y: 95, width: 0.1, height: 0 }];
    expect(lineText(insertSpaces([run("generation", 100, 50), raised], false, space))).toBe(
      "generation6,7",
    );
  });
});

/** A paragraph from printed lines, then S13 over it plus the given context paragraphs. */
function resolve(lines: string[], ...context: string[]): string {
  const p = para(lines.map((t, i) => line(t, 50, 60 + 12 * i)));
  const blocks: Block[] = [p, ...context.map((t) => textPara(t))];
  resolveHyphens(blocks);
  return show(p.content);
}

describe("W-1220: a prefix the book writes with a hyphen and a space keeps both at a line end", () => {
  // The book writes "wh-" mid-line before several of its own words.
  const prefixed = ["as interrogativas wh- in situ e wh- de sujeito", "de objeto in situ na fala"];

  it("keeps a short prefix apart from the next word", () => {
    expect(resolve(["as perguntas wh-", "pelas crianças"], ...prefixed)).toBe(
      "as perguntas wh- pelas crianças",
    );
  });

  it("keeps a suspended compound's hyphen and space", () => {
    const context = ["in pre- and post-war Europe, pre- or post-war", "and or"];
    expect(resolve(["both pre-", "and post-war years"], ...context)).toBe(
      "both pre- and post-war years",
    );
  });

  it("still joins a word the book spells whole elsewhere", () => {
    const context = ["the pre- and post-war years, pre- or post-war", "and or", "presented it"];
    expect(resolve(["it was pre-", "sented today"], ...context)).toBe("it was presented today");
  });

  it("joins a short prefix with no such evidence, as before", () => {
    expect(resolve(["as perguntas wh-", "pelas crianças"])).toBe("as perguntas whpelas crianças");
  });

  it("joins a word broken mid-line elsewhere: what follows is the rest of it", () => {
    const context = ["the com- bustors and com- pressors ran"];
    expect(resolve(["the com-", "bustion chamber"], ...context)).toBe("the combustion chamber");
  });

  it("leaves a compound step 5 keeps as it was", () => {
    const context = ["low- and high- or low- or", "and or", "block block low low"];
    expect(resolve(["Low-", "block bits"], ...context)).toBe("Low-block bits");
  });
});
