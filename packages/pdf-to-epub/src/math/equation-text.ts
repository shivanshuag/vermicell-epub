// W-1730: a formula written as plain text, read from the glyphs and rules the PDF draws
// (`equation-layout.ts`): letters, digits and operators as they are, scripts in raised and
// lowered characters or between script marks (W-1381), a fraction "a/b" with a term of more than
// one symbol in brackets (W-1342), a root "√(…)" and a single accented letter with its combining
// accent. The text must read back as the reading did (`textCanonical`): when it doesn't, or the
// reading was unsure, or the layout has no plain form (a stack with no bar, a wide accent, lines
// over lines), no text is given and the caller keeps a picture or its own reading.

import {
  bracketTerm,
  SCRIPT_CLOSE,
  SUB,
  SUB_OPEN,
  SUP_OPEN,
  SUPER,
  scriptText,
} from "../stages/s3-scripts.ts";
import {
  canonical,
  canonicalSymbols,
  doubt,
  type EqGlyph,
  type EqNode,
  type EquationLayout,
  type Item,
  layoutTree,
} from "./equation-layout.ts";

const BIGOP: Record<string, string> = {
  summation: "∑",
  product: "∏",
  coproduct: "∐",
  integral: "∫",
  contintegral: "∮",
  union: "⋃",
  intersection: "⋂",
  unionmulti: "⨄",
  unionsq: "⨆",
  circleplus: "⨁",
  circlemultiply: "⨂",
  circledot: "⨀",
  logicalor: "⋁",
  logicaland: "⋀",
};
const DELIM: Record<string, string> = {
  parenleft: "(",
  parenright: ")",
  bracketleft: "[",
  bracketright: "]",
  braceleft: "{",
  braceright: "}",
  angbracketleft: "⟨",
  angbracketright: "⟩",
  angleleft: "⟨",
  angleright: "⟩",
  floorleft: "⌊",
  floorright: "⌋",
  ceilingleft: "⌈",
  ceilingright: "⌉",
  vextendsingle: "|",
  vextenddouble: "‖",
  bar: "|",
  bardbl: "‖",
  slash: "/",
  backslash: "∖",
  braceex: "",
  mapsto: "↦",
};

function bigopChar(i: Item): string {
  if (!i.gname) return i.text ?? i.sym;
  const c = BIGOP[i.gname.replace(/(display|text)$/, "")];
  if (c === undefined) doubt(`unknown-glyph:${i.gname}`);
  return c ?? "";
}
function delimChar(i: Item): string {
  if (!i.gname) return i.text ?? "";
  const c = DELIM[i.gname.replace(/(big|Big|bigg|Bigg|tp|bt|ex|mid)$/, "")] ?? DELIM[i.gname];
  if (c === undefined) doubt(`unknown-glyph:${i.gname}`);
  return c ?? "";
}

