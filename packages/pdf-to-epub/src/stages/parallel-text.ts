import type { Block, Inline, Line, PageLines, RawImage } from "../types.ts";
import type { NavEntry } from "./s14-headings.ts";
import { inlineText } from "./s18-inlines.ts";

const SCENE_MIN_SHARE = 1 / 3;

interface IllustratedPage {
  width: number;
  height: number;
  lines: Line[];
  images?: RawImage[];
}

/** W-1620: a scene fills one side of a landscape page beside two passages. */
export function sceneImage(page: IllustratedPage): RawImage | undefined {
  if (page.width <= page.height || !page.images?.length) return;
  const divider = page.lines.find(isDivider);
  if (!divider) return;
  const text = page.lines.filter((l) => /\p{L}/u.test(l.text));
  if (
    !text.some((l) => l.baseline < divider.baseline) ||
    !text.some((l) => l.baseline > divider.baseline)
  )
    return;
  const opening = text[0];
  if (!opening) return;
  return page.images.find(
    ({ box: b, mask }) =>
      !mask &&
      b.height >= page.height * SCENE_MIN_SHARE &&
      b.y < divider.baseline &&
      // Long passages can run beyond the picture. In this case require a
      // shared top edge and an illustration spanning a third of the short side.
      ((b.width >= page.width * SCENE_MIN_SHARE && b.y + b.height > divider.baseline) ||
        (b.width >= page.height * SCENE_MIN_SHARE &&
          Math.abs(b.y - opening.box.y) < opening.size / 2)) &&
      (text.every((l) => l.box.x >= b.x + b.width) ||
        text.every((l) => l.box.x + l.box.width <= b.x)),
  );
}

const isDivider = (line: Line) => /^(?:[•●⁕✦✶*]\s*){2,}$/u.test(line.text.trim());

const compact = (s: string) => s.normalize("NFKC").replace(/\s+/gu, "");

// The two titles may wrap differently on the cover. Only trust a division
// independently confirmed by two consecutive title lines in the credits.
function markTitles(blocks: Block[], cover: PageLines, end: PageLines, code: string) {
  const top = cover.lines[0];
  if (!top) return;
  const title = compact(
    cover.lines
      .filter((l) => l.size === top.size)
      .map((l) => l.text)
      .join(""),
  );
  const first = end.lines.findIndex((l, i) => {
    const next = end.lines[i + 1];
    return next && next.size === l.size && compact(l.text + next.text) === title;
  });
  const left = end.lines[first],
    right = end.lines[first + 1];
  if (!left || !right) return;
  const a = compact(left.text),
    b = compact(right.text);
  if (!a || !b || a === b) return;
  const language = (s: string) => (compact(s) === a ? code : compact(s) === b ? "en" : undefined);
  for (const [i, block] of blocks.entries()) {
    if (block.pageIndex !== cover.index && block.pageIndex !== end.index) continue;
    if (block.kind === "verse") {
      block.rowLanguages = block.rows.map((row) => language(inlineText(row)));
    } else if (block.kind === "heading" || block.kind === "paragraph") {
      const text = inlineText(block.content);
      const lang = language(text);
      if (lang) block.language = lang;
      // An unstyled title pair can have been joined as a single paragraph.
      // Split only a verbatim match, keeping its page marker on the first.
      if (block.kind !== "paragraph" || compact(text) !== title) continue;
      const last = block.content.at(-1);
      if (last?.kind !== "text" || last.href || text !== last.text) continue;
      const split = Array.from(text.matchAll(/\s+/gu)).find(
        (m) => compact(text.slice(0, m.index)) === a,
      );
      if (!split) continue;
      const translated = {
        ...block,
        id: `${block.id}-translation`,
        language: "en",
        pageMarkers: undefined,
        content: [{ ...last, text: text.slice(split.index + split[0].length) }],
      };
      block.content = [
        ...block.content.slice(0, -1),
        { ...last, text: text.slice(0, split.index) },
      ];
      block.language = code;
      blocks.splice(i + 1, 0, translated);
    }
  }
}

/** W-1620. Require both the language pair on the cover and a matching translation
 * credit. This distinguishes languages with the same script, including Latin. */
