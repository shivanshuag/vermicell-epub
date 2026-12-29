// W-2295: the one place that settles what a drawn glyph is read as. A PDF says what its glyphs
// stand for in tables that can be wrong, so each distinct glyph's outline is looked at as well.
// The evidence, strongest first: the text a tagged span gives (W-119, applied after this), a
// joined script's own font tables (W-1740, after this too), a shape that is one character's and
// no other's, then what the readers before this one made of the font's tables, names and codes.
//
// A shape changes a text only in the classes of glyphs named below, each looked at by eye over many
// books first (W-2290 to W-2296). Any other glyph whose shape is not its text's keeps its
// text and is listed in the conversion report.

import { hasLegacyName } from "../script/legacy-hindi.ts";
import type { LateLetter } from "../stages/late-letters.ts";
import { glyphNameToUnicode } from "../stages/s2-glyphs.ts";
import { privateSigns, texSigns } from "./font-names.ts";
import {
  distance,
  glyphPicture,
  pictureBox,
  type References,
  references,
  SIDE,
} from "./glyph-pictures.ts";
import { InkedSpaces, inkedSpace, isLoaded } from "./inked-spaces.ts";
import {
  digitTwice,
  givenTwice,
  MaskedFont,
  type MaskedGlyph,
  readElsewhere,
  readMaskedMaths,
} from "./masked-maths.ts";
import { signOf, usualSign } from "./symbol-fonts.ts";

/** A picture this near a character's reference is that character's. */
const NEAR = 12;
/** Past this no picture is like another. */
const FAR = 60;
/** A glyph's text is only wrong if its own reference lies this many times farther than another. */
const CLEARLY = 4;
/** Two unlike characters are told apart if the second lies this many times farther. */
const APART = 1.6;
/** Added to a limit that is still within it: the limit itself is checked afterwards. */
const ROUNDING = 1e-6;
/** W-2292: a font fewer of whose glyphs are like any known character holds another script. */
const KNOWN_SHARE = 0.25;
/** A distance no less than this (two pixels' worth) is used where one is nearly nothing. */
const FLOOR = 1;
/** W-2296, W-2292: a letter its glyph is named, or a sign in a font of signs, may be drawn this far
 * from its reference, ... */
const LOOSELY = 40;
/** ... if each character of the text lies this many times farther. */
const LOOSELY_APART = 2;
/** W-2291: a sign that is its glyph's own name may be drawn this far from its reference: nearer than
 * any two signs that stand side by side in a font's order lie from each other. */
const NAMED = 120;
/** W-2291: a minus is this many times as wide as it is high; any small mark fills its box as it does. */
const BAR_WIDE = 2.5;

/** Characters drawn alike: only their size, their place or the words around them differ. */
const ALIKE = [
  "Il|1ıі∣│ӏΙІ∣ⅼⅠℓ/⁄∕‖ǁ[]⌈⌉⌊⌋⎡⎢⎣⎤⎥⎦⎜⎟⎪",
  "OОΟ0Qoоο○◯∘°˚º",
  "-‐‑­−–—―‒‾¯ˉ_⎯",
  "·⋅.•∙●․▪・■◼",
  "'’′‘`´ˊˋ‛ʼʹ‵ˈ,‚¸،٫",
  '"”″“„‟″‴˝',
  "xх×χΧXХ✕✗✘⨯",
  "*∗⁎★☆",
  "~∼˜～",
  "^ˆ∧˄Λ",
  "µμ",
  "ßβ",
  "▲△∆Δ",
  "∑Σ",
  "∏Π∐",
  "ΩΩ",
  "<‹〈⟨≺˂",
  ">›〉⟩≻˃",
  "/⁄∕",
  "\\∖",
  "φϕΦФ",
  "ɛεє∈ϵ∊",
  "AАΑ",
  "BВΒ",
  "CСϹⅭ",
  "EЕΕ",
  "HНΗ",
  "KКΚĸ",
  "MМΜ",
  "NΝ",
  "PРΡ",
  "TТΤ⊤",
  "YҮΥϒ",
  "ZΖ",
  "aаɑα∝",
  "cсϲ⊂",
  "eе℮",
  "pрρ",
  "yуγ",
  "sѕ",
  "jј",
  "SЅ",
  "JЈ",
  "nпη",
  "uиυ",
  "U∪⋃",
  "n∩⋂",
  "…⋯",
  "vνѵ∨˅VⅤ√",
  "wωѡϖ",
  "кκ",
  "rг",
  "tт",
  "mм",
  "□☐▢◻⋄◇◊♢",
  "▶►▸▷⊳",
  "◀◄◂◁⊲",
  "З3",
  "✓✔",
  "ƒf",
  "∅Øø⌀",
  "ʃ∫",
  ":∶",
  "⊥┴",
  "|¦",
];
const alike = new Map<string, string[]>();
ALIKE.forEach((group, i) => {
  for (const c of group) alike.set(c, [...(alike.get(c) ?? []), `=${i}`]);
});
const MIRRORED = ["()", "[]", "{}", "<>", "«»", "‹›", "⟨⟩", "≤≥", "⌈⌉", "⌊⌋", "“”", "⊂⊃", "/\\"];

/** What a character has in common with those drawn like it: its small letter, and its groups. */
function traits(c: string): string[] {
  const plain = c.normalize("NFKC").trim();
  const small = plain.toLowerCase();
  const out = plain ? [small] : [];
  for (const one of new Set([plain, small, plain.toUpperCase()]))
    out.push(...(alike.get(one) ?? []));
  return out;
}

/** Alike without their size: "s" and "S", "–" and "−", Latin "A" and Greek "Α". */
export function sameShape(a: string, b: string): boolean {
  if (a === b) return true;
  const of = traits(b);
  return traits(a).some((t) => of.includes(t));
}

/** The letter under an accent. */
const bare = (c: string) => {
  const b = c.normalize("NFD")[0] ?? "";
  return { ı: "i", ȷ: "j" }[b] ?? b;
};

