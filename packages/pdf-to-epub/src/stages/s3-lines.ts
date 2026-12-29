// S3 Lines (W-10…W-13, with W-08/W-09 from S2): clean runs → visual lines, sorted by
// position rather than drawing order.

import {
  AXIS_EM,
  BASELINE_TOL,
  BASELINE_TOL_ACROSS_GAP,
  DROPCAP_MAX_LETTERS,
  DROPCAP_MAX_LINES,
  DROPCAP_MIN_LINES,
  DROPCAP_MIN_RATIO,
  GUTTER_MIN_EM,
  HANG_MIN_BELOW,
  ROW_OVERLAP,
  SAME_SIZE_TOL,
  SMALL_LINE_MIN_CHARS,
  SUP_RAISE_EM,
  SUPSUB_MIN_SHIFT_EM,
  SUPSUB_SIZE_RATIO,
  TAB_GAP_EM,
} from "../constants.ts";
import type { EqGlyph, EqRule } from "../math/equation-layout.ts";
import { barRules, checkFormula, type FormulaVerdict } from "../math/inline-formulas.ts";
import { writtenNumbers } from "../script/number-order.ts";
import type { Box, CleanRuns, Gap, Line, LineRun, Run } from "../types.ts";
import {
  CURSIVE,
  closeLetterSpacing,
  closeSpacedNumerals,
  insertSpaces,
  lineText,
  spaceInGap,
} from "./s2-characters.ts";
import { placeDelimiters } from "./s2-delimiters.ts";
import { bracketTerm, DELIMITER_ONLY, fractionText, nestScripts, termText } from "./s3-scripts.ts";

/** A neighbouring run is horizontally "near" a line when within this many em (W-11 step 2). */
const ATTACH_REACH_EM = 2;
/** W-1860: how far a note list's baseline is raised at least, × the row's size. */
const NOTE_RAISE_MIN_EM = 0.2;
/** W-1860: how far a note list may start from the end of the run it follows, × that run's size. */
const NOTE_TOUCH_EM = 0.3;

interface Cluster {
  runs: Run[];
  /** The baseline of the run with the most characters so far (never chained, W-11). */
  ref: number;
  refSize: number;
  refChars: number;
  top: number;
  bottom: number;
  left: number;
  right: number;
  /** W-11 (WP-M): the ink a hanging sign covers, which its box does not show. */
  ink?: Map<Run, { top: number; bottom: number }>;
}

export function buildLines(clean: CleanRuns, pageIndex: number): Line[] {
  // W-1345: a tall bar drawn in pieces is one sign; W-1344: a radical sits on its radicand.
  const rooted = radicals(
    stackedBars(negations(levelMarked(clean.runs.map(wideAccent)))),
    clean.bars ?? [],
  );
  const runs = stackedFractions(
    rooted.runs,
    rooted.bars,
    clean.glyphs ? { glyphs: clean.glyphs, rules: barRules(clean.bars), pageIndex } : undefined,
  );
  if (runs.length === 0) return [];
  const pageSize = modeBy(runs, (r) => round(r.size, 0.5), charCount) ?? 10;

  // Drop-cap candidates are held back: their baseline usually sits on the line they reach
  // down to, and they would otherwise join it (W-10).
  const dropcaps = runs.filter(
    (r) =>
      DROPCAP_TEXT.test(r.text.trim()) &&
      r.size >= DROPCAP_MIN_RATIO * pageSize &&
      !titleWord(r, runs) &&
      // W-2131: a joined letter drawn alone is a piece of a title's word.
      !CURSIVE.test(r.text),
  );
  const held = new Set(dropcaps);
  // W-11: cluster the full-size runs by baseline, then attach the small ones (super and
  // subscripts) to the cluster they overlap most.
  const marks = raisedMarks(runs);
  const full = (r: Run) => r.size >= SUPSUB_SIZE_RATIO * pageSize && !marks.has(r);
  const main = runs.filter((r) => !held.has(r) && full(r));
  const small = runs.filter((r) => !held.has(r) && !full(r));

  // W-11 (changed in WP-BM): a lone accent drawn over a letter goes with that letter's row,
  // however far its own baseline is raised over the letter's.
  const accents = accentedLetters(main);
  const clusters = clusterWithHanging(
    main.filter((r) => !accents.has(r)),
    small,
  );
  withAccents(clusters, accents);
  let leftovers: Run[] = [];
  for (const run of small) {
    // W-270: a limit stacked over or under a big operator in the line goes with the sign.
    const limit = stackedLimit(clusters, run, small);
    if (limit) {
      addToCluster(limit.cluster, limit.run);
      continue;
    }
    const target = primeOwner(clusters, run) ?? bestOverlap(clusters, run);
    if (target) addToCluster(target, run);
    else leftovers.push(run);
  }
  leftovers = joinNoteLists(clusters, leftovers);
  // W-11 (changed in X4 round, fourth pass): the small runs left over (a page's footnotes,
  // set smaller than the body) are lines of their own, with their own super- and subscripts:
  // they are grouped the same way, the larger of them first, so an exponent over a footnote's
  // line ("(1 − ∆ + ε∆²)⁻¹") joins it rather than making a line of its own.
  for (let pass = 0; pass < 3 && leftovers.length; pass++) {
    const size = modeBy(leftovers, (r) => round(r.size, 0.5), charCount) ?? 0;
    const big = leftovers.filter((r) => r.size >= SUPSUB_SIZE_RATIO * size);
    const rest = leftovers.filter((r) => r.size < SUPSUB_SIZE_RATIO * size);
    const own = clusterByBaseline(big);
    clusters.push(...own);
    leftovers = [];
    for (const run of rest) {
      const target = primeOwner(own, run) ?? bestOverlap(own, run);
      if (target) addToCluster(target, run);
      else leftovers.push(run);
    }
  }
  clusters.push(...clusterByBaseline(leftovers));

  let lines: Line[] = [];
  clusters.sort((a, b) => a.ref - b.ref || a.left - b.left);
  // W-2130: the page's own direction decides how a line of two directions is read.
  const rtlPage = clean.runs.some((r) => RTL.test(r.text)) && isMostlyRtl(clean.runs);
  clusters.forEach((cluster, row) => {
    const pieces = splitAtTabs(cluster.runs, pageIndex, row, clean.spaces, clean.bars, rtlPage);
    lines.push(...levelPieces(pieces));
  });

  lines = attachDropcaps(lines, dropcaps, pageIndex, clusters.length, clean.spaces);
  lines.sort((a, b) => a.baseline - b.baseline || a.box.x - b.box.x);
  if (clean.delimiters) placeDelimiters(lines, clean.delimiters);
  return lines;
}

/**
 * W-1769: note marks raised at the end of a word in type larger than the page's own ("Name¹,²"
 * over an abstract in small type). They are as large as the page's text, so W-11 took them for a
 * row of full-size text of their own, over the authors' names. Digits and note signs only, set
 * smaller than the word by the script ratio, touching it, and raised by less than its height. A
 * letter on its own, or one in a maths font, is a formula's: its exponent stays with the formula's
 * other raised rows. After a word read right to left the mark stands at its left, so one touching
 * its right side belongs to the word before. One mark set a space off its word would leave a hole
 * in the line, and a line splits at a hole: its row is then read as one row of small runs.
 */
function raisedMarks(runs: Run[]): Set<Run> {
  const found = new Set<Run>();
  const loose: Run[] = [];
  runs.forEach((r, i) => {
    const word = runs[i - 1];
    if (!word || word.style?.math) return;
    const ring = r.text === "◦" || r.text === "°";
    if (!ring && !RAISED_MARK.test(r.text.trim())) return;
    if (RTL.test(word.text)) return;
    if (r.angle !== word.angle || r.size >= SUPSUB_SIZE_RATIO * word.size) return;
    const up = word.baseline - r.baseline;
    if (up <= MARK_TOUCH_EM * word.size || up >= MARK_RISE_EM * word.size) return;
    const off = Math.abs(r.x - word.x - word.width);
    // W-1769: a chart can also make a temperature's raised ring look full size.
    // Allow a thin space after the number, but require the ring to touch the unit.
    if (ring) {
      const unit = runs[i + 1];
      if (
        unit &&
        /\d$/u.test(word.text.trimEnd()) &&
        /^[CF](?![\p{L}\p{N}])/u.test(unit.text) &&
        unit.angle === word.angle &&
        Math.abs(unit.size - word.size) <= SAME_SIZE_TOL * word.size &&
        Math.abs(unit.baseline - word.baseline) <= MARK_TOUCH_EM * word.size &&
        off <= NOTE_TOUCH_EM * word.size &&
        Math.abs(unit.x - r.x - r.width) <= MARK_TOUCH_EM * unit.size
      )
        found.add(r);
      return;
    }
    if (!WORD_END.test(word.text.trimEnd())) return;
    if (off <= MARK_TOUCH_EM * word.size) found.add(r);
    else if (off < word.size) loose.push(r);
  });
  for (const l of loose)
    for (const r of found)
      if (Math.abs(r.baseline - l.baseline) < MARK_TOUCH_EM * l.size) found.delete(r);
  return found;
}
const WORD_END = /\p{L}\p{M}*\p{L}$/u;
const RAISED_MARK = /^[\d*†‡§¶][\d*†‡§¶,\s]*$/u;
/** W-1769: how near a raised mark starts to its word's end, and its least rise, in the word's size. */
const MARK_TOUCH_EM = 0.15;
/** W-1769: a raised mark's baseline is less than this far over its word's, in the word's size. */
const MARK_RISE_EM = 0.6;

/**
 * W-11 (changed in WP-M): a sign drawn hanging from its baseline. A TeX extension font's sum,
 * product, integral or big bracket ("P", "∑", "R", "∫") has almost no ascent: its baseline is
 * the top of the glyph and its box lies under it. A text-style "∑" in a sentence sits 7 pt above
 * the sentence's baseline; clustered by baseline it made a line of its own ("P" over
 * "where z = i=1 xi"), and the row split at the gap it left. A hanging sign is at most
 * `HANG_MAX_CHARS` characters, big-operator or bracket signs (or one of `HANG_TEX` in a maths font), with
 * more than `HANG_MIN_BELOW` of its box under its baseline (a text run has about a quarter).
 */
export function hangs(r: Run): boolean {
  const t = r.text.replace(/\s+/g, "");
  return (
    r.height > 0 &&
    t.length >= 1 &&
    // W-1350: a run of big brackets and bars only ("\big)\big]\big)" closing a nested
    // formula, which pdf.js gives as one run) hangs whatever its length.
    (t.length <= HANG_MAX_CHARS || HANG_BRACKETS.test(t)) &&
    (HANG_SIGN.test(t) || HANG_PIECE.test(t) || (r.style?.math === true && HANG_TEX.test(t))) &&
    r.y + r.height - r.baseline > HANG_MIN_BELOW * r.height
  );
}
const HANG_MAX_CHARS = 2;
const HANG_BRACKETS = /^[()[\]{}⟨⟩|∣‖∥]+$/u;
const HANG_SIGN = /^[∑∏∐∫∬∭∮⋃⋂⋁⋀⨀⨁⨂⨄⨆()[\]{}⟨⟩|∣‖∥√⎛⎜⎝⎞⎟⎠⎡⎢⎣⎤⎥⎦⎧⎨⎩⎪⎫⎬⎭]+$/u;
/** The letters a TeX extension font with no Unicode map gives its sums, products, integrals,
 * unions and the like (P–Z); its wide accents ("b", "e") sit over a letter, not on the axis. */
const HANG_TEX = /^[P-Z]$/;
/**
 * W-180 (WP-P): a TeX extension font with no Unicode map gives its wide accents as letters:
 * "b" "c" "d" are the wide hats, "e" "f" "g" the wide tildes (\\widehat, \\widetilde). Such a
 * glyph, alone in a maths font and drawn hanging from its baseline like the big signs, is the
 * spacing accent it draws, so W-11 keeps it on the row of the symbol under it and W-12 puts it
 * on that symbol ("μ" with "b" over it was cut out of its sentence as a line of its own, and
 * the sentence split there).
 */
const TEX_WIDE_ACCENT: Record<string, string> = {
  b: "\u02C6",
  c: "\u02C6",
  d: "\u02C6",
  e: "\u02DC",
  f: "\u02DC",
  g: "\u02DC",
  // W-270 (WP-J): "p" to "t" are its radical signs, from text size up; drawn hanging like the
  // sums, a lone "p" over "(h - X)" made a line of its own and read as a letter.
  p: "\u221A",
  q: "\u221A",
  r: "\u221A",
  s: "\u221A",
  t: "\u221A",
};
/**
 * W-1353 (new in WP-DR): TeX's \not is a slash drawn over the relation after it ("l /" then
 * "∈ I", the slash's box over the "∈"). A run ending in "/" whose end lies over the start of a
 * run on its baseline that opens with a relation is that relation negated: the slash goes and
 * the relation reads "∉", "≠", "≰" and so on (W-12's `NEGATED`). Overlapping runs otherwise
 * split the row.
 */
export function negations(runs: Run[]): Run[] {
  if (!runs.some((r) => /\/\s*$/u.test(r.text))) return runs;
  const out = [...runs];
  const drop = new Set<number>();
  for (let i = 0; i < out.length; i++) {
    const a = out[i] as Run;
    if (!/\/\s*$/u.test(a.text)) continue;
    const end = a.x + a.width;
    const j = out.findIndex(
      (b, k) =>
        k !== i &&
        !drop.has(k) &&
        NEGATED[[...b.text.trimStart()][0] ?? ""] !== undefined &&
        Math.abs(b.baseline - a.baseline) <= 0.2 * a.size &&
        b.x > a.x &&
        b.x < end - 0.1 * a.size &&
        b.x + b.width > end,
    );
    if (j < 0) continue;
    const b = out[j] as Run;
    const t = b.text.trimStart();
    const first = [...t][0] as string;
    out[j] = { ...b, text: (NEGATED[first] as string) + t.slice(first.length) };
    // A space before the slash stays: it is the space before the relation.
    const rest = a.text.replace(/\/\s*$/u, "");
    if (!rest.trim()) drop.add(i);
    else
      out[i] = {
        ...a,
        text: rest,
        width: Math.min(
          Math.max(0, b.x - a.x),
          (a.width * [...rest.trimEnd()].length) / [...a.text].length,
        ),
      };
  }
  return drop.size ? out.filter((_, k) => !drop.has(k)) : out;
}

