// W-1730: a formula's layout, read from the glyphs and rules the PDF draws.
//
// Each glyph's character, position, size and font, and the horizontal rules drawn (fraction
// bars, radical tops, overlines), give the equation's structure:
//
//   - a rule with glyphs right above and right below it is a fraction bar (widest first, so
//     nested fractions come out nested; a fraction never reaches past half way to another line);
//   - a radical sign with a rule at its top is a root over what the sign encloses (a tall sign
//     built of TeX's cmex pieces is joined first);
//   - an accent glyph (ˆ ˜ ¯ ˙ …, cmex's wide hats) sits over the glyph under it;
//   - on each line, smaller glyphs raised above the baseline are superscripts, lowered ones
//     subscripts; what is stacked under or over a big operator or a word like "lim" is a limit;
//   - aligned lines, matrices and cases are told apart by baselines.
//
// The reading is kept as a tree (`EqNode`), which `equation-text.ts` writes as plain text, and
// written in a canonical form (`canonical`) that the text written must read back as (the
// self-check). Every tolerance is a multiple of the size of the glyphs involved, so it holds at
// any print size. Where the reading is unsure it records a doubt, and the equation keeps its
// picture.

import type { EqGlyph, EqRule, EquationLayout } from "../extract/math-glyphs.ts";

export type { EqGlyph, EqRule, EquationLayout };

// ---- Symbols in the canonical form ----

const KEEP = /[\p{L}\p{N}+\-=<>∖≤≥≠∈∉⊂⊆∑∏∫∞±×÷∂∇′]/u;
/** Operators that read reliably both from the PDF and from the text written. */
const KEEP2 = /[∗⊗⊕≈∝∘∼⊥∀∃]/u;

