// W-89 title fallback (changed in X4 round): when the PDF's title is missing or junk, the
// title is the largest text on the first FRONT_MATTER_PAGES pages: the run of adjacent lines in
// that size on the first page where it appears (a title set over two or three lines). When no
// text is larger than the body (an article set its title in body-size capitals), the first
// line of the first page with text, if it is all capitals or all bold, starts the run instead.

import { FRONT_MATTER_PAGES, SAME_SIZE_TOL } from "../constants.ts";
import type { Block, Inline, Line, ParagraphBlock } from "../types.ts";
import { inlineText, normalizeTitle } from "./s18-inlines.ts";
import { isAllCaps } from "./scripts.ts";

/** Lines that can carry a title: not furniture or float text, at least 3 letters, not a cap. */
const usable = (l: Line) =>
  !l.furniture && !l.dropcap && (l.text.match(/\p{L}/gu)?.length ?? 0) >= 3;

const TITLE_MIN_RATIO = 1.05;
const MAX_TITLE_LINES = 3;
const MAX_TITLE_WORDS = 30;

const bold = (l: Line) => l.runs.every((r) => !r.text.trim() || r.style.bold);
const styled = (l: Line) => isAllCaps(l.text) || bold(l);

export function titleFromPages(
  pages: Array<{ lines: Line[] }>,
  bodySize: number,
): string | undefined {
  const front = pages.slice(0, FRONT_MATTER_PAGES);
  const sorted = (p: { lines: Line[] }) =>
    p.lines.filter((l) => !l.furniture).sort((a, b) => a.baseline - b.baseline);
  let size = 0;
  for (const p of front) for (const l of p.lines) if (usable(l)) size = Math.max(size, l.size);
  const sameSize = (l: Line, s: number) => Math.abs(l.size - s) <= SAME_SIZE_TOL * s;
  if (size >= TITLE_MIN_RATIO * bodySize) {
    // The largest text: a paper's title can be just 1 pt larger than the body.
    const big = (l: Line) => usable(l) && sameSize(l, size);
    for (const p of front) {
      const lines = sorted(p);
      const at = lines.findIndex(big);
      if (at >= 0) return titleRun(lines, at, big, size);
    }
    return undefined;
  }
  // Nothing larger: the first page's first line, when set apart by capitals or bold.
  const p = front.find((x) => x.lines.some(usable));
  if (!p) return undefined;
  const lines = sorted(p);
  const at = lines.findIndex(usable);
  const head = lines[at] as Line;
  if (head.size < (1 - SAME_SIZE_TOL) * bodySize || !styled(head)) return undefined;
  const like = (l: Line) =>
    usable(l) &&
    sameSize(l, head.size) &&
    isAllCaps(l.text) === isAllCaps(head.text) &&
    bold(l) === bold(head);
  return titleRun(lines, at, like, head.size);
}

/** The run of title lines from `at`: lines that pass `fits`, each close below the one before. */
function titleRun(lines: Line[], at: number, fits: (l: Line) => boolean, size: number) {
  const run: Line[] = [];
  for (let k = at; k < lines.length && run.length < MAX_TITLE_LINES; k++) {
    const l = lines[k] as Line;
    // Lines on the same baseline (a title split into runs) or the next line down.
    const prev = run.at(-1);
    if (!fits(l)) {
      if (prev && Math.abs(l.baseline - prev.baseline) < 0.5 * size) continue;
      break;
    }
    if (prev && l.baseline - prev.baseline > 2 * size) break;
    run.push(l);
  }
  run.sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x);
  let text = "";
  for (const l of run) {
    const t = l.text.trim();
    // A line-end hyphen in a title joins the word ("LOG-" / "CORRELATED" is "LOG-CORRELATED").
    text = !text ? t : text.endsWith("-") ? text + t : `${text} ${t}`;
  }
  text = text.replace(/\s+/g, " ").trim();
  if (!text || text.split(" ").length > MAX_TITLE_WORDS) return undefined;
  return text;
}

/** A label that opens the matter after the byline, never an author line. */
const NOT_BYLINE = /^(abstract|summary|keywords?|introduction|contents|résumé|zusammenfassung)\b/iu;
const LINKING = /^(and|und|et|y|e|of|de|von|van|der|da|la|le|du|del|des|the|by|with|&)$/iu;

/**
 * W-126: on the opening pages, the paragraph that holds the title found by W-89 is marked as
 * the title, and the short line of names right below it as the byline, so that the two read as
 * separate blocks with a gap after the title (set in the same capitals, they ran together).
 */
