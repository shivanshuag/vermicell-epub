// W-1743: what a glyph with no text of its own shows, read from its outline. Some programs write
// a subset with no `cmap`, `GSUB` or glyph names, and leave the glyphs that stand for several
// characters ("ੈਂ" in one glyph, a hamza with its vowel) out of the ToUnicode map as well. Such a
// glyph is drawn from the same contours as the glyphs that are mapped, so when every contour of
// it is one of theirs, it is read as their characters. Only the font's bytes are read.

/** W-1743: how far apart two outlines may lie and be one shape: mean distance, of their size. */
const SAME_OUTLINE = 0.03;
/** W-1743: the same for the one vowel over a hamza or shadda, where only a vowel can stand. */
const LIKE_OUTLINE = 0.05;
/** W-1743: a mark can be drawn smaller in a glyph that holds several (two thirds is usual). */
const SAME_SIZE = 1.6;
/** W-1743: how much more it can shrink one way than the other. */
const SAME_SCALE = 1.15;
/** W-1743: points an outline is compared at. */
const SAMPLES = 48;
/** W-1743: glyphs of a subset that are looked at; a story's font has under a hundred. */
const MAX_GLYPHS = 2000;

const FATHA = "َ";
const DAMMA = "ُ";
const KASRA = "ِ";
const SHADDA = "ّ";
const HAMZA_ABOVE = "ٔ";
const HAMZA_BELOW = "ٕ";
const SHORT_VOWEL = new RegExp(`[${FATHA}${DAMMA}${KASRA}]`, "u");
const ARABIC_MARKS = /^[ً-ٰٕ]+$/u;
const ARABIC = /[؀-ۿﭐ-﷿ﹰ-ﻼ]/u;
/** The Indic scripts whose glyphs are read: a letter with its signs, or signs alone. */
const INDIC = /^[ऀ-෿]+$/u;
const LETTER = /\p{Lo}/u;
/** Signs written after a syllable's vowel sign: the nasals and the Gurmukhi addak. */
const LAST_SIGN = /[ऀ-ःঁ-ঃਁ-ਃੰੱઁ-ઃଁ-ଃ]/u;
/** Two strokes of a sign that are another sign (Gurmukhi "ੁ" twice is "ੂ"). */
const DOUBLED: Array<[RegExp, string]> = [[/ੁੁ/u, "ੂ"]];

interface Contour {
  /** Points at even steps along the outline, from the box's corner. */
  points: Array<[number, number]>;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The outlines of a TrueType font's simple glyphs; undefined for a composite one. */
function outlines(bytes: Uint8Array): Array<Contour[] | undefined> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tables = new Map<string, { at: number; length: number }>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const r = 12 + 16 * i;
    const tag = String.fromCharCode(...bytes.subarray(r, r + 4));
    tables.set(tag, { at: v.getUint32(r + 8), length: v.getUint32(r + 12) });
  }
  const glyf = tables.get("glyf");
  const loca = tables.get("loca");
  const head = tables.get("head");
  if (!glyf || !loca || !head) return [];
  const long = v.getInt16(head.at + 50) !== 0;
  const count = loca.length / (long ? 4 : 2) - 1;
  if (count > MAX_GLYPHS) return [];
  const start = (g: number) =>
    long ? v.getUint32(loca.at + 4 * g) : 2 * v.getUint16(loca.at + 2 * g);
  const out: Array<Contour[] | undefined> = [];
  for (let g = 0; g < count; g++) {
    out.push(start(g + 1) > start(g) ? contoursAt(v, glyf.at + start(g)) : []);
  }
  return out;
}

