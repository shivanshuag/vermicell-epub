import type { Block, Line, PageLines, RawImage } from "../types.ts";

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
  return page.images.find(
    ({ box: b, mask }) =>
      !mask &&
      b.width >= page.width * SCENE_MIN_SHARE &&
      b.height >= page.height * SCENE_MIN_SHARE &&
      b.y < divider.baseline &&
      b.y + b.height > divider.baseline &&
      (text.every((l) => l.box.x >= b.x + b.width) ||
        text.every((l) => l.box.x + l.box.width <= b.x)),
  );
}

const isDivider = (line: Line) => /^(?:[•●⁕✦✶*]\s*){2,}$/u.test(line.text.trim());

/** W-1620. Require both the language pair on the cover and a matching translation
 * credit. This distinguishes languages with the same script, including Latin. */
export function markParallelText(blocks: Block[], pages: PageLines[]): number {
  if (!pages[0]?.lines.some((l) => /^[\p{L} -]+\s*\/\s*English$/iu.test(l.text.trim()))) return 0;
  const credit = pages.at(-1)?.lines.find((l) => /\btranslated by\b/i.test(l.text));
  const code = credit?.text.match(/\(([a-z]{2,3})\)/u)?.[1];
  if (!code) return 0;
  let count = 0;
  for (const page of pages) {
    const image = sceneImage(page);
    if (!image) continue;
    const divider = page.lines.find(isDivider);
    if (!divider) continue;
    for (const block of blocks) {
      if (block.pageIndex !== page.index || block.kind !== "paragraph" || !block.lines?.length)
        continue;
      if (block.lines.every((l) => l.baseline < divider.baseline)) block.language = code;
      else if (block.lines.every((l) => l.baseline > divider.baseline)) block.language = "en";
    }
    count++;
  }
  return count;
}