export function markParallelText(
  blocks: Block[],
  pages: PageLines[],
  insideScene?: Set<string>,
  nav: NavEntry[] = [],
): number {
  const cover = pages[0],
    end = pages.findLast((p) => p.lines.length > 0);
  if (
    !cover ||
    !end ||
    !cover.lines.some((l) => /^[\p{L} -]+(?:\([\p{L} -]+\)\s*)?\/\s*English$/iu.test(l.text.trim()))
  )
    return 0;
  const credit = end.lines.find((l) => /\btranslated by\b/i.test(l.text));
  const code = credit?.text.match(/\(([a-z]{2,3})\)/u)?.[1];
  if (!code) return 0;
  let count = 0;
  for (const page of pages) {
    const scene = sceneImage(page);
    if (!scene) continue;
    const divider = page.lines.find(isDivider);
    if (!divider) continue;
    // Tall glyphs can put the first line just above the image and leave
    // the picture in the middle of its passage. Move only the exact scene.
    const first = blocks.findIndex((b) => b.pageIndex === page.index);
    const figure = blocks.findIndex(
      (b) =>
        b.pageIndex === page.index &&
        b.kind === "figure" &&
        b.box?.x === scene.box.x &&
        b.box.y === scene.box.y &&
        b.box.width === scene.box.width &&
        b.box.height === scene.box.height,
    );
    if (
      first >= 0 &&
      figure > first &&
      blocks.slice(first, figure).every((b) => b.pageIndex === page.index)
    ) {
      blocks.splice(first, 0, ...blocks.splice(figure, 1));
    }
    for (const block of blocks) {
      if (block.pageIndex !== page.index || !block.lines?.length) continue;
      const language = block.lines.every((l) => l.baseline < divider.baseline)
        ? code
        : block.lines.every((l) => l.baseline > divider.baseline)
          ? "en"
          : undefined;
      if (!language) continue;
      if (block.kind === "verse") block.rowLanguages = block.rows.map(() => language);
      if (block.kind === "paragraph" || block.kind === "heading") block.language = language;
      // A centered scene passage is body matter. A title-page classification
      // would start the body at the divider and strand the first language.
      if (block.kind === "paragraph" && block.className === "title-page" && !block.role)
        delete block.className;
      // A short translation styled like a heading must stay with its picture.
      if (block.kind === "heading" && block.source === "style") insideScene?.add(block.id);
    }
    count++;
  }
  if (count) {
    markTitles(blocks, cover, end, code);
    restoreMarkOrder(blocks, pages, code, nav);
  }
  return count;
}

// Some shaping engines emit pre-base glyphs in paint order. Require orphan
// signs on independent pages and reject mixed logical/visual encodings.
function restoreMarkOrder(blocks: Block[], pages: PageLines[], code: string, nav: NavEntry[]) {
  const entries = (list: NavEntry[]): NavEntry[] =>
    list.flatMap((n) => [n, ...entries(n.children)]);
  const listed = entries(nav);
  const gurmukhi =
    pages.filter((p) => p.lines.some((l) => /(?:^|\s)ਿ[ਕ-ਹਖ਼-ਫ਼]/u.test(l.text))).length >= 2 &&
    !pages.some((p) => p.lines.some((l) => /ਿ(?![ਕ-ਹਖ਼-ਫ਼])/u.test(l.text)));
  const arabic =
    pages.filter((p) => p.lines.some((l) => /(?:^|\s)[ً-ٕ]+[ء-يٱ-ۓ]/u.test(l.text))).length >= 2 &&
    !pages.some((p) =>
      p.lines.some((l) =>
        l.runs.some(
          (r) => /[ً-ٕ]/u.test(r.text) && (r.dir !== "rtl" || !/^[ً-ٕ]+[ء-يٱ-ۓ][^ً-ٕ]*$/u.test(r.text)),
        ),
      ),
    );
  if (!gurmukhi && !arabic) return;
  // A zero-width overprint can truncate the measured width of an alef.
  // Compare the distance to the preceding letter with an intact advance
  // in this font before undoing an inferred gap.
  const advances = new Map<string, number>();
  if (arabic) {
    for (const page of pages)
      for (const line of page.lines)
        for (const r of line.runs) {
          if (/^[اأ]$/u.test(r.text) && r.dir === "rtl")
            advances.set(r.font, Math.max(advances.get(r.font) ?? 0, r.width / r.size));
        }
  }
  for (const block of blocks) {
    const repair = (content: Inline[]) => {
      for (const span of content) {
        if (span.kind !== "text" || span.href) continue;
        if (gurmukhi) span.text = span.text.replace(/ਿ([ਕ-ਹਖ਼-ਫ਼]਼?)/gu, "$1ਿ");
        if (arabic)
          span.text = joinOverprints(span.text, block.lines ?? [], advances)
            .replace(/([ً-ٕ]+)(لا|[ء-يٱ-ۓ])/gu, (_, m: string, l: string) =>
              l.length > 1 ? lamAlef(m) : l + m,
            )
            .normalize("NFC");
      }
    };
    if (block.kind === "verse") {
      block.rows.forEach((row, i) => {
        if (block.rowLanguages?.[i] === code) repair(row);
      });
    } else if (
      (block.kind === "paragraph" || block.kind === "heading") &&
      block.language === code
    ) {
      const before = inlineText(block.content);
      repair(block.content);
      if (block.kind === "heading" && block.navLabel === before)
        block.navLabel = inlineText(block.content);
      // The contents list was made from the headings before this repair.
      for (const n of listed)
        if (n.target === block.id && n.label === before) n.label = inlineText(block.content);
    }
  }
}

