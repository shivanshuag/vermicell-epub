// W-2290: the letters of a formula font whose text layer names each glyph after its formula's first
// letter. A word processor writes a formula as one piece and gives every glyph of the piece the
// text of the piece's first letter, most often twice ("𝐿𝐿" for each glyph of "L = 2πr"). What a
// glyph is, is read from three things that do not depend on each other: its shape, the letter
// named (right for the first glyph of each piece), and its number in the font, since such files
// keep the numbers of the whole font, where digits and alphabets stand in order.

import { distance, pictureBox, references } from "./glyph-pictures.ts";

/** A letter, once or repeated: the first letter of a formula, given to each of its glyphs. */
const FIRST_LETTER = /^(\p{Script=Latin}|\p{Script=Greek}|[\u{1D400}-\u{1D7FF}ℎ])\1*$/u;
const MATHS_LETTER = /^[\u{1D400}-\u{1D7FF}ℎ]$/u;

/** The letter a glyph's text gives as its formula's first, or undefined. */
const firstLetter = (text: string) => (FIRST_LETTER.test(text) ? [...text][0] : undefined);

/** One glyph given one letter twice or more, which no ligature is ("ff", "ll" are). */
export const givenTwice = (text: string) =>
  FIRST_LETTER.test(text) && [...text].length > 1 && !/^[A-Za-z]+$/.test(text);

/** Whether a glyph was given one digit twice or more: left so beside digits that were read, it would
 * pass for more digits of their number. */
export const digitTwice = (text: string) => givenTwice(text) && /^\p{Nd}+$/u.test(text);

/** Characters no shape tells apart at any size, or that mean the same in a formula. */
const TWINS = [
  "AΑ",
  "BΒ",
  "EΕ",
  "HΗ",
  "IΙl|∣ı1",
  "KΚ",
  "MΜ",
  "NΝ",
  "OΟ",
  "PΡ",
  "TΤ",
  "XΧ",
  "YΥ",
  "ZΖ",
  "oο",
  "-‐‑–−—⎯―‒",
  "·⋅∙.•●",
  "µμ",
  "∆Δ△",
  "Σ∑",
  "Π∏",
  "ΩΩ",
  "/⁄∕",
  "*∗",
  "ϕφ",
  ",‚",
  "~∼˜",
  "ˆ^",
  "∶:",
  "\\∖",
  "ƒf",
  "'’′",
  "<‹〈⟨≺",
  ">›〉⟩≻",
];
const twin = (a: string, b: string) =>
  a === b || TWINS.some((group) => group.includes(a) && group.includes(b));

/** Of these the shape alone does not say which one is meant. */
const BARS = "-‐‑–−—⎯―‒";
const UNSETTLED = ["1lıI|∣Ι", "oο0OΟ", BARS];
const unsettled = (c: string) => UNSETTLED.find((group) => group.includes(c));

/** Letters some faces draw much like one of another alphabet: a maths italic has a round "v" that
 * others give their upsilon. */
const DOUBLES = [
  "vνυ",
  "uυ",
  "xχ×",
  "wω",
  "aα",
  "kκ",
  "pρ",
  "nη",
  "yγ",
  "iι",
  "tτ",
  "Bβß",
  "ϵεє∈",
  "oσ",
];
const doubles = (a: string, b: string) =>
  a !== b && DOUBLES.some((group) => group.includes(a) && group.includes(b));

/** Letters whose capital is the small one drawn larger: only the size tells them apart. */
const ONE_SHAPE = /^[ckopsuvwxz]$/i;
const caseOf = (a: string, b: string) => ONE_SHAPE.test(a) && a.toLowerCase() === b.toLowerCase();

/** Money signs and barred letters by the letter they are drawn over. */
const BARRED: Record<string, string> = {
  ...{ "₽": "P", "₣": "F", "£": "E", "€": "C", "₤": "L", "₦": "N", "¥": "Y", "₩": "W" },
  ...{ Ð: "D", Đ: "D", Ħ: "H", Ł: "L", Ŀ: "L", Ŧ: "T", ħ: "h", ℏ: "h", ł: "l", đ: "d" },
};
/** Whether a character is a letter with a mark or bar added, or a digit raised or lowered: the
 * plain one, when nearer, is not in doubt for it. */
const formOf = (c: string, of: string) =>
  c !== of && (BARRED[c] === of || c.normalize("NFKD")[0] === of);

