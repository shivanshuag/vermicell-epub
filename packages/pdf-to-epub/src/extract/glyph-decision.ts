// W-2295: the one place that settles what a drawn glyph is read as. A PDF says what its glyphs
// stand for in tables that can be wrong, so each distinct glyph's outline is looked at as well.
// The evidence, strongest first: the text a tagged span gives (W-119, applied after this), a
// joined script's own font tables (W-1740, after this too), a shape that is one character's and
// no other's, then what the readers before this one made of the font's tables, names and codes.
//
// No glyph's text is changed here yet: a glyph whose shape is not its text's keeps its text and is
// listed in the conversion report.

import {
  distance,
  glyphPicture,
  pictureBox,
  type References,
  references,
} from "./glyph-pictures.ts";

/** A picture this near a character's reference is that character's. */
const NEAR = 12;
/** Past this no picture is like another. */
const FAR = 60;
/** A glyph's text is only wrong if its own reference lies this many times farther than another. */
const CLEARLY = 4;
/** Two unlike characters are told apart if the second lies this many times farther. */
const APART = 1.6;
/** A distance no less than this (two pixels' worth) is used where one is nearly nothing. */
const FLOOR = 1;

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

/** No text at all: a control or private code, or a character that says "unknown". */
export const UNUSABLE = /^[\p{Cc}\p{Co}\p{Cn}￰-￿]*$/u;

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
/** The references of the characters drawn like one. */
function referencesLike(refs: References, text: string): Set<number> {
  if (!byTrait) {
    byTrait = new Map();
    for (const [c, of] of refs.of)
      for (const t of traits(c)) byTrait.set(t, [...(byTrait.get(t) ?? []), ...of]);
  }
  const all = new Set(refs.of.get(text));
  for (const t of traits(text)) for (const i of byTrait.get(t) ?? []) all.add(i);
  return all;
}

/** What a glyph's picture, drawn when it is needed, says of the text the glyph was given. */
export function compareShape(draw: () => Float32Array | undefined, text: string): Verdict {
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
  // nothing is nearer than its own: a face unlike the references', but the same letter
  let best = Math.min(own, FAR);
  let at = -1;
  for (let i = 0; i < refs.count; i++) {
    const d = distance(picture, refs, i, best);
    if (d >= best) continue;
    best = d;
    at = i;
  }
  const shape = refs.text[at];
  if (shape === undefined) return own < FAR ? AGREES : UNSURE;
  if (best > NEAR || own < CLEARLY * Math.max(best, FLOOR)) return UNSURE;
  if (claimed && kin(claimed, shape)) return UNSURE;
  const box = pictureBox(picture);
  if (DASH.test(shape) && box.width < 2.5 * box.height) return UNSURE;
  if (DOT.test(shape) && Math.abs(box.width - box.height) > 0.2 * box.height) return UNSURE;
  // two square dots fill their box as two bars do
  if (/^[=≡:÷]$/.test(shape) && (shape === ":") !== box.width < 0.8 * box.height) return UNSURE;
  const other = APART * Math.max(best, FLOOR);
  let named = shape;
  let nearest = NEAR;
  for (let i = 0; i < refs.count; i++) {
    const d = distance(picture, refs, i, NEAR);
    if (d >= NEAR) continue;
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
  /** What it is read as. */
  text: string;
  /** How often the page draws it. */
  uses: number;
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
}

export const noGlyphs = (): GlyphTally => ({ agree: 0, unsure: 0, unchecked: 0, differ: [] });

/** What the page knows of its fonts. */
export interface GlyphSource {
  outline(font: string, drawn: string): ArrayLike<number> | undefined;
  fontName(font: string): string;
}

/** The shapes of a document's glyphs: each outline is drawn once, each of its texts asked once. */
export class GlyphShapes {
  #pictures = new Map<string, Float32Array | undefined>();
  #verdicts = new Map<string, Verdict>();

  /** What a glyph's shape says of its text. */
  verdict(e: GlyphEvidence, from: GlyphSource): Verdict {
    const key = `${e.font}\n${e.drawn}`;
    const asked = `${key}\n${e.text}`;
    let verdict = this.#verdicts.get(asked);
    if (!verdict) {
      if (IN_PIECES.test(from.fontName(e.font))) verdict = UNCHECKED;
      else
        verdict = compareShape(() => {
          if (!this.#pictures.has(key))
            this.#pictures.set(key, glyphPicture(from.outline(e.font, e.drawn)));
          return this.#pictures.get(key);
        }, e.text);
      this.#verdicts.set(asked, verdict);
    }
    return verdict;
  }

  /** Looks at a page's distinct glyphs. */
  check(evidence: Iterable<GlyphEvidence>, from: GlyphSource): GlyphTally {
    const tally = noGlyphs();
    for (const e of evidence) {
      const v = this.verdict(e, from);
      if (v.kind === "agrees") tally.agree += e.uses;
      else if (v.kind === "unsure") tally.unsure += e.uses;
      else if (v.kind === "unchecked") tally.unchecked += e.uses;
      else addDifference(tally, { ...e, font: from.fontName(e.font), shape: v.shape });
    }
    return tally;
  }
}

function addDifference(tally: GlyphTally, { font, text, shape, uses }: GlyphDifference) {
  const same = tally.differ.find((d) => d.font === font && d.text === text && d.shape === shape);
  if (same) same.uses += uses;
  else tally.differ.push({ font, text, shape, uses });
}

/** The most differences a report lists. */
const REPORT_MAX = 200;

/** Adds a page's glyphs to the document's. */
export function addTally(all: GlyphTally, page: GlyphTally) {
  all.agree += page.agree;
  all.unsure += page.unsure;
  all.unchecked += page.unchecked;
  for (const d of page.differ) if (all.differ.length < REPORT_MAX) addDifference(all, d);
}
