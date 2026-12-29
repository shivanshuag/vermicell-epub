// SVG pictures go into the book as PNG: drawn by the renderer given (here a stand-in that paints
// a dark box, so no real renderer is needed), at twice their size within the longest-side limit,
// on white; their alt text and figure kept. An SVG that only wraps one picture gives that picture
// undrawn. With no renderer, or one that fails, the SVG stays and the report says why.
import { strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { decodePng } from "../src/images/codec.ts";
import { drawSize, inFace, sizedMarkup, wrappedPicture } from "../src/images/rasterize.ts";
import { sniff } from "../src/images/sniff.ts";
import { convertHtml, type RenderSvg } from "../src/index.ts";
import { nodeSvgRenderer, plainSvg } from "../src/node.ts";
import { epubcheck, hasEpubcheck } from "./epubcheck.ts";
import { article, opf, picture, unzip } from "./helpers.ts";

const NOW = new Date("2026-12-01T12:00:00Z");
const URL_ = "https://blog.example/2026/winters";
const words = (n: number) => Array.from({ length: n }, (_, i) => `snowfall${i % 7}`).join(" ");
const paras = (from: number, n: number) =>
  Array.from(
    { length: n },
    (_, i) => `<p>Paragraph ${from + i}: ${words(45)}, as the records show, and then.</p>`,
  ).join("");
const page = (inner: string) =>
  `<html><head><title>Winters past | The Example Blog</title></head><body><main><article><h1>Winters past</h1>${paras(1, 3)}${inner}${paras(4, 3)}</article></main></body></html>`;

const MAP = `<svg viewBox="0 0 560 400" role="img" aria-label="Snow is common in the north."><image href="/maps/base.png" width="560" height="400"></image><g transform="translate(80,190)"><circle r="4" fill="white" stroke="black"></circle><text x="8" y="6">Seattle</text></g></svg>`;
const CHART = `<svg viewBox="0 0 400 200"><rect width="400" height="200" fill="#fff"></rect><polyline points="0,180 100,120 200,140 300,60 400,40" fill="none" stroke="#0072b2"></polyline><text x="4" y="12">Days</text></svg>`;

/** A stand-in renderer: a dark box in the middle of a see-through drawing; calls recorded. */
function standIn() {
  const calls: Array<{ markup: string; width: number; height: number }> = [];
  const render: RenderSvg = async (markup, width, height) => {
    calls.push({ markup, width, height });
    const data = new Uint8Array(width * height * 4);
    for (let y = Math.floor(height / 4); y < (3 * height) / 4; y++)
      for (let x = Math.floor(width / 4); x < (3 * width) / 4; x++) {
        const i = (y * width + x) * 4;
        data[i] = 20;
        data[i + 1] = 40;
        data[i + 2] = 60;
        data[i + 3] = 255;
      }
    return { width, height, data };
  };
  return { render, calls };
}

/** No SVG left anywhere in the book: no SVG items, no `svg` property, no <svg> in pages. */
function expectNoSvg(epub: Uint8Array) {
  const files = unzip(epub);
  const pkg = opf(epub);
  expect(pkg).not.toContain("image/svg+xml");
  expect(pkg).not.toMatch(/properties="[^"]*\bsvg\b/);
  for (const [name, bytes] of Object.entries(files)) {
    expect(name).not.toMatch(/\.svg$/i);
    if (/\.x?html$/.test(name)) expect(strFromU8(bytes)).not.toMatch(/<svg[\s>/]/i);
  }
}

const pngs = (epub: Uint8Array) =>
  Object.entries(unzip(epub)).filter(([n]) => /^OEBPS\/images\/img-\d+\.png$/.test(n));

