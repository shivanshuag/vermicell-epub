// WP-GK: pictures that share a region or a page with a table (W-1830 to W-1833).
import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox, RawImage, TableGrid } from "../types.ts";
import { detectFurniture } from "./s5-furniture.ts";
import { detectPageFloats, floatMetrics, unshownInTables } from "./s16-floats.ts";
import { labelWords } from "./s16-label-words.ts";
import { placePictures } from "./s16-table-pictures.ts";

const PROSE = "and the words of this line run on across the whole of its column";
const path = (x: number, y: number, width: number, height: number): PathBox => ({
  box: { x, y, width, height },
  fill: true,
  stroke: false,
});
const rule = (y: number, x = 50, width = 320) => path(x, y, width, 0.5);
const prose = (y: number, n: number): Line[] =>
  Array.from({ length: n }, (_, k) => line(`${k} ${PROSE}`, 50, y + 12 * k, { width: 320 }));
const picture = (x: number, y: number, width: number, height: number): RawImage => ({
  id: `i${x}-${y}`,
  box: { x, y, width, height },
  pixelWidth: 3 * width,
  pixelHeight: 3 * height,
  mask: false,
});
const row = (y: number, words: string[], width = 60) =>
  words.flatMap((w, i) => (w ? [line(w, 55 + 110 * i, y, { width })] : []));
const floatsOf = (p: PageLines) => detectPageFloats(p, floatMetrics([p]));
const caption = (text: string, y: number) => line(text, 50, y, { width: 300 });

describe("W-1830 a figure under a table", () => {
  const cells = [
    ...row(94, ["Name", "First", "Second"]),
    ...row(112, ["one", "11", "12"]),
    ...row(126, ["two", "21", "22"]),
    ...row(140, ["three", "31", "32"]),
  ];
  const paths = [rule(82), rule(100), rule(146)];
  const charts = [picture(60, 160, 140, 100), picture(215, 160, 140, 100)];
  const build = (label: string) =>
    page(
      0,
      [
        caption("Table 1. What was measured in each of the trials", 74),
        ...cells,
        caption(`${label} The course of the two trials over the whole time`, 276),
        ...prose(320, 20),
      ],
      { paths, images: charts },
    );
  it("is a region of its own with its own caption", () => {
    const floats = floatsOf(build("Figure 1."));
    const table = floats.find((f) => f.kind === "table");
    const figure = floats.find((f) => f.kind === "figure");
    expect(table?.grid?.rows).toHaveLength(4);
    expect(table?.caption?.[0]?.text).toMatch(/^Table 1/);
    expect((table?.box.y ?? 0) + (table?.box.height ?? 0)).toBeLessThan(160);
    expect(figure?.caption?.[0]?.text).toMatch(/^Figure 1/);
    expect(figure?.box.y).toBeGreaterThan(146);
    for (const c of charts)
      expect(c.box.y + c.box.height).toBeLessThanOrEqual(
        (figure?.box.y ?? 0) + (figure?.box.height ?? 0) + 1,
      );
  });
});

describe("W-1830 a figure's caption over a table with a title of its own", () => {
  // The figure's picture is placed by itself. The table's rules are drawn cell by cell, and its title has no stop after the number.
  const at = [50, 157, 264];
  const pieces = [142, 160, 220].flatMap((y) => at.map((x) => path(x, y, 107, 0.5)));
  const sides = [...at, 371].map((x) => path(x, 142, 0.5, 78));
  const build = (over: string) =>
    page(
      0,
      [
        caption("Figure 1. The course of the trials over time", 100),
        line(over, 50, 135, { size: 8, width: 300 }),
        ...row(154, ["Name", "First", "Second"]),
        ...row(174, ["one", "11", "12"]),
        ...row(190, ["two", "21", "22"]),
        ...row(206, ["three", "31", "32"]),
        ...prose(250, 26),
      ],
      { paths: [...pieces, ...sides] },
    );
  it("is not the table's", () => {
    const floats = floatsOf(build("Table 1 What was measured in the trials"));
    expect(floats.filter((f) => f.kind === "figure" && !f.grid)).toEqual([]);
    expect(floats.find((f) => f.grid)?.grid?.rows).toHaveLength(4);
  });
});