/** A symbol as the canonical form has it: letters, digits and main operators; "" for the rest. */
export function canonicalSymbols(s: string): string {
  let out = "";
  for (const ch of s
    .replace(/[′'’]/g, "′")
    .replace(/∆/g, "Δ")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[\p{Lm}\p{Sk}]/gu, "")
    .replace(/[\\⧵]/g, "∖")
    .replace(/[∑⅀]/g, "∑")
    .replace(/[−–]/g, "-")
    .replace(/[⩽]/g, "≤")
    .replace(/[⩾]/g, "≥")
    .replace(/[*∗]/g, "∗")
    .replace(/[⋅∙·]/g, "")
    .replace(/[◦]/g, "∘"))
    if (KEEP.test(ch) || KEEP2.test(ch)) out += ch;
  return out;
}

/** Accent glyphs and combining accents, by kind. */
export const ACCENTS: Record<string, string> = {
  "\u20d7": "vec",
  ˆ: "hat",
  "^": "hat",
  "\u0302": "hat",
  ˇ: "check",
  "\u030c": "check",
  "˜": "tilde",
  "~": "tilde",
  "\u0303": "tilde",
  "∼": "tilde",
  "¯": "bar",
  ˉ: "bar",
  "‾": "bar",
  "\u0304": "bar",
  _: "bar",
  "―": "bar",
  "—": "bar",
  "˙": "dot",
  "\u0307": "dot",
  "¨": "ddot",
  "\u0308": "ddot",
  "˘": "breve",
  "\u0306": "breve",
  "´": "acute",
  ˊ: "acute",
  "`": "grave",
  ˋ: "grave",
  "˚": "ring",
};

// ---- Items: glyphs and what they make ----

type Kind =
  | "glyph"
  | "bigop"
  | "delim"
  | "radical"
  | "accent"
  | "frac"
  | "sqrt"
  | "acc"
  | "under"
  | "rule"
  | "word"
  | "table";

export interface Item {
  kind: Kind;
  x0: number;
  x1: number;
  baseline: number;
  size: number;
  /** Ink, estimated from the glyph's class (y down). */
  top: number;
  bottom: number;
  /** Canonical text of a glyph or word. */
  sym: string;
  font: string;
  accent?: string;
  upright?: boolean;
  /** The glyph's own text. */
  text?: string;
  /** The glyph's name in its font (cmex). */
  gname?: string;
  /** A glyph from a maths extension font (TeX's cmex): built to the height it spans. */
  big?: boolean;
  /** One piece of a bracket or radical sign built of several (cmex's "tp", "ex", "bt"). */
  piece?: boolean;
  /** frac: [num, den]; sqrt: [radicand, index]; acc / under / table: [base]. */
  parts?: Item[][];
  rule?: EqRule;
  /** A table's brackets. */
  left?: Item;
  right?: Item;
  /** An overline: a rule over its base, not an accent glyph. */
  fromRule?: boolean;
  /** An accent stretched over more than one glyph. */
  wide?: boolean;
}

const ASC = /[A-Z0-9bdfhklt∂βδζθλξ!?ΓΔΘΛΞΠΣΥΦΨΩ∀∃∅∇∑∏∫]/u;
const DESC = /[gjpqyβγζημξρφχψς,;]/u;
const OPER = /[+\-=<>≤≥≠∈∉⊂⊆±×÷·∗∘∼≈≡→←↦]/u;
const BRACKET = /^[()[\]{}|∥‖⟨⟩⌈⌉⌊⌋∣]$/;
/** Fonts whose letters are italic or symbols: their letters are never upright words. */
const SLANTED_FONT = /(MI|SY|EX|MSB|MSA|Ital|Oblique|Slant)/;

/** How far a cmex glyph hangs below its origin, in ems, from its name. */
function cmexDepth(name: string): number {
  if (/Bigg$/.test(name)) return 3;
  if (/bigg$/.test(name)) return 2.4;
  if (/Big$/.test(name)) return 1.8;
  if (/big$/.test(name)) return 1.2;
  if (/display$/.test(name)) return /integral/.test(name) ? 2.2 : 1.4;
  if (/text$/.test(name)) return 1.1;
  if (/^brace.*(tp|bt)$/.test(name)) return 0.9;
  if (/^brace.*mid$/.test(name)) return 1.8;
  if (/^braceex/.test(name)) return 0.3;
  if (/^radical(tp|vertex)/.test(name)) return 0.6;
  if (/(tp|bt)$/.test(name)) return 1.8;
  return 0.6;
}

function glyphItem(g: EqGlyph): Item | undefined {
  const s = g.size;
  const name = g.name ?? "";
  const base = {
    x0: g.x0,
    x1: g.x1,
    baseline: g.baseline,
    size: s,
    font: g.font,
    text: g.text,
    big: name !== "",
    piece: /(tp|bt|ex|mid|vertex|extend\w*|top|bot|bottom)$/.test(name),
    ...(name ? { gname: name } : {}),
  };
  // TeX's cmex glyphs hang from their origin: their depth comes from their name.
  if (name) {
    const ink = { top: g.baseline - 0.04 * s, bottom: g.baseline + cmexDepth(name) * s };
    if (/^summation/.test(name)) return { ...base, ...ink, kind: "bigop", sym: "∑" };
    if (/^product/.test(name)) return { ...base, ...ink, kind: "bigop", sym: "∏" };
    if (/^(cont)?integral/.test(name))
      return { ...base, ...ink, kind: "bigop", sym: /^cont/.test(name) ? "" : "∫" };
    if (/^(union|intersection|coproduct|circle|logical)/.test(name))
      return { ...base, ...ink, kind: "bigop", sym: "" };
    if (/^radical/.test(name)) return { ...base, ...ink, kind: "radical", sym: "" };
    const over = { top: g.baseline - 0.75 * s, bottom: g.baseline - 0.6 * s };
    if (/^(widehat|hatwide)/.test(name))
      return { ...base, ...over, kind: "accent", sym: "", accent: "hat" };
    if (/^(widetilde|tildewide)/.test(name))
      return { ...base, ...over, kind: "accent", sym: "", accent: "tilde" };
    return { ...base, ...ink, kind: "delim", sym: "" };
  }
  const t = g.text;
  // ≠ is drawn as = and a slash; the slash is joined to it before (see joinNegations)
  if (!t.trim() || t === "\u0338") return undefined;
  if (t === "√")
    return {
      ...base,
      top: g.baseline - 0.04 * s,
      bottom: g.baseline + 0.96 * s,
      kind: "radical",
      sym: "",
    };
  // a big operator drawn from a text font (Times' and Palatino's maths use a symbol font)
  if (/^[∑∏∐∫∮⋃⋂⨁⨂⋁⋀]$/.test(t) && g.size > 0)
    return {
      ...base,
      top: g.baseline - 0.8 * s,
      bottom: g.baseline + 0.2 * s,
      kind: "bigop",
      sym: canonicalSymbols(t),
    };
  const acc = ACCENTS[t];
  if (acc && t !== "~" && t !== "_" && t !== "→" && t !== "∼")
    return {
      ...base,
      top: g.baseline - 0.72 * s,
      bottom: g.baseline - 0.55 * s,
      kind: "accent",
      sym: "",
      accent: acc,
    };
  // brackets and bars come at whatever size fits what they hold: never the size of the text
  if (BRACKET.test(t))
    return {
      ...base,
      top: g.baseline - 0.75 * s,
      bottom: g.baseline + 0.25 * s,
      kind: "delim",
      sym: "",
      upright: false,
    };
  const top = g.baseline - (ASC.test(t) ? 0.7 : OPER.test(t) ? 0.6 : 0.45) * s;
  const down = DESC.test(t) || (t === "f" && /MI/.test(g.font)) ? 0.2 : OPER.test(t) ? 0.1 : 0;
  const upright = !SLANTED_FONT.test(g.font) && /^\p{L}$/u.test(t);
  return {
    ...base,
    top,
    bottom: g.baseline + down * s,
    kind: "glyph",
    sym: canonicalSymbols(t),
    upright,
  };
}

function span(items: Item[]): { x0: number; x1: number; top: number; bottom: number } {
  return {
    x0: Math.min(...items.map((i) => i.x0)),
    x1: Math.max(...items.map((i) => i.x1)),
    top: Math.min(...items.map((i) => i.top)),
    bottom: Math.max(...items.map((i) => i.bottom)),
  };
}
const mid = (i: { x0: number; x1: number }) => (i.x0 + i.x1) / 2;
const middle = (i: Item) => (i.top + i.bottom) / 2;
export const isGlyphLike = (i: Item) => i.kind === "glyph" || i.kind === "acc" || i.kind === "word";
/** The item that minimises `f` (the first on a tie), or undefined for none. */
function least<T>(list: T[], f: (t: T) => number): T | undefined {
  let best: T | undefined;
  let v = Number.POSITIVE_INFINITY;
  for (const t of list) {
    const k = f(t);
    if (best === undefined || k < v) [best, v] = [t, k];
  }
  return best;
}

/** The size a group is set at: its biggest text (big operators and brackets are bigger). */
export function mainSize(items: Item[]): number {
  let s = items
    .filter(
      (i) =>
        i.kind !== "rule" &&
        i.kind !== "bigop" &&
        i.kind !== "delim" &&
        i.kind !== "radical" &&
        i.kind !== "accent",
    )
    .map((i) => i.size);
  if (!s.length) s = items.filter((i) => i.kind !== "rule").map((i) => i.size);
  return s.length ? Math.max(...s) : 10;
}

/**
 * W-1731: a host this many times its line's size, or smaller, is itself a script, whose own
 * scripts may be as big as it (TeX's smallest size); a script is 0.7 of its base.
 */
const INLINE_SCRIPT_FLOOR = 0.75;

/** The reading's state for one equation: its own text size, and what made it unsure. */
interface Reading {
  textSize: number;
  /** W-1731: the size of the line an inline formula is set in (0 for a display). */
  lineSize: number;
  doubts: string[];
}
let reading: Reading = { textSize: 10, lineSize: 0, doubts: [] };
export function doubt(why: string): void {
  if (!reading.doubts.includes(why)) reading.doubts.push(why);
}
export function equationTextSize(): number {
  return reading.textSize;
}

/** The baseline most of a group's biggest text sits on. */
function mainBaseline(items: Item[], S: number): number {
  const on = items.filter(
    (i) => (isGlyphLike(i) || i.kind === "frac" || i.kind === "sqrt") && i.size >= 0.85 * S,
  );
  const pool = on.length ? on : items.filter((i) => i.kind !== "rule");
  const first = pool[0];
  if (!first) return 0;
  // the baseline carrying the most items, within a tenth of the size; where scripts are as
  // big as their base (TeX's smallest size), the first item's
  let best = first.baseline;
  let n = -1;
  for (const a of pool) {
    const k = pool.filter((b) => Math.abs(b.baseline - a.baseline) <= 0.1 * S).length;
    if (k > n) [n, best] = [k, a.baseline];
  }
  if (S < 0.6 * reading.textSize) return least(pool, (i) => i.x0)?.baseline ?? best;
  return best;
}

/** Accents go onto the glyphs under them. */
function attachAccents(items: Item[]): Item[] {
  const accents = items.filter((i) => i.kind === "accent");
  let rest = items.filter((i) => i.kind !== "accent");
  // innermost first: an accent over a glyph that is itself under another accent (rare)
  for (const a of accents.sort((p, q) => q.baseline - p.baseline)) {
    const under = rest.filter(
      (g) =>
        g.kind !== "rule" &&
        g.kind !== "delim" &&
        Math.min(g.x1, a.x1) - Math.max(g.x0, a.x0) > 0.15 * Math.min(g.x1 - g.x0, a.x1 - a.x0) &&
        g.top >= a.bottom - 0.3 * a.size &&
        g.top - a.bottom < 0.6 * a.size,
    );
    // an accent with nothing under it can't be placed
    if (!under.length) return [...rest, { ...a, sym: "?accent" }];
    const wide = a.x1 - a.x0 > 0.8 * a.size || /^CMEX/i.test(a.font);
    const overlap = (g: Item) => Math.min(g.x1, a.x1) - Math.max(g.x0, a.x0);
    const most = least(under, (g) => -overlap(g));
    const base = wide
      ? under.filter((g) => mid(g) >= a.x0 - 0.5 && mid(g) <= a.x1 + 0.5)
      : most
        ? [most]
        : [];
    const first = base[0];
    if (!first) return [...rest, { ...a, sym: "?accent" }];
    const b = span(base);
    const S = mainSize(base);
    rest = rest.filter((g) => !base.includes(g));
    rest.push({
      kind: "acc",
      ...b,
      top: Math.min(b.top, a.top),
      wide,
      baseline: mainBaseline(base, S),
      size: S,
      font: first.font,
      sym: "",
      parts: [base],
      ...(a.accent ? { accent: a.accent } : {}),
    });
  }
  return rest;
}

/**
 * Rules become fractions, roots and overlines, widest first: an outer fraction takes the inner
 * one with its numerator or denominator, which is read when that part is read. `rows` are the
 * baselines of the equation's lines (for aligned equations), `rowSize` their text size.
 */
function buildRules(items: Item[], rows: number[] = [], rowSize = 0): Item[] {
  let pool = items.slice();
  for (;;) {
    const r = pool
      .filter((i) => i.kind === "rule" && !i.parts)
      .sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0))[0];
    if (!r) return pool;
    const rule = r;
    const y = rule.baseline;
    const inSpan = (i: Item) => i !== rule && mid(i) >= rule.x0 - 0.5 && mid(i) <= rule.x1 + 0.5;
    const radical = pool.find(
      (i) =>
        i.kind === "radical" &&
        Math.abs(i.x1 - rule.x0) < 1.5 &&
        Math.abs(i.top - y) < 0.25 * i.size,
    );
    // the line of the equation this rule is on (a root's: the line its radical sign is on)
    const at = radical ? middle(radical) + 0.25 * radical.size : y;
    const own = least(rows, (q) => Math.abs(q - at));
    // An item at the equation's text size belongs to the line its baseline is nearest; a script
    // goes with the text it is set next to.
    const lineAt = (i: Item) =>
      i.kind === "bigop" || i.kind === "delim" || i.kind === "radical"
        ? middle(i) + 0.25 * i.size
        : i.baseline;
    const onOther = (i: Item) =>
      own !== undefined &&
      rows.some((b) => b !== own && Math.abs(lineAt(i) - b) < Math.abs(lineAt(i) - own));
    const otherLine = (i: Item, seen = new Set<Item>()): boolean => {
      if (i.size >= 0.85 * rowSize || i.kind === "rule" || i.kind === "bigop" || i.kind === "delim")
        return onOther(i);
      if (!onOther(i)) return false;
      // a script follows what it is set against: the nearest ink, until text of full size
      seen.add(i);
      const near = pool.filter((h) => h !== i && !seen.has(h) && h.kind !== "rule");
      const gap = (h: Item) =>
        Math.max(0, i.x0 - h.x1, h.x0 - i.x1) + Math.max(0, i.top - h.bottom, h.top - i.bottom);
      const h = least(near, gap);
      if (!h) return false;
      return gap(h) < 0.6 * rowSize ? otherLine(h, seen) : true;
    };
    const flood = (dir: -1 | 1): Item[] => {
      const got: Item[] = [];
      let edge = y;
      let S = Math.max(5, mainSize(pool.filter((i) => inSpan(i) && Math.abs(i.baseline - y) < 15)));
      for (let step = 0; ; step++) {
        const tol = (step === 0 ? 0.65 : 0.4) * S;
        const next = pool.filter((i) => {
          if (!inSpan(i) || got.includes(i) || i === radical) return false;
          // never past half way to another line of the equation
          if (own !== undefined && otherLine(i)) return false;
          if (dir < 0) return i.bottom <= y + 0.1 * i.size && i.bottom >= edge - tol;
          return i.top >= y - 0.1 * i.size && i.top <= edge + tol;
        });
        if (!next.length) return got;
        got.push(...next);
        edge =
          dir < 0
            ? Math.min(edge, ...next.map((i) => i.top))
            : Math.max(edge, ...next.map((i) => i.bottom));
        S = Math.max(5, mainSize(got));
      }
    };
    if (radical) {
      // what the radical sign encloses: under its rule, down to the sign's foot (a tall sign is
      // built of pieces and can stand well clear of what it holds)
      const under = pool.filter(
        (i) =>
          inSpan(i) &&
          i !== radical &&
          middle(i) > y &&
          middle(i) < radical.bottom + 0.2 * radical.size,
      );
      // but not the top of another root whose sign is outside it (two roots set one above the
      // other, the lower one's rule within the upper sign's reach, whichever is read first)
      const signOf = (i: Item) =>
        pool.find(
          (j) =>
            j.kind === "radical" &&
            j !== radical &&
            Math.abs(j.x1 - i.x0) < 1.5 &&
            Math.abs(j.top - i.baseline) < 0.25 * j.size,
        );
      const radicand = under.filter((i) => {
        if (i.kind !== "rule" || i.parts) return true;
        const sign = signOf(i);
        return !sign || under.includes(sign);
      });
      // an index sits over the radical's left, smaller
      const index = pool.filter(
        (i) =>
          i !== radical &&
          !radicand.includes(i) &&
          i.kind !== "rule" &&
          i.size < 0.85 * radical.size &&
          mid(i) >= radical.x0 - 2 &&
          mid(i) <= radical.x1 &&
          i.top >= radical.top - 0.5 * radical.size &&
          i.bottom <= radical.bottom - 0.2 * radical.size,
      );
      const all = [radical, rule, ...radicand, ...index];
      const S = mainSize(radicand.length ? radicand : [radical]);
      pool = pool.filter((i) => !all.includes(i));
      pool.push({
        kind: "sqrt",
        ...span(all),
        baseline: radicand.length ? mainBaseline(buildRules(radicand), S) : radical.baseline,
        size: S,
        font: "",
        sym: "",
        parts: [radicand, index],
      });
      continue;
    }
    const below = flood(1);
    const above = flood(-1);
    let made: Item;
    if (above.length && below.length) {
      const all = [rule, ...above, ...below];
      const S = Math.max(mainSize(above), mainSize(below));
      // a fraction's baseline: its bar is on the maths axis, a quarter em above it
      made = {
        kind: "frac",
        ...span(all),
        baseline: y + 0.25 * S,
        size: S,
        font: "",
        sym: "",
        parts: [above, below],
        ...(rule.rule ? { rule: rule.rule } : {}),
      };
      pool = pool.filter((i) => !all.includes(i));
    } else if (below.length) {
      const S = mainSize(below);
      made = {
        kind: "acc",
        fromRule: true,
        ...span([rule, ...below]),
        baseline: mainBaseline(buildRules(below), S),
        size: S,
        font: "",
        sym: "",
        accent: "bar",
        parts: [below],
      };
      pool = pool.filter((i) => i !== rule && !below.includes(i));
    } else if (above.length) {
      const S = mainSize(above);
      made = {
        kind: "under",
        ...span([rule, ...above]),
        baseline: mainBaseline(buildRules(above), S),
        size: S,
        font: "",
        sym: "",
        parts: [above],
      };
      pool = pool.filter((i) => i !== rule && !above.includes(i));
    } else {
      // a stray rule, nothing to read
      pool = pool.filter((i) => i !== rule);
      continue;
    }
    pool.push(made);
  }
}