function contoursAt(v: DataView, at: number): Contour[] | undefined {
  const n = v.getInt16(at);
  if (n < 0) return undefined;
  const ends: number[] = [];
  let p = at + 10;
  for (let i = 0; i < n; i++, p += 2) ends.push(v.getUint16(p));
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
    return flags.slice(0, total).map((f) => {
      if (f & short) at += f & same ? v.getUint8(p++) : -v.getUint8(p++);
      else if (!(f & same)) {
        at += v.getInt16(p);
        p += 2;
      }
      return at;
    });
  };
  const xs = axis(2, 16);
  const ys = axis(4, 32);
  return ends
    .map((end, i) => {
      const from = i ? (ends[i - 1] as number) + 1 : 0;
      return contour(xs.slice(from, end + 1), ys.slice(from, end + 1));
    })
    .filter((c) => c !== undefined);
}

function contour(xs: number[], ys: number[]): Contour | undefined {
  if (xs.length < 3) return undefined;
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  const width = Math.max(...xs) - x;
  const height = Math.max(...ys) - y;
  if (!width || !height) return undefined;
  const point = (i: number): [number, number] => [
    (xs[i % xs.length] as number) - x,
    (ys[i % ys.length] as number) - y,
  ];
  const lengths = xs.map((_, i) => {
    const [a, b] = [point(i), point(i + 1)];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  });
  const step = lengths.reduce((s, l) => s + l, 0) / SAMPLES;
  const points: Array<[number, number]> = [];
  let i = 0;
  let before = 0;
  for (let k = 0; k < SAMPLES; k++) {
    while (i < xs.length - 1 && before + (lengths[i] as number) < k * step) {
      before += lengths[i] as number;
      i++;
    }
    const share = lengths[i] ? (k * step - before) / (lengths[i] as number) : 0;
    const [a, b] = [point(i), point(i + 1)];
    points.push([a[0] + share * (b[0] - a[0]), a[1] + share * (b[1] - a[1])]);
  }
  return { points, x, y, width, height };
}

/** Whether two contours are one shape, whatever place and (within `SAME_SIZE`) size they have. */
function sameShape(a: Contour, b: Contour, within = SAME_OUTLINE): boolean {
  const wide = a.width / b.width;
  const high = a.height / b.height;
  const near = (r: number, limit: number) => r < limit && r > 1 / limit;
  if (!near(wide, SAME_SIZE) || !near(high, SAME_SIZE) || !near(wide / high, SAME_SCALE))
    return false;
  const limit = within * Math.max(a.width, a.height) * SAMPLES;
  for (let turn = 0; turn < SAMPLES; turn++) {
    let sum = 0;
    for (let i = 0; i < SAMPLES && sum <= limit; i++) {
      const p = a.points[i] as [number, number];
      const q = b.points[(i + turn) % SAMPLES] as [number, number];
      sum += Math.hypot(p[0] - q[0] * wide, p[1] - q[1] * high);
    }
    if (sum <= limit) return true;
  }
  return false;
}

/** Contours that show `text`: a mapped glyph, or what is left of one without its letter. */
interface Reference {
  text: string;
  contours: Contour[];
}

/** Takes `reference` out of `rest`, all its contours in the places they have to each other. */
function take(rest: Contour[], reference: Contour[], within = SAME_OUTLINE): Contour[] | undefined {
  const [first, ...others] = reference as [Contour, ...Contour[]];
  for (const c of rest) {
    if (!sameShape(c, first, within)) continue;
    const slack = SAME_OUTLINE * 2 * Math.max(...reference.map((r) => Math.max(r.width, r.height)));
    const taken = [c];
    const [wide, high] = [c.width / first.width, c.height / first.height];
    const fits = others.every((o) => {
      const found = rest.find(
        (r) =>
          !taken.includes(r) &&
          Math.abs(r.x - c.x - wide * (o.x - first.x)) <= slack &&
          Math.abs(r.y - c.y - high * (o.y - first.y)) <= slack &&
          sameShape(r, o, within),
      );
      if (found) taken.push(found);
      return found !== undefined;
    });
    if (fits) return rest.filter((r) => !taken.includes(r));
  }
  return undefined;
}

const middle = (contours: Contour[]) => {
  const low = Math.min(...contours.map((c) => c.y));
  const high = Math.max(...contours.map((c) => c.y + c.height));
  return (low + high) / 2;
};

