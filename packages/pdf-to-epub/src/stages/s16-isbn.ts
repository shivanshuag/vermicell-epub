// W-99 ISBN discovery: candidates from the front and back text pages, checksums, edition
// labels, list-page exclusion, and the choice between a dc:identifier and a dc:source.

import { ISBN_LIST_PAGE_MIN, ISBN_SCAN_BACK_PAGES, ISBN_SCAN_FRONT_PAGES } from "../constants.ts";
import type { Identifier } from "../types.ts";

export interface IsbnPage {
  index: number;
  /** Body lines' text, furniture removed, in reading order. */
  lines: string[];
}

export interface IsbnCandidate {
  /** Normalised ISBN-13 (or the raw digits when invalid). */
  isbn: string;
  raw: string;
  pageIndex: number;
  label: "ebook" | "print" | "none";
  valid: boolean;
  used: boolean;
  /** Why it was not considered, when it was not. */
  excluded?: "list-page" | "not-copyright-page" | "bad-checksum";
}

export interface IsbnResult {
  candidates: IsbnCandidate[];
  /** Ebook or unlabelled: a dc:identifier. */
  identifier?: Identifier;
  /** Print-only: dc:source. */
  source?: Identifier;
  warnings: string[];
}

const EBOOK = /\b(e-?books?|eisbn|electronic|digital|epub|kindle|pdf|ebk)\b/i;
const PRINT = /\b(hard ?cover|hardback|hbk|paper ?back|pbk|print|cloth|trade|mass[- ]market)\b/i;
const COPYRIGHT = /©|\bcopyright\b|all rights reserved|library of congress|british library/i;
// "ISBN", optional "-10"/"-13", optional ":", then digits with optional hyphens or spaces.
const LABELLED = /\bISBN(?:[- ]?1[03])?\s*:?\s*((?:\d[\s-]?){9}[\dXx](?:[\s-]?\d){0,3})/g;
const BARE = /(?<![\d-])(97[89](?:[\s-]?\d){10})(?![\d-])/g;

