import { describe, expect, it } from "vitest";
import { closeMinusSigns } from "./minus-signs.ts";

/** A minus of the font "m": a quarter of an em wide, its bar drawn from 0.06 to 0.66. */
const BARS = new Map([["m", { width: 0.25, end: 0.66 }]]);
/** An item at `x`, up to `end`, in points; its size is ten unless said otherwise. */
const item = (str: string, x: number, end: number, more: { size?: number; y?: number } = {}) => ({
  str,
  transform: [more.size ?? 10, 0, 0, more.size ?? 10, x, more.y ?? 100],
  width: end - x,
  fontName: str.includes("−") ? "m" : "f",
});
const read = (...items: Array<ReturnType<typeof item>>) =>
  closeMinusSigns(items, BARS)
    .map((i) => i.str)
    .join("");
/** The same minus, with what stands around it and how far from its bar. */
const around = (before: string, back: number, gap: number, after: string) => {
  const x = 100 + back;
  return read(
    item(before, 50, 100),
    item(" ", 100, x),
    item("−", x, x + 2.5),
    item(" ", x + 2.5, x + 6.6 + gap),
    item(after, x + 6.6 + gap, x + 40),
  );
};

describe("the spaces around a minus drawn wider than its advance (W-2291)", () => {
  it("sets a sign against its number", () => {
    expect(around("[", 1.7, 2.3, "145")).toBe("[−145");
    expect(around("peak ( ", 1.7, 2.3, "28.2 dB")).toBe("peak (−28.2 dB");
    expect(around("145,", 3.3, 2.3, "108]")).toBe("145, −108]");
    expect(around("=", 4, 0.6, "89.5")).toBe("= −89.5");
    expect(around("cooled to", 7, 2.3, "25 dB")).toBe("cooled to −25 dB");
    expect(read(item("[ −", 100, 106.9), item(" ", 106.9, 113), item("145", 113, 126))).toBe(
      "[−145",
    );
  });

  it("sets a sign against its number in a table's cell and at a line's start", () => {
    expect(around("0.671", 70, 4.1, "0.589")).toBe("0.671 −0.589");
    expect(
      read(
        item("stored at", 300, 340, { y: 112 }),
        item("−", 50, 52.5),
        item(" ", 52.5, 59),
        item("20", 59, 69),
      ),
    ).toBe("stored at−20");
  });

  it("keeps the page's spacing between two operands", () => {
    expect(around("a", 2.8, 2.8, "b")).toBe("a − b");
    expect(around(")", 2.2, 2.8, "0.5")).toBe(") − 0.5");
    expect(around("mean", 2.8, 2.8, "2 SD")).toBe("mean − 2 SD");
    expect(around("I", 1.8, 1.1, "λ")).toBe("I − λ");
    // the item between them is an empty one
    expect(around("n", 0, 0.6, "1").replace(" ", "")).toBe("n−1");
  });

  it("keeps a power's sign against its base and its number", () => {
    const small = { size: 6, y: 104 };
    const power = (back: number, base = "10", value = "3") =>
      read(
        item(base, 90, 100),
        item(" ", 100, 100 + back),
        item("−", 100 + back, 101.5 + back, small),
        item(" ", 101.5 + back, 105.3 + back),
        item(value, 105.3 + back, 108.3 + back, small),
      );
    expect(power(1)).toBe("10−3");
    expect(power(1, "e", "iωt")).toBe("e−iωt");
    // a word space before it
    expect(power(2.5)).toBe("10 −3");
  });

  it("keeps a dash alone in its cell, a bracketed one and one before a word", () => {
    expect(around("AIC", 200, 80, "56.8")).toBe("AIC − 56.8");
    expect(around("(", 2, 2.3, ") by")).toBe("( − ) by");
    expect(around("", 0, 2.3, "Object")).toBe(" − Object");
  });

  it("makes each minus as wide as its bar, and leaves other fonts alone", () => {
    const [minus] = closeMinusSigns([item("−", 0, 2.5), item("b", 9.4, 14)], BARS);
    expect(minus?.width).toBeCloseTo(6.6);
    const plain = [item("−", 0, 2.5), item(" ", 2.5, 8), item("5", 8, 13)];
    expect(closeMinusSigns(plain, new Map())).toEqual(plain);
  });
});