export function wideAccent(r: Run): Run {
  const accent = TEX_WIDE_ACCENT[r.text];
  if (!accent || r.style?.math !== true || r.height <= 0) return r;
  if (r.y + r.height - r.baseline <= HANG_MIN_BELOW * r.height) return r;
  return { ...r, text: accent };
}
/** The signs at those letters in a TeX extension font: text-style P–W, display X–Z. */
const TEX_SIGN: Record<string, string> = {
  P: "∑",
  Q: "∏",
  R: "∫",
  S: "⋃",
  T: "⋂",
  U: "⨄",
  V: "⋀",
  W: "⋁",
  X: "∑",
  Y: "∏",
  Z: "∫",
};
/** W-11 (changed in WP-M): a glyph with no Unicode value (private use), drawn hanging: the
 * pieces of a big brace or bracket ("" over a cases system), which joined the line above. */
const HANG_PIECE = /^[\u{E000}-\u{F8FF}]+$/u;
/** Where the row's maths axis may lie under a hanging sign's top, in its size. W-1348 (changed
 * in WP-DR): up to 1.6 em, so TeX's largest fixed bracket (\Bigg, 3 em tall, centred on the
 * axis) still hangs on its row; was 1.4. */
const HANG_AXIS_MIN_EM = 0.2;
const HANG_AXIS_MAX_EM = 1.6;

/**
 * W-11 (changed in WP-M): clusters by baseline, but a hanging sign goes with the row it is
 * drawn across: the nearest row whose maths axis (a quarter em over its baseline) lies
 * `HANG_AXIS_MIN_EM`–`HANG_AXIS_MAX_EM` of the sign's size under the sign's top, within
 * `ATTACH_REACH_EM` across. A sign with no such row is clustered by baseline as before.
 */
function clusterWithHanging(main: Run[], small: Run[] = []): Cluster[] {
  const loose = looseSigns(main, small);
  const hanging = main.filter((r) => hangs(r) || loose.has(r));
  if (!hanging.length) return clusterByBaseline(main);
  const rest = main.filter((r) => !hanging.includes(r));
  const first = clusterByBaseline(rest);
  const target = new Map<Run, Run>();
  for (const sign of hanging) {
    const reach = ATTACH_REACH_EM * sign.size;
    const run = withLimits(sign, small);
    let best: Cluster | undefined;
    let bestDist = Number.POSITIVE_INFINITY;
    for (const c of first) {
      if (run.x > c.right + reach || run.x + run.width < c.left - reach) continue;
      const local = localRow(c, run, reach);
      if (!local) continue;
      const below = local.ref - AXIS_EM * local.refSize - run.baseline;
      if (below < HANG_AXIS_MIN_EM * run.size || below > HANG_AXIS_MAX_EM * run.size) continue;
      // Nearest across first (the sign's own column), then nearest under its top.
      const across = c.runs.reduce((m, r) => Math.min(m, horizontalGap(r, run)), Infinity);
      const dist = across * 1000 + below;
      if (dist < bestDist) {
        best = c;
        bestDist = dist;
      }
    }
    if (best) target.set(sign, best.runs[0] as Run);
  }
  // W-1352: a sign beside a placed sign on its baseline (∑∑, each with its own limits) goes
  // where that one goes.
  for (let grew = true; grew; ) {
    grew = false;
    for (const sign of hanging) {
      if (target.has(sign)) continue;
      const run = withLimits(sign, small);
      const reach = ATTACH_REACH_EM * sign.size;
      const mate = [...target.keys()].find(
        (o) =>
          Math.abs(o.baseline - sign.baseline) <= 0.1 * sign.size &&
          horizontalGap(withLimits(o, small), run) <= reach,
      );
      if (!mate) continue;
      target.set(sign, target.get(mate) as Run);
      grew = true;
    }
  }
  // W-11 (changed in WP-M): an extension font's unmapped sign attached to a row reads as the
  // sign it draws ("P" as ∑), not a capital letter in the sentence ("Pnf i=1 Φ(ki)").
  for (const [run, anchor] of [...target]) {
    const sign = TEX_SIGN[run.text.trim()];
    if (!sign || (run.style?.math !== true && !loose.has(run))) continue;
    // W-270: a loose sign's box (a Type 3 font's, which pdf.js cannot measure) is set to hang
    // from its baseline, as the glyph is drawn, so W-12 keeps it level with its row.
    const signed = loose.has(run)
      ? { ...run, text: sign, y: run.baseline - LOOSE_SIGN_TOP * run.height }
      : { ...run, text: sign };
    target.delete(run);
    target.set(signed, anchor);
    main[main.indexOf(run)] = signed;
  }
  const clusters = clusterByBaseline(main.filter((r) => !target.has(r)));
  const home = new Map<Run, Cluster>();
  for (const c of clusters) for (const r of c.runs) home.set(r, c);
  for (const [run, anchor] of target) {
    const c = home.get(anchor);
    if (!c) {
      clusters.push(newCluster(run));
      continue;
    }
    // The sign is drawn centred on the row's axis: its ink reaches as far under the axis as
    // its top is over it, so the limits set under it (an integral's "D") overlap the row.
    const local = localRow(c, run, ATTACH_REACH_EM * run.size);
    const axis = (local?.ref ?? c.ref) - AXIS_EM * (local?.refSize ?? c.refSize);
    addToCluster(c, run);
    c.ink ??= new Map();
    c.ink.set(run, { top: run.baseline, bottom: 2 * axis - run.baseline });
  }
  return clusters;
}

/**
 * W-213 (new in WP-D): a hanging sign with the limits set after it (text style: "∑" then
 * "e∈E(G)" in small type, hanging under the sign's top) reaches as far as those limits: a
 * wide limit put the row's next full-size run out of the sign's reach, and the sign made a
 * line of its own ("P" over "(G) w(e). The weight"). The small runs taken are those that start
 * within `LIMIT_CHAIN_EM` of the sign's (or the last limit's) end, with their top in the
 * sign's lower half (a subscript limit) and above half an em under its foot. A small run by
 * the sign's top is a script of what follows (an integral over "T" with a "d" set high
 * beside it), not a limit.
 */
function withLimits(sign: Run, small: Run[]): Run {
  let end = sign.x + sign.width;
  const mid = sign.y + sign.height / 2;
  const low = sign.y + sign.height + 0.5 * sign.size;
  for (let grew = true; grew; ) {
    grew = false;
    for (const r of small) {
      const re = r.x + r.width;
      if (re <= end || r.x > end + LIMIT_CHAIN_EM * sign.size || r.x < sign.x) continue;
      if (r.y < mid || r.y > low) continue;
      end = re;
      grew = true;
    }
  }
  // W-1352: limits set under a display-style sign (centred under it, their top within
  // `UNDER_LIMIT_EM` under its top) are as wide as the sign's room in its row: a long limit
  // ("p ∈ P₂(2k), p ≤ Ker(i)") puts the next term out of a bare sign's reach.
  // A limit set in pieces is followed along its line from the piece under the sign.
  let start = sign.x;
  const centre = sign.x + sign.width / 2;
  const under = small.filter(
    (r) => r.y >= sign.y + sign.height && r.y <= sign.baseline + UNDER_LIMIT_EM * sign.size,
  );
  const taken = new Set(
    under.filter((r) => Math.abs(r.x + r.width / 2 - centre) <= 0.5 * sign.size + sign.width / 2),
  );
  for (let grew = taken.size > 0; grew; ) {
    grew = false;
    for (const r of under) {
      if (taken.has(r)) continue;
      const touch = [...taken].some(
        (t) =>
          Math.abs(t.baseline - r.baseline) <= 0.3 * t.size &&
          Math.max(r.x - (t.x + t.width), t.x - (r.x + r.width)) <= LIMIT_CHAIN_EM * sign.size,
      );
      if (!touch) continue;
      taken.add(r);
      grew = true;
    }
  }
  for (const r of taken) {
    start = Math.min(start, r.x);
    end = Math.max(end, r.x + r.width);
  }
  return end > sign.x + sign.width || start < sign.x
    ? { ...sign, x: start, width: end - start }
    : sign;
}
const LIMIT_CHAIN_EM = 0.3;
const UNDER_LIMIT_EM = 2;

/**
 * W-270 (new in WP-J): a TeX extension font set as a Type 3 font has no glyph boxes pdf.js
 * can read, so its sums ("X", "P") get a box over their baseline like a letter's and fail the
 * hanging test: the sign and the limit over it made a line of their own ("Xk+1") between two
 * lines of a sentence. Such a sign is a single P–Z letter in a font that draws nothing but
 * such letters on the page (so not a maths italic capital), alone on its baseline (no other
 * full-size run shares it within `ATTACH_REACH_EM`), with a small run stacked on it as a
 * limit. It then goes through the hanging test's row search like any hanging sign, and stays
 * where it was when no row's axis lies under its top.
 */
function looseSigns(main: Run[], small: Run[]): Set<Run> {
  const out = new Set<Run>();
  const signOnly = new Map<string, boolean>();
  for (const r of [...main, ...small]) {
    const t = r.text.replace(/\s+/g, "");
    if (!t) continue;
    signOnly.set(r.font, (signOnly.get(r.font) ?? true) && HANG_TEX.test(t));
  }
  for (const r of main) {
    if (!signOnly.get(r.font) || hangs(r) || r.height <= 0) continue;
    const alone = !main.some(
      (o) =>
        o !== r &&
        Math.abs(o.baseline - r.baseline) < BASELINE_TOL * Math.min(o.size, r.size) &&
        horizontalGap(o, r) < ATTACH_REACH_EM * r.size,
    );
    // A Type 3 font carries no maths flag, so a limit stacked on the sign says what it is: a
    // small run across it whose foot meets the sign's top (the glyph's baseline), or whose
    // top lies where a hanging sign's foot is (1–2.2 em under its baseline).
    const limited = small.some((s) => {
      const mid = s.x + s.width / 2;
      if (mid < r.x || mid > r.x + r.width) return false;
      const foot = s.y + s.height - r.baseline;
      const under = s.y - r.baseline;
      return (
        Math.abs(foot) < LOOSE_LIMIT_FOOT_EM * r.size ||
        (under > LOOSE_LIMIT_UNDER_EM[0] * r.size && under < LOOSE_LIMIT_UNDER_EM[1] * r.size)
      );
    });
    if (alone && limited) out.add(r);
  }
  return out;
}
/** A loose sign's upper limit ends within this of its baseline, × its size. */
const LOOSE_LIMIT_FOOT_EM = 0.4;
/** A loose sign's lower limit starts this far under its baseline, × its size (a text-style
 * sign is about 1 em tall, a display one 1.4 em; the limit sits a thin space under it). */
const LOOSE_LIMIT_UNDER_EM = [0.8, 2.2] as const;
/** Where a loose sign's box top is put over its baseline, × its height (W-11 wants it hanging). */
const LOOSE_SIGN_TOP = 0.05;

/** The big operators that take limits over and under them (not brackets). */
const LIMIT_SIGN = /^[∑∏∐∫∬∭∮⋃⋂⋁⋀⨀⨁⨂⨄⨆]$/u;

/**
 * W-270 (new in WP-J): limits stacked over and under a big operator in a line of text
 * (`\sum\limits`, or a display-style sum inline: "∑" with "k=0" under it and "n" over it). A
 * small run whose middle lies across the sign (within its width) and whose box starts within
 * `LIMIT_STACK_GAP_EM` of the sign's size under the sign's ink (or ends that close over its
 * top) is the sign's limit. It joins the sign's row, placed at the sign's end so it reads
 * straight after it (W-12 sets it as a subscript or superscript, the lower one first). Before,
 * a limit under the row's ink made a line of its own ("k=0" between two lines of the
 * paragraph), or joined the line over it as a superscript ("Substituting i=1").
 */
function stackedLimit(
  clusters: Cluster[],
  run: Run,
  small: readonly Run[] = [],
): { cluster: Cluster; run: Run } | undefined {
  const mid = run.x + run.width / 2;
  for (const c of clusters) {
    if (!c.ink) continue;
    for (const [sign, ink] of c.ink) {
      if (!LIMIT_SIGN.test(sign.text.trim())) continue;
      if (mid < sign.x || mid > sign.x + sign.width) continue;
      const gap = LIMIT_STACK_GAP_EM * sign.size;
      const slack = LIMIT_STACK_OVERLAP_EM * sign.size;
      const under = run.y - ink.bottom;
      const over = ink.top - (run.y + run.height);
      const lower = under > -slack && under < gap;
      const upper = over > -slack && over < gap;
      if (!lower && !upper) continue;
      // W-1341 (new in WP-DR): a small run set straight after a larger letter of another row,
      // level with it, is that letter's script ("f̂" with "λ" under it, over a sum in the line
      // below), not the sum's limit. (Tested once the run is across a sign: it follows the script.)
      if (scriptOfOtherRow(clusters, c, run, small)) continue;
      // Both limits sit just inside the sign's end, the lower one first (W-12 reads a stacked
      // subscript before its superscript).
      const at = sign.x + sign.width - (lower ? 0.02 : 0.01) * sign.size;
      // W-1410: the limit is still drawn where it was (under or over the sign).
      return {
        cluster: c,
        run: { ...run, x: at, drawnX: run.drawnX ?? run.x, stackedLimit: true },
      };
    }
  }
  return undefined;
}
const LIMIT_STACK_GAP_EM = 0.6;
/** W-1341: how far a script may start from the end of its letter, in the letter's size. */
const SCRIPT_TOUCH_EM = 0.15;

