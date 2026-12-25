// WP-BH round: readable text held in picture crops. A decorative frame chained a portrait and
// a photo a column apart into one figure; the column's text wrapped round a drawing went
// into it; cards of text with a photo on them, photos with text laid over them and two photos
// set corner to corner each made one picture of the paragraphs around them.

import { describe, expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import type { Line, PageLines, PathBox, RawImage } from "../types.ts";
import { detectPageFloats, type FloatMetrics } from "./s16-floats.ts";

const m: FloatMetrics = { bodySize: 10, linePitch: 12, smallSize: 8 };
const image = (id: string, x: number, y: number, width: number, height: number): RawImage => ({
  id,
  box: { x, y, width, height },
  pixelWidth: Math.round(width * 4),
  pixelHeight: Math.round(height * 4),
});
const stroke = (x: number, y: number, width: number, height: number): PathBox => ({
  box: { x, y, width, height },
  stroke: true,
  fill: false,
});
const fill = (x: number, y: number, width: number, height: number): PathBox => ({
  box: { x, y, width, height },
  stroke: false,
  fill: true,
});
/** A thin frame drawn round a picture. */
const frame = (b: { x: number; y: number; width: number; height: number }): PathBox =>
  stroke(b.x, b.y, b.width, b.height);
/** A grid of small strokes filling x0..x1 × y0..y1 (a drawing). */
const strokes = (x0: number, y0: number, x1: number, y1: number): PathBox[] => {
  const out: PathBox[] = [];
  for (let x = x0; x + 12 <= x1; x += 14)
    for (let y = y0; y + 10 <= y1; y += 12) out.push(stroke(x, y, 12, 10));
  return out;
};
/** `n` lines of body text from baseline `y`, `pitch` apart. */
const prose = (from: number, n: number, y: number, x: number, width: number, pitch = 12) =>
  Array.from({ length: n }, (_, k) =>
    line(bodyText(0, from + k, Math.round(width / 5)), x, y + pitch * k, { width }),
  );
const held = (p: PageLines, ls: Line[]) =>
  ls.filter((l) => p.lines.find((x) => x.text === l.text)?.float !== undefined).length;

describe("W-1160 a band is split again into the pieces still near each other", () => {
  // A thin frame drawn round the article's top, a portrait at the left beside a deck and a
  // photo at the right, the article's body under them inside the frame.
  const build = (touching: boolean) => {
    const deck = [
      line("The society's work in", 80, 75, { size: 9, width: 100 }),
      line("the first half of the", 80, 86, { size: 9, width: 100 }),
      line("year, told by its staff", 80, 97, { size: 9, width: 100 }),
      line("by A. Writer", 80, 112, { size: 7, width: 50 }),
    ];
    const portrait = touching
      ? image("portrait", 190, 66, 30, 30)
      : image("portrait", 40, 66, 30, 30);
    const images = [portrait, image("photo", 220, 60, 160, 110)];
    const body = prose(0, 20, 200, 40, 340);
    const p = page(0, [...deck, ...body], {
      images,
      paths: [stroke(30, 40, 360, 500), ...images.map((im) => frame(im.box))],
    });
    return { p, deck };
  };

  it("keeps the deck between a portrait and a photo a column apart as text (should fire)", () => {
    const { p, deck } = build(false);
    detectPageFloats(p, m);
    expect(held(p, deck)).toBe(0);
  });

  it("keeps a portrait that touches the photo one picture with it (should not fire)", () => {
    const { p } = build(true);
    p.lines.push(line("Fig", 300, 120, { size: 6 }));
    const floats = detectPageFloats(p, m);
    const f = floats.find((x) => x.box.x <= 190 && x.box.x + x.box.width >= 380);
    expect(f).toBeDefined();
  });

  it("does not split a band at an icon (should not fire)", () => {
    // a broken picture's placeholder icon, under two em, in its alt-text box beside the photo
    const deck = [
      line("The society's work in", 80, 75, { size: 9, width: 100 }),
      line("the first half of the", 80, 86, { size: 9, width: 100 }),
    ];
    const photo = image("photo", 220, 60, 160, 110);
    const images = [image("icon", 40, 66, 8, 8), photo];
    const p = page(0, [...deck, ...prose(0, 20, 200, 40, 340)], {
      images,
      paths: [stroke(30, 40, 360, 500), stroke(40, 66, 30, 30), frame(photo.box)],
    });
    const floats = detectPageFloats(p, m);
    expect(floats.some((x) => x.box.x <= 40 && x.box.x + x.box.width >= 380)).toBe(true);
  });
});

describe("W-1161 the column's text wrapped round a drawing stays text", () => {
  // A round drawing set into a text column: the column's lines above and below run the full
  // measure, the lines beside the drawing start right of it.
  const build = (gap: boolean) => {
    // the drawing's outline: its box reaches under the wrapped lines' starts
    const drawing = [...strokes(50, 200, 170, 320), stroke(50, 198, 130, 126)];
    const above = prose(0, 8, gap ? 100 : 105, 50, 250);
    const wrapped = Array.from({ length: 9 }, (_, k) =>
      line(
        ["year and how they", "compare to the past", "and to the record"][k % 3] as string,
        164,
        205 + 12 * k,
        {
          width: 90,
        },
      ),
    );
    const below = prose(20, 8, gap ? 345 : 313 + 12, 50, 250);
    const p = page(0, [...above, ...wrapped, ...below], { paths: drawing });
    if (gap) {
      // the column's text stops two pitches above and below the labels
      for (const l of p.lines)
        if (l.box.x === 50 && l.baseline > 180 && l.baseline < 200) l.text = "";
    }
    return { p, wrapped };
  };

  it("leaves the wrapped lines out of the picture (should fire)", () => {
    const { p, wrapped } = build(false);
    const floats = detectPageFloats(p, m);
    expect(held(p, wrapped)).toBe(0);
    const f = floats[0];
    expect(f).toBeDefined();
    // the picture ends at its own ink, not at the wrapped lines' ends
    expect((f?.box.x ?? 0) + (f?.box.width ?? 999)).toBeLessThanOrEqual(181);
  });

  it("leaves labels set apart from the column to the figure (should not fire)", () => {
    const drawing = [...strokes(50, 200, 170, 320), stroke(50, 198, 130, 126)];
    const labels = Array.from({ length: 6 }, (_, k) =>
      line(["inlet and the pump", "outlet to the tank"][k % 2] as string, 164, 210 + 18 * k, {
        width: 90,
      }),
    );
    const p = page(0, [...prose(0, 6, 60, 50, 250), ...labels, ...prose(20, 6, 400, 50, 250)], {
      paths: drawing,
    });
    detectPageFloats(p, m);
    expect(held(p, labels)).toBe(labels.length);
  });

  it("leaves labels that only touch the next column's lines at an edge to the figure (should not fire)", () => {
    const drawing = [...strokes(50, 200, 170, 320), stroke(50, 198, 130, 126)];
    const labels = Array.from({ length: 6 }, (_, k) =>
      line(["inlet and the pump", "outlet to the tank"][k % 2] as string, 164, 210 + 18 * k, {
        width: 90,
      }),
    );
    // the next column's text starts just left of the labels' ends, its last line a pitch above
    const next = prose(40, 9, 102, 250, 200);
    const p = page(0, [...prose(0, 6, 60, 50, 180), ...next, ...labels], { paths: drawing });
    detectPageFloats(p, m);
    expect(held(p, labels)).toBe(labels.length);
  });
});

describe("W-1162 a block's next short paragraph is running text too", () => {
  const explain = [
    "c. The forces between the particles are",
    "carried by the exchange of other ones:",
    "the photon for the electric force, the",
    "pion inside the nucleus, and the gluon",
    "between the quarks of each proton.",
  ];
  const more = ["All of them are bosons, and the", "photon has no mass at all."];
  const build = (space: number) => {
    const block = explain.map((t, k) => line(t, 270, 120 + 9 * k, { size: 7, width: 125 }));
    const after = more.map((t, k) =>
      line(t, 270, 120 + 9 * 4 + space + 9 * k, { size: 7, width: 125 }),
    );
    const paths = [...strokes(50, 100, 262, 300), ...strokes(50, 230, 400, 300)];
    const labels = [line("u", 90, 150, { size: 7 }), line("d", 300, 280, { size: 7 })];
    const p = page(0, [...labels, ...block, ...after, ...prose(0, 18, 330, 50, 340)], { paths });
    return { p, block, after };
  };

  it("keeps a paragraph after a paragraph space as text (should fire)", () => {
    const { p, block, after } = build(16);
    detectPageFloats(p, m);
    expect(held(p, block)).toBe(0);
    expect(held(p, after)).toBe(0);
  });

  it("leaves lines further down than a paragraph space to the figure (should not fire)", () => {
    const { p, after } = build(22);
    detectPageFloats(p, m);
    expect(held(p, after)).toBe(after.length);
  });
});

describe("W-1163 a card holding a photo and running text is a backdrop", () => {
  const build = (labels: boolean) => {
    const text = labels
      ? ["Pump", "Valve", "Inlet", "Tank", "Outlet"].map((t, k) => line(t, 170, 120 + 12 * k))
      : prose(0, 6, 120, 170, 195);
    // a big opening quote mark set over the text's first lines
    const mark = line("\u201c", 166, 140, { size: 40, width: 14 });
    const p = page(
      0,
      [...prose(10, 6, 40, 40, 340), ...text, mark, ...prose(20, 12, 330, 40, 340)],
      {
        images: [image("photo", 50, 110, 100, 80)],
        paths: [fill(40, 100, 340, 200)],
      },
    );
    return { p, text };
  };

  it("keeps the card's paragraphs as text (should fire)", () => {
    const { p, text } = build(false);
    detectPageFloats(p, m);
    expect(held(p, text)).toBe(0);
  });

  it("takes the card's own outline and side rule with it (should fire)", () => {
    const { p, text } = build(false);
    p.paths?.push(stroke(40, 100, 340, 200), stroke(44, 100, 0, 200));
    detectPageFloats(p, m);
    expect(held(p, text)).toBe(0);
  });

  it("takes a card on it holding photos over their small caption with it (should fire)", () => {
    const { p, text } = build(false);
    // a darker panel over the card's middle, with two photos and their caption in small type
    p.paths?.push(fill(45, 195, 330, 100));
    p.images.push(image("left", 55, 200, 150, 60), image("right", 215, 200, 150, 60));
    const caption = [
      line("Workshops help people sequence the options before the modelling", 55, 272, {
        size: 8,
        width: 300,
      }),
    ];
    p.lines.push(...caption);
    p.lines.sort((a, b) => a.box.y - b.box.y);
    detectPageFloats(p, m);
    expect(held(p, text)).toBe(0);
    expect(held(p, caption)).toBe(0);
  });

  it.each([
    ["a data image", 230, 80],
    ["a displayed equation", 150, 18],
  ] as const)("keeps a titled inset's paragraphs separate from %s", (_, width, height) => {
    const title = line("Worked problem", 50, 114, { size: 8 });
    const text = prose(0, 8, 142, 50, 315).map((l) =>
      line(l.text, 50, l.baseline, { size: 9, width: 315 }),
    );
    const caption = line("Table 1. Data", 120, 260 + height, { size: 8 });
    const p = page(0, [title, ...text, caption], {
      images: [image("data", 90, 250, width, height)],
      paths: [fill(40, 100, 340, 250), fill(40, 100, 340, 22)],
    });
    detectPageFloats(p, m);
    expect(held(p, [title, ...text])).toBe(0);
    expect(p.floats?.some((f) => f.box.y < 230)).toBe(false);
  });

  it("keeps sparse labels under a title bar in the diagram", () => {
    const { p, text } = build(true);
    p.lines.push(line("Flow diagram", 50, 111, { size: 8 }));
    p.paths?.push(fill(40, 100, 340, 14));
    detectPageFloats(p, m);
    expect(held(p, text)).toBe(text.length);
  });

  it("leaves a card of short labels beside a photo to the figure (should not fire)", () => {
    const { p, text } = build(true);
    detectPageFloats(p, m);
    expect(held(p, text)).toBe(text.length);
  });
});

describe("W-1164 a photo with running text laid over it is placed without it", () => {
  const build = (labels: boolean) => {
    const text = labels
      ? ["Peak", "Ridge", "Valley", "River", "Lake"].map((t, k) =>
          line(t, 60, 130 + 30 * k, { size: 8 }),
        )
      : [
          "A chime marks the high and low",
          "tides through a small speaker set",
          "in the clock's case, and a light",
          "shows the hours of the next tide",
          "on the face beside the hands.",
        ].map((t, k) => line(t, 60, 130 + 10 * k, { size: 8, width: 130 }));
    // a name on the photo, apart from the text
    const name = line("North face", 300, 280, { size: 8 });
    const p = page(
      0,
      [...prose(0, 6, 40, 40, 340), ...text, name, ...prose(20, 12, 330, 40, 340)],
      {
        images: [image("photo", 40, 110, 340, 200)],
        paths: [frame({ x: 40, y: 110, width: 340, height: 200 })],
      },
    );
    return { p, text };
  };

  it("keeps the text as text and makes no crop (should fire)", () => {
    const { p, text } = build(false);
    const floats = detectPageFloats(p, m);
    expect(held(p, text)).toBe(0);
    expect(floats).toHaveLength(0);
  });

  it("keeps a title that starts over the photo and ends on it as text", () => {
    const title = (text: string, y: number) => line(text, 60, y, { size: 24, width: 300 });
    const build2 = (over: boolean) => {
      const last = title("the northern harbours", 128);
      const first = over ? [title("A light that shows the tide in", 96)] : [];
      const p = page(0, [...first, last, ...prose(20, 12, 330, 40, 340)], {
        images: [image("photo", 40, 110, 340, 200)],
        paths: [frame({ x: 40, y: 110, width: 340, height: 200 })],
      });
      detectPageFloats(p, m);
      return held(p, [last]);
    };
    expect(build2(true)).toBe(0);
    expect(build2(false)).toBe(1);
  });

  it("leaves a photo with short labels on it a figure (should not fire)", () => {
    const { p, text } = build(true);
    const floats = detectPageFloats(p, m);
    expect(floats).toHaveLength(1);
    expect(held(p, text)).toBe(text.length);
  });

  it("leaves a picture with many one-word labels beside its text a figure (should not fire)", () => {
    const { p } = build(false);
    // a map's step numbers and codes, spread over the picture's right half
    const labels = ["1.", "2.", "3.", "01001000 72", "4.", "Cable"].map((t, k) =>
      line(t, 250 + 20 * (k % 3), 130 + 28 * k, { size: 8 }),
    );
    p.lines.push(...labels);
    p.lines.sort((a, b) => a.box.y - b.box.y);
    const floats = detectPageFloats(p, m);
    expect(floats).toHaveLength(1);
    expect(held(p, labels)).toBe(labels.length);
  });
});

describe("W-1165 two figures meeting at a corner stay apart over text between them", () => {
  const build = (between: boolean) => {
    const left = between ? prose(0, 10, 110, 20, 190) : [];
    const right = between ? prose(20, 10, 270, 240, 160) : [];
    const labels = [line("a", 300, 180, { size: 6 }), line("b", 100, 330, { size: 6 })];
    const p = page(0, [...left, ...right, ...labels], {
      images: [image("one", 220, 100, 180, 150), image("two", 20, 240, 210, 160)],
      paths: [
        frame({ x: 220, y: 100, width: 180, height: 150 }),
        frame({ x: 20, y: 240, width: 210, height: 160 }),
      ],
    });
    return { p, text: [...left, ...right] };
  };

  it("keeps the columns between them as text (should fire)", () => {
    const { p, text } = build(true);
    const floats = detectPageFloats(p, m);
    expect(held(p, text)).toBe(0);
    expect(floats.length).toBe(2);
  });

  it("joins them when nothing lies between (should not fire)", () => {
    const { p } = build(false);
    const floats = detectPageFloats(p, m);
    expect(floats.length).toBe(1);
  });
});
