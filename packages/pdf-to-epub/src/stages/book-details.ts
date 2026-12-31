// The book's details checked against its own first pages (W-1990 to W-1992). A PDF's title and
// author fields are often left over from the program or the typesetter's job; the first pages
// say what the book is called and who wrote it.

import { FRONT_MATTER_PAGES, SAME_SIZE_TOL } from "../constants.ts";
import type { Block, Identifier, Line, PdfMetadata } from "../types.ts";
import { titleFromPages } from "./s16-title.ts";
import { inlineText } from "./s18-inlines.ts";

type LinePage = { lines: Line[] };

const MOJIBAKE = /[ÂÃ][\u0080-¿]|â[\u0080-¿]{2}/;

/**
 * W-1990: a details field as it was meant: numeric and basic character references read, UTF-8
 * that was stored as Latin-1 read back, object marks gone, and a value stored twice in a row
 * (the same title in two languages' slots) once.
 */
export function repairField(text: string | undefined): string | undefined {
  if (text === undefined) return undefined;
  let t = text
    // A letter as a PDF escapes it, escaped twice: "(In\\352s)".
    .replace(/^\((.*\\[0-3][0-7]{2}.*)\)$/, "$1")
    .replace(/\\([23][0-7]{2})/g, (_, o) => String.fromCharCode(Number.parseInt(o, 8)))
    // A reference whose "&" was escaped twice and lost, and whose ";" parted the name.
    .replace(/(?:&amp;|amp)#x([0-9a-f]{4,6});(?:\s(?=\p{Ll}))?/giu, (m, h) => {
      return fromCode(Number.parseInt(h, 16)) ?? m;
    })
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, h) => fromCode(Number.parseInt(h, 16)) ?? m)
    .replace(/&#(\d{1,7});/g, (m, d) => fromCode(Number(d)) ?? m)
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, n) => ENTITIES[n] as string);
  if (MOJIBAKE.test(t) && ![...t].some((c) => c > "\u00ff")) {
    try {
      t = new TextDecoder("utf-8", { fatal: true }).decode(
        Uint8Array.from(t, (c) => c.charCodeAt(0)),
      );
    } catch {
      // Not UTF-8 after all: kept as it is.
    }
  }
  t = t.replace(/[￼­​﻿]/g, "").replace(/\s+/g, " ").trim();
  return once(t) || undefined;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const fromCode = (n: number) =>
  n >= 32 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : undefined;

/** "A titleA title" → "A title"; a short value ("Bora Bora") is left alone. */
function once(t: string): string {
  const half = t.slice(0, Math.floor(t.length / 2)).trimEnd();
  const rest = t.slice(half.length).trimStart();
  return half === rest && half.split(" ").length >= 3 ? half : t;
}

/** Letters only, lower case, without accents. */
const letters = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[łŁ]/g, "l")
    .replace(/[øØ]/g, "o")
    .replace(/ı/g, "i")
    .replace(/[^\p{L}]+/gu, "")
    .toLowerCase();

/** What the first pages print, for the checks below. */
export interface Printed {
  /** Every letter in order: an affiliation mark or a line end cuts no word here. */
  run: string;
  /** The words as printed, without accents. */
  words: Set<string>;
  /** The first letters of the words that start with a capital, in order. */
  initials: string;
  /** A paper with a DOI of its own or a thesis: its pages always name its authors. */
  authored: boolean;
  /** The lines after the first pages. */
  later: () => string[];
}

export function printedOn(pages: LinePage[], doi?: string): Printed {
  const front = pages.slice(0, FRONT_MATTER_PAGES);
  // Mostly scans (a library's notice, then pictures of pages): what they say isn't known.
  const readable = 2 * front.filter((p) => p.lines.length > 0).length >= front.length;
  const text = readable ? front.flatMap((p) => p.lines.map((l) => l.text)).join(" ") : "";
  return {
    run: letters(text),
    words: new Set(plain(text).match(/\p{L}+/gu) ?? []),
    initials: (text.match(/(?<!\p{L})\p{Lu}(?=\p{Ll})/gu) ?? []).join(""),
    authored: doi !== undefined || THESIS.test(text),
    later: () => pages.slice(FRONT_MATTER_PAGES).flatMap((p) => p.lines.map((l) => l.text)),
  };
}

