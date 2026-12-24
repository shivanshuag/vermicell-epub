// W-1740: a page's glyphs read from their fonts' own tables. The extractor gives what each
// font's `cmap` and `GSUB` read a glyph as (`extract/font-tables.ts`); here a reading is set
// against the text pdf.js gave the glyph, and kept only where that text is wrong. Indic scripts
// are drawn in another order than they are written ("ি" stands left of its letter, a reph right
// of it), so text made of their readings is put back in writing order.

import { REPH_MARK } from "../extract/font-tables.ts";
import type { NamedGlyph } from "./glyph-units.ts";
import { TAIL } from "./legacy-hindi.ts";

/**
 * W-1740: stands before each drawn glyph's reading in an item, until the item is in order. A
 * noncharacter: a control code can be a glyph of the PDF (W-721 reads U+0003 as a space).
 */
export const DRAWN = "\uffff";

/** The scripts whose signs are drawn out of writing order or in parts (Thai and Lao "ำ"). */
const INDIC = /[ऀ-ൿ\u0e00-\u0eff]/u;
/**
 * Letters, signs and digits of the scripts the tables are read for (W-1740). Bengali is not one
 * of them: the one book it was tried on still had wrong words and tables.
 */
export const SHAPED_SCRIPT = /[֐-ࣿऀ-ॿ\u0a00-ൿ฀-๿יִ-﷿ﹰ-ﻼ]/u;
const ARABIC_FORM = /[יִ-﷿ﹰ-ﻼ]/gu;
/** Arabic-script letters whose joined forms one glyph can draw: any of them is right for it. */
const SAME_SHAPE: Array<[RegExp, string]> = [
  [/[ىيیے]/gu, "ي"],
  [/[كک]/gu, "ك"],
  [/[هھہە]/gu, "ه"],
];
const DOTLESS = /[\u066e\u066f\u06a1\u06ba]/u;
/** Arabic vowel marks, which are drawn in one glyph with a hamza. */
const VOWELS = /[\u064b-\u0652]/gu;
const RTL_MARKS = /^[\u0591-\u05c7\u0610-\u061a\u064b-\u065f\u0670]+$/u;
/** Hebrew and Arabic script, presentation forms included. */
const RTL = /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/u;
const RTL_LETTER = /[\u0590-\u08ff]/u;
const ZERO = /^[٠۰०০੦૦୦௦౦೦൦๐]$/u;

const DIGIT = /^[0-9]$/;
const PRIVATE = /^\p{Co}+$/u;
/** What pdf.js gives a glyph the PDF maps to nothing or to a space. */
const UNREADABLE = /^[\s\p{Cc}\ufffd]*$/u;

/** A reading in base letters: presentation forms to the letters they are forms of. */
const base = (text: string) =>
  text.replace(ARABIC_FORM, (c) => c.normalize("NFKC").trim()).normalize("NFC");

/** The same, letters that share a shape taken as one, for telling whether two texts agree. */
function shape(text: string): string {
  let out = base(text).replace(/[\s​-‏ـ]/gu, "");
  for (const [family, one] of SAME_SHAPE) out = out.replace(family, one);
  return out;
}

/** The value of a script's own decimal digit, or undefined. */
function digitValue(c: string): number | undefined {
  if (!/^\p{Nd}$/u.test(c)) return undefined;
  const code = c.codePointAt(0) as number;
  for (let k = 0; k < 10; k++) if (ZERO.test(String.fromCodePoint(code - k))) return k;
  return undefined;
}

/**
 * W-1740: what a glyph reads as when the font's own tables say so and pdf.js's `text` does not,
 * or undefined to leave it. A digit mapped to an ASCII digit stays one, of the glyph's value.
 * Several readings settle nothing unless they are one text; one of them being `text` says it is
 * right.
 */