/**
 * W-1341: a larger run in a row other than `home` ends where `run` starts, level with it.
 * (Changed in WP-HC) Level with a big operator reaches `SCRIPT_TOUCH_EM` under its box, where
 * TeX hangs a text-style operator's lower limit ("∑" then "j=1" in a sentence), and a small run
 * that carries on such a script on its baseline ("=1" after "j") is that script too: with the
 * sums read as signs, a line's limits were taken as the limits of the sums in the line under it
 * ("∑j=1=kj1").
 */
function scriptOfOtherRow(
  clusters: Cluster[],
  home: Cluster,
  run: Run,
  small: readonly Run[] = [],
  seen: Set<Run> = new Set(),
): boolean {
  const after = clusters.some(
    (c) =>
      c !== home &&
      c.runs.some(
        (r) =>
          r.size * SUPSUB_SIZE_RATIO >= run.size &&
          Math.abs(run.x - (r.x + r.width)) <= SCRIPT_TOUCH_EM * r.size &&
          run.y <
            r.y + r.height + (LIMIT_SIGN.test(r.text.trim()) ? SCRIPT_TOUCH_EM * r.size : 0) &&
          run.y + run.height > r.y,
      ),
  );
  if (after) return true;
  seen.add(run);
  return small.some((s) => {
    if (seen.has(s) || Math.abs(s.baseline - run.baseline) > SCRIPT_BASELINE_EM * run.size)
      return false;
    const gap = run.x - (s.x + s.width);
    return (
      gap >= -SCRIPT_BASELINE_EM * run.size &&
      gap <= SCRIPT_TOUCH_EM * run.size &&
      s.x < run.x &&
      scriptOfOtherRow(clusters, home, s, small, seen)
    );
  });
}
/** W-1341: how far the baselines of two pieces of one script may differ, in its size. */
const SCRIPT_BASELINE_EM = 0.1;
const LIMIT_STACK_OVERLAP_EM = 0.3;

const CJK_PUNCT_RUN = /^[\u3000-\u303F\uFF00-\uFF60\uFE30-\uFE4F・…]{1,2}$/u;

function clusterByBaseline(runs: Run[]): Cluster[] {
  const sorted = [...runs].sort(
    (a, b) => a.baseline - b.baseline || a.x - b.x || a.order - b.order,
  );
  const clusters: Cluster[] = [];
  for (const run of sorted) {
    let best: Cluster | undefined;
    let bestDist = Number.POSITIVE_INFINITY;
    // Only recent clusters can be within tolerance, since runs come in baseline order.
    for (let i = clusters.length - 1; i >= 0 && i >= clusters.length - 8; i--) {
      const c = clusters[i] as Cluster;
      const dist = Math.abs(run.baseline - c.ref);
      const em = Math.min(run.size, c.refSize);
      // W-11 (changed in integration): across a gutter-wide gap the
      // baselines must agree closely, or two columns' lines set a little apart are one row.
      const near = c.runs.some(
        (r) => horizontalGap(r, run) < GUTTER_MIN_EM * Math.max(run.size, r.size),
      );
      const tol = (near ? BASELINE_TOL : BASELINE_TOL_ACROSS_GAP) * em;
      if (dist >= tol || dist >= bestDist) continue;
      // Two runs over the same x are on different lines, however close their baselines.
      // W-11 (changed in language round): except CJK punctuation on the same baseline, which
      // is set in half a cell and drawn over the end of the character before it ("。』").
      const squeezed = dist < 0.05 * em && CJK_PUNCT_RUN.test(run.text.trim());
      // W-11 (changed in X4 round): nor a run on the same baseline that starts past the middle
      // of the run it overlaps: it carries on from that run, whose width the PDF overstated (a
      // symbol with a subscript measured at the symbol's size, "GLLCL" over "(s)").
      // (Changed in check round) either way round: a symbol under an accent that ends the run
      // before it ("matrix ˜" over "𝑩") carries that run on, whichever comes first.
      // (Changed in WP-M) or a run that only ends in the accent ("(˜" over "x" in "ϕ(˜x)").
      // (Changed in check round) measured against that run's own baseline, not the row's (the
      // other column's line may set the row a little higher).
      const onward = (r: Run) =>
        Math.abs(run.baseline - r.baseline) < 0.05 * em &&
        (run.x > r.x + 0.5 * r.width ||
          r.x > run.x + 0.5 * run.width ||
          endsInAccent(r.text) ||
          endsInAccent(run.text) ||
          overlay(r) ||
          overlay(run));
      if (
        !squeezed &&
        c.runs.some(
          (r) => horizontalOverlap(r, run) > 0.5 * Math.min(r.width, run.width) && !onward(r),
        )
      ) {
        continue;
      }
      best = c;
      bestDist = dist;
    }
    if (best) addToCluster(best, run);
    else clusters.push(newCluster(run));
  }
  return clusters;
}

/**
 * W-1389 (new in WP-DS): a lone mark (one glyph, no letter or digit: the dots TeX draws over
 * or beside a letter to decorate it, ":" over a "P") on the same baseline as the run it
 * overlaps is drawn on that run, not on another line: split off, it cut its sentence in three
 * ("p ∈ :" / "P₂(2k), interchanging …" / ":") and S9 set the pieces as paragraphs.
 */
function overlay(r: Run): boolean {
  const t = r.text.trim();
  return [...t].length === 1 && !/[\p{L}\p{N}]/u.test(t);
}

/**
 * W-11 (changed in WP-BM): a lone spacing accent drawn over a letter taller than the x-height
 * (TeX's \tilde{Q}, \hat{A}, \bar{X}) is raised by the difference, so its baseline sits up to
 * the letter's height over the letter's. It is the letter's accent when its baseline lies
 * inside the letter's box: no higher than the letter's top, no lower than its baseline.
 */
function raisedAccent(accent: Run, letter: Run, em: number): boolean {
  return (
    isAccent(accent.text) &&
    !isAccent(letter.text) &&
    accent.baseline >= letter.y &&
    accent.baseline < letter.baseline + 0.05 * em
  );
}

/** W-2130: how far a joined letter with its mark is drawn above its word at most, × its size. */
const MARKED_RAISE_EM = 0.3;

/**
 * W-2130: a browser draws a joined letter and the vowel sign over it as one run, raised with the
 * sign (the "اً" that ends "نهائياً"). Over the word it ends it made a line of its own. A run of one
 * right-to-left letter and its marks goes down to the baseline of the letter it follows.
 */
function levelMarked(runs: Run[]): Run[] {
  return runs.map((run) => {
    if (run.dir !== "rtl" || !/^\p{L}\p{Mn}+$/u.test(run.text)) return run;
    const before = runs.find(
      (r) =>
        r !== run &&
        CURSIVE.test(r.text) &&
        Math.abs(r.size - run.size) < 0.05 * run.size &&
        r.baseline - run.baseline > 0.05 * run.size &&
        r.baseline - run.baseline < MARKED_RAISE_EM * run.size &&
        gapBefore(run, r) < MARKED_RAISE_EM * run.size,
    );
    if (!before) return run;
    return { ...run, y: run.y + before.baseline - run.baseline, baseline: before.baseline };
  });
}

/** How far the end of `run`, on its right, stands from the start of the run it follows. */
function gapBefore(run: Run, before: Run): number {
  return Math.abs(before.x - (run.x + run.width));
}

/** W-11 (changed in WP-BM): each lone accent drawn over a letter, and that letter. */
function accentedLetters(runs: Run[]): Map<Run, Run> {
  const out = new Map<Run, Run>();
  for (const accent of runs) {
    if (!isAccent(accent.text)) continue;
    let best: Run | undefined;
    for (const r of runs) {
      if (r === accent || !raisedAccent(accent, r, r.size) || !overlapsHalf(accent, r)) continue;
      if (!best || r.baseline < best.baseline) best = r;
    }
    if (best) out.set(accent, best);
  }
  return out;
}

/** Puts each accent in its letter's cluster (W-11, changed in WP-BM). */
function withAccents(clusters: Cluster[], accents: Map<Run, Run>): void {
  if (!accents.size) return;
  const home = new Map<Run, Cluster>();
  for (const c of clusters) for (const r of c.runs) home.set(r, c);
  for (const [accent, letter] of accents) {
    const c = home.get(letter);
    if (c) addToCluster(c, accent);
    else clusters.push(newCluster(accent));
  }
}

function overlapsHalf(a: Run, b: Run): boolean {
  return horizontalOverlap(a, b) > 0.5 * Math.min(a.width, b.width);
}

/** The horizontal gap between two runs (0 when they overlap). */
function horizontalGap(a: Run, b: Run): number {
  return Math.max(0, Math.max(a.x, b.x) - Math.min(a.x + a.width, b.x + b.width));
}

// W-1713: a raised exponent touching the upper right of a hanging
// delimiter enclosing a stacked fraction can be closer to the preceding
// prose row. Keep the exponent with the fraction it immediately follows.
function outerExponent(c: Cluster, r: Run) {
  if (r.size >= SUPSUB_SIZE_RATIO * c.refSize || r.text.length > 4 || !/^[\p{L}\d]+$/u.test(r.text))
    return false;
  return (
    r.baseline < c.ref - 0.5 * c.refSize &&
    r.baseline > c.ref - 1.3 * c.refSize &&
    c.runs.some(
      (b) =>
        b.order + 1 === r.order &&
        /^[)\]}]$/u.test(b.text) &&
        hangs(b) &&
        Math.abs(b.x + b.width - r.x) < 0.1 * b.size &&
        r.baseline >= b.baseline &&
        c.runs.some(
          (f) => f.ink && f.text.includes("/") && Math.abs(b.x - f.x - f.width) < 0.3 * b.size,
        ),
    )
  );
}

/** W-2063: how far a label's baseline is raised at least, in the size of the title under it. */
const LABEL_RAISE_EM = 0.9;

/**
 * W-2063: a label with a word in it, raised by about the size of one run of the row and standing
 * wholly over that run ("PART 1" over a divider page's title in huge type), is a line of its own.
 * A superscript comes after the end of its base, and lower; the title's em box reaches the label.
 */
function labelOver(c: Cluster, run: Run): boolean {
  if (!/\p{L}{3}/u.test(run.text)) return false;
  return c.runs.some(
    (r) =>
      /\p{L}{3}/u.test(r.text) &&
      r.baseline - run.baseline >= LABEL_RAISE_EM * r.size &&
      run.x >= r.x &&
      run.x + run.width <= r.x + r.width,
  );
}

/** W-2302: primes alone. */
const PRIMES = /^[′″‴]+$/u;

/** W-2302: a prime set as a subscript that no letter of a subscript stands before. */
export function hasStrayPrime(line: Line): boolean {
  return line.runs.some(
    (r, i) =>
      r.script === "sub" && PRIMES.test(r.text.trim()) && line.runs[i - 1]?.script !== "sub",
  );
}

/**
 * W-2302: the row of the letter a prime stands on: a larger run that ends where the prime starts,
 * and that it is raised over. In tight lines the prime of "ϕ′" can overlap the row above more than
 * its own, and hung there as a subscript of whatever stood over it.
 */
function primeOwner(clusters: Cluster[], run: Run): Cluster | undefined {
  if (!PRIMES.test(run.text.trim())) return undefined;
  const owners = clusters.filter((c) =>
    c.runs.some((r) => {
      const raise = r.baseline - run.baseline;
      return (
        r.size * SUPSUB_SIZE_RATIO >= run.size &&
        /[\p{L}\p{N}\p{M})\]}]$/u.test(r.text) &&
        Math.abs(run.x - (r.x + r.width)) <= SCRIPT_TOUCH_EM * r.size &&
        raise > SUPSUB_MIN_SHIFT_EM * r.size &&
        raise < r.size
      );
    }),
  );
  return owners.length === 1 ? owners[0] : undefined;
}

function bestOverlap(clusters: Cluster[], run: Run): Cluster | undefined {
  let best: Cluster | undefined;
  let bestScore = 0;
  const reach = ATTACH_REACH_EM * run.size;
  for (const c of clusters) {
    if (run.x > c.right + reach || run.x + run.width < c.left - reach) continue;
    // W-11 (changed in WP-M): measured against the cluster's runs near this one (within the
    // reach), not the whole cluster: a row can hold both columns' lines, set a few points
    // apart (a narrow gutter), and its union box then reached down to the next row of the
    // other column, which took a subscript ("‖yk − Θ d∗k‖" lost its "k"s to the line under).
    const local = localRow(c, run, reach);
    if (!local) continue;
    if (outerExponent(c, run)) return c;
    if (labelOver(c, run)) continue;
    const overlap = Math.min(local.bottom, run.y + run.height) - Math.max(local.top, run.y);
    const minHeight = Math.min(local.bottom - local.top, run.height);
    const byOverlap = overlap > ROW_OVERLAP * minHeight;
    const byBaseline =
      Math.abs(run.baseline - local.ref) < BASELINE_TOL * Math.min(run.size, local.refSize);
    // W-11 (changed in paper round): a long small run is a line of small type (a footnote in
    // the next column, a caption), not a super- or subscript. It joins a full-size line only
    // on the same baseline and a word space from one of its runs, as small capitals or a
    // smaller font inside the line are.
    if (charCount(run) >= SMALL_LINE_MIN_CHARS && !noteList(c, run, local)) {
      const tight = BASELINE_TOL_ACROSS_GAP * Math.min(run.size, local.refSize);
      const beside = c.runs.some((r) => horizontalGap(r, run) < Math.max(r.size, run.size));
      if (!beside || Math.abs(run.baseline - local.ref) >= tight) continue;
    }
    if (!byOverlap && !byBaseline) continue;
    if (rowBelow(c, run, reach)) continue;
    const score = Math.max(overlap, 0) / Math.max(minHeight, 1e-6) + (byBaseline ? 1 : 0);
    if (score > bestScore) {
      best = c;
      bestScore = score;
    }
  }
  return best;
}

