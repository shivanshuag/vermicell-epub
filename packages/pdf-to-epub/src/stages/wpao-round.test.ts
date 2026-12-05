// WP-AO round: wrong pictures. A running band repeated on every page (W-21) joined a chart's
// caption and became the figure, so the reader saw a strip of the page header for the chart;
// a photo the text column is set over was cut down to a strip of backdrop.

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PathBox, RawImage } from "../types.ts";
import { detectPageFloats, type FloatMetrics, floatMetrics } from "./s16-floats.ts";

const prose = (from: number, n: number, y: number, x = 50, width?: number): Line[] =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, from + k, 64).padEnd(64, "x"), x, y + 12 * k, width ? { width } : {}),
  );
const image = (id: string, x: number, y: number, width: number, height: number): RawImage => ({
  id,
  box: { x, y, width, height },
  pixelWidth: Math.round(width * 4),
  pixelHeight: Math.round(height * 4),
});

describe("W-820 an image repeated on many pages is never part of a figure", () => {
  // A band across the page's top, the chart's caption under it (nearer the chart than the
  // band), then the chart as a picture, then body text.
  const build = () => {
    const caption = line("Figure 2. Emissions by income group", 70, 127, { size: 10 });
    return page(0, [caption, ...prose(0, 20, 300)], {
      images: [image("band", 0, 0, 420, 93), image("chart", 70, 138, 300, 140)],
    });
  };

  it("gives the caption to the chart, not to the repeated band (should fire)", () => {
    const p = build();
    const floats = detectPageFloats(p, floatMetrics([p]), new Set(["band"]));
    const captioned = floats.find((f) => f.caption?.length);
    expect(captioned).toBeDefined();
    expect(captioned?.box.y).toBe(138);
    expect(floats.some((f) => f.box.y < 93)).toBe(false);
  });

  it("leaves the chart its caption when the band is no repeat either (should not fire)", () => {
    // The same page with the band one-off: the caption is still the chart's when the band is
    // out of the way, and a band named repeated on another page changes nothing here.
    const p = build();
    const floats = detectPageFloats(p, floatMetrics([p]), new Set(["elsewhere"]));
    expect(floats.find((f) => f.caption?.length)?.box.y).toBeDefined();
  });
});

describe("W-821 a figure its page's text cuts down to a strip is not made", () => {
  // A photo down the left half of the page under a page-wide band, with a recommendations
  // column set beside it and over the band's reach. Text here is small (10.5 pt) beside a
  // body size of 11, its line boxes half the type size, as many producers report them.
  const m: FloatMetrics = { bodySize: 11, linePitch: 13, smallSize: 10.25 };
  const L = (text: string, x: number, top: number, width: number, size = 10.5) =>
    line(text, x, top + 4, { size, width, y: top, height: size / 2 });
  const build = (photoWidth: number) => {
    const column = [
      L("•", 320, 191, 4),
      L("Strengthening the legal framework on public", 338, 191, 200),
      L("safety: reform and strengthen the existing", 338, 203, 200),
      L("statutes by widening their definitions to", 338, 216, 200),
      L("cover verbal, physical and digital forms of", 338, 228, 200),
      L("abuse across all public and private spaces.", 338, 241, 200),
      L("Ensure effective enforcement through open,", 338, 254, 200),
      L("mechanisms,", 338, 291, 60),
      L("independent", 410, 291, 57),
      L("investigation", 480, 291, 59),
      L("procedures and protections against reprisal", 338, 304, 200),
      L("and", 338, 317, 17),
      L("survivor-centred", 368, 317, 75),
      L("protections", 455, 317, 52),
      L("that", 520, 317, 19),
      L("lighten the burden of reporting and address", 338, 329, 200),
      L("the barriers that now limit the statute", 338, 342, 200),
      L("in its reach, use and effect on the ground.", 338, 354, 152),
      L("1.", 329, 406, 8, 10),
      ...Array.from({ length: 16 }, (_, k) =>
        L(bodyText(0, k, 44).padEnd(44, "x"), 347, 418 + 12 * k, 180, 10),
      ),
    ];
    const p = page(0, column, {
      width: 595,
      height: 842,
      images: [image("photo", 0, 0, photoWidth, 842)],
      paths: [
        { box: { x: 0, y: 0, width: photoWidth, height: 842 }, stroke: false, fill: true },
        { box: { x: 0, y: 55, width: 595, height: 92 }, stroke: false, fill: true },
        { box: { x: 329, y: 389, width: 88, height: 0 }, stroke: true, fill: false },
      ],
    });
    return { p, column };
  };

  it("leaves no strip picture and keeps the column's words as text (should fire)", () => {
    const { p, column } = build(304);
    const floats = detectPageFloats(p, m);
    for (const f of floats) {
      const c = f.crop ?? f.box;
      expect(c.height).toBeGreaterThan(2 * m.bodySize);
      expect(c.width).toBeGreaterThan(4 * m.bodySize);
    }
    for (const l of column) expect(p.lines.find((x) => x.text === l.text)?.float).toBeUndefined();
  });

  it("keeps a captioned photo with the column beside it whole (should not fire)", () => {
    const { column } = build(304);
    const p = page(0, [...column, L("Figure 4. The square at noon", 40, 420, 150)], {
      width: 595,
      height: 842,
      images: [image("photo", 40, 160, 250, 250)],
    });
    const floats = detectPageFloats(p, m);
    expect(floats).toHaveLength(1);
    expect(floats[0]?.crop?.height ?? 0).toBeGreaterThan(240);
    expect(floats[0]?.caption?.length).toBe(1);
  });
});

