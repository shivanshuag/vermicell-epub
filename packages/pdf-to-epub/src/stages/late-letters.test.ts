import { describe, expect, it } from "vitest";
import type { Line, LineRun } from "../types.ts";
import { readLateLetters } from "./late-letters.ts";

const run = (text: string, font: string): LineRun =>
  ({ text, font, gapBefore: "none", style: {}, dir: "ltr" }) as unknown as LineRun;
const page = (index: number, ...runs: LineRun[]) => ({
  index,
  lines: [{ runs, text: runs.map((r) => r.text).join("") } as unknown as Line],
  rotated: [],
});
const late = [{ font: "f1", given: "a", text: "α" }];

describe("W-2397: letters that a later page explains", () => {
  it("puts right the font's letters on the pages before (should fire)", () => {
    const pages = [page(0, run("a", "f1"), run("1 cat", "f2")), page(1, run("b", "f1"))];
    expect(readLateLetters(pages, late, 2)).toBe(1);
    expect(pages[0]?.lines[0]?.text).toBe("α1 cat");
    expect(pages[1]?.lines[0]?.text).toBe("b");
  });

  it("leaves the page itself and those after it (should not fire)", () => {
    const pages = [page(2, run("a", "f1"))];
    expect(readLateLetters(pages, late, 2)).toBe(0);
    expect(pages[0]?.lines[0]?.text).toBe("a");
  });
});