export function tableReading(text: string, readings: string[] | undefined): string | undefined {
  if (!readings?.length) return undefined;
  const mine = shape(text);
  // A private code the font also gives a letter says nothing against the letter.
  const known = readings.filter((r) => !PRIVATE.test(r));
  const texts = new Set(known.map((r) => shape(r)));
  if (texts.has(mine) || texts.size !== 1) return undefined;
  const reading = base(known[0] as string);
  // Numbers: a digit mapped to another digit, or to nothing, in a font of a shaped script.
  if (DIGIT.test(reading) && (DIGIT.test(text) || UNREADABLE.test(text))) return reading;
  if (!reading || !SHAPED_SCRIPT.test(reading)) return undefined;
  // Fonts that draw a letter's dots as glyphs of their own read its body as a dotless letter.
  if (DOTLESS.test(reading) || (reading.endsWith("ى") && text === reading.slice(0, -1)))
    return undefined;
  // A vowel mark mapped to a space is one its word is read without, as it is mostly written.
  if (/^\s*$/.test(text) && RTL_MARKS.test(reading)) return undefined;
  // A letter drawn in two glyphs ("أ" as an alef and a hamza) can be mapped whole to either.
  if (RTL_LETTER.test(text)) {
    const parts = text.normalize("NFD");
    const drawn = reading.normalize("NFD");
    const seat = drawn.replace(VOWELS, "") || drawn;
    if ([...seat].every((c) => parts.includes(c))) return undefined;
  }
  // Arabic decimal and thousands signs are drawn for a point and a comma, which read as well.
  if (/^[.,]$/.test(text) && /^[\u066b\u066c\u060c]$/u.test(reading)) return undefined;
  if (DIGIT.test(text)) {
    const value = digitValue(reading);
    if (value !== undefined) return value === Number(text) ? undefined : String(value);
  }
  return reading;
}

/**
 * W-1740: the page's glyphs with those whose `readings` (by font and character code) differ from
 * pdf.js's text named by them. In a font with one wrong Indic glyph every Indic glyph is named:
 * its text is in drawing order throughout.
 */
export function nameByTables(
  glyphs: NamedGlyph[],
  readings: (font: string) => ((code: number) => string[] | undefined) | undefined,
): NamedGlyph[] {
  const wrong = new Set<string>();
  const fonts = new Map<string, ReturnType<typeof readings>>();
  // A page draws a few dozen different glyphs thousands of times: each is judged once.
  const judged = new Map<string, Judged>();
  const read = glyphs.map((g) => {
    if (g.code === undefined) return undefined;
    const key = `${g.code} ${g.font} ${g.text}`;
    let j = judged.get(key);
    if (!j) {
      if (!fonts.has(g.font)) fonts.set(g.font, readings(g.font));
      j = judge(g.text, fonts.get(g.font)?.(g.code));
      if (j.named !== undefined) wrong.add(g.font);
      judged.set(key, j);
    }
    return { judged: j, named: j.named };
  });
  if (!wrong.size) return glyphs;
  // A letter drawn in two glyphs and mapped whole to one of them: the mark of a "أ" goes to the
  // glyph beside it that holds the alef (the one drawn next, as right-to-left text is drawn from
  // the left); and a blank glyph beside a letter the tables don't know is part of that letter.
  read.forEach((r, i) => {
    if (!r || (!r.judged.mark && !r.judged.blank)) return;
    const g = glyphs[i] as NamedGlyph;
    const beside = [i + 1, i - 1].filter((k) => glyphs[k]?.font === g.font);
    const { mark } = r.judged;
    if (mark) {
      const letter = g.text.normalize("NFD")[0] as string;
      const holder = beside
        .map((k) => ({ glyph: read[k], text: read[k]?.named ?? glyphs[k]?.text ?? "" }))
        .find((h) => h.glyph && h.text.endsWith(letter));
      if (!holder?.glyph) {
        r.named = g.text;
        return;
      }
      holder.glyph.named = (holder.text + mark).normalize("NFC");
      r.named = "";
    } else if (
      beside.some(
        (k) =>
          !read[k]?.judged.readings?.length &&
          shape(glyphs[k]?.text ?? "") === shape(r.named as string),
      )
    )
      r.named = undefined;
  });
  // A mark mapped with one its letter draws ("ָּ" beside a "תּ" mapped to "ת"): once the letter is
  // read with that mark, it is not read twice. Marks are drawn just before their letter.
  read.forEach((r, i) => {
    if (!r?.judged.extra) return;
    const g = glyphs[i] as NamedGlyph;
    let k = i + 1;
    while (glyphs[k]?.font === g.font && /^\p{M}+$/u.test(glyphs[k]?.text ?? "")) k++;
    if (glyphs[k]?.font !== g.font) return;
    const held = (read[k]?.named ?? "").normalize("NFD");
    const kept = [...g.text].filter((c) => !(r.judged.extra?.includes(c) && held.includes(c)));
    if (kept.length < [...g.text].length) r.named = kept.join("");
  });
  return glyphs.map((g, i) => {
    const r = read[i];
    if (!r || !wrong.has(g.font)) return g;
    const one = r.named ?? r.judged.otherwise;
    if (one === undefined) return g;
    return { ...g, named: INDIC.test(one) ? DRAWN + one : one };
  });
}

