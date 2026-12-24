// S4 Book triage and sources (W-14, W-16 with W-91…W-93). Decides early whether the book is
// worth rebuilding, and whether its outline can be trusted.
//
// TODO(S4): W-15 tagged mode (struct-tree coverage and the two sanity checks).

import {
  BROKEN_MATRA_PER_1K,
  BROKEN_MIN_CHARS,
  GARBLE_MAX_FRACTION,
  LEGACY_CHARS_MAX_FRACTION,
  LEGACY_LATIN_MIN_FRACTION,
  LEGACY_ODD_WORD_MIN_FRACTION,
  LEGACY_PAGE_ODD_MIN_FRACTION,
  MATH_CHAR_PAGE_FRACTION,
  MATH_PAGE_MAX_FRACTION,
  MIN_LETTER_FRACTION,
  MIN_TEXT_CHARS,
  OUTLINE_MIN_ENTRIES,
  OUTLINE_MIN_RESOLVED,
  PICTURED_PAGES_MAX_FRACTION,
  SCAN_PAGE_MAX_FRACTION,
  SLIDE_ASPECT_TOL,
  SLIDE_MAX_WORDS,
  SLIDE_MIN_PAGES,
  SLIDE_MIN_TEXT_SIZE,
  SLIDE_MIN_TITLED,
  SLIDE_TITLE_RATIO,
  VERTICAL_MAX_FRACTION,
  ZERO_WIDTH_LETTERS_PER_1K,
} from "../constants.ts";
import type {
  BookTriage,
  GiveUp,
  Line,
  OutlineEntry,
  PageKind,
  PageTriage,
  PdfMetadata,
} from "../types.ts";

import { sceneImage } from "./parallel-text.ts";

export interface BookTriageInput {
  pages: PageTriage[];
  outline: OutlineEntry[];
  /** A pre-built-lines extractor gave lines without boxes or font names (W-93). */
  missingLineBoxes?: boolean;
  /** The language the PDF declares (/Lang or dc:language), for W-121. */
  language?: string;
}

export function triageBook(input: BookTriageInput): BookTriage {
  const pageKinds: Record<PageKind, number> = {
    text: 0,
    "image-only": 0,
    "scanned-ocr": 0,
    blank: 0,
  };
  for (const p of input.pages) pageKinds[p.kind]++;
  const out: Pick<BookTriage, "pictured"> = {};
  const giveUp = giveUpEarly(input, pageKinds, out);
  return {
    mode: "untagged",
    outlineUsable: outlineUsable(input.outline),
    pageKinds,
    giveUp,
    ...(giveUp ? {} : out),
  };
}

/** W-14: enough entries, and enough of them resolve to a page. */
export function outlineUsable(outline: OutlineEntry[]): boolean {
  const all = flattenOutline(outline);
  if (all.length < OUTLINE_MIN_ENTRIES) return false;
  const resolved = all.filter((e) => e.entry.target !== undefined).length;
  return resolved / all.length >= OUTLINE_MIN_RESOLVED;
}

export function flattenOutline(
  outline: OutlineEntry[],
  depth = 1,
): Array<{ entry: OutlineEntry; depth: number }> {
  return outline.flatMap((entry) => [
    { entry, depth },
    ...flattenOutline(entry.children, depth + 1),
  ]);
}

/**
 * W-340 (WP-P): a scanned page whose nearest text-bearing pages on both sides are born-digital
 * text pages (drawn text) is a picture inserted in a born-digital document (a screenshot, a
 * facsimile), not a sign that the document is a scan. The page indexes of the scans so inserted.
 */
export function insertedScans(pages: PageTriage[]): Set<number> {
  const bearing = pages.filter((p) => p.kind !== "blank");
  const isScan = (p: PageTriage) =>
    (p.kind === "image-only" && !p.drawnText) || p.kind === "scanned-ocr";
  const isDrawn = (p: PageTriage | undefined) => p?.kind === "text" && p.drawnText === true;
  const out = new Set<number>();
  bearing.forEach((p, i) => {
    if (isScan(p) && isDrawn(bearing[i - 1]) && isDrawn(bearing[i + 1])) out.add(p.index);
  });
  return out;
}

