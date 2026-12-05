// WP-H round: a scrambled book needs fewer split sentences to give up (W-251).
import { describe, expect, it } from "vitest";
import { line, para } from "../../test/stream.ts";
import type { Line, PageLines } from "../types.ts";
import { joinHealth, orderHealth, qualityGate } from "./s17-quality.ts";

describe("W-251 a book read out of order gives up on fewer split sentences (WP-H)", () => {
  // One column of 16 lines, drawn top to bottom, each its own paragraph in the book.
  const texts = (split: number) =>
    Array.from({ length: 16 }, (_, k) =>
      k === split ? `this sentence ${k} goes on` : `Line ${k} ends with a stop.`,
    );
  const column = (t: string[]): Line[] =>
    t.map((text, k) => {
      const l = line(text, 50, 100 + 12 * k, { width: 150 });
      return { ...l, runs: l.runs.map((r) => ({ ...r, order: k })) };
    });
  const page = (lines: Line[]) => [{ index: 0, lines } as unknown as PageLines];
  const gate = (lines: Line[], blocks: ReturnType<typeof para>[]) =>
    qualityGate({ blocks, extractedChars: 1, pages: 1, hasStructure: true, lines: page(lines) });

  it("gives up when most lines are out of order and one paragraph in 16 is split (should fire)", () => {
    // Read bottom to top: line 8 has no stop and line 7, after it, opens in lower case.
    const t = texts(8);
    t[7] = "and line 7 ends with a stop.";
    const lines = column(t);
    const blocks = [...lines].reverse().map((l) => para([l]));
    expect(joinHealth(blocks).brokenFraction).toBeGreaterThan(0.05);
    expect(joinHealth(blocks).brokenFraction).toBeLessThan(0.1);
    const order = orderHealth(page(lines), blocks);
    expect(order.broken).toBeGreaterThan(0.5 * order.joins);
    expect(gate(lines, blocks).giveUp?.rule).toBe("W-251");
  });

  it("ships the same split share when the lines keep the PDF's order (should not fire)", () => {
    const t = texts(7);
    t[8] = "and line 8 ends with a stop.";
    const lines = column(t);
    const blocks = lines.map((l) => para([l]));
    expect(joinHealth(blocks).brokenFraction).toBeGreaterThan(0.05);
    expect(gate(lines, blocks).giveUp).toBeUndefined();
  });
});