export function markTitleBlocks(blocks: Block[], title: string | undefined): Block[] {
  if (!title) return blocks;
  const want = normalizeTitle(title);
  if (!want) return blocks;
  // W-128: a title set over two lines can be two paragraphs ("Controllable Context
  // Sensitivity" / "and the Knob Behind It"); up to MAX_TITLE_LINES of them make the title.
  let at = -1;
  let count = 0;
  for (let i = 0; i < blocks.length && at < 0; i++) {
    let text = "";
    for (let k = 0; k < MAX_TITLE_LINES && i + k < blocks.length; k++) {
      const b = blocks[i + k] as Block;
      if (b.pageIndex >= FRONT_MATTER_PAGES || (b.kind !== "paragraph" && b.kind !== "heading"))
        break;
      if (k > 0 && (b.kind !== "paragraph" || b.pageIndex !== blocks[i]?.pageIndex)) break;
      text = normalizeTitle(`${text} ${inlineText(b.content)}`);
      if (text === want) {
        at = i;
        count = k + 1;
        break;
      }
      if (!want.startsWith(text)) break;
    }
  }
  if (at < 0) return untitledByline(blocks);
  const out = blocks.slice();
  const t = out[at] as Block;
  if (t.kind === "heading") {
    // W-1304 (new in WP-DO): a title S14 made a heading keeps it; the line of names right
    // under it is still the byline, its marks plain superscripts.
    const group = bylineGroup(out, at + 1, t.pageIndex);
    if (!group.length) return out;
    const centred = group.every(
      (g) => (g.kind === "paragraph" || g.kind === "verse") && g.align === "center",
    );
    const align = blockAlign(group.flatMap((g) => g.lines ?? [])) ?? (centred ? "center" : "");
    out.splice(at + 1, group.length, bylineBlock(group, align ? { align } : {}));
    return out;
  }
  if (t.kind !== "paragraph") return out;
  const parts = out.slice(at, at + count) as ParagraphBlock[];
  const group = bylineGroup(out, at + count, t.pageIndex);
  const lines = [...parts, ...group].flatMap((b) => b.lines ?? []);
  // A right-aligned title is the two-column page's margins misread (W-36 sees the column).
  const align = blockAlign(lines) ?? (t.align === "center" ? "center" : undefined);
  const set = align ? { align } : {};
  const titleBlock: ParagraphBlock = {
    ...t,
    content: parts.flatMap((b, k) =>
      k ? [{ kind: "text" as const, text: " " }, ...b.content] : b.content,
    ),
    lines: parts.flatMap((b) => b.lines ?? []),
    role: "title",
    align: undefined,
    ...set,
  };
  out.splice(at, count, titleBlock);
  if (!group.length) return out;
  const byline = bylineBlock(group, set, t);
  out.splice(at + 1, group.length, byline);
  return out;
}

const MAX_BYLINE_BLOCKS = 8;
const MAX_BYLINE_CHARS = 400;
const AFFILIATION =
  /@|\b(univ|universit|institut|college|school|department|dept|laborator|lab|faculty|centre|center|research|inc|corp|ltd|gmbh|academy|hospital)/iu;

/**
 * W-128: the author block from `from`: names, affiliations and e-mail addresses, as short
 * paragraphs, stanzas or code lines, up to the abstract or the first long paragraph.
 */
function bylineGroup(blocks: Block[], from: number, pageIndex: number): Block[] {
  const group: Block[] = [];
  for (let j = from; j < blocks.length && group.length < MAX_BYLINE_BLOCKS; j++) {
    const b = blocks[j] as Block;
    if (b.pageIndex !== pageIndex || !inByline(b, group.length === 0)) break;
    group.push(b);
  }
  return group;
}

/** The byline paragraph made of an author group, one printed line per row. */
function bylineBlock(group: Block[], set: { align?: "center" | "left" }, title?: Block) {
  const first = group[0] as Block;
  const byline: ParagraphBlock = {
    kind: "paragraph",
    id: first.id,
    pageIndex: first.pageIndex,
    ...(first.box ? { box: first.box } : {}),
    lines: group.flatMap((b) => b.lines ?? []),
    content: group
      .flatMap((b, k) => [
        ...(k ? [{ kind: "break" as const }] : []),
        ...bylineRows(b).flatMap((r, i) => (i ? [{ kind: "break" as const }, ...r] : r)),
      ])
      .filter((x, i, all) => {
        // No space at the start of a printed line.
        if (x.kind !== "text" || all[i - 1]?.kind !== "break") return true;
        x.text = x.text.replace(/^\s+/u, "");
        return x.text !== "";
      }),
    role: "byline",
    ...set,
    ...(title?.kind === "paragraph" && title.className === "title-page"
      ? { className: "title-page" as const }
      : {}),
  };
  return byline;
}