/** The character a formula means by one drawn like it. */
const MEANT: Record<string, string> = {
  "‚": ",",
  µ: "μ",
  ƒ: "f",
  "△": "Δ",
  "∆": "Δ",
  Ω: "Ω",
  "∣": "|",
  "*": "∗",
  "∶": ":",
  "’": "′",
  "'": "′",
};
/** Accents are drawn over a letter by themselves, and read by their place. */
const ACCENT = /^[\p{M}\p{Sk}ˆ˜ˉˇ˘˙~∼]$/u;

const GREEK_AS_LATIN: Record<string, string> = Object.fromEntries(
  [..."ΑΒΕΗΙΚΜΝΟΡΤΥΧΖο"].map((c, i) => [c, "ABEHIKMNOPTYXZo"[i] as string]),
);

interface Box {
  width: number;
  height: number;
  low: number;
}
/** Under this a letter reaches below the line (em). */
const TAIL = -0.1;
/** Over this a letter is as tall as a capital or a digit (em). */
const TALL = 0.58;

/** Whether a letter's box is a letter's of that kind: a tail or none, tall or small. */
function fits(c: string, box: Box): boolean {
  if (!/^[\p{L}\p{Nd}]$/u.test(c)) return true;
  const tail = box.low < TAIL;
  const tall = box.height + box.low > TALL;
  if (/^[fQJ]$/.test(c)) return tall;
  if (tail !== /^[gjpqyβγζημξρςφχψ]$/u.test(c)) return false;
  return /^[tj]$/.test(c) || tall === /^[\p{Lu}\p{Nd}bdhiklβδζθλξ]$/u.test(c);
}

/** The orders fonts number their glyphs in. */
const ORDERS = [
  "0123456789",
  "ABCDEFGHIJKLMNOPQRSTUVWXYZ",
  "abcdefghijklmnopqrstuvwxyz",
  "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡ\0ΣΤΥΦΧΨΩ",
  "αβγδεζηθικλμνξοπρςστυφχψω",
];
const placeOf = (c: string): [order: number, at: number] | undefined => {
  const order = ORDERS.findIndex((o) => o.includes(c));
  return order < 0 ? undefined : [order, (ORDERS[order] as string).indexOf(c)];
};
/** How far apart two glyphs' numbers may lie for the letters between them to be counted. */
const REACH = 8;
/** The same where both lie on one side of the letter. */
const PAST = 5;
/** W-2400: how many other small letters must agree on the numbering of a row. */
const IN_ROW = 3;

type Style = "plain" | "bold" | "italic" | "boldItalic";
const STYLES: Style[] = ["bold", "italic", "boldItalic"];

/** The style of a letter of the mathematical alphabets (those read as plain letters). */
function styleOf(c: string): Style | undefined {
  if (c === "ℎ") return "italic";
  const at = c.codePointAt(0) as number;
  if (at < 0x1d400) return "plain";
  if (at < 0x1d6a4) return STYLES[Math.floor((at - 0x1d400) / 52)];
  if (at >= 0x1d6a8 && at < 0x1d7ca) return STYLES[Math.floor((at - 0x1d6a8) / 58)];
  return at >= 0x1d7ce && at < 0x1d7d8 ? "bold" : undefined;
}

/** A letter or digit in a style of the mathematical alphabets. */
export function styled(c: string, style: Style): string {
  const s = STYLES.indexOf(style);
  if (s < 0) return c;
  const at = c.charCodeAt(0);
  const latin = /^[A-Z]$/.test(c) ? at - 65 : /^[a-z]$/.test(c) ? at - 71 : -1;
  if (latin >= 0)
    return c === "h" && style === "italic" ? "ℎ" : String.fromCodePoint(0x1d400 + 52 * s + latin);
  if (/^[0-9]$/.test(c)) return style.startsWith("bold") ? String.fromCodePoint(0x1d79e + at) : c;
  const greek = /^[Α-Ω]$/u.test(c) ? at - 0x391 : /^[α-ω]$/u.test(c) ? at - 0x3b1 + 26 : -1;
  return greek >= 0 ? String.fromCodePoint(0x1d6a8 + 58 * s + greek) : c;
}

/** A digit, bold where its number's first one is. */
const digit = (c: string, first?: string) =>
  first && /^\d$/.test(plain(first)) ? styled(c, styleOf(first) ?? "plain") : c;

const plain = (c: string) => (MATHS_LETTER.test(c) && c !== "𝜖" ? c.normalize("NFKC") : c);

/** Each character's nearest reference to a picture. */
type Near = Array<[text: string, far: number]>;
const LOOKED_AT = 90;