const PUNCT = /^[,.;]$/;

/**
 * A matrix, a vector or the cases of a definition: lines of maths inside one tall bracket (or
 * pair of brackets). Read as one item, its lines top down, as a table is written.
 */
function buildTables(items: Item[], S: number): Item[] {
  let pool = items.slice();
  const tall = pool
    .filter((i) => i.kind === "delim" && i.bottom - i.top >= 1.6 * S)
    .sort((a, b) => a.x0 - b.x0);
  const used = new Set<Item>();
  for (const d of tall) {
    if (used.has(d) || !pool.includes(d)) continue;
    const e = tall.find(
      (o) =>
        o !== d &&
        !used.has(o) &&
        o.x0 > d.x1 &&
        Math.abs(o.top - d.top) < 0.3 * S &&
        Math.abs(o.bottom - d.bottom) < 0.3 * S,
    );
    const right = e ? e.x0 : Number.POSITIVE_INFINITY;
    let region = pool.filter(
      (i) =>
        i !== d &&
        i !== e &&
        mid(i) > d.x1 &&
        mid(i) < right &&
        middle(i) > d.top &&
        middle(i) < d.bottom,
    );
    // with no closing bracket, a comma or full stop after every row ends the equation, not a row
    if (!e) {
      const end = Math.max(...region.filter((i) => !PUNCT.test(i.text ?? "x")).map((i) => i.x1));
      region = region.filter((i) => !(PUNCT.test(i.text ?? "") && i.x0 >= end - 0.1));
    }
    const anchors = region
      .filter(
        (i) => (isGlyphLike(i) || i.kind === "frac" || i.kind === "sqrt") && i.size >= 0.85 * S,
      )
      .map((i) => i.baseline)
      .sort((a, b) => a - b);
    let lines = 0;
    let last = Number.NEGATIVE_INFINITY;
    for (const b of anchors) {
      if (b - last > 0.45 * S) lines++;
      last = b;
    }
    if (lines < 2) continue;
    used.add(d);
    if (e) used.add(e);
    const all = [d, ...(e ? [e] : []), ...region];
    pool = pool.filter((i) => !all.includes(i));
    pool.push({
      kind: "table",
      ...span(all),
      baseline: middle(d) + 0.25 * S,
      size: S,
      font: "",
      sym: "",
      parts: [region],
      left: d,
      ...(e ? { right: e } : {}),
    });
  }
  return pool;
}

