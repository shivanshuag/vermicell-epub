// W-93: a photo journal can have a presentation's dimensions and typography.
// Require a caption outside the photograph, not text over a background.
import type { EpubImage } from "../epub/model.ts";
import type { Block, Box, Line, PageLines, PageRenderer } from "../types.ts";
import { encodeImage } from "./s16-images.ts";

function photo(p: PageLines) {
  const area = p.width * p.height;
  if (p.rotated.length) return;
  const large = p.images.filter((i) => !i.mask && i.box.width * i.box.height >= 0.55 * area);
  const box = large[0]?.box;
  if (
    large.length !== 1 ||
    !box ||
    box.x < 0 ||
    box.y < 0 ||
    box.x + box.width > p.width ||
    box.y + box.height > p.height
  )
    return;
  const title = p.lines.filter((l) => l.box.y + l.box.height / 2 < box.y);
  if (!title.length || title.length > 3 || !title.some((l) => /\p{L}/u.test(l.text))) return;
  const labels = p.lines.filter((l) => !title.includes(l));
  if (labels.length > 0 && labels.some((l) => l.box.width > box.width / 2)) return;
  if (
    labels.some(
      (l) =>
        l.box.y < box.y ||
        l.box.y + l.box.height > box.y + box.height ||
        l.box.x < box.x ||
        l.box.x + l.box.width > box.x + box.width,
    )
  )
    return;
  return { box, title, labels };
}

export function photoAlbum(pages: PageLines[]) {
  return pages.filter((p) => photo(p)).length > pages.length / 2;
}

const textOf = (lines: Line[]) =>
  lines
    .map((l) => l.text.trim())
    .join(" ")
    .replace(/\s+/gu, " ")
    .trim();

function paragraphs(lines: Line[]) {
  const groups: Line[][] = [];
  for (const l of lines) {
    const group = groups.at(-1);
    const prev = group?.at(-1);
    const dy = prev ? l.box.y - prev.box.y : 0;
    const bullet = /^[•▪◦‣]/u.test(l.text.trim());
    const inList = group?.some((row) => /^[•▪◦‣]/u.test(row.text.trim()));
    // Adjacent key and value on one row, or the continuation of a wrapped line.
    if (
      group &&
      prev &&
      !bullet &&
      (Math.abs(dy) < prev.size / 2 ||
        (dy > 0 &&
          dy <= (inList ? 1.65 : 1.4) * prev.size &&
          Math.abs(l.size - prev.size) < prev.size / 5 &&
          Math.abs(l.box.x - prev.box.x) < 2 * prev.size &&
          (!/[.!?]$/u.test(prev.text.trim()) || prev.box.width >= l.box.width)))
    )
      group.push(l);
    else groups.push([l]);
  }
  return groups;
}

export async function slideBlocks(pages: PageLines[], render: PageRenderer) {
  const blocks: Block[] = [];
  const images: Record<string, EpubImage> = {};
  const pictured: { pageIndex: number; rule: string }[] = [];
  const picturedLines: Line[] = [];
  let totalBytes = 0;
  for (const p of pages) {
    const pageIndex = p.index;
    const id = `slide-${pageIndex + 1}`;
    const scene = photo(p);
    const lines = p.lines.filter((l) => l.text.trim());
    const first = lines[0];
    const prose = !scene && first && lines.length >= 4 && !p.rotated.length;
    const title = scene?.title ?? (prose ? [first] : []);
    const label = textOf(title) || first?.text || String(pageIndex + 1);
    const picture = async (box: Box | undefined, alt: string, fullPage = false) => {
      const raw = await render(pageIndex, { box, scale: 1600 / p.width, format: "jpeg" });
      const encoded = raw && encodeImage(raw);
      if (!encoded) return false;
      // The writer must retain all image bytes until the ZIP is assembled.
      totalBytes += encoded.bytes.length;
      if (totalBytes > 64 * 1024 * 1024) return false;
      const imageId = `${id}-image`;
      images[imageId] = {
        ...encoded,
        href: `images/${imageId}.${encoded.mediaType === "image/jpeg" ? "jpg" : "png"}`,
      };
      blocks.push({
        kind: "figure",
        pageIndex,
        id: imageId,
        imageId,
        box: box ?? { x: 0, y: 0, width: p.width, height: p.height },
        float: "figure",
        width: 1,
        alt,
        fullPage,
      });
      return true;
    };
    if (title.length) {
      blocks.push({
        kind: "heading",
        id,
        pageIndex,
        level: 1,
        chapterStart: true,
        source: "style",
        navLabel: label,
        lines: title,
        content: [{ kind: "text", text: label }],
      });
    }
    if (scene) {
      if (!(await picture(scene.box, textOf(scene.labels) || label))) return;
      picturedLines.push(...scene.labels);
    } else if (prose) {
      for (const group of paragraphs(lines.slice(1))) {
        blocks.push({
          kind: "paragraph",
          pageIndex,
          id: `${id}-${blocks.length}`,
          lines: group,
          align: "left",
          content: [{ kind: "text", text: textOf(group) }],
        });
      }
      // Keep a slide with screenshots or diagrams available alongside the text.
      const artwork = p.images.filter(
        (i) => !i.mask && i.box.width * i.box.height > (p.width * p.height) / 12,
      );
      if (artwork.length) {
        const b = artwork[0]?.box;
        const separate =
          b &&
          artwork.length === 1 &&
          lines.every(
            ({ box: l }) =>
              l.x + l.width <= b.x ||
              l.x >= b.x + b.width ||
              l.y + l.height <= b.y ||
              l.y >= b.y + b.height,
          );
        if (!(await picture(separate ? b : undefined, label))) return;
      }
    } else {
      if (!(await picture(undefined, textOf(lines) || label, true))) return;
      picturedLines.push(...lines);
      pictured.push({ pageIndex, rule: "W-93" });
    }
  }
  return { blocks, images, pictured, picturedLines };
}