/** Long arrows are drawn in two pieces that touch: − and →, = and ⇒, ↦ and →, ⇐ and ⇒. */
const JOIN: [RegExp, RegExp, string][] = [
  [/^[-−]$/, /^[→⟶]$/, "⟶"],
  [/^[←⟵]$/, /^[-−]$/, "⟵"],
  [/^[←]$/, /^[→⟶]$/, "⟷"],
  [/^=$/, /^[⇒⟹]$/, "⟹"],
  [/^[⇐⟸]$/, /^=$/, "⟸"],
  [/^[⇐⟸]$/, /^[⇒⟹]$/, "⟺"],
  [/^[↦]$/, /^[→⟶]$/, "⟼"],
];
/** Glyphs outside cmex that have a name and no character (cmsy's \mapstochar, \not's slash). */
const NAMED: Record<string, string> = {
  mapsto: "↦",
  mapstochar: "↦",
  negationslash: "\u0338",
};
function joinArrows(gs0: EqGlyph[]): EqGlyph[] {
  const out = gs0
    .map((g): EqGlyph => {
      const t = g.name && !/^CMEX/i.test(g.font) ? NAMED[g.name] : undefined;
      if (t === undefined) return { ...g };
      const { name: _, ...rest } = g;
      return { ...rest, text: t };
    })
    .sort((a, b) => a.x0 - b.x0);
  for (let changed = true; changed; ) {
    changed = false;
    for (let k = 0; k + 1 < out.length && !changed; k++) {
      const a = out[k];
      if (!a) break;
      for (let j = k + 1; j < out.length; j++) {
        const b = out[j];
        if (!b || b.x0 > a.x1 + 0.6) break;
        if (Math.abs(a.baseline - b.baseline) > 0.1 * a.size || Math.abs(a.size - b.size) > 0.1)
          continue;
        let r = JOIN.find(([p, q]) => p.test(a.text) && q.test(b.text));
        const x0 = a.x0;
        let x1 = b.x1;
        // a zero-width piece (\mapstochar) and what follows it can start at the same x
        if (!r && Math.abs(a.x0 - b.x0) < 0.5) {
          r = JOIN.find(([p, q]) => p.test(b.text) && q.test(a.text));
          x1 = Math.max(a.x1, b.x1);
        } else if (r && (b.x0 > a.x1 + 0.6 || b.x0 < a.x1 - 0.7 * a.size)) r = undefined;
        if (!r) continue;
        out.splice(j, 1);
        out[k] = { ...a, text: r[2], x0, x1 };
        changed = true;
        break;
      }
    }
  }
  return out;
}

/**
 * TeX's math italic has two forms of some Greek letters (\phi ϕ and \varphi φ, \epsilon ϵ and
 * \varepsilon ε, …), and many PDFs map both to the same character (from the glyph names "phi" and
 * "phi1"). Their widths differ, so the width says which one is drawn (from the fonts' .tfm files,
 * in em).
 */
const CMMI_WIDTHS: Record<string, Record<string, number>> = {
  CMMI10: {
    ϵ: 0.4059,
    ε: 0.4663,
    θ: 0.4694,
    ϑ: 0.5914,
    π: 0.57,
    ϖ: 0.8281,
    σ: 0.5714,
    ς: 0.3628,
    ϕ: 0.5958,
    φ: 0.6542,
  },
  CMMI7: {
    ϵ: 0.4761,
    ε: 0.5397,
    θ: 0.5441,
    ϑ: 0.6899,
    π: 0.668,
    ϖ: 0.95,
    σ: 0.662,
    ς: 0.4392,
    ϕ: 0.6869,
    φ: 0.7514,
  },
  CMMI5: {
    ϵ: 0.6135,
    ε: 0.6747,
    θ: 0.6771,
    ϑ: 0.8553,
    π: 0.8311,
    ϖ: 1.1448,
    σ: 0.8152,
    ς: 0.5781,
    ϕ: 0.8417,
    φ: 0.9181,
  },
  CMMIB10: {
    ϵ: 0.4833,
    ε: 0.5288,
    θ: 0.5618,
    ϑ: 0.6915,
    π: 0.6824,
    ϖ: 0.975,
    σ: 0.6859,
    ς: 0.4236,
    ϕ: 0.7125,
    φ: 0.7472,
  },
  CMMIB7: {
    ϵ: 0.5476,
    ε: 0.5954,
    θ: 0.6287,
    ϑ: 0.7906,
    π: 0.7798,
    ϖ: 1.101,
    σ: 0.7716,
    ς: 0.4931,
    ϕ: 0.799,
    φ: 0.8417,
  },
  CMMIB5: {
    ϵ: 0.6694,
    ε: 0.7139,
    θ: 0.7437,
    ϑ: 0.9509,
    π: 0.9338,
    ϖ: 1.293,
    σ: 0.9081,
    ς: 0.6153,
    ϕ: 0.9403,
    φ: 0.9972,
  },
};
const PAIRS = ["ϵε", "θϑ", "πϖ", "σς", "ϕφ"];
function texGreek(g: EqGlyph): string {
  const m = /^(?:CMMIB?|LMMathItalic)(\d+)/i.exec(g.font);
  const pair = PAIRS.find((p) => p.includes(g.text));
  if (!m || !pair || !g.size) return g.text;
  const pt = Number(m[1]);
  const key = (/B/i.test(g.font.slice(4, 5)) ? "CMMIB" : "CMMI") + (pt >= 9 ? 10 : pt >= 6 ? 7 : 5);
  const w = CMMI_WIDTHS[key];
  const [a, b] = [...pair];
  const wa = a === undefined ? undefined : w?.[a];
  const wb = b === undefined ? undefined : w?.[b];
  if (a === undefined || b === undefined || wa === undefined || wb === undefined) return g.text;
  const em = (g.x1 - g.x0) / g.size;
  return Math.abs(em - wa) < Math.abs(em - wb) ? a : b;
}

