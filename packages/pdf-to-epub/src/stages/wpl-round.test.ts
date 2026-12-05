// WP-L round: a panel's caption stays text (W-300); a display row keeps its far pieces (W-302).

import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import { panelCaptionRow, rowMate } from "./s16-floats.ts";

describe("W-300 a panel's caption under its picture stays text", () => {
  const label = line("w1", 120, 180, { size: 8 });
  const caption = line("(a) Joint density for the first model.", 60, 260, { size: 9 });
  const piece = line("2", 150, 262, { size: 6 });

  it("takes the bottom row when it is a labelled caption", () => {
    const p = page(0, [label, caption, piece]);
    expect(panelCaptionRow([label, caption, piece], p, 10)).toEqual([caption, piece]);
  });

  it("leaves a label alone, a caption with a line under it, and text over a picture", () => {
    const alone = line("(a) w1", 60, 260, { size: 9 });
    expect(panelCaptionRow([label, alone], page(0, [label, alone]), 10)).toEqual([]);
    const under = line("axis", 60, 290, { size: 8 });
    expect(panelCaptionRow([label, caption, under], page(0, [label, caption, under]), 10)).toEqual(
      [],
    );
    const photo = page(0, [label, caption], {
      images: [
        {
          id: "im",
          box: { x: 40, y: 100, width: 300, height: 200 },
          pixelWidth: 10,
          pixelHeight: 10,
        },
      ],
    });
    expect(panelCaptionRow([label, caption], photo, 10)).toEqual([]);
  });
});

describe("W-302 a display row keeps its far pieces", () => {
  const box = { x: 100, y: 200, width: 300, height: 40 };
  const row = line("a + b + c", 110, 220);

  it("a piece on a row's baseline inside the display's width is that row's", () => {
    expect(rowMate(line("+ 12 d", 350, 220.5), [row], box, 10)).toBe(true);
  });

  it("not off the baseline, nor past the display's width", () => {
    expect(rowMate(line("+ 12 d", 350, 226), [row], box, 10)).toBe(false);
    expect(rowMate(line("+ 12 d", 420, 220), [row], box, 10)).toBe(false);
  });
});
