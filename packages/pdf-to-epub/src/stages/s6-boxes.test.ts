import { describe, expect, it } from "vitest";
import { line, run } from "../../test/lines.ts";
import { pieceMetrics } from "./s6-boxes.ts";

describe("W-380 piece metrics", () => {
  it("a piece of another stream takes its own size and baseline", () => {
    const quote = run("been talking about it", 20, 342, { size: 13, width: 70 });
    const body = run("louder voice.", 126, 342.5, { size: 8.8, width: 51 });
    const merged = line("", 0, 342, { runs: [quote, body] });
    expect(merged.size).toBe(13);
    expect(pieceMetrics(merged, [body])).toEqual({ size: 8.75, baseline: 342.5 });
  });

  it("a piece in the line's own size keeps the line's metrics", () => {
    const a = run("left side text", 20, 100, { size: 10 });
    const b = run("right side", 200, 100.4, { size: 10.5 });
    const l = line("", 0, 100, { runs: [a, b] });
    expect(pieceMetrics(l, [b])).toEqual({ size: l.size, baseline: l.baseline });
  });
});