/**
 * W-1740: the new names of glyph objects. pdf.js draws every "ا" of a run with one object, and
 * only the one beside a hamza is an "أ": an object read in two ways keeps the text it has.
 */
export function agreedNames(
  before: NamedGlyph[],
  after: NamedGlyph[],
  objects: ReadonlyMap<number, object> | undefined,
): Map<object, string> {
  const names = new Map<object, string | undefined>();
  objects?.forEach((object, i) => {
    const g = after[i];
    const name = g === before[i] ? undefined : g?.named;
    if (!names.has(object)) names.set(object, name);
    else if (names.get(object) !== name) names.set(object, undefined);
  });
  return new Map([...names].filter((n): n is [object, string] => n[1] !== undefined));
}

/** What the tables say of one glyph with the text the PDF gives it. */
interface Judged {
  readings?: string[];
  /** The text to put in place of the PDF's. */
  named?: string;
  /** What it is named in a font that has a wrong glyph, when `named` is not set. */
  otherwise?: string;
  /** The mark it draws, when the PDF's text is that mark with the letter under it. */
  mark?: string;
  /** The marks of the PDF's text that the glyph itself does not draw. */
  extra?: string;
  /** A right-to-left letter the PDF has as a space. */
  blank: boolean;
}

function judge(text: string, readings: string[] | undefined): Judged {
  const named = tableReading(text, readings);
  const out: Judged = {
    readings,
    named,
    otherwise: INDIC.test(text) ? settled(text, readings) : plainReading(text, readings),
    blank: false,
  };
  const first = readings?.[0];
  if (first === undefined || !RTL.test(first)) return out;
  const mark = base(first);
  const parts = text.normalize("NFD");
  if (readings?.length === 1 && RTL_MARKS.test(text) && RTL_MARKS.test(mark))
    out.extra = [...text].filter((c) => !mark.includes(c)).join("");
  const seat = mark.replace(VOWELS, "");
  if (readings?.length === 1 && /^\p{M}+$/u.test(seat) && parts === (parts[0] ?? "") + seat)
    out.mark = mark;
  else out.blank = named !== undefined && text.trim() === "";
  return out;
}

/**
 * W-1740: a point, digit or Latin letter of a font whose map is wrong for its own script: the
 * same map can take a colon for a "0".
 */
function plainReading(text: string, readings: string[] | undefined): string | undefined {
  if (readings?.length !== 1 || !/^[!-~]$/.test(text)) return undefined;
  const reading = readings[0] as string;
  // A bracket is mapped by the side it is drawn on in right-to-left text; its glyph says neither.
  return /^[!-~]$/.test(reading) && !/[()<>[\]{}]/.test(reading) && reading !== text
    ? reading
    : undefined;
}

/** The reading that agrees with pdf.js's text (it may mark a reph), or that text. */
const settled = (text: string, readings: string[] | undefined): string =>
  readings?.find((r) => shape(r).replace(REPH_MARK, "") === shape(text)) ?? text;

