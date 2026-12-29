import { describe, expect, it, vi } from "vitest";
import { line } from "../../test/lines.ts";
import { imageSize } from "../epub/png.ts";
import type { Block, FigureBlock, ImageBytes, RawImage, TableBlock } from "../types.ts";
import {
  chooseCover,
  coverWords,
  encodeImage,
  filterImages,
  type ImagePage,
  placeFigures,
} from "./s16-images.ts";

import { sharedCaptionId } from "./s16-side-captions.ts";

const img = (id: string, x: number, y: number, w: number, h: number, px = 400): RawImage => ({
  id,
  box: { x, y, width: w, height: h },
  pixelWidth: px,
  pixelHeight: px,
});
// An opaque mid-grey. The page drawing W-132 checks against is not given (raw renders come back
// empty), so the picture keeps its own pixels.
const rgba = (w: number, h: number): ImageBytes => {
  const data = new Uint8ClampedArray(w * h * 4).fill(100);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { rgba: { data, width: w, height: h } };
};
const page = (extra: Partial<ImagePage> = {}): ImagePage => ({
  index: 0,
  width: 400,
  height: 600,
  kind: "text",
  images: [],
  lines: [line("Some body text on the page here.", 50, 100), line("More body text.", 50, 500)],
  ...extra,
});
const fakeSource = (render = true) => ({
  image: async () => {
    // Not one colour: a darker left half.
    const out = rgba(40, 30);
    const data = out.rgba?.data as Uint8ClampedArray;
    for (let i = 0; i < data.length; i += 4) if ((i / 4) % 40 < 20) data.fill(30, i, i + 3);
    return out;
  },
  render: render
    ? async (_: number, o: { raw?: boolean }) => (o.raw ? undefined : rgba(80, 120))
    : undefined,
});

describe("W-79 image filtering", () => {
  it("drops backgrounds, furniture, tiny images and keeps rules apart", () => {
    const out = filterImages(
      page({
        images: [
          img("bg", 0, 0, 400, 600),
          img("logo", 10, 10, 50, 50),
          img("tiny", 100, 200, 3, 3, 8),
          img("rule", 50, 300, 300, 1),
          img("fig", 100, 200, 200, 150),
        ],
      }),
      new Set(["logo"]),
    );
    expect(out.kept.map((i) => i.id)).toEqual(["fig"]);
    expect(out.rules.map((i) => i.id)).toEqual(["rule"]);
    expect(out.dropped.map((d) => d.reason)).toEqual(["background", "furniture", "tiny"]);
  });
});

describe("W-79 a stencil illustration in the text", () => {
  const stencil = { ...img("stencil", 70, 200, 110, 90), mask: true };
  const raw = vi.fn(async () => fakeSource().image());
  const draw = async (images: RawImage[], blank = false) =>
    placeFigures({
      pages: [page({ images })],
      blocks: [],
      bodySize: 10,
      source: {
        image: raw,
        render: async () => (blank ? rgba(30, 30) : fakeSource().image()),
      },
    });
  it("keeps the page's drawing of a lone stencil (should fire)", async () => {
    expect((await draw([stencil])).figures).toBe(1);
    expect(raw).not.toHaveBeenCalled();
  });
  it("requires a renderer, surrounding text and a non-repeating illustration", () => {
    const p = page({ images: [stencil] });
    expect(filterImages(p).kept).toHaveLength(0);
    expect(filterImages(p, new Set(["stencil"]), new Set(), 10).kept).toHaveLength(0);
    for (const l of p.lines) {
      expect(filterImages({ ...p, lines: [l] }, new Set(), new Set(), 10).kept).toHaveLength(0);
    }
  });
  it("leaves out flat paint, overprints and stencils on text (should not fire)", async () => {
    expect((await draw([stencil], true)).figures).toBe(0);
    expect((await draw([stencil, { ...stencil, id: "other" }])).figures).toBe(0);
    expect((await draw([{ ...stencil, box: { ...stencil.box, y: 90 } }])).figures).toBe(0);
  });
});