/**
 * W-16: the give-up rules that need only page triage, so we fail before the heavy passes.
 * `out.pictured` is set when W-450 keeps some pages as pictures instead of giving up.
 */
function giveUpEarly(
  input: BookTriageInput,
  kinds: Record<PageKind, number>,
  out: Pick<BookTriage, "pictured">,
): GiveUp | undefined {
  if (input.missingLineBoxes) {
    return {
      code: "no-line-boxes",
      rule: "W-93",
      message:
        "The text extractor gave no line positions or fonts, so the layout can't be rebuilt.",
    };
  }

  // W-91: scanned pages, among the pages that carry anything at all.
  // W-91 (changed in round A): a picture page that draws its text (a slide, a plate with its
  // caption in a born-digital book) is no scan; only one with no text or an invisible OCR
  // layer counts.
  const bearing = kinds.text + kinds["image-only"] + kinds["scanned-ocr"];
  const drawnPictures = input.pages.filter((p) => p.kind === "image-only" && p.drawnText).length;
  const scanned =
    kinds["image-only"] + kinds["scanned-ocr"] - drawnPictures - insertedScans(input.pages).size;
  if (bearing > 0 && scanned / bearing > SCAN_PAGE_MAX_FRACTION) {
    return {
      code: "scanned",
      rule: "W-91",
      message:
        kinds["scanned-ocr"] > 0
          ? "Some pages are images with a separate text layer. Converting that text to EPUB could lose words or put them out of order."
          : "This PDF is a scan (pictures of pages), so it reads better as the PDF.",
    };
  }

  if (input.pages.every((p) => p.chars === 0)) {
    return { code: "no-text", rule: "W-91", message: "This PDF has no text to reflow." };
  }

  // W-121 and W-92's garbled text: the text layer itself is wrong.
  const layer = textLayerGiveUp(input.pages, input.language);
  // W-450 (new in WP-V): when the wrong text sits on a minority of the pages and the rest of
  // the book passes both tests, those pages are kept as pictures and the rest converts.
  let rest = input.pages;
  if (layer) {
    const bad = input.pages.filter((p) => pageTextBroken(p, input.language));
    const textPages = input.pages.filter((p) => p.chars > 0).length;
    rest = input.pages.filter((p) => !bad.includes(p));
    if (
      bad.length === 0 ||
      bad.length >= PICTURED_PAGES_MAX_FRACTION * textPages ||
      // W-450 (changed in WP-BK): a book that has shown wrong fonts on some pages gets no
      // allowance for digits on the rest: there, a share of non-letters is more likely the
      // same fonts' debris (a legacy encoding's marks around numbers in a statistics book).
      textLayerGiveUp(rest, input.language, true)
    )
      return layer;
    const pages = [...new Set(bad.map((p) => p.index))].sort((a, b) => a - b);
    out.pictured = { pages, rule: layer.rule ?? "", giveUp: layer };
  } else {
    // W-1740: a page made good by its fonts' tables no longer counts against the book, but a
    // legacy font beside them does against the page.
    const bad = input.pages.filter((p) => (p.reread && legacyBeside(p)) || drawnAsLatin([p]));
    const textPages = input.pages.filter((p) => p.chars > 0).length;
    if (bad.length && bad.length < PICTURED_PAGES_MAX_FRACTION * textPages) {
      const pages = [...new Set(bad.map((p) => p.index))].sort((a, b) => a - b);
      out.pictured = { pages, rule: "W-121", giveUp: brokenText(LEGACY_FONT) };
      rest = input.pages.filter((p) => !bad.includes(p));
    }
  }

  let chars = 0;
  let vertical = 0;
  let mathPages = 0;
  let textPages = 0;
  for (const p of rest) {
    chars += p.chars;
    vertical += p.verticalChars;
    if (p.kind !== "text" || p.chars === 0) continue;
    textPages++;
    if (p.mathChars / p.chars > MATH_CHAR_PAGE_FRACTION) mathPages++;
  }
  // W-92: maths, vertical writing.
  if (textPages > 0 && mathPages / textPages > MATH_PAGE_MAX_FRACTION) {
    return {
      code: "maths",
      rule: "W-92",
      message: "This PDF is heavy with mathematics, which doesn't reflow well.",
    };
  }
  if (vertical / chars > VERTICAL_MAX_FRACTION) {
    return {
      code: "vertical",
      rule: "W-92",
      message: "This PDF uses vertical writing, which isn't supported yet.",
    };
  }
  return undefined;
}