/** ≠, ∉: a negation slash drawn over a relation is one character. */
function joinNegations(layout: EquationLayout): EquationLayout {
  const gs = joinArrows(layout.glyphs).map((g) => ({ ...g, text: texGreek(g) }));
  const drop = new Set<EqGlyph>();
  const midX = (g: EqGlyph) => (g.x0 + g.x1) / 2;
  for (const s of gs) {
    // TeX's \not is a slash with no width set over what follows; a plain "/" counts only when it
    // lies mostly on a relation (\notin in a script)
    const slash = s.text === "\u0338" || s.name === "negationslash";
    if (!slash && s.text !== "/") continue;
    const under = gs.filter(
      (g) =>
        g !== s &&
        !drop.has(g) &&
        g.text.trim() &&
        g.text !== "\u0338" &&
        g.text !== "/" &&
        Math.abs(g.baseline - s.baseline) < 0.3 * s.size &&
        (slash
          ? Math.min(g.x1, s.x1 + 0.3 * s.size) - Math.max(g.x0, s.x0) > 0
          : /^[=∈∋≡∼≈<>≤≥⊂⊃⊆⊇∃∣∥]$/.test(g.text) &&
            Math.min(g.x1, s.x1) - Math.max(g.x0, s.x0) > 0.6 * (s.x1 - s.x0)),
    );
    const off = (g: EqGlyph) => Math.abs(midX(g) - midX(s) - 0.15 * s.size);
    let g: EqGlyph | undefined;
    for (const q of under) if (!g || off(q) < off(g)) g = q;
    if (!g) continue;
    g.text = `${g.text}\u0338`.normalize("NFC");
    drop.add(s);
  }
  return { glyphs: gs.filter((g) => !drop.has(g)), rules: layout.rules };
}

/** W-1730: the combining accent written over a single letter, by kind. */
const COMBINING: Record<string, string> = {
  hat: "\u0302",
  tilde: "\u0303",
  bar: "\u0304",
  dot: "\u0307",
  ddot: "\u0308",
  check: "\u030c",
  breve: "\u0306",
  acute: "\u0301",
  grave: "\u0300",
  ring: "\u030a",
  vec: "\u20d7",
};

/** W-1730: a gap between two parts of a row wider than this, × the row's size, is a space. */
export const FORMULA_SPACE_EM = 0.15;

function tokText(i: Item): string {
  if (i.kind === "bigop") return bigopChar(i);
  if (i.kind === "delim") return delimChar(i);
  if (i.kind === "radical") return "√";
  // a micro sign in a formula is the Greek letter mu (fonts map one to the other)
  return (i.text ?? i.sym).normalize("NFC").replace(/\u00b5/gu, "\u03bc");
}

const sizeOf = (ns: EqNode[]): number => {
  let s = 0;
  for (const n of ns) if ("it" in n && n.it.size > s) s = n.it.size;
  return s || 10;
};

function rowText(ns: EqNode[]): string {
  const S = sizeOf(ns);
  let out = "";
  let end = Number.NEGATIVE_INFINITY;
  for (const n of ns) {
    const t = nodeText(n);
    if (out && n.x0 - end > FORMULA_SPACE_EM * S && !/\s$/u.test(out) && t) out += " ";
    out += t;
    end = Math.max(end, n.x1);
  }
  return out.replace(/\s+/gu, " ").trim();
}

