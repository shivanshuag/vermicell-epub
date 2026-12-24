// Thumbnails replaced by their larger copy: the picture file a thumbnail links to, a data
// attribute naming the large file, or the picture's own page on the site; only when the larger
// copy is the same picture.
import { describe, expect, it } from "vitest";
import { encodeJpeg, type Rgba } from "../src/images/codec.ts";
import { samePicture, sameStem } from "../src/images/larger.ts";
import { convertHtml } from "../src/index.ts";
import { unsized } from "../src/preclean.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const URL_ = "https://health.example/article/digestion";

/** A scene: shapes over a gradient, drawn at any size (`kind` picks one of two scenes). */
function scene(width: number, height: number, kind = 0): Rgba {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      let g: number;
      if (kind === 0) {
        g = 60 + 120 * u;
        if ((u - 0.3) ** 2 + (v - 0.4) ** 2 < 0.04) g = 20;
        if (u > 0.6 && u < 0.85 && v > 0.55 && v < 0.9) g = 240;
      } else {
        g = 200 - 150 * v;
        if ((u - 0.75) ** 2 + (v - 0.25) ** 2 < 0.03) g = 250;
        if (u > 0.1 && u < 0.3 && v > 0.6) g = 10;
      }
      const i = (y * width + x) * 4;
      data[i] = g;
      data[i + 1] = g;
      data[i + 2] = g;
      data[i + 3] = 255;
    }
  return { width, height, data };
}
const jpeg = (w: number, h: number, kind = 0) => encodeJpeg(scene(w, h, kind), 90);

const words = (n: number) => Array.from({ length: n }, (_, i) => `organ${i % 7}`).join(" ");
const paras = (n: number) =>
  Array.from(
    { length: n },
    (_, i) => `<p>Paragraph ${i}: ${words(45)}, as the notes show.</p>`,
  ).join("");
const page = (inner: string) =>
  `<html><head><title>Digestion</title></head><body><main><article><h1>Digestion</h1>${paras(3)}${inner}${paras(3)}</article></main></body></html>`;

async function convert(
  inner: string,
  files: Record<string, Uint8Array>,
  pages: Record<string, string> = {},
) {
  const fetched: string[] = [];
  const r = await convertHtml({
    html: page(inner),
    url: URL_,
    now: NOW,
    fetchImage: async (u) => files[u] ?? null,
    fetchPage: async (u) => {
      fetched.push(u);
      return pages[u] ?? null;
    },
  });
  return { kept: r.report.images.filter((i) => i.status === "kept"), fetched };
}

describe("same picture", () => {
  it("a thumbnail and its larger copy are the same picture; another picture is not", () => {
    expect(samePicture(scene(120, 80), scene(900, 600))).toBe(true);
    expect(samePicture(scene(120, 80), scene(900, 600, 1))).toBe(false);
  });

  it("a square thumbnail cut from the centre of a wide picture is the same picture", () => {
    const wide = scene(900, 600);
    // The centre 600 x 600 of the wide picture, shrunk.
    const data = new Uint8Array(90 * 90 * 4);
    for (let y = 0; y < 90; y++)
      for (let x = 0; x < 90; x++) {
        const sx = 150 + Math.floor((x * 600) / 90);
        const sy = Math.floor((y * 600) / 90);
        for (let c = 0; c < 4; c++)
          data[(y * 90 + x) * 4 + c] = wide.data[(sy * 900 + sx) * 4 + c] ?? 0;
      }
    expect(samePicture({ width: 90, height: 90, data }, wide)).toBe(true);
  });

  it("a thumbnail of the whole picture on a white margin (letterboxed) is the same picture", () => {
    const wide = scene(600, 280);
    const box = new Uint8Array(96 * 96 * 4).fill(255);
    const h = Math.round((96 * 280) / 600);
    const top = Math.floor((96 - h) / 2);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < 96; x++) {
        const sx = Math.floor((x * 600) / 96);
        const sy = Math.floor((y * 280) / h);
        for (let c = 0; c < 4; c++)
          box[((top + y) * 96 + x) * 4 + c] = wide.data[(sy * 600 + sx) * 4 + c] ?? 0;
      }
    expect(samePicture({ width: 96, height: 96, data: box }, wide)).toBe(true);
    expect(samePicture({ width: 96, height: 96, data: box }, scene(600, 280, 1))).toBe(false);
  });

  it("file names alike: a thumbnail mark or a size, not more of a name", () => {
    expect(sameStem("https://a.example/tn/1090t.jpg", "https://a.example/full/1090.jpg")).toBe(
      true,
    );
    expect(sameStem("https://a.example/map-150x150.png", "https://a.example/map.png")).toBe(true);
    expect(sameStem("https://a.example/map.png", "https://a.example/mapping-the-coast.png")).toBe(
      false,
    );
  });
});

describe("sizes in picture addresses", () => {
  it("a size suffix or a resizing query goes; an address without one is left", () => {
    expect(unsized("https://a.example/up/2026/11/harbour-300x200.jpg")).toBe(
      "https://a.example/up/2026/11/harbour.jpg",
    );
    expect(unsized("https://a.example/up/wine-8.jpg?resize=206%2C206&ssl=1")).toBe(
      "https://a.example/up/wine-8.jpg?ssl=1",
    );
    expect(unsized("https://a.example/up/harbour.jpg")).toBeUndefined();
  });
});

