// WP-AH round: a chart's paths are boxed by what the clip leaves of them (W-680). A plot whose
// bars or lines run far past its axes (clipped there by the PDF) made a figure box thousands
// of points tall, and its picture came out as a flat white strip.

import {
  clip,
  closePath,
  endPath,
  fill,
  lineTo,
  moveTo,
  PDFDocument,
  popGraphicsState,
  pushGraphicsState,
  rectangle,
  StandardFonts,
} from "pdf-lib";
import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import { extractor } from "../../test/pdf.ts";
import type { Line, PathBox } from "../types.ts";
import { detectPageFloats, floatMetrics } from "./s16-floats.ts";

const W = 420;
const H = 595;

/**
 * One page (y up, as PDF draws): a plot area clipped to 100..300 × 300..500, holding a bar
 * that runs from y = -5000 to 5000 and a bar wholly outside the clip; after the clip is popped,
 * a line that runs off the page's right edge.
 */
async function clippedChart(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const page = doc.addPage([W, H]);
  const font = await doc.embedFont(StandardFonts.TimesRoman);
  page.drawText("A line of body text so that the page reads as a text page.", {
    x: 40,
    y: 560,
    size: 11,
    font,
  });
  page.pushOperators(
    pushGraphicsState(),
    rectangle(100, 300, 200, 200),
    clip(),
    endPath(),
    // The bar the clip cuts down to the plot.
    rectangle(150, -5000, 40, 10000),
    fill(),
    // A bar the clip hides whole.
    rectangle(350, 100, 20, 50),
    fill(),
    popGraphicsState(),
    // A line from inside the page to far past its right edge.
    moveTo(200, 200),
    lineTo(4000, 220),
    lineTo(4000, 230),
    closePath(),
    fill(),
  );
  return new Uint8Array(await doc.save({ useObjectStreams: false }));
}

async function pathsOf(bytes: Uint8Array): Promise<PathBox[]> {
  const session = await extractor.open(bytes);
  try {
    const out: PathBox[] = [];
    for await (const page of session.pages()) out.push(...(page.paths ?? []));
    return out;
  } finally {
    await session.close();
  }
}

describe("W-680 a path is boxed by what the clip leaves of it", () => {
  it("cuts a bar that runs past its clip to the clip (should fire)", async () => {
    const paths = await pathsOf(await clippedChart());
    // The page is y down: the clip 300..500 (y up) is 95..295.
    const bar = paths.find((p) => Math.abs(p.box.x - 150) < 0.5);
    expect(bar).toBeDefined();
    expect(bar?.box.y).toBeCloseTo(H - 500, 1);
    expect(bar?.box.height).toBeCloseTo(200, 1);
    expect(bar?.box.width).toBeCloseTo(40, 1);
  });

  it("leaves out a path the clip hides whole (should fire)", async () => {
    const paths = await pathsOf(await clippedChart());
    expect(paths.some((p) => p.box.x >= 340)).toBe(false);
  });

  it("leaves a path with no clip that bleeds off the page as drawn (should not fire)", async () => {
    // The page's edge is no clip here: W-114 tells page design by its bleeding off the page.
    const paths = await pathsOf(await clippedChart());
    const line = paths.find((p) => Math.abs(p.box.x - 200) < 0.5);
    expect(line).toBeDefined();
    expect((line?.box.x ?? 0) + (line?.box.width ?? 0)).toBeCloseTo(4000, 1);
  });

  it("leaves a bleed under a clip to the page box as drawn (should not fire)", async () => {
    // Many producers clip the whole page to its box; that clip is the page's edge, not a cut.
    const doc = await PDFDocument.create();
    const page = doc.addPage([W, H]);
    page.pushOperators(
      pushGraphicsState(),
      rectangle(0, 0, W, H),
      clip(),
      endPath(),
      rectangle(-20, -20, W + 40, 300),
      fill(),
      popGraphicsState(),
    );
    const paths = await pathsOf(new Uint8Array(await doc.save({ useObjectStreams: false })));
    expect(paths).toHaveLength(1);
    expect(paths[0]?.box.x).toBeCloseTo(-20, 1);
    expect(paths[0]?.box.width).toBeCloseTo(W + 40, 1);
    expect((paths[0]?.box.y ?? 0) + (paths[0]?.box.height ?? 0)).toBeCloseTo(H + 20, 1);
  });

  it("keeps a frame over the whole page whole under a half-page clip (should not fire)", async () => {
    // A spread clips each half to itself; a frame drawn over the whole page stays the page's.
    const doc = await PDFDocument.create();
    const page = doc.addPage([W, H]);
    page.pushOperators(
      pushGraphicsState(),
      rectangle(0, 0, W / 2, H),
      clip(),
      endPath(),
      rectangle(0, 0, W, H),
      fill(),
      rectangle(40, 100, 60, 60),
      fill(),
      popGraphicsState(),
    );
    const paths = await pathsOf(new Uint8Array(await doc.save({ useObjectStreams: false })));
    expect(paths).toHaveLength(2);
    expect(paths.find((p) => p.box.x < 1)?.box.width).toBeCloseTo(W, 1);
  });

  it("keeps a path inside the clip as drawn (should not fire)", async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([W, H]);
    page.pushOperators(
      pushGraphicsState(),
      rectangle(100, 300, 200, 200),
      clip(),
      endPath(),
      rectangle(120, 320, 30, 60),
      fill(),
      popGraphicsState(),
    );
    const paths = await pathsOf(new Uint8Array(await doc.save({ useObjectStreams: false })));
    expect(paths).toHaveLength(1);
    expect(paths[0]?.box).toEqual(
      expect.objectContaining({ x: expect.closeTo(120, 1), width: expect.closeTo(30, 1) }),
    );
    expect(paths[0]?.box.y).toBeCloseTo(H - 380, 1);
    expect(paths[0]?.box.height).toBeCloseTo(60, 1);
  });
});