describe("SVG pictures as PNG", () => {
  it("draws the page's SVG chart and map at twice their size, on white, keeping alt and figure", async () => {
    const { render, calls } = standIn();
    const html = page(
      `<figure>${MAP}<figcaption>Chance of snow</figcaption></figure><figure>${CHART}<figcaption>Snow days per winter</figcaption></figure>`,
    );
    const r = await convertHtml({
      html,
      url: URL_,
      now: NOW,
      renderSvg: render,
      fetchImage: async () => picture(800, 600, "png"),
    });
    const epub = r.epub as Uint8Array;
    expectNoSvg(epub);
    const x = article(epub);
    expect(x).toMatch(
      /<figure><img src="images\/img-\d+\.png" alt="Snow is common in the north\."\/><figcaption>Chance of snow<\/figcaption><\/figure>/,
    );
    expect(x).toMatch(
      /<figure><img src="images\/img-\d+\.png" alt=""\/><figcaption>Snow days per winter<\/figcaption><\/figure>/,
    );
    // The map draws labels over its base picture: drawn, not given back as the picture.
    expect(
      calls.map((c) => [c.width, c.height]).sort((a, b) => Number(b[0]) - Number(a[0])),
    ).toEqual([
      [1120, 800],
      [800, 400],
    ]);
    // The renderer gets the cleaned SVG, its root sized in pixels, the base picture inside.
    const map = calls.find((c) => c.width === 1120)?.markup;
    expect(map).toMatch(/^<svg [^>]*width="1120" height="800"/);
    expect(map).toContain('viewBox="0 0 560 400"');
    expect(map).toContain('xlink:href="data:image/png;base64,');
    expect(map).toContain(">Seattle</text>");
    const [[, bytes] = ["", new Uint8Array()]] = pngs(epub);
    const img = decodePng(bytes);
    expect([img.width, img.height]).toEqual([1120, 800]);
    // On white, no transparency.
    expect(Array.from(img.data.subarray(0, 4))).toEqual([255, 255, 255, 255]);
    for (let i = 3; i < img.data.length; i += 4) expect(img.data[i]).toBe(255);
    expect(r.report.warnings.join(" ")).not.toMatch(/SVG/);
    expect(r.report.images.filter((i) => i.status === "kept").map((i) => i.type)).toEqual([
      "image/png",
      "image/png",
    ]);
    if (hasEpubcheck) expect(await epubcheck(epub)).toEqual([]);
  });

  it("draws an SVG picture file, capped by the longest-side limit", async () => {
    const { render, calls } = standIn();
    const file = `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="300"><path d="M0 0L1200 300"/><text x="10" y="20">Rainfall</text></svg>`;
    const r = await convertHtml({
      html: page(
        `<figure><img src="/charts/rain.svg" alt="Rainfall by month"><figcaption>Rainfall</figcaption></figure>`,
      ),
      url: URL_,
      now: NOW,
      renderSvg: render,
      fetchImage: async () => new TextEncoder().encode(file),
    });
    const epub = r.epub as Uint8Array;
    expectNoSvg(epub);
    expect(article(epub)).toMatch(/<img src="images\/img-\d+\.png" alt="Rainfall by month"\/>/);
    expect(calls.map((c) => [c.width, c.height])).toEqual([[1600, 400]]);
    // A root with a size and no viewBox gets one of its size, so it is drawn whole.
    expect(calls[0]?.markup).toMatch(/^<svg [^>]*viewBox="0 0 1200 300"/);
    // A chart drawn from SVG is no cover, however large: the title card is.
    expect(r.report.cover).not.toBe("content-image");
    expect(opf(epub)).not.toMatch(/href="images\/img-\d+\.png"[^>]*properties="cover-image"/);
  });

  it("gives back the one picture an SVG only wraps, without drawing it", async () => {
    const { render, calls } = standIn();
    const wrap = `<svg viewBox="0 0 800 600" role="img" aria-label="A photo of snow"><title>Snow</title><g><image href="/photo.png" width="800" height="600"></image></g></svg>`;
    const r = await convertHtml({
      html: page(`<figure>${wrap}<figcaption>Snow</figcaption></figure>`),
      url: URL_,
      now: NOW,
      renderSvg: render,
      fetchImage: async () => picture(800, 600, "png"),
    });
    const epub = r.epub as Uint8Array;
    expectNoSvg(epub);
    expect(calls).toEqual([]);
    const [[, bytes] = ["", new Uint8Array()]] = pngs(epub);
    expect(sniff(bytes)).toMatchObject({ type: "png", width: 800, height: 600 });
  });

  it("keeps the SVG, with a warning, when there is no renderer", async () => {
    const r = await convertHtml({
      html: page(`<figure>${CHART}<figcaption>Snow days</figcaption></figure>`),
      url: URL_,
      now: NOW,
      renderSvg: null,
    });
    const epub = r.epub as Uint8Array;
    expect(opf(epub)).toContain('media-type="image/svg+xml"');
    expect(article(epub)).toMatch(/<img src="images\/img-\d+\.svg"/);
    expect(r.report.warnings).toContain("1 SVG picture kept as SVG: no SVG renderer");
  });

  it("keeps the SVG, with a warning, when the renderer fails or draws nothing", async () => {
    const failing: RenderSvg = async () => {
      throw new Error("no fonts");
    };
    const r = await convertHtml({
      html: page(`<figure>${CHART}<figcaption>Snow days</figcaption></figure>`),
      url: URL_,
      now: NOW,
      renderSvg: failing,
    });
    expect(opf(r.epub as Uint8Array)).toContain('media-type="image/svg+xml"');
    expect(r.report.warnings).toContain(
      "1 SVG picture kept as SVG: the SVG renderer failed (no fonts)",
    );
    const white: RenderSvg = async (_m, width, height) => ({
      width,
      height,
      data: new Uint8Array(width * height * 4).fill(255),
    });
    const w = await convertHtml({
      html: page(`<figure>${CHART}<figcaption>Snow days</figcaption></figure>`),
      url: URL_,
      now: NOW,
      renderSvg: white,
    });
    expect(w.report.warnings).toContain("1 SVG picture kept as SVG: the SVG renderer drew nothing");
  });
});