describe("larger copies of thumbnails", () => {
  it("a thumbnail whose address names its size takes the picture without the size", async () => {
    const { kept } = await convert(`<p><img src="/up/harbour-200x133.jpg" alt="The harbour"></p>`, {
      "https://health.example/up/harbour-200x133.jpg": jpeg(200, 133),
      "https://health.example/up/harbour.jpg": jpeg(1200, 800),
    });
    expect(kept[0]?.width).toBe(1200);
  });

  it("a thumbnail linking to its picture file is replaced by the larger file", async () => {
    const { kept } = await convert(
      `<p><a href="/photos/harbour-large.jpg"><img src="/photos/harbour-thumb.jpg" alt="The harbour"></a></p>`,
      {
        "https://health.example/photos/harbour-thumb.jpg": jpeg(150, 100),
        "https://health.example/photos/harbour-large.jpg": jpeg(1200, 800),
      },
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]?.width).toBeGreaterThan(600);
    expect(kept[0]?.converted).toContain("larger copy");
  });

  it("a linked picture that is a different picture never replaces the thumbnail", async () => {
    const { kept } = await convert(
      `<p><a href="/photos/other-large.jpg"><img src="/photos/harbour-thumb.jpg" alt="The harbour"></a></p>`,
      {
        "https://health.example/photos/harbour-thumb.jpg": jpeg(150, 100),
        "https://health.example/photos/other-large.jpg": jpeg(1200, 800, 1),
      },
    );
    expect(kept).toHaveLength(1);
    expect(kept[0]?.width).toBe(150);
  });

  it("a larger copy the book already has (the figure above its thumbnail) leaves the thumbnail", async () => {
    const { kept } = await convert(
      `<figure><img src="/photos/harbour.jpg" alt="The harbour"></figure><p><a href="/photos/harbour.jpg"><img src="/photos/harbour-thumb.jpg" alt="The harbour"></a></p>`,
      {
        "https://health.example/photos/harbour.jpg": jpeg(1200, 800),
        "https://health.example/photos/harbour-thumb.jpg": jpeg(150, 100),
      },
    );
    expect(kept.map((k) => k.width)).toEqual([1200, 150]);
  });

  it("a picture wide enough already is left as it is", async () => {
    const { kept } = await convert(
      `<p><a href="/photos/harbour-large.jpg"><img src="/photos/harbour.jpg" alt="The harbour"></a></p>`,
      {
        "https://health.example/photos/harbour.jpg": jpeg(640, 427),
        "https://health.example/photos/harbour-large.jpg": jpeg(1200, 800),
      },
    );
    expect(kept[0]?.width).toBe(640);
  });

  it("asks for the pages of the first thumbnails on the page, whichever arrives first", async () => {
    const n = 12;
    const items = Array.from(
      { length: n },
      (_, i) => `<li><img src="/t/${i}.jpg"><a href="/imagepages/${i}.htm">Organ ${i}</a></li>`,
    ).join("");
    for (const late of [0, 5]) {
      const fetched: string[] = [];
      await convertHtml({
        html: page(`<ul>${items}</ul>`),
        url: URL_,
        now: NOW,
        // One picture answers last of all.
        fetchImage: async (u) => {
          if (u.endsWith(`/${late}.jpg`)) await new Promise((go) => setTimeout(go, 100));
          return jpeg(120 + Number(/(\d+)\.jpg/.exec(u)?.[1] ?? 0), 80);
        },
        fetchPage: async (u) => {
          fetched.push(u);
          return null;
        },
      });
      expect(fetched).toEqual(
        Array.from({ length: 8 }, (_, i) => `https://health.example/imagepages/${i}.htm`),
      );
    }
  });

  it("a thumbnail beside a link to its picture page takes the page's picture", async () => {
    const { kept, fetched } = await convert(
      `<ul><li><img src="/images/tnails/1090t.jpg"><a href="/imagepages/1090.htm">Digestive system</a></li></ul>`,
      {
        "https://health.example/images/tnails/1090t.jpg": jpeg(60, 60),
        "https://health.example/images/fullsize/1090.jpg": jpeg(400, 320),
      },
      {
        "https://health.example/imagepages/1090.htm": `<html><head><title>Digestive system</title></head><body><header><img src="/logo.png" class="logo"></header><main><h1>Digestive system</h1><img src="/images/fullsize/1090.jpg" alt="Digestive system"></main></body></html>`,
      },
    );
    expect(fetched).toEqual(["https://health.example/imagepages/1090.htm"]);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.width).toBe(400);
    expect(kept[0]?.converted).toContain(
      "larger copy from https://health.example/imagepages/1090.htm",
    );
  });

  it("a link to another site's page is never fetched", async () => {
    const { kept, fetched } = await convert(
      `<ul><li><img src="/images/tnails/1090t.jpg"><a href="https://elsewhere.example/imagepages/1090.htm">Digestive system</a></li></ul>`,
      { "https://health.example/images/tnails/1090t.jpg": jpeg(60, 60) },
    );
    expect(fetched).toEqual([]);
    expect(kept[0]?.width).toBe(60);
  });
});
