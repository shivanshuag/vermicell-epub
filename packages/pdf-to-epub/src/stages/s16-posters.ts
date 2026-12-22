// W-1680…1682. Some illustrated one-page documents have an explicit panel structure.
// Keep the general flow unless the whole page can be accounted for, including the pictures.
import { FLOAT_RENDER_SCALE, MAX_IMAGE_PX } from "../constants.ts";
import type { EpubImage } from "../epub/model.ts";
import type { Block, Box, Line, PageLines, PageRenderer } from "../types.ts";
import { applyMask, padBox, union } from "./s16-floats.ts";
import { encodeImage } from "./s16-images.ts";

const right = (b: Box) => b.x + b.width;
const bottom = (b: Box) => b.y + b.height;
const cx = (b: Box) => b.x + b.width / 2;
const cy = (b: Box) => b.y + b.height / 2;
const down = (a: Line, b: Line) => Math.round(a.box.y) - Math.round(b.box.y) || a.box.x - b.box.x;
const words = (lines: Line[]) =>
  lines
    .map((l) => l.text.trim())
    .join(" ")
    .replace(/(\p{L}-) (?=\p{Ll})/gu, "$1");
const caps = (l: Line) => /\p{Lu}/u.test(l.text) && !/\p{Ll}/u.test(l.text);

function columns(lines: Line[], centered = false) {
  const left = (l: Line) => (centered ? cx(l.box) - l.size / 2 : l.box.x);
  const groups: Line[][] = [];
  let end = -Infinity;
  for (const l of [...lines].sort((a, b) => left(a) - left(b))) {
    if (left(l) > end) groups.push([]);
    groups.at(-1)?.push(l);
    end = Math.max(end, centered ? cx(l.box) + l.size / 2 : right(l.box));
  }
  return groups.map((g) => g.sort(down));
}

class Poster {
  blocks: Block[] = [];
  crops: { id: string; box: Box; mask: Box[] }[] = [];
  title?: string;
  text(lines: Line[], level = 0) {
    if (!lines.length) return;
    const text = words(lines);
    const base = {
      id: `panel-${this.blocks.length}`,
      pageIndex: 0,
      box: union(lines.map((l) => l.box)),
      lines,
      content: [{ kind: "text" as const, text }],
    };
    this.blocks.push(
      level
        ? { ...base, kind: "heading", level, navLabel: text, chapterStart: false, source: "style" }
        : { ...base, kind: "paragraph" },
    );
  }
  paragraphs(lines: Line[]) {
    let group: Line[] = [];
    for (const l of lines.sort(down)) {
      const prev = group.at(-1);
      if (prev && l.box.y > bottom(prev.box) + prev.size / 2) {
        this.text(group);
        group = [];
      }
      group.push(l);
    }
    this.text(group);
  }
  picture(
    box: Box,
    alt: string,
    lines: Line[] = [],
    mask: Box[] = [],
    width = 1,
    caption = words(lines),
  ) {
    const id = `art-${this.crops.length}`;
    this.crops.push({ id, box, mask });
    this.blocks.push({
      kind: "figure",
      pageIndex: 0,
      id,
      imageId: id,
      box,
      alt,
      width,
      lines,
      caption: caption ? [{ kind: "text", text: caption }] : undefined,
    });
  }
}