describe("W-80/W-81 figures and captions", () => {
  it("attaches a side caption across the paragraph sharing the picture width only to its own image", async () => {
    const place = async (id: string) => {
      const words = "The station entrance.";
      const caption = [
        line("The station", 270, 316, { size: 8 }),
        line("entrance.", 270, 326, { size: 8 }),
      ];
      for (const l of caption) l.caption = sharedCaptionId(id);
      const blocks: Block[] = [
        {
          kind: "paragraph",
          id: "story",
          pageIndex: 0,
          box: { x: 50, y: 316, width: 180, height: 48 },
          content: [{ kind: "text", text: "The rest of the story." }],
        },
        {
          kind: "paragraph",
          id: "caption",
          pageIndex: 0,
          box: { x: 270, y: 308, width: 78, height: 18 },
          lines: caption,
          content: [{ kind: "text", text: words }],
        },
      ];
      const out = await placeFigures({
        blocks,
        pages: [page({ images: [img("photo", 50, 100, 300, 200)] })],
        source: fakeSource(),
        bodySize: 10,
      });
      return out.blocks;
    };
    const result = await place("photo");
    expect(result.map((b) => b.id)).toEqual(["fig-p1-1", "story"]);
    expect((result[0] as FigureBlock).alt).toBe("The station entrance.");
    expect((await place("other")).map((b) => b.id)).toEqual(["fig-p1-1", "story", "caption"]);
  });

  it("places a figure before the first block below it, sizes it and takes its caption", async () => {
    const blocks: Block[] = [
      {
        kind: "paragraph",
        id: "a",
        pageIndex: 0,
        box: { x: 50, y: 90, width: 300, height: 20 },
        content: [{ kind: "text", text: "Above." }],
      },
      {
        kind: "paragraph",
        id: "cap",
        pageIndex: 0,
        box: { x: 120, y: 360, width: 120, height: 10 },
        content: [{ kind: "text", text: "Figure 1. A drawing." }],
      },
      {
        kind: "paragraph",
        id: "b",
        pageIndex: 0,
        box: { x: 50, y: 490, width: 300, height: 20 },
        content: [{ kind: "text", text: "Below." }],
      },
    ];
    const out = await placeFigures({
      blocks,
      pages: [
        page({
          images: [img("im", 120, 200, 120, 150)],
          regions: [{ x: 50, y: 60, width: 300, height: 480 }],
        }),
      ],
      source: fakeSource(),
    });
    expect(out.blocks.map((b) => b.id)).toEqual(["a", "fig-p1-1", "b"]);
    const fig = out.blocks[1] as FigureBlock;
    expect(fig.width).toBeCloseTo(0.4, 2);
    expect(fig.caption).toEqual([{ kind: "text", text: "Figure 1. A drawing." }]);
    expect(out.captions).toBe(1);
    const image = out.images[fig.imageId];
    expect(image?.mediaType).toBe("image/png");
    expect(imageSize(image?.bytes as Uint8Array)).toEqual({ width: 40, height: 30 });
  });

  it("gives a label alone in its paragraph the small type under it (W-1830)", async () => {
    const block = (id: string, text: string, y: number, size: number, x = 120): Block => ({
      kind: "paragraph",
      id,
      pageIndex: 0,
      box: { x, y, width: 160, height: size },
      lines: [line(text, x, y + size, { size })],
      content: [{ kind: "text", text }],
    });
    const place = async (next: Block) => {
      const out = await placeFigures({
        blocks: [block("label", "FIGURE 3", 360, 6), next],
        pages: [page({ images: [img("im", 120, 200, 120, 150)] })],
        source: fakeSource(),
        bodySize: 10,
      });
      const fig = out.blocks.find((b) => b.kind === "figure") as FigureBlock;
      return fig.caption?.map((i) => (i.kind === "text" ? i.text : "")).join("");
    };
    expect(await place(block("w", "Mean of the ratings.", 368, 8))).toBe(
      "FIGURE 3 Mean of the ratings.",
    );
    // Running text, a line further off, a line that starts elsewhere, and another title.
    expect(await place(block("w", "The text runs on.", 368, 10))).toBe("FIGURE 3");
    expect(await place(block("w", "A note set apart.", 390, 8))).toBe("FIGURE 3");
    expect(await place(block("w", "A note at the side.", 368, 8, 60))).toBe("FIGURE 3");
    expect(await place(block("w", "Table 3 Ratings.", 368, 8))).toBe("FIGURE 3");
  });

  it("keeps a table as a picture of its region with a renderer, as rows without (W-65)", async () => {
    const table: TableBlock = {
      kind: "table",
      id: "t1",
      pageIndex: 0,
      box: { x: 50, y: 200, width: 300, height: 80 },
      rows: [
        ["a", "b"],
        ["c", "d"],
      ],
    };
    const withRenderer = await placeFigures({
      blocks: [table],
      pages: [page()],
      source: fakeSource(),
    });
    expect(withRenderer.blocks[0]).toMatchObject({ kind: "figure", table: true, alt: "a b c d" });
    expect(withRenderer.tablesAsImages).toBe(1);
    const without = await placeFigures({
      blocks: [table],
      pages: [page()],
      source: fakeSource(false),
    });
    expect(without.blocks[0]?.kind).toBe("table");
    expect(without.tablesAsRows).toBe(1);
  });

  it("downscales past MAX_IMAGE_PX", () => {
    const out = encodeImage(rgba(300, 100), 150);
    expect([out?.width, out?.height]).toEqual([150, 50]);
  });
});