/** One letter with and without its accent, or a sign and its mirror image: left to context. */
const kin = (a: string, b: string) =>
  (/^\p{L}$/u.test(a) && /^\p{L}$/u.test(b) && sameShape(bare(a), bare(b))) ||
  MIRRORED.some((m) => m.includes(a) && m.includes(b));

/** A bar or a dot: any small slanted mark fills its box as one does. */
const DASH = /^[-‐‑−–—―‒‾¯ˉ_⎯]$/;
const DOT = /^[·⋅.•∙●․▪■◼]$/;

const LETTER_OR_DIGIT = /^[\p{L}\p{N}]/u;

/** W-2305: whether a shape is a Latin letter or a digit and no sign is drawn like it, as "|" is
 * drawn like "l" and "∨" like "v". */
const onlyALetter = (shape: string) =>
  /^[0-9A-Za-z]$/.test(shape) &&
  !ALIKE.some((group) => group.includes(shape) && /[\p{S}\p{P}]/u.test(group));

/** A font's name without the letters that tell its parts apart in a file ("ABCDEF+"). */
const faceName = (name: string) => name.replace(/^[A-Z]{6}\+/, "");

/** W-2292: what a code number read as Western text gives. Greek and mathematical text is not made
 * that way: somebody named the glyph. */
const BY_CODE = /^[\u0021-\u007e\u00a1-\u02ff\u2010-\u203a€™]$/;

/** W-2292: the signs that some faces draw longer or wider than others do. */
const STRETCHED = /^[()[\]{}⟨⟩<>≤≥⩽⩾+×≈→←↔↑↓]$/;

const JOINED: Record<string, string> = { ﬁ: "fi", ﬂ: "fl", ﬀ: "ff", ﬃ: "ffi", ﬄ: "ffl" };

/** W-2294: the glyphs whose names must have proved right before a file's joined letters that have
 * no reference ("ft") are read by their names. */
const NAMES_MIN = 3;
/** Two letters or more. */
const LETTERS = /^\p{L}{2,}$/u;

/** No text at all: a control or private code, or a character that says "unknown". */
export const UNUSABLE = /^[\p{Cc}\p{Co}\p{Cn}￰-￿]*$/u;

const CHECK_OR_CROSS = /^[✓-✘]$/;
/** W-2390: a character of the plain keyboard, the text of a sign that has only its number. */
const CODE_CHARACTER = /^[!-~]$/;

export type Verdict =
  /** The shape is its text's, or one drawn alike. */
  | { kind: "agrees" }
  /** The shape is another character's, and no other's. */
  | { kind: "differs"; shape: string }
  /** The shape could be several characters', or none that is known. */
  | { kind: "unsure" }
  /** Nothing to compare: no outline, or a script with no references. */
  | { kind: "unchecked" };

const AGREES: Verdict = { kind: "agrees" };
const UNSURE: Verdict = { kind: "unsure" };
const UNCHECKED: Verdict = { kind: "unchecked" };

/** The one character a glyph's text stands for ("𝐿𝐿" is "L" twice), or undefined. */
export function oneCharacter(text: string): string | undefined {
  const given = [...text];
  // the letters of the mathematical alphabets are drawn as the plain ones
  const all = given.map((c) => (c > "\u{1d3ff}" && c < "\u{1d800}" ? c.normalize("NFKC") : c));
  return all.length && all.every((c) => c === all[0]) ? all[0] : undefined;
}

let byTrait: Map<string, number[]> | undefined;
const alikeTo = new Map<string, Set<number>>();
/** The references of the characters drawn like one. */
function referencesLike(refs: References, text: string): Set<number> {
  const known = alikeTo.get(text);
  if (known) return known;
  if (!byTrait) {
    byTrait = new Map();
    for (const [c, of] of refs.of)
      for (const t of traits(c)) byTrait.set(t, [...(byTrait.get(t) ?? []), ...of]);
  }
  const all = new Set(refs.of.get(text));
  for (const t of traits(text)) for (const i of byTrait.get(t) ?? []) all.add(i);
  alikeTo.set(text, all);
  return all;
}

/**
 * What a glyph's picture, drawn when it is needed, says of the text the glyph was given. `loose`
 * also takes a sign drawn wider or thinner than its references, if no other is half as near.
 */
export function compareShape(
  draw: () => Float32Array | undefined,
  text: string,
  loose = false,
): Verdict {
  // a font's space often draws its "no such glyph" box, which pdf.js leaves out
  if (!text.trim()) return UNCHECKED;
  const refs = references();
  let own = Number.POSITIVE_INFINITY;
  const known = !UNUSABLE.test(text);
  const claimed = known ? oneCharacter(text) : undefined;
  const mine = claimed ? referencesLike(refs, claimed) : new Set<number>();
  if (known && !mine.size) return UNCHECKED;
  const picture = draw();
  if (!picture) return UNCHECKED;
  if (known) {
    for (const i of mine) {
      own = Math.min(own, distance(picture, refs, i, own));
      if (own <= NEAR) return AGREES;
    }
  }
  // Once another is nearer than its own the text is in doubt, and only one this near can say more.
  const telling =
    (loose ? Math.min(LOOSELY, own / LOOSELY_APART) : Math.min(NEAR, own / CLEARLY)) + ROUNDING;
  let doubted = own >= FAR;
  let best = doubted ? telling : own;
  let at = -1;
  for (let i = 0; i < refs.count; i++) {
    const d = distance(picture, refs, i, best);
    if (d >= best) continue;
    doubted = true;
    best = Math.min(d, telling);
    if (d < telling) at = i;
  }
  // nothing is nearer than its own: a face unlike the references', but the same letter
  if (!doubted) return AGREES;
  const shape = refs.text[at];
  if (shape === undefined) return UNSURE;
  const far = best > NEAR;
  if (
    best > (loose ? LOOSELY : NEAR) ||
    own < (far ? LOOSELY_APART : CLEARLY) * Math.max(best, FLOOR)
  )
    return UNSURE;
  if (claimed && kin(claimed, shape)) return UNSURE;
  const box = pictureBox(picture);
  if (DASH.test(shape) && box.width < 2.5 * box.height) return UNSURE;
  if (DOT.test(shape) && Math.abs(box.width - box.height) > 0.2 * box.height) return UNSURE;
  // two square dots fill their box as two bars do
  if (/^[=≡:÷]$/.test(shape) && (shape === ":") !== box.width < 0.8 * box.height) return UNSURE;
  const other = (far ? LOOSELY_APART : APART) * Math.max(best, FLOOR);
  const reach = far ? other : NEAR;
  let named = shape;
  let nearest = reach;
  for (let i = 0; i < refs.count; i++) {
    const d = distance(picture, refs, i, reach);
    if (d >= reach) continue;
    const c = refs.text[i] as string;
    if (!sameShape(c, shape)) {
      if (d < other) return UNSURE;
      continue;
    }
    // a letter Latin, Greek and Russian share is named as the Latin one
    if (d < nearest && /^\p{Script=Latin}$/u.test(c)) {
      nearest = d;
      named = c;
    }
  }
  return { kind: "differs", shape: named };
}

