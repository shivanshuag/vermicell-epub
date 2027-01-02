// W-2296, W-2291: the names a font program gives its own glyphs. pdf.js reads a font's codes with the
// PDF's encoding, and where the PDF has none and the program names a glyph pdf.js doesn't know
// ("Delta1"), the code itself comes through as a character. The names are still in the CFF table
// of the font pdf.js hands on.

import { OML, OMS } from "./math-fonts.ts";

/** The table of a font that pdf.js hands on: an OpenType font around it, or the bare table. */
function table(font: Uint8Array, tag: number): number | undefined {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  if (view.getUint32(0) !== 0x4f54544f) return tag === CFF ? 0 : undefined;
  for (let i = 0; i < view.getUint16(4); i++)
    if (view.getUint32(12 + 16 * i) === tag) return view.getUint32(12 + 16 * i + 8);
  return undefined;
}
const CFF = 0x43464620;
const CMAP = 0x636d6170;

/** An index's entries (start and end) in a CFF table, and where it ends. */
function index(view: DataView, p: number): [Array<[number, number]>, number] {
  const count = view.getUint16(p);
  if (!count) return [[], p + 2];
  const size = view.getUint8(p + 2);
  const offset = (i: number) => {
    let n = 0;
    for (let k = 0; k < size; k++) n = n * 256 + view.getUint8(p + 3 + i * size + k);
    return n;
  };
  const base = p + 2 + (count + 1) * size;
  const entries: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) entries.push([base + offset(i), base + offset(i + 1)]);
  return [entries, base + offset(count)];
}

/** The names in a CFF font's string table, some of the font itself among them. The usual Latin
 * names ("one", "A") are never in it. Empty for a font of another kind. */
export function programNames(font: Uint8Array): string[] {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  try {
    const at = table(font, CFF);
    if (at === undefined || font[at] !== 1) return [];
    // the font's name, its dictionary, then the strings
    const [, dictionary] = index(view, at + view.getUint8(at + 2));
    const [, strings] = index(view, dictionary);
    return index(view, strings)[0].map(([a, b]) => String.fromCharCode(...font.subarray(a, b)));
  } catch {
    // a table cut short
    return [];
  }
}

/** How many names every CFF font knows without listing them, and the signs among them. */
const USUAL_NAMES = 391;
const USUAL_SIGNS: Record<number, string> = {
  29: "less",
  31: "greater",
  156: "plusminus",
  166: "minus",
  168: "multiply",
};

/** The numbers a CFF dictionary gives for its operator `op`. */
function operands(view: DataView, from: number, to: number, op: number): number[] | undefined {
  let numbers: number[] = [];
  for (let p = from; p < to; ) {
    const b = view.getUint8(p++);
    if (b <= 21) {
      const is = b === 12 ? 1200 + view.getUint8(p++) : b;
      if (is === op) return numbers;
      numbers = [];
    } else if (b === 28) {
      numbers.push(view.getInt16(p));
      p += 2;
    } else if (b === 29) {
      numbers.push(view.getInt32(p));
      p += 4;
    } else if (b === 30) {
      // a real number, of no use here
      while ((view.getUint8(p++) & 15) !== 15);
      numbers.push(Number.NaN);
    } else if (b <= 246) numbers.push(b - 139);
    else if (b <= 250) numbers.push((b - 247) * 256 + view.getUint8(p++) + 108);
    else numbers.push(-(b - 251) * 256 - view.getUint8(p++) - 108);
  }
  return undefined;
}

