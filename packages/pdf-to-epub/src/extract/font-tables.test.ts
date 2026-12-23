// W-1740, W-1741: a glyph read from its font's own `cmap` and `GSUB`, whatever the PDF maps it to.
import { describe, expect, it } from "vitest";
import { actualTextReader } from "./actual-text.ts";
import { fontReadings, REPH_MARK } from "./font-tables.ts";

const u16 = (...ns: number[]) => ns.flatMap((n) => [(n >> 8) & 0xff, n & 0xff]);
const u32 = (n: number) => u16(n >>> 16, n & 0xffff);
const tag = (s: string) => [...s].map((c) => c.charCodeAt(0));

/** A `cmap` of one format-12 subtable. */
function cmap(chars: Record<string, number>): number[] {
  const list = Object.entries(chars).sort(
    (a, b) => (a[0].codePointAt(0) as number) - (b[0].codePointAt(0) as number),
  );
  const groups = list.flatMap(([c, g]) => {
    const code = c.codePointAt(0) as number;
    return [...u32(code), ...u32(code), ...u32(g)];
  });
  const sub = [...u16(12, 0), ...u32(16 + groups.length), ...u32(0), ...u32(list.length)];
  return [...u16(0, 1, 3, 10), ...u32(12), ...sub, ...groups];
}

interface Ligature {
  from: number[];
  to: number;
  feature: string;
}
/** A `GSUB` with one ligature lookup per entry. */
function gsub(ligatures: Ligature[]): number[] {
  const n = ligatures.length;
  const featureList = u16(n);
  const features: number[] = [];
  ligatures.forEach((l, i) => {
    featureList.push(...tag(l.feature), ...u16(2 + 6 * n + features.length));
    features.push(...u16(0, 1, i));
  });
  const lookupList = u16(n);
  const lookups: number[] = [];
  for (const { from, to } of ligatures) {
    lookupList.push(...u16(2 + 2 * n + lookups.length));
    // Lookup (8 bytes), its subtable (8), the set (4), the ligature, the coverage.
    const ligature = u16(to, from.length, ...from.slice(1));
    const subtable = [
      ...u16(1, 12 + ligature.length, 1, 8),
      ...u16(1, 4),
      ...ligature,
      ...u16(1, 1, from[0] as number),
    ];
    lookups.push(...u16(4, 0, 1, 8), ...subtable);
  }
  const f = [...featureList, ...features];
  const header = [...u16(1, 0), ...u16(10, 10, 10 + f.length)];
  return [...header, ...f, ...lookupList, ...lookups];
}

/** Lookups of one glyph → `to` (none: the glyph is taken away). */
const single = (from: number, to: number) => u16(1, 0, 1, 8, 2, 8, 1, to, 1, 1, from);
const removal = (...from: number[]) => {
  const n = from.length;
  const empty = 6 + 2 * n;
  const cover = empty + 2;
  return u16(2, 0, 1, 8, 1, cover, n, ...from.map(() => empty), 0, 1, n, ...from);
};
/** A lookup for `first`, any glyph, `last` that calls lookup 1 on the first and `end` on the last. */
const context = (first: number, last: number, end?: number) => {
  const calls = end === undefined ? [0, 1] : [0, 1, 2, end];
  const rule = u16(3, calls.length / 2, 0, 2, ...calls);
  const set = [...u16(1, 4), ...rule];
  // Subtable: format 2, coverage, classes, two sets (class 0 has none).
  const classes = 12 + set.length;
  const cover = classes + 16;
  return [
    ...u16(5, 0, 1, 8),
    ...u16(2, cover, classes, 2, 0, 12),
    ...set,
    ...u16(2, 2, first, first, 1, last, last, 2),
    ...u16(1, 1, first),
  ];
};
/** A `GSUB` of these lookups, the first one asked for by a feature. */
function lookups(...list: number[][]): number[] {
  const offsets: number[] = [];
  let at = 2 + 2 * list.length;
  for (const l of list) {
    offsets.push(at);
    at += l.length;
  }
  const f = [...u16(1), ...tag("abvs"), ...u16(8, 0, 1, 0)];
  return [
    ...u16(1, 0, 10, 10, 10 + f.length),
    ...f,
    ...u16(list.length, ...offsets),
    ...list.flat(),
  ];
}