/** How far a picture is from the nearest reference of a character or of one drawn like it. */
function nearestTo(picture: Float32Array, c: string): number {
  const refs = references();
  let best = Number.POSITIVE_INFINITY;
  for (const i of referencesLike(refs, c)) best = Math.min(best, distance(picture, refs, i, best));
  return best;
}

/** Whether a picture has ink in its middle: a "Θ" has, a ring has not. */
function inkInside(picture: Float32Array): boolean {
  const middle = [SIDE / 2 - 1, SIDE / 2];
  return middle.some((row) => middle.every((column) => (picture[row * SIDE + column] ?? 0) > 1));
}

/**
 * W-2296, W-2301: the Greek capital a glyph is named, if it is drawn as that letter and not as its
 * text, and no other character, nor a small letter, is clearly nearer.
 */
export function namedLetter(
  picture: Float32Array,
  text: string,
  letters: readonly string[],
): string | undefined {
  const refs = references();
  const given = nearestTo(picture, text);
  // a character with no reference proves nothing
  if (given === Number.POSITIVE_INFINITY) return undefined;
  const like = letters.filter((letter) => {
    if (sameShape(letter, text) || (letter === "Θ" && !inkInside(picture))) return false;
    let own = Number.POSITIVE_INFINITY;
    let other = Number.POSITIVE_INFINITY;
    for (let i = 0; i < refs.count; i++) {
      const c = refs.text[i] as string;
      if (sameShape(c, letter) && !/^\p{Ll}$/u.test(c))
        own = Math.min(own, distance(picture, refs, i, own));
      else other = Math.min(other, distance(picture, refs, i, other));
    }
    const near = Math.max(own, FLOOR);
    return own <= LOOSELY && given >= LOOSELY_APART * near && own < APART * Math.max(other, FLOOR);
  });
  return like.length === 1 ? like[0] : undefined;
}

/** W-2291: the relations drawn alike but for the slant or the number of their lower bars. */
const RELATIONS = ["≤⩽≦⪯", "≥⩾≧⪰"];

/**
 * W-2291: the sign a glyph with no text is named, if it is drawn as that sign: near it, and no other
 * character much nearer unless it is drawn alike.
 */
export function namedSign(picture: Float32Array, signs: readonly string[]): string | undefined {
  const refs = references();
  let best = NAMED;
  let drawn: string | undefined;
  for (let i = 0; i < refs.count; i++) {
    const d = distance(picture, refs, i, best);
    if (d >= best) continue;
    best = d;
    drawn = refs.text[i] as string;
  }
  if (drawn === undefined) return undefined;
  const nearest = drawn;
  const { width, height } = pictureBox(picture);
  const like = signs.filter((sign) => {
    if (DASH.test(sign) && width < BAR_WIDE * height) return false;
    const own = nearestTo(picture, sign);
    const alike =
      sameShape(sign, nearest) ||
      RELATIONS.some((r) => r.includes(sign) && r.includes(nearest)) ||
      own <= LOOSELY_APART * Math.max(best, FLOOR);
    return own < NAMED && alike;
  });
  return like.length === 1 ? like[0] : undefined;
}

/**
 * W-2390: the sign a glyph is named whose text is only its number in the font, if it is not drawn as
 * that text. The glyph must be drawn as the sign. Check marks and crosses come in too many hands to
 * ask that, and a few signs have no reference: they must be far from the text, and the name decides.
 */
export function codedSign(picture: Float32Array, text: string, sign: string): boolean {
  const given = nearestTo(picture, text);
  const own = nearestTo(picture, sign);
  if (own === Number.POSITIVE_INFINITY || CHECK_OR_CROSS.test(sign)) return given >= FAR;
  return own < NAMED && given >= APART * Math.max(own, FLOOR);
}

/** W-2393: the Greek letters of the Symbol font, at the numbers of the letters A–Z and a–z. */
const SYMBOL_GREEK = "ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖαβχδεφγηιϕκλμνοπθρστυϖωξψζ";
const symbolGreek = (letter: string) => {
  const at = letter.toLowerCase().charCodeAt(0) - 97;
  return SYMBOL_GREEK[letter === letter.toLowerCase() ? at + 26 : at] as string;
};

/** Latin letters that some face draws much like that Greek letter: no proof of such a font. */
const LIKE_GREEK = /^[ABEHIKMNOQTXZaeiknotuvw]$/;

/** How far a picture is from the nearest reference of this very character. */
function nearestExactly(picture: Float32Array, c: string): number {
  const refs = references();
  let best = Number.POSITIVE_INFINITY;
  for (const i of refs.of.get(c) ?? []) best = Math.min(best, distance(picture, refs, i, best));
  return best;
}

/**
 * W-2393: whether a glyph is drawn as the Greek letter that has its text's number in the Symbol
 * font: "surely", or only "likely", for a font that has shown itself to be numbered so. The letters
 * themselves are compared, not those drawn alike: "ν" would be an "n", as "η" is much like one.
 */