/**
 * W-2290: whether a small run stands on a row of its own by the runs of `c` in its reach: nearly as
 * large as each of them and an em or more off each one's baseline, it is a script of none ("B±SE",
 * a column's title under its table's caption).
 */
function rowBelow(c: Cluster, run: Run, reach: number): boolean {
  return c.runs.every(
    (r) =>
      horizontalGap(r, run) > reach ||
      (run.size > SUPSUB_SIZE_RATIO * r.size && Math.abs(run.baseline - r.baseline) >= r.size),
  );
}

/**
 * W-2290: a piece of a row that its scripts outweigh stands on its symbol's own baseline (W-12),
 * the other pieces on a rounded one. Where the two differ by the rounding alone they are one, or
 * the row's right half was read before its left.
 */
function levelPieces(pieces: Line[]): Line[] {
  return pieces.map((l) => {
    const baseline = round(l.baseline, 0.5);
    const level = l.baseline !== baseline && pieces.some((o) => o.baseline === baseline);
    return level ? { ...l, baseline } : l;
  });
}

/** W-1860: the characters of a list of note numbers ("7,14,29–35", "[35, 36, 40]"). */
const NOTE_LIST = /^[\s\d,;.\-–—[\]()]+$/u;

/**
 * W-1860 (new in WP-GN): a long small run that holds only note numbers ("7,14,29,30,35") and is
 * raised over a full-size run of the row, touching its end, is that run's superscript, not a
 * line of small type. As a line of its own it stood between two rows and joined the row above,
 * so the numbers moved to the start of their printed line, before the words they follow.
 */
function noteList(c: Cluster, run: Run, local: { ref: number; refSize: number }): boolean {
  if (!NOTE_LIST.test(run.text) || !/\d/u.test(run.text)) return false;
  const raise = local.ref - run.baseline;
  if (raise < NOTE_RAISE_MIN_EM * local.refSize || raise > local.refSize) return false;
  return c.runs.some(
    (r) =>
      r.size > run.size &&
      Math.abs(r.baseline - local.ref) < 0.05 * r.size &&
      Math.abs(run.x - (r.x + r.width)) < NOTE_TOUCH_EM * r.size,
  );
}

/**
 * W-2130: a list of notes after a right-to-left line is drawn from its far end ("[24][25]…[30]",
 * the 30 first), one run per number and bracket, so its first runs met no row in reach and made a
 * line of their own. Each that touches a note raised in a row, on its baseline and in its size,
 * joins that row. Returns the runs still without one.
 */
function joinNoteLists(clusters: Cluster[], leftovers: Run[]): Run[] {
  let rest = leftovers;
  for (let before = -1; before !== rest.length; ) {
    before = rest.length;
    rest = rest.filter((run) => {
      if (!NOTE_LIST.test(run.text)) return true;
      const row = clusters.find((c) =>
        c.runs.some(
          (r) =>
            c.runs.some(
              (b) =>
                r.size < SUPSUB_SIZE_RATIO * b.size && b.baseline - r.baseline > 0.05 * run.size,
            ) &&
            NOTE_LIST.test(r.text) &&
            Math.abs(r.size - run.size) < 0.05 * run.size &&
            Math.abs(r.baseline - run.baseline) < 0.05 * run.size &&
            Math.abs(r.x - (run.x + run.width)) < NOTE_TOUCH_EM * run.size,
        ),
      );
      if (row) addToCluster(row, run);
      return !row;
    });
  }
  return rest;
}

/** W-1860: whether `run` is a long note list raised after the end of one of the line's `runs`. */
function raisedList(runs: Run[], run: Run): boolean {
  if (charCount(run) < SMALL_LINE_MIN_CHARS) return false;
  if (!NOTE_LIST.test(run.text) || !/\d/u.test(run.text)) return false;
  return runs.some((r) => {
    const raise = r.baseline - run.baseline;
    return (
      r.size > run.size &&
      raise >= NOTE_RAISE_MIN_EM * r.size &&
      raise <= r.size &&
      Math.abs(run.x - (r.x + r.width)) < NOTE_TOUCH_EM * r.size
    );
  });
}

/** The extent and reference baseline of a cluster's runs within `reach` of `run` across. */
function localRow(
  c: Cluster,
  run: Run,
  reach: number,
): { top: number; bottom: number; ref: number; refSize: number } | undefined {
  let top = Number.POSITIVE_INFINITY;
  let bottom = Number.NEGATIVE_INFINITY;
  let ref: Run | undefined;
  for (const r of c.runs) {
    if (horizontalGap(r, run) > reach) continue;
    top = Math.min(top, c.ink?.get(r)?.top ?? r.y);
    bottom = Math.max(bottom, c.ink?.get(r)?.bottom ?? r.y + r.height);
    if (!c.ink?.has(r) && (!ref || charCount(r) > charCount(ref))) ref = r;
  }
  if (top > bottom) return undefined;
  return ref
    ? { top, bottom, ref: ref.baseline, refSize: ref.size }
    : { top, bottom, ref: c.ref, refSize: c.refSize };
}

function newCluster(run: Run): Cluster {
  return {
    runs: [run],
    ref: run.baseline,
    refSize: run.size,
    refChars: charCount(run),
    top: run.y,
    bottom: run.y + run.height,
    left: run.x,
    right: run.x + run.width,
  };
}

function addToCluster(c: Cluster, run: Run) {
  c.runs.push(run);
  if (charCount(run) > c.refChars) {
    c.ref = run.baseline;
    c.refSize = run.size;
    c.refChars = charCount(run);
  }
  c.top = Math.min(c.top, run.y);
  c.bottom = Math.max(c.bottom, run.y + run.height);
  c.left = Math.min(c.left, run.x);
  c.right = Math.max(c.right, run.x + run.width);
}

/** Orders a row's runs, inserts spaces, and cuts it at tab gaps into line pieces (W-11). */
function splitAtTabs(
  runs: Run[],
  pageIndex: number,
  row: number,
  spaces: Box[],
  bars: Box[] = [],
  rtlPage = false,
): Line[] {
  const rtl = isMostlyRtl(runs);
  // W-13: RTL rows read right to left; we never split a row because the direction changes.
  const ordered = [...runs].sort((a, b) => (rtl ? b.x - a.x : a.x - b.x) || a.order - b.order);
  const closed = closeSpacedNumerals(closeLetterSpacing(insertSpaces(ordered, rtl, spaces), rtl));
  const spaced = rtl ? leftToRightRuns(writtenNumbers(closed)) : closed;
  const pieces: LineRun[][] = [];
  for (const run of spaced) {
    if (run.gapBefore === "tab" || pieces.length === 0) pieces.push([]);
    (pieces.at(-1) as LineRun[]).push(run);
  }
  return pieces.map((piece, i) => {
    // W-2130: a row read left to right can hold a piece, or a few words, read the other way.
    const turned = rtl ? undefined : rightToLeftPiece(piece, rtlPage, spaces);
    const own = turned?.runs ?? piece;
    return makeLine(own, pageIndex, row, i > 0, turned?.rtl ?? rtl, bars, spaces);
  });
}

function makeLine(
  runs: LineRun[],
  pageIndex: number,
  row: number,
  tabBefore: boolean,
  rtl: boolean,
  bars: Box[] = [],
  spaces: Box[] = [],
): Line {
  const first = runs[0] as LineRun;
  if (first.gapBefore === "tab") runs[0] = { ...first, gapBefore: "none" };
  // W-07: a soft hyphen survives only at the end of a line.
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i] as LineRun;
    if (i < runs.length - 1 && run.text.includes("­")) {
      runs[i] = { ...run, text: run.text.replace(/­/g, "") };
    }
  }
  // W-12: reference baseline and size are the ones carrying the most characters.
  // W-270: a stacked limit never sets it (a long "k=1" under a sum outweighed "bkδk").
  // W-1385 (new in WP-DS): nor does a hanging sign (W-11) while a run of the line's own type
  // stands on a baseline: a piece of a display's row cut off at a tab (")²] ," closing the
  // row, its big brackets hanging from their tops) took the brackets' baseline, its comma
  // became a subscript and the piece a line of its own, outside the display's picture.
  const unlimited = runs.some((r) => !r.stackedLimit) ? runs.filter((r) => !r.stackedLimit) : runs;
  // W-1860: nor does a long raised note list, in a short piece of a line cut off at a wide space
  // ("67.8%)" and its note numbers): the words became its subscripts and the piece small type.
  const refRuns = standingRuns(unlimited.filter((r) => !raisedList(unlimited, r)));
  let baseline = modeBy(refRuns, (r) => round(r.baseline, 0.5), charCount) ?? first.baseline;
  let onBaseline = runs.filter((r) => Math.abs(r.baseline - baseline) <= 0.5);
  let size =
    modeBy(onBaseline.length ? onBaseline : runs, (r) => round(r.size, 0.25), charCount) ??
    first.size;
  // W-12 (changed in X4 round, fourth pass): in a short piece (a table cell's "V_gg", "C_dc")
  // the script can carry more letters than its symbol. When the reference holds at most 4
  // characters and a letter run on another baseline is larger by the script ratio, that run
  // is the reference: the symbol, not its subscript, sets the line.
  const big = runs.filter(
    (r) => /\p{L}/u.test(r.text) && r.size * SUPSUB_SIZE_RATIO >= size && r.size > size,
  );
  const refChars = onBaseline.reduce((n, r) => n + charCount(r), 0);
  const top = big.reduce<LineRun | undefined>((a, b) => (!a || b.size > a.size ? b : a), undefined);
  if (
    top &&
    (refChars <= 4 || onlyAttached(runs, baseline)) &&
    Math.abs(top.baseline - baseline) > 0.5
  ) {
    baseline = top.baseline;
    size = top.size;
    onBaseline = runs.filter((r) => Math.abs(r.baseline - baseline) <= 0.5);
  }
  for (const run of runs) {
    // W-12 (changed in WP-BM): an accent raised over its letter is the letter's, not a script
    // (marked one, it joined the letter's stacked scripts and was read after them).
    if (runs.some((r) => r !== run && raisedAccent(run, r, size) && overlapsHalf(run, r))) continue;
    const script = supSub(run, baseline, size);
    if (script) run.script = script;
  }
  scriptFractions(runs, bars, baseline, size);
  slashFractions(runs, baseline, size);
  // W-1427: a fraction inside a script runs on from the script before it.
  for (let i = 1; i < runs.length; i++) {
    const run = runs[i] as LineRun;
    const prev = runs[i - 1] as LineRun;
    if (
      run.script &&
      prev.script === run.script &&
      run.gapBefore === "space" &&
      run.text.includes("/") &&
      run.x - (prev.x + prev.width) <= NULL_DELIMITER_EM * size
    )
      run.gapBefore = "none";
  }
  // W-1346: a script's own script joins it ("‖y‖_K" with "−1" over the "K").
  if (!rtl)
    runs.splice(
      0,
      runs.length,
      ...nestScripts(
        runs,
        (r) => r.script !== undefined && r.size <= SUPSUB_SIZE_RATIO * size,
        baseline,
      ),
    );
  stackScripts(runs, rtl, spaces);
  overAccents(runs);
  vectorArrows(runs);
  notSigns(runs);
  return {
    pageIndex,
    runs,
    text: lineText(runs),
    box: unionBox(runs),
    baseline,
    size,
    dir: rtl ? "rtl" : "ltr",
    row,
    tabBefore,
  };
}

/**
 * W-1385: the runs that may set a line's baseline: all of them, or, in a line with a hanging
 * sign, the others of full size (at least the script ratio of the largest), when it has any.
 */
function standingRuns(runs: LineRun[]): LineRun[] {
  if (!runs.some(hangs)) return runs;
  const rest = runs.filter((r) => !hangs(r));
  const top = Math.max(0, ...rest.map((r) => r.size));
  const hung = Math.max(...runs.filter(hangs).map((r) => r.size));
  const full = rest.filter((r) => r.size >= SUPSUB_SIZE_RATIO * Math.max(top, hung));
  return full.length ? full : runs;
}

/**
 * W-12 (changed in WP-BO): the runs on `baseline` never start a word of their own: each comes
 * straight after a run on another baseline (no space between), or carries on one that does.
 * Such runs are the scripts of the symbols around them, however many letters they carry
 * ("q̃_{t,i} = q_{t,i}T_t" on a small line: the indices outnumber their symbols).
 */
function onlyAttached(runs: LineRun[], baseline: number): boolean {
  let any = false;
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i] as LineRun;
    if (Math.abs(run.baseline - baseline) > 0.5) continue;
    // The first run of a line, or one after a space, starts a word.
    if (i === 0 || run.gapBefore !== "none") return false;
    any = true;
  }
  return any;
}

/** W-1731: the page's glyphs and rules, for formulas read again from their glyphs. */
export interface FormulaGlyphs {
  glyphs: EqGlyph[];
  rules: EqRule[];
  pageIndex: number;
}

type FormulaProbe = (
  v: FormulaVerdict & { page: number; rule: string; box: Box; source: string },
) => void;
let formulaProbe: FormulaProbe | undefined;
/** W-1731: for development probes: each formula's verdict. */
export function probeFormulas(probe: FormulaProbe | undefined): void {
  formulaProbe = probe;
}

/** W-1301: how far a fraction bar's ends may lie from its terms', in the terms' size. */
const BAR_END_EM = 0.5;
/** W-1303: how far a stacked term's foot (over) or top (under) may lie from its bar, in its size. */
const TERM_GAP_EM = 0.5;
/** W-1303: the most characters in a stacked fraction (a short inline term, not a display). */
const STACKED_MAX_CHARS = 40;
/** How far, in the terms' size, a term's own script may hang past the terms' band. */
const SCRIPT_REACH_EM = 0.5;
/** W-1345: the pieces a tall bar is drawn in. */
const BAR_PIECE = /^[|∣‖∥]$/u;
/** W-1345: the most a bar's next piece may start under the end of the one over it, × size. */
const PIECE_GAP_EM = 0.15;