describe("W-822 running text in a figure's area stays text", () => {
  // An L-shaped diagram (a left panel and a strip along the bottom) with its explanation set
  // in small type in the free top-right corner, then body text under it.
  // A grid of small strokes 2 pt apart filling x0..x1 × y0..y1.
  const strokes = (x0: number, y0: number, x1: number, y1: number): PathBox[] => {
    const out: PathBox[] = [];
    for (let x = x0; x + 12 <= x1; x += 14)
      for (let y = y0; y + 10 <= y1; y += 12)
        out.push({ box: { x, y, width: 12, height: 10 }, stroke: true, fill: false });
    return out;
  };
  const explain = [
    "c. The forces between the particles are",
    "carried by the exchange of other ones:",
    "the photon for the electric force, the",
    "pion inside the nucleus, and the gluon",
    "between the quarks of each proton.",
  ];
  const build = (crossing: boolean, text = explain) => {
    const block = text.map((t, k) => line(t, 270, 120 + 9 * k, { size: 7, width: 125 }));
    const paths = [...strokes(50, 100, 262, 300), ...strokes(50, 220, 400, 300)];
    if (crossing)
      paths.push({ box: { x: 300, y: 130, width: 40, height: 30 }, stroke: true, fill: false });
    const labels = [line("u", 90, 150, { size: 7 }), line("d", 300, 260, { size: 7 })];
    const p = page(0, [...labels, ...block, ...prose(0, 18, 330)], { paths });
    return { p, block };
  };

  it("keeps the explanation as text, masked out of the picture (should fire)", () => {
    const { p, block } = build(false);
    const floats = detectPageFloats(p, floatMetrics([p]));
    expect(floats).toHaveLength(1);
    const f = floats[0];
    for (const l of block) expect(p.lines.find((x) => x.text === l.text)?.float).toBeUndefined();
    // the picture is not cut at the text: it still holds both panels
    expect(f?.crop?.y ?? 999).toBeLessThanOrEqual(100);
    expect(right(f?.crop)).toBeGreaterThanOrEqual(398);
    expect(f?.mask?.length ?? 0).toBeGreaterThanOrEqual(block.length);
  });

  it("leaves text with a drawing under it to the figure (should not fire)", () => {
    const { p, block } = build(true);
    detectPageFloats(p, floatMetrics([p]));
    for (const l of block) expect(p.lines.find((x) => x.text === l.text)?.float).toBeDefined();
  });

  it("leaves a stack of short labels to the figure (should not fire)", () => {
    const { p, block } = build(false, [
      "Coal",
      "Natural gas",
      "Wind and solar",
      "Hydro",
      "Nuclear",
    ]);
    detectPageFloats(p, floatMetrics([p]));
    for (const l of block) expect(p.lines.find((x) => x.text === l.text)?.float).toBeDefined();
  });

  it("leaves text an earlier stage marked to the figure, so it is not dropped (should not fire)", () => {
    const { p, block } = build(false);
    for (const l of p.lines)
      if (block.some((b) => b.text === l.text)) {
        l.furniture = "artifact";
        l.furnitureRule = "W-05";
      }
    detectPageFloats(p, floatMetrics([p]));
    for (const l of block) expect(p.lines.find((x) => x.text === l.text)?.float).toBeDefined();
  });

  it("leaves a listing in a monospaced face to the figure (should not fire)", () => {
    const { p, block } = build(false);
    for (const l of p.lines)
      if (block.some((b) => b.text === l.text))
        for (const r of l.runs) r.style = { ...r.style, mono: true };
    detectPageFloats(p, floatMetrics([p]));
    for (const l of block) expect(p.lines.find((x) => x.text === l.text)?.float).toBeDefined();
  });

  it("leaves text under a big display glyph to the figure (should not fire)", () => {
    const { p, block } = build(false);
    p.lines.push(line("“", 272, 160, { size: 48, width: 20 }));
    detectPageFloats(p, floatMetrics([p]));
    for (const l of block) expect(p.lines.find((x) => x.text === l.text)?.float).toBeDefined();
  });
});

