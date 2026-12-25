import { strFromU8 } from "fflate";
import { encode as encodeJpeg } from "jpeg-js";
import { describe, expect, it } from "vitest";
import { epubcheck, hasEpubcheck } from "../../html-to-epub/test/epubcheck.ts";
import { MOVE, narrowEpub, PALMA } from "../src/index.ts";
import { imageInfo, readPng, readPngRgb, turnPng, writePng } from "../src/png.ts";
import { charsPerLine } from "../src/screen.ts";
import { looksLineArt, shrinkLineArt } from "../src/shrink.ts";
import { attr, findAll, local, parseXml, serialize, textOf } from "../src/xml.ts";
import { body, chapter, files, makeEpub, png } from "./helpers.ts";

const WIDE = { turnFigures: "wide" } as const;
const ids = (html: string) => [...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]);
const wideTable = `<table id="t1"><caption>Moons of Mars</caption><tbody>
<tr><th>Label <sup id="r1"><a epub:type="noteref" href="#n1" id="nr1">[1]</a></sup></th><th colspan="2">Name and pronunciation</th><th>Diameter<p>(km)</p></th><th>Surface area</th><th>Mass (kg)</th><th>Semi-major axis</th><th>Orbital period</th><th>Moonrise period</th><th>Eccentricity</th><th>Inclination</th><th>Discovered</th></tr>
<tr id="row-1"><td>I</td><td>Phobos</td><td><i>FOH-bəs</i></td><td>22.2 km</td><td>1,548 km2</td><td>1.07×10<sup>16</sup></td><td>9,377 km</td><td>7.66</td><td>11.12 h</td><td>0.0151</td><td>1.093</td><td rowspan="2">1877</td></tr>
<tr><td>II</td><td>Deimos</td><td><i>DY-məss</i></td><td>12.6 km</td><td>483 km2</td><td>1.5×10<sup>15</sup></td><td>23,460 km</td><td>30.31</td><td>131 h</td><td>0.00033</td><td>0.93</td></tr>
<tr><td colspan="12"><p>Relative sizes, to scale.</p></td></tr>
</tbody></table>
<aside epub:type="footnote" id="n1"><p><a href="#nr1">1</a> A note.</p></aside>`;