function nodeText(n: EqNode): string {
  switch (n.t) {
    case "tok":
      return tokText(n.it);
    case "frac":
      return `${bracketTerm(rowText(n.num))}/${bracketTerm(rowText(n.den))}`;
    case "sqrt": {
      const rad = rowText(n.rad);
      const idx = rowText(n.idx);
      const body = [...rad].length === 1 ? rad : `(${rad})`;
      return `${idx ? scriptText(idx, "sup") : ""}√${body}`;
    }
    case "acc": {
      const base = rowText(n.base);
      const mark = COMBINING[n.it.accent ?? ""];
      if (!mark || n.it.wide || [...base].length !== 1) {
        doubt("wide-accent");
        return base;
      }
      return `${base}${mark}`.normalize("NFC");
    }
    case "under":
      doubt("under");
      return rowText(n.base);
    case "lines":
      if (n.rows.length !== 1) doubt("lines");
      return n.rows.map(rowText).join(" ");
    case "table":
      doubt("stack");
      return rowText(n.body);
    case "scr": {
      let base = n.base ? nodeText(n.base) : "";
      // a fraction or root with a script of its own is bracketed, so the script is on it all
      if (n.base && (n.base.t === "frac" || n.base.t === "sqrt") && !/^\(.*\)$/u.test(base))
        base = `(${base})`;
      const sub = rowText([...n.under, ...n.sub]);
      const sup = rowText([...n.over, ...n.sup]);
      return `${base}${sub ? scriptText(sub, "sub") : ""}${sup ? scriptText(sup, "sup") : ""}`;
    }
  }
}

const SUPER_BACK = new Map(Object.entries(SUPER).map(([k, v]) => [v, k]));
const SUB_BACK = new Map(Object.entries(SUB).map(([k, v]) => [v, k]));
const ACCENT_BACK = new Map(Object.entries(COMBINING).map(([k, v]) => [v, k]));

type Unit =
  | { u: "ch"; c: string; accent?: string; sp?: true }
  | { u: "scr"; kind: "sub" | "sup"; body: Unit[] }
  | { u: "open"; c: string }
  | { u: "close"; c: string };

/** The text's characters, its script groups and brackets, in order. */
function units(text: string): Unit[] {
  const out: Unit[] = [];
  const cs = [...text.normalize("NFD")];
  let k = 0;
  const group = (): Unit[] => {
    const inner: Unit[] = [];
    while (k < cs.length) {
      const c = cs[k] as string;
      if (c === SCRIPT_CLOSE) {
        k++;
        return inner;
      }
      inner.push(...one());
    }
    return inner;
  };
  let space = false;
  const one = (): Unit[] => {
    const c = cs[k++] as string;
    if (/^\s$/u.test(c)) {
      space = true;
      return [];
    }
    const sp = space;
    space = false;
    if (c === SUB_OPEN || c === SUP_OPEN) {
      return [{ u: "scr", kind: c === SUB_OPEN ? "sub" : "sup", body: group() }];
    }
    const up = SUPER_BACK.get(c.normalize("NFC"));
    const down = SUB_BACK.get(c.normalize("NFC"));
    if (up !== undefined) return [{ u: "scr", kind: "sup", body: units(up) }];
    if (down !== undefined) return [{ u: "scr", kind: "sub", body: units(down) }];
    if (/^[([{⟨⌊⌈]$/u.test(c)) return [{ u: "open", c }];
    if (/^[)\]}⟩⌋⌉]$/u.test(c)) return [{ u: "close", c }];
    const accent = ACCENT_BACK.get(cs[k] ?? "");
    if (accent !== undefined) k++;
    return [{ u: "ch", c, ...(accent ? { accent } : {}), ...(sp ? { sp: true as const } : {}) }];
  };
  while (k < cs.length) out.push(...one());
  // consecutive raised (lowered) characters are one script
  const merged: Unit[] = [];
  for (const u of out) {
    const prev = merged.at(-1);
    if (u.u === "scr" && prev?.u === "scr" && prev.kind === u.kind && u.body.length === 1)
      prev.body.push(...u.body);
    else merged.push(u);
  }
  return merged;
}

