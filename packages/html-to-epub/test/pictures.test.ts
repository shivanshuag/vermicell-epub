// Pictures in articles: lightbox boxes, WebP-only sources, and pictures sized for e-readers.

import { unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { encodeJpeg, encodePng, type Rgba } from "../src/images/codec.ts";
import { prepareImage } from "../src/images/process.ts";
import { convertHtml } from "../src/index.ts";
import { markPictureParagraphs } from "../src/sanitize.ts";
import { article, picture } from "./helpers.ts";

const NOW = new Date("2026-01-01T00:00:00Z");
const para = (n: number) =>
  Array.from(
    { length: n },
    (_, i) =>
      `<p>Paragraph ${i + 1} of the article tells the reader something worth knowing about the subject at some length, so that it reads as running prose.</p>`,
  ).join("");
const PLACEHOLDER =
  "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";

async function convert(body: string, fetched: Record<string, Uint8Array> = {}) {
  const asked: string[] = [];
  const r = await convertHtml({
    html: `<html><head><title>A story</title></head><body><article><h1>A story</h1>${body}</article></body></html>`,
    url: "https://news.example/a-story",
    now: NOW,
    fetchImage: async (u) => {
      asked.push(u);
      return fetched[u] ?? picture(800, 500);
    },
  });
  if (!r.epub) throw new Error(`no epub: ${r.gaveUp?.message}`);
  return { r, text: article(r.epub), asked };
}

describe("pictures that open larger when clicked", () => {
  it("keeps a picture in a box named for its pop-up", async () => {
    const { text } = await convert(
      `${para(2)}<div class="image-popup-fit" title="The harbour at dawn"><img src="https://cdn.example/harbour.jpg" alt="The harbour at dawn"></div><p class="caption">The harbour at dawn, seen from the hill.</p>${para(2)}`,
    );
    expect(text).toContain('src="images/img-001.jpg"');
  });

  it("still drops a pop-up box with words in it", async () => {
    const { asked } = await convert(
      `${para(2)}<div class="popup"><img src="https://cdn.example/offer.jpg" alt="Offer"><p>Subscribe now for our offer</p></div>${para(2)}`,
    );
    expect(asked).not.toContain("https://cdn.example/offer.jpg");
  });
});

describe("<picture> sources", () => {
  it("takes a WebP source when it is the only one and the img holds a placeholder", async () => {
    const { asked } = await convert(
      `${para(2)}<figure><picture><source type="image/webp" srcset="https://cdn.example/p-800.webp 800w, https://cdn.example/p-1200.webp 1200w"><img src="${PLACEHOLDER}" alt="Harbour"></picture><figcaption>The harbour.</figcaption></figure>${para(2)}`,
    );
    expect(asked).toContain("https://cdn.example/p-1200.webp");
  });

  it("still prefers a JPEG source, and the img's own address over WebP sources", async () => {
    const one = await convert(
      `${para(2)}<picture><source type="image/webp" srcset="https://cdn.example/q.webp"><source type="image/jpeg" srcset="https://cdn.example/q.jpg"><img src="${PLACEHOLDER}" alt="Q"></picture>${para(2)}`,
    );
    expect(one.asked).toContain("https://cdn.example/q.jpg");
    expect(one.asked).not.toContain("https://cdn.example/q.webp");
    const two = await convert(
      `${para(2)}<picture><source type="image/webp" srcset="https://cdn.example/r.webp"><img src="https://cdn.example/r.jpg" alt="R"></picture>${para(2)}`,
    );
    expect(two.asked).toEqual(["https://cdn.example/r.jpg"]);
  });
});

/** A photo-like picture (noise over a gradient), with a see-through corner when `alpha`. */
function photo(width: number, height: number, alpha: boolean): Rgba {
  const data = new Uint8Array(width * height * 4);
  let seed = 7;
  const rand = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      data[i] = Math.min(255, (x * 200) / width + rand() * 55);
      data[i + 1] = Math.min(255, (y * 200) / height + rand() * 55);
      data[i + 2] = Math.min(255, 90 + rand() * 80);
      data[i + 3] = alpha && x < 20 && y < 20 ? 0 : 255;
    }
  return { width, height, data };
}

