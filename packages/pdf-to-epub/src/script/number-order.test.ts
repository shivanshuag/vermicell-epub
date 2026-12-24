import { describe, expect, it } from "vitest";
import { writtenNumbers, writtenOrder } from "./number-order.ts";

/** A line's items as pdf.js gives them, right to left; "_" before one is a word space. */
const read = (...items: string[]) =>
  writtenNumbers(
    items.map((t) => ({
      text: t.replace(/^_/u, ""),
      dir: /\p{L}{2}/u.test(t) ? ("rtl" as const) : ("ltr" as const),
      gapBefore: t.startsWith("_") ? ("space" as const) : ("none" as const),
    })),
  )
    .map((r) => (r.gapBefore === "space" ? " " : "") + r.text)
    .join("");

describe("W-1914 numbers in a right-to-left line", () => {
  it("reads a range from the right, as its line is read", () => {
    expect(read("עמ'", "_135", "–", "156", "."), "three pieces").toBe("עמ' 135–156.");
    expect(read("نيسان", "_8 - 5"), "one piece").toBe("نيسان 5 - 8");
  });

  it("leaves pieces already in writing order where they stand", () => {
    // An item's number and its full stop, two pieces: neither takes letters of the other.
    const runs = [
      { text: "100", dir: "ltr" as const, gapBefore: "none" as const },
      { text: ".", dir: "ltr" as const, gapBefore: "none" as const },
      { text: "وفي سياق", dir: "rtl" as const, gapBefore: "space" as const },
    ];
    expect(writtenNumbers(runs)).toEqual(runs);
  });

  it("keeps a word and its number that a left-to-right piece holds in writing order", () => {
    const piece = (text: string) => ({ text, dir: "ltr" as const, gapBefore: "none" as const });
    const runs = [
      { ...piece("(די רוסי"), dir: "rtl" as const },
      { ...piece("333"), gapBefore: "space" as const },
      piece(".עמ' 18א ,)"),
    ];
    expect(writtenNumbers(runs).map((r) => r.text)).toEqual(["(די רוסי", "333", "), עמ' 18א."]);
  });

  it("keeps each letter in the run it is printed in", () => {
    // A raised "[12]" after a full stop, drawn as a "]", the number and a "[".
    const run = (text: string, size: number) => ({
      text,
      size,
      dir: "ltr" as const,
      gapBefore: "none" as const,
    });
    const word = { ...run("العربية", 10), dir: "rtl" as const };
    const raised = writtenNumbers([word, run(".", 10), run("]", 7), run("12", 7), run("[", 7)]);
    expect(raised.map((r) => [r.text, r.size])).toEqual([
      ["العربية", 10],
      [".", 10],
      ["[", 7],
      ["12", 7],
      ["]", 7],
    ]);
  });

  it("knows which signs join two numbers in Hebrew and in Arabic", () => {
    // After an Arabic letter the hyphen turns round; after a Hebrew one it does not.
    expect(read("آذار", "_24-22")).toBe("آذار 22-24");
    expect(read("במרץ", "_24-22")).toBe("במרץ 24-22");
    expect(read("סעיף", "_5", "/", "12")).toBe("סעיף 12/5");
    expect(read("ارتفع", "_%12.5")).toBe("ارتفع 12.5%");
    expect(read("עלה", "_12.5%")).toBe("עלה 12.5%");
  });

  it("leaves the digits of a number in their order, whatever digits they are", () => {
    // Persian digits count as Arabic script, and are still read from the left.
    expect(read("سال", "_۱۹۹۷", "_و")).toBe("سال ۱۹۹۷ و");
    expect(read("سنة", "_١٩٩٧", ".")).toBe("سنة ١٩٩٧.");
    // The Arabic comma inside a number joins it, as a point does.
    expect(read("بواقع", "_173،5", "_مليون")).toBe("بواقع 173،5 مليون");
  });

  it("leaves the figures of a cell without letters as they are printed", () => {
    expect(read(".79")).toBe(".79");
    expect(read("-5.87")).toBe("-5.87");
    expect(read("4.61**")).toBe("4.61**");
    expect(read(")20.93(")).toBe("(20.93)");
    expect(read("4", "202")).toBe("2024");
    expect(read("**", "2024")).toBe("2024**");
    expect(read("2005", ".")).toBe("2005.");
  });

  it("leaves a cell beside a Latin one to that one's order", () => {
    const cells = ["www.a.org", "2015", "/", "06"].map((text, i) => ({
      text,
      gapBefore: i === 1 ? ("tab" as const) : ("none" as const),
    }));
    expect(writtenNumbers(cells)).toEqual(cells);
  });

  it("puts together a number drawn digit by digit, but not a note's number after a year", () => {
    expect(read("المادة", "_0", "1")).toBe("المادة 10");
    expect(read("بمعدل", "_.5", "118", "%")).toBe("بمعدل 118.5%");
    expect(read("مبلغ", "_87", "1,874.")).toBe("مبلغ 1,874.87");
    expect(read("مبلغ", "_34)", "(739,450,3")).toBe("مبلغ (739,450,334)");
    const size = (text: string, n: number) => ({ text, gapBefore: "none" as const, size: n });
    const point = [
      { text: "من", dir: "rtl" as const },
      size("5", 12),
      size(".", 14),
      size("1", 12),
    ];
    expect(writtenNumbers(point).map((r) => r.text)).toEqual(["من", "1", ".", "5"]);
    const note = [{ text: "عام", dir: "rtl" as const }, size("37", 7), size("2013", 12)];
    expect(writtenNumbers(note).map((r) => r.text)).toEqual(["عام", "2013", "37"]);
    const year = [
      { text: "עלה", dir: "rtl" as const },
      { text: "3", gapBefore: "space" as const, size: 12 },
      { text: "200", gapBefore: "none" as const, size: 12 },
      { text: "9", gapBefore: "none" as const, size: 7 },
    ];
    expect(writtenNumbers(year).map((r) => r.text)).toEqual(["עלה", "200", "3", "9"]);
  });

  it("reads a cell by itself, not by the Arabic word of the cell beside it", () => {
    const cells = [
      { text: "ثانوي", dir: "rtl" as const },
      { text: "19,61%", dir: "ltr" as const, gapBefore: "tab" as const },
    ];
    expect(writtenNumbers(cells).map((r) => r.text)).toEqual(["ثانوي", "19,61%"]);
  });

  it("leaves a number in pieces beside a Latin word to that word's order", () => {
    expect(read("من", "_5", ".", "2", "_H")).toBe("من 5.2 H");
  });

  it("puts the signs after a number after it", () => {
    expect(read("(פיש", "_2012", ".)")).toBe("(פיש 2012).");
    // Volume yod, issue dalet; pdf.js turned the two letters round and left the signs.
    expect(read("מאזנים", "_,)י(ד")).toBe("מאזנים י(ד),");
  });

  it("turns a bracket pair only where its font maps the shapes", () => {
    expect(writtenOrder("(2012)", false)).toBe("(2012)");
    expect(writtenOrder(")2012(", false)).toBe("(2012)");
  });

  it("turns round a pair whose brackets come as single items by their shapes", () => {
    expect(read("ביולי", "_2003", "]", "9", "[", ",")).toBe("ביולי 2003[9],");
    expect(read("פדיה", "_)", "2006", "–", "הווה", "(", ":")).toBe("פדיה (2006–הווה):");
    // Pairs that are right, a line between two brackets, and an open interval.
    expect(read("ביולי", "_[", "9", "]")).toBe("ביולי [9]");
    expect(read("שלום", ")", "_ועוד", "_(", "כאן")).toBe("שלום) ועוד (כאן");
    expect(read("בקטע", "_]", "0,", "_1", "[")).toMatch(/\].*\[$/u);
  });

  it("turns a bracket whose partner is on another line by the spaces beside it", () => {
    expect(read("קרא", "_)", "ועוד")).toBe("קרא (ועוד");
    expect(read("ועוד", "(", "_קרא")).toBe("ועוד) קרא");
    expect(read("אחת", "(", "_)", "שתיים", "_30", "(", ".")).toBe("אחת) (שתיים 30).");
    // Right already, or not to be told.
    expect(read("קרא", "_(", "ועוד")).toBe("קרא (ועוד");
    expect(read("ועוד", ")", "_קרא")).toBe("ועוד) קרא");
    expect(read("קרא", "_)", "_ועוד")).toBe("קרא ) ועוד");
  });

  it("leaves an item number and a Latin word's signs as they stand", () => {
    expect(read("12.", "_סעיף")).toBe("12. סעיף");
    expect(read("ראה", "_7 (3)", "_Science")).toBe("ראה 7 (3) Science");
  });
});