const THESIS =
  /(?<!\p{L})(thesis|dissertation|thèse|these de doctorat|tesis|tese|tesi|proefschrift|doktorarbeit)(?!\p{L})/iu;

/** Without accents: an author field often leaves them out. */
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "");

/** Fewer letters than this on the first pages (a scanned cover, plates) prove nothing. */
const PROOF_LETTERS = 200;

/** Scripts written without spaces, whose words the check below can't tell apart. */
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}]/u;

/** A typesetter's or a layout program's name for the job: "ABC-123 1..9", "cover.cdr:Layout 1". */
const JOB_NAME =
  /\s\d+\.\.\d+$|\.(cdr|fm|qx[dpb]|p65|pmd|pm6|ai|eps|psd|dvi|ps|sla|pub|pptx?|xlsx?|html?)(\s*:.*)?$|(^|:)\s*Layout \d+$/i;

/** A heading of a part of the document, or of its kind, never its title. */
const PART_LABEL =
  /^(references?|bibliography|contents|table of contents|abstract|(executive )?summary|(foreword|preface)( .{1,40})?|keywords?|introduction|acknowledge?ments|supporting information|supplementary (information|material)s?|(original|research|review)( research)?( article| paper)?|recommendations?|comments?|conclusions?|results|methods|discussion|sommaire|table des mati[eè]res|r[ée]sum[ée]|r[ée]f[ée]rences|inhalt(sverzeichnis)?|zusammenfassung|literatur(verzeichnis)?|[ií]ndice|contenido|resumen|resumo|refer[eê]ncias|referencias|sum[aá]rio|artigos?( de revis[aã]o| original)?|art[ií]culo( original| de revisi[oó]n)?|indice|sommario|riferimenti|abstrakt|open access)\s*[:.]?$/iu;

/** Who published it: "University of the Coast, Department of Boats", "Harbour Press". */
const IMPRINT =
  /^(the )?(alma mater\b|universi\p{L}+ (of|de|di|du|degli|della|do|da|zu|van)|dipartimento di|department of|faculty of|facult[ée] de|facultad de|faculdade de)\b|^(\S+ ){1,2}(press|publishers|publishing|verlag|editore|[ée]ditions)$/iu;

/** W-1990: the name of a job or of a part of the document is no title. */
export const isJobName = (title: string) => JOB_NAME.test(title) || PART_LABEL.test(title.trim());

/** Whether `t` is written in the script most of the first pages are in, Latin or another. */
function sameScript(t: string, printed: Printed): boolean {
  const latin = (s: string) => 2 * (s.match(/\p{Script=Latin}/gu)?.length ?? 0) >= s.length;
  return latin(letters(t)) === latin(printed.run);
}

/**
 * W-1990: whether the PDF's title is one the first pages print: at least half of its words. A
 * title of a script without spaces, or first pages without text, give no proof against it.
 */
export function isPrintedTitle(title: string, printed: Printed, found = ""): boolean {
  if (printed.run.length < PROOF_LETTERS || UNSPACED.test(title)) return true;
  if (!sameScript(title, printed)) return true;
  if (printed.run.includes(letters(title))) return true;
  // The page's own is a part of it, or no more than a word or two: it says less.
  if (found && (letters(title).includes(letters(found)) || !/(\p{L}{3,}.*){3}/u.test(found)))
    return true;
  const words = (title.match(/[\p{L}\p{M}]+/gu) ?? []).map(letters).filter((w) => w.length >= 3);
  if (!words.length) return true;
  return 2 * words.filter((w) => printed.run.includes(w)).length >= words.length;
}

