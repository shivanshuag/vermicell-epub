// Lossless WebP pictures (W-1920): the files were made with libwebp from the formulas beside them,
// so every pixel is known.

import { describe, expect, it } from "vitest";
import { prepareImage } from "../src/images/process.ts";
import { decodeWebp } from "../src/images/webp.ts";
import { decodeLossless } from "../src/images/webp-lossless.ts";

const bytes = (base64: string) => new Uint8Array(Buffer.from(base64, "base64"));
type Pixel = (x: number, y: number) => number[];
/** 64 x 48 pictures: a gradient, blocks of flat colour, clear squares, and noise like a photo's. */
const FILES: Record<string, { file: Uint8Array; pixel: Pixel }> = {
  gradient: {
    file: bytes(
      "UklGRkQAAABXRUJQVlA4TDcAAAAvP8ALAAmASNrffIKI/qe+EAsm8+fuiiAGvv8TIP0xqG3bhnH9/3DvQaAQQAAUNBkT8Hi9n+8AAA==",
    ),
    pixel: (x, y) => [x * 3, y * 5, x + y, 255],
  },
  chart: {
    file: bytes(
      "UklGRjwAAABXRUJQVlA4TC8AAAAvP8ALAJkyRPQ/NhHR/4Cato2gkCp/ct1633SakkkIsQnBLH8guBQYXFGR44vMAAA=",
    ),
    pixel: (x, y) => [(x >> 3) * 37, Math.floor(y / 6) * 53, 9, 255],
  },
  clear: {
    file: bytes(
      "UklGRmwAAABXRUJQVlA4TF8AAAAvP8ALEAmAIAb8RyuI6H/qC4Ag/KcriOh/6lDaNpIUNv0XvT/avQMjMCgCAQLj1tW2bcMoc68/oIQVOhUB1RCVAJiW/SNOATrADVEd0NxPTPu82jEgqk57Q1Tfx98HAAA=",
    ),
    pixel: (x, y) => [x * 2, y * 7, 40, ((Math.floor(x / 10) + Math.floor(y / 10)) % 3) * 127],
  },
  photo: {
    file: bytes(
      "UklGRuYBAABXRUJQVlA4TNoBAAAvP8ALAAGiaRuI3v8nb246ov8TAKm3fwdE2jb1r3unxwMR/U/W8hY4COA2bmT+oPssOqkeAQJJW+h3Aklb6P5gIElSEzEcd8uySHyDkI6k5W9MKn8rlHT+9iT+kIb/ydvWe/GXBgzDIC6y3ItvoSF4WMxF+glD67mQPI1OpkNMgA69MVw0P2AAzwWE3Bi6R3IRZoFnEMg08B2UBhEXFEqxC7yTUon5XO8hl2IxGpRKlRyoBejaohELZZHPPU3MVEoHtvKffJVfBKVSNv0D1aDdmERkDxhY9iINvKBUSlrIIKjnSlP6qeVcgFY5bl9wJ0FR7Ick49+IRgg5ZdVGGPdJruO68RqUSt2otwZwUawlKJXRNES9p1i/eyJfNwyLIa8FY4RipQBBbHgRtB53SeyO1qBUVotba06TochSRlZAILIE+UAkhiUimSjGqmC91cAPSmXVbMAmLMyfD/NWXCzNWyaKS9DauvFh0Vpat2TLi2bjkjsRUiIUnouhJur3DTEs7Rvyg6/yi4ulfUvW75tiWNo35bxgMh+ULaJBqbzRgnRHLYDrhq7MO5Fjp96lcwsRYexkWjo3yWkYgWFqV85t6B6EG8JDCC2LiROCRndwRbrK8AsRDt05Nw8=",
    ),
    pixel: (x, y) => [
      Math.floor((x * x) / 40),
      Math.floor((x * y) / 50),
      Math.floor((y * y) / 30) + x,
      255,
    ],
  },
  "animation's first frame": {
    file: bytes(
      "UklGRoQDAABXRUJQVlA4WAoAAAACAAAAPwAALwAAQU5JTQYAAAAAAAAAAABBTk1GpgEAAAAAAAAAAD8AAC8AAAAAAAJWUDhMjQEAAC8/wAsAv2GYjaRDGIz6M+7rCAiybVNFGMgRHvN/BocTAIBmpfKx6EYCJAcAYEhS2W0be2y788+wnxH9DwAAAAAAYNu2bdu2bZdlWZZlWZbDMAzDMAzDvu/7vu/7zjnnnHPOoyiKoiiKop/vDyGEEEIIHcdxHMdxnKqqqqqqqmocx3Ecx3E8juM4juM4hBBCCCFEHMdxHMdx/Ov7I4QQQggh13Vd13Vdt67ruq7rup6maZqmaZrO8zzP8zxPKaWUUkqZJEmSJEmS/P7+GGOMMcbY8zzP8zzPa5qmaZqmaeZ5nud5nufruq7ruq5LKaWUUkqlaZqmaZqmf74/IYQQQgjxfd/3fd/327Zt27Zt22VZlmVZluW+7/u+7/vWWmuttdZZlmVZlmXZ3+9PKaWUUkqDIAiCIAiCruu6ruu6bl3XdV3XdX2e53me53mMMcYYY0ye53me53n+7/szxhhjjLEwDMMwDMOw7/u+7/u+37Zt27Zt2973fd/3fV/LsizLsiyrKIqiKIqi+P/5/gMAQU5NRqoBAAAAAAAAAAA/AAAvAAAAAAAAVlA4TJEBAAAvP8ALAL9hmI2kQxiM+jPu6wgIsm1TRRjIET4y838GhzMAAEBjpeJj0RkJ4EgAACPKY2R7md3/f9gxov+hKIqiKJxzzjnnPMuyLMuyLOu6ruu6ruvWdV3XdV1XAAAAAADg+77v+77vt23bPn9VVVVVFUIIIYQQeZ7neZ7ned/3fd/3fb9t27Zt27ZBCCGEEMIgCIIgCILg9Xq9nr+maZqmSSmllFLKoiiKoiiKYhiGYRiGYdj3fd/3fd8RQgghhFAYhmEYhmH4fr/fz1/XdV3Xbdu2bdu27bIsy7Isy3Icx3Ecx3E8juM4juM4MMYYY4xxFEVRFEVR9Pl8Ps/fMAzDMBzHcRzHcZyqqqqqqqpqmqZpmqZpOs/zPM/zPAkhhBBCSBzHcRzHcfz9fr/P3zRN0zRd13Vd13Xduq7ruq7rep7neZ7neb6u67qu67oopZRSSmmSJEmSJEny+/1+z9+yLMuyPM/zPM/zvKZpmqZpmmZZlmVZlmW57/u+7/u+GWOMMcZYmqZpmqZp+v///4/vDwA=",
    ),
    pixel: (x, y) => [Math.floor(x / 9) * 60, Math.floor(y / 7) * 40, 0, 255],
  },
};