/**
 * W-128 (changed in fix round): when the title is not in the text flow (drawn as page
 * furniture, a banner over the page), an author list that opens the first page is still
 * one byline, each printed line its own row: two authors side by side, one read as a
 * stanza and one as a paragraph, no longer differ.
 */
function untitledByline(blocks: Block[]): Block[] {
  const at = blocks.findIndex((b) => b.kind !== "scene-gap");
  const b = blocks[at];
  if (b?.pageIndex !== 0) return blocks;
  const group = bylineGroup(blocks, at, 0);
  // Names alone are not enough: an affiliation or an address says it is the author list.
  if (!group.some((g) => AFFILIATION.test(blockPlain(g)))) return blocks;
  const align = blockAlign(group.flatMap((g) => g.lines ?? []));
  const centred = group.every(
    (g) => (g.kind === "paragraph" || g.kind === "verse") && g.align === "center",
  );
  const set = align ? { align } : centred ? { align: "center" as const } : {};
  const out = blocks.slice();
  out.splice(at, group.length, bylineBlock(group, set));
  return out;
}

/** A block of the author list: the first a line of names, the rest names, places or mail. */
function inByline(b: Block, first: boolean): boolean {
  if (b.kind !== "paragraph" && b.kind !== "verse" && b.kind !== "code") return false;
  if (b.kind === "paragraph" && (b.role || b.className === "reference")) return false;
  const text = blockPlain(b);
  if (!text || text.length > MAX_BYLINE_CHARS || NOT_BYLINE.test(text)) return false;
  if (first) return isByline(text) || isByline(firstRowText(b));
  return isByline(text) || AFFILIATION.test(text) || isByline(firstRowText(b));
}

function blockPlain(b: Block): string {
  if (b.kind === "code") return b.text.trim();
  if (b.kind === "verse")
    return b.rows
      .map((r) => inlineText(r))
      .join(" ")
      .trim();
  if (b.kind === "paragraph") return inlineText(b.content).trim();
  return "";
}

const firstRowText = (b: Block) =>
  b.kind === "verse" ? inlineText(b.rows[0] ?? []) : (blockPlain(b).split("\n")[0] ?? "");

/** The printed lines of a block of the author list, each as inlines. */
function bylineRows(b: Block): Inline[][] {
  if (b.kind === "code")
    return b.text
      .split("\n")
      .filter((r) => r.trim())
      .map((r) => [{ kind: "text", text: r.trim() }]);
  if (b.kind === "verse") return b.rows.map(mergeMarks);
  if (b.kind !== "paragraph") return [];
  return splitAtLines(b.content, b.lines ?? []).map(mergeMarks);
}

/** Affiliation marks drawn one by one ("D", ",", "@") become one plain superscript. */
function mergeMarks(row: Inline[]): Inline[] {
  const out: Inline[] = [];
  for (const x of row) {
    const prev = out.at(-1);
    if (x.kind === "text" && x.style?.sup) {
      const mark: Inline = { kind: "text", text: x.text.trim(), style: { sup: true } };
      if (prev?.kind === "text" && prev.style?.sup && !/\s$/u.test(prev.text)) {
        out[out.length - 1] = { ...prev, text: prev.text + mark.text };
      } else out.push(mark);
      continue;
    }
    out.push(x);
  }
  return out;
}

/** A paragraph's inlines cut where its printed lines end (by letters, spaces ignored). */
function splitAtLines(content: Inline[], lines: Line[]): Inline[][] {
  const ends: number[] = [];
  let total = 0;
  for (const l of lines) {
    total += l.text.replace(/\s/gu, "").length;
    ends.push(total);
  }
  const rows: Inline[][] = [[]];
  let seen = 0;
  let k = 0;
  for (const x of content) {
    if (x.kind !== "text" || k >= ends.length - 1) {
      (rows.at(-1) as Inline[]).push(x);
      continue;
    }
    let text = x.text;
    for (;;) {
      const need = (ends[k] as number) - seen;
      const letters = text.replace(/\s/gu, "").length;
      if (k >= ends.length - 1 || letters < need || (letters === need && need === 0)) {
        if (text) (rows.at(-1) as Inline[]).push({ ...x, text });
        seen += letters;
        break;
      }
      // Cut after the need-th letter.
      let n = 0;
      let cut = 0;
      for (const ch of text) {
        cut += ch.length;
        if (!/\s/u.test(ch) && ++n === need) break;
      }
      const head = text.slice(0, cut).replace(/\s+$/u, "");
      if (head) (rows.at(-1) as Inline[]).push({ ...x, text: head });
      seen += need;
      k++;
      rows.push([]);
      text = text.slice(cut).replace(/^\s+/u, "");
      if (!text) break;
    }
  }
  return rows.filter((r) => r.length);
}

