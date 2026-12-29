import { expect, it } from "vitest";
import { bodyText, line, page } from "../../test/lines.ts";
import { readPages } from "../../test/pdf.ts";
import { rawPdf } from "../../test/raw-pdf.ts";
import type { Block, FloatRegion, PageLines } from "../types.ts";
import { detectPageFloats, floatMetrics, insertAt } from "./s16-floats.ts";

const prose = Array.from({ length: 14 }, (_, i) =>
  line(bodyText(0, i, 64), 50, 40 + i * 12, { width: 320 }),
);
const img = (id: string, x: number, y: number, width: number, height: number) => ({
  id,
  box: { x, y, width, height },
  pixelWidth: 400,
  pixelHeight: 300,
});
const figures = (p: PageLines) =>
  detectPageFloats(p, floatMetrics([p])).filter((f) => f.kind === "figure");
it("separates side-by-side views with distinct captions", () => {
  const p = page(
    0,
    [
      ...prose,
      line("Figure 1: First view", 50, 365),
      line("Figure 2: Second view", 210, 365),
      line("from above", 50, 377),
      line("from below", 210, 377),
    ],
    { images: [img("a", 50, 240, 155, 110), img("b", 210, 240, 155, 110)] },
  );
  const f = figures(p);
  expect(f.map((f) => f.caption?.map((l) => l.text))).toEqual([
    ["Figure 1: First view", "from above"],
    ["Figure 2: Second view", "from below"],
  ]);
});
it("uses a single picture for the inset layer on a border", () => {
  const p = page(0, [...prose], {
    images: [img("a", 70, 240, 100, 100), img("b", 75, 245, 90, 90)],
  });
  expect(figures(p)).toHaveLength(1);
});
it("records the colours of opaque stencils, skipping transparent layers", async () => {
  const draw = "200 0 0 100 25 40 cm /Im Do Q";
  const [p] = await readPages(
    rawPdf({
      content: `q 1 g ${draw} q 0 g ${draw} q /Fade gs 0 g ${draw}`,
      resources: "/XObject << /Im 7 0 R >> /ExtGState << /Fade << /ca 0.5 >> >>",
      objects: [
        {
          dict: "/Type /XObject /Subtype /Image /Width 8 /Height 2 /ImageMask true /BitsPerComponent 1",
          stream: "AZ",
        },
      ],
    }),
  );
  expect(p?.images.map((image) => image.maskFill)).toEqual(["#ffffff", "#000000", undefined]);
});

const paper = { ...img("paper", 70, 240, 220, 100), mask: true, maskFill: "#ffffff" };
const ink = { ...paper, id: "ink", maskFill: "#182530" };

it("keeps a drawing made by two opaque stencils as one picture (should fire)", () => {
  const p = page(0, [...prose], { images: [paper, ink] });
  expect(figures(p)).toMatchObject([{ box: paper.box, stencil: true }]);
});

it("leaves single stencils, overprints and unrelated layers alone (should not fire)", () => {
  for (const images of [
    [ink],
    [paper, { ...ink, maskFill: undefined }],
    [paper, { ...ink, maskFill: paper.maskFill }],
    [paper, { ...ink, pixelWidth: ink.pixelWidth / 2 }],
    [paper, { ...ink, box: { ...ink.box, x: 80 } }],
  ]) {
    expect(figures(page(0, [...prose], { images }))).toHaveLength(0);
  }
});

it("leaves a repeated stencil and a pair under type alone (should not fire)", () => {
  const images = [paper, ink];
  const p = page(0, [...prose], { images });
  expect(detectPageFloats(p, floatMetrics([p]), new Set([ink.id]))).toHaveLength(0);
  expect(figures(page(0, [...prose, line("Over the drawing", 110, 280)], { images }))).toHaveLength(
    0,
  );
});

it("keeps a centred numbered diagram title with its image", () => {
  const p = page(0, [...prose, line("Gambar 3.1. Analisis", 160, 220), line("Data", 200, 232)], {
    images: [img("a", 100, 240, 220, 120)],
  });
  expect(figures(p)[0]?.caption?.map((l) => l.text)).toEqual(["Gambar 3.1. Analisis", "Data"]);
});
it("keeps a sparse line plot together with its scale", () => {
  const p = page(
    0,
    [
      ...prose,
      line("Figure 2", 50, 230),
      line("Annual results", 50, 242, {
        style: { bold: true, italic: false, mono: false, smallCaps: false, math: false },
      }),
      ...["30", "20", "10", "0"].map((label, i) => line(label, 52, 260 + 20 * i, { size: 8 })),
    ],
    {
      paths: [
        { box: { x: 70, y: 318, width: 200, height: 0 }, stroke: true, fill: false },
        { box: { x: 73, y: 258, width: 190, height: 45 }, stroke: true, fill: false },
      ],
    },
  );
  const chart = figures(p)[0];
  expect(chart?.caption?.map((l) => l.text)).toEqual(["Figure 2", "Annual results"]);
  expect(chart?.text).toContain("30 20 10 0");
});

it("keeps side-by-side stencil diagrams in reading order below one paragraph", () => {
  const blocks: Block[] = [
    {
      kind: "paragraph",
      id: "intro",
      pageIndex: 0,
      content: [],
      box: { x: 20, y: 180, width: 380, height: 20 },
    },
    {
      kind: "figure",
      float: "figure",
      id: "left",
      imageId: "left",
      pageIndex: 0,
      width: 1,
      alt: "",
      box: { x: 20, y: 220, width: 170, height: 200 },
    },
  ];
  const right: FloatRegion = {
    kind: "figure",
    stencil: true,
    id: "right",
    text: "",
    pageIndex: 0,
    box: { x: 220, y: 234, width: 170, height: 172 },
  };
  expect(insertAt(blocks, right)).toBe(2);
  expect(insertAt(blocks, { ...right, stencil: false })).toBe(1);
});