/**
 * W-1345 (new in WP-DR): a tall bar (TeX's \left| or \big|) is drawn as a glyph and its
 * pieces stacked under it, each a "∣" of its own with its own baseline, so each made a line of
 * its own ("∣" over and under the sentence it encloses). Pieces of the same bar, one under
 * the next at the same x (within `PIECE_GAP_EM` of each other), become one run as tall as
 * them all, on the top piece's baseline, which W-11 hangs on the row it is drawn across. A
 * piece under the last character of a run ending in the same bar (")∣") goes into it.
 */
export function stackedBars(runs: Run[]): Run[] {
  const pieces = runs
    .filter((r) => BAR_PIECE.test(r.text.trim()))
    .sort((a, b) => a.x - b.x || a.y - b.y);
  if (!pieces.length) return runs;
  const gone = new Set<Run>();
  const grown = new Map<Run, Run>();
  const below = (top: Run, p: Run) =>
    p.y > top.y + 0.3 * top.height && p.y <= top.y + top.height + PIECE_GAP_EM * top.size;
  for (const p of pieces) {
    if (gone.has(p)) continue;
    const ch = p.text.trim();
    let cur: Run = grown.get(p) ?? p;
    for (let more = true; more; ) {
      more = false;
      for (const q of pieces) {
        if (q === p || gone.has(q) || q.text.trim() !== ch) continue;
        if (Math.abs(q.x - cur.x) > 0.1 * q.size || !below(cur, q)) continue;
        cur = { ...cur, height: Math.max(cur.height, q.y + q.height - cur.y) };
        gone.add(q);
        more = true;
      }
    }
    if (cur !== p) grown.set(p, cur);
  }
  // A piece under a run whose last character is that bar.
  for (const p of pieces) {
    if (gone.has(p)) continue;
    const ch = p.text.trim();
    for (const r of runs) {
      if (r === p || gone.has(r) || BAR_PIECE.test(r.text.trim())) continue;
      const t = r.text.trimEnd();
      if (!t.endsWith(ch) || t.length < 2) continue;
      if (p.x < r.x || p.x + p.width > r.x + r.width + 0.1 * r.size) continue;
      if (!below(grown.get(r) ?? r, p)) continue;
      const base = grown.get(r) ?? r;
      grown.set(r, { ...base, height: Math.max(base.height, p.y + p.height - base.y) });
      gone.add(p);
      break;
    }
  }
  if (!gone.size && !grown.size) return runs;
  return runs.filter((r) => !gone.has(r)).map((r) => grown.get(r) ?? r);
}

/** W-1344: how far a radical's overbar may start from its sign's end, × the sign's size. */
const ROOT_BAR_EM = 0.3;

/**
 * W-1344 (new in WP-DR): TeX's radical sign hangs from its baseline like the big signs (its
 * box from the text layer lies over its radicand), and the radicand is the text under the
 * level rule drawn from the sign's top: "√" made a line of its own or a superscript before
 * the radicand ("O(^√1/N)"). A "√" with a rule starting at its end, at the height of its
 * baseline, is moved onto the baseline of the largest run under that rule; a radicand of more
 * than one word or sign is put in brackets ("√(N log N)"). The rule is no fraction bar.
 */
export function radicals(runs: Run[], bars: Box[]): { runs: Run[]; bars: Box[] } {
  if (!bars.length || !runs.some((r) => r.text.trim() === "√")) return { runs, bars };
  const used = new Set<Box>();
  const out = [...runs];
  for (let i = 0; i < out.length; i++) {
    const sign = out[i] as Run;
    if (sign.text.trim() !== "√") continue;
    // A big radical from an extension font already hangs on its row (W-11): it stays where it
    // is, but W-1380 still brackets its radicand.
    const hanging = hangs(sign);
    const end = sign.x + sign.width;
    const bar = bars.find(
      (b) =>
        !used.has(b) &&
        Math.abs(b.x - end) <= ROOT_BAR_EM * sign.size &&
        b.width > 0.3 * sign.size &&
        b.y >= sign.y - ROOT_BAR_EM * sign.size &&
        b.y <= sign.baseline + 0.4 * sign.size,
    );
    if (!bar) continue;
    const under = out.filter((r) => {
      if (r === sign || !r.text.trim()) return false;
      const mid = r.x + r.width / 2;
      return (
        mid > bar.x &&
        mid < bar.x + bar.width &&
        r.y >= bar.y - 0.2 * r.size &&
        r.y <= bar.y + 0.8 * sign.size
      );
    });
    // W-1357: a comma or stop at the radicand's end is not under the root ("max{√(t+1),
    // √(T−t)}"), whether a run of its own or the end of the last run past the rule's end: it
    // comes after the closing bracket.
    const barEnd = bar.x + bar.width;
    const ends = (r: Run) => r.x + r.width;
    // W-1357 (changed later in WP-DR): a radicand that is the head of a longer run ("2, which
    // puts it …" under a rule over the "2") is split off at the rule's end, by the run's mean
    // character width, when that cut falls after a character that is no space.
    if (!under.length) {
      const host = out.find(
        (r) =>
          r !== sign &&
          Math.abs(r.x - bar.x) <= ROOT_BAR_EM * sign.size &&
          ends(r) > barEnd + 0.5 * r.size &&
          r.y >= bar.y - 0.2 * r.size &&
          r.y <= bar.y + 0.8 * sign.size,
      );
      const chars = host ? [...host.text] : [];
      const cw = host && chars.length ? host.width / chars.length : 0;
      const n = cw > 0 ? Math.round((barEnd - (host as Run).x) / cw) : 0;
      if (host && n >= 1 && n < chars.length && /\S/u.test(chars[n - 1] as string)) {
        const k = out.indexOf(host);
        const head = { ...host, text: chars.slice(0, n).join(""), width: n * cw };
        const tail = {
          ...host,
          text: chars.slice(n).join(""),
          x: host.x + n * cw,
          width: host.width - n * cw,
          order: host.order + 0.75,
          gapBefore: "none" as const,
        };
        out[k] = head;
        out.push(tail);
        under.push(head);
      }
    }
    for (let more = true; more && under.length > 1; ) {
      const lastRun = under.reduce((a, b) => (ends(b) > ends(a) ? b : a));
      more = /^[,;.]$/u.test(lastRun.text.trim());
      if (more) under.splice(under.indexOf(lastRun), 1);
    }
    if (!under.length) continue;
    const last = under.reduce((a, b) => (b.x + b.width > a.x + a.width ? b : a));
    const stop = /^(.*\S)\s*([,;.])$/su.exec(last.text);
    if (stop && last.x + last.width > barEnd + 0.1 * last.size) {
      const k = out.indexOf(last);
      const keep = Math.max(barEnd - last.x, 0.5 * last.width);
      const head = { ...last, text: stop[1] as string, width: keep };
      const tail = {
        ...last,
        text: stop[2] as string,
        x: last.x + keep,
        width: last.width - keep,
        order: last.order + 0.75,
        gapBefore: "none" as const,
      };
      out[k] = head;
      out.push(tail);
      under[under.indexOf(last)] = head;
    }
    // The radicand's baseline is its letters', not that of a big sign hanging in it.
    const plain = under.filter((r) => !hangs(r) && !DELIMITER_ONLY.test(r.text));
    const big = (plain.length ? plain : under).reduce((a, b) =>
      b.size > a.size || (b.size === a.size && b.text.length > a.text.length) ? b : a,
    );
    used.add(bar);
    const baseline = big.baseline;
    if (!hanging)
      out[i] = {
        ...sign,
        y: bar.y,
        height: Math.max(sign.height, baseline - bar.y + 0.2 * sign.size),
        baseline,
      };
    // Brackets when the radicand's letters (its scripts aside) are more than one word.
    const text = termText(under.filter((r) => r.size > SUPSUB_SIZE_RATIO * big.size));
    // Not when a run under the rule carries on past its end ("P F" under a rule over "P"):
    // the bracket could only close after the whole run.
    const past = under.some((r) => r.x + r.width > bar.x + bar.width + 0.2 * r.size);
    // W-1380: the overbar spans a fraction's bar too ("√(2/P)" set with a stacked fraction):
    // a level rule under the radical's, within its span, makes the radicand more than one atom.
    const inner = bars.filter(
      (b) =>
        b !== bar &&
        b.y > bar.y + 0.2 * sign.size &&
        b.y < bar.y + 1.5 * sign.size &&
        b.x >= bar.x - 0.1 * sign.size &&
        b.x + b.width <= bar.x + bar.width + 0.1 * sign.size,
    );
    const stacked = inner.length > 0;
    if (!past && (stacked || bracketTerm(text) !== text)) {
      out[i] = { ...(out[i] as Run), text: "√(" };
      // The closing bracket takes no width, so no run it touches is pushed to another line;
      // W-1357: it stands a hair inside the radicand's end, before a comma set right after it.
      // W-1380: past a stacked fraction's terms or its bar, whichever reaches further.
      const right =
        Math.max(...under.map((r) => r.x + r.width), ...inner.map((b) => b.x + b.width)) - 0.01;
      // W-1380: a hanging radical's radicand may begin with small runs (a fraction's terms, a
      // sum's limits): the bracket closes on the line of the full-size text beside the sign.
      const host =
        hanging && (stacked || big.size < 0.9 * sign.size) ? lineHost(out, sign, under) : undefined;
      out.push({
        ...(host ?? big),
        text: ")",
        x: right,
        width: 0,
        order: Math.max(...under.map((r) => r.order)) + 0.5,
      });
    }
  }
  return { runs: out, bars: bars.filter((b) => !used.has(b)) };
}

/**
 * W-1380: the full-size run nearest a hanging radical on its line (beside it, its baseline
 * under the sign's top), whose baseline the radicand's closing bracket takes.
 */
function lineHost(runs: Run[], sign: Run, under: Run[]): Run | undefined {
  let best: Run | undefined;
  let bestGap = Number.POSITIVE_INFINITY;
  for (const r of runs) {
    if (r === sign || under.includes(r) || !r.text.trim() || hangs(r)) continue;
    if (r.size < 0.9 * sign.size || r.baseline <= sign.baseline) continue;
    if (r.baseline > sign.baseline + 2.5 * sign.size) continue;
    const gap = r.x + r.width <= sign.x ? sign.x - (r.x + r.width) : r.x - sign.x;
    if (gap < 0 || gap > 20 * sign.size) continue;
    if (gap < bestGap) {
      bestGap = gap;
      best = r;
    }
  }
  return best;
}

/** W-1342: a run touching the end of a larger run that is in neither term is that run's script. */
function scriptOfOutsider(runs: Run[], r: Run, ups: Run[], downs: Run[]): boolean {
  return runs.some(
    (o) =>
      o.size * SUPSUB_SIZE_RATIO >= r.size &&
      Math.abs(r.x - (o.x + o.width)) <= SCRIPT_TOUCH_EM * o.size &&
      r.y < o.y + o.height &&
      r.y + r.height > o.y &&
      o !== r &&
      !ups.includes(o) &&
      !downs.includes(o),
  );
}

/** W-1342: how far over (or under) its line's maths axis a bar sets a raised fraction, × size. */
const RAISED_FRACTION_EM = 0.15;

/**
 * W-1303 (new in WP-DO): a fraction set in a line whose terms are small and stacked around a
 * level bar, read before rows are built. Its terms sit as far over and under the line as a
 * line's pitch allows, so W-11 sent the numerator to the line above (as a subscript, "Proof.₁")
 * and the denominator to a line of its own, and W-1301 never saw both terms on one line. When
 * a bar has small runs just over it and just under it, all within its span, and a larger run
 * beside it (left or right, within an em) whose box reaches the bar's height, the terms become
 * one run, "numerator/denominator" (a term of more than one word or sign in brackets), on that
 * neighbour's baseline and size. Inner bars go first, so a fraction in a term is read inside it.
 */