/**
 * W-128: the title block's alignment from its printed lines: centred when their middles
 * agree and their starts do not, flush left when the starts agree.
 */
function blockAlign(lines: Line[]): "center" | "left" | undefined {
  if (lines.length < 2) return undefined;
  const lefts = lines.map((l) => l.box.x);
  const mids = lines.map((l) => l.box.x + l.box.width / 2);
  const spread = (xs: number[]) => Math.max(...xs) - Math.min(...xs);
  const size = Math.max(...lines.map((l) => l.size));
  if (spread(lefts) <= 0.5 * size) return "left";
  if (spread(mids) <= Math.max(0.5 * size, 0.03 * Math.max(...lines.map((l) => l.box.width))))
    return "center";
  return undefined;
}

/** A short line of names: words that start with a capital, apart from linking words. */
export function isByline(text: string): boolean {
  const s = text.replace(/[\d*†‡§¶,;∗]+/gu, " ").trim();
  if (!s || NOT_BYLINE.test(s) || /[.!?:]\s*$/u.test(s.replace(/\b\p{Lu}\.$/u, ""))) return false;
  const ws = s.split(/\s+/u).filter((w) => /\p{L}/u.test(w));
  if (ws.length < 2 || ws.length > 30) return false;
  const named = ws.filter((w) => LINKING.test(w) || /^\p{Lu}/u.test(w)).length;
  return named >= 0.85 * ws.length;
}