describe("W-743 page 1 drawn whole as the cover (WP-AK)", () => {
  const blocks: Block[] = [
    {
      kind: "paragraph",
      id: "a",
      pageIndex: 0,
      box: { x: 50, y: 90, width: 300, height: 20 },
      content: [{ kind: "text", text: "Masthead." }],
    },
  ];
  const pages = [
    page({
      images: [img("im", 60, 150, 300, 380)],
      regions: [{ x: 50, y: 60, width: 300, height: 480 }],
    }),
  ];

  it("places no picture of the page that is the cover (should fire)", async () => {
    const out = await placeFigures({ blocks, pages, source: fakeSource(), coverPage: 0 });
    expect(out.blocks.map((b) => b.id)).toEqual(["a"]);
    expect(out.dropped).toContainEqual({ pageIndex: 0, id: "im", reason: "cover" });
  });
  it("still places the pictures of other pages (should not fire)", async () => {
    const out = await placeFigures({ blocks, pages, source: fakeSource(), coverPage: 1 });
    expect(out.blocks.map((b) => b.kind)).toEqual(["paragraph", "figure"]);
  });
});

describe("W-82 cover", () => {
  it("step 1: a page-filling image is the cover and the page leaves the flow", async () => {
    const out = await chooseCover({
      page: page({ kind: "image-only", lines: [], images: [img("c", 0, 0, 400, 600, 1200)] }),
      source: fakeSource(),
    });
    expect(out.how).toBe("image");
    expect(out.removePage).toBe(true);
    expect(out.cover?.mediaType).toBe("image/png");
  });

  it("step 2 (W-151): a typographic page is rendered and its text stays, as does a text-heavy one", async () => {
    const typo = await chooseCover({
      page: page({ lines: [line("A Title", 100, 200)] }),
      source: fakeSource(),
    });
    expect([typo.how, typo.removePage]).toEqual(["render", false]);
    const long = await chooseCover({
      page: page({
        lines: Array.from({ length: 10 }, (_, i) =>
          line("seven words of body text in here", 50, 100 + i * 14),
        ),
      }),
      source: fakeSource(),
    });
    expect([long.how, long.removePage]).toEqual(["render", false]);
  });

  it("step 2 (WP-G, W-151): a page 1 keeps its text, alone or not; Han and kana count as words", async () => {
    const letter = page({ lines: [line("Dear Ms Smith, thank you for your letter.", 50, 100)] });
    const alone = await chooseCover({ page: letter, source: fakeSource(), otherText: false });
    expect(alone.removePage).toBe(false);
    const first = await chooseCover({ page: letter, source: fakeSource(), otherText: true });
    expect(first.removePage).toBe(false);
    expect(coverWords("台北市長候選人 to visit 東京")).toBe(11);
    expect(coverWords("ฮอนด้าเผยโฉม Honda")).toBe(4);
  });

  it("step 3: no renderer gives no cover and says so; a caller's cover wins", async () => {
    const none = await chooseCover({ page: page(), source: { image: async () => undefined } });
    expect(none.how).toBe("none");
    expect(none.warnings[0]).toMatch(/^cover-none/);
    const png = encodeImage(rgba(2, 2))?.bytes as Uint8Array;
    const caller = await chooseCover({ page: page(), source: fakeSource(), callerCover: png });
    expect(caller.how).toBe("caller");
    expect(caller.cover?.mediaType).toBe("image/png");
  });
});

