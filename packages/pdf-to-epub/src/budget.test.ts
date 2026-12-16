import { describe, expect, it } from "vitest";
import {
  BROWSER_WALL_CAP_MS,
  MAX_SECONDS_PER_PAGE,
  MIN_BUDGET_PAGES,
  WALL_CAP_FACTOR,
} from "./constants.ts";
import { errorText, timeBudgetMs, timeBudgetSpent, timeCapPassed } from "./index.ts";

describe("W-1280 the time budget where only wall time is known", () => {
  it("is CPU time per page where the runtime reports CPU time (unchanged)", () => {
    expect(timeBudgetMs(372, true)).toBe(372 * MAX_SECONDS_PER_PAGE * 1000);
    expect(timeBudgetMs(3, true)).toBe(MIN_BUDGET_PAGES * MAX_SECONDS_PER_PAGE * 1000);
  });

  it("keeps the wall-clock cap beside the CPU budget (unchanged)", () => {
    const cpu = timeBudgetMs(372, true);
    expect(timeBudgetSpent(WALL_CAP_FACTOR * cpu + 1, 0, 0, cpu)).toBe(true);
    expect(timeBudgetSpent(WALL_CAP_FACTOR * cpu - 1, 0, 0, cpu)).toBe(false);
  });

  it("is one hour of wall time where it does not, whatever the page count (should fire)", () => {
    expect(BROWSER_WALL_CAP_MS).toBe(60 * 60 * 1000);
    for (const pages of [3, 372, 5000])
      expect(timeBudgetMs(pages, false)).toBe(BROWSER_WALL_CAP_MS);
    const wall = timeBudgetMs(372, false);
    // A short book slowed far past four seconds a page in a background tab carries on...
    expect(timeBudgetSpent(30 * 60 * 1000, undefined, undefined, wall)).toBe(false);
    // ...and runaway work still stops at the hour.
    expect(timeBudgetSpent(BROWSER_WALL_CAP_MS + 1, undefined, undefined, wall)).toBe(true);
  });

  it("takes the caller's cap where there is no CPU clock, and ignores it where there is", () => {
    expect(timeBudgetMs(372, false, 10_000)).toBe(10_000);
    expect(timeBudgetMs(372, true, 10_000)).toBe(372 * MAX_SECONDS_PER_PAGE * 1000);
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

describe("W-1283 the figure stage stops at the hard cap only", () => {
  it("lets a CPU overrun finish where CPU time is reported, not one past the wall cap", () => {
    const cpu = timeBudgetMs(52, true);
    expect(timeBudgetSpent(cpu, 2 * cpu, 0, cpu)).toBe(true);
    expect(timeCapPassed(cpu, true, cpu)).toBe(false);
    expect(timeCapPassed(WALL_CAP_FACTOR * cpu + 1, true, cpu)).toBe(true);
  });

  it("is the long wall cap where only wall time is known", () => {
    const wall = timeBudgetMs(52, false);
    expect(timeCapPassed(BROWSER_WALL_CAP_MS - 1, false, wall)).toBe(false);
    expect(timeCapPassed(BROWSER_WALL_CAP_MS + 1, false, wall)).toBe(true);
  });
});
