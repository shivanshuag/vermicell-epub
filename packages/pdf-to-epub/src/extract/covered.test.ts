import { describe, expect, it } from "vitest";
import { makePdf, readPages, type TextSpec } from "../../test/pdf.ts";
import { type Cover, type DrawnRun, paintedOver } from "./covered.ts";

const text = { x: 100, y: 200, width: 120, size: 12 };
const under: DrawnRun[] = [{ x: 100, y: 200, order: 1 }];
const cover: Cover = { box: { x: 0, y: 0, width: 400, height: 600 }, order: 5 };
const hidden = (over: {
  runs?: DrawnRun[];
  covers?: Cover[];
  shapes?: Cover[];
  pictures?: Cover[];
  starts?: Array<{ x: number; y: number }>;
}) =>
  paintedOver(
    text,
    over.runs ?? under,
    over.covers ?? [cover],
    over.shapes ?? [],
    over.pictures ?? [],
    over.starts ?? [{ x: 100, y: 200 }],
    0,
  );

describe("W-2062 text painted over", () => {
  it("is hidden by a shape drawn after it that covers it whole", () => {
    expect(hidden({})).toBe(true);
  });
  it("stays when the shape came first, or covers a part of it", () => {
    expect(hidden({ runs: [{ x: 100, y: 200, order: 9 }] })).toBe(false);
    const half = { box: { x: 0, y: 0, width: 160, height: 600 }, order: 5 };
    expect(hidden({ covers: [half] })).toBe(false);
    const low = { box: { x: 0, y: 197, width: 400, height: 100 }, order: 5 };
    expect(hidden({ covers: [low] })).toBe(false);
  });
  it("stays when it is an OCR layer", () => {
    expect(hidden({ runs: [{ x: 100, y: 200, order: 1, unseen: true }] })).toBe(false);
  });
  it("stays when it is drawn again on the shape", () => {
    expect(hidden({ runs: [...under, { x: 100, y: 200, order: 8 }] })).toBe(false);
  });
  it("is hidden though another text on its line is drawn on the shape", () => {
    const runs = [...under, { x: 150, y: 200, order: 8 }];
    expect(hidden({ runs })).toBe(false);
    expect(
      hidden({
        runs,
        starts: [
          { x: 100, y: 200 },
          { x: 150, y: 200 },
        ],
      }),
    ).toBe(true);
  });
  it("is hidden though that other text's run opens with a space", () => {
    const at = (x: number) =>
      hidden({
        runs: [...under, { x: 150, y: 200, order: 8 }],
        starts: [
          { x: 100, y: 200 },
          { x, y: 200 },
        ],
      });
    expect(at(153.4)).toBe(true);
    expect(at(165)).toBe(false);
  });
  it("is hidden though a new running head starts at the same place", () => {
    const starts = [
      { x: 100, y: 200 },
      { x: 100, y: 200.5 },
    ];
    expect(hidden({ runs: [...under, { x: 100, y: 200.5, order: 8 }], starts })).toBe(true);
    // The first of them drawn on the shape too: both show.
    const both = [6, 8].map((order, k) => ({ x: 100, y: 200 + k / 2, order }));
    expect(hidden({ runs: both, starts })).toBe(false);
  });
  it("stays when its letters are drawn as shapes, or a picture lies on it", () => {
    const letters = [100, 115, 130, 145, 160, 175, 190, 205].map((x) => ({
      box: { x, y: 191, width: 9, height: 9 },
      order: 8,
    }));
    expect(hidden({ shapes: letters })).toBe(false);
    expect(hidden({ shapes: letters.map((l) => ({ ...l, order: 3 })) })).toBe(true);
    expect(hidden({ pictures: [{ ...cover, order: 8 }] })).toBe(false);
  });
});

describe("W-2062 a page begun anew over an older one", () => {
  const all = { x: 0, y: 0, width: 420, height: 595 };
  const read = async (cover: TextSpec["cover"], old = ["The old title of the page"]) => {
    const [page] = await readPages(
      await makePdf([
        {
          texts: [
            ...old.map((text, k) => ({
              text,
              x: 60,
              y: 200 + 15 * k,
              size: 14,
              ...(k === old.length - 1 ? { cover } : {}),
            })),
            { text: "What the page says now", x: 60, y: 260 },
          ],
        },
      ]),
    );
    return { text: page?.items.map((i) => i.text).join("|"), dropped: page?.dropped };
  };

  it("leaves the older text out and names it", async () => {
    const { text, dropped } = await read(all);
    expect(text).toBe("What the page says now");
    expect(dropped).toMatchObject([
      { rule: "W-2062", kind: "painted-over", text: "The old title of the page" },
    ]);
  });
  it("keeps a passage, which artwork hides by a slip of the layout", async () => {
    const passage = [
      "This chapter follows the work of women over",
      "three decades, and shows where it has come",
      "to the same pay and the same posts as the",
      "work of men in the countries it looks at.",
    ];
    const { text, dropped } = await read(all, passage);
    for (const line of passage) expect(text).toContain(line);
    expect(dropped ?? []).toHaveLength(0);
  });
  it("keeps text under a band across the page, and under a tint", async () => {
    for (const cover of [
      { ...all, y: 150, height: 80 },
      { ...all, opacity: 0.4 },
    ])
      expect((await read(cover)).text).toContain("The old title of the page");
  });
});