export function stackedFractions(runs: Run[], bars: Box[], read?: FormulaGlyphs): Run[] {
  if (!bars.length) return runs;
  let out = runs;
  // W-1641: the blank after a digit can extend past the bar without moving its ink.
  const inkEnd = (r: Run) => r.x + (/^\d $/.test(r.text) ? r.width / r.text.length : r.width);
  const sorted = [...bars].sort((a, b) => a.width - b.width);
  for (const bar of sorted) {
    const mid = bar.y + bar.height / 2;
    const within = (r: Run) =>
      r.x >= bar.x - BAR_END_EM * r.size && inkEnd(r) <= bar.x + bar.width + BAR_END_EM * r.size;
    // W-1713: some symbol fonts report a box deep enough for the largest
    // glyph in the font. A single ordinary symbol still sits on its baseline.
    const foot = (r: Run) =>
      r.style?.math && r.height > 1.5 * r.size && /^\p{Sm}$/u.test(r.text) && !hangs(r)
        ? r.baseline + 0.2 * r.size
        : r.y + r.height;
    const ups = out.filter(
      (r) => within(r) && foot(r) <= mid + 0.25 * r.size && foot(r) >= mid - TERM_GAP_EM * r.size,
    );
    const downs = out.filter(
      (r) => within(r) && r.y >= mid - 0.25 * r.size && r.y <= mid + TERM_GAP_EM * r.size,
    );
    if (!ups.length || !downs.length) continue;
    // W-1303 (changed in WP-DO, second part): the terms' own scripts, smaller still, hang
    // below (or rise above) their band.
    const termEm = Math.max(...ups.map((r) => r.size), ...downs.map((r) => r.size));
    const upTop = Math.min(...ups.map((r) => r.y));
    const downFoot = Math.max(...downs.map((r) => r.y + r.height));
    for (const r of out) {
      if (!within(r) || r.size >= termEm || ups.includes(r) || downs.includes(r)) continue;
      // W-1342 (new in WP-DR): not a script of a letter outside the terms (a subscript of the
      // line over the fraction).
      if (scriptOfOutsider(out, r, ups, downs)) continue;
      if (r.y >= mid && r.y < downFoot + SCRIPT_REACH_EM * termEm) downs.push(r);
      else if (r.y + r.height <= mid && r.y + r.height > upTop - SCRIPT_REACH_EM * termEm)
        ups.push(r);
    }
    const terms = [...ups, ...downs];
    // W-1342 (new in WP-DR): the terms' size is their letters', not that of a bracket set at
    // text size round a small term ("(B₍ᵢ₎(z))⁻¹" over "P").
    const lettered = terms.filter((r) => !DELIMITER_ONLY.test(r.text));
    const em = Math.max(...(lettered.length ? lettered : terms).map((r) => r.size));
    const left = Math.min(...terms.map((r) => r.x));
    const right = Math.max(...terms.map((r) => r.x + r.width));
    if (Math.abs(left - bar.x) > BAR_END_EM * em) continue;
    if (Math.abs(Math.max(...terms.map(inkEnd)) - (bar.x + bar.width)) > BAR_END_EM * em) continue;
    if (terms.reduce((n, r) => n + charCount(r), 0) > STACKED_MAX_CHARS) continue;
    // The line the fraction sits in: a larger run beside the bar, its box across the bar.
    const besides = out.filter(
      (r) =>
        !terms.includes(r) &&
        r.size * SUPSUB_SIZE_RATIO >= em &&
        r.y < mid &&
        r.y + r.height > mid &&
        (Math.abs(r.x + r.width - left) <= r.size || Math.abs(r.x - right) <= r.size),
    );
    // A big bracket's glyph sits on a baseline of its own (TeX sets it high): a letter or sign
    // beside the bar gives the line, a bracket only when nothing else stands there.
    // W-1342 (new in WP-DR): so does a sign hanging from a baseline of its own (a sum).
    const odd = (r: Run) => DELIMITER_ONLY.test(r.text) || hangs(r);
    const gap = (r: Run) =>
      Math.min(Math.abs(r.x + r.width - left), Math.abs(r.x - right)) + (odd(r) ? 1000 : 0);
    const host = besides.sort((a, b) => gap(a) - gap(b))[0];
    if (!host) continue;
    const first = [...terms].sort((a, b) => a.x - b.x)[0] as Run;
    // W-1342: a bar sits on its line's maths axis. With only a hanging sign or bracket beside
    // it, the line's baseline is found from the bar; a bar well over (under) the host's axis
    // is a fraction in a script ("K^{1/2}"), which keeps its terms' size and its height.
    const axis = host.baseline - AXIS_EM * host.size;
    const raised = odd(host) ? 0 : axis - mid;
    const script = Math.abs(raised) > RAISED_FRACTION_EM * host.size;
    const baseline = odd(host) ? mid + AXIS_EM * host.size : host.baseline - (script ? raised : 0);
    const run: Run = {
      ...first,
      ...fractionText(ups, downs),
      x: left,
      width: right - left,
      y: baseline - (host.baseline - host.y),
      height: host.height,
      baseline,
      size: script ? em : host.size,
      order: Math.min(...terms.map((r) => r.order)),
      // W-1382: the terms' ink, over and under the line, for S9's step between lines.
      ink: {
        top: Math.min(...terms.map((r) => r.ink?.top ?? r.y)),
        bottom: Math.max(...terms.map((r) => r.ink?.bottom ?? r.y + r.height)),
      },
    };
    delete run.stackedLimit;
    delete run.capSize;
    // W-1731: the fraction read again from its glyphs.
    if (read) {
      const ink = run.ink ?? { top: run.y, bottom: run.y + run.height };
      // the terms' ink and the bar, which may reach past the terms
      const x0 = Math.min(left, bar.x);
      const x1 = Math.max(right, bar.x + bar.width);
      const box = { x: x0, y: ink.top, width: x1 - x0, height: ink.bottom - ink.top };
      const v = checkFormula(run.text, box, em, read.glyphs, read.rules, host.size);
      formulaProbe?.({ page: read.pageIndex, rule: "W-1303", box, source: run.text, ...v });
      if (v.verdict === "replace") run.mathReading = { source: run.text, text: v.text };
    }
    const gone = new Set(terms);
    out = [...out.filter((r) => !gone.has(r)), run];
  }
  return out;
}

/**
 * W-1301 (new in WP-DN): a fraction set in a line ("1/N" as TeX's text-style \frac): its
 * numerator and denominator are small and set high and low, so W-12 read them as a superscript
 * and a subscript stacked over one place, and wrote the subscript first: "N" then "1" read
 * "N1". When a level rule runs between them (under every raised run, over every lowered one)
 * and spans them (its ends within `BAR_END_EM` of theirs), the group is a fraction: one run on
 * the line's baseline, "1/N", a term of more than one word or sign in brackets.
 */
function scriptFractions(runs: LineRun[], bars: Box[], baseline: number, size: number): void {
  if (!bars.length) return;
  for (let i = 0; i < runs.length; ) {
    let j = i;
    while (j < runs.length && (runs[j] as LineRun).script) j++;
    const group = runs.slice(i, j);
    const found = group.length >= 2 ? fractionInGroup(group, bars) : undefined;
    if (found) {
      const { from, to, ups, downs } = found;
      const parts = group.slice(from, to);
      const first = parts[0] as LineRun;
      const box = unionBox(parts);
      // Terms raised and lowered round the line's baseline make a fraction on it (W-1301);
      // terms all on one side are a fraction inside a script (W-1343), which stays one.
      const kinds = new Set(parts.map((r) => r.script));
      const onLine = kinds.size > 1;
      const run: LineRun = {
        ...first,
        ...fractionText(ups, downs),
        x: box.x,
        width: box.width,
        y: box.y,
        height: box.height,
        baseline: onLine ? baseline : first.baseline,
        size: onLine ? size : Math.max(...parts.map((r) => r.size)),
        gapBefore: first.gapBefore,
      };
      if (onLine) delete run.script;
      runs.splice(i + from, to - from, run);
      j = i + group.length - (to - from) + 1;
    }
    i = Math.max(j, i + 1);
  }
}

/**
 * W-1426 (new in WP-DV): a fraction set with a slash between small terms (\nicefrac, \sfrac,
 * xfrac): its numerator raised, a slash, its denominator small on the line's baseline or under
 * it. W-12 took the numerator for a superscript of what stood before it ("γ = ^P/N"). Small
 * raised runs, a run that is only a slash, and small runs after it on or under the baseline,
 * each within SLASH_FRACTION_GAP em of the next, become one run on the baseline:
 * "numerator/denominator", a term of more than one word or sign in brackets (as W-1301).
 */
function slashFractions(runs: LineRun[], baseline: number, size: number): void {
  const small = (r: LineRun) => r.size <= SUPSUB_SIZE_RATIO * size + 0.01;
  const near = (a: LineRun, b: LineRun) =>
    b.x - (a.x + a.width) <= SLASH_FRACTION_GAP * size && b.x - (a.x + a.width) >= -0.5 * size;
  for (let k = 1; k < runs.length - 1; k++) {
    const slash = runs[k] as LineRun;
    if (!/^[/⁄]$/u.test(slash.text.trim()) || slash.script) continue;
    let i = k;
    while (
      i > 0 &&
      (runs[i - 1] as LineRun).script === "sup" &&
      small(runs[i - 1] as LineRun) &&
      near(runs[i - 1] as LineRun, runs[i] as LineRun)
    )
      i--;
    if (i === k) continue;
    let j = k + 1;
    while (
      j < runs.length &&
      small(runs[j] as LineRun) &&
      (runs[j] as LineRun).script !== "sup" &&
      (runs[j] as LineRun).baseline >= baseline - 0.1 * size &&
      near(runs[j - 1] as LineRun, runs[j] as LineRun)
    )
      j++;
    if (j === k + 1) continue;
    const ups = runs.slice(i, k);
    const downs = runs.slice(k + 1, j);
    const first = ups[0] as LineRun;
    const last = downs.at(-1) as LineRun;
    const top = Math.min(...[...ups, slash, ...downs].map((r) => r.y));
    const low = Math.max(...[...ups, slash, ...downs].map((r) => r.y + r.height));
    const run: LineRun = {
      ...first,
      ...fractionText(ups, downs),
      x: first.x,
      width: last.x + last.width - first.x,
      y: top,
      height: low - top,
      baseline,
      size,
      gapBefore: first.gapBefore,
    };
    delete run.script;
    runs.splice(i, j - i, run);
    k = i;
  }
}
const SLASH_FRACTION_GAP = 0.3;
/**
 * W-1427 (new in WP-DV): TeX sets a fraction with its null delimiter space (1.2 pt) on each
 * side, and in a script that gap is wider than the space the text layer reads at the script's
 * size: "γ^{−m/2}" was written "γ^{−} ^{m/2}", two scripts with a space between. A fraction in
 * a script whose gap to the script before it is at most this, × the line's size, runs on.
 */
const NULL_DELIMITER_EM = 0.15;

/**
 * W-1301, W-1343: within a run of scripts, the stretch a level rule spans with runs just over
 * it and runs just under it, and nothing else across it. The bar must sit between the
 * raised runs' baselines and the lowered runs', its ends within `BAR_END_EM` of theirs.
 */
function fractionInGroup(
  group: LineRun[],
  bars: Box[],
): { from: number; to: number; ups: LineRun[]; downs: LineRun[] } | undefined {
  const em = Math.max(...group.map((r) => r.size));
  const left = Math.min(...group.map((r) => r.x));
  const right = Math.max(...group.map((r) => r.x + r.width));
  for (const b of bars) {
    if (b.x + b.width < left - BAR_END_EM * em || b.x > right + BAR_END_EM * em) continue;
    const mid = b.y + b.height / 2;
    const inside = (r: LineRun) =>
      r.x >= b.x - BAR_END_EM * r.size && r.x + r.width <= b.x + b.width + BAR_END_EM * r.size;
    const from = group.findIndex(inside);
    if (from < 0) continue;
    let to = from;
    while (to < group.length && inside(group[to] as LineRun)) to++;
    const parts = group.slice(from, to);
    if (group.slice(to).some(inside)) continue;
    const pe = Math.max(...parts.map((r) => r.size));
    const ups = parts.filter((r) => r.y + r.height <= mid + 0.25 * pe);
    const downs = parts.filter((r) => !ups.includes(r) && r.y >= mid - 0.25 * pe);
    if (!ups.length || !downs.length || ups.length + downs.length !== parts.length) continue;
    const pl = Math.min(...parts.map((r) => r.x));
    const pr = Math.max(...parts.map((r) => r.x + r.width));
    if (Math.abs(b.x - pl) > BAR_END_EM * pe || Math.abs(b.x + b.width - pr) > BAR_END_EM * pe)
      continue;
    if (mid < Math.min(...ups.map((r) => r.baseline))) continue;
    if (mid > Math.max(...downs.map((r) => r.baseline))) continue;
    return { from, to, ups, downs };
  }
  return undefined;
}

/**
 * W-12 (changed in check round): a subscript and a superscript stacked over the same place
 * ("𝑾" with "𝑘−1" below and "−1" above) come from the PDF interleaved by x. In a run of
 * scripts that overlap each other, the subscripts read first, then the superscripts, each in
 * x order: "W_{k−1}^{−1}", not "W_k−−11".
 */
function stackScripts(runs: LineRun[], rtl: boolean, spaces: Box[]): void {
  for (let i = 0; i < runs.length; ) {
    let j = i;
    while (j < runs.length && (runs[j] as LineRun).script) j++;
    const group = runs.slice(i, j);
    const overlaps =
      group.some((r) => r.script === "sub") &&
      group.some((r) => r.script === "sup") &&
      group.some((a, k) => group.slice(k + 1).some((b) => horizontalOverlap(a, b) > 0));
    // Only index text: a big delimiter piece ("⎛") set low is not a subscript to move.
    // W-1354: index text includes arrows and relations ("λ↘0", "n→∞", "i≤N").
    const simple = overlaps && group.every((r) => SCRIPT_TEXT.test(r.text));
    const operators = overlaps && !simple && operatorStack(group, rtl, spaces);
    if (simple || operators) {
      const lead = (group[0] as LineRun).gapBefore;
      const base = runs[i - 1];
      // W-1530: a geometric stack of an operator and index may share one place in EPUB.
      // A star or dagger on its own might be a prose note, so it cannot identify a stack.
      const canStack =
        operators &&
        !rtl &&
        lead === "none" &&
        base &&
        /\p{L}\p{M}*$/u.test(base.text) &&
        group.every(
          (r) => r.x + r.width <= base.x + base.width + MATH_STACK_WIDTH_EM * base.size,
        ) &&
        group.some((r) => r.script === "sup" && [...r.text].some(stackSign));
      const order = [
        ...group.filter((r) => r.script === "sub"),
        ...group.filter((r) => r.script === "sup"),
      ];
      order.forEach((r, k) => {
        runs[i + k] = {
          ...r,
          gapBefore: k === 0 ? lead : "none",
          ...(canStack ? { scriptStack: base.order } : {}),
        };
      });
    }
    i = Math.max(j, i + 1);
  }
}