/**
 * W-1743: the ligature of lam and alef with its marks. A hamza is the alef's, with one vowel (a
 * kasra only when the hamza is under it); the other marks are the lam's.
 */
function lamAlef(marks: string): string {
  const hamza = /[ٕٔ]/u.exec(marks)?.[0];
  if (!hamza) return `ل${marks}ا`;
  const rest = marks.replace(hamza, "");
  const vowel = (hamza === "\u0655" ? /ِ/u : /[َُ]/u).exec(rest)?.[0] ?? "";
  return `ل${rest.replace(vowel, "")}ا${hamza}${vowel}`;
}

function joinOverprints(text: string, lines: Line[], advances: Map<string, number>) {
  for (const [i, line] of lines.entries()) {
    // A detached final letter can land on the preceding line when the
    // next run's bounding box spans both that letter and its punctuation.
    const last = line.runs.at(-1),
      first = lines[i + 1]?.runs[0];
    const split = first?.text.match(/^([ً-ٕ]+[ء-يٱ-ۓ]) (\p{P})$/u);
    if (
      last &&
      first &&
      split &&
      last.gapBefore === "space" &&
      /^[ء-يٱ-ۓ]$/u.test(last.text) &&
      last.baseline === first.baseline &&
      last.font === first.font &&
      last.x > first.x &&
      last.x + last.width < first.x + first.width
    ) {
      text = text.replace(` ${last.text} ${first.text}`, ` ${split[1]}${last.text}${split[2]}`);
    }
    // Zero-advance ASCII overstrikes inside touching RTL letters are
    // unmapped marks. Never discard a spacing symbol or guess its value.
    for (const [j, r] of line.runs.entries()) {
      const prev = line.runs[j - 1],
        next = line.runs[j + 1];
      const advance = (advances.get(r.font) ?? 0) * r.size;
      if (
        /^[ً-ٕ]*ا$/u.test(r.text) &&
        r.dir === "rtl" &&
        r.gapBefore === "space" &&
        prev?.dir === "rtl" &&
        prev.font === r.font &&
        /[ء-يٱ-ۓ]$/u.test(prev.text) &&
        r.width > 0 &&
        r.width < advance / 2 &&
        Math.abs(prev.x - r.x - advance) < r.size / 32
      ) {
        text = text.replace(`${prev.text} ${r.text}`, prev.text + r.text);
      }
      if (
        r.width !== 0 ||
        r.dir !== "ltr" ||
        r.gapBefore !== "space" ||
        !/^[!-~]$/u.test(r.text) ||
        !prev ||
        !next ||
        next.gapBefore !== "none" ||
        prev.dir !== "rtl" ||
        next.dir !== "rtl" ||
        prev.font !== r.font ||
        next.font !== r.font ||
        !/[ء-يٱ-ۓ]$/u.test(prev.text) ||
        !/^[ء-يٱ-ۓ]/u.test(next.text) ||
        r.x <= next.x ||
        r.x >= next.x + next.width ||
        Math.abs(prev.x - next.x - next.width) > r.size / 32
      )
        continue;
      text = text.replace(`${prev.text} ${r.text}${next.text}`, prev.text + next.text);
    }
  }
  return text;
}