describe("SVG drawing helpers", () => {
  it("sizes the drawing at twice its own size, within the limit", () => {
    expect(drawSize(400, 200, 1600)).toEqual({ width: 800, height: 400 });
    expect(drawSize(1000, 500, 1600)).toEqual({ width: 1600, height: 800 });
    expect(drawSize(300, 3000, 1600)).toEqual({ width: 160, height: 1600 });
  });

  it("sizes the root in pixels and keeps or adds its viewBox", () => {
    expect(sizedMarkup('<svg width="50%" viewBox="0 0 4 2"><g/></svg>', 4, 2, 8, 4)).toBe(
      '<svg width="8" height="4" viewBox="0 0 4 2"><g/></svg>',
    );
    expect(sizedMarkup('<svg width="40" height="20"><g/></svg>', 40, 20, 80, 40)).toBe(
      '<svg width="80" height="40" viewBox="0 0 40 20"><g/></svg>',
    );
  });

  it("finds a wrapped picture only when nothing else is drawn and it fills the drawing", () => {
    const png = "data:image/png;base64,AAAA";
    const svg = (inner: string) => `<svg viewBox="0 0 100 50">${inner}</svg>`;
    expect(
      wrappedPicture(svg(`<image xlink:href="${png}" width="100" height="50"/>`), 100, 50),
    ).toBe(png);
    const full = `xlink:href="${png}" width="100%" height="100%"`;
    expect(wrappedPicture(svg(`<g><image ${full}/></g>`), 100, 50)).toBe(png);
    // Labels over it, a crop, a transform, a picture of its own size or not filling the drawing.
    expect(
      wrappedPicture(svg(`<image ${full}/><text x="1" y="1">Oslo</text>`), 100, 50),
    ).toBeUndefined();
    expect(
      wrappedPicture(svg(`<image ${full} preserveAspectRatio="xMidYMid slice"/>`), 100, 50),
    ).toBeUndefined();
    expect(
      wrappedPicture(svg(`<g transform="scale(2)"><image ${full}/></g>`), 100, 50),
    ).toBeUndefined();
    expect(wrappedPicture(svg(`<image xlink:href="${png}"/>`), 100, 50)).toBeUndefined();
    expect(
      wrappedPicture(svg(`<image xlink:href="${png}" width="50" height="50"/>`), 100, 50),
    ).toBeUndefined();
  });
});