const SCRIPT_TEXT = /^[\p{L}\p{N}\p{M}\s\u2212+\-=*,.'\u2032()\u2190-\u21ff<>≤≥≠∈∉⊂⊆∞]+$/u;

// W-1520: a symbol on one level can interrupt the other ("B_k^⊤_{+1}"). Require both
// levels to start together and stop short of joining a separate index after a word space.
const SCRIPT_OPERATOR = /[⊤⊥∥∗⋆†◦⋄•×⊗±∓/:[\]]/u;

/** W-1530: only short indices fit together in an unbreakable box on a narrow reader. */
const MATH_STACK_WIDTH_EM = 3;

const stackSign = (ch: string) =>
  SCRIPT_OPERATOR.test(ch) && /\p{Sm}/u.test(ch) && !/[∗⋆]/u.test(ch);

function operatorStack(group: LineRun[], rtl: boolean, spaces: Box[]): boolean {
  const lower = group.filter((r) => r.script === "sub");
  const upper = group.filter((r) => r.script === "sup");
  if (!lower[0] || !upper[0] || horizontalOverlap(lower[0], upper[0]) <= 0) return false;
  // A wide index can hide a word gap on the other level. Measure each level on its own.
  for (const level of [lower, upper]) {
    // W-1520: a sign from the next line can sit under an index on a third baseline.
    const first = level[0] as LineRun;
    if (
      level.some(
        (r) => Math.abs(first.baseline - r.baseline) >= BASELINE_TOL * Math.min(first.size, r.size),
      )
    )
      return false;
    if (insertSpaces(level, rtl, spaces).some((r) => r.gapBefore !== "none")) return false;
  }
  return group.every(
    (r, i) =>
      (i === 0 || r.gapBefore === "none") &&
      [...r.text].every((ch) => SCRIPT_TEXT.test(ch) || SCRIPT_OPERATOR.test(ch)),
  );
}

/** Spacing accents and the combining marks they stand for over a symbol (W-12). */
const SPACING_ACCENT: Record<string, string> = {
  "\u02DC": "\u0303",
  "~": "\u0303",
  "\u02C6": "\u0302",
  "^": "\u0302",
  "\u00AF": "\u0304",
  "\u02C9": "\u0304",
  "\u02D9": "\u0307",
  "\u00A8": "\u0308",
  "\u00B4": "\u0301",
  "`": "\u0300",
  "\u02C7": "\u030C",
  "\u02D8": "\u0306",
  // W-2077: a cedilla or an ogonek drawn before its letter ("¸" under the "s" after it)
  "\u00B8": "\u0327",
  "\u02DB": "\u0328",
  // W-2136: the vector arrow has no spacing form: a symbol font's arrow reads as its mark
  "\u20D7": "\u20D7",
};

/**
 * W-12 (changed in check round): a spacing accent drawn over the symbol after it ("˜" over
 * "𝑩", from \tilde{B}) is that symbol's combining mark: "𝑩̃", one word, never an accent left
 * on its own when the line wraps.
 */
function isAccent(text: string): boolean {
  return SPACING_ACCENT[text.trim()] !== undefined;
}

/** A run whose last character is a spacing accent, drawn over the next symbol (W-11). */
function endsInAccent(text: string): boolean {
  const t = text.trim();
  return isAccent(t) || (t.length > 1 && isAccent(t.slice(-1)));
}

function overAccents(runs: LineRun[]): void {
  // An accent the PDF placed just after its symbol goes before it, as it is drawn over it.
  for (let i = 0; i + 1 < runs.length; i++) {
    const run = runs[i] as LineRun;
    const next = runs[i + 1] as LineRun;
    if (isAccent(next.text) && !isAccent(run.text) && [...run.text].length === 1) {
      if (next.x < run.x + run.width - 0.1 && next.x + next.width > run.x + 0.1) {
        runs[i] = { ...next, gapBefore: run.gapBefore };
        runs[i + 1] = { ...run, gapBefore: "none" };
        // W-12 (changed in WP-BM): the run after was spaced from the accent's end; the letter
        // reaching past it ("Q" under "˜", then its script) sets that gap.
        const after = runs[i + 2];
        if (after?.gapBefore === "space" && run.x + run.width > next.x + next.width) {
          const gap = insertSpaces([run, after])[1]?.gapBefore ?? "space";
          runs[i + 2] = { ...after, gapBefore: gap };
        }
      }
    }
  }
  for (let i = 0; i + 1 < runs.length; i++) {
    const run = runs[i] as LineRun;
    const next = runs[i + 1] as LineRun;
    const accent = run.text.at(-1) ?? "";
    const mark = SPACING_ACCENT[accent];
    if (!mark || next.gapBefore !== "none" || next.x >= run.x + run.width - 0.1) continue;
    const chars = [...next.text];
    if (chars.length === 0 || !/[\p{L}\p{N}]/u.test(chars[0] as string)) continue;
    // W-2077: no figure takes a cedilla or an ogonek; the sign beside it is a bracket's piece
    if (/[¸˛]/.test(accent) && !/\p{L}/u.test(chars[0] as string)) continue;
    const before = run.text.slice(0, -accent.length);
    runs[i] = { ...run, text: before };
    runs[i + 1] = {
      ...next,
      // an accent stands on a dotless i as on an "i"
      text:
        ((chars[0] === "ı" ? "i" : (chars[0] as string)) + mark).normalize("NFC") +
        chars.slice(1).join(""),
      gapBefore:
        before.trim() === "" ? run.gapBefore : /\s$/.test(before) ? "space" : next.gapBefore,
    };
    if (before.trim() === "") {
      runs.splice(i, 1);
      i--;
    } else if (/\s$/.test(before)) runs[i] = { ...run, text: before.trimEnd() };
  }
}

const VEC = "\u20D7";
const ONE_LETTER = /^\p{L}$/u;
/** W-2136: how far (em) past a run's end the letter under its last arrow may start. */
const ARROW_REACH_EM = 1;

/**
 * W-2136 (new in WP-HC): TeX draws a vector arrow before the symbol it stands over, and runs
 * keep it where it was drawn: "We write⃗ x", ",⃗y". An arrow goes on a symbol of its own: one
 * that follows a single letter stays on it ("x⃗"); any other (after a word's last letter, a
 * comma, a bracket or a space) moves onto the first letter after it, in its run or at the start
 * of the next one, when that starts within `ARROW_REACH_EM` of its run's end. An arrow with no
 * letter after it stays where it is.
 */
function vectorArrows(runs: LineRun[]): void {
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i] as LineRun;
    if (!run.text.includes(VEC)) continue;
    const chars = [...run.text];
    let carry = false;
    const out: string[] = [];
    for (let k = 0; k < chars.length; k++) {
      const c = chars[k] as string;
      if (c === VEC) {
        // (marks already on the letter before, such as a dot, are skipped: "L̇" is one letter)
        const j = lastBase(out, out.length - 1);
        const prev = out[j] ?? "";
        const single = ONE_LETTER.test(prev) && !ONE_LETTER.test(out[lastBase(out, j - 1)] ?? "");
        const rest = chars.slice(k + 1).join("");
        if (single || (!/^\s*\p{L}/u.test(rest) && !nextLetter(runs, i, rest))) out.push(c);
        else carry = true;
        continue;
      }
      out.push(c);
      if (carry && ONE_LETTER.test(c)) {
        out.push(VEC);
        carry = false;
      }
    }
    // the arrow drawn just before a run's end goes on the next run's first letter
    const text = out.join("").replace(/\s+$/u, (sp) => (carry ? "" : sp));
    if (carry) {
      const next = runs[i + 1] as LineRun;
      const [first = "", ...more] = [...next.text];
      runs[i + 1] = { ...next, text: first + VEC + more.join("") };
      if (text === "") {
        runs[i + 1] = { ...(runs[i + 1] as LineRun), gapBefore: run.gapBefore };
        runs.splice(i, 1);
        i--;
        continue;
      }
    }
    if (text !== run.text) runs[i] = { ...run, text };
  }
}

/** W-2136: the index of the last character at or before `k` that is not a combining mark. */
function lastBase(chars: string[], k: number): number {
  let j = k;
  while (j >= 0 && /\p{M}/u.test(chars[j] as string)) j--;
  return j;
}

/** W-2136: the next run starts with a letter within reach of this run's end. */
function nextLetter(runs: LineRun[], i: number, rest: string): boolean {
  if (rest.trim() !== "") return false;
  const run = runs[i] as LineRun;
  const next = runs[i + 1];
  return (
    next !== undefined &&
    /^\p{L}/u.test(next.text) &&
    next.x - (run.x + run.width) <= ARROW_REACH_EM * run.size
  );
}

/** W-12 (changed in WP-M): a sign and its negation, drawn as the sign with a slash over it. */
const NEGATED: Record<string, string> = {
  "=": "≠",
  "<": "≮",
  ">": "≯",
  "∈": "∉",
  "∋": "∌",
  "≤": "≰",
  "≥": "≱",
  "≡": "≢",
  "∼": "≁",
  "≈": "≉",
  "≃": "≄",
  "≅": "≇",
  "⊂": "⊄",
  "⊃": "⊅",
  "⊆": "⊈",
  "⊇": "⊉",
  "∃": "∄",
  "|": "∤",
  "∥": "∦",
  "→": "↛",
};
const NOT_IN_RUN = /̸(\s*)(.)/gu;

/**
 * W-12 (changed in WP-M): TeX's \not is a zero-width slash (U+0338) drawn over the sign after
 * it, so the text reads "x̸ = y": the slash on the letter before and the sign apart. A slash
 * and the sign it is drawn over are the one negated sign ("x ≠ y").
 */
function notSigns(runs: LineRun[]): void {
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i] as LineRun;
    if (!run.text.includes("̸")) continue;
    const text = run.text.replace(NOT_IN_RUN, (m, s: string, c: string) =>
      NEGATED[c] ? s + NEGATED[c] : m,
    );
    if (text !== run.text) runs[i] = { ...run, text };
    const cur = runs[i] as LineRun;
    const next = runs[i + 1];
    const t = cur.text.trimEnd();
    if (!next || !t.endsWith("̸")) continue;
    const sign = NEGATED[next.text.trimStart()[0] ?? ""];
    if (!sign) continue;
    const before = t.slice(0, -1);
    runs[i + 1] = {
      ...next,
      text: sign + next.text.trimStart().slice(1),
      gapBefore: before.trim() === "" ? cur.gapBefore : "space",
    };
    if (before.trim() === "") {
      runs.splice(i, 1);
      i--;
    } else runs[i] = { ...cur, text: before };
  }
}

const JOINED_LETTER =
  /(?=[\p{L}\p{M}])[\u0590-\u05FF\u0600-\u06FF\u0750-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF\u0900-\u0DFF]/u;

/** W-12, measured against the line's reference baseline and size (not its first run). */
function supSub(run: Run, baseline: number, size: number): "sup" | "sub" | undefined {
  // (Changed in language round) dots, marks and letter pieces of joined scripts sit above and
  // below the line by design: a run of Arabic, Hebrew or Devanagari letters, or of marks
  // alone, is never a superscript or subscript. Note markers (digits) still are.
  if (JOINED_LETTER.test(run.text) || /^[\p{M}\s]+$/u.test(run.text)) return undefined;
  // (Changed in WP-M) a hanging sign (W-11) is level with the row it is drawn across.
  if (hangs(run)) return undefined;
  const raise = baseline - run.baseline;
  const smaller = run.size <= SUPSUB_SIZE_RATIO * size;
  const minShift = SUPSUB_MIN_SHIFT_EM * size;
  if (raise > minShift && (smaller || raise >= SUP_RAISE_EM * size)) return "sup";
  if (-raise > minShift && (smaller || -raise >= SUP_RAISE_EM * size)) return "sub";
  return undefined;
}

/**
 * W-10: a big letter (or two) whose top aligns with a line and which reaches down over 2–4
 * lines to its right is glued to the start of the first of them.
 */
/** 1 to DROPCAP_MAX_LETTERS letters, optionally after an opening quote (W-107). */
const DROPCAP_TEXT = new RegExp(`^[\\p{Pi}\\p{Ps}"']?\\p{L}{1,${DROPCAP_MAX_LETTERS}}$`, "u");

/** W-481: maths letters (Mathematical Alphanumeric Symbols, Letterlike Symbols). */
const MATH_LETTER = /[\u{1D400}-\u{1D7FF}\u2100-\u214F]/u;
/** W-481: how far, in the letter's size, the line's first run may sit off its baseline. */
const DROPCAP_REST_BASELINE_EM = 0.1;

/**
 * W-2126: a word of two letters in a title whose letters are set apart (W-2125), no initial: each
 * word of "The Art of War" is a run of its own there. A run in its size stands on its baseline
 * within a tab gap of it. Text beside an initial is smaller.
 */
function titleWord(cap: Run, runs: Run[]): boolean {
  if (!/^\p{L}{2}$/u.test(cap.text.trim())) return false;
  return runs.some(
    (r) =>
      r !== cap &&
      (cap.setApart || r.setApart) &&
      /^\p{L}{2}/u.test(r.text) &&
      Math.abs(r.baseline - cap.baseline) <= DROPCAP_REST_BASELINE_EM * cap.size &&
      Math.abs(r.size - cap.size) <= DROPCAP_REST_BASELINE_EM * cap.size &&
      horizontalGap(r, cap) < TAB_GAP_EM * cap.size,
  );
}

/**
 * W-107: a large initial beside 2–5 lines (its right edge within 1 em of their left edge), or
 * a raised initial sitting on the first line's baseline, is glued to that line's first word.
 */