/** The number of the glyph a font draws for a character. */
function glyphOf(view: DataView, cmap: number, char: number): number | undefined {
  for (let i = 0; i < view.getUint16(cmap + 2); i++) {
    const sub = cmap + view.getUint32(cmap + 4 + 8 * i + 4);
    if (view.getUint16(sub) === 4) {
      const twice = view.getUint16(sub + 6);
      for (let k = 0; k < twice; k += 2) {
        if (view.getUint16(sub + 14 + k) < char) continue;
        const start = view.getUint16(sub + 16 + twice + k);
        if (start > char) break;
        const delta = view.getUint16(sub + 16 + 2 * twice + k);
        const range = sub + 16 + 3 * twice + k;
        const offset = view.getUint16(range);
        if (!offset) return (char + delta) & 0xffff;
        const glyph = view.getUint16(range + offset + 2 * (char - start));
        return glyph && (glyph + delta) & 0xffff;
      }
    } else if (view.getUint16(sub) === 12)
      for (let k = 0; k < view.getUint32(sub + 12); k++) {
        const group = sub + 16 + 12 * k;
        const first = view.getUint32(group);
        if (char >= first && char <= view.getUint32(group + 4))
          return view.getUint32(group + 8) + char - first;
      }
  }
  return undefined;
}

/**
 * W-2291: the name a CFF font's program gives the glyph it draws for `char`. None where the font
 * doesn't say, or the name is a usual Latin one that is no sign; for the font's last glyph, whose
 * name pdf.js leaves out of its list, all those that belong to no other.
 */
export function glyphNames(font: Uint8Array, char: string): string[] {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  try {
    const at = table(font, CFF);
    const cmap = table(font, CMAP);
    if (at === undefined || cmap === undefined || font[at] !== 1) return [];
    const glyph = glyphOf(view, cmap, char.codePointAt(0) ?? 0);
    if (!glyph) return [];
    const [[dictionary]] = index(view, index(view, at + view.getUint8(at + 2))[1]);
    // glyphs with numbers in place of names
    if (!dictionary || operands(view, ...dictionary, 1230)) return [];
    const [charset = 0] = operands(view, ...dictionary, 15) ?? [];
    const [outlines = 0] = operands(view, ...dictionary, 17) ?? [];
    // the usual orders of glyphs, or a list pdf.js didn't write
    if (charset <= 2 || font[at + charset] !== 0) return [];
    const count = view.getUint16(at + outlines) - 1;
    const ids: number[] = [];
    for (let i = 0; i < count; i++) ids.push(view.getUint16(at + charset + 1 + 2 * i));
    // pdf.js lists the empty glyph too, which the format leaves out: the rest are one place on
    if (ids[0] === 0) ids.shift();
    if (glyph > count) return [];
    const names = programNames(font);
    const id = ids[glyph - 1];
    if (id === undefined) return names.filter((_, i) => !ids.includes(USUAL_NAMES + i));
    const name = USUAL_SIGNS[id] ?? names[id - USUAL_NAMES];
    return name === undefined ? [] : [name];
  } catch {
    return [];
  }
}

/** The Greek capitals no Latin letter is drawn like, by their glyphs' names. */
const CAPITALS = new Map([
  ["Gamma", "Γ"],
  ["Delta", "Δ"],
  ["Theta", "Θ"],
  ["Lambda", "Λ"],
  ["Xi", "Ξ"],
  ["Pi", "Π"],
  ["Sigma", "Σ"],
  ["Upsilon", "Υ"],
  ["Phi", "Φ"],
  ["Psi", "Ψ"],
  ["Omega", "Ω"],
]);

/** The Greek capitals among names of glyphs, a letter's other forms too ("Delta1", "Phi.alt"). */
export function greekCapitals(names: readonly string[]): string[] {
  const letters = names.map((name) => CAPITALS.get(name.replace(/(?:\d|\..*)$/, "")));
  return [...new Set(letters.filter((c) => c !== undefined))];
}

/** W-2291, W-2309: the signs and Greek letters that make a value or a formula another when they are
 * lost, by their glyphs' names: the usual ones, by their characters' numbers, TeX's places of signs
 * and of letters (in decimal, as some publishers' fonts name them), the numbers of the Mathematical
 * Pi fonts, and those of one publisher's own fonts. A name can stand for more than one: the glyph's
 * drawing says which. */
