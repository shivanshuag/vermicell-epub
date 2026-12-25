import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLines } from "../types.ts";
import { listings } from "./s6-listings.ts";
import { orderPage } from "./s6-reading-order.ts";

const W = 6; // the typewriter face's character width, at 10 pt
const MONO = { bold: false, italic: false, mono: true, smallCaps: false, math: false };
/** One printed row of a listing, each piece at its column (in characters). */
const row = (y: number, x: number, ...pieces: [number, string][]): Line[] =>
  pieces.map(([at, text], i) => ({
    ...line(text, x + at * W, y, { style: MONO, width: text.length * W }),
    tabBefore: i > 0,
  })) as Line[];
const prose = (from: number, n: number, y: number, x = 50, chars = 64): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(
      bodyText(0, from + k, chars)
        .padEnd(chars, "x")
        .slice(0, chars),
      x,
      y + 12 * k,
    ),
  );
const read = (p: PageLines) => orderPage(p).regions.flatMap((r) => r.lines.map((l) => l.text));

const NOTES = ["take the file in", "and all it holds", "smallest first", "then hand it on"];
const code = (x: number, y: number) =>
  Array.from({ length: 12 }, (_, k) =>
    row(
      y + 12 * k,
      x,
      [0, `set line type ${k} at (${k}, 4)`],
      [30, `# ${k} ${NOTES[k % 4]} and go on`],
    ),
  ).flat();

describe("W-2066 a listing's rows are whole", () => {
  it("reads the notes set out to the right with their rows", () => {
    const p = page(0, [...prose(0, 8, 60), ...code(60, 180), ...prose(20, 8, 350)]);
    expect(read(p)).toContain("set line type 0 at (0, 4) # 0 take the file in and go on");
    expect(read(p)).toContain("set line type 11 at (11, 4) # 11 then hand it on and go on");
  });

  it("keeps an indented block between the lines round it", () => {
    const lines = [
      ...row(180, 60, [0, "{"]),
      ...row(192, 60, [6, "first: 1,"]),
      ...row(204, 60, [6, "next: 2,"]),
      ...row(216, 60, [6, "last: 3"]),
      ...row(228, 60, [0, "},"]),
      ...row(240, 60, [0, "{"]),
      ...row(252, 60, [6, "first: 4,"]),
      ...row(264, 60, [6, "last: 5"]),
      ...row(276, 60, [0, "}"]),
    ];
    const p = page(0, [...prose(0, 8, 60), ...lines, ...prose(20, 8, 300)]);
    expect(read(p).slice(8, 17)).toEqual(lines.map((l) => l.text));
  });

  it("leaves the listings of two columns apart", () => {
    const left = Array.from({ length: 6 }, (_, k) => row(180 + 12 * k, 50, [0, `left ${k} = 1;`]));
    const next = Array.from({ length: 6 }, (_, k) => row(180 + 12 * k, 230, [0, `right ${k};`]));
    const columns = [...prose(0, 8, 60, 50, 32), ...prose(30, 8, 60, 230, 32)];
    const p = page(0, [...columns, ...left.flat(), ...next.flat()]);
    const text = read(p);
    expect(text.indexOf("right 0;")).toBeGreaterThan(text.indexOf("left 5 = 1;"));
  });

  // Is a listing of two columns, under prose that runs across them, taken as whole rows?
  const taken = (f: (k: number) => [string, number, string]) => {
    const rows = Array.from({ length: 6 }, (_, k) => {
      const [first, at, second] = f(k);
      return row(180 + 12 * k, 60, [0, first], [at, second]);
    });
    return listings([...prose(0, 8, 60), ...rows.flat(), ...prose(20, 8, 300)]).length === 1;
  };

  it("takes two short columns, and leaves those too wide for a small screen", () => {
    expect(taken((k) => [`name ${k}`, 30, `size ${k}`])).toBe(true);
    expect(taken((k) => [`--option-${k}`, 30, `what the option does, at length ${k}`])).toBe(false);
  });

  it("takes a comment of any length with its line", () => {
    expect(taken((k) => [`run(${k});`, 30, `// what the call does, told at length ${k}`])).toBe(
      true,
    );
    expect(taken((k) => [`run(${k})`, 30 + (k % 3), `# what it does ${k}`])).toBe(true);
  });

  it("leaves a program set beside another, with indents of its own", () => {
    expect(taken((k) => [`left ${k};`, k % 3 ? 32 : 30, `next ${k};`])).toBe(false);
  });
});
