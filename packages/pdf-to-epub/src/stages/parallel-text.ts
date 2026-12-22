import type { Block, Line, PageLines, RawImage } from "../types.ts";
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
  if (count) markTitles(blocks, cover, end, code);
  return count;
}
