/** Headings that are none go back to text, in place and as they are printed (W-2272 and after). */

import type { Block, HeadingBlock, Inline, ParagraphBlock } from "../types.ts";
import { demote } from "./s14-headings.ts";

/** A block's own text, bold again where its line opens in bold: a text all bold carries no style. */
export function asPrinted(h: HeadingBlock | ParagraphBlock): Inline[] {
  const first = h.lines?.[0]?.runs.find((r) => r.text.trim());
  if (!first?.style.bold) return h.content;
  return h.content.map((x) =>
    x.kind === "text" ? { ...x, style: { ...x.style, bold: true } } : x,
  );
}

/** Makes these headings text again and returns the contents list without them. */
export function takeBack<T extends { target: string }>(
  blocks: Block[],
  nav: T[],
  gone: ReadonlySet<string>,
): T[] {
  if (!gone.size) return nav;
  const whole = new Map<string, Block | undefined>();
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading" || !gone.has(b.id)) continue;
    // A head cut off the paragraph it opens (W-1305) goes back to its start.
    const next = blocks[i + 1];
    if (b.className === "run-in" && next?.kind === "paragraph" && next.id === `${b.id}-r`) {
      const content = [...asPrinted(b), { kind: "text" as const, text: " " }, ...next.content];
      whole.set(b.id, { ...next, id: b.id, content });
      whole.set(next.id, undefined);
      continue;
    }
    const bold = b.lines?.every((l) => l.runs.every((r) => !r.text.trim() || r.style.bold));
    blocks[i] = demote(b, bold ? "bold" : undefined);
  }
  if (whole.size)
    blocks.splice(
      0,
      blocks.length,
      ...blocks.flatMap((b) => (whole.has(b.id) ? (whole.get(b.id) ?? []) : b)),
    );
  return nav.filter((e) => !gone.has(e.target));
}
