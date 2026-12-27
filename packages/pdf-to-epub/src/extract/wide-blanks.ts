// W-2394: spaces wider than the page.
//
// Some files give a space a move of thousands of units and take it back before the next word. The
// page looks right, but the space is then as wide as many pages, and every order by place that
// asks where an item ends goes wrong.

interface TextItem {
  str: string;
  transform: number[];
  width: number;
}

/** A blank's width where nothing follows it on its line (em). */
const BLANK_EM = 0.25;

/**
 * Ends each blank that is wider than the page where the next item of its line starts. The items
 * are changed in place.
 */
export function endWideBlanks(items: readonly object[], pageWidth: number) {
  const words = items.filter((e): e is TextItem => "str" in e);
  words.forEach((e, n) => {
    if (e.width <= pageWidth || e.str.trim()) return;
    const [a = 0, b = 0, c = 0, d = 0, x = 0, y = 0] = e.transform;
    // only level text is measured by its x
    if (a <= 0 || b !== 0) return;
    const size = Math.hypot(c, d);
    const next = words[n + 1]?.transform;
    const gap = next && next[5] === y ? (next[4] ?? 0) - x : 0;
    e.width = gap > 0 && gap <= pageWidth ? gap : BLANK_EM * size;
  });
}