/** The equation's items, with rules, roots, accents and tables built. */
function layoutItems(layout: EquationLayout): Item[] {
  let items = layout.glyphs.map(glyphItem).filter((i): i is Item => i !== undefined);
  reading.textSize = mainSize(items.filter(isGlyphLike));
  // a tall bracket or radical sign is drawn as a stack of pieces: one item
  const pieces = items
    .filter((i) => i.piece && (i.kind === "delim" || i.kind === "radical"))
    .sort((a, b) => a.baseline - b.baseline);
  const into = new Map<Item, Item>();
  pieces.forEach((p, k) => {
    // the piece above it in the same column
    const above = pieces
      .slice(0, k)
      .reverse()
      .find(
        (o) =>
          o.kind === p.kind &&
          Math.abs(o.x0 - p.x0) < 0.3 &&
          Math.abs(o.x1 - p.x1) < 0.3 &&
          p.top <= o.bottom + 0.25 * p.size,
      );
    if (!above) return;
    const q = into.get(above) ?? above;
    q.top = Math.min(q.top, p.top);
    q.bottom = Math.max(q.bottom, p.bottom);
    into.set(p, q);
    items = items.filter((o) => o !== p);
  });
  items.push(
    ...layout.rules.map(
      (r): Item => ({
        kind: "rule",
        x0: r.x0,
        x1: r.x1,
        baseline: r.y,
        top: r.y - r.thickness / 2,
        bottom: r.y + r.thickness / 2,
        size: 0,
        font: "",
        sym: "",
        rule: r,
      }),
    ),
  );
  // a long arrow is a minus and an arrow head drawn touching: the minus is part of the arrow
  const heads = items.filter((i) => i.kind === "glyph" && /^[←→↔⟵⟶⟷↦]$/.test(i.text ?? ""));
  items = items.filter(
    (i) =>
      !(
        i.kind === "glyph" &&
        i.sym === "-" &&
        heads.some(
          (h) =>
            Math.abs(h.baseline - i.baseline) < 0.15 * i.size &&
            i.x1 >= h.x0 - 1 &&
            i.x0 <= h.x1 + 1,
        )
      ),
  );
  items = attachAccents(items);
  // The lines of the equation, from the big text that no rule spans (fractions' parts are
  // under or over a rule): a fraction never reaches past half way to another line.
  const rules = items.filter((i) => i.kind === "rule");
  const S0 = mainSize(items.filter(isGlyphLike));
  const tallL = items.filter((i) => i.kind === "delim" && i.bottom - i.top >= 1.6 * S0);
  const enclosed = (i: Item) =>
    tallL.some(
      (d) =>
        mid(i) > d.x1 &&
        middle(i) > d.top &&
        middle(i) < d.bottom &&
        tallL.some(
          (e) =>
            e !== d &&
            e.x0 > mid(i) &&
            Math.abs(e.top - d.top) < 0.3 * S0 &&
            Math.abs(e.bottom - d.bottom) < 0.3 * S0,
        ),
    );
  const free = items.filter(
    (i) =>
      isGlyphLike(i) &&
      !rules.some((r) => mid(i) >= r.x0 - 0.5 && mid(i) <= r.x1 + 0.5) &&
      !enclosed(i),
  );
  const S = mainSize(free.length ? free : items);
  const rows: number[] = [];
  for (const b of free
    .filter((i) => i.size >= 0.85 * S)
    .map((i) => i.baseline)
    .sort((p, q) => p - q)) {
    const last = rows.at(-1);
    if (last === undefined || b - last > 0.45 * S) rows.push(b);
  }
  return buildTables(buildRules(items, rows, S), S);
}