const SIGNS = new Map<string, string[]>();
for (const [sign, names] of Object.entries({
  "−": "minus uni2212 C0 H11002 H11546",
  "×": "multiply uni00D7 C2 H11003 H11547",
  "±": "plusminus uni00B1 C6 H11006",
  "≤": "lessequal uni2264 C20 H11349",
  "≥": "greaterequal uni2265 C21 H11350",
  "⩽": "lessorequalslant uni2A7D",
  "⩾": "greaterorequalslant uni2A7E",
  "<": "less uni003C H11021",
  ">": "greater uni003E H11022",
  "+": "H11001 H11545",
  "=": "H11005 H11549",
  "∼": "C24 H11011",
  "⋅": "C1",
  "∗": "C3",
  "∘": "C14",
  "•": "C15",
  "·": "H18528",
  "′": "H11032",
  "©": "H17050",
  "®": "H23041",
  "☆": "H22845",
  α: "C11 H9251 afii9825",
  β: "C12 H9252 afii9826",
  θ: "C18 H9258 afii9835",
  κ: "C20",
  μ: "C22 H9262 afii9839",
  ρ: "C26",
  σ: "C27",
  Δ: "C1 H9004",
}))
  for (const name of names.split(" ")) SIGNS.set(name, [...(SIGNS.get(name) ?? []), sign]);

/** The signs among names of glyphs, their other forms too ("uni2212.texminus"). A hyphen's or a
 * dash's name is none of them. */
export function lostSigns(names: readonly string[]): string[] {
  return [...new Set(names.flatMap((name) => SIGNS.get(name.replace(/\..*$/, "")) ?? []))];
}

/** W-2390: the names that well-known sign fonts give their signs and that no list of character names
 * holds. A PDF without a text map then gives the character with the sign's number in the font: that
 * character, then the sign. The big signs and brackets of formulas are not here, nor names of pieces
 * of a sign. */
const CODED = new Map<string, string>();
for (const [name, pairs] of Object.entries({
  a19: "3✓",
  a20: "4✔",
  a21: "5✕",
  a22: "6✖",
  a23: "7✗",
  a24: "8✘",
  check: "X✓",
  lessorequalslant: "6⩽",
  greaterorequalslant: ">⩾",
  lessorsimilar: ".≲",
  greaterorsimilar: "&≳",
  defines: ",≜",
  nequal: ",≠",
  colonequal: "B≔",
  similarequal: "'≃",
  nelement: "<∉",
  owner: "3∋",
  permil: "h‰",
  star: "?⋆",
  lscript: "`ℓ",
  latticetop: ">⊤",
  turnstileleft: "`⊢",
  turnstileright: "a⊣",
  logicaland: "^∧",
  logicalor: "_∨",
  arrowright: "!→",
  arrowup: '"↑',
  arrowdown: "#↓",
  arrowdblright: ")⇒",
  ceilingleft: "d⌈",
  ceilingright: "e⌉",
  floorleft: "b⌊",
  floorright: "c⌋",
}))
  CODED.set(`${name} ${pairs[0]}`, pairs[1] as string);

/** The signs that names of a glyph stand for whose text is only its number in the font. */
export function codedSigns(names: readonly string[], text: string): string[] {
  const signs = names.map((name) => CODED.get(`${name} ${text}`));
  return [...new Set(signs.filter((c) => c !== undefined))];
}

/** W-2392: what one family of formula fonts draws at the private characters its text maps give:
 * the font (without its subset letters), then each character's last two digits and its sign. */