export function numberedGreek(picture: Float32Array, letter: string): "surely" | "likely" | "no" {
  const own = nearestExactly(picture, symbolGreek(letter));
  const given = Math.min(
    nearestExactly(picture, letter.toLowerCase()),
    nearestExactly(picture, letter.toUpperCase()),
  );
  if (own >= NAMED || given < APART * own) return "no";
  const isPlain = own <= LOOSELY && given >= FAR && given >= LOOSELY_APART * own;
  if (isPlain && !LIKE_GREEK.test(letter)) return "surely";
  // some of these fonts have "γ" at "c" and "ω" at "v"
  const isOther = [...SYMBOL_GREEK].some((c) => nearestExactly(picture, c) < own);
  return isOther ? "no" : "likely";
}

/** W-2392: whether a picture is like no character that has a reference. */
function isUnlikeAll(picture: Float32Array): boolean {
  const refs = references();
  for (let i = 0; i < refs.count; i++) if (distance(picture, refs, i, FAR) < FAR) return false;
  return true;
}

/** Whether no reference of any character is nearer to a picture than this. */
function isNearest(picture: Float32Array, own: number): boolean {
  if (own >= FAR) return false;
  const refs = references();
  for (let i = 0; i < refs.count; i++) if (distance(picture, refs, i, own) < own) return false;
  return true;
}

/** W-2294: whether a glyph is drawn like the character it is named after, and not like any
 * character of its text. */
export function isNearer(
  draw: () => Float32Array | undefined,
  named: string,
  text: string,
): boolean {
  const sign = Object.keys(JOINED).find((j) => JOINED[j] === named) ?? oneCharacter(named);
  if (!sign) return false;
  const given = [...text.normalize("NFKC")];
  if (given.some((c) => sameShape(c, sign) || kin(c, sign))) return false;
  const picture = draw();
  if (!picture) return false;
  const own = nearestTo(picture, sign);
  // a sign that varies from face to face must still be the nearest of all
  if (own > LOOSELY && !isNearest(picture, own)) return false;
  const others = given.map((c) => nearestTo(picture, c));
  // a character with no reference proves nothing
  return others.every(
    (d) => d < Number.POSITIVE_INFINITY && d >= LOOSELY_APART * Math.max(own, FLOOR),
  );
}

/** The big signs' fonts of formulas: their brackets come in pieces that no text font draws, and
 * they are read by their places later on (W-1540, W-1712, W-1730). */
const IN_PIECES = /CMEX|MathExt|txex|pxex|Math\w*Ex(?:$|-)/i;

/** One distinct glyph of a page, as the readers before left it. */
export interface GlyphEvidence {
  /** The drawn glyph: pdf.js's object. */
  glyph: object;
  /** Its font's id, and the font's own character for it: together one outline. */
  font: string;
  drawn: string;
  /** Its number in the font, and the text the file gives it. */
  code?: number;
  given: string;
  /** What it is read as. */
  text: string;
  /** How far the font moves on after it, thousandths of an em. */
  width?: number;
  /** How often the page draws it. */
  uses: number;
  /** W-2306: every time unseen, as the text under a scan is. */
  unseen?: boolean;
}

/** A glyph whose shape is not its text's, for the report. */
export interface GlyphDifference {
  /** The font's name. */
  font: string;
  text: string;
  shape: string;
  uses: number;
}

/** W-2295: how many of the drawn glyphs have their text's shape, and those that do not. */
export interface GlyphTally {
  agree: number;
  unsure: number;
  unchecked: number;
  differ: GlyphDifference[];
  /** W-2290, W-2291, W-2296: the texts changed to what the glyphs are, and those known to be broken that no
   * evidence settles. */
  read?: GlyphDifference[];
  open?: Array<Omit<GlyphDifference, "shape">>;
}

export const noGlyphs = (): GlyphTally => ({ agree: 0, unsure: 0, unchecked: 0, differ: [] });

/** What the page knows of its fonts. */
export interface GlyphSource {
  outline(font: string, drawn: string): ArrayLike<number> | undefined;
  fontName(font: string): string;
  /** W-2296, W-2301: the Greek capitals its own program names that glyph. */
  greek?(font: string, drawn: string): string[];
  /** W-2291: the signs it names that glyph. */
  signs?(font: string, drawn: string): string[];
  /** W-2390: the signs it names that glyph where the text is only the sign's number in the font. */
  coded?(font: string, drawn: string, text: string): string[];
  /** W-2294: what the font's own encoding names a code. */
  glyphName?(font: string, code: number): string | undefined;
}

/** One outline, in however many fonts of the file: a file often embeds a font again on each page. */
interface Outline {
  path: ArrayLike<number>;
  /** Its picture once it was asked for; null where it draws nothing. */
  picture?: Float32Array | null;
  /** What it says of each text it was given. */
  verdicts: Map<string, Verdict>;
  /** W-2306: the letter, digit or sign the file calls it; null where it calls it several. */
  called?: string | null;
}

/** The outlines of a file, each kept once. */
class Outlines {
  #byHash = new Map<number, Outline[]>();

  of(path: ArrayLike<number>): Outline {
    let hash = path.length;
    for (let i = 0; i < path.length; i++)
      hash = (Math.imul(hash, 31) + (path[i] as number) * HASH_STEPS) | 0;
    const same = this.#byHash.get(hash);
    const known = same?.find((o) => equal(o.path, path));
    if (known) return known;
    const outline: Outline = { path, verdicts: new Map() };
    if (same) same.push(outline);
    else this.#byHash.set(hash, [outline]);
    return outline;
  }
}
/** Steps of an em that an outline's hash tells apart. */
const HASH_STEPS = 8192;
const equal = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};
const NO_OUTLINE: ArrayLike<number> = [];

/** What one font's glyphs are drawn as. */
interface FontShapes {
  inPieces: boolean;
  glyphs: Map<string, Outline>;
}