/**
 * W-121, then W-92's garbled text, over a set of pages: the text layer maps glyphs to the wrong
 * letters, or to none. W-121 runs first: a wrong mapping is a more useful reason than "garbled".
 */
export function textLayerGiveUp(
  pages: PageTriage[],
  language?: string,
  allChars = false,
): GiveUp | undefined {
  let chars = 0;
  let letters = 0;
  let garble = 0;
  let numerals = 0;
  let textPages = 0;
  for (const p of pages) {
    if (p.chars > 0) textPages++;
    chars += p.chars;
    letters += p.letters;
    garble += garbleOf(p);
    numerals += p.numerals ?? 0;
  }
  if (chars === 0) return undefined;
  if (drawnAsLatin(pages)) return brokenText(LEGACY_FONT);
  const broken = brokenTextLayer(pages, letters, language);
  if (broken) return broken;
  // W-92 (changed in WP-BK): the letter share is taken over the characters that belong to a
  // script. Digits and dot leaders are the same in every script and in good text alike: a
  // statistics table or a contents page full of them is not a sign of a garbled text layer.
  // `allChars` keeps the share over all characters (W-450's test of the pages left over), and
  // so does a book with too little scripted text to judge by: under W-01's MIN_TEXT_CHARS a
  // page on average (pictures with a page number on each).
  const fewScripted = chars - numerals < MIN_TEXT_CHARS * textPages;
  const scripted = allChars || fewScripted ? chars : chars - numerals;
  if (
    garble / chars > GARBLE_MAX_FRACTION ||
    (scripted > 0 && letters / scripted < MIN_LETTER_FRACTION)
  ) {
    return {
      code: "garbled",
      rule: "W-92",
      message:
        pages.reduce((n, p) => n + p.garble.replacement, 0) / chars > GARBLE_MAX_FRACTION
          ? "The PDF's text layer contains too many replacement characters. Converting it to EPUB would leave words incomplete."
          : "The PDF's fonts don't say which letters they draw, so the text would come out garbled.",
    };
  }
  return undefined;
}

const garbleOf = (p: PageTriage) =>
  p.garble.replacement + p.garble.privateUse + p.garble.control + p.garble.unmapped;

/**
 * W-450 (new in WP-V): the page's own text fails a W-121 signal or W-92's garble share, at the
 * book's limits on the page's own counts (no minimum count: the page is only ever kept as a
 * picture, never dropped). W-92's letter share is no page signal: a page of figures and numbers
 * (a table, an index) has few letters and nothing wrong with them.
 */
export function pageTextBroken(p: PageTriage, language?: string): boolean {
  if (p.chars === 0) return false;
  if (garbleOf(p) / p.chars > GARBLE_MAX_FRACTION) return true;
  if (p.letters && (1000 * (p.zeroWidthLetters ?? 0)) / p.letters > ZERO_WIDTH_LETTERS_PER_1K)
    return true;
  if (drawnAsLatin([p])) return true;
  const s = p.script;
  if (!s) return false;
  if (s.devanagari && (1000 * s.badMatras) / s.devanagari > BROKEN_MATRA_PER_1K) return true;
  if (s.indic && (1000 * (s.badIndicSigns ?? 0)) / s.indic > BROKEN_MATRA_PER_1K) return true;
  // W-1740: a page with letters read from their fonts' tables is in one of these languages,
  // whatever the book declares; a legacy font beside them still gives its letters as Latin ones.
  return (
    (nonLatin(language) && legacyLatin(p, LEGACY_ODD_WORD_MIN_FRACTION)) ||
    (p.reread === true && legacyBeside(p))
  );
}

/** W-121: most of the page's letters are Latin ones, and many of its words legacy-font debris. */
const legacyLatin = (p: PageTriage, minOdd: number): boolean =>
  p.script !== undefined &&
  p.script.latinLetters / Math.max(1, p.letters) > LEGACY_LATIN_MIN_FRACTION &&
  p.script.oddLatinWords / Math.max(1, p.script.latinWords) > minOdd;