// W-1680. Require parallel, disjoint rulers that repeat vertically and have a
// numbered heading above each. The deepest row must contain annotated plots.
const MIN_PANELS = 3;
const MIN_RULES = 4;
function ruled(page: PageLines) {
  const rows = new Map<number, Box[]>();
  for (const { box, stroke } of page.paths ?? []) {
    if (!stroke || box.height > 1 || box.width <= 1) continue;
    const y = Math.round(box.y);
    const row = rows.get(y) ?? [];
    rows.set(y, row);
    row.push(box);
  }
  const sets = new Map<string, Box[][]>();
  for (const row of rows.values()) {
    if (row.length < MIN_PANELS) continue;
    row.sort((a, b) => a.x - b.x);
    const key = row.map((b) => [Math.round(b.x), Math.round(b.width)].join(",")).join("/");
    const set = sets.get(key) ?? [];
    sets.set(key, set);
    set.push(row);
  }
  const grid = [...sets.values()].find((s) => s.length >= MIN_RULES);
  if (!grid) return;
  const rulers = grid[0];
  if (!rulers?.[0] || !rulers[1]) return;
  const leftmost = rulers[0];
  const ys = grid.map((row) => row[0]?.y ?? 0).sort((a, b) => a - b);
  const first = ys[0],
    last = ys.at(-1),
    plots = ys.at(-2);
  if (
    first === undefined ||
    last === undefined ||
    plots === undefined ||
    last - plots < (last - first) / 2
  )
    return;
  const gap = (rulers[1].x - right(leftmost)) / 2;
  if (
    gap <= 0 ||
    rulers.some((r, i) => {
      const prev = rulers[i - 1];
      return prev && right(prev) + gap > r.x;
    })
  )
    return;
  const heads = page.lines
    .filter(
      (l) =>
        bottom(l.box) <= first &&
        first - bottom(l.box) < l.size &&
        /\p{L}.*\d+$/u.test(l.text.trim()),
    )
    .sort((a, b) => a.box.x - b.box.x);
  if (
    !heads[0] ||
    heads.length !== rulers.length ||
    heads.some(
      (h, i) =>
        !rulers[i] ||
        Number(h.text.trim().match(/\d+$/)?.[0]) !== i + 1 ||
        cx(h.box) < rulers[i].x ||
        cx(h.box) > right(rulers[i]),
    )
  )
    return;
  const out = new Poster();
  const head = heads[0];
  const before = page.lines.filter((l) => cy(l.box) < head.box.y);
  const intro = columns(before);
  const title = intro.shift();
  if (!title || !intro.length || title.some((l) => l.size <= head.size)) return;
  out.title = words(title);
  out.text(title, 1);
  for (const col of intro) {
    if (col[0] && col[0].size >= head.size) out.text(col.splice(0, 1), 2);
    out.paragraphs(col);
  }
  const foot = page.lines.find((l) => l.box.y > last && l.box.width > leftmost.width * 2);
  if (!foot) return;
  const footer = page.lines.filter((l) => l.box.y >= foot.box.y - foot.size * 2);
  for (const [i, r] of rulers.entries()) {
    const h = heads[i];
    if (!h) return;
    const x = r.x - gap,
      end = right(r) + gap;
    const within = (n: number) => n >= x && n < end;
    const inPanel = page.lines.filter(
      (l) => within(cx(l.box)) && cy(l.box) > first && !footer.includes(l),
    );
    const turned = page.rotated.filter((l) => within(l.x));
    const axis = turned.find((l) => l.y > plots && l.y < last && Math.abs(l.angle ?? 0) === 90);
    const photos = page.images.map((a) => a.box).filter((b) => within(cx(b)));
    const top = photos.filter((b) => b.y < first && bottom(b) > h.box.y);
    const lower = photos.filter((b) => cy(b) > last);
    if (!axis || !top.length || !lower.length) return;
    out.text([h], 2);
    const photo = union(top);
    const next = inPanel
      .filter((l) => right(l.box) > photo.x && l.box.x < right(photo))
      .sort(down)[0];
    if (next) photo.height = Math.min(photo.height, next.box.y - photo.y + next.size / 6);
    out.picture(photo, h.text, [], [], Math.min(1, photo.width / r.width));
    for (const [k, y] of ys.slice(1, -1).entries()) {
      const row = inPanel.filter((l) => cy(l.box) >= (ys[k] ?? first) && cy(l.box) < y);
      if (!row.length) return;
      out.text(columns(row).flat());
    }
    // W-1681. The wide prose that introduces each plot is taller than its keys
    // and ticks. Crop through the outer gutter, including overhanging labels.
    const band = inPanel.filter((l) => cy(l.box) >= plots && cy(l.box) < last).sort(down);
    const size = band[0]?.size;
    if (!size || !band[0] || band[0].box.width < r.width / 2) return;
    let count = 0;
    while (band.length) {
      const prose: Line[] = [],
        labels: Line[] = [];
      while (band[0] && band[0].size >= size) prose.push(...band.splice(0, 1));
      while (band[0] && band[0].size < size) labels.push(...band.splice(0, 1));
      const tail = prose.at(-1);
      if (!tail || !labels.some((l) => /\d/.test(l.text))) return;
      out.text(prose);
      const y = bottom(tail.box);
      const stop = band[0]?.box.y ?? Math.max(...labels.map((l) => bottom(l.box))) + size / 4;
      const alt = [
        h.text,
        ...(axis.y >= y && axis.y < stop ? [axis.text] : []),
        ...labels.filter((l) => /\p{L}/u.test(l.text)).map((l) => l.text),
      ];
      out.picture({ x, y, width: end - x, height: stop - y }, alt.join(" — "), labels);
      count++;
    }
    if (count < 2) return;
    // The photo, frame and shadow may be separate overlapping PDF images.
    // Preserve the montage once, along with both straight and tilted captions.
    const captions = inPanel.filter((l) => cy(l.box) >= last);
    const labels = [
      ...captions.map((l) => ({ x: l.box.x, y: l.box.y, size: l.size, text: l.text })),
      ...turned.filter((l) => l.y >= last),
    ].sort((a, b) => (Math.abs(a.x - b.x) < 3 * Math.max(a.size, b.size) ? a.y - b.y : a.x - b.x));
    const strip = union(lower);
    strip.height = Math.min(strip.height, ...footer.map((l) => l.box.y - strip.y));
    const description = labels.map((l) => l.text).join(" ") || h.text;
    out.picture(strip, description, captions, [], Math.min(1, strip.width / r.width), description);
  }
  for (const l of footer.sort(down)) out.text([l]);
  return out;
}