/** The shapes of a document's glyphs: each outline is drawn once, each of its texts asked once. */
export class GlyphShapes {
  #drawings = new Outlines();
  #fonts = new Map<string, FontShapes>();
  /** W-2294: the character each code is named after ("" for none), by font. */
  #named = new Map<string, Map<number, string>>();
  /** W-2294: whether a glyph is nearer to its name than to its text. */
  #nearer = new Map<string, boolean>();
  /** W-2294: the file's glyphs whose names their shapes proved right against their texts. */
  #proven = new Set<string>();
  #masked = new Map<string, MaskedFont>();
  #greek = new Map<string, string[]>();
  #coded = new Map<string, string[]>();
  /** W-2290: what each outline was read as in any font of the file; null where it was two things. */
  #outlines = new Map<string, string | null>();
  /** W-2292: the fonts one of whose glyphs is the letter or digit it is said to be, and those of
   * Indian layouts. */
  #lettered = new Set<string>();
  /** W-2393: the fonts one of whose glyphs is the Latin letter it is said to be, and those that draw
   * the Symbol font's Greek letters at its numbers. */
  #latin = new Set<string>();
  #numbered = new Set<string>();
  /** W-2396: the fonts in which a sign was surely read by TeX's own layout. */
  #tex = new Set<string>();
  /** W-2397: how often the pages so far draw a letter that may be such a one, by font and letter; a
   * letter that one glyph of the font is not is NaN. */
  #waiting = new Map<string, Map<string, number>>();
  /** W-2292: the glyphs of the others, and those of them that are drawn like a known character. */
  #signs = new Map<string, { all: Set<string>; known: Set<string> }>();
  /** W-2306: the fonts whose file calls glyphs spaces that draw something, and the faces that
   * also write Greek or Cyrillic. */
  #inked = new Map<string, InkedSpaces>();
  #foreign = new Set<string>();
  /** W-2305: the faces whose letters are named as other letters, digits or signs. */
  #shuffled = new Set<string>();

