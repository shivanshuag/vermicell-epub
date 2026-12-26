import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { ACCENTED_LETTERS, bareLetters, readAccented } from "../src/extract/accent-marks.ts";
import { pdfjsExtractor } from "../src/extract/pdfjs.ts";
import { type NamedText, namedPdf, type TrueType, trueType } from "./latin-font.ts";

// Every accented Latin letter, in PDFs whose table of characters is wrong in each way we know of.
// The outlines are always right, so the text must be too.

const fonts = createRequire(import.meta.url)
  .resolve("pdfjs-dist/package.json")
  .replace("package.json", "standard_fonts/");
const font = (name: string) => trueType(readFileSync(`${fonts}${name}.ttf`));

const LETTERS = [...ACCENTED_LETTERS];
/** Letters and signs with an outline of their own: no bare letter and mark to tell them by. */
const OWN = [..."ßẞæÆœŒþÞðÐŋŊªº¿¡«»ı"];
const ALL = [...LETTERS, ...OWN];

const word = (c: string) => (c !== c.toLowerCase() ? `H${c}N` : `n${c}n`);
const lines = [
  "The quick brown fox jumps over the lazy dog?!",
  "THE QUICK BROWN FOX JUMPS OVER THE LAZY DOG.",
];
for (let i = 0; i < ALL.length; i += 12)
  lines.push(
    ALL.slice(i, i + 12)
      .map(word)
      .join(" "),
  );

/** The characters that come out as others, "ş>ș", when the file names each as `named` says. */
async function wrong(
  face: TrueType,
  named: (c: string, i: number) => string | undefined,
  changed = LETTERS,
  drawn: Pick<NamedText, "width" | "apart"> = {},
) {
  const options: NamedText = {
    font: face,
    lines,
    ...drawn,
    named: (c) => (changed.includes(c) ? named(c, ALL.indexOf(c)) : c),
  };
  const session = await pdfjsExtractor().open(namedPdf(options));
  let text = "";
  for await (const page of session.pages()) {
    const items = "items" in page ? page.items : [];
    items.forEach((item, i) => {
      const last = items[i - 1];
      const gap = last && item.x - last.x - last.width > 1.5;
      if (last) text += item.baseline !== last.baseline || gap ? " " : "";
      text += item.text;
    });
  }
  await session.close?.();
  const got = text.normalize("NFC").split(/\s+/);
  const want = lines.join(" ").split(/\s+/);
  expect(got).toHaveLength(want.length);
  return want.flatMap((w, i) =>
    w === got[i] ? [] : [`${w.slice(1, -1)}>${got[i]?.slice(1, -1)}`],
  );
}

const bare = (c: string) =>
  ({ ø: "o", Ø: "O", ł: "l", Ł: "L", đ: "d", Đ: "D", ħ: "h", Ħ: "H", ŧ: "t", Ŧ: "T" })[c] ??
  (c.normalize("NFD")[0] as string);

/** Names that no drawn letter can have. */
const IMPOSSIBLE: Record<string, (c: string, i: number) => string> = {
  "a control character": (_, i) => String.fromCharCode(1 + (i % 26)),
  "the replacement character": () => "\ufffd",
  "a private character": (_, i) => String.fromCharCode(0xe000 + i),
  "a space": () => " ",
  "a character of no width": () => "\u200b",
};
/** Names that a letter could have, though not these. */
const SOUND: Record<string, (c: string, i: number) => string> = {
  "another accented letter": (_, i) => LETTERS[(i + 37) % LETTERS.length] as string,
  "a sign": (_, i) => "%$#§¶±÷×¬°"[i % 10] as string,
  "the letter without its accent": bare,
};