// W-1682. A wide illustrated panel beside a full-height sidebar, with a
// marked map and parallel outcome columns below it. The small labels at the
// markers are part of the map even where they run beside the adjoining prose.
const MIN_MARKS = 3;
function infographic(page: PageLines) {
  const back = page.images
    .map((a) => a.box)
    .find(
      (b) =>
        b.width > page.width / 2 &&
        b.height > page.height / 2 &&
        right(b) < page.width &&
        bottom(b) < page.height,
    );
  if (!back) return;
  const fills =
    page.paths?.filter((p) => p.fill && p.box.y >= bottom(back)).map((p) => p.box) ?? [];
  const map = fills.find((b) => b.height > b.width && b.height > (page.height - bottom(back)) / 2);
  if (!map) return;
  const marks = fills.filter(
    (b) =>
      Math.round(b.width) === Math.round(b.height) &&
      cx(b) >= map.x &&
      cx(b) <= right(map) &&
      cy(b) >= map.y &&
      cy(b) <= bottom(map),
  );
  if (marks.length < MIN_MARKS || new Set(marks.map((b) => Math.round(b.height))).size !== 1)
    return;
  const lead = page.lines.filter((l) => cy(l.box) < back.y);
  const side = page.lines.filter((l) => l.box.x >= right(back) && cy(l.box) >= back.y);
  const main = page.lines.filter((l) => cy(l.box) >= back.y && l.box.x < right(back));
  const low = main.filter((l) => cy(l.box) >= bottom(back));
  const high = main.filter((l) => cy(l.box) < bottom(back));
  const atMark = (l: Line, b: Box) =>
    Math.abs(cy(l.box) - cy(b)) < b.height &&
    Math.min(Math.abs(l.box.x - right(b)), Math.abs(right(l.box) - b.x)) < b.width * 1.5;
  const labels = low.filter((l) => marks.some((b) => atMark(l, b)));
  if (
    !marks[0] ||
    !labels[0] ||
    labels.length !== marks.length ||
    marks.some((b) => !labels.some((l) => atMark(l, b)))
  )
    return;
  const labelSize = labels[0].size;
  const floor = low.filter((l) => !labels.includes(l));
  const note = floor.filter((l) => l.size < labelSize);
  const lower = columns(floor.filter((l) => !note.includes(l)));
  if (note.length && !note.some((l) => /^[*†‡]/u.test(l.text.trim()))) return;
  const [reach, ...comparisons] = lower;
  const label = comparisons[0]?.[0];
  if (!reach || comparisons.length < 2 || !label || !caps(label)) return;
  if (comparisons.some((col) => col[0]?.text !== label.text)) return;
  const out = new Poster();
  out.paragraphs(lead);
  const em = high[0]?.size;
  if (!em || !lead.length) return;
  const heads = high.filter((l) => l.box.y < back.y + 3 * em && caps(l));
  const titles = columns(heads);
  if (titles.length !== 2 || !titles[1]?.[0]) return;
  const split = titles[1][0].box.x;
  for (const [i, head] of titles.entries()) {
    out.text(head, 1);
    const zone = high.filter((l) => !heads.includes(l) && cx(l.box) < split === (i === 0));
    const counts = zone.filter((l) => l.size > em && /^\d+$/u.test(l.text));
    if (!i) {
      const [left, rightCount] = counts;
      if (
        !left ||
        !rightCount ||
        counts.length !== 2 ||
        Math.abs(left.baseline - rightCount.baseline) > em
      )
        return;
      const edge = Math.max(...head.map((l) => right(l.box)));
      const participants = zone.filter((l) => l.box.x < edge);
      const detail = participants.filter(
        (l) => l.box.width > Math.abs(cx(left.box) - cx(rightCount.box)),
      );
      const stacks = columns(
        participants.filter((l) => !detail.includes(l)),
        true,
      );
      if (stacks.filter((g) => g.some((l) => counts.includes(l))).length !== 2) return;
      out.text(stacks.flat());
      out.paragraphs(detail);
      for (const stack of columns(
        zone.filter((l) => !participants.includes(l)),
        true,
      ))
        out.paragraphs(stack);
    } else {
      for (const stack of columns(zone, true)) out.paragraphs(stack);
    }
  }
  out.paragraphs(reach);
  const area = union([map, ...labels.map((l) => l.box), ...marks]);
  const crop = padBox(area, marks[0].width / 2);
  crop.height = Math.min(crop.height, page.height - crop.y);
  out.picture(
    crop,
    labels.map((l) => l.text).join(", "),
    labels,
    reach.map((l) => l.box),
  );
  for (const col of [...comparisons, side]) {
    const heading: Line[] = [];
    while (col[0] && caps(col[0])) {
      const prev = heading.at(-1);
      if (prev && col[0].box.y - bottom(prev.box) >= col[0].size) break;
      heading.push(...col.splice(0, 1));
    }
    if (!heading.length) return;
    out.text(heading, 1);
    out.paragraphs(col);
    if (col === comparisons.at(-1)) out.text(note.sort(down));
  }
  const logos = page.images.filter((a) => a.box.x >= right(back) && a.box.y >= bottom(back));
  for (const logo of logos) out.picture(logo.box, "", [], [], 0.35);
  return out;
}

