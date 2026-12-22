// W-109 Small caps, detection (S2, before lines are built). A run is small caps when its font
// says so (W-59's name tokens, already in run.style.smallCaps, or a .sc/.smcp glyph suffix via
// W-108), or when it is synthetic: uppercase letters on the same baseline as full-size text,
// SMALLCAPS_MIN_RATIO…SMALLCAPS_MAX_RATIO of its size, in the same family. Each small-caps run
// gets capSize: the size it counts at for W-11, W-12, W-36c and book statistics.

import {
  BASELINE_TOL,
  SMALLCAPS_MAX_RATIO,
  SMALLCAPS_MIN_RATIO,
  SUPSUB_MIN_SHIFT_EM,
} from "../constants.ts";
import type { LineRun, PageLines, Run } from "../types.ts";
import { baseFontName } from "./fonts.ts";
import { lineText } from "./s2-characters.ts";
import { CASED } from "./scripts.ts";

const UPPER_RUN = /^[\p{Lu}\p{M}\s.,;:'’&-]*\p{Lu}[\p{Lu}\p{M}\s.,;:'’&-]*$/u;

/** The family part of a font name: "Minion-Italic", "MinionSC" and "Minion" all give "minion". */
export function fontFamily(name: string): string {
  return (
    baseFontName(name)
      .split(/[-,_ ]/)[0]
      ?.replace(/(SC|Caps|SmallCaps|Sc)$/u, "")
      .toLowerCase() ?? ""
  );
}

/**
 * Marks small-caps runs and sets their capSize. `bodySize` is B when known; a font-named
 * small-caps run with no full-size neighbour counts at B (or its own size without one).
 */