describe("pictures sized for e-readers", () => {
  it("stores a large photo saved as PNG with an alpha channel as JPEG, on white", () => {
    const png = encodePng(photo(900, 700, true));
    expect(png.length).toBeGreaterThan(600_000);
    const p = prepareImage(png, 1600);
    if (!p.ok) throw new Error(p.reason);
    expect(p.image.mediaType).toBe("image/jpeg");
    expect(p.converted).toContain("on white");
    expect(p.image.bytes.length).toBeLessThan(png.length / 2);
    expect([p.image.width, p.image.height]).toEqual([900, 700]);
  });

  it("keeps a smooth drawing saved as PNG as PNG", () => {
    const p = prepareImage(picture(900, 700, "png"), 1600);
    if (!p.ok) throw new Error(p.reason);
    expect(p.image.mediaType).toBe("image/png");
  });

  it("re-encodes a JPEG over a megabyte at its own size", () => {
    const jpg = encodeJpeg(photo(1200, 900, false), 100);
    expect(jpg.length).toBeGreaterThan(1_000_000);
    const p = prepareImage(jpg, 1600);
    if (!p.ok) throw new Error(p.reason);
    expect(p.image.mediaType).toBe("image/jpeg");
    expect(p.image.bytes.length).toBeLessThan(jpg.length);
    expect([p.image.width, p.image.height]).toEqual([1200, 900]);
  });

  it("gives the same bytes every time", () => {
    const png = encodePng(photo(900, 700, true));
    const a = prepareImage(png, 1600);
    const b = prepareImage(png, 1600);
    if (!a.ok || !b.ok) throw new Error("not prepared");
    expect(Buffer.from(a.image.bytes).equals(Buffer.from(b.image.bytes))).toBe(true);
  });
});

describe("pictures that fit a narrow screen", () => {
  it("marks a paragraph of pictures only, so the reader's first-line indent does not push it off", async () => {
    const { text } = await convert(
      `${para(2)}<p><strong><img src="https://cdn.example/c.jpg" alt="C"></strong><br><img src="https://cdn.example/d.jpg" alt="D"></p>${para(2)}`,
    );
    expect(text).toContain(
      '<p class="picture"><strong><img src="images/img-001.jpg" alt="C"/></strong><br/><img',
    );
    expect(
      markPictureParagraphs('<p><a href="https://x.example/"><img src="a.jpg" alt=""/></a></p>'),
    ).toBe('<p class="picture"><a href="https://x.example/"><img src="a.jpg" alt=""/></a></p>');
  });

  it("marks a paragraph that opens with a picture and leaves the others as they are", async () => {
    const { text } = await convert(
      `${para(2)}<p><img src="https://cdn.example/a.jpg" alt="A"> A picture, then words that run on in the same paragraph.</p><p>Words come first, then <img src="https://cdn.example/b.jpg" alt="B"> a picture inside the sentence.</p>${para(2)}`,
    );
    expect(text).toContain(
      '<p class="picture-first"><img src="images/img-001.jpg" alt="A"/> A picture',
    );
    expect(text).toContain("<p>Words come first, then <img");
    expect(text).toContain("<p>Paragraph 1 of the article");
  });

  it("adds the mark to a paragraph's own class and leaves text paragraphs alone", () => {
    expect(
      markPictureParagraphs('<p class="caption"><img src="a.jpg" alt=""/> The harbour.</p>'),
    ).toBe('<p class="caption picture-first"><img src="a.jpg" alt=""/> The harbour.</p>');
    const text =
      '<p>Words.</p>\n<p class="caption">A <em>caption</em>.</p>\n<p>More <img src="b.jpg" alt=""/></p>';
    expect(markPictureParagraphs(text)).toBe(text);
  });

  it("styles them so they start at the text's edge", async () => {
    const { r } = await convert(`${para(3)}`);
    const css = new TextDecoder().decode(unzipSync(r.epub as Uint8Array)["OEBPS/style.css"]);
    expect(css).toContain("p.picture { text-indent: 0;");
    expect(css).toContain("p.picture-first { text-indent: 0; }");
  });
});