function attachDropcaps(
  lines: Line[],
  candidates: Run[],
  pageIndex: number,
  rows: number,
  spaces: Box[] = [],
): Line[] {
  let nextRow = rows;
  // W-1100 (WP-BD): left to right along each baseline, so a title's last two letters held
  // apart ("EDITORI" + "A" + "L") rejoin it one after the other.
  const ordered = [...candidates].sort((a, b) => Math.round(a.baseline - b.baseline) || a.x - b.x);
  for (const cap of ordered) {
    const right = cap.x + cap.width;
    const beside = lines
      .filter(
        (l) =>
          l.box.x >= right - 0.25 * cap.size &&
          l.box.x <= right + cap.size &&
          l.box.y < cap.y + cap.height &&
          l.box.y + l.box.height > cap.y,
      )
      .sort((a, b) => a.baseline - b.baseline);
    const first = beside[0];
    const pitch = beside.length > 1 ? (beside[1] as Line).baseline - (first as Line).baseline : 0;
    const dropped =
      first !== undefined &&
      beside.length >= DROPCAP_MIN_LINES &&
      beside.length <= DROPCAP_MAX_LINES &&
      Math.abs(first.box.y - cap.y) <= Math.max(pitch, first.size * 1.2);
    const raised =
      first !== undefined && Math.abs(first.baseline - cap.baseline) <= 0.25 * first.size;
    // W-880 (WP-AR): the cap's em box reaches well above its letter, so a cap whose top is
    // level with the first line can miss the top test. Its baseline then sits on a lower
    // line's beside it (the classic drop cap, 2–5 lines deep), and its top reaches the first.
    const sunk =
      first !== undefined &&
      beside.length >= DROPCAP_MIN_LINES &&
      beside.length <= DROPCAP_MAX_LINES &&
      cap.baseline - cap.size <= first.baseline &&
      beside.some((l) => l !== first && Math.abs(l.baseline - cap.baseline) <= 0.25 * l.size);
    // W-880 (WP-AR): a capital set apart from the rest of its word ("C" + "hapter 1", "T" +
    // "ransformation"): the line nearest its right, within its height, starts in lower case
    // half an em or less from it, with another letter than the capital's own.
    const left = Math.min(...beside.map((l) => l.box.x));
    const nearest = beside.find((l) => l.box.x <= left + 0.5);
    const letter = cap.text.trim();
    const lowerRest =
      nearest !== undefined &&
      /^\p{Lu}$/u.test(letter) &&
      /^\p{Ll}/u.test(nearest.text) &&
      (nearest.text[0] as string).toUpperCase() !== letter &&
      nearest.box.x - right <= 0.5 * nearest.size &&
      cap.size >= DROPCAP_MIN_RATIO * nearest.size;
    const ok =
      first !== undefined &&
      (dropped || raised || sunk) &&
      cap.size >= DROPCAP_MIN_RATIO * first.size;
    if (!ok && lowerRest && nearest) {
      const runs = [
        { ...cap, text: letter, gapBefore: "none" as const },
        { ...(nearest.runs[0] as LineRun), gapBefore: "none" as const },
        ...nearest.runs.slice(1),
      ];
      lines[lines.indexOf(nearest)] = {
        ...nearest,
        runs,
        text: lineText(runs),
        dropcap: true,
      };
      continue;
    }
    if (!ok) {
      // W-443 (WP-U): no initial but a word's first letter drawn on its own (a tagged PDF's
      // marked-content break inside "K|iCad"): a line on its baseline, in its size, starting at
      // its right edge takes it back as its first letter.
      // W-481 (WP-X): only a letter of the text's alphabet, not a maths letter (U+1D400–1D7FF,
      // ℱ ℒ ℝ…: a variable before its subscript), and only onto a line that goes on with a
      // letter on the same baseline (a subscript's "m]}" sits below it).
      const rest = MATH_LETTER.test(cap.text)
        ? undefined
        : lines.find((l) => {
            const head = l.runs[0];
            return (
              Math.abs(l.baseline - cap.baseline) <= 0.25 * cap.size &&
              Math.abs(l.size - cap.size) <= 0.1 * cap.size &&
              l.box.x >= right - 0.25 * cap.size &&
              l.box.x <= right + 0.15 * cap.size &&
              head !== undefined &&
              /^\p{L}/u.test(head.text) &&
              !MATH_LETTER.test(head.text) &&
              Math.abs(head.baseline - cap.baseline) <= DROPCAP_REST_BASELINE_EM * cap.size
            );
          });
      if (rest) {
        const runs = [
          { ...cap, text: cap.text.trim(), gapBefore: "none" as const },
          { ...(rest.runs[0] as LineRun), gapBefore: "none" as const },
          ...rest.runs.slice(1),
        ];
        lines[lines.indexOf(rest)] = {
          ...rest,
          runs,
          text: lineText(runs),
          box: unionBox([rest.box, { x: cap.x, y: cap.y, width: cap.width, height: cap.height }]),
        };
        continue;
      }
      const lead = endsAtCap(lines, cap, spaces);
      if (lead) {
        const runs = [...lead.line.runs, { ...cap, gapBefore: lead.gap }];
        lines[lines.indexOf(lead.line)] = {
          ...lead.line,
          runs,
          text: lineText(runs),
          box: unionBox([
            lead.line.box,
            { x: cap.x, y: cap.y, width: cap.width, height: cap.height },
          ]),
        };
        continue;
      }
      lines.push(makeLine([{ ...cap, gapBefore: "none" }], pageIndex, nextRow++, false, false));
      continue;
    }
    const capRun: LineRun = { ...cap, text: cap.text.trim(), gapBefore: "none" };
    const runs = [
      capRun,
      { ...(first.runs[0] as LineRun), gapBefore: "none" as const },
      ...first.runs.slice(1),
    ];
    const glued: Line = {
      ...first,
      runs,
      text: lineText(runs),
      box: first.box,
      dropcap: true,
    };
    lines[lines.indexOf(first)] = glued;
  }
  return lines;
}

/**
 * W-1100 (WP-BD): a big letter or two held as a drop-cap candidate that is no drop cap and starts
 * no line is the end of a display line on its baseline, in its size (within a tenth), that
 * stops within half an em of its left edge in a letter: a title's last letter or ligature drawn
 * apart ("EDITORI" + "A" + "L", "Wassersto" + "ff"). It rejoins that line, spaced as S2 spaces
 * a run (a word space only where the gap is one). Left alone it was a line, then a paragraph, of
 * its own.
 */
function endsAtCap(lines: Line[], cap: Run, spaces: Box[]): { line: Line; gap: Gap } | undefined {
  if (MATH_LETTER.test(cap.text)) return undefined;
  for (const line of lines) {
    const last = line.runs.at(-1);
    if (!last || line.furniture) continue;
    const right = last.x + last.width;
    if (
      Math.abs(line.baseline - cap.baseline) > 0.25 * cap.size ||
      Math.abs(line.size - cap.size) > TRAILING_CAP_SIZE_TOL * cap.size ||
      cap.x < right - 0.25 * cap.size ||
      cap.x > right + TRAILING_CAP_GAP_EM * cap.size ||
      !/\p{L}$/u.test(last.text) ||
      MATH_LETTER.test(last.text)
    )
      continue;
    const [, joined] = insertSpaces([last, cap], false, spaces);
    const gap = joined?.gapBefore ?? "none";
    if (gap === "tab") continue;
    // A space character drawn in the gap is a word space however narrow the gap: the display
    // line's last word set apart ("Raspberry" + "Pi"), not a letter held apart.
    if (gap === "none" && spaceInGap(spaces, right, cap.x - right, cap.baseline, cap.size))
      return { line, gap: "space" };
    return { line, gap };
  }
  return undefined;
}
/** W-1100: the size a trailing letter shares with its line, and its farthest gap (× its size). */
const TRAILING_CAP_SIZE_TOL = 0.1;
const TRAILING_CAP_GAP_EM = 0.5;

/** Right-to-left letters. The kashida (U+0640) is one too, but scripts share it ("Common"). */
const RTL =
  /[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\u0640]/u;
const LETTER = /\p{L}/u;

const LTR_STRONG = /[0-9\p{L}]/u;
const runDir = (text: string): "rtl" | "ltr" | "neutral" =>
  RTL.test(text) ? "rtl" : LTR_STRONG.test(text) ? "ltr" : "neutral";

/**
 * W-146 (WP-L2): in a right-to-left row (runs ordered right to left), a stretch of left-to-
 * right runs (Latin words, numbers; neutral runs between two of them) reads left to right:
 * "World Bank 2019" drawn as three runs comes back in that order, not "2019 Bank World". Each
 * run keeps its letters; the gaps move with the runs, the stretch's first gap staying first.
 */
export function leftToRightRuns<R extends { text: string; gapBefore?: Gap }>(row: R[]): R[] {
  const runs = addressRuns(row);
  const dirs = runs.map((r) => runDir(r.text));
  const out = [...runs];
  for (let i = 0; i < runs.length; ) {
    // W-2130: an address was put in order whole.
    if (runs[i] !== row[i] || dirs[i] !== "ltr") {
      i++;
      continue;
    }
    // The stretch: ltr runs, with neutral runs only between two of them.
    let end = i + 1;
    let last = i;
    while (end < runs.length && dirs[end] !== "rtl") {
      if (dirs[end] === "ltr") last = end;
      end++;
    }
    const seq = runs.slice(i, last + 1);
    // W-1914: numbers alone are read from the right.
    if (seq.length > 1 && seq.some((r) => LETTER.test(r.text))) {
      const gaps = seq.map((r) => r.gapBefore);
      const rev = [...seq].reverse();
      rev.forEach((r, k) => {
        const gap = k === 0 ? gaps[0] : gaps[seq.length - k];
        out[i + k] = (r.gapBefore === gap ? r : { ...r, gapBefore: gap }) as R;
      });
    }
    i = last + 1;
  }
  return out;
}

/**
 * W-2130: a web address in a right-to-left row reads left to right as a whole, right-to-left words
 * in it included ("https://…?title=", the title, "&oldid=1"): the unbroken runs from its "://" on.
 * The words keep their own order. Runs that moved are new objects.
 */
function addressRuns<R extends { text: string; gapBefore?: Gap }>(row: R[]): R[] {
  if (!row.some((r) => r.text.includes("://"))) return row;
  const out = [...row];
  row.forEach((head, last) => {
    if (!head.text.includes("://")) return;
    let first = last;
    while (first > 0 && (row[first]?.gapBefore ?? "none") === "none") first--;
    while (first < last && runDir((row[first] as R).text) === "neutral") first++;
    // A word set close to the address's last letter, with no sign between, is the text before it.
    let word = first;
    while (word < last && runDir((row[word] as R).text) === "rtl") word++;
    if (word > first && /[\p{L}\p{N}]$/u.test((row[word] as R).text)) first = word;
    const chain = row.slice(first, last + 1);
    if (!chain.some((r) => runDir(r.text) === "rtl")) return;
    const groups: R[][] = [];
    chain.forEach((r, k) => {
      // Signs between two right-to-left words belong to them.
      const next = chain.slice(k).find((c) => runDir(c.text) !== "neutral") as R;
      const joins = groups.at(-1)?.some((c) => runDir(c.text) === "rtl");
      if (joins && runDir(next.text) === "rtl") groups.at(-1)?.push(r);
      else groups.push([r]);
    });
    groups
      .reverse()
      .flat()
      .forEach((r, k) => {
        out[first + k] = { ...r, gapBefore: k === 0 ? row[first]?.gapBefore : "none" } as R;
      });
  });
  return out;
}

/**
 * W-2130: the right-to-left words of a piece of a row whose letters are mostly left to right. On a
 * right-to-left page, or where most of the piece's own letters are right to left, the piece is a
 * right-to-left line ("Retrieved from" and a long address). Elsewhere it is a left-to-right line,
 * and each stretch of right-to-left runs in it is read from its right end.
 */
function rightToLeftPiece(
  piece: LineRun[],
  rtlPage: boolean,
  spaces: Box[],
): { runs: LineRun[]; rtl: boolean } | undefined {
  if (!piece.some((r) => runDir(r.text) === "rtl")) return undefined;
  // An address, then its label at the right end ("Retrieved from"), is a line read from the right.
  const strong = piece.filter((r) => runDir(r.text) !== "neutral");
  const labelled =
    strong[0]?.text.includes("://") && runDir((strong.at(-1) as LineRun).text) === "rtl";
  // One letter alone among words of another language is a slip or a sign, no right-to-left line.
  const letters = piece.reduce((n, r) => n + [...r.text].filter((ch) => RTL.test(ch)).length, 0);
  if ((rtlPage && letters > 1) || labelled || isMostlyRtl(piece)) {
    const ordered = [...piece].sort((a, b) => b.x - a.x || a.order - b.order);
    const spaced = closeLetterSpacing(insertSpaces(ordered, true, spaces), true).map((r) =>
      r.gapBefore === "tab" ? { ...r, gapBefore: "space" as const } : r,
    );
    return { runs: leftToRightRuns(writtenNumbers(spaced)), rtl: true };
  }
  const out: LineRun[] = [];
  for (let i = 0; i < piece.length; ) {
    // The stretch: up to the last right-to-left run before a left-to-right letter.
    let end = i + 1;
    if (runDir((piece[i] as LineRun).text) === "rtl")
      for (let k = i + 1; k < piece.length; k++) {
        const text = (piece[k] as LineRun).text;
        if (runDir(text) === "rtl") end = k + 1;
        else if (LETTER.test(text)) break;
      }
    const seq = piece.slice(i, end);
    const gaps = seq.map((r) => r.gapBefore);
    const turned = seq
      .reverse()
      .map((r, k) => ({ ...r, gapBefore: gaps[k === 0 ? 0 : seq.length - k] as Gap }));
    out.push(...(turned.length > 1 ? writtenNumbers(turned) : turned));
    i = end;
  }
  return { runs: out, rtl: false };
}

function isMostlyRtl(runs: Run[]): boolean {
  let rtl = 0;
  let letters = 0;
  for (const run of runs) {
    for (const ch of run.text) {
      if (!LETTER.test(ch)) continue;
      letters++;
      if (RTL.test(ch)) rtl++;
    }
  }
  return letters > 0 && rtl * 2 > letters;
}

function horizontalOverlap(a: Box, b: Box): number {
  return Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
}

function unionBox(boxes: Box[]): Box {
  let x0 = Number.POSITIVE_INFINITY;
  let y0 = Number.POSITIVE_INFINITY;
  let x1 = Number.NEGATIVE_INFINITY;
  let y1 = Number.NEGATIVE_INFINITY;
  for (const b of boxes) {
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function charCount(run: { text: string }): number {
  return run.text.replace(/\s/g, "").length;
}

function round(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/** The key with the largest total weight; ties go to the smaller key (W-96). */
function modeBy<T>(
  items: T[],
  key: (item: T) => number,
  weight: (item: T) => number,
): number | undefined {
  const totals = new Map<number, number>();
  for (const item of items) totals.set(key(item), (totals.get(key(item)) ?? 0) + weight(item));
  let best: number | undefined;
  let bestWeight = -1;
  for (const [k, w] of totals) {
    if (w > bestWeight || (w === bestWeight && best !== undefined && k < best)) {
      best = k;
      bestWeight = w;
    }
  }
  return best;
}