/** Cues of a first page's licence and copyright box (two of them make one). */
const LICENCE_CUES = [
  /©|\bcopyright\b/iu,
  /\blicen[cs]ed?\b|creative commons|permission to make/iu,
  /\bISBN\b|\bISSN\b/u,
  /doi\.org|\bDOI\b/u,
  /\b(proceedings|conference|symposium|workshop)\b|['’]\d\d\b/iu,
];
const LICENCE_MAX_CHARS = 900;
const OPENING =
  /^(abstract|summary|keywords?|index terms|ccs concepts|acm reference format|résumé|zusammenfassung)\b/iu;

/**
 * W-129: the licence and copyright box of a first page (a CC licence, the venue, ©, ISBN, DOI),
 * set at the foot of a column, sat in the middle of the front matter, between the abstract's
 * keywords. It moves to the end of the front matter, just before the first heading that is not
 * one of its labels, as a small paragraph with its printed lines kept.
 */
export function moveLicenceNotes(blocks: Block[]): Block[] {
  const out = blocks.slice();
  // W-129: finish a copyright notice that wraps to the next page's
  // sidebar before reading the article column that runs alongside it.
  const start = out.findIndex(
    (b) =>
      b.pageIndex === 0 &&
      b.kind === "paragraph" &&
      b.small &&
      /©/u.test(blockPlain(b)) &&
      /,\s*$/u.test(blockPlain(b)),
  );
  const first = out.findIndex((b) => b.pageIndex === 1);
  const side = out[start]?.box;
  const next = out[first];
  if (
    side &&
    first > start + 1 &&
    next?.kind === "paragraph" &&
    /^\p{Ll}/u.test(blockPlain(next).trim()) &&
    out.slice(start + 1, first).every((b) => b.box && b.box.x > side.x + side.width)
  ) {
    let end = first;
    for (; end < out.length; end++) {
      const b = out[end];
      if (
        b?.pageIndex !== 1 ||
        b.kind !== "paragraph" ||
        !b.small ||
        !b.box ||
        Math.abs(b.box.x - side.x) > SAME_SIZE_TOL * side.width ||
        b.box.width > side.width * (1 + SAME_SIZE_TOL)
      )
        break;
    }
    if (end > first && out[end]?.pageIndex === 1 && (out[end]?.box?.x ?? 0) > side.x + side.width) {
      out.splice(start + 1, 0, ...out.splice(first, end - first));
      return out;
    }
  }
  for (let i = 0; i < out.length; i++) {
    const b = out[i] as Block;
    if (b.pageIndex >= FRONT_MATTER_PAGES) break;
    if (b.kind !== "paragraph" && b.kind !== "verse") continue;
    if (b.kind === "paragraph" && b.role) continue;
    const text = blockPlain(b);
    if (!text || text.length > LICENCE_MAX_CHARS) continue;
    if (LICENCE_CUES.filter((re) => re.test(text)).length < 3) continue;
    let to = -1;
    for (let j = i + 1; j < out.length && to < 0; j++) {
      const n = out[j] as Block;
      if (n.kind === "heading" && !OPENING.test(inlineText(n.content).trim())) to = j;
    }
    if (to < 0 || to === i + 1) continue;
    const rows =
      b.kind === "verse" ? b.rows.map(mergeMarks) : splitAtLines(b.content, b.lines ?? []);
    const note: ParagraphBlock = {
      kind: "paragraph",
      id: b.id,
      pageIndex: b.pageIndex,
      ...(b.box ? { box: b.box } : {}),
      ...(b.lines ? { lines: b.lines } : {}),
      content: rows.flatMap((r, k) => (k ? [{ kind: "break" as const }, ...r] : r)),
      small: true,
    };
    // A gap left where the box stood goes with it.
    const gapBefore = out[i - 1]?.kind === "scene-gap" ? 1 : 0;
    out.splice(to, 0, note);
    out.splice(i - gapBefore, 1 + gapBefore);
    i -= 1 + gapBefore;
  }
  return out;
}

// W-1662: two labels in a banner mark the columns of a short handout.
// The region order may have treated the left column as a floating inset.
export function panelColumns(blocks: Block[], lines: Line[]): Block[] {
  const title = blocks.find((b) => b.kind === "paragraph" && b.role === "title");
  if (
    title?.kind !== "paragraph" ||
    title.language ||
    !blocks.some((b) => b.kind === "figure" && b.caption?.some((c) => c.kind === "text" && c.href))
  )
    return blocks;
  const at = blocks.findIndex(
    (b) =>
      b.kind === "figure" &&
      b.float === "figure" &&
      !b.caption &&
      !b.href &&
      !b.alt &&
      lines.filter((l) => l.float === b.id).length === 2,
  );
  const banner = blocks[at];
  if (!banner?.box || at <= blocks.indexOf(title) || banner.pageMarkers?.length) return blocks;
  const [a, b] = lines.filter((l) => l.float === banner.id).sort((x, y) => x.box.x - y.box.x);
  if (
    !a ||
    !b ||
    a.dir === "rtl" ||
    b.dir === "rtl" ||
    Math.abs(a.baseline - b.baseline) > a.size ||
    a.box.x + a.box.width >= b.box.x
  )
    return blocks;
  const mid = banner.box.x + banner.box.width / 2;
  if (a.box.x + a.box.width > mid || b.box.x < mid || banner.box.height >= banner.box.width)
    return blocks;
  const rest = blocks.slice(at + 1);
  const left = rest.filter((o) => o.box && o.box.x + o.box.width < mid);
  const right = rest.filter((o) => o.box && o.box.x > mid);
  if (
    !left.length ||
    !right.length ||
    left.length + right.length !== rest.length ||
    rest.some((o) => o.kind === "heading")
  )
    return blocks;
  const heading = (l: Line, id: string): Block => ({
    kind: "heading",
    id,
    lines: [l],
    pageIndex: l.pageIndex,
    box: l.box,
    content: [{ kind: "text", text: l.text }],
    navLabel: l.text,
    source: "style",
    chapterStart: false,
    level: 2,
  });
  const byTop = (x: Block, y: Block) => (x.box?.y ?? 0) - (y.box?.y ?? 0);
  return [
    ...blocks.slice(0, at).map(
      (o): Block =>
        o === title
          ? {
              kind: "heading",
              id: title.id,
              content: title.content,
              pageIndex: title.pageIndex,
              lines: title.lines,
              box: title.box,
              pageMarkers: title.pageMarkers,
              align: title.align === "left" ? undefined : title.align,
              level: 1,
              source: "style",
              chapterStart: false,
              navLabel: inlineText(title.content),
            }
          : o,
    ),
    heading(a, banner.id),
    ...left.sort(byTop),
    heading(b, `${banner.id}-right`),
    ...right.sort(byTop),
  ];
}