/**
 * W-1730: plain text read back in the canonical form of `canonical`: letters, digits and main
 * operators, ⟦F a∕b⟧ for a fraction "a/b" (its terms one symbol or a bracketed group), ⟦_ ⟧ and
 * ⟦^ ⟧ after their base, ⟦√ …⟧ for a root and ⟦A:kind x⟧ for an accented letter; brackets,
 * punctuation and spaces left out.
 */
export function textCanonical(text: string): string {
  return normal(readSeq(units(text), { k: 0 }, false));
}

type Cur = { k: number };

function readSeq(us: Unit[], cur: Cur, inGroup: boolean): string {
  const parts: Part[] = [];
  while (cur.k < us.length) {
    const u = us[cur.k] as Unit;
    if (u.u === "close") {
      if (inGroup) break;
      cur.k++;
      continue;
    }
    if (u.u === "ch" && u.c === "/" && parts.length) {
      // "a/b": the fraction of the terms either side of the slash; a term unbracketed is one
      // symbol, a number, or a run of letters with scripts only at its end (W-1342's atom)
      cur.k++;
      let k = parts.length - 1;
      const last = parts[k] as Part;
      while (k > 0 && joins(parts[k - 1] as Part, parts[k] as Part, last.kind)) k--;
      const num = parts
        .splice(k)
        .map((p) => p.s)
        .join("");
      const den = readTerm(us, cur);
      parts.push({ s: `⟦F${num}∕${den}⟧`, kind: "other", scripted: true, sp: last.sp });
      continue;
    }
    parts.push(readPart(us, cur));
  }
  return parts.map((p) => p.s).join("");
}

/** An item and what an unbracketed fraction term may be made of. */
interface Part {
  s: string;
  kind: "letter" | "digit" | "other";
  /** It has scripts or primes (an atom ends there). */
  scripted: boolean;
  /** A space before it (an atom ends before it). */
  sp?: true;
}

function readPart(us: Unit[], cur: Cur): Part {
  const u = us[cur.k];
  const kind =
    u?.u === "ch" && /^\p{L}$/u.test(u.c)
      ? "letter"
      : u?.u === "ch" && /^\p{Nd}$/u.test(u.c)
        ? "digit"
        : "other";
  const sp = u?.u === "ch" && u.sp ? (true as const) : undefined;
  const s = readItem(us, cur);
  return { s, kind, scripted: /⟦[_^]|′/u.test(s), ...(sp ? { sp } : {}) };
}

/** Part `a` and the next, `b`, are one fraction term of `kind`. */
function joins(a: Part, b: Part, kind: Part["kind"]): boolean {
  return kind !== "other" && a.kind === kind && b.kind === kind && !a.scripted && !b.sp;
}

/** A fraction's term after its slash: an item, extended to a number or a run of letters. */
function readTerm(us: Unit[], cur: Cur): string {
  let prev = readPart(us, cur);
  let s = prev.s;
  for (;;) {
    const u = us[cur.k];
    if (u?.u !== "ch" || u.c === "/" || prev.scripted || prev.kind === "other") break;
    const save = cur.k;
    const next = readPart(us, cur);
    if (!joins(prev, next, prev.kind)) {
      cur.k = save;
      break;
    }
    s += next.s;
    prev = next;
  }
  return s;
}