function nearest(picture: Float32Array): Near {
  const refs = references();
  const all = new Map<string, number>();
  for (let i = 0; i < refs.count; i++) {
    const c = refs.text[i] as string;
    if (/\p{Script=Cyrillic}/u.test(c)) continue;
    const cap = all.get(c) ?? LOOKED_AT;
    const d = distance(picture, refs, i, cap);
    if (d < cap) all.set(c, d);
  }
  return [...all].sort((a, b) => a[1] - b[1]);
}

/** A shape this near a character's is taken for it, if no other's is `APART` times as near. */
const NEAR = 30;
const APART = 1.6;
/** One this near, if no other's is even `FAR_APART` times as near. */
const NEARLY = 40;
/** Or if that other is one of another alphabet drawn much like it. */
const FAR_APART = 2;
/** A shape this near the letter its text names is that letter: two witnesses. */
const NAMED = 50;
/** No other letter is this many times as near, or this many for one drawn much like it. */
const NAMED_APART = 1.2;
const NAMED_FAR_APART = 1.5;

interface Seen {
  near: Near;
  box: Box;
}

/** The character a shape is alone, or undefined. `letter` is the one the file names: where the
 * two are letters easily taken for each other, neither is certain. */
function certain({ near, box }: Seen, letter?: string): string | undefined {
  const [first] = near;
  if (!first) return undefined;
  const [c, far] = first;
  const least = Math.max(far, 1);
  // a comma hangs under the line, where no apostrophe or quote stands
  const hangs = twin(c, ",") && box.low < TAIL && box.height + box.low < 0.25;
  const alone = near.every(([o, d]) => {
    if (twin(o, c) || caseOf(o, c) || formOf(o, c)) return true;
    if (hangs && /^[’'′›”"]$/.test(o)) return true;
    return d >= (far > NEAR || doubles(o, c) ? FAR_APART : APART) * least;
  });
  if (far > NEARLY || !alone) return undefined;
  const meant = MEANT[c] ?? GREEK_AS_LATIN[c] ?? c;
  if (letter && doubles(meant, letter)) return undefined;
  if (fits(meant, box)) return meant;
  const cased = meant === meant.toLowerCase() ? meant.toUpperCase() : meant.toLowerCase();
  return caseOf(meant, cased) && fits(cased, box) ? cased : undefined;
}

/** Whether a glyph has the shape of the letter it was given. */
function isNamed(letter: string, { near, box }: Seen): boolean {
  if (!fits(letter, box)) return false;
  const base = (c: string) => c.normalize("NFD")[0] as string;
  const own = (c: string) => twin(c, letter) || caseOf(c, letter) || caseOf(base(c), letter);
  const mine = near.find(([c]) => own(c) || base(c) === letter)?.[1];
  if (mine === undefined || mine > NAMED) return false;
  return near.every(([c, d]) => {
    if (own(c) || base(c) === letter) return true;
    return d >= (doubles(base(c), letter) ? NAMED_FAR_APART : NAMED_APART) * mine;
  });
}

interface Anchor {
  letter: string;
  style?: Style;
}

/** One distinct glyph of a page. */
export interface MaskedGlyph {
  glyph: object;
  /** Its number in the font. */
  code: number;
  /** The text the file gives it, and what the readers before made of it. */
  given: string;
  text: string;
  picture: Float32Array | undefined;
}

/** The glyphs of one font, by number, as far as the pages so far have shown them. */
export class MaskedFont {
  #seen = new Map<number, Seen | undefined>();
  /** Letters read for certain; null where two were. */
  #anchors = new Map<number, Anchor | null>();

  #look(g: MaskedGlyph): Seen | undefined {
    if (!this.#seen.has(g.code))
      this.#seen.set(
        g.code,
        g.picture ? { near: nearest(g.picture), box: pictureBox(g.picture) } : undefined,
      );
    return this.#seen.get(g.code);
  }

  #learn(code: number, letter: string, style?: Style) {
    const known = this.#anchors.get(code);
    if (known === null) return;
    if (!known) this.#anchors.set(code, { letter, ...(style ? { style } : {}) });
    else if (known.letter !== letter) this.#anchors.set(code, null);
    else if (style) known.style ??= style;
  }

  /** Learns a page's certain letters. */
  learn(glyphs: readonly MaskedGlyph[]) {
    for (const g of glyphs) {
      const seen = this.#look(g);
      if (!seen) continue;
      const first = firstLetter(g.given);
      const letter = first && plain(first);
      const named = letter !== undefined && !unsettled(letter) && isNamed(letter, seen);
      const shape = certain(seen, letter);
      if (named && placeOf(letter)) this.#learn(g.code, letter, styleOf(first as string));
      else if (shape === "0" && settle(shape, seen)) this.#learn(g.code, "0");
      else if (shape && !unsettled(shape) && placeOf(shape)) this.#learn(g.code, shape);
    }
    for (const g of glyphs) {
      const seen = this.#look(g);
      if (seen && !this.#anchors.has(g.code) && this.#isOne(g.code, seen)) this.#learn(g.code, "1");
    }
    // W-2304: a letter its shape and the count agree on is certain too, and others count from it
    const agreed = glyphs.flatMap((g) => {
      const seen = this.#look(g);
      const at = seen && !this.#anchors.has(g.code) ? this.#past(g.code, seen) : undefined;
      return at ? [[g.code, at] as const] : [];
    });
    for (const [code, { letter, style }] of agreed) this.#learn(code, letter, style);
  }

  /** The certain letters nearest to a number, on one side of it. */
  #beside(code: number, side: 1 | -1, reach: number): Array<[number, Anchor]> {
    const out: Array<[number, Anchor]> = [];
    for (let k = 1; k <= reach && out.length < 2; k++) {
      const a = this.#anchors.get(code + side * k);
      if (a) out.push([code + side * k, a]);
    }
    return out;
  }

  /** The letter at a number, counted from two certain ones near it. */
  #count(code: number, a?: [number, Anchor], b?: [number, Anchor]): Anchor | undefined {
    const p = a && placeOf(a[1].letter);
    const q = b && placeOf(b[1].letter);
    if (!p || !q || p[0] !== q[0] || q[1] - p[1] !== b[0] - a[0]) return undefined;
    const letter = (ORDERS[p[0]] as string)[p[1] + code - a[0]];
    const style = a[1].style ?? b[1].style;
    return letter ? { letter, ...(style ? { style } : {}) } : undefined;
  }

  /** The letter that stands at a number, counted from the certain ones near it. */
  #counted(code: number, seen: Seen): Anchor | undefined {
    const [below] = this.#beside(code, -1, REACH);
    const [above] = this.#beside(code, 1, REACH);
    return this.#count(code, below, above) ?? this.#past(code, seen);
  }

  /** The same past the last certain letter, where the font may go on with others: the shape has to
   * agree (two witnesses, as for the letter named). */
  #past(code: number, seen: Seen): Anchor | undefined {
    const [c, far] = seen.near[0] ?? ["", LOOKED_AT];
    const clear = seen.near.every(
      ([o, d]) => twin(o, c) || caseOf(o, c) || formOf(o, c) || d >= NAMED_APART * far,
    );
    if (far > NAMED || !clear) return undefined;
    for (const side of [-1, 1] as const) {
      const two = this.#beside(code, side, REACH);
      const past = two.every(([k]) => (k - code) * side <= PAST)
        ? this.#count(code, two[0], two[1])
        : undefined;
      if (past && (twin(past.letter, c) || caseOf(past.letter, c)) && fits(past.letter, seen.box))
        return past;
    }
    return undefined;
  }

  /** Whether a glyph drawn as "1", "l" or "I" is the digit: its number in the font is the one
   * just before "2" or just after "0". */
  #isOne(code: number, { near, box }: Seen): boolean {
    const [c, far] = near[0] ?? ["", LOOKED_AT];
    if (far > NEARLY || !twin(c, "1") || !fits("1", box)) return false;
    return (
      this.#anchors.get(code + 1)?.letter === "2" || this.#anchors.get(code - 1)?.letter === "0"
    );
  }

  /** W-2400: a missing small letter in a numbered row of a masked formula font. */
  readMissingLetter(g: MaskedGlyph): string | undefined {
    if (g.given !== "\uFFFD" || g.text !== g.given || !g.picture) return undefined;
    const seen = this.#look(g);
    if (!seen) return undefined;
    const row = ORDERS[2] as string;
    let first: number | undefined;
    let style: Style | undefined;
    let count = 0;
    let low = Infinity;
    let high = -Infinity;
    for (const [code, a] of this.#anchors) {
      if (!a || code === g.code || !row.includes(a.letter)) continue;
      const start = code - row.indexOf(a.letter);
      first ??= start;
      style ??= a.style;
      if (start !== first || (a.style && a.style !== style)) return undefined;
      count++;
      low = Math.min(low, code);
      high = Math.max(high, code);
    }
    if (count < IN_ROW || first === undefined || !style) return undefined;
    const letter = row[g.code - first];
    if (!letter || !fits(letter, seen.box)) return undefined;
    const nearest = seen.near[0]?.[1];
    const own = seen.near.find(([c]) => c === letter)?.[1];
    if (nearest === undefined || own === undefined || own > NAMED_APART * Math.max(1, nearest))
      return undefined;
    const known = this.#anchors.get(g.code);
    if (known === null || (known && known.letter !== letter)) return undefined;
    const past = known ? 0 : Math.max(low - g.code, g.code - high);
    if (past > PAST || (past > 0 && seen.near.find(([c]) => row.includes(c))?.[0] !== letter))
      return undefined;
    return styled(letter, style);
  }

  /** What a glyph is, or undefined where nothing says so for certain. */
  read(g: MaskedGlyph): string | undefined {
    const seen = this.#look(g);
    if (!seen) return undefined;
    const first = firstLetter(g.given);
    const letter = first === undefined ? undefined : plain(first);
    const like = (c: string): Style => styleOf(first ?? c) ?? "italic";
    const shape = certain(seen, letter);
    const at = this.#anchors.get(g.code) ?? this.#counted(g.code, seen);
    if (at) {
      if (shape && !twin(shape, at.letter) && !caseOf(shape, at.letter)) return undefined;
      if (at.letter === letter) return first;
      if (/\d/.test(at.letter)) return digit(at.letter, first);
      return styled(at.letter, at.style ?? like(at.letter));
    }
    if (letter && !unsettled(letter) && isNamed(letter, seen)) return first;
    if (this.#isOne(g.code, seen)) return digit("1", first);
    if (!shape || ACCENT.test(shape)) return undefined;
    const settled = settle(shape, seen);
    if (!settled) return undefined;
    if (letter && twin(settled, letter) && !unsettled(settled)) return first;
    if (/^\d$/.test(settled)) return digit(settled, first);
    return /^\p{L}$/u.test(settled) ? styled(settled, like(settled)) : settled;
  }
}

