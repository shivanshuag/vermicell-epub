// Hand-made pages for the cases pdf-lib's standard fonts cannot draw (ligatures, Hebrew,
// combining marks).

import type { ItemsPage, RawItem } from "../src/types.ts";

/** An item at baseline `baseline`, `x`, with a width of roughly half an em per character. */
export function item(
  text: string,
  x: number,
  baseline: number,
  extra: Partial<RawItem> = {},
): RawItem {
  const size = extra.size ?? 10;
  return {
    text,
    x,
    y: baseline - 0.8 * size,
    width: extra.width ?? [...text].length * size * 0.5,
    height: size,
    baseline,
    size,
    angle: 0,
    font: "f1",
    dir: "ltr",
    ...extra,
  };
}

export function itemsPage(items: RawItem[]): ItemsPage {
  return {
    entry: "items",
    index: 0,
    width: 420,
    height: 595,
    items,
    fonts: { f1: { id: "f1", name: "Times-Roman" } },
    images: [],
    links: [],
  };
}
