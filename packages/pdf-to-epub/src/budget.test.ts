import { afterEach, describe, expect, it, vi } from "vitest";
import { makePdf, type TextSpec } from "../test/pdf.ts";
import { WALL_CAP_MS } from "./constants.ts";
import { convertPdf, errorText, timeCapPassed } from "./index.ts";

describe("W-1880 one long cap, the same everywhere", () => {
  afterEach(() => vi.restoreAllMocks());

  it("is an hour of wall time, or the caller's own", () => {
    expect(WALL_CAP_MS).toBe(60 * 60 * 1000);
    expect(timeCapPassed(WALL_CAP_MS - 1)).toBe(false);
    expect(timeCapPassed(WALL_CAP_MS + 1)).toBe(true);
    expect(timeCapPassed(10_001, 10_000)).toBe(true);
  });

  const WORDS =
    "the rain fell in torrents all night and in the morning the river was high over the bank so that nobody could cross it before the water went down again".split(
      " ",
    );
  /** 20 lines of eight words that run on, `pitch` apart. */
  const text = (top: number, pitch: number, from: number): TextSpec[] =>
    Array.from({ length: 20 }, (_, i) => ({
      x: 60,
      y: top + pitch * i,
      size: 10,
      text: Array.from({ length: 8 }, (_, k) => WORDS[(from + 8 * i + k) % WORDS.length]).join(" "),
    }));
  // Ten pages of plain text, and one drawn as two texts whose lines take turns down the page:
  // read out of order, so kept as a picture in a second pass (W-450).
  const book = () =>
    makePdf([
      ...Array.from({ length: 10 }, (_, p) => ({ texts: text(60, 12, p) })),
      { texts: [...text(60, 24, 0), ...text(72, 24, 5)] },
    ]);

  it("makes the same book however much time the machine takes (should not fire)", async () => {
    const pdf = await book();
    const quick = await convertPdf(pdf);
    // Each look at a clock finds a minute of processor time and a second gone by.
    let looks = 0;
    const now = performance.now.bind(performance);
    vi.spyOn(performance, "now").mockImplementation(() => now() + 1000 * looks++);
    vi.spyOn(process, "cpuUsage").mockImplementation(() => ({ user: 6e7 * looks++, system: 0 }));
    const slow = await convertPdf(pdf);
    expect(quick.report.rules["W-450"]).toBe(1);
    expect(slow.gaveUp).toBeUndefined();
    expect(slow.epub).toEqual(quick.epub);
  });

  it("still ends a conversion that never would (should fire)", async () => {
    const pdf = await book();
    let looks = 0;
    vi.spyOn(performance, "now").mockImplementation(() => WALL_CAP_MS * looks++);
    const result = await convertPdf(pdf);
    expect(result.gaveUp?.code).toBe("timeout");
    expect(result.epub).toBeUndefined();
  });
});

describe("W-1281 an exception's warning says what it was", () => {
  it("adds the name and message to a stack of frames alone", () => {
    const err = new Error("out of memory");
    err.name = "InternalError";
    err.stack = "convertOnce, worker.js line 1\n";
    expect(errorText(err)).toBe("InternalError: out of memory\nconvertOnce, worker.js line 1\n");
  });

  it("keeps a stack that already starts with them, and non-errors as text", () => {
    const err = new RangeError("Array buffer allocation failed");
    expect(errorText(err)).toBe(err.stack);
    expect(errorText("boom")).toBe("boom");
  });
});
