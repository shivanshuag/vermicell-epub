// W-2127: the text layer of a scan, painted under the scan's picture. A reading program sets every
// word in its own font, in a size taken from the height of the word's letters ("a" is small, "had"
// large) and with its foot at the word's lowest ink. None of that is the print's.

import type { FontInfo, RawItem } from "../types.ts";

/** W-2127: neighbouring words of a line whose sizes differ: this share says sizes are per word. */
const UNEVEN_SHARE = 0.25;
/** W-2127: a line within this share of the page's size is set in it. */
const PAGE_SIZE_TOL = 0.4;
/** W-2127: words of a line this near each other (share of the size) are one run of text. */
const WORD_SPACE_EM: [number, number] = [0.15, 1];

const median = (values: Array<[value: number, weight: number]>) => {
  const sorted = [...values].sort((a, b) => a[0] - b[0]);
  const half = sorted.reduce((n, [, w]) => n + w, 0) / 2;
  let seen = 0;
  for (const [value, weight] of sorted) {
    seen += weight;
    if (seen >= half) return value;
  }
  return 0;
};

/** One size, one baseline and one run of text for each line of a layer whose words have their own. */
export function evenScanLayer(items: RawItem[], fonts: Record<string, FontInfo>): RawItem[] {
  const own = items.filter((i) => fonts[i.font]?.unseen && i.angle === 0 && i.text.trim());
  const lines: RawItem[][] = [];
  let uneven = 0;
  let pairs = 0;
  for (const item of own) {
    const line = lines.at(-1);
    const last = line?.at(-1);
    const size = Math.max(item.size, last?.size ?? 0);
    if (line && last && Math.abs(item.baseline - last.baseline) < size / 2 && item.x > last.x) {
      pairs++;
      if (Math.abs(item.size - last.size) > 0.1 * size) uneven++;
      line.push(item);
    } else lines.push([item]);
  }
  if (!pairs || uneven < UNEVEN_SHARE * pairs) return items;
  const weigh = (of: RawItem[], key: "size" | "baseline") =>
    median(of.map((i) => [i[key], i.text.trim().length]));
  const page = weigh(own, "size");
  const even = new Map<RawItem, RawItem | undefined>();
  for (const line of lines) {
    const read = weigh(line, "size");
    const size = Math.abs(read - page) <= PAGE_SIZE_TOL * page ? page : read;
    const baseline = weigh(line, "baseline");
    // The words of a line are one text: the space between two of them is no gap between columns.
    let run: RawItem | undefined;
    for (const i of line) {
      const gap = run ? (i.x - run.x - run.width) / size : Number.NaN;
      const spaced = run && (/\s$/.test(run.text) || /^\s/.test(i.text));
      if (run && gap >= (spaced ? 0 : WORD_SPACE_EM[0]) && gap <= WORD_SPACE_EM[1]) {
        run.text = `${run.text.trimEnd()} ${i.text.trimStart()}`;
        run.width = i.x + i.width - run.x;
        even.set(i, undefined);
        continue;
      }
      run = { ...i, size, baseline, y: baseline - size, height: size };
      even.set(i, run);
    }
  }
  return items.flatMap((i) => (even.has(i) ? (even.get(i) ?? []) : [i]));
}