// W-681 (WP-AH): once a clipped map has its real size, W-114's figure grew over the filled
// panel of text beside it (a project's partners and roles) and the table under it: the
// reader had that text only as pixels.
describe("W-681 a figure does not take in a filled panel of the page's text", () => {
  const prose = (from: number, n: number, y: number): Line[] =>
    Array.from({ length: n }, (_, k) =>
      line(bodyText(0, from + k, 64).padEnd(64, "x"), 50, y + 12 * k),
    );
  const fill = (x: number, y: number, width: number, height: number): PathBox => ({
    box: { x, y, width, height },
    stroke: false,
    fill: true,
  });
  // A street map: short slanted strokes over 175..380 × 60..150.
  const streets: PathBox[] = Array.from({ length: 40 }, (_, i) => ({
    box: { x: 175 + ((i * 37) % 190), y: 60 + ((i * 23) % 75), width: 14, height: 11 },
    stroke: true,
    fill: false,
  }));
  const mapLabels = [
    line("North Gate", 220, 100, { size: 7 }),
    line("Old Mill", 300, 130, { size: 7 }),
  ];
  const panelText = (size: number) =>
    [
      "Partners:",
      "School of Agrarian and Forest Sciences",
      "Contacts:",
      "Dr Ramona Field, coordinator",
      "Members of the outreach team",
    ].map((t, k) => line(t, 46, 74 + 14 * k, { size, width: 118 }));
  const build = (size: number) => {
    const inside = panelText(size);
    const p = page(0, [...mapLabels, ...inside, ...prose(0, 16, 180)], {
      paths: [fill(42, 60, 130, 90), ...streets],
    });
    return { p, inside };
  };

  it("keeps a panel of body-size text beside a map as text (should fire)", () => {
    const { p, inside } = build(9);
    const floats = detectPageFloats(p, floatMetrics([p]));
    expect(floats).toHaveLength(1);
    expect(floats[0]?.box.x).toBeGreaterThanOrEqual(170);
    for (const l of inside)
      expect(p.lines.find((x) => x.text === l.text)?.furniture).toBeUndefined();
  });

  it("still takes a key of small labels on a fill beside the map (should not fire)", () => {
    const { p, inside } = build(6);
    const floats = detectPageFloats(p, floatMetrics([p]));
    expect(floats).toHaveLength(1);
    expect(floats[0]?.box.x).toBeLessThanOrEqual(42);
    for (const l of inside) expect(p.lines.find((x) => x.text === l.text)?.furniture).toBe("float");
  });
});