describe("the Node renderer", () => {
  const renderer = nodeSvgRenderer();
  const label = (text: string) =>
    `<svg width="200" height="60" viewBox="0 0 200 60"><rect x="0" y="40" width="200" height="20" fill="#357"/>${text}</svg>`;
  const named = (family: string) =>
    label(`<text x="10" y="30" font-family="${family}" font-size="20">Seattle 12°</text>`);
  const dark = (data: ArrayLike<number>) => {
    let n = 0;
    for (let i = 0; i < data.length; i += 4) if ((data[i] ?? 255) < 100) n++;
    return n;
  };
  const draw = (markup: string) =>
    (renderer as RenderSvg)(sizedMarkup(markup, 200, 60, 400, 120), 400, 120);

  it("draws shapes and text, the text in the bundled face whatever family it names", async () => {
    expect(renderer).toBeDefined();
    const a = await draw(named("Helvetica Neue, Arial"));
    const b = await draw(named("No Such Face"));
    const box = await draw(label(""));
    expect(a?.width).toBe(400);
    // The text drew (more dark pixels than the box alone), the same for any family named.
    expect(dark(a?.data ?? [])).toBeGreaterThan(dark(box?.data ?? []) + 200);
    expect(Array.from(a?.data ?? [])).toEqual(Array.from(b?.data ?? []));
  });

  it("draws bold and regular labels with their own metrics, including inherited weights", async () => {
    const metrics = async (group: string, weight = "") => {
      // The namespace matters. Canvas can select weights differently without it.
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 60"><g ${group}><text x="5" y="30" font-family="Sans" font-size="20" ${weight}>Label widths</text></g></svg>`;
      const picture = await draw(svg);
      const data = picture?.data ?? [];
      let right = 0;
      for (let i = 0; i < data.length; i += 4)
        if ((data[i] ?? 255) < 100) right = Math.max(right, (i / 4) % 400);
      return { ink: dark(data), right };
    };
    const regular = await metrics("");
    const bold = await metrics('font-weight="bold"');
    expect(regular.ink).toBeGreaterThan(0);
    expect(bold.ink).toBeGreaterThan(regular.ink);
    expect(bold.right).toBeGreaterThan(regular.right);
    expect(await metrics('font-weight="bold"', 'font-weight="normal"')).toEqual(regular);
    expect(await metrics('font-weight="400"', 'style="font-weight: 700"')).toEqual(bold);
    expect(await metrics('font-weight="500"')).toEqual(regular);
    expect(await metrics('font-weight="600"')).toEqual(bold);
  });

  it("leaves a weighted label with unsupported letters to its own font", () => {
    const svg = '<svg><text font-weight="bold" font-family="Serif">東京</text></svg>';
    expect(plainSvg(svg, true)).toEqual(plainSvg(svg));
  });

  it("makes a book with no SVG from a page's chart and map", async () => {
    const r = await convertHtml({
      html: page(
        `<figure>${MAP}<figcaption>Chance of snow</figcaption></figure><figure>${CHART}<figcaption>Snow days per winter</figcaption></figure>`,
      ),
      url: URL_,
      now: NOW,
      renderSvg: renderer,
      fetchImage: async () => picture(800, 600, "png"),
    });
    const epub = r.epub as Uint8Array;
    expectNoSvg(epub);
    expect(pngs(epub)).toHaveLength(2);
    expect(r.report.warnings.join(" ")).not.toMatch(/SVG/);
  });
});

describe("setting SVG text in the bundled face", () => {
  it("names the face for every family, inline, in style sheets and in the shorthand", () => {
    const svg = `<svg viewBox="0 0 10 10" font-family="Georgia"><style>.a{font-family:'Open Sans',sans-serif}.b{font:bold 12px Helvetica}</style><text class="a" style="font-family: Arial; fill: red">A</text><text font-family='Mono'>B</text></svg>`;
    const out = inFace(svg, "Face");
    expect(out).not.toMatch(/Georgia|Open Sans|Arial|'Mono'/);
    expect(out).toContain('<svg viewBox="0 0 10 10" font-family="Face">');
    expect(out).toContain(".b{font: bold 12px Helvetica; font-family: Face}");
    expect(out).toContain('style="font-family: Face; fill: red"');
    // Words the picture draws are not styles.
    const words = `<svg><text>The font: Arial, font-family: serif</text></svg>`;
    expect(inFace(words, "Face")).toBe(
      `<svg font-family="Face"><text>The font: Arial, font-family: serif</text></svg>`,
    );
    expect(inFace(`<svg><text style="font: 10px 'Open Sans'">a</text></svg>`, "Face")).toContain(
      `style="font: 10px 'Open Sans'; font-family: Face"`,
    );
    expect(inFace(`<svg viewBox="0 0 1 1"><text>x</text></svg>`, "Face")).toBe(
      `<svg font-family="Face" viewBox="0 0 1 1"><text>x</text></svg>`,
    );
  });

  it("leaves text the face cannot draw to the machine's fonts", () => {
    const svg = `<svg viewBox="0 0 1 1"><text font-family="Malgun Gothic">서울 &#xC11C;</text></svg>`;
    expect(inFace(svg, "Face")).toBe(svg);
    // Greek, Cyrillic and accents are in the face.
    expect(inFace(`<svg><text>Αθήνα Москва Zürich</text></svg>`, "Face")).toContain(
      'font-family="Face"',
    );
  });
});