// ---- The reading as a tree ----

type Extent = { x0: number; x1: number };
export type Tok = { t: "tok"; it: Item } & Extent;
export type EqNode =
  | Tok
  | ({ t: "frac"; it: Item; num: EqNode[]; den: EqNode[] } & Extent)
  | ({ t: "sqrt"; it: Item; rad: EqNode[]; idx: EqNode[] } & Extent)
  | ({ t: "acc"; it: Item; base: EqNode[] } & Extent)
  | ({ t: "under"; it: Item; base: EqNode[] } & Extent)
  | ({ t: "lines"; rows: EqNode[][] } & Extent)
  | ({ t: "table"; it: Item; body: EqNode[] } & Extent)
  | ({
      t: "scr";
      base: EqNode | null;
      under: EqNode[];
      over: EqNode[];
      sub: EqNode[];
      sup: EqNode[];
    } & Extent);

const ext = (ns: EqNode[]): Extent =>
  ns.length
    ? { x0: Math.min(...ns.map((n) => n.x0)), x1: Math.max(...ns.map((n) => n.x1)) }
    : { x0: 0, x1: 0 };

/** One line of maths, left to right, with its scripts and limits. */
function rowTree(all: Item[]): EqNode[] {
  const items = all.filter((i) => i.kind !== "rule");
  if (!items.length) return [];
  const S = mainSize(items);
  const B = mainBaseline(items, S);
  const onAxis = (i: Item) => Math.abs(middle(i) - (B - 0.25 * S)) <= 0.35 * S;
  // A fraction sits on the line when its bar is on the line's maths axis, whatever the size of
  // its numerator and denominator.
  const isMain = (i: Item) =>
    i.kind === "bigop" ||
    i.kind === "radical" ||
    (i.kind === "delim" && (i.big || i.size >= 0.85 * S) && onAxis(i)) ||
    (i.kind === "table" && onAxis(i)) ||
    (i.kind === "frac"
      ? Math.abs((i.rule?.y ?? i.baseline) + 0.25 * S - B) <= 0.12 * S
      : i.size >= 0.85 * S && Math.abs(i.baseline - B) <= 0.12 * S);
  let main = items.filter(isMain).sort((a, b) => a.x0 - b.x0 || a.baseline - b.baseline);
  let scripts = items.filter((i) => !isMain(i));
  if (!main.length) {
    // nothing on a line of its own: read it flat, and say so
    main = items.slice().sort((a, b) => a.x0 - b.x0);
    scripts = [];
    if (items.length > 1) doubt("no-baseline");
  }
  // upright letters of one font set close together are one word ("lim", "Var", "Re")
  const merged: Item[] = [];
  for (const m of main) {
    const prev = merged.at(-1);
    if (
      prev &&
      m.kind === "glyph" &&
      m.upright &&
      (prev.kind === "word" || (prev.kind === "glyph" && prev.upright)) &&
      prev.font === m.font &&
      m.x0 - prev.x1 < 0.12 * S &&
      Math.abs(m.baseline - prev.baseline) < 0.05 * S
    ) {
      merged[merged.length - 1] = {
        ...prev,
        kind: "word",
        x1: m.x1,
        sym: prev.sym + m.sym,
        text: (prev.text ?? "") + (m.text ?? ""),
        top: Math.min(prev.top, m.top),
        bottom: Math.max(prev.bottom, m.bottom),
      };
    } else merged.push(m);
  }
  main = merged;
  // Limits: what is stacked under or over a big operator or a word like "lim", grown sideways
  // to the whole of each line of the limit. Where one line of limits runs under two operators
  // side by side, it is cut where each part is best centred on its own operator, as TeX sets them.
  const limits = new Map<Item, { under: Item[]; over: Item[] }>();
  const ops = main.filter((m) => m.kind === "bigop" || m.kind === "word");
  const side = (i: Item) => (i.baseline > B + 0.3 * S ? 1 : i.baseline < B - 0.45 * S ? -1 : 0);
  for (const dir of [1, -1] as const) {
    const seeds = new Map<Item, Item[]>();
    for (const op of ops) {
      const w = op.x1 - op.x0;
      const got = scripts.filter(
        (i) =>
          side(i) === dir &&
          Math.min(i.x1, op.x1) - Math.max(i.x0, op.x0) > 0.1 * w &&
          (dir > 0 ? i.top >= op.bottom - 0.35 * S : i.bottom <= op.top + 0.35 * S),
      );
      if (got.length) seeds.set(op, got);
    }
    if (!seeds.size) continue;
    const chain = new Set<Item>([...seeds.values()].flat());
    for (let grew = true; grew; ) {
      grew = false;
      for (const i of scripts) {
        if (chain.has(i) || side(i) !== dir) continue;
        if (
          [...chain].some(
            (g) =>
              Math.abs(g.baseline - i.baseline) < 0.6 * S &&
              i.x0 - g.x1 < 0.3 * S &&
              g.x0 - i.x1 < 0.3 * S,
          )
        ) {
          chain.add(i);
          grew = true;
        }
      }
    }
    scripts = scripts.filter((i) => !chain.has(i));
    const runs: Item[][] = [];
    for (const i of [...chain].sort((p, q) => mid(p) - mid(q))) {
      const r = runs.at(-1);
      if (r && i.x0 - Math.max(...r.map((g) => g.x1)) < 0.3 * S) r.push(i);
      else runs.push([i]);
    }
    for (const run of runs) {
      const mine = [...seeds.entries()]
        .filter(([, got]) => got.some((g) => run.includes(g)))
        .map(([op]) => op)
        .sort((p, q) => mid(p) - mid(q));
      for (const [op, part] of cutLimits(run, mine)) {
        const l = limits.get(op) ?? { under: [], over: [] };
        (dir > 0 ? l.under : l.over).push(...part);
        limits.set(op, l);
      }
    }
  }
  const attached = new Map<Item | null, Item[]>();
  for (const s of scripts) {
    // after the nearest main item on its left
    const left = main.filter((m) => m.x1 <= mid(s) + 0.05 * S || mid(m) < s.x0);
    const host = least(left, (q) => -(q.x1 * 1e6 + q.x0)) ?? null;
    const list = attached.get(host) ?? [];
    list.push(s);
    attached.set(host, list);
  }
  const withScripts = (host: Item | null, base: EqNode | null): EqNode | null => {
    const lim = host ? limits.get(host) : undefined;
    const under = lim ? linesTree(lim.under) : [];
    const over = lim ? linesTree(lim.over) : [];
    let sub: EqNode[] = [];
    let sup: EqNode[] = [];
    const list = attached.get(host);
    if (list?.length) {
      const Ls = mainSize(list);
      const level1 = list.filter((i) => i.size >= 0.85 * Ls).sort((p, q) => p.x0 - q.x0);
      const supI: Item[] = [];
      const subI: Item[] = [];
      for (const i of level1) (i.baseline < B - 0.07 * S ? supI : subI).push(i);
      const placed = level1.slice();
      for (const d of list.filter((i) => !level1.includes(i)).sort((p, q) => p.x0 - q.x0)) {
        // a smaller glyph is a script of the script it follows most closely
        const before = placed.filter((i) => i.x0 <= mid(d));
        const near = least(
          before.length ? before : placed,
          (i) => Math.abs(d.x0 - i.x1) + 0.6 * Math.abs(d.baseline - i.baseline),
        );
        (near && supI.includes(near) ? supI : subI).push(d);
        placed.push(d);
      }
      // a script as big as what it is set on is not a script (an arrow over a letter)
      const hs = host
        ? host.kind === "bigop" || host.kind === "delim" || host.kind === "radical"
          ? S
          : host.size
        : S;
      if (
        // W-1731: a formula set in a script (an exponent) is measured against its line: below
        // a script's size its scripts stay at the smallest size, as big as what they are set on
        hs > Math.max(0.6 * reading.textSize, INLINE_SCRIPT_FLOOR * reading.lineSize) &&
        [...supI, ...subI].some(
          (i) => (i.kind === "glyph" || i.kind === "word") && i.size >= 0.95 * hs && i.text !== "′",
        )
      )
        doubt("full-size-script");
      sub = rowTree(subI);
      sup = rowTree(supI);
    }
    if (!under.length && !over.length && !sub.length && !sup.length) return base;
    if (!base) doubt("prescript");
    const parts = [...(base ? [base] : []), ...under, ...over, ...sub, ...sup];
    return { t: "scr", base, under, over, sub, sup, ...ext(parts) };
  };
  const out: EqNode[] = [];
  const pre = withScripts(null, null);
  if (pre) out.push(pre);
  for (const m of main) out.push(withScripts(m, itemTree(m)) ?? itemTree(m));
  return out;
}

