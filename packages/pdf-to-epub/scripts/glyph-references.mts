// Writes src/extract/glyph-references.ts: small pictures of the letters and signs that a drawn
// glyph is compared with (W-2295), made from fonts under the SIL Open Font License.
//
//   node packages/pdf-to-epub/scripts/glyph-references.mts <folder with the Noto fonts>
//
// The folder holds NotoSerif (Regular, Bold, Italic, BoldItalic) and
// NotoSansMath-Regular as TrueType files (https://github.com/notofonts); Liberation Sans is in
// assets/liberation. A picture close to one already taken for the same character is left out.

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync } from "fflate";
import {
  distance,
  glyphPicture,
  packPicture,
  unpackPictures,
} from "../src/extract/glyph-pictures.ts";

/** The characters pictured from every font. */
const EVERYWHERE =
  "!-~¡-©«¬®-±µ-¸»¿ÆÐ×ØÞßæð÷øþıŁłŒœƒΑ-ΡΣ-Ωα-ωϑϕϖϱϵБГДЖЗИЛПУФЦЧШЩЪЫЬЭЮЯбвгджзийклмнптфцчшщъыьэюя" +
  "‐‑–—‘-‚“-„†-•…‰′″‹›€№™−≤≥";
/** And from the upright and slanted fonts only: accented letters, and the signs of formulas. */
const PLAIN =
  "À-ÅÇ-ÏÑ-ÖÙ-ÝàáâãäåçèéêëìíîïñòóôõöùúûüýÿĀ-ŐŔ-ž¢-¥ªº¼-¾²³¹ˆˇ˘-˝₀-₉⁰⁴-⁹₣₤₦₩₫₹₺₽" +
  "ℏℑℓ℘ℜℵℂℕℚℝℤ←-↙↦↩↪↼⇀⇌⇐-⇕∀∂-∉∋∏-∓∗-√∝∞∠∣-∮∴∵∶∼≃≅≈≐≔≠≡≪≫≺≻⊂-⊇⊕-⊙⊢-⊥⋀⋁⋅⋆⋮-⋱⌈-⌋⎛-⎳" +
  "■□▪▫▲△▶▷▼▽◀◁◆◇○●◦★☆☐-☒♀♂♠-♧♭-♯✓✔✗✘⟨⟩⩽⩾⪯⪰";
/** The characters of a list with ranges ("a-z"). */
const spell = (list: string) =>
  list.replace(/(.)-(.)/gu, (_, a: string, b: string) => {
    let all = "";
    for (let c = a.charCodeAt(0); c <= b.charCodeAt(0); c++) all += String.fromCharCode(c);
    return all;
  });
/** Two pictures of one character closer than this are one (a match is 12 or less). */
const SAME = 3;