const PRIVATE_SIGNS = new Map<string, Map<number, string>>();
for (const [font, pairs] of Object.entries({
  EuclidExtra: "3B≃ 6Cℓ",
  EuclidMathTwo: "88≲ 89≳",
  // script capitals, at the letters' own places; W-1424 gives them their form
  EuclidMathOne: [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"]
    .map((c) => c.charCodeAt(0).toString(16) + c)
    .join(" "),
}))
  PRIVATE_SIGNS.set(
    font,
    new Map(pairs.split(" ").map((p) => [0xf000 + Number.parseInt(p.slice(0, 2), 16), p.slice(2)])),
  );

/** The sign that a private character of a well-known formula font stands for. */
export function privateSigns(fontName: string, text: string): string[] {
  const font = fontName.replace(/^[A-Z]{6}\+/, "").replace(/[\s_]|[-,].*$/g, "");
  const sign = PRIVATE_SIGNS.get(font)?.get(text.codePointAt(0) ?? 0);
  return sign && [...text].length === 1 ? [sign] : [];
}

/** W-2396: the names Computer Modern's maths fonts go by: the signs, and the italic letters. */
const TEX_MATHS = /(?:^|\+)(?:cm(?:b?sy|(mib?))\d+|TeX_CM_Maths_(?:Symbols|(Italic)))$/i;
/** W-2396: the numbers a TeX font's first signs have a second time: 0 to 9 from 161 on, 10 to 32
 * from 173 on. Many programs cannot use the numbers of control characters. */
const plainNumber = (code: number) =>
  code < 128
    ? code
    : code >= 161 && code <= 170
      ? code - 161
      : code >= 173 && code <= 195
        ? code - 163
        : -1;

/** W-2396: the sign or Greek letter that TeX's own layout has at a glyph's number, where the text
 * is only the character with that number. */
export function texSigns(fontName: string, code: number | undefined, text: string): string[] {
  const font = TEX_MATHS.exec(fontName);
  if (!font || code === undefined || text !== String.fromCharCode(code)) return [];
  const sign = (font[1] || font[2] ? OML : OMS)[plainNumber(code)];
  // the letters are what they are; their form is W-1424's
  return !sign || sign === text || /^\p{Script=Latin}$/u.test(sign.normalize("NFKC")) ? [] : [sign];
}

// W-2615. A Type 1 subset can renumber just the glyphs it uses. A code may
// mean different things in two sizes of the same face, even on the same page.
const italicNames = new Map(
  Object.entries({
    Gamma: "Γ",
    Delta: "Δ",
    Theta: "Θ",
    Lambda: "Λ",
    Xi: "Ξ",
    Pi: "Π",
    Sigma: "Σ",
    Upsilon: "Υ",
    Phi: "Φ",
    Psi: "Ψ",
    Omega: "Ω",
    alpha: "α",
    beta: "β",
    gamma: "γ",
    delta: "δ",
    epsilon: "ε",
    zeta: "ζ",
    eta: "η",
    theta: "θ",
    iota: "ι",
    kappa: "κ",
    lambda: "λ",
    mu: "μ",
    nu: "ν",
    xi: "ξ",
    omicron: "ο",
    pi: "π",
    rho: "ρ",
    sigma: "σ",
    tau: "τ",
    upsilon: "υ",
    phi: "φ",
    chi: "χ",
    psi: "ψ",
    omega: "ω",
    partialdiff: "∂",
  }),
);
const symbolNames = new Map(
  Object.entries({
    element: "∈",
    approxequal: "≈",
    asteriskmath: "∗",
    prime: "′",
    similar: "∼",
    minus: "−",
    multiply: "×",
    proportional: "∝",
    arrowright: "→",
    arrowleft: "←",
    arrowdblright: "⇒",
    propersubset: "⊂",
    universal: "∀",
    infinity: "∞",
    nabla: "∇",
    latticetop: "⊤",
  }),
);

export function reassignedMath(
  fontName: string,
  code: number,
  name: string,
  text: string,
): string | undefined {
  if (!/^[\p{Cc}\p{Co}\p{So}\p{P}\uFFFD0-9<>=+~]$/u.test(text)) return;
  const family = TEX_MATHS.exec(fontName);
  if (!family) {
    // Other TeX encodings share the same bad keyboard symbols. Only
    // substitute complete glyphs, never pieces of extensible delimiters.
    if (!/^\p{So}$/u.test(text)) return;
    if (/(?:^|\+)MSAM\d+$/i.test(fontName) && name === "square") return "□";
    if (/(?:^|\+)CMR\d+$/i.test(fontName) && /^[A-Z]/.test(name)) return italicNames.get(name);
    return;
  }
  const italic = family[1] || family[2];
  const sign = (italic ? italicNames : symbolNames).get(name);
  if (!sign || sign === text || (italic ? OML : OMS)[plainNumber(code)] === sign) return;
  return sign;
}
