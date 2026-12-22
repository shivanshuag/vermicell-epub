import { expect, it } from "vitest";
import { line, page, run } from "../../test/lines.ts";
import type { Box, PageLines } from "../types.ts";
import { posterFlow } from "./s16-posters.ts";
import { blockText } from "./s18-inlines.ts";

const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height });
const image = (b: Box) => ({ box: b, id: JSON.stringify(b), pixelWidth: 200, pixelHeight: 150 });
const draw = async () => ({ rgba: { width: 2, height: 2, data: new Uint8ClampedArray(16) } });
const flow = (p: PageLines) => posterFlow(p, draw, () => false);

function panels(xs = [30, 190, 350], width = 500) {
  return page(
    0,
    [
      line("Garden survey", 30, 30, { size: 20 }),
      line("Overview", 220, 30),
      ...xs.flatMap((x, i) => [
        line(`Plot ${i + 1}`, x, 95),
        line("Cost", x, 115),
        line("Return", x + 60, 115),
        line(`$${i + 1}`, x, 130),
        line(`$${i + 9}/year`, x + 60, 130),
        line("Notes", x, 160),
        line("Measured over time", x, 190, { width: 110 }),
        line("20%", x - 5, 230, { size: 8 }),
        line("Estimated gains", x, 270, { width: 110 }),
        line("45%", x + 113, 310, { size: 8 }),
        line("Seedlings", x, 390),
      ]),
      line("Sources", 30, 460, { width: 360 }),
    ],
    {
      width,
      height: 480,
      paths: xs.flatMap((x) =>
        [100, 140, 175, 340].map((y) => ({ box: box(x, y, 120, 0), stroke: true, fill: false })),
      ),
      images: xs.flatMap((x) => [image(box(x + 70, 65, 50, 35)), image(box(x, 350, 100, 60))]),
      rotated: xs.map((x) => run("Amount", x, 320, { angle: 90 })),
    },
  );
}

it("reads numbered panels vertically and keeps each plot and photo with its own panel (W-1680, W-1681)", async () => {
  const result = await flow(panels());
  expect(result?.blocks.filter((b) => b.kind === "heading").map(blockText)).toEqual([
    "Garden survey",
    "Overview",
    "Plot 1",
    "Plot 2",
    "Plot 3",
  ]);
  expect(result?.blocks.map(blockText)).toContain("Cost $2 Return $10/year");
  expect(result?.blocks.filter((b) => b.kind === "figure")).toHaveLength(12);
  expect(
    result?.blocks.filter((b) => b.kind === "figure" && b.caption && b.alt.includes("Amount")),
  ).toHaveLength(3);
});

it("rejects a partial panel match, unassigned text or any missing render", async () => {
  const p = panels();
  expect(await flow({ ...p, rotated: p.rotated.slice(1) })).toBeUndefined();
  expect(
    await flow({ ...p, lines: [...p.lines, line("Aside", 0, 125, { width: 5 })] }),
  ).toBeUndefined();
  let n = 0;
  expect(
    await posterFlow(
      p,
      async () => (++n === 3 ? undefined : draw()),
      () => false,
    ),
  ).toBeUndefined();
});

function cards() {
  return page(
    0,
    [
      line("Evaluation", 20, 30),
      line("PEOPLE", 20, 80, { width: 160 }),
      line("RESULTS", 310, 80),
      line("Children", 50, 170),
      line("Adults", 125, 170),
      line("75", 60, 140, { size: 20 }),
      line("90", 130, 140, { size: 20 }),
      line("Cost", 236, 140),
      line("$4", 241, 160),
      line("Benefits", 326, 140),
      line("METHOD", 520, 80),
      line("Procedure", 520, 110),
      line("Reach", 130, 330),
      ...[340, 360, 380].map((y) => line("Town", 55, y + 7, { size: 8 })),
      ...[230, 330].flatMap((x, i) => [
        line("CHANGE", x, 330),
        line(i ? "SECOND" : "FIRST", x, 342),
        line("Effect", x, 372),
      ]),
      line("*Note", 410, 335, { size: 6 }),
    ],
    {
      width: 620,
      height: 400,
      images: [image(box(0, 60, 480, 240)), image(box(520, 370, 70, 18))],
      paths: [box(10, 305, 75, 90), ...[340, 360, 380].map((y) => box(45, y, 8, 8))].map((box) => ({
        box,
        fill: true,
        stroke: false,
      })),
    },
  );
}
it("groups counts by center and keeps the map and small note out of the comparison headings (W-1682)", async () => {
  const p = cards();
  const result = await flow(p);
  expect(result?.blocks.map(blockText)).toContain("75 Children 90 Adults");
  expect(result?.blocks.filter((b) => b.kind === "figure")).toHaveLength(2);
  expect(result?.blocks.filter((b) => b.kind === "heading").map(blockText)).toEqual([
    "PEOPLE",
    "RESULTS",
    "CHANGE FIRST",
    "CHANGE SECOND",
    "METHOD",
  ]);
  expect(await flow({ ...p, paths: p.paths?.slice(0, -1) })).toBeUndefined();
});

it("uses panel geometry across different margins, spacing and column counts", async () => {
  for (const count of [4, 5]) {
    const xs = Array.from({ length: count }, (_, i) => 45 + 170 * i);
    const out = await flow(panels(xs, count * 170 + 30));
    expect(
      out?.blocks
        .filter((b) => b.kind === "heading")
        .map(blockText)
        .slice(2),
    ).toEqual(xs.map((_, i) => `Plot ${i + 1}`));
    expect(out?.blocks.filter((b) => b.kind === "figure")).toHaveLength(count * 4);
  }
});

it("handles three comparison groups without a footnote or fixed heading wording", async () => {
  const p = cards();
  const lines = p.lines
    .filter((l) => l.text !== "*Note")
    .map((l) => (l.text === "CHANGE" ? { ...l, text: "TREND" } : l));
  lines.push(line("TREND", 425, 330), line("THIRD", 425, 342), line("Result", 425, 372));
  const out = await flow({ ...p, lines });
  expect(out?.blocks.filter((b) => b.kind === "heading").map(blockText)).toEqual([
    "PEOPLE",
    "RESULTS",
    "TREND FIRST",
    "TREND SECOND",
    "TREND THIRD",
    "METHOD",
  ]);
  expect(
    await flow({ ...p, lines: [...lines, line("unmarked aside", 410, 335, { size: 6 })] }),
  ).toBeUndefined();
});