  #font(id: string, from: GlyphSource): FontShapes {
    let font = this.#fonts.get(id);
    if (!font) {
      font = { inPieces: IN_PIECES.test(from.fontName(id)), glyphs: new Map() };
      this.#fonts.set(id, font);
    }
    return font;
  }

  #outline(e: GlyphEvidence, from: GlyphSource): Outline {
    const { glyphs } = this.#font(e.font, from);
    let outline = glyphs.get(e.drawn);
    if (!outline) {
      outline = this.#drawings.of(from.outline(e.font, e.drawn) ?? NO_OUTLINE);
      glyphs.set(e.drawn, outline);
    }
    return outline;
  }

  /** A glyph's outline, drawn once. */
  #picture(e: GlyphEvidence, from: GlyphSource): Float32Array | undefined {
    const outline = this.#outline(e, from);
    if (outline.picture === undefined) outline.picture = glyphPicture(outline.path) ?? null;
    return outline.picture ?? undefined;
  }

  /** What a glyph's shape says of its text. */
  verdict(e: GlyphEvidence, from: GlyphSource, loose = false): Verdict {
    if (this.#font(e.font, from).inPieces) return UNCHECKED;
    const { verdicts } = this.#outline(e, from);
    const asked = loose ? `${e.text}\nloose` : e.text;
    let verdict = verdicts.get(asked);
    if (!verdict) {
      verdict = compareShape(() => this.#picture(e, from), e.text, loose);
      verdicts.set(asked, verdict);
    }
    return verdict;
  }

  /** W-2290: the glyphs named after their formula's first letter. A font is taken for such a one
   * once a glyph of it was given one letter twice. A file can hold several fonts of one name, each
   * with its own numbers: only one embedded font's glyphs are counted together. */
  #settleMasked(evidence: GlyphEvidence[], from: GlyphSource, tally: GlyphTally) {
    const fonts = new Map<string, GlyphEvidence[]>();
    for (const e of evidence) {
      if (e.code === undefined) continue;
      const glyphs = fonts.get(e.font);
      if (glyphs) glyphs.push(e);
      else fonts.set(e.font, [e]);
    }
    const settled = new Map<object, string>();
    const settle = (e: GlyphEvidence, text: string) => {
      if (text === e.text) return;
      this.#read(e, text, from, settled, tally);
    };
    const outline = (e: GlyphEvidence) =>
      Array.from(from.outline(e.font, e.drawn) ?? [], (n) => Math.round(n * 1000)).join();
    const left: GlyphEvidence[] = [];
    // W-2400: compare only identical outlines with the same number in subsets of one face,
    // on this page. A conflicting reading leaves the missing text untouched.
    type Missing = { glyphs: GlyphEvidence[]; letter?: string | null };
    const missing = new Map<Outline, Map<string, Missing>>();
    for (const [id, glyphs] of fonts) {
      let font = this.#masked.get(id);
      if (!font) {
        if (!glyphs.some((e) => givenTwice(e.given))) continue;
        font = new MaskedFont();
        this.#masked.set(id, font);
      }
      const of = new Map<MaskedGlyph, GlyphEvidence>();
      for (const e of glyphs) {
        const { glyph, given, text } = e;
        const picture = this.#picture(e, from);
        of.set({ glyph, code: e.code as number, given, text, picture }, e);
      }
      const { read, open } = readMaskedMaths(font, [...of.keys()]);
      for (const [g, text] of read) {
        const e = of.get(g) as GlyphEvidence;
        const drawn = outline(e);
        const known = this.#outlines.get(drawn);
        // a digit is one thing in every style
        const what = /^\p{Nd}$/u.test(text) ? text.normalize("NFKC") : text;
        if (drawn) this.#outlines.set(drawn, known === undefined || known === what ? what : null);
        settle(e, text);
      }
      for (const [g, e] of of) {
        if (
          g.given !== "\uFFFD" ||
          g.text !== g.given ||
          !g.picture ||
          e.unseen ||
          !isLoaded(e.drawn)
        )
          continue;
        const shape = this.#outline(e, from);
        const key = `${faceName(from.fontName(id))}:${g.code}`;
        const codes = missing.get(shape) ?? new Map<string, Missing>();
        missing.set(shape, codes);
        const group = codes.get(key) ?? { glyphs: [] };
        group.glyphs.push(e);
        const letter = font.readMissingLetter(g);
        if (letter)
          group.letter = group.letter === undefined || group.letter === letter ? letter : null;
        codes.set(key, group);
      }
      for (const g of open) left.push(of.get(g) as GlyphEvidence);
    }
    const alt = new Map<object, string>();
    for (const codes of missing.values())
      for (const { glyphs, letter } of codes.values())
        if (letter) for (const e of glyphs) alt.set(e.glyph, letter);
    // the same drawing is the same letter in every font of the file
    for (const e of left) {
      const known = this.#outlines.get(outline(e));
      const text = known ? readElsewhere(known, e.given) : undefined;
      if (text !== undefined) {
        settle(e, text);
        continue;
      }
      tally.open ??= [];
      tally.open.push({ font: from.fontName(e.font), text: e.text, uses: e.uses });
      if (digitTwice(e.text)) {
        settled.set(e.glyph, "\uFFFD");
        e.text = "\uFFFD";
      }
    }
    return { settled, alt };
  }

  /** W-2296: the digits and plain letters that are Greek capitals by their own name in the font and
   * by their shape. */
  #settleGreek(
    evidence: GlyphEvidence[],
    from: GlyphSource,
    settled: Map<object, string>,
    tally: GlyphTally,
  ) {
    for (const e of evidence) {
      if (!/^[0-9A-Za-z]$/.test(e.text) || this.#masked.has(e.font)) continue;
      const { kind } = this.verdict(e, from);
      if (kind === "agrees" || kind === "unchecked") continue;
      const key = `${e.font}\n${e.drawn}`;
      let letters = this.#greek.get(key);
      if (!letters) {
        letters = from.greek?.(e.font, e.drawn) ?? [];
        this.#greek.set(key, letters);
      }
      const picture = letters.length ? this.#picture(e, from) : undefined;
      const text = picture && namedLetter(picture, e.text, letters);
      if (!text) continue;
      this.#read(e, text, from, settled, tally);
    }
  }

  /** W-2291: the glyphs with no text that are signs by their own name in the font and by their
   * shape. A space is a text: its glyph often keeps the outline of a box. */
  #settleSigns(
    evidence: GlyphEvidence[],
    from: GlyphSource,
    settled: Map<object, string>,
    tally: GlyphTally,
  ) {
    for (const e of evidence) {
      if (!e.text || !UNUSABLE.test(e.text) || this.#font(e.font, from).inPieces) continue;
      // W-2392: some formula fonts say it by the character alone
      const own = privateSigns(from.fontName(e.font), e.text);
      const signs = own.length ? own : (from.signs?.(e.font, e.drawn) ?? []);
      const picture = signs.length ? this.#picture(e, from) : undefined;
      if (!picture) continue;
      const text = namedSign(picture, signs) ?? (isUnlikeAll(picture) ? own[0] : undefined);
      if (!text) continue;
      this.#read(e, text, from, settled, tally);
    }
  }

  /** W-2390: the signs whose text is only their number in a well-known font of signs. */
  #settleCoded(
    evidence: GlyphEvidence[],
    from: GlyphSource,
    settled: Map<object, string>,
    tally: GlyphTally,
  ) {
    const read = (e: GlyphEvidence, sign: string) =>
      this.#read(e, usualSign(sign), from, settled, tally);
    const likely: [GlyphEvidence, string][] = [];
    for (const e of evidence) {
      if (this.#masked.has(e.font)) continue;
      const tex = e.text === e.given ? texSigns(from.fontName(e.font), e.code, e.text) : [];
      if (!CODE_CHARACTER.test(e.text) && !tex.length) continue;
      const { kind } = this.verdict(e, from);
      if (kind === "agrees") continue;
      const key = `${e.font}\n${e.drawn}\n${e.text}`;
      let signs = tex.length ? tex : this.#coded.get(key);
      if (!signs) {
        signs = from.coded?.(e.font, e.drawn, e.text) ?? [];
        this.#coded.set(key, signs);
      }
      const [sign] = signs;
      const picture = sign && signs.length === 1 ? this.#picture(e, from) : undefined;
      if (!sign || !picture) continue;
      if (codedSign(picture, e.text, sign)) {
        if (tex.length) this.#tex.add(e.font);
        read(e, sign);
      } else if (
        tex.length &&
        nearestTo(picture, sign) < Math.min(NAMED, nearestTo(picture, e.text))
      )
        likely.push([e, sign]);
    }
    // a font laid out as TeX's has all its signs at TeX's numbers
    for (const [e, sign] of likely) if (this.#tex.has(e.font)) read(e, sign);
  }

  /** W-2292: the signs of fonts that hold no letters, though their tables name some. */
  #settleSymbols(
    evidence: GlyphEvidence[],
    from: GlyphSource,
    settled: Map<object, string>,
    tally: GlyphTally,
  ) {
    const others: GlyphEvidence[] = [];
    for (const e of evidence) {
      if (this.#lettered.has(e.font) || this.#masked.has(e.font) || !e.text.trim()) continue;
      // an Indian face's codes are read by its layout (W-1910)
      if (!this.#signs.has(e.font) && hasLegacyName(from.fontName(e.font))) {
        this.#lettered.add(e.font);
        continue;
      }
      const { kind } = this.verdict(e, from);
      // a Greek letter read by W-2309 is no letter of the file's table
      const named = settled.has(e.glyph) && UNUSABLE.test(e.given);
      if (kind === "agrees" && LETTER_OR_DIGIT.test(e.text) && !named) this.#lettered.add(e.font);
      const glyphs = this.#signs.get(e.font) ?? { all: new Set(), known: new Set() };
      this.#signs.set(e.font, glyphs);
      glyphs.all.add(e.drawn);
      const loosely = kind === "unsure" ? this.verdict(e, from, true).kind : kind;
      if (loosely === "agrees" || loosely === "differs") glyphs.known.add(e.drawn);
      if (loosely !== "differs" || !BY_CODE.test(e.text)) continue;
      others.push(e);
      const v = this.verdict(e, from, true);
      if (v.kind === "differs" && onlyALetter(v.shape))
        this.#shuffled.add(faceName(from.fontName(e.font)));
    }
    for (const e of others) {
      const glyphs = this.#signs.get(e.font);
      if (this.#lettered.has(e.font) || !glyphs) continue;
      // a sign put right among letters and digits that stay wrong reads as a value ("56−9")
      if (this.#shuffled.has(faceName(from.fontName(e.font)))) continue;
      if (glyphs.known.size < KNOWN_SHARE * glyphs.all.size) continue;
      const v = this.verdict(e, from, true);
      if (v.kind !== "differs") continue;
      // the others are taken only from a close picture: a stem is drawn like more than one letter,
      // and a square with an open side like "□"
      if (!STRETCHED.test(v.shape) && this.verdict(e, from).kind !== "differs") continue;
      const picture = this.#picture(e, from) as Float32Array;
      // "Π" is drawn as "∏" is: the number of its text tells them apart (W-2393)
      if (/[A-Za-z]/.test(e.text) && numberedGreek(picture, e.text) === "surely") continue;
      const text = signOf(picture, v.shape, e.width);
      if (text === undefined || text === e.text) continue;
      this.#read(e, text, from, settled, tally);
    }
  }

  /** W-2393: the Greek letters whose text is the letter with their number in the Symbol font, in a
   * font without letters of its own. Returns those of the pages before (W-2397). */
  #settleNumbered(
    evidence: GlyphEvidence[],
    from: GlyphSource,
    settled: Map<object, string>,
    tally: GlyphTally,
  ): LateLetter[] {
    const letters = evidence.filter(
      (e) => /^[A-Za-z]$/.test(e.given) && e.text.trim() && !this.#masked.has(e.font),
    );
    const unlike: GlyphEvidence[] = [];
    for (const e of letters) {
      if (this.#latin.has(e.font)) continue;
      const { kind } = this.verdict(e, from);
      if (e.text !== e.given) {
        // another rule read the letter (W-1863)
        if (kind === "agrees" && e.text === symbolGreek(e.given)) this.#numbered.add(e.font);
      } else if (kind !== "agrees") {
        if (kind !== "unchecked") unlike.push(e);
        // "A" and "Α" are drawn alike
      } else if (!sameShape(e.text, symbolGreek(e.text))) this.#latin.add(e.font);
    }
    const likely: GlyphEvidence[] = [];
    for (const e of unlike) {
      // an Indian face's codes are read by its layout (W-1910)
      if (this.#latin.has(e.font) || hasLegacyName(from.fontName(e.font))) continue;
      const picture = this.#picture(e, from);
      const fit = picture ? numberedGreek(picture, e.text) : "no";
      if (fit === "likely") likely.push(e);
      else if (fit === "no") this.#wait(e, Number.NaN);
      if (fit !== "surely") continue;
      this.#numbered.add(e.font);
      this.#read(e, symbolGreek(e.text), from, settled, tally);
    }
    for (const e of likely) {
      if (this.#numbered.has(e.font)) this.#read(e, symbolGreek(e.text), from, settled, tally);
      else this.#wait(e, e.uses);
    }
    // the letters of earlier pages that this page explains
    const late: LateLetter[] = [];
    for (const [font, waiting] of this.#waiting) {
      if (this.#latin.has(font)) this.#waiting.delete(font);
      if (this.#latin.has(font) || !this.#numbered.has(font)) continue;
      this.#waiting.delete(font);
      for (const [given, uses] of waiting) {
        if (Number.isNaN(uses)) continue;
        const text = symbolGreek(given);
        late.push({ font, given, text });
        tally.read ??= [];
        addDifference(tally.read, { font: from.fontName(font), text: given, shape: text, uses });
      }
    }
    return late;
  }

  #wait(e: GlyphEvidence, uses: number) {
    if (this.#numbered.has(e.font)) return;
    const waiting = this.#waiting.get(e.font) ?? new Map<string, number>();
    this.#waiting.set(e.font, waiting.set(e.text, (waiting.get(e.text) ?? 0) + uses));
  }

  /** W-2294: the glyphs whose name and shape agree against the text the file gives them. */
  #settleNamed(
    evidence: GlyphEvidence[],
    from: GlyphSource,
    settled: Map<object, string>,
    tally: GlyphTally,
  ) {
    const joined: Array<[GlyphEvidence, string]> = [];
    for (const e of evidence) {
      if (e.code === undefined || !e.text.trim() || this.#masked.has(e.font)) continue;
      const named = this.#nameOf(e.font, e.code, from);
      if (!named || named === e.text) continue;
      if (named.normalize("NFKC") === e.text.normalize("NFKC")) continue;
      if (UNUSABLE.test(e.text) || this.#font(e.font, from).inPieces) continue;
      // one digit is never made another
      if (/^\p{Nd}/u.test(named) && /\p{Nd}/u.test(e.text)) continue;
      const asked = `${e.font}\n${e.drawn}\n${e.text}\n${named}`;
      let nearer = this.#nearer.get(asked);
      if (nearer === undefined) {
        nearer = isNearer(() => this.#picture(e, from), named, e.text);
        this.#nearer.set(asked, nearer);
      }
      if (nearer) {
        this.#proven.add(`${e.font}\n${e.drawn}`);
        this.#read(e, named, from, settled, tally);
      } else if (LETTERS.test(named)) joined.push([e, named]);
    }
    // a file whose names are right where they can be checked names its joined letters rightly too
    for (const [e, named] of this.#proven.size < NAMES_MIN ? [] : joined) {
      const picture = this.#picture(e, from);
      const given = oneCharacter(e.text);
      if (!picture || !given) continue;
      const own = nearestTo(picture, given);
      if (own > LOOSELY && own < Number.POSITIVE_INFINITY)
        this.#read(e, named, from, settled, tally);
    }
  }

  /** The character a font names a code after, looked up once. */
  #nameOf(font: string, code: number, from: GlyphSource): string | undefined {
    let names = this.#named.get(font);
    if (!names) {
      names = new Map();
      this.#named.set(font, names);
    }
    let named = names.get(code);
    if (named === undefined) {
      const name = from.glyphName?.(font, code);
      named = (name && glyphNameToUnicode(name)?.text) || "";
      names.set(code, named);
    }
    return named || undefined;
  }

  #read(
    e: GlyphEvidence,
    text: string,
    from: GlyphSource,
    settled: Map<object, string>,
    tally: GlyphTally,
  ) {
    tally.read ??= [];
    addDifference(tally.read, { ...e, font: from.fontName(e.font), shape: text });
    settled.set(e.glyph, text);
    e.text = text;
  }

  /** W-2306: the letters and digits the file calls spaces; those left unread go to `unread`. */
  #settleSpaces(
    evidence: GlyphEvidence[],
    from: GlyphSource,
    settled: Map<object, string>,
    tally: GlyphTally,
  ): Set<object> {
    const unread = new Set<object>();
    const fonts = new Map<string, GlyphEvidence[]>();
    for (const e of evidence) {
      if (/^(?=\p{L})[\p{Script=Greek}\p{Script=Cyrillic}]$/u.test(e.text))
        this.#foreign.add(faceName(from.fontName(e.font)));
      if (e.code === undefined || e.unseen || !inkedSpace(e.text, e.drawn)) continue;
      const glyphs = fonts.get(e.font) ?? [];
      fonts.set(e.font, glyphs);
      glyphs.push(e);
    }
    // what the file calls each outline, asked only once it has such glyphs
    if (fonts.size || this.#inked.size)
      for (const e of evidence) {
        if (e.unseen || !/^[!-~]$/.test(e.text)) continue;
        const outline = this.#outline(e, from);
        if (outline.called === undefined) outline.called = e.text;
        else if (outline.called !== e.text) outline.called = null;
      }
    for (const [id, glyphs] of fonts) {
      if (this.#font(id, from).inPieces) continue;
      const font = this.#inked.get(id) ?? new InkedSpaces();
      this.#inked.set(id, font);
      const drawn = glyphs.flatMap((e) => {
        const picture = this.#picture(e, from);
        if (!picture) return [];
        const known = this.#outline(e, from).called ?? undefined;
        const sure = known && this.verdict({ ...e, text: known }, from).kind !== "differs";
        return [{ e, code: e.code as number, picture, ...(sure ? { known } : {}) }];
      });
      const named = evidence.flatMap((e) =>
        e.font === id && e.code !== undefined && /^[0-9A-Za-z]$/.test(e.text)
          ? [{ code: e.code, c: e.text }]
          : [],
      );
      const name = from.fontName(id);
      const read = font.read(drawn, named, this.#foreign.has(faceName(name)));
      for (const { e, code } of drawn) {
        if (font.blank(code)) continue;
        const text = read.get(code);
        if (text === undefined) {
          tally.open ??= [];
          tally.open.push({ font: name, text: e.text, uses: e.uses });
          unread.add(e.glyph);
          continue;
        }
        tally.read ??= [];
        addDifference(tally.read, { ...e, font: name, shape: text });
        settled.set(e.glyph, text);
      }
    }
    for (const e of evidence) e.text = settled.get(e.glyph) ?? e.text;
    return unread;
  }

  /** Looks at a page's distinct glyphs: the texts to change, and the tally of all. */
  check(
    evidence: Iterable<GlyphEvidence>,
    from: GlyphSource,
  ): {
    tally: GlyphTally;
    settled: Map<object, string>;
    unread: Set<object>;
    late: LateLetter[];
    alt?: Map<object, string>;
  } {
    const tally = noGlyphs();
    const all = [...evidence];
    const { settled, alt } = this.#settleMasked(all, from, tally);
    this.#settleGreek(all, from, settled, tally);
    this.#settleNamed(all, from, settled, tally);
    this.#settleSigns(all, from, settled, tally);
    this.#settleCoded(all, from, settled, tally);
    this.#settleSymbols(all, from, settled, tally);
    const late = this.#settleNumbered(all, from, settled, tally);
    const unread = this.#settleSpaces(all, from, settled, tally);
    for (const e of all) {
      const v = this.verdict(e, from);
      if (v.kind === "agrees") tally.agree += e.uses;
      else if (v.kind === "unsure") tally.unsure += e.uses;
      else if (v.kind === "unchecked") tally.unchecked += e.uses;
      else addDifference(tally.differ, { ...e, font: from.fontName(e.font), shape: v.shape });
    }
    return { tally, settled, unread, late, ...(alt.size ? { alt } : {}) };
  }
}

function addDifference(list: GlyphDifference[], { font, text, shape, uses }: GlyphDifference) {
  const same = list.find((d) => d.font === font && d.text === text && d.shape === shape);
  if (same) same.uses += uses;
  else list.push({ font, text, shape, uses });
}

/** The most entries each of a report's lists has. */
const REPORT_MAX = 200;

/** Adds a page's glyphs to the document's. */
export function addTally(all: GlyphTally, page: GlyphTally) {
  all.agree += page.agree;
  all.unsure += page.unsure;
  all.unchecked += page.unchecked;
  for (const d of page.differ) if (all.differ.length < REPORT_MAX) addDifference(all.differ, d);
  for (const d of page.read ?? []) {
    all.read ??= [];
    if (all.read.length < REPORT_MAX) addDifference(all.read, d);
  }
  for (const { font, text, uses } of page.open ?? []) {
    all.open ??= [];
    const same = all.open.find((o) => o.font === font && o.text === text);
    if (same) same.uses += uses;
    else if (all.open.length < REPORT_MAX) all.open.push({ font, text, uses });
  }
}