function font(tables: Record<string, number[]>): Uint8Array {
  const names = Object.keys(tables);
  const directory = [...u32(0x00010000), ...u16(names.length, 0, 0, 0)];
  const data: number[] = [];
  const start = 12 + 16 * names.length;
  for (const name of names) {
    const t = tables[name] as number[];
    directory.push(...tag(name), ...u32(0), ...u32(start + data.length), ...u32(t.length));
    data.push(...t);
  }
  return Uint8Array.from([...directory, ...data]);
}

const letters = { क: 1, र: 2, "्": 3, त: 4 };

describe("W-1740 glyphs read from their font's tables", () => {
  it("reads a glyph of the character map as its character", () => {
    expect(fontReadings(font({ cmap: cmap(letters) }))?.get(4)).toEqual(["त"]);
  });
  it("reads a shaped form as the letters it replaces, and a form of a form", () => {
    const read = fontReadings(
      font({
        cmap: cmap(letters),
        GSUB: gsub([
          { from: [1, 3], to: 10, feature: "half" },
          { from: [10, 4], to: 11, feature: "pres" },
        ]),
      }),
    );
    expect(read?.get(10)).toEqual(["क्"]);
    expect(read?.get(11)).toEqual(["क्त"]);
  });
  it("marks a reph and turns a letter drawn below round", () => {
    const read = fontReadings(
      font({
        cmap: cmap(letters),
        GSUB: gsub([
          { from: [2, 3], to: 10, feature: "rphf" },
          { from: [2, 3], to: 11, feature: "blwf" },
        ]),
      }),
    );
    expect(read?.get(10)).toEqual([`${REPH_MARK}र्`]);
    expect(read?.get(11)).toEqual(["्र"]);
  });
  it("gives nothing for a font without a character map or with a cut one", () => {
    expect(fontReadings(font({ GSUB: gsub([]) }))).toBeUndefined();
    const whole = font({ cmap: cmap(letters) });
    expect(fontReadings(whole.subarray(0, whole.length - 20))).toBeUndefined();
  });
});

describe("W-1749 a sign whose form draws the mark taken away beside it", () => {
  const signs = cmap({ क: 1, "ि": 2, "ं": 3 });
  const read = (...list: number[][]) =>
    fontReadings(font({ cmap: signs, GSUB: lookups(...list) }))?.get(20);
  it("reads as the sign and the mark", () => {
    expect(read(context(2, 3, 2), single(2, 20), removal(3))).toEqual(["िं"]);
  });
  it("reads as the sign alone when the mark stays", () => {
    expect(read(context(2, 3), single(2, 20), removal(3))).toEqual(["ि"]);
    expect(read(context(2, 3, 2), single(2, 20), single(3, 21))).toEqual(["ि"]);
  });
  it("is known to be read in part when the tables leave the mark open (W-1750)", () => {
    const unread = (marks: Record<string, number>, ...list: number[][]) => {
      const out = new Set<number>();
      fontReadings(font({ cmap: cmap(marks), GSUB: lookups(...list) }), undefined, out);
      return [...out];
    };
    const known = { क: 1, "ि": 2, "ं": 3 };
    expect(unread(known, context(2, 3, 2), single(2, 20), removal(3))).toEqual([]);
    const { "ं": _, ...unknown } = known;
    expect(unread(unknown, context(2, 3, 2), single(2, 20), removal(3))).toEqual([20]);
  });
});