describe("lossless WebP", () => {
  for (const [name, { file, pixel }] of Object.entries(FILES))
    it(`reads every pixel: ${name}`, () => {
      const img = decodeWebp(file);
      expect([img.width, img.height]).toEqual([64, 48]);
      const want: number[] = [];
      for (let y = 0; y < 48; y++) for (let x = 0; x < 64; x++) want.push(...pixel(x, y));
      expect(Buffer.compare(Buffer.from(img.data), Buffer.from(want))).toBe(0);
    });

  it("refuses a file that is cut off, wherever it is cut", () => {
    for (const { file } of Object.values(FILES).slice(0, 4))
      for (let n = 0; n < file.length - 2; n++)
        expect(() => decodeWebp(file.slice(0, n))).toThrow();
  });

  it("refuses data that ends early inside a chunk whose size was mended", () => {
    const { file } = FILES.photo as { file: Uint8Array };
    for (const share of [0.3, 0.7, 0.97]) {
      const cut = file.slice(0, 20 + Math.floor((file.length - 20) * share));
      new DataView(cut.buffer).setUint32(16, cut.length - 20, true);
      expect(() => decodeWebp(cut)).toThrow();
    }
  });

  it("refuses the format's largest picture before setting memory aside for it", () => {
    // 16384 x 16384: 14 bits of ones for the width, and for the height.
    const data = new Uint8Array([0x2f, 0xff, 0xff, 0xff, 0x0f, 0, 0, 0]);
    expect(() => decodeLossless(data, 40_000_000)).toThrow("16384x16384");
  });

  it("ends, with a picture of the stated size or an error, whatever bytes are damaged", () => {
    const { file } = FILES.photo as { file: Uint8Array };
    let seed = 7;
    const random = (n: number) => {
      seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
      return seed % n;
    };
    for (let i = 0; i < 300; i++) {
      const damaged = file.slice();
      damaged[25 + random(file.length - 25)] = random(256);
      try {
        const img = decodeWebp(damaged);
        expect(img.data.length).toBe(img.width * img.height * 4);
      } catch (e) {
        expect(e).toBeInstanceOf(Error);
      }
    }
  });

  it("reports a damaged picture as not decoded, so its words stand in for it", () => {
    const { file } = FILES.photo as { file: Uint8Array };
    const p = prepareImage(file.slice(0, 300), 1600);
    expect(p.ok).toBe(false);
  });
});