const TITLE_MIN_RATIO = 1.05;
/** Once larger text was passed over, what is left must still stand out, not head a list. */
const NEXT_TITLE_RATIO = 1.4;
/** From this size on, lines belong together whatever their weight. */
const SURE_TITLE_RATIO = 1.5;
const MAX_TITLE_LINES = 8;
const MAX_TITLE_CHARS = 300;

/** Whether two lines are both bold or both not; a line with some of each goes with either. */
const sameWeight = (a: Line, b: Line) => {
  const has = (l: Line, bold: boolean) =>
    l.runs.some((r) => /\p{L}{2}/u.test(r.text) && !!r.style.bold === bold);
  return !(
    (has(a, true) && !has(a, false) && !has(b, true)) ||
    (has(b, true) && !has(b, false) && !has(a, true))
  );
};

/**
 * W-1990: the title the first pages print, whole. W-89 finds where it starts; it stops at three
 * lines and at a line of a side column that falls between two of them. Here the title goes on
 * while lines of its size and weight follow in its own column, one line pitch apart. A label
 * ("References") in the largest type is passed over for the next largest text.
 */
export function printedTitle(pages: LinePage[], bodySize: number): string | undefined {
  let front = pages.slice(0, FRONT_MATTER_PAGES);
  const mastheads = citedAs(front);
  let most = Number.POSITIVE_INFINITY;
  for (let tries = 0; tries < 5; tries++) {
    const found = titleFromPages(front, bodySize);
    if (!found) return undefined;
    let label = letters(found);
    const masthead = mastheads.find(
      (m) => m.startsWith(label) || (label.startsWith(m) && 2 * m.length >= label.length),
    );
    if (!PART_LABEL.test(found) && !IMPRINT.test(found) && !masthead) {
      const title = wholeTitle(front, found, bodySize, tries ? NEXT_TITLE_RATIO : 0, most);
      if (!title || !isSentence(title)) return title?.replace(/\s*[:;,]$/, "");
      label = letters(title);
    }
    if (masthead && masthead.length > label.length) label = masthead;
    const over = (l: Line) => letters(l.text) !== "" && label.includes(letters(l.text));
    const at = front.findIndex((p) => p.lines.some(over));
    // Below "Contents" on a page of its own stand its entries, and after it the chapters.
    if (PART_LABEL.test(found) && at > 0) front = front.slice(0, at);
    // Every line of a title page in the publisher's size: no telling which is the title.
    if (IMPRINT.test(found)) {
      const sizes = front.flatMap((p) => p.lines.filter(over).map((l) => l.size));
      most = Math.max(...sizes) * (1 - SAME_SIZE_TOL);
    }
    front = front.map((p) => ({ lines: p.lines.filter((l) => !over(l)) }));
  }
  return undefined;
}

/** A dedication or a notice in large type. */
const isSentence = (t: string) => t.split(" ").length >= 25 && /\p{Ll}\.$/u.test(t);

