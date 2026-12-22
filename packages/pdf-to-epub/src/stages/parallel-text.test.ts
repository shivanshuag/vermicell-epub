import { describe, expect, it } from "vitest";
import { line, page } from "../../test/lines.ts";
import { renderBlocks } from "../epub/xhtml.ts";
import type { Block } from "../types.ts";
import { markParallelText } from "./parallel-text.ts";
import { slideDeck, slidePage } from "./s4-book-triage.ts";
import { detectFurniture } from "./s5-furniture.ts";

const spread = (index: number, separator = "• • •") =>
  page(index, [line("小鳥", 420, 100), line(separator, 540, 150), line("Bird", 420, 200)], {
    width: 720,
    height: 480,
    images: [
      {
        id: String(index),
        pixelWidth: 600,
        pixelHeight: 600,
        box: { x: 40, y: 40, width: 300, height: 300 },
      },
    ],
  });

describe("W-1620 parallel illustrated passages", () => {
  it("keeps separate scenes with matching dimensions and still rejects a presentation", () => {
    for (const parallel of [false, true]) {
      const pages = Array.from({ length: 12 }, (_, i) => spread(i, parallel ? "•••" : "Next"));
      const slides = pages.map((p) => ({ ...slidePage(p), size: 32 }));
      expect(slideDeck(slides, { creator: "PowerPoint" })?.code).toBe(
        parallel ? undefined : "slides",
      );
      expect(Object.keys(detectFurniture(pages).images)).toHaveLength(parallel ? 0 : pages.length);
    }
  });

  it("uses the translation credit even where the script alone is ambiguous", () => {
    const p = spread(1);
    const pages = [
      page(0, [line("Cantonese / English", 420, 100)]),
      p,
      page(2, [line("Translated by: Lee (yue)", 420, 100)]),
    ];
    const blocks: Block[] = p.lines.map((l, i) => ({
      kind: "paragraph",
      id: String(i),
      pageIndex: 1,
      lines: [l],
      content: [{ kind: "text", text: l.text }],
    }));
    expect(markParallelText(blocks, pages)).toBe(1);
    const html = renderBlocks(blocks, { images: {}, language: "en" });
    expect(html).toContain('xml:lang="yue" dir="ltr">小鳥');
    expect(html).toContain('xml:lang="en" dir="ltr">Bird');
  });
});
