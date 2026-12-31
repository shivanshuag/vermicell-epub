// W-1933 Printed web addresses set right from the PDF's own link: spaces and hyphens lost or
// added at a line end (or by a font's spacing) are repaired where the text under a link is the
// link's own address. W-1931 Link targets written so that a reader can open them.

import type { Inline, Line } from "../types.ts";

/** Spaces, soft hyphens and invisible break marks: never part of a printed address. */
const BLANK = /[\s­​-‏⁠﻿]/u;
/** Hyphens and dashes: a line end can lose one, so they count only when written. */
const DASH = /[-‐-―−]/u;
const LETTER = /\p{L}/u;
/** What a gap between two pieces of one linked address may hold: no letter and no digit. */
const PUNCTUATION = /^[^\p{L}\p{N}]*$/u;
/** The DOI resolver's name before a DOI, which print and link may write differently. */
const RESOLVER = /(?:(?:https?:\/\/)?(?:(?:www|dx)\.)?doi\.org\/|doi:)$/i;
const SCHEME = /^(?:https?:\/\/)?(?:www\.)?/i;
/** What the DOI links of one list have in common: the resolver and the publisher's number. */
const SHARED_START = /^(?:https?:\/\/)?(?:(?:www|dx)\.)?(?:doi\.org\/?)?(?:10\.?)?(?:\d{4,9}\/)?/;
/** W-2572: unambiguous, plain DOI resolver paths without a query or fragment. */
const DOI_URL =
  /^https?:\/\/(?:(?:www|dx)\.)?doi\.org\/(10\.\d{4,9}\/[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?)$/i;
const DOI_LABEL = /^doi:\s*/i;
const DOI_RESOLVER = "https://doi.org/";
const BEFORE_DOI = /[\s([{“"']$/u;
const AFTER_DOI_CONTINUATION =
  /^(?:[\p{L}\p{N}]|\s*[-_/\p{Ps}#%&=+@\\]|\s*[\p{Pe}.:;?,]+[\p{L}\p{N}\p{Ps}#%_/+=-])/u;

/** Fewest characters of an address (spaces and hyphens apart) that count as one. */
const ADDRESS_MIN_CHARS = 6;

/** An address without blanks and dashes, and where each kept character stands in the source. */
interface Key {
  text: string;
  at: number[];
}

function keyOf(s: string): Key {
  let text = "";
  const at: number[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i] as string;
    if (BLANK.test(c) || DASH.test(c)) continue;
    const low = c.toLowerCase();
    // (A letter whose lower case is longer than itself would shift every index after it.)
    text += low.length === 1 ? low : c;
    at.push(i);
  }
  return { text, at };
}

function decoded(url: string): string {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

/**
 * W-1933: where the printed text `key` lies in the address: [first printed character that
 * matches, its place in the address key]. The resolver's name may differ ("dx.doi.org").
 */
function matchAddress(key: string, address: string): [number, number] | undefined {
  // Its own characters must look like an address, not like the words of a title that the
  // address repeats: a path, or the address from its start with a dot inside ("doi.org", not the
  // name "Open Library" linked to openlibrary.org).
  const looks = (part: string, at: number) =>
    part.length >= ADDRESS_MIN_CHARS &&
    (part.includes("/") ||
      (/[^.]\.[^.]/.test(part) && at <= (SCHEME.exec(address)?.[0].length ?? 0)));
  const at = address.indexOf(key);
  if (at >= 0) return looks(key, at) ? [0, at] : undefined;
  // From its DOI on: the link can lie over the whole reference that ends in it.
  const from = key.search(/10\.\d{4,9}\/(?!.*10\.\d{4,9}\/)/);
  if (from <= 0) return undefined;
  const rest = key.slice(from);
  const place = address.indexOf(rest);
  return place >= 0 && looks(rest, place) ? [from, place] : undefined;
}

/**
 * W-1933: `text`, the printed text of a link to `url`, with the blanks taken out that the
 * address does not have and the hyphens put back that it has. Undefined when the text is not
 * that address, or is right as it stands. Letters, digits and signs are never changed.
 */
export function repairAddress(text: string, url: string): string[] | undefined {
  const address = decoded(url);
  const to = keyOf(address);
  const from = keyOf(text);
  // A stop or bracket after the address is the sentence's.
  let length = from.text.length;
  while (length > 0 && /[.,;:)\]>]/.test(from.text[length - 1] as string)) length--;
  let place = matchAddress(from.text, to.text);
  if (place) length = from.text.length;
  else place = matchAddress(from.text.slice(0, length), to.text);
  if (!place) return undefined;
  const [skipped, start] = place;
  // The resolver's name before the DOI is part of the address.
  const head = RESOLVER.exec(from.text.slice(0, skipped))?.[0].length ?? 0;
  // One entry for each character of `text`: what is written in its place.
  const out = [...Array(text.length).keys()].map((i) => text[i] as string);
  let changed = false;
  for (let k = skipped - head; k + 1 < length; k++) {
    const a = from.at[k] as number;
    const b = from.at[k + 1] as number;
    const printed = text.slice(a + 1, b);
    // In the resolver's name there is nothing to compare with, and nothing but the name.
    const known =
      k >= skipped
        ? address.slice(
            (to.at[start + k - skipped] as number) + 1,
            to.at[start + k + 1 - skipped] as number,
          )
        : "";
    if (/\s/.test(known)) continue;
    const dashes = [...printed].filter((c) => DASH.test(c)).join("");
    // A hyphen between letters that the address does not have is a word break ("em-" / "bed").
    const broken = !known && LETTER.test(text[a] ?? "") && LETTER.test(text[b] ?? "");
    const right = broken && dashes.length === 1 ? "" : dashes || known;
    if (printed === right) continue;
    changed = true;
    for (let i = a + 1; i < b; i++) out[i] = "";
    if (b > a + 1) out[a + 1] = right;
    else out[a] = `${out[a]}${right}`;
  }
  return changed ? out : undefined;
}

type TextInline = Extract<Inline, { kind: "text" }>;
const isText = (i: Inline | undefined): i is TextInline => i?.kind === "text";

/** W-2572: punctuation and small spelling discrepancies may be defects in the printed label. */
function conflictingDoi(printed: string, target: string): boolean {
  const withoutPunctuation = (doi: string) => doi.toLowerCase().replace(/[._-]/g, "");
  const a = withoutPunctuation(printed);
  const b = withoutPunctuation(target);
  if (a.startsWith(b) || b.startsWith(a)) return false;
  if (a.length === b.length) {
    const differences = [...a].flatMap((char, i) => (char === b[i] ? [] : [i]));
    const [first, second] = differences;
    if (first === undefined || second === undefined) return false;
    return differences.length > 2 || a[first] !== b[second] || a[second] !== b[first];
  }
  const [shorter, longer] = a.length < b.length ? [a, b] : [b, a];
  if (longer.length - shorter.length > 1) return true;
  const mismatch = [...shorter].findIndex((char, i) => char !== longer[i]);
  return longer.slice(mismatch + 1) !== shorter.slice(mismatch);
}

/** W-2572: keep the printed DOI text and replace only an unambiguously conflicting target. */
function printedDoiTarget(
  text: string,
  href: string,
  list: readonly Inline[],
  start: number,
  end: number,
  pageLines: readonly Line[],
): string | undefined {
  const target = DOI_URL.exec(href)?.[1];
  if (!target) return undefined;
  const label = text.trim();
  const address = label.replace(DOI_LABEL, DOI_RESOLVER);
  const printed = DOI_URL.exec(address)?.[1];
  if (!printed) return undefined;
  if (!conflictingDoi(printed, target)) return undefined;
  const folded = printed.toLowerCase();
  const before = list[start - 1];
  if (before?.kind === "page") return undefined;
  if (isText(before) && before.text && !/^\s/u.test(text) && !BEFORE_DOI.test(before.text))
    return undefined;
  // Punctuation and its following character may be in separate styled runs.
  let following = text.slice(text.trimEnd().length);
  for (let i = end + 1; i < list.length; i++) {
    const next = list[i];
    if (!isText(next)) {
      if (next?.kind === "page") return undefined;
      break;
    }
    following += next.text;
    if (/\S\s/u.test(following)) break;
  }
  if (AFTER_DOI_CONTINUATION.test(following)) return undefined;
  let occurrences = 0;
  for (const line of pageLines) {
    occurrences += line.text.toLowerCase().split(folded).length - 1;
    if (occurrences > 1) return undefined;
  }
  return DOI_RESOLVER + printed;
}

/**
 * W-1933: repairs each linked address of an inline list in place, and links the marks between
 * the pieces of one address (a PDF often has one link per piece). Counts spelling repairs
 * and W-2572 DOI retargets separately.
 * With `asPrinted` the words stay as they are, and only the links are joined.
 */
export function repairAddresses(
  list: Inline[],
  asPrinted = false,
  pageLines: readonly Line[] | null = [],
): { addresses: number; doiTargets: number } {
  let addresses = 0;
  let doiTargets = 0;
  let seen = false;
  for (let i = 0; i < list.length; i++) {
    const first = list[i];
    if (!isText(first) || !first.href || !/^https?:/i.test(first.href)) continue;
    const originalHref = first.href;
    // The run of pieces with this target; between them only marks, spaces and a page turn.
    let end = i;
    for (let j = i + 1; j < list.length; j++) {
      const x = list[j] as Inline;
      if (x.kind === "page") continue;
      if (!isText(x)) break;
      if (x.href === originalHref) end = j;
      else if (x.href || !PUNCTUATION.test(x.text)) break;
    }
    const pieces = list.slice(i, end + 1).filter(isText);
    const whole = pieces.map((p) => p.text).join("");
    const corrected =
      pageLines &&
      pieces.length === end - i + 1 &&
      pieces.every((piece) => piece.href === originalHref)
        ? printedDoiTarget(whole, originalHref, list, i, end, pageLines)
        : undefined;
    const href = corrected ?? originalHref;
    const repairable = corrected ? undefined : repairAddress(whole, href);
    const fixed = asPrinted ? undefined : repairable;
    if (corrected || repairable || matchesAddress(whole, href)) {
      seen = true;
      if (!corrected) end += linkStart(list, i, whole, href);
      let pos = 0;
      for (const p of pieces) {
        const n = p.text.length;
        if (fixed) p.text = fixed.slice(pos, pos + n).join("");
        p.href = href;
        pos += n;
      }
      if (fixed) addresses++;
      if (corrected) doiTargets++;
    }
    i = end;
  }
  if (!seen) return { addresses, doiTargets };
  // One address is one link: neighbours of one target and one style become one text.
  for (let i = list.length - 1; i >= 0; i--) {
    const x = list[i];
    if (!isText(x)) continue;
    if (x.text === "") {
      list.splice(i, 1);
      continue;
    }
    const prev = list[i - 1];
    if (!x.href || !isText(prev) || prev.href !== x.href) continue;
    if (JSON.stringify({ ...prev, text: "" }) !== JSON.stringify({ ...x, text: "" })) continue;
    prev.text += x.text;
    list.splice(i, 1);
  }
  return { addresses, doiTargets };
}

/**
 * W-1933: links the start of an address that stands unlinked right before the rest of it
 * ("https://doi." before the linked "org/10.1000/x"). Returns how many inlines that added.
 */
function linkStart(list: Inline[], i: number, linked: string, url: string): number {
  const prev = list[i - 1];
  const next = list[i];
  if (!isText(prev) || prev.href || !isText(next)) return 0;
  const to = keyOf(decoded(url)).text;
  const place = matchAddress(keyOf(linked).text, to);
  if (place?.[0] !== 0 || place[1] === 0) return 0;
  const from = keyOf(prev.text);
  const start = to.slice(0, place[1]);
  if (!from.text.endsWith(start)) return 0;
  const cut = from.at[from.text.length - start.length] as number;
  if (cut > 0 && !BLANK.test(prev.text[cut - 1] as string)) return 0;
  if (/\s/.test(prev.text.slice(cut))) return 0;
  const head: TextInline = { ...prev, text: prev.text.slice(cut), href: next.href };
  prev.text = prev.text.slice(0, cut);
  list.splice(i, 0, head);
  return 1;
}

function matchesAddress(text: string, url: string): boolean {
  return matchAddress(keyOf(text).text, keyOf(decoded(url)).text) !== undefined;
}

/**
 * W-1930: whether the printed text alone tells which address it is: it is part of `url`, and more
 * than the start that the addresses of many references share.
 */
export function namesAddress(text: string, url: string): boolean {
  const own = keyOf(text).text.replace(SHARED_START, "");
  return own.length >= ADDRESS_MIN_CHARS && keyOf(decoded(url)).text.includes(own);
}

/**
 * W-1931: a link's target as a reader can open it, or undefined when nothing can: the address
 * has no host, or a space in it ("http://Creative Commons …"). Characters that an address may
 * not hold as they are ("[", "]", "<", ">", '"', a space in the path) are written as codes, and
 * byte order marks, also as the three letters their bytes read as, go.
 */
export function openableUrl(url: string): string | undefined {
  const clean = url.replace(/\uFEFF|\u00EF\u00BB\u00BF/gu, "");
  const parts = /^(https?:)\/\/([^/?#]*)(.*)$/i.exec(clean.trim());
  if (!parts) return /^https?:/i.test(clean) ? undefined : clean;
  const [, scheme, typed = "", rest = ""] = parts;
  // "https://github. com/": a space beside a dot is a slip, a space between words is a name.
  const host = typed.trim().replace(/\s*\.\s*/gu, ".");
  if (!host || BLANK.test(host) || host.includes("\\")) return undefined;
  // W-1931: validate the authority without taking the parser's canonical spelling.
  try {
    new URL(`${scheme}//${host}/`);
  } catch {
    return undefined;
  }
  const path = rest.replace(
    /[[\]<>"{}|\\^`\s]/gu,
    (c) => `%${(c.codePointAt(0) as number).toString(16).toUpperCase().padStart(2, "0")}`,
  );
  return path === rest && host === typed ? clean : `${scheme}//${host}${path}`;
}