describe("step 1: wide tables", () => {
  it("turns a table wider than the line into row blocks labelled from the header", () => {
    const { epub, report } = narrowEpub(makeEpub({ chapters: [wideTable] }));
    expect(report.tables.rows).toBe(1);
    const html = chapter(epub);
    expect(html).not.toContain("<table");
    expect(html).toContain('<div class="narrow-table" id="t1">');
    expect(html).toContain('<p class="narrow-caption">Moons of Mars</p>');
    expect(html).toContain('<div class="narrow-row" id="row-1">');
    // The lead is the label and the name; columns under one header cell read as one.
    expect(html).toContain("<b>I · Phobos · <i>FOH-bəs</i></b>");
    expect(html).toContain('<b class="narrow-label">Mass (kg):</b> 1.07×10<sup>16</sup>');
    // Labels after the first row are copies, marked so a word count can leave them out.
    expect(html).toContain(
      '<b class="narrow-label narrow-repeat">Mass (kg):</b> 1.5×10<sup>15</sup>',
    );
    expect(html).toMatch(/Diameter\s+\(km\)\s*:<\/b> 22.2 km/);
    // A row-spanning cell is repeated, the row across the table kept whole.
    expect(html.match(/Discovered:<\/b> 1877/g)).toHaveLength(2);
    expect(html).toContain("Relative sizes, to scale.");
    // Ids stay unique and the note reference stays once, its back-link target alive.
    const all = ids(html);
    expect(new Set(all).size).toBe(all.length);
    expect(html.match(/epub:type="noteref"/g)).toHaveLength(1);
    expect(all).toContain("nr1");
  });

  const cards = (table: string) => {
    const { epub, report } = narrowEpub(makeEpub({ chapters: [table] }));
    expect(report.tables.rows).toBe(1);
    const root = parseXml(chapter(epub)).root;
    return findAll(root, (e) => attr(e, "class") === "narrow-row").map((r) =>
      r.children.map((c) => textOf(c).replace(/\s+/g, " ").trim()),
    );
  };

  it("keeps the values under one shared heading apart", () => {
    const row = (name: string, v: string[]) =>
      `<tr><td>${name}</td>${v.map((x) => `<td>${x}</td>`).join("")}</tr>`;
    expect(
      cards(
        `<table><thead><tr><th>Region</th><th colspan="3">Households</th><th colspan="3">Hectares</th></tr></thead><tbody>${row("Northlands", ["2 087", "75", "3.6", "5 303", "8 354", "157.5"])}${row("Southlands", ["1 826", "", "19.5", "11 004", "1 039", "9.4"])}</tbody></table>`,
      ),
    ).toEqual([
      ["Region: Northlands", "Households: 2 087 · 75 · 3.6", "Hectares: 5 303 · 8 354 · 157.5"],
      ["Region: Southlands", "Households: 1 826 · · 19.5", "Hectares: 11 004 · 1 039 · 9.4"],
    ]);
  });

  it("names every heading a value lies under", () => {
    expect(
      cards(
        `<table><thead><tr><th>Student</th><th>The first week</th><th>The second week</th><th>The third week</th><th>Examination</th></tr></thead><tbody><tr><td>Anna</td><td>present</td><td>present</td><td>present</td><td>passed</td></tr><tr><td>Bernard</td><td colspan="2">withdrawn for both weeks</td><td>present</td><td>passed</td></tr></tbody></table>`,
      )[1],
    ).toEqual([
      "Student: Bernard",
      "The first week · The second week: withdrawn for both weeks",
      "The third week: present",
      "Examination: passed",
    ]);
  });

  const rowsTable = (head: string[], ...body: string[][]) =>
    `<table><thead><tr>${head.map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  const wide = (from: number, n: number) => Array.from({ length: n }, (_, i) => `${from + i}`);
  const values = (n: number, by: number) => Array.from({ length: n }, (_, i) => `${by + i}.25`);

  it("names values by the headings that count on lower in the table", () => {
    const got = cards(
      rowsTable(
        ["Data year", ...wide(2006, 9)],
        ["Uplift", ...values(9, 13)],
        ["Data year", ...wide(2015, 8), ""],
        ["Uplift", ...values(8, 41), ""],
      ),
    );
    expect(got).toHaveLength(2);
    expect(got[0]?.slice(0, 2)).toEqual(["Data year: Uplift", "2006: 13.25"]);
    expect(got[1]?.slice(0, 2)).toEqual(["Data year: Uplift", "2015: 41.25"]);
    expect(got[1]?.at(-1)).toBe("2022: 48.25");
  });

  it("makes no card of a header row set once more", () => {
    const head = ["Name", "The first week", "The second week", "The third week", "Examination"];
    const row = (n: string) => [n, "present", "present", "present", "passed"];
    const got = cards(rowsTable(head, row("Anna"), row("Bernard"), head, row("Clara")));
    expect(got.map((r) => r[0])).toEqual(["Name: Anna", "Name: Bernard", "Name: Clara"]);
    expect(got[2]?.[1]).toBe("The first week: present");
  });

  it("keeps a row of values that only shares the first cell with the header", () => {
    const total = (from: number, by: number) => wide(0, 9).map((v) => `${from + by * Number(v)}`);
    const got = cards(
      rowsTable(
        ["Total", ...wide(2006, 9)],
        ["North", ...values(9, 13)],
        ["Total", ...total(2345, 1)],
        ["Total", ...total(2015, 2)],
        ["South", ...values(9, 41)],
      ),
    );
    expect(got).toHaveLength(4);
    expect(got[3]?.[1]).toBe("2006: 41.25");
  });

  it("keeps a label that repeats the one word of its header row", () => {
    const got = cards(
      rowsTable(
        ["Private –", "", "", "", ""],
        ["Care homes", "Familiarisation", "£352,352", "Direct cost", "Business"],
        ["Private –", "", "", "", ""],
        ["Care homes", "Training", "£0", "Direct cost", "Business"],
      ),
    );
    expect(got.flat().filter((t) => /Private –$/.test(t))).toHaveLength(1);
  });

  it("gives no heading to a title set over some of the columns", () => {
    const rows = cards(
      `<table><thead><tr><th>Trade in goods</th><th>China</th><th>European Union</th><th>United States</th><th>South Korea</th></tr></thead><tbody><tr><td></td><td colspan="3">Share of exports</td><td></td></tr><tr><td>Machinery</td><td>31.5</td><td>22.4</td><td>9.1</td><td>5.0</td></tr></tbody></table>`,
    );
    expect(rows[0]).toEqual(["Share of exports"]);
    expect(rows[1]?.[1]).toBe("China: 31.5");
  });

  it("reads pictures set side by side one after the other, each with its notes", () => {
    const pic = (src: string) => `<td><img src="${src}" alt="" data-kind="photo"/></td>`;
    const rows = cards(
      `<table><tbody><tr id="r">${pic("a.png")}${pic("b.png")}</tr><tr><td>Notes: the share of values post-</td><td>Notes: the figure reports the share</td></tr><tr><td>treatment of the firm.</td><td>of each country before the</td></tr><tr><td>Bars are intervals.</td><td>treatment.</td></tr></tbody></table>`,
    );
    expect(rows).toEqual([
      ["", "Notes: the share of values post-treatment of the firm.", "Bars are intervals."],
      ["", "Notes: the figure reports the share of each country before the treatment."],
    ]);
  });

  it("keeps a table that fits the line", () => {
    const t = `<table><thead><tr><th>Dataset</th><th>UCI</th><th>Senate</th></tr></thead><tbody><tr><td>HLSAD (ours)</td><td>1.0</td><td>1.0</td></tr><tr><td>EdgeMonitoring</td><td>0.0</td><td>1.0</td></tr></tbody></table>`;
    const { epub, report } = narrowEpub(makeEpub({ chapters: [t] }));
    expect(report.tables).toMatchObject({ kept: 1, rows: 0, unwrapped: 0 });
    expect(chapter(epub)).toContain("<table>");
  });

  it("measures against the screen: a table may fit the Move but not the Palma", () => {
    const t = `<table><thead><tr><th>Step</th><th>Type</th><th>Communities</th><th>Intra-prob.</th><th>Inter-prob.</th></tr></thead><tbody><tr><td>1–16</td><td>-</td><td>4</td><td>0.25</td><td>0.05</td></tr><tr><td>17</td><td>Event</td><td>4</td><td>0.15</td><td>0.05</td></tr></tbody></table>`;
    expect(charsPerLine(PALMA)).toBeLessThan(charsPerLine(MOVE));
    expect(narrowEpub(makeEpub({ chapters: [t] }), { screen: PALMA }).report.tables.rows).toBe(1);
    expect(narrowEpub(makeEpub({ chapters: [t] }), { screen: MOVE }).report.tables.kept).toBe(1);
  });

  it("labels each lead with a short lead header, and leaves no stray header line", () => {
    const t = `<table><thead><tr><th>Step</th><th>Type</th><th>Communities</th><th>Intra-prob.</th><th>Inter-prob.</th></tr></thead><tbody><tr><td>1–16</td><td>-</td><td>4</td><td>0.25</td><td>0.05</td></tr><tr><td>17</td><td>Event</td><td>4</td><td>0.15</td><td>0.05</td></tr></tbody></table>`;
    const html = chapter(narrowEpub(makeEpub({ chapters: [t] }), { screen: PALMA }).epub);
    expect(html).not.toContain("narrow-head");
    expect(html).toContain(
      '<p class="narrow-lead"><span class="narrow-label narrow-repeat">Step · Type:</span> <b>17 · Event</b></p>',
    );
    // The long, footnoted header of the moons table still heads the table once.
    expect(chapter(narrowEpub(makeEpub({ chapters: [wideTable] })).epub)).toContain(
      'class="narrow-head"',
    );
  });

  it("keeps a picture in a header cell when the rows become blocks", () => {
    const t = `<table><thead><tr><th>Step</th><th>Type</th><th>Communities</th><th>Intra-prob.</th><th>Inter-prob.</th><th><img src="top.jpg" alt=""/></th></tr></thead><tbody><tr><td>1–16</td><td>-</td><td>4</td><td>0.25</td><td>0.05</td><td><img src="b.jpg" alt=""/></td></tr><tr><td>17</td><td>Event</td><td>4</td><td>0.15</td><td>0.05</td><td><img src="c.jpg" alt=""/></td></tr></tbody></table>`;
    const { epub, report } = narrowEpub(makeEpub({ chapters: [t] }), { screen: PALMA });
    expect(report.tables.rows).toBe(1);
    expect(chapter(epub)).toContain('src="top.jpg"');
  });

  it("keeps a wide table with a single data row (a header left behind by a converter)", () => {
    const t = `<table><thead><tr><th></th><th colspan="2">SWEManager</th></tr></thead><tbody><tr><td>Task Type</td><td>Model A</td><td>Model B</td><td>Model C</td><td>n</td><td>Model A</td><td>Model B</td><td>Model C</td><td>n</td></tr></tbody></table>`;
    const { report } = narrowEpub(makeEpub({ chapters: [t] }));
    expect(report.tables).toMatchObject({ kept: 1, rows: 0 });
  });

  it("unwraps a layout table (one column, no header)", () => {
    const t = `<table id="lay"><tr><td><p>First block.</p></td></tr><tr><td id="c2"><p>Second block.</p></td></tr></table>`;
    const { epub, report } = narrowEpub(makeEpub({ chapters: [t] }));
    expect(report.tables.unwrapped).toBe(1);
    const html = chapter(epub);
    expect(html).not.toContain("<table");
    expect(html).toContain(
      '<div class="narrow-unwrapped" id="lay"><div><p>First block.</p></div><div id="c2"><p>Second block.</p></div></div>',
    );
  });

  it("unwraps a table marked role=presentation, keeps one marked data-kind=table", () => {
    const row = `<tr><td><p>Left.</p></td><td><p>Right.</p></td></tr>`;
    const lay = `<table role="presentation">${row}</table>`;
    expect(narrowEpub(makeEpub({ chapters: [lay] })).report.tables.unwrapped).toBe(1);
    const one = `<table data-kind="table"><tr><td>Only.</td></tr><tr><td>Cell.</td></tr></table>`;
    expect(narrowEpub(makeEpub({ chapters: [one] })).report.tables.unwrapped).toBe(0);
  });

  it("does not unwrap a one-column table with a header", () => {
    const t = `<table><tr><th>Year</th></tr><tr><td>1877</td></tr></table>`;
    const { report } = narrowEpub(makeEpub({ chapters: [t] }));
    expect(report.tables).toMatchObject({ kept: 1, unwrapped: 0 });
  });
});

describe("step 2: wide figures and equations", () => {
  const fig = (_w: number, _h: number, extra = "") =>
    `<figure id="f" class="float-figure"${extra}><img src="images/f.png" alt="A figure" style="width:100%"/><figcaption>Figure 1: A pipeline.</figcaption></figure>`;

  it("turns a long, thin diagram a quarter turn onto its own page, keeping every pixel", () => {
    const src = png(1867, 536);
    const { epub, report } = narrowEpub(
      makeEpub({ chapters: [fig(1867, 536)], files: { "images/f.png": src } }),
      WIDE,
    );
    expect(report.images.turned).toBe(1);
    const out = files(epub)["OEBPS/images/f.png"] as Uint8Array;
    expect(imageInfo(out)).toMatchObject({ width: 536, height: 1867 });
    // The dark top row is now the left column, top to bottom read bottom to top.
    const px = readPng(out);
    expect(px?.data[0]).toBe(0);
    expect(px?.data[(1866 * 536) as number]).toBe(0);
    expect(px?.data[1]).toBe(200);
    const html = chapter(epub);
    expect(html).toContain('class="float-figure narrow-turned"');
    expect(html).not.toContain("width:100%");
    expect(strFromU8(files(epub)["OEBPS/narrow.css"] as Uint8Array)).toContain(".narrow-turned");
  });

  it("leaves a figure that reads well, or that a turn would not help", () => {
    for (const [w, h] of [
      [700, 300], // small enough to read upright
      [1600, 1500], // as tall as wide: a turn gains nothing
    ] as const) {
      const { report } = narrowEpub(
        makeEpub({ chapters: [fig(w, h)], files: { "images/f.png": png(w, h) } }),
        WIDE,
      );
      expect(report.images.turned).toBe(0);
    }
  });

  it("follows the converter's hints when present", () => {
    // Large text (data-text-pt) reads well even on a wide image.
    const { report } = narrowEpub(
      makeEpub({
        chapters: [fig(1867, 536).replace("<img ", '<img data-text-pt="30" ')],
        files: { "images/f.png": png(1867, 536) },
      }),
      WIDE,
    );
    expect(report.images.turned).toBe(0);
  });

  it("never turns a photo or the cover", () => {
    const jpeg = new Uint8Array([
      0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 4, 176, 6, 64, 3, 1, 0, 0, 0, 0, 0, 0, 0,
    ]);
    const { report } = narrowEpub(
      makeEpub({
        chapters: ['<figure><img src="images/p.jpg" alt=""/></figure>'],
        files: { "images/p.jpg": jpeg },
      }),
    );
    expect(report.images).toMatchObject({ turned: 0, smallKept: 0 });
  });

  it("turns a long JPEG strip (a scale comparison) into a PNG, keeping every pixel", () => {
    const w = 1600;
    const h = 396;
    const rgba = new Uint8Array(w * h * 4).fill(0);
    for (let x = 0; x < w; x++) rgba.set([255, 255, 255, 255], x * 4); // a white top row
    const strip = new Uint8Array(encodeJpeg({ width: w, height: h, data: rgba }, 95).data);
    const { epub, report } = narrowEpub(
      makeEpub({
        chapters: [
          '<figure><img src="images/s.jpg" alt=""/><figcaption>Sizes</figcaption></figure>',
        ],
        files: { "images/s.jpg": strip },
      }),
      WIDE,
    );
    expect(report.images.turned).toBe(1);
    const out = files(epub);
    expect(chapter(epub)).toContain('src="images/s-turned.png"');
    expect(out["OEBPS/images/s.jpg"]).toEqual(strip);
    // The same strip without a caption is a banner: left as it is.
    const banner = narrowEpub(
      makeEpub({
        chapters: ['<figure><img src="images/s.jpg" alt=""/></figure>'],
        files: { "images/s.jpg": strip },
      }),
      WIDE,
    );
    expect(banner.report.images.turned).toBe(0);
    const turned = readPng(out["OEBPS/images/s-turned.png"] as Uint8Array);
    expect(turned).toMatchObject({ width: h, height: w, bpp: 1 });
    // The top row is now the left column.
    expect(turned?.data[0]).toBeGreaterThan(200);
    expect(turned?.data[(w - 1) * h]).toBeGreaterThan(200);
    expect(turned?.data[h - 1]).toBeLessThan(50);
  });

  it("reports an equation whose text comes out too small, and only that one", () => {
    const eq = (em: number) =>
      `<div class="equation"><img src="images/e${em}.png" alt="x = y" style="width:${em}em"/></div>`;
    const { epub, report } = narrowEpub(
      makeEpub({
        chapters: [eq(30) + eq(12)],
        files: { "images/e30.png": png(1200, 60), "images/e12.png": png(480, 60) },
      }),
    );
    expect(report.images.wideEquations).toHaveLength(1);
    expect(report.images.wideEquations[0]?.src).toBe("OEBPS/images/e30.png");
    expect(report.images.turned).toBe(0);
    // Its em width stays: it scales with the text.
    expect(chapter(epub)).toContain("width:30em");
  });
});

describe("step 2: line art shrunk to the column (W-1400 to W-1403)", () => {
  // 1308 px wide, as a PDF equation at 3 px a point; thin strokes one pixel thick.
  const W = 1308;
  const H = 104;
  /** A white picture with one-pixel lines: ten across (minus signs), ten down (uprights). */
  const thin = (fill = 255) => {
    const data = new Uint8Array(W * H).fill(255);
    for (let y = 60; y < 100; y++) for (let x = 700; x < 1200; x++) data[y * W + x] = fill;
    for (let i = 0; i < 10; i++) {
      const y = 5 + i * 9;
      for (let x = 20 + i * 3; x < 300 + i * 3; x++) data[y * W + x] = 0;
      const x = 400 + i * 23;
      for (let yy = 4; yy < 100; yy++) data[yy * W + x] = 0;
    }
    return writePng({ width: W, height: H, bpp: 1, data }, 0);
  };
  /** What a reader showing it `width` pixels wide draws: the nearest source pixel to each. */
  const shown = (bytes: Uint8Array, width: number) => {
    const p = readPngRgb(bytes);
    if (!p) throw new Error("unreadable");
    const h = Math.max(1, Math.round((p.height * width) / p.width));
    const out = new Uint8Array(width * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < width; x++) {
        const sx = Math.min(p.width - 1, Math.floor(((x + 0.5) * p.width) / width));
        const sy = Math.min(p.height - 1, Math.floor(((y + 0.5) * p.height) / h));
        out[y * width + x] = p.rgb[(sy * p.width + sx) * 3] as number;
      }
    return { width, height: h, data: out };
  };
  /** How many of the ten lines across and the ten lines down still show some ink (< 160). */
  const survivors = (img: { width: number; height: number; data: Uint8Array }) => {
    const k = img.width / W;
    let across = 0;
    let down = 0;
    for (let i = 0; i < 10; i++) {
      const xMid = Math.round((160 + i * 3) * k);
      let found = false;
      for (let y = 0; y < img.height; y++)
        if (Math.abs(y / k - (5 + i * 9)) < 3 && (img.data[y * img.width + xMid] as number) < 160)
          found = true;
      if (found) across++;
      const yMid = Math.round(30 * k);
      found = false;
      for (let x = 0; x < img.width; x++)
        if (
          Math.abs(x / k - (400 + i * 23)) < 3 &&
          (img.data[yMid * img.width + x] as number) < 160
        )
          found = true;
      if (found) down++;
    }
    return { across, down };
  };
  const eqBook = (attrs = "", bytes = thin()) =>
    makeEpub({
      chapters: [
        `<div class="equation"><img src="images/eq.png" alt="x - y" style="width:43.6em" data-kind="equation"${attrs}/></div>`,
      ],
      files: { "images/eq.png": bytes },
    });

  it("shrinks a wide equation to the column, every thin stroke kept on a screen half as wide", () => {
    const before = thin();
    // Shown at an X4's column (465 px) as it is, a reader drops most one-pixel lines.
    const lost = survivors(shown(before, 465));
    expect(lost.across + lost.down).toBeLessThan(16);
    const { epub, report } = narrowEpub(eqBook());
    expect(report.images.shrunk).toBe(1);
    expect(report.unchanged).toBe(false);
    const after = files(epub)["OEBPS/images/eq.png"] as Uint8Array;
    expect(imageInfo(after)).toMatchObject({ width: 742, height: 59 });
    expect(after.length).toBeLessThan(before.length);
    for (const width of [742, 600, 465, 400])
      expect(survivors(shown(after, width))).toEqual({ across: 10, down: 10 });
    // Its em width stays: it scales with the text.
    expect(chapter(epub)).toContain("width:43.6em");
  });

  it("keeps a flat fill's shade and the paper white", () => {
    const { epub } = narrowEpub(eqBook("", thin(170)));
    const p = readPngRgb(files(epub)["OEBPS/images/eq.png"] as Uint8Array);
    const at = (x: number, y: number) => p?.rgb[(y * (p?.width ?? 0) + x) * 3];
    // Inside the fill (source 700-1200 by 60-100), and on the paper.
    expect(Math.abs((at(530, 45) as number) - 170)).toBeLessThanOrEqual(9);
    expect(at(650, 20)).toBe(255);
  });

  it("scales the converter's pixel hints with the picture", () => {
    const { epub } = narrowEpub(eqBook(' data-px-per-pt="3" data-breaks="230 654 1000"'));
    const html = chapter(epub);
    expect(html).toContain('data-px-per-pt="1.7"');
    expect(html).toContain('data-breaks="130 371 567"');
  });

  it("leaves photos, pictures that fit, and every picture with pictureWidthPx 0, alone", () => {
    // A photo by its hint, and one by its tones (a smooth gradient, no paper).
    const grad = new Uint8Array(W * H);
    for (let i = 0; i < grad.length; i++) grad[i] = 40 + ((i % W) * 180) / W;
    const gradient = writePng({ width: W, height: H, bpp: 1, data: grad }, 0);
    expect(looksLineArt({ width: W, height: H, rgb: grey3(grad) })).toBe(false);
    const rgba = new Uint8Array(W * H * 4).fill(255);
    const photoJpeg = encodeJpeg({ width: W, height: H, data: rgba }, 90).data;
    const input = makeEpub({
      chapters: [
        '<figure><img src="images/a.png" alt="" data-kind="photo"/></figure>' +
          '<figure><img src="images/b.png" alt=""/></figure>' +
          '<figure><img src="images/c.png" alt=""/></figure>' +
          '<figure><img src="images/d.jpg" alt="" data-kind="photo"/></figure>',
      ],
      files: {
        "images/a.png": thin(),
        "images/b.png": gradient,
        "images/c.png": png(700, 60),
        "images/d.jpg": new Uint8Array(photoJpeg),
      },
    });
    const { report } = narrowEpub(input);
    expect(report.images.shrunk).toBe(0);
    expect(report.unchanged).toBe(true);
    const off = narrowEpub(eqBook(), { pictureWidthPx: 0 });
    expect(off.report.images.shrunk).toBe(0);
    expect(off.report.unchanged).toBe(true);
  });

  it("keeps a JPEG chart a JPEG, in its own file: no second copy beside it", () => {
    const rgba = new Uint8Array(W * 400 * 4).fill(255);
    for (let y = 0; y < 400; y += 40)
      for (let x = 0; x < W; x++) rgba.fill(0, (y * W + x) * 4, (y * W + x) * 4 + 3);
    const chart = new Uint8Array(encodeJpeg({ width: W, height: 400, data: rgba }, 95).data);
    const input = makeEpub({
      chapters: ['<figure data-kind="chart"><img src="images/c.jpg" alt=""/></figure>'],
      files: { "images/c.jpg": chart },
    });
    const { epub, report } = narrowEpub(input);
    expect(report.images.shrunk).toBe(1);
    expect(chapter(epub)).toContain('src="images/c.jpg"');
    const out = files(epub);
    expect(imageInfo(out["OEBPS/images/c.jpg"] as Uint8Array)).toMatchObject({
      format: "jpeg",
      width: 742,
    });
    expect(Object.keys(out).filter((p) => p.startsWith("OEBPS/images/"))).toHaveLength(1);
    expect((out["OEBPS/images/c.jpg"] as Uint8Array).length).toBeLessThan(chart.length);
  });

  it("follows pictureWidthPx when given", () => {
    const { epub } = narrowEpub(eqBook(), { pictureWidthPx: 465 });
    expect(imageInfo(files(epub)["OEBPS/images/eq.png"] as Uint8Array)).toMatchObject({
      width: 465,
    });
  });

  it("keeps colour and averages evenly", () => {
    // Red and blue stripes two pixels wide, halved: an even purple, darkened toward neither.
    const w = 40;
    const rgb = new Uint8Array(w * 4 * 3);
    for (let i = 0; i < w * 4; i++) {
      const red = (i % w) % 4 < 2;
      rgb.set(red ? [255, 0, 0] : [0, 0, 255], i * 3);
    }
    const out = shrinkLineArt({ width: w, height: 4, rgb }, 20);
    expect(out).toMatchObject({ width: 20, height: 2 });
    expect([...out.rgb.subarray(0, 3)].every((v) => v >= 0 && v <= 255)).toBe(true);
    expect(out.rgb[0]).toBeGreaterThan(out.rgb[1] as number);
  });
});

const grey3 = (g: Uint8Array) => {
  const out = new Uint8Array(g.length * 3);
  for (let i = 0; i < g.length; i++) out.fill(g[i] as number, i * 3, i * 3 + 3);
  return out;
};

describe("step 3: code and long words", () => {
  it("makes preformatted code and long words wrap", () => {
    const { epub, report } = narrowEpub(
      makeEpub({
        chapters: [
          "<pre><code>const result = someVeryLongFunctionName(argumentOne, argumentTwo, argumentThree);</code></pre><p>See https://example.org/a/very/long/path/that/cannot/fit/on/one/line.html today.</p>",
        ],
      }),
    );
    expect(report.code).toMatchObject({ pre: 1, longWords: 1 });
    const css = strFromU8(files(epub)["OEBPS/narrow.css"] as Uint8Array);
    expect(css).toContain("pre { white-space: pre-wrap; overflow-wrap: anywhere;");
    expect(chapter(epub)).toContain('href="narrow.css"');
  });

  it("leaves plain prose alone: no stylesheet, documents unchanged", () => {
    const book = makeEpub({ chapters: ["<p>It was a dreary night of November.</p>"] });
    const { epub, report } = narrowEpub(book);
    expect(report.code).toMatchObject({ pre: 0, code: 0, longWords: 0 });
    expect(report.documentsChanged).toBe(0);
    expect(files(epub)["OEBPS/narrow.css"]).toBeUndefined();
    expect(chapter(epub)).toBe(chapter(book));
  });
});

describe("step 4: fixed widths and side-by-side layout", () => {
  it("removes widths wider than the screen, figure floats and columns", () => {
    const { epub, report } = narrowEpub(
      makeEpub({
        chapters: [
          '<div style="width: 900px; color: red"><p>Wide box.</p></div><figure style="float: right"><img src="images/s.png" alt=""/></figure><p style="column-count: 2">Two columns.</p><table width="800"><tr><td>a</td><td>b</td></tr></table>',
        ],
        css: "table.wide { width: 60em; }\n.side { columns: 3; }\np { margin: 0; }\n",
        files: { "images/s.png": png(100, 100) },
      }),
    );
    expect(report.layout).toMatchObject({ widths: 3, floats: 1, columns: 2 });
    const html = chapter(epub);
    expect(html).toContain('<div style="color: red">');
    expect(html).not.toContain("float");
    expect(html).not.toContain("column-count");
    expect(html).not.toContain('width="800"');
    const css = strFromU8(files(epub)["OEBPS/style.css"] as Uint8Array);
    expect(css).toContain("table.wide {}");
    expect(css).toContain("p { margin: 0; }");
  });

  it("stacks side-by-side figures", () => {
    const two = '<figure style="float:left; width:48%"><img src="images/s.png" alt=""/></figure>';
    const { epub, report } = narrowEpub(
      makeEpub({
        chapters: [
          `${two}${two}<div style="display:flex"><figure><img src="images/s.png" alt=""/></figure><figure><img src="images/s.png" alt=""/></figure></div>`,
        ],
        files: { "images/s.png": png(100, 100) },
      }),
    );
    expect(report.layout.stacked).toBe(3);
    const html = chapter(epub);
    expect(html).not.toContain("48%");
    expect(html).not.toContain("display:flex");
  });

  it("keeps small floats (a drop cap) and narrow widths", () => {
    const { epub, report } = narrowEpub(
      makeEpub({
        chapters: [
          '<p><span class="dropcap" style="float:left">I</span>t was. <span style="width: 10em">x</span></p>',
        ],
        css: ".dropcap { float: left; }\n",
      }),
    );
    expect(report.layout).toMatchObject({ widths: 0, floats: 0, columns: 0, stacked: 0 });
    expect(chapter(epub)).toContain('style="float:left"');
  });
});

describe("the container", () => {
  it("keeps the mimetype first and stored, the metadata and the nav", () => {
    const { epub } = narrowEpub(makeEpub({ chapters: [wideTable] }));
    const z = files(epub);
    expect(Object.keys(z)[0]).toBe("mimetype");
    expect(strFromU8(z.mimetype as Uint8Array)).toBe("application/epub+zip");
    const opf = strFromU8(z["OEBPS/content.opf"] as Uint8Array);
    expect(opf).toContain("<dc:title>Test</dc:title>");
    expect(opf).toContain('href="narrow.css" media-type="text/css"');
    expect(z["OEBPS/nav.xhtml"]).toBeDefined();
  });

  it.skipIf(!hasEpubcheck)("passes EPUBCheck after every step", async () => {
    const book = makeEpub({
      chapters: [
        wideTable,
        '<figure id="f" class="float-figure"><img src="images/f.png" alt="A figure"/><figcaption>Figure 1.</figcaption></figure><pre>code</pre><table><tr><td>layout</td></tr></table>',
      ],
      files: { "images/f.png": png(1867, 536) },
    });
    const errors = (await epubcheck(narrowEpub(book, WIDE).epub)).filter(
      (m) => m.severity !== "WARNING",
    );
    expect(errors).toEqual([]);
  });
});

describe("xml and png", () => {
  it("writes an untouched document back the same", () => {
    const src = `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>T &amp; U</title></head><body><!-- c --><p class="a" id="b">x &lt; y<br/>z</p></body></html>\n`;
    const doc = parseXml(src);
    expect(serialize(doc.nodes)).toBe(src);
    const p = findAll(doc.root, (e) => local(e) === "p")[0];
    expect(p && attr(p, "class")).toBe("a");
    expect(p && textOf(p)).toBe("x < yz");
  });

  it("turns colour and palette PNGs, keeping each pixel", () => {
    const rgba = new Uint8Array(3 * 2 * 4);
    for (let i = 0; i < rgba.length; i++) rgba[i] = i;
    const turned = turnPng(writePng({ width: 3, height: 2, bpp: 4, data: rgba }, 6)) as Uint8Array;
    const p = readPng(turned);
    expect(p).toMatchObject({ width: 2, height: 3 });
    // Counter-clockwise: the old top-right pixel (x=2, y=0) is the new top-left.
    expect([...(p?.data.subarray(0, 4) ?? [])]).toEqual([8, 9, 10, 11]);
    const pal = writePng(
      { width: 2, height: 1, bpp: 1, data: new Uint8Array([0, 1]) },
      3,
      new Uint8Array([0, 0, 0, 255, 255, 255]),
    );
    const tp = readPng(turnPng(pal) as Uint8Array);
    expect(tp).toMatchObject({ width: 1, height: 2 });
    expect([...(tp?.data ?? [])]).toEqual([1, 0]);
  });

  it("reads any PNG as colour over white", () => {
    const pal = writePng(
      { width: 2, height: 1, bpp: 1, data: new Uint8Array([0, 1]) },
      3,
      new Uint8Array([255, 0, 0, 0, 0, 255]),
    );
    expect([...(readPngRgb(pal)?.rgb ?? [])]).toEqual([255, 0, 0, 0, 0, 255]);
    // Grey with alpha, and colour with alpha: transparent is white.
    const ga = writePng({ width: 2, height: 1, bpp: 2, data: new Uint8Array([0, 0, 0, 255]) }, 4);
    expect([...(readPngRgb(ga)?.rgb ?? [])]).toEqual([255, 255, 255, 0, 0, 0]);
    const rgba = writePng({ width: 1, height: 1, bpp: 4, data: new Uint8Array([0, 0, 0, 128]) }, 6);
    const half = readPngRgb(rgba)?.rgb[0] as number;
    expect(half).toBeGreaterThan(120);
    expect(half).toBeLessThan(135);
  });
});

describe("a book from the converters", () => {
  it("reads an html-to-epub style figure (not from a PDF) with web defaults", () => {
    const b = body(
      narrowEpub(
        makeEpub({
          chapters: ['<figure><img src="images/w.png" alt=""/></figure>'],
          files: { "images/w.png": png(960, 373) },
        }),
        WIDE,
      ).epub,
    );
    expect(
      findAll(b, (e) => local(e) === "figure")[0] &&
        attr(findAll(b, (e) => local(e) === "figure")[0] as never, "class"),
    ).toBe("narrow-turned");
  });
});

describe("side-by-side figures from a PDF", () => {
  it("widens a part-width figure whose text would be too small, and only that one", () => {
    const fig = (src: string, pct: number) =>
      `<figure class="float-figure"><img src="images/${src}" alt="" style="width:${pct}%"/><figcaption>Fig.</figcaption></figure>`;
    const { epub, report } = narrowEpub(
      makeEpub({
        chapters: [fig("a.png", 50) + fig("b.png", 50)],
        files: { "images/a.png": png(1000, 800), "images/b.png": png(200, 160) },
      }),
    );
    expect(report.images.widened).toBe(1);
    const html = chapter(epub);
    expect(html).toContain('src="images/a.png" alt="" style="width:100%"');
    expect(html).toContain('src="images/b.png" alt="" style="width:50%"');
  });
});

describe("turnFigures", () => {
  /** A long, thin figure: `letters` rings shaped like the letter o, 20 px tall, and a bar. */
  const figure = (letters: number) => {
    const w = 1867;
    const h = 536;
    const data = new Uint8Array(w * h).fill(255);
    for (let y = 400; y < 480; y++) for (let x = 100; x < 1700; x++) data[y * w + x] = 0;
    for (let i = 0; i < letters; i++) {
      const cx = 40 + (i % 60) * 30;
      const cy = 40 + Math.floor(i / 60) * 40;
      for (let y = -10; y < 10; y++)
        for (let x = -7; x < 7; x++) {
          const r = (x / 7) ** 2 + (y / 10) ** 2;
          if (r <= 1 && r >= 0.45) data[(cy + y) * w + cx + x] = 0;
        }
    }
    return writePng({ width: w, height: h, bpp: 1, data }, 0);
  };
  const book = () =>
    makeEpub({
      chapters: [
        '<figure class="float-figure"><img src="images/dense.png" alt=""/><figcaption>Dense.</figcaption></figure>' +
          '<figure class="float-figure"><img src="images/sparse.png" alt=""/><figcaption>Sparse.</figcaption></figure>',
      ],
      files: { "images/dense.png": figure(180), "images/sparse.png": figure(8) },
    });

  it("never (the default): every figure stays upright, and the report says what each mode would do; dense is rated when asked for", () => {
    const { epub, report } = narrowEpub(book());
    expect(report.turnFigures).toBe("never");
    expect(report.images.turned).toBe(0);
    expect(chapter(epub)).not.toContain("narrow-turned");
    const [dense, sparse] = report.images.figures;
    expect(dense).toMatchObject({
      turned: false,
      modes: { never: "upright", wide: "turned" },
    });
    expect(sparse).toMatchObject({
      turned: false,
      modes: { never: "upright", wide: "turned" },
    });
    // The default does not read the pixels to rate a mode nobody asked for.
    expect(dense?.modes.dense).toBeUndefined();
    const rated = narrowEpub(book(), { turnFigures: "dense" }).report.images.figures;
    expect(rated.map((f) => f.modes.dense)).toEqual(["turned", "upright"]);
    expect(rated[1]?.glyphs).toBeLessThan(40);
  });

  it("dense: turns only the figure full of text it cannot show upright", () => {
    const { epub, report } = narrowEpub(book(), { turnFigures: "dense" });
    expect(report.images.figures.map((f) => f.turned)).toEqual([true, false]);
    expect(imageInfo(files(epub)["OEBPS/images/dense.png"] as Uint8Array)).toMatchObject({
      width: 536,
    });
    // The upright one is line art wider than the column: shrunk to it (W-1400), not turned.
    expect(imageInfo(files(epub)["OEBPS/images/sparse.png"] as Uint8Array)).toMatchObject({
      width: 742,
    });
  });

  it("dense: a converter's data-text-pt hint wins over the pixels", () => {
    const hinted = makeEpub({
      chapters: [
        '<figure class="float-figure"><img data-text-pt="30" src="images/dense.png" alt=""/></figure>',
      ],
      files: { "images/dense.png": figure(180) },
    });
    expect(narrowEpub(hinted, { turnFigures: "dense" }).report.images.turned).toBe(0);
  });

  it("dense: reads data-kind (a photo stays; a diagram still needs much text)", () => {
    const kinded = (kind: string, letters: number) =>
      makeEpub({
        chapters: [
          `<figure class="float-figure" data-kind="${kind}"><img src="images/f.png" alt=""/><figcaption>F.</figcaption></figure>`,
        ],
        files: { "images/f.png": figure(letters) },
      });
    const turned = (kind: string, letters: number) =>
      narrowEpub(kinded(kind, letters), { turnFigures: "dense" }).report.images.turned;
    expect(turned("photo", 180)).toBe(0);
    expect(turned("diagram", 180)).toBe(1);
    expect(turned("diagram", 8)).toBe(0);
    expect(turned("chart", 8)).toBe(0);
  });

  it("wide: turns every long, thin figure whose text comes out small", () => {
    const { report } = narrowEpub(book(), WIDE);
    expect(report.images.figures.map((f) => f.turned)).toEqual([true, true]);
  });
});

describe("licences", () => {
  it("depends only on MIT, Apache-2.0, BSD or ISC packages", async () => {
    const { readFile } = await import("node:fs/promises");
    const { createRequire } = await import("node:module");
    const req = createRequire(import.meta.url);
    const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as {
      dependencies: Record<string, string>;
    };
    for (const name of Object.keys(pkg.dependencies)) {
      const manifest = req(`${name}/package.json`) as { license?: string };
      expect(manifest.license, name).toMatch(/^(MIT|Apache-2\.0|ISC|BSD-[23]-Clause|0BSD)$/);
    }
  });
});

describe("unchanged books", () => {
  it("reports a book that needs nothing for the narrow screen as unchanged, returned as it is", () => {
    const input = makeEpub({
      chapters: ["<h1>One</h1><p>Plain prose, nothing wide.</p>", "<p>More prose.</p>"],
    });
    const { epub, report } = narrowEpub(input);
    expect(report.unchanged).toBe(true);
    expect(report.documentsChanged).toBe(0);
    expect(epub).toBe(input);
  });

  it("a table that fits the line changes nothing either", () => {
    const t = "<table><tr><td>A</td><td>1</td></tr></table>";
    expect(narrowEpub(makeEpub({ chapters: [t] })).report.unchanged).toBe(true);
  });

  it("a rewritten table, or code that needs the narrow stylesheet, is a change", () => {
    expect(narrowEpub(makeEpub({ chapters: [wideTable] })).report.unchanged).toBe(false);
    const code =
      "<pre><code>const result = someVeryLongFunctionName(argumentOne, argumentTwo, argumentThree);</code></pre>";
    const { epub, report } = narrowEpub(makeEpub({ chapters: [code] }));
    expect(report.unchanged).toBe(false);
    expect(Object.keys(files(epub)).some((p) => p.endsWith("narrow.css"))).toBe(true);
  });

  it("a narrowed book passes through a second run unchanged", () => {
    const code =
      "<pre><code>const result = someVeryLongFunctionName(argumentOne, argumentTwo, argumentThree);</code></pre>";
    const first = narrowEpub(makeEpub({ chapters: [wideTable, code] }));
    expect(first.report.unchanged).toBe(false);
    const second = narrowEpub(first.epub);
    expect(second.report.unchanged).toBe(true);
    expect(second.epub).toBe(first.epub);
  });
});

describe("ids of a table taken apart", () => {
  const cells = (tag: string, words: string[]) =>
    words.map((w) => `<${tag}>${w}</${tag}>`).join("");
  const head = cells("th", ["Region of the study", "Method used", "First outcome", "Second one"]);
  const row = cells("td", ["Northern lowland", "Questionnaire", "Improvement", "No difference"]);

  it("keeps the ids of the table, its sections and its rows, each on its own row", () => {
    const t = `<table id="t"><thead id="h"><tr id="hr">${head}</tr></thead><tbody id="b"><tr id="r1">${row}</tr><tr id="r2">${row}</tr></tbody><tbody id="b2"><tr>${row}</tr></tbody></table>`;
    const { epub, report } = narrowEpub(makeEpub({ chapters: [t] }));
    expect(report.tables.rows).toBe(1);
    const html = chapter(epub);
    const all = ids(html);
    expect([...all].sort()).toEqual(["b", "b2", "h", "hr", "r1", "r2", "t"]);
    expect(html).toMatch(
      /id="r1"><p class="narrow-lead"><span id="h"><\/span><span id="hr"><\/span><span id="b">/,
    );
    expect(html).toContain('<div class="narrow-row" id="b2">');
  });

  it("keeps the ids of the rows and cells of a table that only laid out its content", () => {
    const t = `<table id="t"><tbody id="b"><tr id="r1"><td id="c1">One.</td></tr><tr id="r2"><td>Two.</td></tr></tbody></table>`;
    const html = chapter(narrowEpub(makeEpub({ chapters: [t] })).epub);
    expect([...ids(html)].sort()).toEqual(["b", "c1", "r1", "r2", "t"]);
  });
});