interface Part {
  text: string;
  y: number;
}

interface Read {
  known: Part[];
  /** Contours that are no reference's. */
  unknown: Contour[];
}

/**
 * The parts a glyph's contours are made of. Undefined when two references of one shape disagree
 * (a fatha and a kasra, one stroke, do not count: they are told apart by their place).
 */
function parts(contours: Contour[], references: Reference[]): Read | undefined {
  let rest = contours;
  const known: Part[] = [];
  for (let i = 0; i < references.length && rest.length; ) {
    const r = references[i] as Reference;
    const left = take(rest, r.contours);
    if (!left) {
      i++;
      continue;
    }
    const used = rest.filter((c) => !left.includes(c));
    const other = references.find(
      (o) =>
        o.text !== r.text &&
        o.contours.length === r.contours.length &&
        take(used, o.contours) !== undefined,
    );
    if (other && !(isStroke(r.text) && isStroke(other.text))) return undefined;
    known.push({ text: r.text, y: middle(used) });
    rest = left;
  }
  if (known.length === 1 && rest.length && /[\u0651\u0654]/u.test(known[0]?.text ?? "")) {
    const vowels = references.filter(
      (r) => ARABIC_MARKS.test(r.text) && take(rest, r.contours, LIKE_OUTLINE)?.length === 0,
    );
    const [vowel] = vowels;
    if (vowel && vowels.every((r) => r.text === vowel.text)) {
      known.push({ text: vowel.text, y: middle(rest) });
      rest = [];
    }
  }
  return { known, unknown: rest };
}

const isStroke = (text: string) => /^[ًٍَِ]$/u.test(text);

/** Arabic marks in one glyph: a hamza or shadda with the vowel over or under it. */
function arabicMarks(known: Part[]): string | undefined {
  const seat = known.filter((p) => p.text === HAMZA_ABOVE || p.text === SHADDA);
  const vowels = known.filter((p) => !seat.includes(p));
  if (seat.length !== 1 || vowels.length > 2) return undefined;
  const [{ text, y }] = seat as [Part];
  let vowel = "";
  if (vowels.length) {
    const strokes = vowels.every((v) => isStroke(v.text));
    if (!strokes && (vowels.length > 1 || !ARABIC_MARKS.test(vowels[0]?.text ?? ""))) return;
    const above = vowels.every((v) => v.y > y);
    if (strokes && !above && !vowels.every((v) => v.y < y)) return undefined;
    // Two strokes, or the one glyph that is mapped to two, are the vowel with an "n".
    const two = vowels.length === 2 || /[ًٍ]/u.test(vowels[0]?.text ?? "");
    if (!strokes) vowel = vowels[0]?.text ?? "";
    else if (above) vowel = two ? "ً" : FATHA;
    else vowel = two ? "ٍ" : KASRA;
  }
  return (text === HAMZA_ABOVE && y < 0 ? HAMZA_BELOW : text) + vowel;
}

/** An Indic letter with its signs, or signs alone, in the order they are written. */
function indicCluster(known: Part[]): string | undefined {
  const letters = known.filter((p) => LETTER.test(p.text));
  if (letters.length > 1) return undefined;
  const signs = known.filter((p) => !letters.includes(p));
  if (!signs.every((p) => /^\p{M}$/u.test(p.text))) return undefined;
  signs.sort((a, b) => Number(LAST_SIGN.test(a.text)) - Number(LAST_SIGN.test(b.text)));
  let text = [...letters, ...signs].map((p) => p.text).join("");
  for (const [pair, one] of DOUBLED) text = text.replace(pair, one);
  // The same sign twice, or two vowel signs, is no spelling.
  const marks = [...text].filter((c) => /\p{M}/u.test(c));
  const vowels = marks.filter((c) => !LAST_SIGN.test(c) && !/[़়਼઼଼]/u.test(c));
  return new Set(marks).size === marks.length && vowels.length <= 1 ? text : undefined;
}