describe("W-1741 a sign missing from the character map", () => {
  const tamil = font({
    cmap: cmap({ க: 1, த: 2 }),
    GSUB: gsub([
      { from: [1, 9], to: 20, feature: "psts" },
      { from: [2, 9], to: 21, feature: "psts" },
    ]),
  });
  it("is read from two letters' forms mapped with the same sign", () => {
    const maps = new Map([
      [20, "கு"],
      [21, "து"],
    ]);
    const read = fontReadings(tamil, (g) => maps.get(g));
    expect(read?.get(9)).toEqual(["ு"]);
    expect(read?.get(20)).toEqual(["கு"]);
  });
  it("is not given to a glyph the tables form themselves", () => {
    const reph = font({
      cmap: cmap({ र: 1, "्": 2, "ं": 3, "ो": 4, "ौ": 5 }),
      GSUB: gsub([
        { from: [1, 2], to: 10, feature: "rphf" },
        { from: [10, 3], to: 11, feature: "abvs" },
        { from: [4, 11], to: 20, feature: "abvs" },
        { from: [5, 11], to: 21, feature: "abvs" },
      ]),
    });
    const maps = new Map([
      [20, "ों"],
      [21, "ौं"],
    ]);
    const read = fontReadings(reph, (g) => maps.get(g));
    expect(read?.get(11)).toEqual([`${REPH_MARK}र्ं`]);
    expect(read?.get(20)).toEqual([`ो${REPH_MARK}र्ं`]);
  });
  it("stays unread when the forms disagree", () => {
    const maps = new Map([
      [20, "கு"],
      [21, "தி"],
    ]);
    expect(fontReadings(tamil, (g) => maps.get(g))?.get(9)).toBeUndefined();
  });
});

describe("W-1740 the fonts of a page", () => {
  const program = font({ cmap: cmap(letters) });
  const latin1 = (b: Uint8Array) => String.fromCharCode(...b);
  const map =
    "1 beginbfchar <0004> <0915> endbfchar 1 beginbfrange <0001> <0002> <0930> endbfrange";
  const pdf = (encoding: string) =>
    Uint8Array.from(
      [
        "%PDF-1.4",
        "1 0 obj <</Type/Catalog/Pages 2 0 R>> endobj",
        "2 0 obj <</Type/Pages/Kids[3 0 R]/Count 1>> endobj",
        "3 0 obj <</Type/Page/Parent 2 0 R/Resources<</Font<</F1 4 0 R>>>>>> endobj",
        `4 0 obj <</Type/Font/Subtype/Type0/BaseFont/AAAAAA+Deva/Encoding/${encoding}/DescendantFonts[5 0 R]/ToUnicode 7 0 R>> endobj`,
        "5 0 obj <</Type/Font/Subtype/CIDFontType2/BaseFont/AAAAAA+Deva/FontDescriptor 6 0 R>> endobj",
        "6 0 obj <</Type/FontDescriptor/FontName/AAAAAA+Deva/FontFile2 8 0 R>> endobj",
        `7 0 obj <</Length ${map.length}>> stream\n${map}\nendstream endobj`,
        `8 0 obj <</Length ${program.length}>> stream\n${latin1(program)}\nendstream endobj`,
        "trailer <</Root 1 0 R>>",
      ].join("\n"),
      (c) => c.charCodeAt(0),
    );
  it("gives what a code is mapped to and what its font reads it as", () => {
    const [deva, ...rest] = actualTextReader(pdf("Identity-H")).shaped(0);
    expect(rest).toEqual([]);
    expect(deva?.names).toEqual(["AAAAAA+Deva", "AAAAAA+Deva"]);
    expect(deva?.mapped(4)).toBe("क");
    expect(deva?.mapped(2)).toBe("ऱ");
    expect(deva?.readings()?.(4)).toEqual(["त"]);
  });
  it("leaves a font whose codes are not glyph ids", () => {
    expect(actualTextReader(pdf("UniJIS-UTF16-H")).shaped(0)).toEqual([]);
  });
});