/** The names of periodicals the pages cite themselves by ("Boats 2008, 9:19"). */
function citedAs(pages: LinePage[]): string[] {
  const cite = /^(\D{5,80}?),? \(?(?:19|20)\d\d\)?[,;: ]+(?:vol\S* )?\d+ ?[:;(,]/i;
  return pages
    .flatMap((p) => p.lines.map((l) => letters(cite.exec(l.text.trim())?.[1] ?? "")))
    .filter((m) => m.length >= 5);
}

function wholeTitle(
  pages: LinePage[],
  found: string,
  bodySize: number,
  least: number,
  most: number,
): string | undefined {
  const want = letters(found);
  for (const page of pages) {
    const first = page.lines
      .filter((l) => !l.furniture && letters(l.text) && want.startsWith(letters(l.text)))
      .sort((a, b) => b.size - a.size || a.baseline - b.baseline)[0];
    if (!first) continue;
    const size = first.size;
    if (size < least * bodySize || size > most) return undefined;
    if (size < TITLE_MIN_RATIO * bodySize) return found;
    const like = (l: Line) =>
      /\p{L}/u.test(l.text) &&
      (!l.furniture || (l.furniture !== "float" && size >= 1.3 * bodySize)) &&
      Math.abs(l.size - size) <= SAME_SIZE_TOL * size &&
      (size >= SURE_TITLE_RATIO * bodySize || sameWeight(l, first));
    const lines = page.lines.filter(like).sort((a, b) => a.baseline - b.baseline);
    const over = (a: Line, b: Line) =>
      Math.min(a.box.x + a.box.width, b.box.x + b.box.width) > Math.max(a.box.x, b.box.x);
    const run = [first];
    // Two titles side by side (a page of abstracts): only the first one's column.
    let beside = 0;
    const apart = (a: Line, b: Line) =>
      Math.max(a.box.x, b.box.x) - Math.min(a.box.x + a.box.width, b.box.x + b.box.width) >
      0.75 * size;
    const grow = (dir: 1 | -1) => {
      let pitch = 1.6 * size;
      for (const l of dir > 0 ? lines : lines.slice().reverse()) {
        if (run.includes(l)) continue;
        const edge = dir > 0 ? (run.at(-1) as Line) : (run[0] as Line);
        const step = dir * (l.baseline - edge.baseline);
        if (step < 0.5 * size) {
          // A piece of the same printed line.
          if (step > -0.5 * size) {
            if (apart(edge, l)) {
              beside++;
              continue;
            }
            if (dir > 0) run.push(l);
            else run.unshift(l);
          }
          continue;
        }
        if (apart(first, l)) {
          beside++;
          continue;
        }
        if (step > pitch || !run.some((r) => over(r, l))) break;
        pitch = 1.25 * step;
        if (dir > 0) run.push(l);
        else run.unshift(l);
      }
    };
    grow(1);
    grow(-1);
    // Letters set as pieces of their own inside a line ("Taxon- pecific" and "S"): unreadable.
    const inside = (a: Line, b: Line) =>
      a !== b &&
      Math.abs(a.baseline - b.baseline) < 0.5 * size &&
      a.box.x > b.box.x + 0.5 * size &&
      a.box.x + a.box.width < b.box.x + b.box.width - 0.5 * size;
    const stray = (a: Line) =>
      /^\p{Lu}$/u.test(a.text.trim()) && Math.abs(a.size - size) <= SAME_SIZE_TOL * size;
    if (page.lines.some((a) => stray(a) && run.some((b) => inside(a, b)))) return undefined;
    // Any other piece inside one: their order can't be told.
    if (run.some((a) => run.some((b) => inside(a, b)))) return found;
    const rows = new Set(run.map((l) => Math.round(l.baseline / (0.5 * size))));
    const text = joinTitle(run, size);
    // It only ever adds to what W-89 found.
    if (rows.size > MAX_TITLE_LINES || text.length > MAX_TITLE_CHARS) return found;
    if (beside > 1) return rows.size === run.length ? text : found;
    return letters(text).includes(want) && letters(text) !== want ? text : found;
  }
  return found;
}

function joinTitle(run: Line[], size: number): string {
  const rows: Line[][] = [];
  for (const l of run.slice().sort((a, b) => a.baseline - b.baseline)) {
    const row = rows.at(-1);
    if (row && Math.abs(l.baseline - (row[0] as Line).baseline) < 0.5 * size) row.push(l);
    else rows.push([l]);
  }
  let text = "";
  for (const l of rows.flatMap((r) => r.sort((a, b) => a.box.x - b.box.x))) {
    const t = l.text.trim();
    text = !text || /\p{L}[-‐‑–]$/u.test(text) ? text + t : `${text} ${t}`;
  }
  return text.replace(/\s+/g, " ").trim();
}

const MAX_NAME_WORDS = 8;
const NO_NAME =
  /^(administrator|admin|user|owner|unknown|author|authors|anonymous|(windows|microsoft|office|default|valued|registered) (user|office|customer)|(first|given)[ -]?names?( (last|family|sur)[ -]?names?)?|last[ -]?name)$/i;
/** Words of an organisation's name, whose commas part no people. */
const ORGANISATION =
  /\b(of|for|the|and|department|ministry|university|institute?|agency|council|bureau|commission|committee|association|society|jr|ph\.?d|m\.?d|inc|ltd|llc|gmbh|e\.? ?v)\b/i;
/** A public body: it may publish without being named in full on the first pages. */
const PUBLIC_BODY =
  /\b(department|ministry|university|institute|agency|council|bureau|commission|committee|association|society|foundation|trust|bank|cent(?:er|re))\b/i;
const COMPANY = /\b(inc|ltd|llc|gmbh|corp)\b\.?/gi;

/**
 * W-1991: the people the PDF's author field names. Each once; people in one comma list come
 * apart; a login, a placeholder and a sentence are no names; and, when the first pages have
 * text, a name none of whose words they print is whoever ran the program, not the author.
 */
export function authorNames(fields: string[], printed?: Printed): string[] {
  const listed = fields.flatMap((f) => commaList(f, printed));
  // Two copies of the field run together: "Carla SmithAnn Writer" where "Ann Writer" is listed.
  const parted = listed.flatMap((s) => {
    const second = listed.find((o) => o !== s && o.length > 5 && s.endsWith(o));
    const before = second ? s.slice(0, -second.length) : "";
    return second && /\p{Ll}$/u.test(before) ? [before, second] : [s];
  });
  const names = parted.map((s) =>
    s
      .replace(/^[\s,;]+|[\s,;]+$/g, "")
      .replace(/^and\s+/i, "")
      .trim(),
  );
  if (names.some((n) => n.split(" ").length > MAX_NAME_WORDS && !ORGANISATION.test(n))) return [];
  if (names.some((n) => /\b(those of|do not|does not)\b/i.test(n))) return [];
  const seen = new Set<string>();
  return names.filter((n) => {
    if (!/\p{L}/u.test(n) || NO_NAME.test(n)) return false;
    const key = letters(n);
    if (seen.has(key)) return false;
    seen.add(key);
    return !printed || printedName(n, printed);
  });
}

/** The people of one entry of the field: "A B, C D and E F", but not "Department of Work and Boats". */
function commaList(field: string, printed?: Printed): string[] {
  const parts = field
    .split(/\s*(?:,|&|\s\/\s|\band\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  const person = (p: string) => {
    const words = p.split(" ").length;
    return words >= 2 && words <= 5 && /^\p{Lu}[^()]*$/u.test(p) && !ORGANISATION.test(p);
  };
  if (parts.length < 2 || !parts.every(person)) return [field];
  // Two parts may be one name, family name first: only the page tells ("Pérez Gil, Ana María").
  if (parts.length === 2 && /,/.test(field)) {
    if (!printed || !parts.every((p) => printed.run.includes(letters(p)))) return [field];
    if (printed.run.includes(letters(`${parts[1]}${parts[0]}`))) return [field];
  }
  return parts;
}

function printedName(name: string, printed: Printed): boolean {
  if (UNSPACED.test(name) || PUBLIC_BODY.test(name)) return true;
  const words = name.replace(COMPANY, "").match(/[\p{L}\p{M}]+/gu) ?? [];
  // A body's initials, whose name the first pages print in full.
  if (/^\p{L}{3,6}$/u.test(name) && printed.initials.includes(name.toUpperCase())) return true;
  // One lower-case word is a login; one short word (initials) proves nothing.
  if (words.length === 1 && /^\p{Ll}/u.test(name)) return false;
  if (printed.run.length < PROOF_LETTERS || !sameScript(name, printed)) return words.length > 1;
  if (words.length === 1) return letters(name).length >= 3 && printed.words.has(plain(name));
  if (words.some((w) => letters(w).length >= 3 && printed.run.includes(letters(w)))) return true;
  if (words.some((w) => w.length === 2 && /^\p{Lu}\p{Ll}$/u.test(w) && printed.words.has(plain(w))))
    return true;
  // Pages that name no author at all are no proof against a full name.
  const ends = [words[0], words.at(-1)];
  if (!printed.authored && words.length > 1 && ends.every((w) => /^\p{Lu}/u.test(w ?? "")))
    return true;
  // A scanned library book opens with notices: its title page may come later.
  const long = words.map(letters).filter((w) => w.length >= 3);
  return long.length > 0 && printed.later().some((l) => long.every((w) => letters(l).includes(w)));
}

const REFERENCES =
  /^(?:[\dIVX]+\.?\s*)?(?:references?(?:\s+(?:and\s+notes|cited))?|bibliograph(?:y|ie)|bibliograf(?:ia|ía)|works\s+cited|literature(?:\s+cited)?|literatur(?:verzeichnis)?|r[ée]f[ée]rences(?:\s+bibliographiques)?|referencias(?:\s+bibliogr[aá]ficas)?|refer[êe]ncias(?:\s+bibliogr[aá]ficas)?)\s*[:.]?$/iu;

/** A printed row that holds an ISBN and nothing else. */
const ISBN_ALONE =
  /^\W*(?:e-?)?ISBN(?:[- ]?1[03])?[\s:]*(?:97[89][\s-]?)?(?:\d[\s-]?){9}[\dX]\W*$/iu;

/**
 * W-1992: the lines of the reference lists: a number printed there is another book's. A last
 * page's catalogue card can follow the list without a heading: its ISBN has a row to itself.
 */
export function referenceLines(blocks: Block[]): Set<Line> {
  const out = new Set<Line>();
  let level = 0;
  for (const b of blocks) {
    if (b.kind === "heading") {
      if (REFERENCES.test(inlineText(b.content).trim())) level = b.level;
      else if (level && b.level <= level) level = 0;
      continue;
    }
    const entry = b.kind === "paragraph" && b.className === "reference";
    if (!level && !entry) continue;
    const rows = !entry && (b.kind === "verse" || b.lines?.length === 1);
    for (const l of b.lines ?? []) if (!rows || !ISBN_ALONE.test(l.text)) out.add(l);
  }
  return out;
}

/**
 * W-1992: a page's rows for the ISBN search (W-99), without the reference list. On a page with an
 * ISBN on a row of its own the list's words stay, without digits: they can include the copyright
 * line of a catalogue card.
 */
export function isbnRows(lines: Line[], cited: Set<Line>): string[] {
  const card = lines.some((l) => !cited.has(l) && ISBN_ALONE.test(l.text));
  return lines
    .filter((l) => card || !cited.has(l))
    .map((l) => (cited.has(l) ? l.text.replace(/\d/g, "") : l.text));
}

const DOI = /\b10\.\d{4,9}\/[^\s"<>]+/g;
const DOI_FIELDS = ["prism:doi", "crossmark:doi", "pdfx:doi", "pdfx:wps-articledoi"];
/** The most a line may say beside a DOI to be a line about this document. */
const DOI_LINE_CHARS = 80;
/** Bound the search for a labelled bibliographic entry on the first page. */
const DOI_CITATION_CHARS = 1024;
/** Bound the number of nearby rows a wrapped resolver can inspect in either direction. */
const DOI_CITATION_ROWS = 32;

/** A number still to be filled in ("10.1234/abc.xxxx"), or one cut after the journal's ISSN. */
const DOI_BLANK = /([xn])\1{3}|\/\d{4}-\d{3}[\dx]$/i;

const tidyDoi = (raw: string) => {
  let d = raw.replace(/[\u2010\u2011]/g, "-").replace(/[.,;:'’”\]]+$/, "");
  // A closing bracket belongs to the sentence unless the DOI opens it.
  while (d.endsWith(")") && d.split(")").length > d.split("(").length) d = d.slice(0, -1);
  return d;
};

const DOI_LABEL = /\bdoi(?:\s*:\s*|\s+)(?:https?:\/\/(?:dx\.)?doi\.org\/)?$/i;
const SELF_CITATION = /^\W*(?:citation\s*:|how to cite(?: this (?:article|paper)\b\s*:?|\s*:))\s*/i;
const CITATION_TITLE_START = /(?:\((?:19|20)\d{2}\)|\.)\s+/g;
const CITATION_TAIL =
  /^\p{L}[\p{L}\p{M}\d .,&()'’–-]*?(?:\b(?:19|20)\d{2}\s*;\s*)?\b\d+(?:\(\d+\))?\s*[:,]\s*[\p{L}\p{N}]+(?:\s*[-–]\s*\d+)?\.?$/u;
const PUBLICATION_DATE = String.raw`\p{L}+\s+\d{1,2},?\s+(?:19|20)\d{2}`;
const PUBLICATION_HISTORY = new RegExp(
  String.raw`^received for publication,?\s+${PUBLICATION_DATE}(?:[.,;]?\s+(?:and\s+)?(?:revised|in revised form|accepted),?\s+${PUBLICATION_DATE})*[.,;]?\s+published,?\s+(?:JBC Papers in Press,\s+)?${PUBLICATION_DATE}[.,;]?$`,
  "iu",
);

const citationAligned = (row: Line, line: Line) =>
  Math.abs(line.box.x - row.box.x) <= 0.75 * row.size &&
  Math.abs(line.size - row.size) <= SAME_SIZE_TOL * row.size;

const citationFollows = (a: Line, b: Line, size: number) =>
  b.baseline - a.baseline >= 0.5 * size && b.baseline - a.baseline <= 1.6 * size;

const citationWords = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(" ");

// W-1992: a citation must identify the printed title as a whole bibliographic field.
function hasCitationTitle(text: string, title: string | undefined) {
  const key = citationWords(title ?? "");
  if (!key || !SELF_CITATION.test(text)) return false;
  const citation = text.replace(SELF_CITATION, "");
  for (const start of citation.matchAll(CITATION_TITLE_START)) {
    const remainder = citation.slice(start.index + start[0].length);
    for (const end of remainder.matchAll(/\.\s+/g)) {
      const details = remainder.slice(end.index + end[0].length);
      if (
        citationWords(remainder.slice(0, end.index)) === key &&
        CITATION_TAIL.test(details.trimEnd())
      )
        return true;
    }
  }
  return false;
}

function bibliographicDoi(
  lines: Line[],
  index: number,
  references: Set<Line>,
  prefix: string,
  title: string | undefined,
) {
  if (prefix.length > DOI_CITATION_CHARS || !DOI_LABEL.test(prefix)) return false;
  let citation = prefix.replace(DOI_LABEL, "").trimEnd();
  if (PUBLICATION_HISTORY.test(citation)) return true;
  let row = lines[index];
  for (let i = index; i >= 0; i--) {
    if (SELF_CITATION.test(citation)) return hasCitationTitle(citation, title);
    const prior = lines[i - 1];
    if (
      !prior?.box ||
      !row?.box ||
      !citationAligned(row, prior) ||
      !citationFollows(prior, row, row.size) ||
      references.has(prior) ||
      prior.text.length + citation.length + 1 > DOI_CITATION_CHARS ||
      !prior.text.trim()
    )
      break;
    if ([...prior.text.matchAll(DOI)].length) break;
    citation = `${prior.text} ${citation}`;
    row = prior;
  }
  return false;
}

// W-1992: a wrapped resolver URL is evidence only when the identical intact DOI is
// also printed. Follow the citation's column rather than the interleaved body rows.
function wrappedCitationDoi(
  lines: Line[],
  index: number,
  references: Set<Line>,
  match: RegExpMatchArray,
  title: string,
) {
  const row = lines[index];
  if (!row?.box) return undefined;
  const prefix = row.text.slice(0, match.index);
  const fragment = match[0];
  if (!/https?:\/\/(?:dx\.)?doi\.org\/$/i.test(prefix) || !/[./_-]$/.test(fragment))
    return undefined;
  if (prefix.length > DOI_CITATION_CHARS || row.text.slice(prefix.length + fragment.length).trim())
    return undefined;

  // First-page rows are ordered by baseline.
  let next: Line | undefined;
  for (let i = index + 1; i < lines.length && i <= index + DOI_CITATION_ROWS; i++) {
    const candidate = lines[i];
    if (!candidate || candidate.baseline - row.baseline > 1.6 * row.size) break;
    if (citationAligned(row, candidate)) {
      next = candidate;
      break;
    }
  }
  const continuation = next?.text.trim();
  if (
    !next ||
    references.has(next) ||
    !citationFollows(row, next, row.size) ||
    !continuation ||
    !/^[\p{L}\p{N}._/-]+$/u.test(continuation)
  )
    return undefined;

  let text = prefix.replace(/https?:\/\/(?:dx\.)?doi\.org\/$/i, "");
  let edge = row;
  for (let i = index - 1; i >= 0 && i >= index - DOI_CITATION_ROWS; i--) {
    const line = lines[i];
    if (!line || edge.baseline - line.baseline > 1.6 * row.size) break;
    if (!citationAligned(row, line)) continue;
    if (
      references.has(line) ||
      !citationFollows(line, edge, row.size) ||
      line.text.length + text.length + 1 > DOI_CITATION_CHARS ||
      [...line.text.matchAll(DOI)].length
    )
      break;
    text = `${line.text} ${text}`;
    if (SELF_CITATION.test(text)) {
      const doi = tidyDoi(fragment + continuation);
      return !DOI_BLANK.test(doi) && hasCitationTitle(text, title) ? doi : undefined;
    }
    edge = line;
  }
  return undefined;
}

/**
 * W-1992: the document's own DOI: the one its details give, else the only one its first page
 * prints outside the references, running lines included.
 */
export function ownDoi(
  pdf: PdfMetadata,
  first: LinePage | undefined,
  references: Set<Line>,
  options: { forMetadata?: boolean; title?: string } = {},
) {
  for (const key of DOI_FIELDS) {
    const m = pdf.xmp[key]?.match(DOI);
    if (m && !DOI_BLANK.test(tidyDoi(m[0]))) return tidyDoi(m[0]);
  }
  const found = new Map<string, string>();
  const long = new Map<string, string>();
  const intact = new Set<string>();
  const wrapped = new Map<string, string>();
  const lines = first?.lines ?? [];
  for (const [index, l] of lines.entries()) {
    if (references.has(l)) continue;
    const matches = [...l.text.matchAll(DOI)];
    const [only] = matches;
    if (options.forMetadata && options.title && only && matches.length === 1) {
      const joined = wrappedCitationDoi(lines, index, references, only, options.title);
      if (joined) wrapped.set(joined.toLowerCase(), joined);
    }
    for (const m of matches) {
      const rest = l.text.length - m[0].length;
      const doi = tidyDoi(m[0]);
      // Cut at the line's end, or a mention inside the text.
      if (DOI_BLANK.test(doi) || /[-/_]$/.test(m[0])) continue;
      // A split fragment is not an independent intact occurrence.
      if (options.forMetadata && matches.length === 1 && !/[./_-]$/.test(m[0]))
        intact.add(doi.toLowerCase());
      if (rest <= DOI_LINE_CHARS) {
        found.set(doi.toLowerCase(), doi);
      } else if (
        options.forMetadata &&
        matches.length === 1 &&
        !l.text.slice(m.index + m[0].length).trim() &&
        bibliographicDoi(lines, index, references, l.text.slice(0, m.index), options.title)
      ) {
        long.set(doi.toLowerCase(), doi);
      }
    }
  }
  for (const [key, doi] of wrapped) {
    if (intact.has(key)) long.set(key, doi);
  }
  const candidates = found.size ? found : long;
  return candidates.size === 1 ? [...candidates.values()][0] : undefined;
}

export const doiIdentifier = (doi: string | undefined): Identifier | undefined =>
  doi ? { scheme: "doi", value: doi } : undefined;
