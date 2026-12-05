// W-132 decision log, for measuring only. Set PDF_TO_EPUB_W132_LOG to a folder and every
// decision lands in <folder>/log.jsonl, with small PNGs of the picture's own pixels (turned as
// the page draws them), its box on the page drawing and the page. Off (the
// default), it costs one look-up per document.

import { downscaleRgba, encodePng } from "../epub/png.ts";
import type { Box } from "../types.ts";

type Rgba = { data: Uint8ClampedArray; width: number; height: number };

export interface ShownEntry {
  page: number;
  id: string;
  box: Box;
  decision: "kept" | "crop" | "dropped";
  /** What the comparison with the page found (rule A may still drop a "same" or "differs"). */
  shown?: "same" | "differs" | "blank";
  /** Rule A: share of the raw pixels off their main colour. */
  off?: number;
  /** Drawn mirrored or by quarter turns: the placement axes as signs. */
  orient?: number[];
  /** Drawn at another angle or sheared. */
  slanted?: boolean;
  /** Checked on a small decode of the JPEG. */
  encoded?: boolean;
  /** W-133: the clip trimmed it (cut to a rectangle, or a shape). */
  clip?: "rect" | "shape";
  /** A crop: the page's text lines inside the box (drawn in, and also written as text). */
  textLines?: number;
  /** W-134: the share of the drawn box's ink outside the page's text lines. */
  besideText?: number;
}

export interface ShownLog {
  record(
    entry: ShownEntry,
    page: { width: number; height: number },
    own: Rgba | undefined,
    drawn: Rgba | undefined,
  ): Promise<void>;
  /** A crop's size, [width, height, bytes], as drawn now and at the earlier scale. */
  crop(entry: {
    page: number;
    id: string;
    now: number[] | null;
    was: number[] | null;
  }): Promise<void>;
}

let cached: ShownLog | null | undefined;

export function shownLog(): ShownLog | undefined {
  if (cached === undefined) {
    const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
      ?.env;
    const dir = env?.PDF_TO_EPUB_W132_LOG;
    cached = dir ? folderLog(dir) : null;
  }
  return cached ?? undefined;
}

function folderLog(dir: string): ShownLog {
  const fsName = "node:fs";
  const fs = import(/* @vite-ignore */ fsName) as Promise<typeof import("node:fs")>;
  const pagesSaved = new Set<number>();
  let n = 0;
  return {
    async crop(entry) {
      const { appendFileSync, mkdirSync } = await fs;
      mkdirSync(dir, { recursive: true });
      appendFileSync(`${dir}/crops.jsonl`, `${JSON.stringify(entry)}\n`);
    },
    async record(entry, page, own, drawn) {
      const { appendFileSync, mkdirSync, writeFileSync } = await fs;
      mkdirSync(dir, { recursive: true });
      const files: Record<string, string> = {};
      {
        const stem = `p${entry.page + 1}-${++n}`;
        const png = (img: Rgba, side: number, name: string) => {
          const s = downscaleRgba(img.data, img.width, img.height, side);
          writeFileSync(`${dir}/${name}`, encodePng(s.data, s.width, s.height));
          files[name.split("-").pop()?.replace(".png", "") ?? name] = name;
        };
        if (own && own.width > 0 && own.height > 0) png(own, 320, `${stem}-own.png`);
        if (drawn) {
          const sx = drawn.width / page.width;
          const sy = drawn.height / page.height;
          const x0 = Math.max(0, Math.round(entry.box.x * sx));
          const y0 = Math.max(0, Math.round(entry.box.y * sy));
          const x1 = Math.min(drawn.width, Math.round((entry.box.x + entry.box.width) * sx));
          const y1 = Math.min(drawn.height, Math.round((entry.box.y + entry.box.height) * sy));
          if (x1 > x0 && y1 > y0) {
            const w = x1 - x0;
            const crop = new Uint8ClampedArray(w * (y1 - y0) * 4);
            for (let y = y0; y < y1; y++)
              crop.set(
                drawn.data.subarray((y * drawn.width + x0) * 4, (y * drawn.width + x1) * 4),
                (y - y0) * w * 4,
              );
            png({ data: crop, width: w, height: y1 - y0 }, 320, `${stem}-box.png`);
          }
          const pageName = `p${entry.page + 1}-page.png`;
          if (!pagesSaved.has(entry.page)) {
            pagesSaved.add(entry.page);
            const s = downscaleRgba(drawn.data, drawn.width, drawn.height, 320);
            writeFileSync(`${dir}/${pageName}`, encodePng(s.data, s.width, s.height));
          }
          files.page = pageName;
        }
      }
      appendFileSync(
        `${dir}/log.jsonl`,
        `${JSON.stringify({ ...entry, page: entry.page, files })}\n`,
      );
    },
  };
}
