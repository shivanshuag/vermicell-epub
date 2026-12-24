// W-664: names with capitals inside them are not small caps from a font without case.
import { describe, expect, it } from "vitest";
import { line, page as linesPage } from "../../test/lines.ts";
import { caselessFonts } from "./s2-smallcaps.ts";

describe("W-664 names with capitals inside", () => {
  const fonts = (words: string[], body = "the enzyme was added to the sample") =>
    caselessFonts([
      linesPage(0, [
        ...[...words, ...words, ...words].map((w, i) => line(w, 60, 40 + 12 * i, { font: "own" })),
        line(body, 60, 700, { font: "body" }),
      ]),
    ]).fonts;

  it("still gives a map without case as capitals", () => {
    expect(fonts(["TeCHnoLogY", "CHaLLenge", "MeLon", "sILver"])).toEqual(["own"]);
  });
  it("keeps names whose letters come in both cases", () => {
    expect(fonts(["GlcNAc", "PreScission", "sVSG", "TetR", "pLew", "EtNP"])).toEqual([]);
  });
  it("keeps a name written the same in another font", () => {
    const names = ["SkyPort", "SkyPort", "SkyPort", "SkyPort"];
    expect(fonts(names)).toEqual(["own"]);
    expect(fonts(names, "sold by SkyPort since then, in every shop of the town")).toEqual([]);
  });
});
