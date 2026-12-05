// W-142 (WP-L2): the bidi reordering pdf.js applies to each text chunk, on units instead of
// characters. pdf.js joins a chunk's glyph strings and reverses the right-to-left runs character
// by character, so a glyph that stands for two letters (a lam-alef or lam-meem ligature, mapped
// to "لا" in reading order) comes out with its letters swapped ("ال"). Run on the glyphs as units,
// the same reordering keeps each glyph's letters in their order.
//
// This is a port of pdf.js's src/core/bidi.js (Apache-2.0, Copyright Mozilla Foundation), kept
// step for step so that, on single characters, it gives exactly what pdf.js gave: the caller
// checks that before it trusts the glyph units.

/** Bidi classes of U+0000–00FF (one letter each, see TYPE below). */
const BASE =
  "bbbbbbbbbsBswBbbbbbbbbbbbbbbBBBswootttoooooececcnnnnnnnnnncooooooLLLLLLLLLLLLLLLLLLLLLLLLLLooooooLLLLLLLLLLLLLLLLLLLLLLLLLLoooobbbbbbBbbbbbbbbbbbbbbbbbbbbbbbbbbcottttooooLooboottnnoLooonLoooooLLLLLLLLLLLLLLLLLLLLLLLoLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLLoLLLLLLLL";
/** Bidi classes of U+0600–06FF. */
const ARABIC =
  "aaaaaaooAttAcAoommmmmmmmmmmAA_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAmmmmmmmmmmmmmmmmmmmmmaaaaaaaaaataaAAAmAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAmmmmmmmaommmmmmAAmmommmmAAnnnnnnnnnnAAAAAA";
const TYPE: Record<string, string> = {
  b: "BN",
  s: "S",
  B: "B",
  w: "WS",
  o: "ON",
  t: "ET",
  e: "ES",
  c: "CS",
  n: "EN",
  L: "L",
  a: "AN",
  A: "AL",
  m: "NSM",
  _: "",
};

function typeOf(code: number): string {
  if (code <= 0xff) return TYPE[BASE[code] as string] as string;
  if (code >= 0x0590 && code <= 0x05f4) return "R";
  if (code >= 0x0600 && code <= 0x06ff) return TYPE[ARABIC[code & 0xff] as string] as string;
  if (
    (code >= 0x0700 && code <= 0x08ac) ||
    (code >= 0xfb50 && code <= 0xfdff) ||
    (code >= 0xfe70 && code <= 0xfeff)
  )
    return "AL";
  return "L";
}

const isOdd = (i: number) => (i & 1) !== 0;
const isEven = (i: number) => (i & 1) === 0;

function findUnequal(arr: string[], start: number, value: string): number {
  let j = start;
  for (; j < arr.length; ++j) if (arr[j] !== value) return j;
  return j;
}

function reverseValues<T>(arr: T[], start: number, end: number): void {
  for (let i = start, j = end - 1; i < j; ++i, --j) {
    const t = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = t;
  }
}

/**
 * pdf.js's bidi on `units` (each a character or a glyph's string; a unit's class is its first
 * UTF-16 code unit's). Returns the units in logical order and whether the text reads left to
 * right. With one UTF-16 code unit per unit it is pdf.js's own result.
 */
