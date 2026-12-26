import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { bodyText } from "../../test/lines.ts";
import { makePdf, type PageSpec, type TextSpec } from "../../test/pdf.ts";
import { pdfjsExtractor } from "../extract/pdfjs.ts";
import { convertPdf } from "../index.ts";

const ROWS = [
  ["1", "walking a hundred yards", "10.5"],
  ["2", "sitting for two hours", "12.4"],
  ["3", "climbing a flight of stairs", "15.1"],
  ["4", "feeling sad for a week", "17.8"],
  ["5", "sleeping badly at night", "19.2"],
  ["6", "remembering a list of words", "21.3"],
];
const X = [60, 100, 140, 400, 480];
const TOP = 120;
const HIGH = 24;

/** A bordered table whose first column holds a name printed sideways for every three rows. */
function page(names: string[], turn: 90 | -90, drawn = true, closed = true): PageSpec {
  const y = (r: number) => TOP + HIGH * r;
  const text = (t: string, x: number, at: number): TextSpec => ({ text: t, x, y: at, size: 10 });
  const across = (at: number, from: number) => ({
    from: [from, at] as [number, number],
    to: [X[4] as number, at] as [number, number],
  });
  return {
    width: 620,
    height: 800,
    texts: [
      text("Group", 62, y(0) + 16),
      text("No.", 105, y(0) + 16),
      text("What is hard", 145, y(0) + 16),
      text("Share", 410, y(0) + 16),
      ...ROWS.flatMap((row, r) =>
        row.map((t, c) => text(t, (X[c + 1] as number) + 6, y(r + 1) + 16)),
      ),
      ...names.map((t, k) => ({
        text: t,
        x: turn === 90 ? 84 : 76,
        y: y(1 + 3 * k) + (turn === 90 ? 60 : 12),
        size: 10,
        rotate: turn,
      })),
      ...Array.from({ length: 28 }, (_, k) => text(bodyText(0, k, 80), 60, 340 + 14 * k)),
    ],
    rules: [
      ...[0, 1, 4, 7].map((r) => across(y(r), r === 7 && !closed ? 100 : 60)),
      ...[2, 3, 5, 6].map((r) => across(y(r), drawn ? 100 : 60)),
      ...X.map((x) => ({
        from: [x, y(0)] as [number, number],
        to: [x, y(7)] as [number, number],
      })),
    ],
  };
}

async function rows(spec: PageSpec) {
  const r = await convertPdf(await makePdf([spec]), { extractor: pdfjsExtractor() });
  expect(r.gaveUp).toBeUndefined();
  const text = Object.entries(unzipSync(r.epub as Uint8Array))
    .filter(([name]) => /ch\d+\.xhtml$/.test(name))
    .map(([, bytes]) => new TextDecoder().decode(bytes))
    .join("\n");
  const cells = [...text.matchAll(/<tr>.*?<\/tr>/gs)].map(([tr]) =>
    [...tr.matchAll(/<t[dh][^>]*>(.*?)<\/t[dh]>/gs)].map((m) =>
      (m[1] as string).replace(/<[^>]*>/g, "").trim(),
    ),
  );
  return { cells, report: r.report };
}

describe("W-2212 a group's name printed sideways beside its rows", () => {
  for (const turn of [90, -90] as const)
    it(`stands in the first of them, read ${turn === 90 ? "upwards" : "downwards"}`, async () => {
      const { cells, report } = await rows(page(["Moving", "Feeling"], turn));
      expect(report.rules["W-2212"]).toBe(2);
      expect(cells.slice(1).map((r) => r[0])).toEqual(["Moving", "", "", "Feeling", "", ""]);
      expect(cells.slice(1).map((r) => r[3])).toEqual(ROWS.map((r) => r[2]));
      expect(report.dropped?.sample.filter((d) => d.rule === "W-1853")).toEqual([]);
    });

  it("stands there too when its cell goes on over the page", async () => {
    const { cells, report } = await rows(page(["Moving", "Feeling"], 90, true, false));
    expect(report.rules["W-2212"]).toBe(2);
    expect(cells[4]?.[0]).toBe("Feeling");
  });

  it("is left out of the cells when it is drawn over the borders of the rows", async () => {
    const { report } = await rows(page(["Moving", "Feeling"], 90, false));
    expect(report.rules["W-2212"]).toBeUndefined();
  });
});