export function markSmallCaps(runs: Run[], bodySize?: number): Run[] {
  const out = runs.map((r) => ({ ...r, style: { ...r.style } }));
  const index = neighbourIndex(out);
  for (let k = 0; k < out.length; k++) {
    const run = out[k] as Run;
    // Only a font-named small-caps run or an all-capitals one needs its neighbour.
    if (!run.style.smallCaps && !UPPER_RUN.test(run.text)) continue;
    const neighbour = fullSizeNeighbour(k, out, index);
    if (run.style.smallCaps) {
      run.capSize = neighbour?.size ?? bodySize ?? run.size;
      continue;
    }
    if (!neighbour) continue;
    // W-109 (changed in WP-BO): a capital set off its neighbour's baseline by a script's shift
    // (W-12) is a subscript or superscript ("B_Q", "R^{K×h}"), not small caps.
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

function mostlyCased(text: string): boolean {
  const letters = text.match(/\p{L}/gu) ?? [];
  const cased = letters.filter((c) => CASED.test(c)).length;
  return cased > 0 && cased >= letters.length / 2;
}

/**
 * (Speed round) What the neighbour search asks of every run, worked out once per page: each
 * run's family and cased test, and the runs in baseline order, so a run looks only at those
 * near its own baseline instead of at every run on the page.
 */
interface NeighbourIndex {
  family: string[];
  cased: boolean[];
  /** Runs with a finite baseline, by baseline. */
  order: number[];
  baselines: number[];
  /** Runs whose baseline is not a finite number: the baseline test cannot rule them out. */
  odd: number[];
}

function neighbourIndex(runs: Run[]): NeighbourIndex {
  const order: number[] = [];
  const odd: number[] = [];
  runs.forEach((r, i) => {
    (Number.isFinite(r.baseline) ? order : odd).push(i);
  });
  order.sort((a, b) => (runs[a] as Run).baseline - (runs[b] as Run).baseline || a - b);
  return {
    family: runs.map((r) => fontFamily(r.font)),
    cased: runs.map((r) => mostlyCased(r.text)),
    order,
    baselines: order.map((i) => (runs[i] as Run).baseline),
    odd,
  };
}

/** The runs that may pass the baseline test for `run`, in page order (a superset of them). */
function candidates(k: number, runs: Run[], index: NeighbourIndex): Iterable<number> {
  const run = runs[k] as Run;
  const tol = BASELINE_TOL * run.size;
  if (!Number.isFinite(tol) || !Number.isFinite(run.baseline)) return runs.keys();
  // A margin past the tolerance, so rounding in the exact test below never loses a run.
  const eps = 1e-6 * (Math.abs(run.baseline) + Math.abs(tol)) + 1e-9;
  const lo = run.baseline - tol - eps;
  const hi = run.baseline + tol + eps;
  const { baselines, order } = index;
  let a = 0;
  let b = baselines.length;
  while (a < b) {
    const m = (a + b) >> 1;
    if ((baselines[m] as number) < lo) a = m + 1;
    else b = m;
  }
  const out: number[] = [...index.odd];
  for (let j = a; j < baselines.length && (baselines[j] as number) <= hi; j++)
    out.push(order[j] as number);
  return out.sort((x, y) => x - y);
}

/**
 * The nearest run on the same baseline, in the same family, that is larger: the full capitals
 * or body text the small caps sit beside.
 */
function fullSizeNeighbour(k: number, runs: Run[], index: NeighbourIndex): Run | undefined {
  const run = runs[k] as Run;
  const family = index.family[k];
  let best: Run | undefined;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const j of candidates(k, runs, index)) {
    const other = runs[j] as Run;
    if (other === run || other.size <= run.size) continue;
    // W-109 (changed in language round): a Latin capital beside Han, Devanagari or Arabic text
    // is not small caps; the neighbour must be mostly cased letters.
    if (!index.cased[j]) continue;
    if (Math.abs(other.baseline - run.baseline) >= BASELINE_TOL * run.size) continue;
    if (other.font !== run.font && index.family[j] !== family) continue;
    const dist = Math.max(0, other.x - (run.x + run.width), run.x - (other.x + other.width));
    if (dist > 2 * other.size) continue;
    if (dist < bestDist) {
      bestDist = dist;
      best = other;
    }
  }
  return best;
}

/** W-664: share of a font's words that flip case inside before its case is taken as noise. */
const CASELESS_MIN_SHARE = 0.25;
/** W-664: and the fewest such words (a few "McLean"s or "iPhone"s never make a font caseless). */
const CASELESS_MIN_WORDS = 10;

/**
 * W-664 Caseless small caps (S2, book level). Some books set small caps in a font whose text map
 * gives some letters as capitals and the rest as lowercase, letter by letter ("CAroLine",
 * "TeCHnoLogY"): every glyph is a small capital on the page, but the text reads as broken
 * letters. In such a font a large share of the words flip from lowercase to a capital inside
 * the word (words joined across touching runs of the font at the same script level), its letters
 * are given as capitals. Names and abbreviations ("McLean", "EuGH") can also flip case.
 */
export function caselessFonts(input: PageLines[]): { pages: PageLines[]; fonts: string[] } {
  const words = new Map<string, number>();
  const flips = new Map<string, number>();
  const irregular = new Set<string>();
  for (const page of input)
    for (const line of page.lines) {
      let previous: LineRun | undefined;
      let text = "";
      const flush = () => {
        if (!previous) return;
        const font = previous.font;
        for (const w of text.match(/\p{L}{4,}/gu) ?? []) {
          words.set(font, (words.get(font) ?? 0) + 1);
          if (/\p{Ll}\p{Lu}/u.test(w)) {
            flips.set(font, (flips.get(font) ?? 0) + 1);
            // A lowercase stem with a capital suffix alone is regular notation, e.g. gene symbols.
            if (!/^\p{Ll}+\p{Lu}$/u.test(w)) irregular.add(font);
          }
        }
      };
      for (const run of line.runs) {
        // W-664 (changed in WP-ES): a shifted index does not belong to the base's word.
        if (
          previous &&
          run.gapBefore === "none" &&
          run.font === previous.font &&
          Math.abs(run.baseline - previous.baseline) <=
            SUPSUB_MIN_SHIFT_EM * Math.max(run.size, previous.size)
        ) {
          text += run.text;
        } else {
          flush();
          text = run.text;
        }
        previous = run;
      }
      flush();
    }
  const fonts = [...flips]
    .filter(
      ([f, n]) =>
        irregular.has(f) &&
        n >= CASELESS_MIN_WORDS &&
        n >= CASELESS_MIN_SHARE * (words.get(f) ?? 0),
    )
    .map(([f]) => f);
  if (!fonts.length) return { pages: input, fonts };
  const caseless = new Set(fonts);
  // One letter for one: "ß" keeps its form rather than grow into "SS".
  const upper = (s: string) =>
    [...s]
      .map((c) => {
        const u = c.toUpperCase();
        return [...u].length === 1 ? u : c;
      })
      .join("");
  const pages = input.map((page) => {
    if (!page.lines.some((l) => l.runs.some((r) => caseless.has(r.font)))) return page;
    const lines = page.lines.map((line) => {
      if (!line.runs.some((r) => caseless.has(r.font))) return line;
      const runs = line.runs.map((r) => (caseless.has(r.font) ? { ...r, text: upper(r.text) } : r));
      return { ...line, runs, text: lineText(runs) };
    });
    return { ...page, lines };
  });
  return { pages, fonts };
}