export function isbn10Valid(d: string): boolean {
  if (!/^\d{9}[\dX]$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (10 - i) * (d[i] === "X" ? 10 : Number(d[i]));
  return sum % 11 === 0;
}

export function isbn13Valid(d: string): boolean {
  if (!/^\d{13}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += (i % 2 ? 3 : 1) * Number(d[i]);
  return sum % 10 === 0;
}

/** ISBN-10 → ISBN-13: prefix 978 and recompute the check digit. */
export function isbn10to13(d: string): string {
  const body = `978${d.slice(0, 9)}`;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += (i % 2 ? 3 : 1) * Number(body[i]);
  return body + String((10 - (sum % 10)) % 10);
}

/** Digits of a match → a normalised ISBN-13, or undefined when the checksum fails. */
export function normalizeIsbn(raw: string): string | undefined {
  const d = raw.replace(/[\s-]/g, "").toUpperCase();
  if (d.length === 13) return isbn13Valid(d) ? d : undefined;
  if (d.length === 10) return isbn10Valid(d) ? isbn10to13(d) : undefined;
  return undefined;
}

function labelOf(line: string, before: string | undefined): IsbnCandidate["label"] {
  // The line before counts only as a label line of its own, not as another ISBN's line.
  const prev = before && !/\bISBN\b|\d{9}/i.test(before.replace(/[\s-]/g, "")) ? before : "";
  for (const text of [line, prev]) {
    // The matched text itself never counts ("ISBN-13" is not "13 print").
    if (EBOOK.test(text)) return "ebook";
    if (PRINT.test(text)) return "print";
  }
  return "none";
}

/** W-99: the scan window is the first and last text pages, given in reading order. */
export function isbnScanPages<T>(textPages: T[]): T[] {
  if (textPages.length <= ISBN_SCAN_FRONT_PAGES + ISBN_SCAN_BACK_PAGES) return textPages;
  return [...textPages.slice(0, ISBN_SCAN_FRONT_PAGES), ...textPages.slice(-ISBN_SCAN_BACK_PAGES)];
}

/**
 * W-99. `pages` are the scan window (`isbnScanPages`); `backFrom` is the first physical index
 * of the back pages, whose ISBNs count only on a copyright page.
 */
export function discoverIsbn(pages: IsbnPage[], backFrom = Number.POSITIVE_INFINITY): IsbnResult {
  const candidates: IsbnCandidate[] = [];
  const warnings: string[] = [];
  for (const page of pages) {
    const text = page.lines.join("\n");
    const copyright = COPYRIGHT.test(text);
    const found: IsbnCandidate[] = [];
    page.lines.forEach((line, i) => {
      const seen = new Set<number>();
      for (const m of line.matchAll(LABELLED)) {
        const raw = (m[1] ?? "").replace(/[\s-]+$/, "");
        // Trim to the first 13 or 10 digits that make sense.
        const digits = raw.replace(/[\s-]/g, "");
        const pick = digits.length >= 13 && /^97[89]/.test(digits) ? 13 : 10;
        let cut = 0;
        let n = 0;
        while (cut < raw.length && n < pick) {
          if (/[\dXx]/.test(raw[cut] as string)) n++;
          cut++;
        }
        const piece = raw.slice(0, cut);
        seen.add((m.index ?? 0) + m[0].indexOf(piece));
        found.push(make(piece, page.index, labelOf(line.replace(m[0], ""), page.lines[i - 1])));
      }
      if (!copyright) return;
      for (const m of line.matchAll(BARE)) {
        if (seen.has(m.index ?? -1)) continue;
        if (found.some((f) => f.raw.replace(/\D/g, "") === (m[1] ?? "").replace(/\D/g, "")))
          continue;
        found.push(make(m[1] ?? "", page.index, labelOf(line, page.lines[i - 1])));
      }
    });
    const distinct = new Set(found.filter((f) => f.valid).map((f) => f.isbn));
    for (const f of found) {
      if (!f.valid) f.excluded = "bad-checksum";
      else if (distinct.size >= ISBN_LIST_PAGE_MIN) f.excluded = "list-page";
      else if (page.index >= backFrom && !copyright) f.excluded = "not-copyright-page";
    }
    candidates.push(...found);
  }
  for (const c of candidates)
    if (c.excluded === "bad-checksum")
      warnings.push(`isbn-bad-checksum: "${c.raw}" on page ${c.pageIndex + 1}`);

  const usable: IsbnCandidate[] = [];
  for (const c of candidates) {
    if (c.excluded) continue;
    const dup = usable.find((u) => u.isbn === c.isbn);
    if (!dup) usable.push(c);
    else if (dup.label === "none" && c.label !== "none") dup.label = c.label;
  }
  const choose = (label: IsbnCandidate["label"]) => {
    const equals = usable.filter((c) => c.label === label);
    if (equals.length > 1) warnings.push(`isbn-ambiguous: ${equals.length} ${label} ISBNs`);
    return equals[0];
  };
  const chosen = choose("ebook") ?? choose("none") ?? choose("print");
  const result: IsbnResult = { candidates, warnings };
  if (chosen) {
    for (const c of candidates) if (c.isbn === chosen.isbn && !c.excluded) c.used = true;
    if (chosen.label === "print") result.source = { scheme: "isbn", value: chosen.isbn };
    else result.identifier = { scheme: "isbn", value: chosen.isbn };
  }
  return result;
}

function make(raw: string, pageIndex: number, label: IsbnCandidate["label"]): IsbnCandidate {
  const isbn = normalizeIsbn(raw);
  return {
    isbn: isbn ?? raw.replace(/[\s-]/g, ""),
    raw,
    pageIndex,
    label,
    valid: !!isbn,
    used: false,
  };
}
