import { expect, it } from "vitest";
import { item, itemsPage } from "../../test/items.ts";
import { bodyText, line, page } from "../../test/lines.ts";
import { restoreMathSymbols } from "../extract/math-symbols.ts";
import { applyActualText } from "../extract/pdfjs.ts";
import { cleanRuns } from "./s2-characters.ts";
import { caselessFonts } from "./s2-smallcaps.ts";
import { detectFurniture } from "./s5-furniture.ts";

it("W-664 keeps labels with a single final capital in a mixed-case font", () => {
  const lines = Array.from({ length: 12 }, (_, i) =>
    line(i % 2 ? "arcB" : "foxD", 50, 50 + 20 * i, { font: "italic" }),
  );
  expect(caselessFonts([page(0, lines)]).fonts).toEqual([]);
});

it("W-07 preserves word spaces inside a fragment bounded by fallback fonts", () => {
  const clean = (gap: number) =>
    cleanRuns(
      itemsPage([
        item("O", 50, 90, { font: "f2" }),
        item("n a h", 55 + gap, 90),
        item("ill", 80 + gap, 90, { font: "f2" }),
      ]),
    ).runs.map((r) => r.text);
  expect(clean(0)).toEqual(["O", "n a h", "ill"]);
  expect(clean(6)).toEqual(["O", "nah", "ill"]);
});

it("W-19 keeps a refrain beside a scene and still removes a header over prose", () => {
  const scenes = (body: boolean) =>
    Array.from({ length: 8 }, (_, i) =>
      page(
        i,
        [
          line(i < 3 ? "Come back!" : bodyText(i, 0, 17), 350, 42, { size: 16 }),
          ...(body || i >= 3
            ? Array.from({ length: 15 }, (_, j) =>
                line(bodyText(i, j + 1, 30), 350, 110 + j * 19, { size: 16 }),
              )
            : []),
          line(String(i + 1), 580, 475),
        ],
        {
          width: 640,
          height: 500,
          images: [
            {
              id: String(i),
              box: { x: 30, y: 30, width: 270, height: 270 },
              pixelWidth: 540,
              pixelHeight: 540,
            },
          ],
        },
      ),
    );
  for (const p of detectFurniture(scenes(false)).pages.slice(0, 3)) {
    expect(p.lines[0]?.furniture).toBeUndefined();
    expect(p.lines.at(-1)?.furniture).toBe("page-number");
  }
  for (const p of detectFurniture(scenes(true)).pages.slice(0, 3))
    expect(p.lines[0]?.furniture).toBe("running-head");
});

it("W-119 trims only a touching soft hyphen placeholder after a visible hyphen", () => {
  const glyph = (str: string, x: number) => ({
    str,
    dir: "ltr",
    transform: [10, 0, 0, 10, x, 100],
    width: 20,
    height: 10,
    fontName: "f",
    hasEOL: false,
  });
  const join = (marker: string, x: number) => {
    const entries = [
      glyph("air-", 50),
      { type: "beginMarkedContentProps", tag: "Span", id: null },
      { type: "endMarkedContent" },
      glyph(" cooled", x),
    ] as Parameters<typeof applyActualText>[0];
    return applyActualText(entries, [marker])
      .map((e) => ("str" in e ? e.str : ""))
      .join("");
  };
  expect(join("\u00ad", 70)).toBe("air-cooled");
  expect(join(" ", 70)).toBe("air- cooled");
  expect(join("\u00ad", 73)).toBe("air- cooled");
});

it("W-1720 requires a single baseline dot between touching digits and leaves times and ratios alone", () => {
  const dot = [0, 0.1, 0, 1, 0.15, 0.05, 1, 0.1, 0.1, 1, 0.05, 0.05, 4];
  const numeric = (path: number[], left = "12", right = "30", gap = 0) => {
    const items = [
      item(left, 10, 30),
      item(":", 20, 30, { font: "symbols" }),
      item(right, 25 + gap, 30),
    ];
    restoreMathSymbols(items, () => new Float32Array(path));
    return items[1]?.text;
  };
  expect(numeric(dot)).toBe(".");
  expect(numeric([...dot, 0, 0.1, 0.3, 1, 0.15, 0.35, 1, 0.1, 0.4, 1, 0.05, 0.35, 4])).toBe(":");
  expect(numeric(dot, "ab", "cd")).toBe(":");
  expect(numeric(dot, "12", "34", 3)).toBe(":");
  expect(numeric([])).toBe(":");
  expect(numeric([...dot, 2])).toBe(":");
});

it("W-1720 requires a returning hook over a counter before reading a scripted symbol as delta", () => {
  // Synthetic polygonal outlines, in ems. Each contour starts with a move.
  const lines = (...points: [number, number][]) => points.flatMap(([x, y]) => [1, x, y]);
  const bowl = [0, 0.38, 0.35, ...lines([0.16, 0], [0.03, 0.2], [0.26, 0.43])];
  const counter = [
    0,
    0.31,
    0.29,
    ...lines([0.16, 0.03], [0.1, 0.14], [0.26, 0.4], [0.31, 0.29]),
    4,
  ];
  const hook = lines(
    [0.12, 0.59],
    [0.26, 0.7],
    [0.39, 0.55],
    [0.36, 0.53],
    [0.19, 0.58],
    [0.38, 0.35],
  );
  const scripted = (stem: number[], size = 7, baseline = 32) => {
    const items = [item("d", 10, 30, { font: "symbols" }), item("ij", 15, baseline, { size })];
    restoreMathSymbols(items, () => new Float32Array([...bowl, ...stem, ...counter]));
    return items[0]?.text;
  };
  expect(scripted(hook)).toBe("δ");
  expect(scripted(lines([0.41, 0.7], [0.5, 0.7], [0.38, 0.35]))).toBe("d");
  expect(scripted(hook, 10, 30)).toBe("d");
});