describe("W-822 a frame round running text is no picture", () => {
  // A quoted exchange in a box ruled with thin filled bars (sides in pieces, one per line;
  // rules above and below) between paragraphs of body text: the rules made a figure of the
  // lines. The geometry is a real page's (482 x 680 pt, body 11 pt).
  const quoted = [
    "10:15 Anna: Will the work be marked for the group or for each of us",
    "on our own (not clear)?",
    "10:22 Teacher: Not settled yet",
    "10:24 Ben: Each of us, please.",
    "10:24 Teacher: We have that...",
    "10:26 Teacher: We have not talked about it yet, but it will be marked.",
  ];
  const widths = [352, 214, 114, 135, 134, 312];
  const bar = (x: number, y: number, width: number, height: number): PathBox => ({
    box: { x, y, width, height },
    stroke: false,
    fill: true,
  });
  const build = () => {
    const block = quoted.map((t, k) =>
      line(t, 73.7, 93 + 14.5 * k, { size: 11.04, width: widths[k] as number, height: 12.42 }),
    );
    const body = (from: number, n: number, y: number) =>
      prose(from, n, y, 73.7, 352).map((l, k) => {
        const b = y + 12.4 * k;
        return line(l.text, 73.7, b, { size: 11.04, width: 352, height: 12.42 });
      });
    const paths: PathBox[] = [bar(72.3, 69, 353.5, 0.5)];
    for (const y of [81.6, 166.9]) paths.push(bar(68.3, y, 362.3, 0.5));
    for (const [y, h] of [
      [82, 13.3],
      [95.4, 14.5],
      [109.9, 14.5],
      [124.4, 14.5],
      [138.9, 14.5],
      [153.4, 13.4],
    ] as const)
      for (const x of [67.9, 430.6]) paths.push(bar(x, y, 0.5, h));
    const p = page(0, [...body(0, 1, 65), ...block, ...body(1, 28, 202)], { paths });
    p.width = 481.9;
    p.height = 680.3;
    return { p, block };
  };
  const m: FloatMetrics = { bodySize: 11, linePitch: 12.5, smallSize: 10.25 };

  it("keeps the lines as text and makes no picture of them (should fire)", () => {
    const { p, block } = build();
    const floats = detectPageFloats(p, m);
    for (const l of block) expect(p.lines.find((x) => x.text === l.text)?.float).toBeUndefined();
    expect(floats).toHaveLength(0);
  });

  it("keeps a figure whose frame holds a drawing beside the text (should not fire)", () => {
    const { p } = build();
    p.paths?.push(bar(330, 112, 60, 40));
    const before = detectPageFloats(build().p, m).length;
    const floats = detectPageFloats(p, m);
    expect(floats.length).toBeGreaterThan(before);
  });
});

const right = (b?: { x: number; width: number }) => (b ? b.x + b.width : 0);