/** Vowel signs drawn left of the letters they are written after, with a mark one form draws. */
const PRE_BASE = /^[िিেৈਿિେெ-ைെ-ൈ][ँंঁংઁં]?$/u;
const VIRAMAS = "्্੍્୍்్್്";
const ENDS_JOINING = new RegExp(`[${VIRAMAS}]$`, "u");
const STARTS_JOINING = new RegExp(`^[${VIRAMAS}]\\p{Lo}`, "u");
const NUKTA = /^[़়਼઼଼]/u;
/** What stands between two syllables: a point, a space, a digit. */
const OUTSIDE = new RegExp(`([^\\p{L}\\p{M}\\p{Cf}${REPH_MARK}${TAIL}]+)`, "u");
const ON_LETTER = /^[ँंु-ृेै॒॑]*$/u;
const STEM_OF: Record<string, string> = { "ो": "े", "ौ": "ै" };
const VEDIC_ACCENT = /^[॒॑]$/u;
const STARTS_LETTER = /^\p{Lo}/u;

/** Whether an item holds glyphs read from their font's tables and still in drawing order. */
export const inDrawingOrder = (text: string): boolean => text.includes(DRAWN);

/**
 * W-1740: Indic text in drawing order put in writing order. `text` holds the readings of the
 * drawn glyphs, each after a mark; a vowel sign drawn left of its syllable goes after the
 * syllable's letters, joining with a part drawn right of them ("ে…া" is "ো"), a reph goes
 * before them, and a letter drawn below goes before the vowel signs.
 */
export function writingOrder(text: string): string {
  const units = text
    .split(DRAWN)
    .flatMap((u, i) => (i ? u.split(new RegExp(`(${REPH_MARK}\\p{Lo}[${VIRAMAS}])`, "u")) : [u]))
    // A point or a space drawn after a glyph, with another font, ends the syllable.
    .flatMap((u) => u.split(OUTSIDE))
    .filter((u) => u !== "");
  // W-1912: a sign drawn over the end of a word can come after the space that follows it.
  for (let i = 2; i < units.length; i++) {
    const before = units.slice(Math.max(0, i - 6), i - 1).join("");
    const [space, sign] = units.slice(i - 1, i + 1) as [string, string];
    if (space !== " " || !SITS_ON_DEVANAGARI.test(sign) || !/[\u0915-\u0939]\p{M}*$/u.test(before))
      continue;
    units[i - 1] = sign;
    units[i] = space;
  }
  for (let i = 1; i < units.length; i++) {
    const [before, unit] = units.slice(i - 1, i + 1) as [string, string];
    // W-1912: a dot drawn over the hook of a sign that waits for its letter goes with it.
    if (before === "ि" && /^[ँं]$/u.test(unit)) {
      units.splice(i - 1, 2, before + unit);
      continue;
    }
    // A Vedic accent is written after all of its syllable, once.
    if (!VEDIC_ACCENT.test(unit)) continue;
    let end = i + 1;
    while (VEDIC_ACCENT.test(units[end] ?? "")) end++;
    const next = units[end];
    const accents = new Set(units.slice(i, end));
    const goesOn =
      next !== undefined &&
      !OUTSIDE.test(next) &&
      (/[ि्]$/u.test(before) || /^[\p{M}\ufdd0\ufdd1]/u.test(next) || next.startsWith(REPH_MARK));
    units.splice(i, end - i + (goesOn ? 1 : 0), ...(goesOn ? [next] : []), ...accents);
    if (!goesOn) i += accents.size - 1;
  }
  let out = "";
  // Where the syllable being written starts, where its letters end, and the sign it waits for.
  let start = 0;
  let letters = 0;
  let sign = "";
  const settle = () => {
    if (!sign) return;
    out = `${out.slice(0, letters)}${sign}${out.slice(letters)}`;
    sign = "";
  };
  for (const u of units) {
    if (u === TAIL) {
      // W-1912: the right half of a letter whose left half is one of its own.
      const whole = out
        .slice(0, letters)
        .replace(/(त्त|त्र|[वपउभ])(?=़?(?:्र?)?$)/u, (left) => HALVED[left] ?? left);
      out = whole + out.slice(letters);
      letters = whole.length;
      continue;
    }
    if (u.startsWith(REPH_MARK)) {
      const reph = u.slice(1);
      // W-1912: "ई" is drawn as "इ" with the hook of a reph.
      if (out.slice(start, letters) === "इ" && reph === "र्") {
        out = `${out.slice(0, start)}ई${out.slice(letters)}`;
        continue;
      }
      out = `${out.slice(0, start)}${reph}${out.slice(start)}`;
      letters += reph.length;
      continue;
    }
    if (PRE_BASE.test(u)) {
      // W-1912: two of them around a half letter: the stem of the second makes it whole.
      if (sign && letters === out.length && ENDS_JOINING.test(out)) {
        out = out.slice(0, -1);
        letters--;
      }
      settle();
      // W-1912: after a half letter it belongs to that letter's syllable.
      if (letters < out.length || !ENDS_JOINING.test(out)) start = out.length;
      sign = u;
      letters = out.length;
      continue;
    }
    // W-1912: a stem drawn after a half letter, or after the signs over it, makes it whole ("ख्"
    // and "ा" are "ख", and with the stem of "ो" they are "खे").
    const half = /[ाोौ]/u.test(u[0] ?? "") && /़्?$/u.exec(out.slice(start, letters));
    if (half && ON_LETTER.test(out.slice(letters))) {
      const over = STEM_OF[u[0] as string] ?? "";
      out = `${out.slice(0, letters - half[0].length)}${half[0].slice(1)}${out.slice(letters)}${over}${u.slice(1)}`;
      letters--;
      continue;
    }
    if (STARTS_JOINING.test(u) || NUKTA.test(u) || (u === "्" && letters > start)) {
      out = `${out.slice(0, letters)}${u}${out.slice(letters)}`;
      letters += u.length;
      continue;
    }
    if (STARTS_LETTER.test(u)) {
      // W-1912: a dot drawn over a half letter is written after the letter it joins.
      const dot = ENDS_JOINING.test(out.slice(0, letters))
        ? (/^[ँं]$/u.exec(out.slice(letters))?.[0] ?? "")
        : "";
      if (dot) out = out.slice(0, letters);
      const joined = letters === out.length && ENDS_JOINING.test(out);
      const waiting = sign !== "" && letters === start;
      if (!joined && !waiting) {
        settle();
        start = out.length;
      }
      // A form that holds its own vowel sign ("গু") ends its letters before it.
      const marks = /(?:(?![़়਼઼଼])\p{M})+$/u.exec(u)?.[0] ?? "";
      const own = ENDS_JOINING.test(u) ? "" : marks;
      out += u + dot;
      letters = out.length - own.length - dot.length;
      continue;
    }
    if (/^\p{M}/u.test(u)) {
      out += u;
      continue;
    }
    settle();
    out += u;
    start = letters = out.length;
  }
  settle();
  return compose(out);
}

