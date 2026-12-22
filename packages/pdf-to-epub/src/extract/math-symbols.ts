import { SUPSUB_MIN_SHIFT_EM, SUPSUB_SIZE_RATIO } from "../constants.ts";
import type { RawItem } from "../types.ts";

// W-1720: simple math fonts sometimes assign printable Latin codes to
// unrelated symbols. Check both the typesetting and the actual ink.
export function restoreMathSymbols(
  items: RawItem[],
  outline: (font: string, ch: string) => Float32Array | undefined,
) {
  const cache = new Map<string, boolean>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i],
      next = items[i + 1];
    if (
      !item ||
      !next ||
      (item.text !== ":" && item.text !== "d") ||
      item.font === next.font ||
      item.angle ||
      next.angle ||
      item.dir !== "ltr" ||
      next.dir !== "ltr"
    )
      continue;
    const tol = item.size * 0.02;
    if (Math.abs(item.x + item.width - next.x) >= tol) continue;
    if (item.text === ":") {
      const left = items[i - 1];
      if (
        !left ||
        left.angle ||
        left.dir !== "ltr" ||
        left.font !== next.font ||
        !/\d$/.test(left.text) ||
        !/^\d/.test(next.text) ||
        Math.abs(left.x + left.width - item.x) >= tol ||
        Math.abs(left.baseline - item.baseline) >= tol ||
        Math.abs(next.baseline - item.baseline) >= tol
      )
        continue;
    } else if (
      !/^[\p{L}\p{N}]/u.test(next.text) ||
      next.size > item.size * SUPSUB_SIZE_RATIO ||
      next.baseline - item.baseline < item.size * SUPSUB_MIN_SHIFT_EM ||
      next.baseline - item.baseline > item.size / 2
    )
      continue;
    const key = item.font + item.text;
    if (!cache.has(key)) {
      const path = outline(item.font, item.text);
      cache.set(key, !!path && matches(path, item.text));
    }
    if (cache.get(key)) item.text = item.text === ":" ? "." : "δ";
  }
}

type Point = { x: number; y: number };
// PDF.js DrawOPS in em units. Use endpoints, not the curves' control points.
// Unknown operations and malformed or missing paths provide no evidence.
function matches(path: Float32Array, ch: string): boolean {
  const contours: Point[][] = [];
  for (let i = 0; i < path.length; ) {
    const op = path[i++];
    if (op === 4) continue;
    if (op === 0) contours.push([]);
    else if (op === 2) i += 4;
    else if (op !== 1) return false;
    const points = contours.at(-1),
      x = path[i++],
      y = path[i++];
    if (!points || x === undefined || y === undefined || !Number.isFinite(x + y)) return false;
    points.push({ x, y });
  }
  const [outer, counter] = contours;
  if (!outer || outer.length < 4) return false;
  const top = Math.max(...outer.map((p) => p.y)),
    bottom = Math.min(...outer.map((p) => p.y));
  if (Math.abs(bottom) > 0.04) return false;
  if (ch === ":") {
    const width = Math.max(...outer.map((p) => p.x)) - Math.min(...outer.map((p) => p.x));
    const height = top - bottom;
    return (
      contours.length === 1 &&
      height > 0.04 &&
      height < 0.18 &&
      width > 0.7 * height &&
      width < 1.4 * height
    );
  }
  if (contours.length !== 2 || !counter || counter.length < 4 || top < 0.5 || top > 0.9)
    return false;
  const rim = Math.max(...counter.map((p) => p.y));
  const left = Math.min(...counter.map((p) => p.x)),
    right = Math.max(...counter.map((p) => p.x));
  if (
    rim < 0.45 * top ||
    rim > 0.7 * top ||
    right - left < 0.12 ||
    Math.min(...counter.map((p) => p.y)) > 0.1
  )
    return false;
  // A delta's stroke doubles back to the left above its bowl and then
  // curls down to the right. An italic d's rising stem stays on the right.
  const middle = (right + left) / 2;
  const hook = outer.filter((p) => p.y > rim + (top - rim) / 3);
  return (
    hook.some((p) => p.x < middle && p.y < top - 0.04) &&
    hook.some((p) => p.x > right && p.y < top - 0.06) &&
    hook.some((p) => p.y === top && p.x > middle && p.x < right)
  );
}