/** A TrueType font's outlines by character, em, in pdf.js's drawing operations. */
function trueType(bytes: Uint8Array): (code: number) => number[] | undefined {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, number>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const r = 12 + 16 * i;
    tables.set(String.fromCharCode(...bytes.subarray(r, r + 4)), v.getUint32(r + 8));
  }
  const table = (tag: string) => {
    const at = tables.get(tag);
    if (at === undefined) throw new Error(`no ${tag} table`);
    return at;
  };
  const [head, loca, glyf, cmap] = [table("head"), table("loca"), table("glyf"), table("cmap")];
  const em = v.getUint16(head + 18);
  const long = v.getInt16(head + 50) !== 0;
  const start = (g: number) => (long ? v.getUint32(loca + 4 * g) : 2 * v.getUint16(loca + 2 * g));
  let sub = 0;
  for (let i = 0; i < v.getUint16(cmap + 2); i++) {
    const at = cmap + v.getUint32(cmap + 8 + 8 * i);
    if (v.getUint16(at) === 4) sub = at;
  }
  if (!sub) throw new Error("no format 4 cmap");
  const segs = v.getUint16(sub + 6);
  const glyphOf = (c: number) => {
    for (let s = 0; s < segs; s += 2) {
      if (v.getUint16(sub + 14 + s) < c) continue;
      const first = v.getUint16(sub + 16 + segs + s);
      if (first > c) return 0;
      const delta = v.getInt16(sub + 16 + 2 * segs + s);
      const at = sub + 16 + 3 * segs + s;
      const range = v.getUint16(at);
      if (!range) return (c + delta) & 0xffff;
      const g = v.getUint16(at + range + 2 * (c - first));
      return g ? (g + delta) & 0xffff : 0;
    }
    return 0;
  };
  type Point = { x: number; y: number; on: boolean };
  const contoursOf = (g: number): Point[][] => {
    if (start(g + 1) === start(g)) return [];
    let p = glyf + start(g);
    const n = v.getInt16(p);
    p += 10;
    if (n < 0) {
      const out: Point[][] = [];
      for (let flags = 32; flags & 32; ) {
        flags = v.getUint16(p);
        const part = v.getUint16(p + 2);
        p += 4;
        if (!(flags & 2)) throw new Error("a part placed by points");
        const [dx, dy] =
          flags & 1 ? [v.getInt16(p), v.getInt16(p + 2)] : [v.getInt8(p), v.getInt8(p + 1)];
        p += flags & 1 ? 4 : 2;
        const f = () => {
          p += 2;
          return v.getInt16(p - 2) / 16384;
        };
        let [a, b, c, d] = [1, 0, 0, 1];
        if (flags & 8) a = d = f();
        else if (flags & 64) [a, d] = [f(), f()];
        else if (flags & 128) [a, b, c, d] = [f(), f(), f(), f()];
        for (const line of contoursOf(part))
          out.push(
            line.map((q) => ({ x: a * q.x + c * q.y + dx, y: b * q.x + d * q.y + dy, on: q.on })),
          );
      }
      return out;
    }
    const ends = Array.from({ length: n }, (_, i) => v.getUint16(p + 2 * i));
    p += 2 * n;
    p += 2 + v.getUint16(p);
    const total = (ends.at(-1) ?? -1) + 1;
    const flags: number[] = [];
    while (flags.length < total) {
      const f = v.getUint8(p++);
      flags.push(f);
      if (f & 8) for (let k = v.getUint8(p++); k > 0; k--) flags.push(f);
    }
    const axis = (short: number, same: number) => {
      let at = 0;
      return flags.map((f) => {
        if (f & short) at += f & same ? v.getUint8(p++) : -v.getUint8(p++);
        else if (!(f & same)) {
          at += v.getInt16(p);
          p += 2;
        }
        return at;
      });
    };
    const [xs, ys] = [axis(2, 16), axis(4, 32)];
    return ends.map((end, i) => {
      const from = i ? (ends[i - 1] as number) + 1 : 0;
      return xs.slice(from, end + 1).map((x, k) => ({
        x,
        y: ys[from + k] as number,
        on: ((flags[from + k] as number) & 1) !== 0,
      }));
    });
  };
  return (code) => {
    const g = glyphOf(code);
    if (!g) return undefined;
    const out: number[] = [];
    for (const raw of contoursOf(g)) {
      // the points left out between two control points, put back
      const line: Point[] = [];
      raw.forEach((q, i) => {
        const next = raw[(i + 1) % raw.length] as Point;
        line.push(q);
        if (!q.on && !next.on)
          line.push({ x: (q.x + next.x) / 2, y: (q.y + next.y) / 2, on: true });
      });
      const first = line.findIndex((q) => q.on);
      if (first < 0) continue;
      const at = (i: number) => line[(first + i) % line.length] as Point;
      out.push(0, at(0).x / em, at(0).y / em);
      for (let i = 1; i <= line.length; i++) {
        const q = at(i);
        if (q.on) out.push(1, q.x / em, q.y / em);
        else {
          const end = at(++i);
          out.push(3, q.x / em, q.y / em, end.x / em, end.y / em);
        }
      }
      out.push(4);
    }
    return out;
  };
}

const here = dirname(fileURLToPath(import.meta.url));
const noto = process.argv[2];
if (!noto) throw new Error("usage: glyph-references.mts <folder with the Noto fonts>");
const STYLES = ["Regular", "Bold", "Italic", "BoldItalic"];
const files = [
  ...STYLES.map((s) => join(noto, `NotoSerif-${s}.ttf`)),
  join(noto, "NotoSansMath-Regular.ttf"),
  ...STYLES.map((s) => join(here, "..", "assets", "liberation", `LiberationSans-${s}.ttf`)),
];
const outlines = files.map((f) => trueType(new Uint8Array(readFileSync(f))));
const packed: Uint8Array[] = [];
let characters = 0;
const add = (text: string, from: typeof outlines) => {
  const taken: Float32Array[] = [];
  for (const outline of from) {
    const picture = glyphPicture(outline(text.charCodeAt(0)));
    if (!picture) continue;
    const one = unpackPictures(packPicture(text, picture));
    if (taken.some((t) => distance(t, one, 0, SAME) < SAME)) continue;
    taken.push(picture);
    packed.push(packPicture(text, picture));
  }
  if (taken.length) characters++;
};
for (const c of new Set(spell(EVERYWHERE))) add(c, outlines);
for (const c of new Set(spell(PLAIN)))
  add(
    c,
    outlines.filter((_, i) => !(files[i] as string).includes("Bold")),
  );
const all = new Uint8Array(packed.reduce((n, p) => n + p.length, 0));
let at = 0;
for (const p of packed) {
  all.set(p, at);
  at += p.length;
}
const data = Buffer.from(deflateSync(all, { level: 9 })).toString("base64");
writeFileSync(
  join(here, "..", "src", "extract", "glyph-references.ts"),
  `// Written by scripts/glyph-references.mts; do not edit. Pictures of ${characters} characters, made
// from Noto Serif, Noto Sans Math and Liberation Sans (SIL Open Font License 1.1; see
// NOTICE).
export const REFERENCE_DATA =
  "${data}";
`,
);
console.log(`${characters} characters, ${packed.length} pictures, ${data.length} bytes`);