/** A reph, or Devanagari signs over or under a letter: one beside its letter is not drawn late. */
const SITS_ON_DEVANAGARI = new RegExp(`^(?:${REPH_MARK}र्|[ऀ-ं़ु-ै्]+$)`, "u");
const HALVED: Record<string, string> = {
  व: "क",
  प: "फ",
  उ: "ऊ",
  भ: "झ",
  त्त: "क्त",
  त्र: "क्र",
};
/** W-1912: Devanagari vowels and signs drawn in parts, each pair as the one it is written as. */
const PAIRS: Array<[RegExp, string]> = [
  [/([ँं])([ा-ौ]+)/gu, "$2$1"],
  [/ाे/gu, "ो"],
  [/ाै/gu, "ौ"],
  [/ाॅ/gu, "ॉ"],
  [/अा/gu, "आ"],
  [/अो|आे/gu, "ओ"],
  [/अौ|आै/gu, "औ"],
  [/अॉ|आॅ/gu, "ऑ"],
  [/एे/gu, "ऐ"],
  [/्{2,}/gu, "्"],
  // A stroke typed twice, drawn on itself.
  [/([ेैोौऐऔ])े+/gu, "$1"],
  [/औै/gu, "औ"],
];

/** Signs drawn in parts, as the one character they are written as. */
export const compose = (text: string): string =>
  PAIRS.reduce((t, [parts, one]) => t.replace(parts, one), text.normalize("NFC"))
    .replace(/\u0e4d([\u0e48-\u0e4b]?)\u0e32/gu, "$1\u0e33")
    .replace(/\u0ecd([\u0ec8-\u0ecb]?)\u0eb2/gu, "$1\u0eb3");