export async function posterFlow(page: PageLines, render: PageRenderer, overTime: () => boolean) {
  if (!page.images.length || !page.paths?.length || page.lines.some((l) => l.dir === "rtl")) return;
  const ruledPage = ruled(page);
  const plan = ruledPage ?? infographic(page);
  if (!plan) return;
  const used = plan.blocks.flatMap((b) => b.lines ?? []);
  if (used.length !== page.lines.length || new Set(used).size !== page.lines.length) return;
  const images: Record<string, EpubImage> = {};
  for (const { id, box, mask } of plan.crops) {
    if (overTime() || !(box.width > 0 && box.height > 0)) return;
    const scale = Math.min(FLOAT_RENDER_SCALE, MAX_IMAGE_PX / Math.max(box.width, box.height));
    const raw = await render(page.index, { box, scale, raw: true });
    if (!raw?.rgba) return;
    if (mask.length) applyMask(raw.rgba, box, mask, []);
    const image = encodeImage(raw);
    if (!image) return;
    const ext = image.mediaType === "image/jpeg" ? "jpg" : "png";
    images[id] = { href: `images/${id}.${ext}`, mediaType: image.mediaType, bytes: image.bytes };
  }
  const rules: Record<string, number> = ruledPage
    ? { "W-1680": 1, "W-1681": plan.crops.length }
    : { "W-1682": 1 };
  return {
    blocks: plan.blocks,
    images,
    title: plan.title,
    rules,
  };
}