describe("W-1284 a picture drawn again at the same place", () => {
  it("places an image the page draws twice in one box once", async () => {
    const out = await placeFigures({
      blocks: [],
      pages: [page({ images: [img("a", 100, 200, 200, 150), img("a", 100, 200, 200, 150)] })],
      source: fakeSource(),
    });
    expect(out.figures).toBe(1);
    expect(out.dropped).toEqual([{ pageIndex: 0, id: "a", reason: "repeat" }]);
  });

  it("draws a box from the page once when two pictures share it", async () => {
    const asked: number[] = [];
    const out = await placeFigures({
      blocks: [],
      pages: [page({ images: [img("a", 100, 200, 200, 150), img("b", 100.5, 200, 200, 150)] })],
      source: {
        image: async () => undefined,
        render: async (_: number, o: { raw?: boolean; scale: number }) => {
          if (!o.raw) asked.push(o.scale);
          return o.raw ? undefined : rgba(80, 120);
        },
      },
    });
    expect(out.figures).toBe(1);
    expect(asked).toHaveLength(1);
    expect(out.dropped).toEqual([{ pageIndex: 0, id: "b", reason: "repeat" }]);
  });

  it("shows a picture inside a box drawn from a page with no text once", async () => {
    const place = (lines: ImagePage["lines"]) =>
      placeFigures({
        blocks: [],
        pages: [
          page({ images: [img("a", 50, 100, 300, 400), img("b", 80, 150, 200, 150)], lines }),
        ],
        source: {
          image: async (_: number, id: string) => (id === "b" ? rgba(80, 60) : undefined),
          render: async (_: number, o: { raw?: boolean }) => (o.raw ? undefined : rgba(80, 120)),
        },
      });
    const bare = await place([]);
    expect(bare.figures).toBe(1);
    expect(bare.dropped).toEqual([{ pageIndex: 0, id: "b", reason: "repeat" }]);
    // Beside text, the inner picture keeps its own pixels.
    expect((await place([line("Words under the picture", 60, 520)])).figures).toBe(2);
  });
  it("keeps two pictures in different places", async () => {
    const out = await placeFigures({
      blocks: [],
      pages: [page({ images: [img("a", 100, 200, 200, 150), img("a", 100, 380, 200, 100)] })],
      source: fakeSource(),
    });
    expect(out.figures).toBe(2);
  });
});

describe("W-1283 the time cap in the figure stage", () => {
  it("stops before drawing once the time is spent", async () => {
    let asked = 0;
    const out = await placeFigures({
      blocks: [],
      pages: [page({ images: [img("a", 100, 200, 200, 150)] })],
      source: {
        image: async () => {
          asked++;
          return undefined;
        },
        render: async () => {
          asked++;
          return rgba(80, 120);
        },
      },
      overTime: () => true,
    });
    expect(out.stopped).toBe(true);
    expect(out.figures).toBe(0);
    expect(asked).toBe(0);
  });
});