export function bidiUnits(input: string[]): { units: string[]; ltr: boolean } {
  const n = input.length;
  if (n === 0) return { units: [], ltr: true };
  const chars = [...input];
  const types: string[] = new Array(n);
  let numBidi = 0;
  for (let i = 0; i < n; ++i) {
    const t = typeOf((input[i] as string).charCodeAt(0));
    if (t === "R" || t === "AL" || t === "AN") numBidi++;
    types[i] = t;
  }
  if (numBidi === 0) return { units: chars, ltr: true };
  // pdf.js measures the share on characters; a glyph unit counts its characters.
  const length = input.reduce((s, u) => s + u.length, 0);
  let startLevel: number;
  let ltr: boolean;
  const bidiChars = input.reduce(
    (s, u, i) => s + (/^(R|AL|AN)$/.test(types[i] as string) ? u.length : 0),
    0,
  );
  if (bidiChars / length < 0.3 && length > 4) {
    ltr = true;
    startLevel = 0;
  } else {
    ltr = false;
    startLevel = 1;
  }
  const levels: number[] = new Array(n).fill(startLevel);
  const e = isOdd(startLevel) ? "R" : "L";
  const sor = e;
  const eor = sor;
  let lastType = sor;
  for (let i = 0; i < n; ++i) {
    if (types[i] === "NSM") types[i] = lastType;
    else lastType = types[i] as string;
  }
  lastType = sor;
  for (let i = 0; i < n; ++i) {
    const t = types[i];
    if (t === "EN") types[i] = lastType === "AL" ? "AN" : "EN";
    else if (t === "R" || t === "L" || t === "AL") lastType = t;
  }
  for (let i = 0; i < n; ++i) if (types[i] === "AL") types[i] = "R";
  for (let i = 1; i < n - 1; ++i) {
    if (types[i] === "ES" && types[i - 1] === "EN" && types[i + 1] === "EN") types[i] = "EN";
    if (
      types[i] === "CS" &&
      (types[i - 1] === "EN" || types[i - 1] === "AN") &&
      types[i + 1] === types[i - 1]
    )
      types[i] = types[i - 1] as string;
  }
  for (let i = 0; i < n; ++i) {
    if (types[i] !== "EN") continue;
    for (let j = i - 1; j >= 0; --j) {
      if (types[j] !== "ET") break;
      types[j] = "EN";
    }
    for (let j = i + 1; j < n; ++j) {
      if (types[j] !== "ET") break;
      types[j] = "EN";
    }
  }
  for (let i = 0; i < n; ++i) {
    const t = types[i];
    if (t === "WS" || t === "ES" || t === "ET" || t === "CS") types[i] = "ON";
  }
  lastType = sor;
  for (let i = 0; i < n; ++i) {
    const t = types[i];
    if (t === "EN") types[i] = lastType === "L" ? "L" : "EN";
    else if (t === "R" || t === "L") lastType = t;
  }
  for (let i = 0; i < n; ++i) {
    if (types[i] !== "ON") continue;
    const end = findUnequal(types, i + 1, "ON");
    let before = sor;
    for (let j = i - 1; j >= 0; j--) {
      const tt = types[j];
      if (tt === "L") {
        before = "L";
        break;
      }
      if (tt === "R" || tt === "EN" || tt === "AN") {
        before = "R";
        break;
      }
    }
    let after = eor;
    for (let j = end; j < n; j++) {
      const tt = types[j];
      if (tt === "L") {
        after = "L";
        break;
      }
      if (tt === "R" || tt === "EN" || tt === "AN") {
        after = "R";
        break;
      }
    }
    if (before === after) types.fill(before, i, end);
    i = end - 1;
  }
  for (let i = 0; i < n; ++i) if (types[i] === "ON") types[i] = e;
  for (let i = 0; i < n; ++i) {
    const t = types[i];
    const level = levels[i] as number;
    if (isEven(level)) {
      if (t === "R") levels[i] = level + 1;
      else if (t === "AN" || t === "EN") levels[i] = level + 2;
    } else if (t === "L" || t === "AN" || t === "EN") levels[i] = level + 1;
  }
  let highest = -1;
  let lowestOdd = 99;
  for (const level of levels) {
    if (highest < level) highest = level;
    if (lowestOdd > level && isOdd(level)) lowestOdd = level;
  }
  for (let level = highest; level >= lowestOdd; --level) {
    let start = -1;
    for (let i = 0; i < n; ++i) {
      if ((levels[i] as number) < level) {
        if (start >= 0) {
          reverseValues(chars, start, i);
          start = -1;
        }
      } else if (start < 0) start = i;
    }
    if (start >= 0) reverseValues(chars, start, n);
  }
  return { units: chars.map((c) => (c === "<" || c === ">" ? "" : c)), ltr };
}

/** pdf.js's bidi on a string, character by character. */
export function bidiString(text: string): string {
  return bidiUnits(text.split("")).units.join("");
}