/**
 * One line of limits under operators side by side, cut into one part per operator so the sum
 * of each part's distance from its operator's centre is least.
 */
function cutLimits(run: Item[], ops: Item[]): Array<[Item, Item[]]> {
  const n = run.length;
  const k = ops.length;
  if (!k) return [];
  const centre = (from: number, to: number) => mid(span(run.slice(from, to)));
  const best: number[][] = Array.from({ length: k + 1 }, () =>
    Array<number>(n + 1).fill(Number.POSITIVE_INFINITY),
  );
  const cut: number[][] = Array.from({ length: k + 1 }, () => Array<number>(n + 1).fill(0));
  const get = (t: number[][], j: number, i: number) => t[j]?.[i] ?? Number.POSITIVE_INFINITY;
  const set = (t: number[][], j: number, i: number, v: number) => {
    const row = t[j];
    if (row) row[i] = v;
  };
  set(best, 0, 0, 0);
  ops.forEach((op, j0) => {
    const j = j0 + 1;
    for (let to = j; to <= n; to++)
      for (let from = j - 1; from < to; from++) {
        const c = get(best, j - 1, from) + Math.abs(centre(from, to) - mid(op));
        if (c < get(best, j, to)) {
          set(best, j, to, c);
          set(cut, j, to, from);
        }
      }
  });
  const out: Array<[Item, Item[]]> = [];
  let to = n;
  for (let j = k; j >= 1; j--) {
    const from = cut[j]?.[to] ?? 0;
    const op = ops[j - 1];
    if (op) out.push([op, run.slice(from, to)]);
    to = from;
  }
  return out;
}