describe("accented letters that the file names wrongly (W-2202)", () => {
  const faces = {
    upright: font("LiberationSans-Regular"),
    bold: font("LiberationSans-Bold"),
    slanted: font("LiberationSans-Italic"),
  };

  it.each(Object.keys(faces) as Array<keyof typeof faces>)(
    "leaves every right name alone, composed or taken apart: %s",
    async (face) => {
      expect(await wrong(faces[face], (c) => c)).toEqual([]);
      expect(await wrong(faces[face], (c) => c.normalize("NFD"))).toEqual([]);
    },
  );

  // the ogonek of a slanted "i" and the comma over a slanted "g" are too near the letter
  const clear = LETTERS.filter((c) => !"ģĮį".includes(c));

  it.each(Object.keys(IMPOSSIBLE))("reads the outline of a letter named as %s", async (way) => {
    const named = IMPOSSIBLE[way] as (typeof IMPOSSIBLE)[string];
    expect(await wrong(faces.upright, named)).toEqual([]);
    expect(await wrong(faces.bold, named)).toEqual([]);
    expect(await wrong(faces.slanted, named, clear)).toEqual([]);
  });

  const private2 = IMPOSSIBLE["a private character"] as (typeof IMPOSSIBLE)[string];
  it.each(Object.keys(SOUND))("leaves the name where it is %s", async (way) => {
    const named = SOUND[way] as (typeof SOUND)[string];
    expect(await wrong(faces.upright, named)).toHaveLength(LETTERS.length);
    // also in a font whose other names can't be right
    const spoilt = (c: string, i: number) => (i < 2 ? private2(c, i) : named(c, i));
    expect(await wrong(faces.upright, spoilt)).toHaveLength(LETTERS.length - 2);
  });

  it("reads the bytes of letters taken for characters, those with outlines of their own too", async () => {
    const bytes = (c: string) => Buffer.from(c, "utf8").toString("latin1");
    expect(await wrong(faces.upright, bytes, ALL)).toEqual([]);
  });

  it("reads letters whose widths are missing or too small", async () => {
    for (const share of [0, 0.4])
      for (const named of [(c: string) => c, private2]) {
        const width = (c: string, real: number) => (LETTERS.includes(c) ? real * share : real);
        expect(await wrong(faces.upright, named, LETTERS, { width })).toEqual([]);
      }
  });

  it("reads the large comma beside a heavy letter", () => {
    const boxes = (...bs: Array<[number, number, number, number]>) =>
      bs.flatMap(([x0, y0, x1, y1]) => [0, x0, y0, 1, x1, y0, 1, x1, y1, 1, x0, y1, 4]);
    const t = boxes([0.08, 0, 0.29, 0.65], [0, 0.36, 0.39, 0.48], [0.08, 0, 0.39, 0.12]);
    const comma = [0, 0.34, 0.5, 1, 0.42, 0.5, 1, 0.52, 0.66, 1, 0.52, 0.86, 1, 0.34, 0.86, 4];
    const read = (path: number[]) => readAccented(path, bareLetters("t", t)).map((r) => r.text);
    expect(read([...t, ...comma])).toEqual(["ť"]);
    expect(read(t)).toEqual([]);
  });

  it("covers these letters", async () => {
    const signs = await wrong(faces.upright, private2, ALL);
    const lost = new Set(signs.map((x) => [...x][0] as string));
    const table = ALL.map((c) => `${c} ${lost.has(c) ? "keeps the name given" : "read"}`);
    const by = (end: string) =>
      table.flatMap((row) => (row.endsWith(end) ? [[...row][0]] : [])).join("");
    expect({ read: by("read"), "an outline of its own": by("given") }).toMatchInlineSnapshot(`
      {
        "an outline of its own": "ßẞæÆœŒþÞðÐŋŊªº«»ı",
        "read": "ÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖØÙÚÛÜÝàáâãäåçèéêëìíîïñòóôõöøùúûüýÿĀāĂăĄąĆćĈĉĊċČčĎďĐđĒēĔĕĖėĘęĚěĜĝĞğĠġĢģĤĥĦħĨĩĪīĬĭĮįİĴĵĶķĹĺĻļĽľŁłŃńŅņŇňŌōŎŏŐőŔŕŖŗŘřŚśŜŝŞşŠšŢţŤťŦŧŨũŪūŬŭŮůŰűŲųŴŵŶŷŸŹźŻżŽžȘșȚțẀẁẂẃẄẅỲỳ¿¡",
      }
    `);
  });
});
