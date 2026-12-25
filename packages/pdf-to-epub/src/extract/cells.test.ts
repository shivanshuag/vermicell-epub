import { describe, expect, it } from "vitest";
import { type CellGlyph, type CellItem, cellWidths, closeCells } from "./cells.ts";

/** Text on a grid: every word stands in the middle of its columns, as listings set it. */
function grid(text: string, y: number, x = 0, column = 6.1, width = 5, font = "code"): CellGlyph[] {
  const out: CellGlyph[] = [];
  let col = 0;
  for (const word of text.match(/\s+|[\p{L}\p{N}_]+|./gu) ?? []) {
    const chars = [...word];
    const free = (chars.length * (column - width)) / (chars.length + 1);
    if (word.trim())
      chars.forEach((c, i) => {
        const at = x + col * column + free + i * (width + free);
        out.push(glyph(c, at, y, width, font));
      });
    col += chars.length;
  }
  return out;
}
const glyph = (text: string, x: number, y: number, width: number, font: string): CellGlyph => ({
  text,
  space: text === " ",
  font,
  width: width * 100,
  x,
  y,
  endX: x + width,
  endY: y,
  em: 10,
  dx: 1,
  dy: 0,
});
/** What pdf.js reads: a space wherever the gap is over a tenth of the size. */
function read(glyphs: CellGlyph[]): CellItem {
  const [first] = glyphs as [CellGlyph];
  const last = glyphs.at(-1) as CellGlyph;
  let str = "";
  for (const [i, g] of glyphs.entries()) {
    const before = glyphs[i - 1];
    if (before && !before.space && !g.space && g.x - before.endX > 1.02) str += " ";
    str += g.text;
  }
  return { str, width: last.endX - first.x, transform: [10, 0, 0, 10, first.x, first.y] };
}
const WORDS = "return the quick brown fox and lazy dog of every kind";
const fixed = (id: string) => id !== "text";
function close(lines: CellGlyph[][]) {
  const glyphs = [...grid(WORDS, 500), ...lines.flat()];
  return closeCells(lines.map(read), glyphs, cellWidths(glyphs, fixed)).map((e) => e.str);
}

describe("W-2145 code on a grid of columns", () => {
  it("finds the column of a spread font, and none in ordinary typewriter text", () => {
    expect(cellWidths(grid(WORDS, 0), fixed).get("code 10.0")).toBeGreaterThan(0.55);
    expect(cellWidths(grid(WORDS, 0, 0, 5, 5), fixed).size).toBe(0);
    expect(cellWidths(grid(WORDS, 0), () => false).size).toBe(0);
  });

  it("finds none where the steps follow the letters of another font", () => {
    let x = 0;
    const steps = [...WORDS.replaceAll(" ", "")].map((c, i) => {
      x += [4, 9, 6, 7.5, 5, 6][i % 6] as number;
      return glyph(c, x, 0, 5, "code");
    });
    expect(cellWidths(steps, fixed).size).toBe(0);
  });

  it("closes the gaps beside one-character words and keeps every space of the code", () => {
    const code = ["a.b.c(x)", "f(x) . g", 'd["k"] = [1, 2]', "if a - b:"];
    const lines = code.map((t, i) => grid(t, 400 - 12 * i));
    expect(lines.map((l) => read(l).str)).not.toEqual(code);
    expect(close(lines)).toEqual(code);
  });

  it("tells a listing's size from that of code names in the text", () => {
    const row = grid("a.b", 400);
    const names = grid(`${WORDS} ${WORDS}`, 600, 0, 5, 5).map((g) => ({ ...g, em: 12 }));
    const glyphs = [...names, ...grid(WORDS, 500), ...row];
    const cells = cellWidths(glyphs, fixed);
    expect([...cells.keys()]).toEqual(["code 10.0"]);
    expect(closeCells([read(row)], glyphs, cells)[0]?.str).toBe("a.b");
  });

  it("keeps a space that the page draws", () => {
    const row = grid("a.b", 400);
    const [a, dot, b] = row as [CellGlyph, CellGlyph, CellGlyph];
    const drawn = [a, glyph(" ", a.endX, 400, 1, "code"), dot, b];
    expect(close([drawn])).toEqual(["a .b"]);
  });

  it("leaves a line of prose with code in it alone", () => {
    const row = [
      ...grid("a.b", 400),
      ...[..."is"].map((c, i) => glyph(c, 20 + 4 * i, 400, 4, "text")),
    ];
    expect(close([row])).toEqual([read(row).str]);
  });

  it("leaves Chinese letters set apart to the stage that reads them as a whole", () => {
    const row = [..."副總裁"].map((c, i) => glyph(c, 8 * i, 400, 5, "code"));
    expect(close([row])).toEqual(["副 總 裁"]);
    const latin = [..."abc"].map((c, i) => glyph(c, 8 * i, 400, 5, "code"));
    expect(close([latin])).toEqual(["abc"]);
  });

  it("widens an item up to the next one where no column is empty", () => {
    const row = grid("a.b", 400);
    const glyphs = [...grid(WORDS, 500), ...row];
    const items = [read(row.slice(0, 1)), read(row.slice(1))];
    const [first] = closeCells(items, glyphs, cellWidths(glyphs, fixed));
    expect(first?.width).toBeCloseTo((row[1] as CellGlyph).x - (row[0] as CellGlyph).x);
  });
});