/** Lines stacked one over the other (an aligned equation, a limit over two lines), top down. */
function linesTree(items: Item[]): EqNode[] {
  if (!items.length) return [];
  const S = mainSize(items.filter((i) => isGlyphLike(i) || i.kind === "frac" || i.kind === "sqrt"));
  const anchors = items
    .filter((i) => (isGlyphLike(i) || i.kind === "frac" || i.kind === "sqrt") && i.size >= 0.85 * S)
    .map((i) => i.baseline)
    .sort((a, b) => a - b);
  const lines: number[][] = [];
  for (const b of anchors) {
    const last = lines.at(-1);
    const end = last?.at(-1);
    if (last && end !== undefined && b - end <= 0.45 * S) last.push(b);
    else lines.push([b]);
  }
  const centres = lines.map((l) => l[Math.floor(l.length / 2)] ?? 0);
  if (centres.length <= 1) return rowTree(items);
  const nearest = (at: number) => {
    let k = 0;
    centres.forEach((c, j) => {
      if (Math.abs(c - at) < Math.abs((centres[k] ?? 0) - at)) k = j;
    });
    return k;
  };
  const rowOf = new Map<Item, number>();
  const small = (i: Item) =>
    i.size < 0.85 * S && (isGlyphLike(i) || i.kind === "frac" || i.kind === "sqrt");
  for (const i of items) {
    if (small(i)) continue;
    const at =
      i.kind === "bigop" || i.kind === "delim" || i.kind === "radical"
        ? middle(i) + 0.25 * i.size
        : i.baseline;
    rowOf.set(i, nearest(at));
  }
  // A script or limit goes with the line of the ink nearest it (a limit over a ∑ on the second
  // line is nearer that ∑ than the first line's baseline); a script set against a script follows
  // it. Where two lines' ink is about as near, which line it belongs to is a guess.
  const gap = (i: Item, h: Item) =>
    Math.max(0, i.x0 - h.x1, h.x0 - i.x1) + Math.max(0, i.top - h.bottom, h.top - i.bottom);
  const placed = [...rowOf.keys()].filter((h) => h.kind !== "rule");
  let left = items.filter(small);
  while (left.length) {
    let best: { i: Item; k: number; g: number; alt: number } | undefined;
    for (const i of left) {
      const near = placed
        .map((h) => ({ k: rowOf.get(h) ?? 0, g: gap(i, h) }))
        .sort((a, b) => a.g - b.g);
      const first = near[0];
      if (!first) {
        best = { i, k: 0, g: 0, alt: Number.POSITIVE_INFINITY };
        break;
      }
      const other = near.find((n) => n.k !== first.k);
      if (!best || first.g < best.g)
        best = { i, k: first.k, g: first.g, alt: other ? other.g : Number.POSITIVE_INFINITY };
    }
    if (!best) break;
    const chosen = best;
    rowOf.set(chosen.i, chosen.k);
    placed.push(chosen.i);
    left = left.filter((x) => x !== chosen.i);
    if (chosen.alt - chosen.g < 0.1 * S) doubt("between-lines");
  }
  const rows: Item[][] = centres.map(() => []);
  for (const i of items) rows[rowOf.get(i) ?? 0]?.push(i);
  // a line with no letter, digit or operator of its own (arrows drawn over letters): not a line
  for (const r of rows)
    if (
      !r.some(
        (i) =>
          i.kind === "bigop" ||
          i.kind === "frac" ||
          i.kind === "sqrt" ||
          i.kind === "table" ||
          /[\p{L}\p{N}]/u.test(i.text ?? "") ||
          /[\p{L}\p{N}]/u.test(i.sym),
      )
    )
      doubt("line-without-letters");
  const rs = rows.map(rowTree);
  return [{ t: "lines", rows: rs, ...ext(rs.flat()) }];
}

