// AVIF pictures go into the book as JPEG (or PNG when they have transparency), decoded by the
// decoder given (Node: @napi-rs/canvas, which also makes the test's AVIF); with none, they are
// dropped and a link to each stays in the text, as before.
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { sniff } from "../src/images/sniff.ts";
import { convertHtml } from "../src/index.ts";
import { nodeImageDecoder } from "../src/node.ts";
import { opf, unzip } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const URL_ = "https://blog.example/2026/harbour";
const words = (n: number) => Array.from({ length: n }, (_, i) => `harbour${i % 7}`).join(" ");
const paras = (from: number, n: number) =>
  Array.from(
    { length: n },
    (_, i) => `<p>Paragraph ${from + i}: ${words(45)}, as the records show, and then.</p>`,
  ).join("");
const PAGE = `<html><head><title>The harbour | The Example Blog</title></head><body><main><article><h1>The harbour</h1>${paras(1, 3)}<figure><img src="/pics/boats.avif" alt="Boats at dawn"><figcaption>Boats at dawn.</figcaption></figure>${paras(4, 3)}</article></main></body></html>`;

interface Canvas {
  createCanvas(
    w: number,
    h: number,
  ): {
    getContext(k: "2d"): {
      fillStyle: string;
      fillRect(x: number, y: number, w: number, h: number): void;
    };
    encode(kind: "avif"): Promise<Uint8Array>;
  };
}

function canvas(): Canvas | undefined {
  try {
    return createRequire(import.meta.url)("@napi-rs/canvas") as Canvas;
  } catch {
    return undefined;
  }
}

async function avif(w: number, h: number): Promise<Uint8Array> {
  const c = (canvas() as Canvas).createCanvas(w, h);
  const x = c.getContext("2d");
  x.fillStyle = "#204060";
  x.fillRect(0, 0, w, h);
  x.fillStyle = "#e0c040";
  x.fillRect(w / 4, h / 4, w / 2, h / 2);
  return new Uint8Array(await c.encode("avif"));
}

describe.skipIf(!canvas())("AVIF pictures", () => {
  it("are decoded and stored as JPEG, with their figure", async () => {
    const bytes = await avif(640, 400);
    expect(sniff(bytes).type).toBe("avif");
    const r = await convertHtml({
      html: PAGE,
      url: URL_,
      now: NOW,
      fetchImage: async () => bytes,
      decodeImage: nodeImageDecoder(),
    });
    expect(r.gaveUp).toBeUndefined();
    const epub = r.epub as Uint8Array;
    expect(opf(epub)).toContain("image/jpeg");
    expect(opf(epub)).not.toContain("image/avif");
    const jpg = Object.entries(unzip(epub)).find(([n]) => n.endsWith(".jpg"));
    expect(jpg && sniff(jpg[1])).toMatchObject({ type: "jpeg", width: 640, height: 400 });
    expect(r.report.images.find((i) => i.status === "kept")?.converted).toMatch(/^AVIF → /);
  });

  it("are dropped, with a link, when there is no decoder", async () => {
    const bytes = await avif(640, 400);
    const r = await convertHtml({
      html: PAGE,
      url: URL_,
      now: NOW,
      fetchImage: async () => bytes,
      decodeImage: null,
    });
    const epub = r.epub as Uint8Array;
    expect(opf(epub)).not.toMatch(/image\/(jpeg|avif)/);
    expect(r.report.images[0]).toMatchObject({ status: "dropped", reason: "avif (not converted)" });
  });
});
