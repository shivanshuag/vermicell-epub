// WP-AC: the broken-text and blank-image checks fire on a broken case and stay quiet on a good one.

import { zlibSync } from "fflate";
import { describe, expect, it } from "vitest";
import { checkBrokenText } from "./checks.ts";
import { fakeBook } from "./fake.ts";
import { checkBlankImages, decodePng, type Pixels, spread } from "./images.ts";

const prose = [
  "the official figures reflect the firm's final offer after the field office filed its brief",
  "she left the office for the first time in fifty days and found the flat full of flowers",
  "a different effect follows if the fluid fills the file before the final shift of staff",
  "nothing in the story makes sense unless the reader keeps the order of events in mind",
].join(" ");
const book = (text: string, n = 60) =>
  fakeBook({ chapters: [Array.from({ length: n }, () => `<p>${text}</p>`).join("")] });

describe("broken-text", () => {
  it("stays quiet on ordinary English prose", () => {
    expect(checkBrokenText(book(prose))).toEqual([]);
  });
  it("fires when the fi, fl and ff ligatures came out as nothing", () => {
    const lost = prose.replace(/f(?=[fil])/g, "");
    expect(checkBrokenText(book(lost))[0]?.detail).toMatch(/ligatures lost/);
  });
  it("fires when a letter came out as a bar", () => {
    const bars = prose.replace(/\bfi/g, "|");
    const f = checkBrokenText(book(bars));
    expect(f.map((x) => x.detail).join(" ")).toMatch(/letters given as a bar/);
  });
  it("leaves maths bars alone: |x| and |ψ⟩", () => {
    const maths = `${prose} the norm |x| and the state |ψ⟩ and |a|`;
    expect(checkBrokenText(book(maths))).toEqual([]);
  });
  it("does not judge a short book", () => {
    expect(checkBrokenText(book(prose.replace(/f(?=[fil])/g, ""), 2))).toEqual([]);
  });
});

/** An 8-bit grey PNG, filter 0 on every row. */
function greyPng(width: number, height: number, at: (x: number, y: number) => number) {
  const raw = new Uint8Array(height * (width + 1));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = at(x, y);
  const chunk = (name: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, data.length);
    out.set(
      [...name].map((c) => c.charCodeAt(0)),
      4,
    );
    out.set(data, 8);
    return out;
  };
  const ihdr = new Uint8Array(13);
  const v = new DataView(ihdr.buffer);
  v.setUint32(0, width);
  v.setUint32(4, height);
  ihdr.set([8, 0, 0, 0, 0], 8);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlibSync(raw)),
    chunk("IEND", new Uint8Array()),
  ];
  const png = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let k = 0;
  for (const p of parts) {
    png.set(p, k);
    k += p.length;
  }
  return png;
}

const box = { x: 10, y: 10, width: 200, height: 150 };
const photo: Pixels = {
  width: 100,
  height: 75,
  grey: Uint8Array.from({ length: 7500 }, (_, i) => (i * 37) % 256),
};
const paper: Pixels = { width: 100, height: 75, grey: new Uint8Array(7500).fill(255) };
const pictures = [{ file: "OEBPS/images/a.png", pageIndex: 0, box }];

describe("blank-image", () => {
  it("decodes a grey PNG", () => {
    const px = decodePng(greyPng(4, 3, (x, y) => 10 * x + y));
    expect([...(px?.grey ?? [])]).toEqual([0, 10, 20, 30, 1, 11, 21, 31, 2, 12, 22, 32]);
    expect(spread({ width: 2, height: 1, grey: new Uint8Array([0, 0]) })).toBe(0);
  });
  it("fires on a flat picture where the PDF shows a photo", async () => {
    const files = { "OEBPS/images/a.png": greyPng(200, 150, () => 128) };
    const f = await checkBlankImages(files, pictures, async () => photo);
    expect(f).toHaveLength(1);
    expect(f[0]?.detail).toMatch(/flat picture/);
  });
  it("stays quiet when the picture has something in it", async () => {
    const files = { "OEBPS/images/a.png": greyPng(200, 150, (x, y) => (x * y) % 256) };
    expect(await checkBlankImages(files, pictures, async () => photo)).toEqual([]);
  });
  it("stays quiet when the PDF's box is blank too (a white panel)", async () => {
    const files = { "OEBPS/images/a.png": greyPng(200, 150, () => 255) };
    expect(await checkBlankImages(files, pictures, async () => paper)).toEqual([]);
  });
  it("does not judge a picture whose shape is not its box's (a strip cut from a float)", async () => {
    const files = { "OEBPS/images/a.png": greyPng(1400, 20, () => 255) };
    expect(await checkBlankImages(files, pictures, async () => photo)).toEqual([]);
  });
  it("does not judge small pictures (rules, bullets)", async () => {
    const files = { "OEBPS/images/a.png": greyPng(100, 100, () => 0) };
    expect(await checkBlankImages(files, pictures, async () => photo)).toEqual([]);
  });
});
