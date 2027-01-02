import type { Block, Inline } from "../types.ts";
import type { NavEntry } from "./s14-headings.ts";

// W-2613. S9 and S12 can join short contents entries, even across a page turn.
// Only after link placement can we verify each whole line against the reader's nav.
export function restoreNavLines(blocks: Block[], nav: NavEntry[]): number {
  const labels = new Map<string, string>();
  const collect = (entries: NavEntry[]) => {
    for (const entry of entries) {
      labels.set(`#${entry.target}`, entry.label);
      collect(entry.children);
    }
  };
  collect(nav);
  let count = 0;
  for (const b of blocks) {
    if (
      b.kind !== "paragraph" ||
      !b.lines ||
      b.lines.length < 2 ||
      !b.content.some((i) => i.kind === "text" && i.href)
    )
      continue;
    const seen = new Set<string>();
    const out: Inline[] = [];
    let space = false;
    const matches = b.content.every((i) => {
      if (i.kind === "page") {
        out.push(i);
        return true;
      }
      if (i.kind !== "text") return false;
      if (!i.href && !i.text.trim() && seen.size && !space) {
        out.push({ kind: "break" });
        space = true;
        return true;
      }
      if (
        !i.href ||
        seen.has(i.href) ||
        (seen.size && !space) ||
        labels.get(i.href) !== i.text ||
        b.lines?.[seen.size]?.text.trim() !== i.text
      )
        return false;
      seen.add(i.href);
      out.push(i);
      space = false;
      return true;
    });
    if (matches && !space && seen.size === b.lines.length) {
      b.content = out;
      count += seen.size - 1;
    }
  }
  return count;
}
