/**
 * W-2272 (new in WP-HX): who speaks is no heading.
 *
 * An interview or a transcript prints each speaker's name or initials with a colon ("LK:",
 * "Isabel:") on a line of its own, in bold, over what they say, and a contents list of the book was
 * filled with them. Speakers take turns: their labels follow each other with no other heading
 * between, come back after another's, and in no fixed order. An article's labels ("Methods:",
 * "Results:") come in one order, and a field of each piece ("Summary:") only returns by itself.
 */

import type { Block, HeadingBlock, Inline } from "../types.ts";
import { demote, inlinesText } from "./s14-headings.ts";

/** A name or initials ("St2:") before a colon, and nothing after it; "Excerpt 2:" is neither. */
const LABEL = /^\p{Lu}(?:[\p{L}\p{M}.'’ -]{0,24}|\p{L}{0,2}\d)[:：]$/u;
const LABEL_MAX_WORDS = 3;
/** Speakers whose labels come back after another's before the labels are turns. */
const RETURNING = 2;

const textOf = (h: HeadingBlock) =>
  inlinesText([...(h.label ?? []), ...h.content])
    .replace(/\s+/gu, " ")
    .trim();

/** A label's own text, bold again where its line opens in bold: a heading's text carries no style. */
function asPrinted(h: HeadingBlock): Inline[] {
  const first = h.lines?.[0]?.runs.find((r) => r.text.trim());
  if (!first?.style.bold) return h.content;
  return h.content.map((x) =>
    x.kind === "text" ? { ...x, style: { ...x.style, bold: true } } : x,
  );
}

/** The labels of a run of headings, if they are turns of a talk. */
function speakers(run: string[]): Set<string> | undefined {
  const back = new Set(
    run.filter((t, i) => run.slice(0, i).lastIndexOf(t) < i - 1 && run.indexOf(t) < i),
  );
  if (back.size < RETURNING) return undefined;
  const after = new Map<string, Set<string>>();
  for (const [i, t] of run.entries())
    if (i > 0)
      after.set(run[i - 1] as string, (after.get(run[i - 1] as string) ?? new Set()).add(t));
  return [...after.values()].some((s) => s.size > 1) ? new Set(run) : undefined;
}

export function speakerLabels<T extends { target: string }>(
  blocks: Block[],
  nav: T[],
  fire: (rule: string, n?: number) => void,
): T[] {
  const heads = blocks.filter((b): b is HeadingBlock => b.kind === "heading");
  const names = new Set<string>();
  const runs: string[][] = [];
  let run: string[] = [];
  for (const h of [...heads, undefined]) {
    const text = h && h.source !== "tags" ? textOf(h) : "";
    if (LABEL.test(text) && text.split(" ").length <= LABEL_MAX_WORDS) {
      run.push(text);
      continue;
    }
    if (run.length) runs.push(run);
    for (const name of speakers(run) ?? []) names.add(name);
    run = [];
  }
  // Who speaks once ("Hill:") in a run with a known speaker is a speaker too.
  for (let known = 0; known < names.size; ) {
    known = names.size;
    for (const r of runs) if (r.some((t) => names.has(t))) for (const t of r) names.add(t);
  }
  if (!names.size) return nav;
  const gone = new Set<string>();
  const whole = new Map<string, Block | undefined>();
  for (const [i, b] of blocks.entries()) {
    if (b.kind !== "heading" || b.source === "tags" || !names.has(textOf(b))) continue;
    gone.add(b.id);
    // A label cut off the paragraph it opens (W-1305) goes back to its start.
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
  fire("W-2272", gone.size);
  return nav.filter((e) => !gone.has(e.target));
}