function itemTree(i: Item): EqNode {
  const at = { x0: i.x0, x1: i.x1 };
  const [a = [], b = []] = i.parts ?? [];
  switch (i.kind) {
    case "frac":
      return { t: "frac", it: i, num: partTree(a), den: partTree(b), ...at };
    case "sqrt":
      return { t: "sqrt", it: i, rad: partTree(a), idx: partTree(b), ...at };
    case "acc":
      return { t: "acc", it: i, base: partTree(a), ...at };
    case "under":
      return { t: "under", it: i, base: partTree(a), ...at };
    case "table":
      return { t: "table", it: i, body: linesTree(a), ...at };
    default:
      if (i.sym.startsWith("?")) doubt("unplaced-accent");
      return { t: "tok", it: i, ...at };
  }
}

/** A numerator, denominator, radicand or accent base: rules inside it first, then one row. */
function partTree(items: Item[]): EqNode[] {
  return rowTree(buildRules(items));
}

/**
 * The reading of an equation as a tree, its text size, and what made it unsure. `lineSize`:
 * the size of the text line an inline formula is set in.
 */
export function layoutTree(
  layout: EquationLayout,
  lineSize = 0,
): {
  tree: EqNode[];
  textSize: number;
  doubts: string[];
} {
  reading = { textSize: 10, lineSize, doubts: [] };
  const tree = linesTree(layoutItems(layout));
  return { tree, textSize: reading.textSize, doubts: reading.doubts };
}

/**
 * The tree in canonical form: letters, digits and main operators, with ⟦F num∕den⟧, ⟦_ sub⟧,
 * ⟦^ sup⟧, ⟦√ …⟧ and ⟦A:hat …⟧ groups; brackets, punctuation and spacing left out, limits
 * counted as scripts, line breaks ignored, arrows over letters left out.
 */
export function canonical(ns: EqNode[]): string {
  let s = "";
  for (const n of ns) {
    switch (n.t) {
      case "tok":
        s += n.it.sym;
        break;
      case "frac":
        s += `⟦F${canonical(n.num)}∕${canonical(n.den)}⟧`;
        break;
      case "sqrt": {
        const idx = canonical(n.idx);
        s += `⟦√${canonical(n.rad)}${idx ? `⟦i${idx}⟧` : ""}⟧`;
        break;
      }
      case "acc":
        s +=
          n.it.accent === "vec"
            ? canonical(n.base)
            : `⟦A:${n.it.accent ?? ""}${canonical(n.base)}⟧`;
        break;
      case "under":
        s += `⟦U${canonical(n.base)}⟧`;
        break;
      case "lines":
        s += n.rows.map(canonical).join("");
        break;
      case "table":
        s += canonical(n.body);
        break;
      case "scr": {
        const a = canonical(n.under) + canonical(n.sub);
        const b = canonical(n.over) + canonical(n.sup);
        s += (n.base ? canonical([n.base]) : "") + (a ? `⟦_${a}⟧` : "") + (b ? `⟦^${b}⟧` : "");
        break;
      }
    }
  }
  return s;
}