/**
 * W-1740: the same on a page with letters read from their fonts' tables. English beside them is
 * as likely as a legacy font, and its addresses and abbreviations are odd words too, so it takes
 * a page of debris.
 */
const legacyBeside = (p: PageTriage): boolean =>
  (p.script?.latinLetters ?? 0) >= BROKEN_MIN_CHARS && legacyLatin(p, LEGACY_PAGE_ODD_MIN_FRACTION);

/**
 * W-1911: a part of the text is in fonts that draw another script at Latin codes by a layout that
 * is not known, whatever language the book declares.
 */
const drawnAsLatin = (pages: PageTriage[]): boolean =>
  pages.reduce((n, p) => n + (p.legacyChars ?? 0), 0) >
  LEGACY_CHARS_MAX_FRACTION * pages.reduce((n, p) => n + p.chars, 0);

/** Languages written in a script other than Latin (W-121). */
const NON_LATIN_LANGS = new Set(
  "hi mr ne sa bn gu pa or ta te kn ml si ar fa ur ps he yi zh ja ko ru uk bg sr mk be el th lo km my ka hy am ti bo dz mn".split(
    " ",
  ),
);

const nonLatin = (language?: string): boolean =>
  NON_LATIN_LANGS.has(language?.toLowerCase().split(/[-_]/)[0] ?? "");

const LEGACY_FONT = "a legacy font draws the letters at Latin code points";
const brokenText = (why: string): GiveUp => ({
  code: "broken-text",
  rule: "W-121",
  message: `The PDF's text layer is broken (${why}), so the text would come out wrong.`,
});

/**
 * W-121 (new in language round): the text layer maps glyphs to the wrong characters, which
 * no amount of layout work can repair:
 * - Devanagari vowel signs or viramas with no consonant before them ("आूँ"), more than
 *   `BROKEN_MATRA_PER_1K` per 1000 Devanagari characters: a font whose map gives vowel-sign
 *   pieces in drawing order; (W-157, WP-L3) the same share of Bengali or Tamil vowel signs
 *   with nothing to sit on, as each script's profile says (`orphanSign`);
 * - in a book that declares a language written in another script, Latin letters make up more
 *   than `LEGACY_LATIN_MIN_FRACTION` of the letters and more than
 *   `LEGACY_ODD_WORD_MIN_FRACTION` of Latin words carry legacy-font debris ("izFkkvksa"): a
 *   legacy font (Kruti Dev) that draws Devanagari at Latin code points;
 * - more than `ZERO_WIDTH_LETTERS_PER_1K` of every 1000 letters come from glyphs with no advance
 *   width: dots and letter parts mapped as whole letters (Typst's Arabic). Real letters always
 *   advance; marks are not letters. ActualText (W-119) is applied before this count.
 * Each signal needs `BROKEN_MIN_CHARS` characters of its script.
 */
export function brokenTextLayer(
  pages: PageTriage[],
  letters: number,
  language?: string,
): GiveUp | undefined {
  const t = {
    devanagari: 0,
    badMatras: 0,
    latinLetters: 0,
    latinWords: 0,
    oddLatinWords: 0,
    indic: 0,
    badIndicSigns: 0,
  };
  let zeroWidth = 0;
  for (const p of pages) {
    zeroWidth += p.zeroWidthLetters ?? 0;
    if (!p.script) continue;
    for (const k of Object.keys(t) as Array<keyof typeof t>) t[k] += p.script[k] ?? 0;
  }
  if (
    t.devanagari >= BROKEN_MIN_CHARS &&
    (1000 * t.badMatras) / t.devanagari > BROKEN_MATRA_PER_1K
  ) {
    // W-121 (changed in WP-L2): most such fonts map a vowel sign twice, not out of order.
    return brokenText("its fonts map Devanagari vowel signs twice or out of order");
  }
  // W-157 (WP-L3): the same test in the other scripts whose profile knows its vowel signs.
  if (t.indic >= BROKEN_MIN_CHARS && (1000 * t.badIndicSigns) / t.indic > BROKEN_MATRA_PER_1K) {
    return brokenText("its fonts give vowel signs out of order or map letters to the wrong signs");
  }
  if (
    nonLatin(language) &&
    t.latinLetters >= BROKEN_MIN_CHARS &&
    t.latinLetters / Math.max(1, letters) > LEGACY_LATIN_MIN_FRACTION &&
    t.oddLatinWords / Math.max(1, t.latinWords) > LEGACY_ODD_WORD_MIN_FRACTION
  ) {
    return brokenText(LEGACY_FONT);
  }
  if (letters >= BROKEN_MIN_CHARS && (1000 * zeroWidth) / letters > ZERO_WIDTH_LETTERS_PER_1K) {
    return brokenText("its fonts map dots and parts of letters as letters of their own");
  }
  return undefined;
}

