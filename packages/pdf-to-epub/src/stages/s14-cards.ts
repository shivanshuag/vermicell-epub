import type { Block, Box, Inline, Line, PageLines, ParagraphBlock } from "../types.ts";
import { blockText } from "./s18-inlines.ts";

type Sheet = Pick<PageLines, "index" | "width" | "height" | "paths">;

// W-1703: identical full-width cuts meeting a vertical cut on both sides
// of a duplex sheet. The lower panels turn over around the vertical axis.
function cut(p: Sheet, em: number) {
  const rules = (p.paths ?? []).filter((r) => r.stroke && !r.fill).map((r) => r.box);
  const divider = rules.find(
    (b) =>
      b.width === 0 &&
      Math.abs(b.x - p.width / 2) < em &&
      b.y > p.height / 2 &&
      b.y + b.height >= p.height - em,
  );
  if (!divider) return;
  return rules.find(
    (b) =>
      b.height === 0 &&
      b.x <= em &&
      b.x + b.width >= p.width - em &&
      Math.abs(b.y - divider.y) < em,
  )?.y;
}

function writeIns(blocks: Block[], boxes: Box[]) {
  const labels = blocks.filter((b) => b.kind === "verse");
  const rows: { line: Line; content: Inline[]; id: string }[] = [];
  for (const b of labels) {
    if (!b.lines || b.lines.length !== b.rows.length) return;
    for (const [i, line] of b.lines.entries()) {
      const content = b.rows[i];
      if (!content || line.dir !== "rtl") return;
      rows.push({ line, content, id: b.id });
    }
  }
  // Match each short line to the nearest field centre. A wrapped label can
  // straddle two stanzas. Reject any missing field or ambiguous left edge.
  const fields: ParagraphBlock[] = [];
  const used = new Set<string>();
  for (const { line, content, id } of rows) {
    const box = line.box;
    const dist = (b: Box) => Math.abs(b.y + b.height / 2 - box.y - box.height / 2);
    const nearest = boxes.reduce((a, b) => (dist(a) < dist(b) ? a : b));
    const gap = box.x - nearest.x - nearest.width;
    if (gap < 0 || gap > nearest.height * 2 || dist(nearest) > box.height) return;
    const index = boxes.indexOf(nearest);
    if (index === fields.length) {
      const fieldId = used.has(id) ? `${id}-field-${index}` : id;
      used.add(id);
      fields.push({
        kind: "paragraph",
        id: fieldId,
        pageIndex: line.pageIndex,
        box,
        lines: [line],
        content: content.slice(),
        fields: ["text"],
        align: "right",
      });
    } else {
      const field = fields[index];
      if (!field || index !== fields.length - 1 || !field.lines) return;
      field.lines.push(line);
      field.content.push({ kind: "text", text: " " }, ...content);
    }
  }
  const first = labels[0];
  if (
    !first ||
    fields.length !== boxes.length ||
    labels.some((b, i) => blocks[blocks.indexOf(first) + i] !== b || !used.has(b.id))
  )
    return;
  blocks.splice(blocks.indexOf(first), labels.length, ...fields);
  return true;
}

export function pairCards(blocks: Block[], pages: Sheet[], em: number) {
  const [front, back] = pages;
  if (
    pages.length !== 2 ||
    !front ||
    !back ||
    Math.abs(front.width - back.width) > 1 ||
    Math.abs(front.height - back.height) > 1
  )
    return;
  const top = cut(front, em),
    reverse = cut(back, em);
  if (!top || !reverse || Math.abs(top - reverse) > em) return;
  const mid = back.width / 2;
  const boxes = (back.paths ?? [])
    .filter((p) => p.stroke && !p.fill)
    .map((p) => p.box)
    .filter(
      (b) =>
        b.y > reverse && b.x > mid && b.width > mid / 2 && b.height >= em / 2 && b.height <= 2 * em,
    )
    .sort((a, b) => a.y - b.y);
  const first = boxes[0];
  if (
    !first ||
    boxes.length < 2 ||
    boxes.some(
      (b, i) =>
        Math.abs(b.x - first.x) > 1 ||
        Math.abs(b.width - first.width) > 1 ||
        (i > 0 && (boxes[i - 1]?.y ?? 0) + b.height > b.y),
    )
  )
    return;
  const left: Block[] = [],
    right: Block[] = [],
    leftBack: Block[] = [],
    rightBack: Block[] = [],
    body: Block[] = [];
  for (const b of blocks) {
    const isFront = b.pageIndex === front.index;
    if (!b.box || b.box.y < (isFront ? top : reverse - 2 * em)) {
      body.push(b);
      continue;
    }
    if (
      b.pageMarkers?.length ||
      (b.kind !== "paragraph" && b.kind !== "heading" && b.kind !== "verse") ||
      (b.kind === "verse" ? b.rows.flat() : b.content).some((i) => i.kind === "page")
    )
      return;
    if (b.box.x < mid && b.box.x + b.box.width > mid) return;
    const panels = isFront ? (b.box.x < mid ? left : right) : b.box.x < mid ? leftBack : rightBack;
    panels.push(b);
  }
  const a = leftBack[0],
    b = rightBack[0];
  if (
    !a ||
    !b ||
    !left.length ||
    !right.length ||
    blockText(a) !== blockText(b) ||
    !writeIns(rightBack, boxes)
  )
    return;
  blocks.splice(0, blocks.length, ...body, ...right, ...leftBack, ...left, ...rightBack);
  return true;
}
