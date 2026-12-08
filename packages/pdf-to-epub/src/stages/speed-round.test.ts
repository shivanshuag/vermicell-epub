// Speed round: the faster code must give exactly what the code it replaced gave. Each test runs
// the old version (kept here) and the new one on the same inputs and compares the results.

import { describe, expect, it } from "vitest";
import { run } from "../../test/lines.ts";
import {
  BASELINE_TOL,
  SMALLCAPS_MAX_RATIO,
  SMALLCAPS_MIN_RATIO,
  SUPSUB_MIN_SHIFT_EM,
} from "../constants.ts";
import type { Run } from "../types.ts";
import { fontFamily, markSmallCaps } from "./s2-smallcaps.ts";
import { nonSpace } from "./s16-floats.ts";
import { CASED } from "./scripts.ts";

/** A small seeded random number generator, so a failure can be reproduced. */
function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe("nonSpace", () => {
  it("counts as the regular expression did, for every UTF-16 unit", () => {
    for (let c = 0; c < 0x10000; c++) {
      const t = `a${String.fromCharCode(c)}b`;
      expect(nonSpace(t), `U+${c.toString(16)}`).toBe(t.replace(/\s/g, "").length);
    }
    for (const t of ["", "  ", "x\u{1d465} y", "　漢字 ", "a b\tc\r\n"])
      expect(nonSpace(t)).toBe(t.replace(/\s/g, "").length);
  });
});

// The W-109 code before the speed round: every run against every other run.
const UPPER_RUN = /^[\p{Lu}\p{M}\s.,;:'’&-]*\p{Lu}[\p{Lu}\p{M}\s.,;:'’&-]*$/u;
function oldMostlyCased(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  const cased = letters.filter((c) => CASED.test(c)).length;
  return cased > 0 && cased >= letters.length / 2;
}
function oldNeighbour(run: Run, runs: Run[]): Run | undefined {
  const family = fontFamily(run.font);
  let best: Run | undefined;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const other of runs) {
    if (other === run || other.size <= run.size) continue;
    if (!oldMostlyCased(other.text)) continue;
    if (Math.abs(other.baseline - run.baseline) >= BASELINE_TOL * run.size) continue;
    if (other.font !== run.font && fontFamily(other.font) !== family) continue;
    const dist = Math.max(0, other.x - (run.x + run.width), run.x - (other.x + other.width));
    if (dist > 2 * other.size) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = other;
    }
  }
  return best;
}
function oldMarkSmallCaps(runs: Run[], bodySize?: number): Run[] {
  const out = runs.map((r) => ({ ...r, style: { ...r.style } }));
  for (const run of out) {
    const neighbour = oldNeighbour(run, out);
    if (run.style.smallCaps) {
      run.capSize = neighbour?.size ?? bodySize ?? run.size;
      continue;
    }
    if (!neighbour || !UPPER_RUN.test(run.text)) continue;
    // Changed in WP-BO (W-109): a capital set off its neighbour's baseline is a script.
    if (Math.abs(run.baseline - neighbour.baseline) > SUPSUB_MIN_SHIFT_EM * neighbour.size)
      continue;
    const ratio = run.size / neighbour.size;
    if (ratio >= SMALLCAPS_MIN_RATIO && ratio <= SMALLCAPS_MAX_RATIO) {
      run.style.smallCaps = true;
      run.capSize = neighbour.size;
    }
  }
  return out;
}

describe("W-109 small caps, indexed", () => {
  const texts = ["THE", "Morning", "ACME", "漢字", "x", "A.B.", "ÉTÉ", "word", "", "ii", "Q"];
  const fonts = ["Minion-Regular", "MinionSC", "Minion-Italic", "Times", "f1"];
  it("marks the same runs with the same sizes as before, on random pages", () => {
    const rnd = random(7);
    for (let trial = 0; trial < 400; trial++) {
      const runs: Run[] = [];
      const n = 1 + Math.floor(rnd() * 40);
      for (let i = 0; i < n; i++) {
        const size = [7, 7.5, 8, 10, 10, 12, Number.NaN][Math.floor(rnd() * 7)] as number;
        // Few rows, so baselines tie and sit just inside and outside the tolerance.
        const baseline =
          rnd() < 0.03
            ? Number.NaN
            : 100 +
              12 * Math.floor(rnd() * 4) +
              ([0, 0, 0.5, 6, 7.99, -8, 8.01][Math.floor(rnd() * 7)] as number);
        const r = run(texts[Math.floor(rnd() * texts.length)] as string, rnd() * 300, baseline, {
          size,
          font: fonts[Math.floor(rnd() * fonts.length)] as string,
        });
        r.style.smallCaps = rnd() < 0.15;
        runs.push(r);
      }
      const body = rnd() < 0.5 ? 10 : undefined;
      expect(markSmallCaps(runs, body)).toEqual(oldMarkSmallCaps(runs, body));
    }
  });
});