// --- W-93 slide decks (round A) ----------------------------------------------------------------

/** What W-93's slide-deck test reads off a page. */
export interface SlidePage {
  width: number;
  height: number;
  words: number;
  /** Median text size over the page's characters, and the largest. */
  size: number;
  maxSize: number;
  parallel?: boolean;
}

export function slidePage(page: { width: number; height: number; lines: Line[] }): SlidePage {
  const sizes: number[] = [];
  let words = 0;
  for (const l of page.lines) {
    words += l.text.split(/\s+/).filter(Boolean).length;
    for (const r of l.runs) for (const ch of r.text) if (!/\s/.test(ch)) sizes.push(r.size);
  }
  sizes.sort((a, b) => a - b);
  return {
    width: page.width,
    height: page.height,
    words,
    size: sizes[Math.floor(sizes.length / 2)] ?? 0,
    parallel: !!sceneImage(page),
    maxSize: sizes.at(-1) ?? 0,
  };
}

/** Presentation programs, as they name themselves in the PDF's Producer or Creator. */
const SLIDE_PRODUCER = /powerpoint|keynote|impress|google slides|^google$|beamer/i;
/** Screen shapes: 4:3, 16:10, 16:9. */
const SLIDE_ASPECTS = [4 / 3, 16 / 10, 16 / 9];

const median = (xs: number[]) =>
  xs.length ? ([...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] as number) : 0;

/**
 * W-93 (changed in round A): a slide deck is kept as the PDF. Every page has the same landscape
 * size, few words (median at most SLIDE_MAX_WORDS) in large type (median size at least
 * SLIDE_MIN_TEXT_SIZE of the page's height), and the deck shows it was made for a screen: a
 * screen shape (4:3, 16:10, 16:9) with titles larger than the text on SLIDE_MIN_TITLED of its
 * pages, or a presentation program as its producer. A landscape report has the words of a
 * page; a landscape book has no screen shape or titles, and no presentation program.
 */
export function slideDeck(
  pages: SlidePage[],
  metadata: Pick<PdfMetadata, "producer" | "creator"> = {},
): GiveUp | undefined {
  if (pages.length < SLIDE_MIN_PAGES) return undefined;
  const first = pages[0] as SlidePage;
  const same = pages.every(
    (p) => Math.abs(p.width - first.width) < 1 && Math.abs(p.height - first.height) < 1,
  );
  if (!same || first.width < 1.1 * first.height) return undefined;
  if (median(pages.map((p) => p.words)) > SLIDE_MAX_WORDS) return undefined;
  const texted = pages.filter((p) => p.words > 0 && p.size > 0);
  if (!texted.length) return undefined;
  if (median(texted.map((p) => p.size / p.height)) < SLIDE_MIN_TEXT_SIZE) return undefined;
  const program =
    SLIDE_PRODUCER.test(metadata.producer ?? "") || SLIDE_PRODUCER.test(metadata.creator ?? "");
  const aspect = first.width / first.height;
  const screen = SLIDE_ASPECTS.some((a) => Math.abs(aspect - a) <= SLIDE_ASPECT_TOL);
  const titled =
    texted.filter((p) => p.maxSize > SLIDE_TITLE_RATIO * p.size).length / texted.length >=
    SLIDE_MIN_TITLED;
  if (!program && !(screen && titled)) return undefined;
  // W-1620: large print in two passages beside a scene is common in bilingual books.
  if (pages.filter((p) => p.parallel).length > pages.length / 2) return undefined;
  return {
    code: "slides",
    rule: "W-93",
    message: "This PDF is a slide deck, which reads better as the slides themselves.",
  };
}
