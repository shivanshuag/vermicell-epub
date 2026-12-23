import { describe, expect, it } from "vitest";
import type { RawItem } from "../types.ts";
import { composeNegations, dropSizeVariants, negated } from "./negation.ts";

const at = (text: string, x: number, width: number, size = 10, baseline = 100): RawItem => ({
  text,
  x,
  y: baseline - size,
  width,
  height: size,
  baseline,
  size,
  angle: 0,
  font: "f",
  dir: "ltr",
});
const line = (items: RawItem[]) => items.map((e) => e.text).join("");

describe("W-1790 negation slashes", () => {
  it("composes only where Unicode has one character", () => {
    expect(negated("=")).toBe("≠");
    expect(negated("∈")).toBe("∉");
    expect(negated("≡")).toBe("≢");
    expect(negated("<")).toBe("≮");
    expect(negated("a")).toBeUndefined();
    expect(negated("1")).toBeUndefined();
  });

  it("joins a slash drawn over a sign, before or after it in the text", () => {
    const after = [at("x", 80, 6), at("∈", 90, 7.3), at("/", 91.2, 5.4), at("K", 100, 8)];
    expect(line(composeNegations(after))).toBe("x∉K");
    // TeX's \not: a combining slash of no width where the sign's item starts.
    const before = [at("a ", 70, 9), at("̸", 80, 0), at("= 0.", 80, 20)];
    expect(line(composeNegations(before))).toBe("a ≠ 0.");
    const lead = [at("/", 89.5, 0), at("=", 90, 7.7)];
    expect(line(composeNegations(lead))).toBe("≠");
  });

  it("leaves a slash between characters, over a letter or off the line alone", () => {
    const frac = [at("1", 80, 5), at("/", 85, 3), at("2", 88, 5)];
    expect(line(composeNegations(frac))).toBe("1/2");
    const letter = [at("a", 80, 6), at("/", 81, 4)];
    expect(line(composeNegations(letter))).toBe("a/");
    const high = [at("=", 80, 8), at("/", 81, 4, 10, 112)];
    expect(line(composeNegations(high))).toBe("=/");
    // The slash's middle past the sign's first glyph: it is not over the sign.
    const later = [at("= 0.", 80, 20), at("/", 88, 4)];
    expect(line(composeNegations(later))).toBe("= 0./");
  });
});

describe("W-1791 size variants of spacing accents", () => {
  it("drops the size selector after a spacing accent, and only there", () => {
    const items = [at("\u02DC\uFE01", 80, 5), at("\u02C6\uFE02", 90, 5), at("(\uFE01", 100, 4)];
    expect(dropSizeVariants(items).map((e) => e.text)).toEqual(["\u02DC", "\u02C6", "(\uFE01"]);
  });
});
