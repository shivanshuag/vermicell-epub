import { describe, expect, it } from "vitest";
import { fontNameTokens, fontStyle, isMathFont } from "./fonts.ts";

const style = (name: string) => fontStyle({ id: "f", name });

describe("W-59 font names", () => {
  it("reads the fixture names from the rules", () => {
    expect(style("ABCDEF+Minion-It")).toMatchObject({ italic: true, bold: false });
    expect(style("GaramondPremrPro-Smbd")).toMatchObject({ bold: true, italic: false });
    expect(style("Helvetica-BoldOblique")).toMatchObject({ bold: true, italic: true });
    expect(style("CMTI10")).toMatchObject({ italic: true, bold: false });
    expect(style("CourierNewPSMT")).toMatchObject({ mono: true });
    expect(style("Lato-Medium")).toMatchObject({ bold: false, italic: false, mono: false });
  });

  it("handles TeX and Latin Modern names", () => {
    expect(style("CMBX12")).toMatchObject({ bold: true });
    expect(style("CMTT10")).toMatchObject({ mono: true });
    expect(style("CMCSC10")).toMatchObject({ smallCaps: true });
    expect(style("LMRoman10-Bold")).toMatchObject({ bold: true });
  });

  it("W-59 (WP-F): takes the fixed-pitch flag only with many equal widths", () => {
    const flagged = (name: string, pitchGlyphs: number) =>
      fontStyle({ id: "f", name, mono: true, pitchGlyphs }).mono;
    expect(flagged("AdvOT3c2d9f11+fb", 2)).toBe(false);
    expect(flagged("CMBX12", 1)).toBe(false);
    expect(flagged("CMR6", 10)).toBe(false);
    expect(flagged("SomeCodeFace", 70)).toBe(true);
    expect(fontStyle({ id: "f", name: "Foo", family: "monospace" }).mono).toBe(false);
    expect(style("SFTT1000")).toMatchObject({ mono: true });
  });

  it("lets a not-bold token override a weak one, but never a strong one", () => {
    expect(style("Foo-DemiLight")).toMatchObject({ bold: false });
    expect(style("Foo-Demi")).toMatchObject({ bold: true });
    expect(style("Foo-BoldBook")).toMatchObject({ bold: true });
  });

  it("does not mistake family names for styles", () => {
    expect(style("Bookman-Light")).toMatchObject({ bold: false, italic: false });
    expect(style("MonotypeCorsiva")).toMatchObject({ mono: false });
    expect(style("Times-Roman")).toMatchObject({ bold: false, italic: false });
  });

  it("trusts pdf.js flags when it has them", () => {
    expect(fontStyle({ id: "f", name: "", bold: true, italic: true })).toMatchObject({
      bold: true,
      italic: true,
    });
  });

  it("splits names at case, digits and separators", () => {
    expect(fontNameTokens("ABCDEF+TimesNewRomanPS-BoldItalicMT")).toEqual([
      "Times",
      "New",
      "Roman",
      "PS",
      "Bold",
      "Italic",
      "MT",
    ]);
  });

  it("spots maths fonts (W-03)", () => {
    expect(isMathFont("XYZABC+CMMI10")).toBe(true);
    expect(isMathFont("CambriaMath")).toBe(true);
    expect(isMathFont("Minion-Regular")).toBe(false);
  });
});