/** A certain shape's character where several are drawn alike, or undefined. */
function settle(shape: string, { box }: Seen): string | undefined {
  const group = unsettled(shape);
  if (group === BARS)
    // a minus is long and stands at the height of the signs; a short bar may be a hyphen
    return box.width >= 0.5 && box.low > 0.15 && box.low < 0.35 ? "−" : undefined;
  if (shape === "|" && box.low < TAIL && box.height > 0.85) return "|";
  if (shape === "0") return fits("0", box) && box.width <= 0.74 * box.height ? "0" : undefined;
  if (group) return undefined;
  if (twin(shape, ".")) return box.low < 0.05 ? "." : box.low > 0.12 ? "⋅" : undefined;
  if (shape === "Σ" || shape === "∑") return box.low < TAIL ? "∑" : "Σ";
  if (shape === "Π" || shape === "∏") return box.low < TAIL ? "∏" : "Π";
  return shape;
}

/** What a glyph is, given another glyph of the same outline in another font was read as `read`, or
 * undefined. A face may draw "l" as its "I" or "O" as its "0": of those, only a number's digit and
 * the letter named are taken. */
export function readElsewhere(read: string, given: string): string | undefined {
  const c = plain(read);
  const first = firstLetter(given);
  const letter = first === undefined ? "" : plain(first);
  if (c === letter) return first;
  const isDigit = /^\d$/.test(c);
  if (unsettled(c) && c !== "o" && !(isDigit && /^\d$/.test(letter))) return undefined;
  return isDigit ? digit(c, first) : read;
}

/** Whether a glyph's text is a first letter that may not be its own. */
const isMasked = (g: MaskedGlyph) =>
  givenTwice(g.given) || MATHS_LETTER.test(g.given) || (g.text === "￼" && !!firstLetter(g.given));

/** What the masked glyphs of a page's font are, and those that keep their text unsettled. */
export function readMaskedMaths(
  font: MaskedFont,
  glyphs: readonly MaskedGlyph[],
): { read: Map<MaskedGlyph, string>; open: MaskedGlyph[] } {
  font.learn(glyphs);
  const read = new Map<MaskedGlyph, string>();
  const open: MaskedGlyph[] = [];
  for (const g of glyphs) {
    if (!isMasked(g)) continue;
    const text = font.read(g);
    if (text !== undefined) read.set(g, text);
    else open.push(g);
  }
  return { read, open };
}