describe("W-1831 pictures in a table written as cells", () => {
  const upright = (x: number, y: number, height: number) => path(x, y, 0.5, height);
  // Three columns; each ruled row has words, and pictures may stand with them.
  const ys = [80, 100, 170, 240];
  const frame = [...ys.map((y) => rule(y)), ...[50, 157, 267, 370].map((x) => upright(x, 80, 160))];
  const words = [
    ...row(94, ["Place", "Before", "After"]),
    ...row(112, ["North", "drawn in May", "drawn in June"]),
    ...row(182, ["South", "drawn in July", "drawn in August"]),
  ];
  const read = (images: RawImage[], lines = words) =>
    floatsOf(page(0, [...lines, ...prose(290, 22)], { images, paths: frame })).find((f) => f.grid);
  const photos = (f: ReturnType<typeof read>) =>
    f?.grid?.rows.map((r) => r.map((c) => c.photos?.length ?? 0));

  it("puts each picture in its row and column", () => {
    const f = read([picture(170, 120, 80, 45), picture(280, 190, 80, 45)]);
    expect(photos(f)).toEqual([
      [0, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ]);
  });
  it("shows a picture that fits no column after the table, and keeps the cells", () => {
    const wide = picture(120, 120, 200, 45);
    const f = read([wide]);
    expect(f?.grid?.rows).toHaveLength(3);
    expect(photos(f)?.flat().some(Boolean)).toBe(false);
    expect(f?.grid?.after).toEqual([wide.box]);
    expect(unshownInTables([wide], f ? [f] : [])).toEqual([]);
  });
  it("leaves out a backdrop under several cells, and tells the ledger", () => {
    const back = picture(52, 102, 316, 136);
    const f = read([back]);
    expect(f?.grid?.after).toBeUndefined();
    expect(photos(f)?.flat().some(Boolean)).toBe(false);
    expect(unshownInTables([back], f ? [f] : [])).toEqual([back.id]);
  });
  it("shows a small mark only in a cell with nothing else", () => {
    const lines = words.filter((l) => l.text !== "drawn in June");
    const f = read([picture(310, 104, 12, 12), picture(240, 104, 12, 12)], lines);
    expect(photos(f)).toEqual([
      [0, 0, 0],
      [0, 0, 1],
      [0, 0, 0],
    ]);
  });
  it("does not show a small picture of a cell's own words", () => {
    // The first line of the second cell is a row of its own, level with the strip.
    const [first, name, second] = [
      line("drawn", 160, 112),
      line("North", 55, 118),
      line("in May", 160, 130),
    ];
    const grid: TableGrid = {
      columns: [150],
      head: 0,
      rows: [
        [{ lines: [] }, { lines: [first] }],
        [{ lines: [name] }, { lines: [second] }],
      ],
    };
    const strip = picture(52, 107, 60, 14);
    const p = page(0, [first, name, second], { images: [strip] });
    placePictures(p, grid, { x: 50, y: 100, width: 250, height: 40 }, [], [strip]);
    expect(grid.rows.flat().some((c) => c.photos)).toBe(false);
  });
  it("has no head when its first row has a picture like the rows below", () => {
    const f = read([
      picture(340, 82, 24, 16),
      picture(280, 120, 80, 45),
      picture(280, 190, 80, 45),
    ]);
    expect(f?.grid?.head).toBe(1);
    const same = read([
      picture(330, 81, 20, 20),
      picture(280, 120, 80, 45),
      picture(280, 190, 80, 45),
    ]);
    expect(same?.grid?.head).toBe(0);
  });
});

describe("W-1832 a picture with words on it", () => {
  const labels = [
    ...row(110, ["Alpha", "Beta", "Gamma"]),
    ...row(140, ["ten", "twenty", "thirty"]),
    ...row(170, ["four", "five", "six"]),
    ...row(200, ["low", "mid", "high"]),
  ];
  const build = (paths: PathBox[], images: RawImage[]) =>
    floatsOf(
      page(
        0,
        [...labels, caption("Figure 2. How the parts add up to the whole", 236), ...prose(280, 22)],
        { paths, images },
      ),
    );
  it("is a figure when only its frame is ruled, and a table when its rows are", () => {
    const image = [picture(100, 95, 200, 110)];
    const framed = build([rule(90), rule(212)], image);
    expect(framed.some((f) => f.grid)).toBe(false);
    expect(framed.some((f) => f.kind === "figure")).toBe(true);
    const ruled = build([rule(90), rule(120), rule(150), rule(212)], image);
    expect(ruled.some((f) => f.grid)).toBe(true);
    // W-1894: its words, for the alt text; a table's stay in its cells.
    expect(framed.find((f) => f.kind === "figure")?.labels).toContain("Alpha Beta Gamma ten");
    expect(ruled.some((f) => f.labels)).toBe(false);
  });
});

describe("W-1894 the words on a picture", () => {
  const on = (text: string, x: number, y: number) => ({
    ...line(text, x, y, { width: 6 * text.length, size: 10 }),
    float: "f",
  });
  const words = (lines: Line[], captionText?: string) =>
    labelWords(page(0, lines), {
      id: "f",
      pageIndex: 0,
      kind: "figure",
      box: { x: 0, y: 0, width: 400, height: 400 },
      text: "",
      ...(captionText ? { caption: [line(captionText, 40, 420)] } : {}),
    });
  it("are read label by label, without the lines given back or said in the caption", () => {
    const labels = [on("loss of", 60, 100), on("rise of", 200, 100)];
    const second = [on("blood", 63, 112), on("heat", 209, 112)];
    expect(words([...labels, ...second])).toBe("loss of blood rise of heat");
    const back = { ...on("a sentence of the page", 60, 300), float: undefined };
    const said = "Figure 1. The rise of heat over a day";
    expect(words([...labels, ...second, back], said)).toBe("loss of blood");
  });
});

describe("W-1833 charts of one size at one place", () => {
  const pages = (under: (i: number) => string) =>
    Array.from({ length: 6 }, (_, i) =>
      page(i, [line(under(i), 60, 268, { width: 260 }), ...prose(300, 20)], {
        images: [picture(60, 60, 300, 195)],
      }),
    );
  it("are figures with a number each, and furniture without", () => {
    const own = detectFurniture(pages((i) => `Figure ${i + 1}. The course of one more trial`));
    expect(Object.values(own.images).flat()).toEqual([]);
    // A banner with a figure's caption close to it on two pages of six.
    const banner = detectFurniture(
      pages((i) => (i < 2 ? `Figure ${i + 1}. The course of one more trial` : `${i} ${PROSE}`)),
    );
    expect(Object.values(banner.images).flat()).toHaveLength(6);
    for (const text of ["Figure 1. The seal of the house", "The seal of the house"]) {
      const same = detectFurniture(pages(() => text));
      expect(Object.values(same.images).flat()).toHaveLength(6);
    }
  });
});