/**
 * W-1743: glyph id → text, for the glyphs the PDF maps to nothing and whose outline is made of
 * mapped glyphs' outlines. `mapped` is what the PDF maps a glyph to.
 *
 * Arabic: only marks are read, as a font can draw one letter body for several letters. A hamza
 * is what "أ" has more than "ا", or the mark that stands under the line with a vowel. The mark
 * that is neither it nor a vowel and stands in one glyph with two or more different vowels is
 * the shadda, the only other one written with them.
 */
export function outlineReadings(
  bytes: Uint8Array,
  mapped: (glyph: number) => string | undefined,
): Map<number, string> {
  const out = new Map<number, string>();
  let glyphs: Array<Contour[] | undefined>;
  try {
    glyphs = outlines(bytes);
  } catch {
    return out;
  }
  const texts = glyphs.map((_, g) => mapped(g)?.normalize("NFKC") ?? "");
  const references: Reference[] = [];
  const add = (text: string, contours: Contour[] | undefined) => {
    if (contours?.length) references.push({ text, contours });
  };
  const alefs: Contour[][] = [];
  glyphs.forEach((contours, g) => {
    const text = texts[g] as string;
    if (text === "ا" && contours?.length) alefs.push(contours);
    if (ARABIC.test(text) ? ARABIC_MARKS.test(text) : INDIC.test(text)) add(text, contours);
  });
  for (const [g, contours] of glyphs.entries()) {
    if (texts[g] !== "أ" || !contours) continue;
    for (const alef of alefs) add(HAMZA_ABOVE, take(contours, alef));
  }
  // Most contours first: a letter before a sign that is a part of it.
  references.sort((a, b) => b.contours.length - a.contours.length);
  const readAll = () => {
    const found = new Map<number, Read>();
    for (const [g, contours] of glyphs.entries()) {
      // Glyph 0 is the box drawn for a missing character.
      if (!g || /[^\0\ufffd]/u.test(texts[g] as string)) continue;
      const read = contours?.length ? parts(contours, references) : undefined;
      if (read) found.set(g, read);
    }
    return found;
  };
  let found = readAll();
  if (!references.some((r) => r.text === HAMZA_ABOVE)) {
    const low = [...found.values()].find(
      (g) =>
        g.unknown.length === 1 && middle(g.unknown) < 0 && g.known.some((p) => isStroke(p.text)),
    );
    if (low) {
      add(HAMZA_ABOVE, low.unknown);
      found = readAll();
    }
  }
  const shadda = unnamedMark([...found.values()], references);
  for (const [g, { known, unknown }] of found) {
    if (unknown.length === 1 && shadda && sameShape(unknown[0] as Contour, shadda))
      known.push({ text: SHADDA, y: middle(unknown) });
    else if (unknown.length) continue;
    const text = known.some((p) => ARABIC.test(p.text)) ? arabicMarks(known) : indicCluster(known);
    if (text) out.set(g, text);
  }
  return out;
}

/** The contour that is the shadda, where the font maps none (see `outlineReadings`). */
function unnamedMark(glyphs: Read[], references: Reference[]): Contour | undefined {
  // Without a hamza to compare, the mark could be that.
  if (!references.some((r) => r.text === HAMZA_ABOVE)) return undefined;
  if (references.some((r) => r.text.includes(SHADDA))) return undefined;
  const odd = glyphs.filter(
    (g) => g.unknown.length === 1 && g.known.some((p) => SHORT_VOWEL.test(p.text)),
  );
  const [first] = odd[0]?.unknown ?? [];
  if (!first || !odd.every((g) => sameShape(g.unknown[0] as Contour, first))) return undefined;
  const vowels = new Set(
    odd.map((g) => {
      const vowel = g.known.find((p) => SHORT_VOWEL.test(p.text)) as Part;
      if (vowel.text === DAMMA) return DAMMA;
      return `${g.known.length}${vowel.y > middle(g.unknown) ? FATHA : KASRA}`;
    }),
  );
  return vowels.size >= 2 ? first : undefined;
}