/** One item with the scripts after it. */
function readItem(us: Unit[], cur: Cur): string {
  const u = us[cur.k];
  if (!u) return "";
  let base = "";
  let pre = "";
  if (u.u === "scr") {
    // a raised group right before a root sign is its index
    if (rootIndex(us, cur.k)) {
      pre = readSeq(u.body, { k: 0 }, false);
      cur.k++;
      return readRoot(us, cur, pre);
    }
    cur.k++;
    base = "";
    return scripts(us, cur, "", [u]);
  }
  if (u.u === "open") {
    cur.k++;
    base = readSeq(us, cur, true);
    if (us[cur.k]?.u === "close") cur.k++;
  } else if (u.u === "ch" && u.c === "√") {
    return readRoot(us, cur, "");
  } else if (u.u === "ch") {
    cur.k++;
    const sym = canonicalSymbols(u.c);
    base = u.accent && u.accent !== "vec" ? `⟦A:${u.accent}${sym}⟧` : sym;
  } else cur.k++;
  return scripts(us, cur, base, []);
}

/** A raised group right before a root sign: the root's index. */
function rootIndex(us: Unit[], k: number): boolean {
  const u = us[k];
  const next = us[k + 1];
  return u?.u === "scr" && u.kind === "sup" && next?.u === "ch" && next.c === "√";
}

function readRoot(us: Unit[], cur: Cur, idx: string): string {
  cur.k++; // the sign
  const rad = readItemBare(us, cur);
  return scripts(us, cur, `⟦√${rad}${idx ? `⟦i${idx}⟧` : ""}⟧`, []);
}

/** An item without the scripts after it (a radicand: "√x²" is the root of x, squared). */
function readItemBare(us: Unit[], cur: Cur): string {
  const u = us[cur.k];
  if (!u) return "";
  if (u.u === "open") {
    cur.k++;
    const s = readSeq(us, cur, true);
    if (us[cur.k]?.u === "close") cur.k++;
    return s;
  }
  cur.k++;
  return u.u === "ch" ? canonicalSymbols(u.c) : "";
}

function scripts(us: Unit[], cur: Cur, base: string, first: Unit[]): string {
  const got = [...first];
  // primes written level belong to the item too ("c₁′/P" is the fraction of c₁′)
  let primes = "";
  for (;;) {
    const u = us[cur.k];
    if (u?.u === "scr" && !rootIndex(us, cur.k)) got.push(us[cur.k++] as Unit);
    else if (u?.u === "ch" && /^[′″‴]$/u.test(u.c)) {
      primes += canonicalSymbols(u.c);
      cur.k++;
    } else break;
  }
  let sub = "";
  let sup = "";
  for (const g of got) {
    if (g.u !== "scr") continue;
    const t = readSeq(g.body, { k: 0 }, false);
    if (g.kind === "sub") sub += t;
    else sup += t;
  }
  return base + (sub ? `⟦_${sub}⟧` : "") + (sup ? `⟦^${sup}⟧` : "") + primes;
}

/** Primes and stars read the same raised, lowered or not (W-1346 writes them level). */
const normal = (s: string) => s.replace(/⟦[\^_]([′∗]+)⟧/gu, "$1");

/** W-1730: a formula read from its glyphs, written as plain text. */
export interface FormulaText {
  /** The text, or null when the reading was unsure or has no plain form. */
  text: string | null;
  /** What made it unsure. */
  doubts: string[];
  /** The text written even when unsure (for the alt text of its picture, and tests). */
  draft: string;
  /** The reading in canonical form. */
  canonical: string;
}

/** W-1730: a formula's plain text, straight from the glyphs and rules the PDF draws. */
export function formulaText(layout: EquationLayout, lineSize = 0): FormulaText {
  // the reading's doubts: the writer adds its own to the same list
  const { tree, doubts: found } = layoutTree(joinNegations(layout), lineSize);
  // a glyph the PDF gives no character or name for can't be written
  if (layout.glyphs.some((g) => g.text === "" && !g.name)) doubt("glyph-without-character");
  if (!tree.length) doubt("empty");
  const draft = rowText(tree);
  const canon = normal(canonical(tree));
  if (textCanonical(draft) !== canon) doubt("self-check");
  const doubts = found.slice();
  return { text: doubts.length ? null : draft, doubts, draft, canonical: canon };
}
