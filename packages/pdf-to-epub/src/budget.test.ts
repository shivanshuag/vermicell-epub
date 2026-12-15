import { describe, expect, it } from "vitest";
import { MAX_SECONDS_PER_PAGE, MIN_BUDGET_PAGES, WALL_CAP_FACTOR } from "./constants.ts";
import { errorText, timeBudgetMs, timeBudgetSpent } from "./index.ts";

describe("W-1280 the time budget where only wall time is known", () => {
  it("is CPU time per page where the runtime reports CPU time (unchanged)", () => {
    expect(timeBudgetMs(372, true)).toBe(372 * MAX_SECONDS_PER_PAGE * 1000);
    expect(timeBudgetMs(3, true)).toBe(MIN_BUDGET_PAGES * MAX_SECONDS_PER_PAGE * 1000);
  });

  it("is the wall-clock cap where it does not (should fire)", () => {
    const wall = timeBudgetMs(372, false);
    expect(wall).toBe(WALL_CAP_FACTOR * 372 * MAX_SECONDS_PER_PAGE * 1000);
    // A book slowed past one second a page in a background tab carries on...
    expect(timeBudgetSpent(400_000, undefined, undefined, wall)).toBe(false);
    // ...and runaway work still stops at the cap.
    expect(timeBudgetSpent(wall + 1, undefined, undefined, wall)).toBe(true);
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
