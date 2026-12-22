// W-1611: a display equation's MathML, written from the reading of its glyphs and rules
// (`equation-layout.ts`). The MathML must read back as the reading did (`mathml-reading.ts`);
// when it doesn't, or the reading was unsure, no MathML is given and the equation keeps its
// picture.

import { styled, unstyle } from "./alphanumerics.ts";
import {
  canonical,
  doubt,
  type EqGlyph,
  type EqNode,
  type EquationLayout,
  equationTextSize,
  type Item,
  layoutTree,
  type Tok,
} from "./equation-layout.ts";
import { mathmlCanonical } from "./mathml-reading.ts";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** The letter style a font draws: TeX's and common PostScript names. */
function variantOf(font: string, t: string): string {
  const f = font;
  if (/MSBM|bbold|bbm|dsrom|DoubleStruck/i.test(f)) return "double-struck";
  if (/EUF|Fraktur/i.test(f)) return /EUFB/.test(f) ? "bold-fraktur" : "fraktur";
  if (/rsfs|EUS[MB]|Script/i.test(f)) return "script";
  if (/^CMB?SY/i.test(f) && /^[A-Z]$/.test(t)) return /^CMBSY/i.test(f) ? "bold-script" : "script";
  const bold = /CMBX|CMMIB|CMBSY|Bold|Medi|Semibold|Black|-Bd\b|BXI/i.test(f);
  const ital = /CMMI|CMTI|CMBXTI|CMSSI|Ital|Italic|Oblique|Slant|-It\b/i.test(f);
  if (/CMSS/i.test(f)) return bold ? "bold-sans-serif" : ital ? "sans-serif-italic" : "sans-serif";
  if (/CMTT|Mono|Courier/i.test(f)) return "monospace";
  return bold ? (ital ? "bold-italic" : "bold") : ital ? "italic" : "normal";
}

/** Each character in the variant's own code point, where Unicode has one. */
const inVariant = (text: string, v: string) =>
  [...text].map((c) => (v !== "normal" && v !== "italic" && styled(c, v)) || c).join("");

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

/** Accent characters, as MathJax writes them. */
const ACCENT_CHAR: Record<string, string> = {
  hat: "^",
  tilde: "~",
  bar: "¯",
  vec: "→",
  dot: "˙",
  ddot: "¨",
  check: "ˇ",
  breve: "˘",
  acute: "´",
  grave: "`",
  ring: "˚",
};
const REL = /^([=<>≤≥≈≡≠∼≃≅∝∈∉∋⊂⊆⊃⊇⊊→←↔↦⇒⇐⇔⟶⟵⟹⟸⟺≜≐≪≫≺≻⪯⪰≲≳]|:=)$/;
const BIN = /^[+−±∓]$/;
const ORD = /^[∂∇∞∅ℏℓ⊤†‡∠△□⊥]$/;

const TOK_TEXT: Record<string, string> = {
  "-": "−",
  "–": "−",
  "◦": "∘",
  "*": "∗",
  "'": "′",
  "’": "′",
  "″": "′′",
  "∆": "Δ",
  µ: "μ",
  "\\": "∖",
};
function tokText(i: Item): string {
  const t = (i.text ?? "").normalize("NFC");
  return TOK_TEXT[t] ?? t;
}

/** One token, as an element. */
function tokMl(i: Item, opts: { prefix?: boolean; movable?: boolean } = {}): string {
  if (i.kind === "bigop")
    return `<mo${opts.movable === false ? ' movablelimits="false"' : ""}>${esc(bigopChar(i))}</mo>`;
  if (i.kind === "delim" || i.kind === "radical") {
    const c = delimChar(i);
    if (!i.big) return `<mo stretchy="false" lspace="0em" rspace="0em">${esc(c)}</mo>`;
    const em = Math.max(1, Math.round(((i.bottom - i.top) / i.size) * 10) / 10);
    return `<mo fence="false" stretchy="true" symmetric="true" minsize="${em}em" maxsize="${em}em" lspace="0em" rspace="0em">${esc(c)}</mo>`;
  }
  if (i.kind === "word")
    return `<mi>${esc(inVariant(i.text ?? i.sym, variantOf(i.font, "x")))}</mi>`;
  const t = tokText(i);
  if (!t || /^[\ufffd\ue000-\uf8ff]/.test(t)) {
    doubt("unknown-glyph");
    return "<mi></mi>";
  }
  if (/^\p{L}$/u.test(t)) {
    if (unstyle(t)) return `<mi>${esc(t)}</mi>`;
    const v = variantOf(i.font, t);
    if (v === "italic") return `<mi>${esc(t)}</mi>`;
    if (v === "normal") return `<mi mathvariant="normal">${esc(t)}</mi>`;
    const s = styled(t, v);
    return s ? `<mi>${s}</mi>` : `<mi mathvariant="${v}">${esc(t)}</mi>`;
  }
  if (/^\p{N}+$/u.test(t)) return `<mn>${inVariant(t, variantOf(i.font, t))}</mn>`;
  if (ORD.test(t)) {
    const s = variantOf(i.font, t).startsWith("bold") ? styled(t, "bold") : undefined;
    return s ? `<mi>${s}</mi>` : `<mi mathvariant="normal">${esc(t)}</mi>`;
  }
  if (/^[()[\]{}|‖⟨⟩⌈⌉⌊⌋]$/.test(t))
    return `<mo stretchy="false" lspace="0em" rspace="0em">${esc(t)}</mo>`;
  if (/^[,;]$/.test(t)) return `<mo separator="true" lspace="0em" rspace="0.17em">${t}</mo>`;
  if (t === ".") return `<mo lspace="0em" rspace="0em">.</mo>`;
  if (opts.prefix) return `<mo form="prefix">${esc(t)}</mo>`;
  return `<mo>${esc(t)}</mo>`;
}

const asTok = (n: EqNode | undefined, re: RegExp): Tok | undefined =>
  n && n.t === "tok" && n.it.kind === "glyph" && re.test(n.it.text ?? "") ? n : undefined;
const isTok = (n: EqNode | undefined, re: RegExp) => asTok(n, re) !== undefined;
const wrap = (parts: string[]) =>
  parts.length === 1 ? (parts[0] ?? "") : `<mrow>${parts.join("")}</mrow>`;

/** The writing's state for one equation: the top level's aligned lines, if it is one. */
let topLines: EqNode | undefined;

/** A row of the tree as MathML elements: digits made numbers, dots made ellipses, gaps kept. */
function rowMl(ns: EqNode[], S: number): string[] {
  const out: { ml: string; x0: number; x1: number; op: boolean; word?: boolean }[] = [];
  const gap = (a: EqNode | undefined, b: EqNode | undefined) => (a && b ? b.x0 - a.x1 : Infinity);
  const near = (a: EqNode | undefined, b: EqNode | undefined) =>
    a?.t === "tok" &&
    b?.t === "tok" &&
    gap(a, b) < 0.15 * S &&
    Math.abs(a.it.baseline - b.it.baseline) < 0.05 * S;
  const DIGIT = /^\p{N}$/u;
  for (let k = 0; k < ns.length; k++) {
    const n = ns[k];
    if (!n) continue;
    // a number: digits (and a point between digits) set close together
    const first = asTok(n, DIGIT);
    if (first) {
      let j = k;
      while (isTok(ns[j + 1], DIGIT) && near(ns[j], ns[j + 1])) j++;
      while (
        isTok(ns[j + 1], /^\.$/) &&
        isTok(ns[j + 2], DIGIT) &&
        near(ns[j], ns[j + 1]) &&
        near(ns[j + 1], ns[j + 2])
      ) {
        j += 2;
        while (isTok(ns[j + 1], DIGIT) && near(ns[j], ns[j + 1])) j++;
      }
      const run = ns.slice(k, j + 1).filter((x): x is Tok => x.t === "tok");
      const numMl = (r: Tok[]) =>
        `<mn>${inVariant(r.map((x) => x.it.text ?? "").join(""), variantOf(first.it.font, "0"))}</mn>`;
      // a number carrying a script: "10" then ⁻³ is read as 1, then 0 with the script
      const nx = ns[j + 1];
      const nxBase = nx?.t === "scr" ? asTok(nx.base ?? undefined, DIGIT) : undefined;
      if (nx && nx.t === "scr" && nxBase && near(ns[j], nxBase)) {
        out.push({ ml: scrMl(nx, S, numMl([...run, nxBase])), x0: n.x0, x1: nx.x1, op: false });
        k = j + 1;
        continue;
      }
      if (j > k) {
        out.push({ ml: numMl(run), x0: n.x0, x1: ns[j]?.x1 ?? n.x1, op: false });
        k = j;
        continue;
      }
    }
    // three dots in a row: an ellipsis
    const dot = asTok(n, /^[·⋅.]$/);
    const last = ns[k + 2];
    if (
      dot &&
      last &&
      isTok(ns[k + 1], /^[·⋅.]$/) &&
      isTok(last, /^[·⋅.]$/) &&
      gap(n, ns[k + 1]) < 0.4 * S &&
      gap(ns[k + 1], last) < 0.4 * S
    ) {
      const c = dot.it.text === "." ? "…" : "⋯";
      out.push({ ml: `<mo>${c}</mo>`, x0: n.x0, x1: last.x1, op: false });
      k += 2;
      continue;
    }
    if (isTok(n, /^[·⋅]$/)) {
      out.push({ ml: "<mo>⋅</mo>", x0: n.x0, x1: n.x1, op: true });
      continue;
    }
    // := drawn as a colon and an equals sign
    const eq = ns[k + 1];
    if (isTok(n, /^:$/) && eq && isTok(eq, /^=$/) && gap(n, eq) < 0.15 * S) {
      out.push({ ml: "<mo>:=</mo>", x0: n.x0, x1: eq.x1, op: true });
      k++;
      continue;
    }
    // a + or − with nothing set before it or right after it: a sign, not an operation
    if (n.t === "tok" && BIN.test(tokText(n.it))) {
      const nx = ns[k + 1];
      const pv = ns[k - 1];
      const afterOpen =
        pv?.t === "tok" &&
        /^[=<>≤≥(,[{⟨|]$/.test(pv.it.kind === "delim" ? delimChar(pv.it) : tokText(pv.it));
      const prefix =
        k === 0 || (!!nx && gap(n, nx) < 0.1 * S && (gap(pv, n) > 0.15 * S || afterOpen));
      out.push({ ml: tokMl(n.it, { prefix: prefix && k > 0 }), x0: n.x0, x1: n.x1, op: !prefix });
      continue;
    }
    const isOp =
      n.t === "tok" &&
      n.it.kind === "glyph" &&
      (REL.test(tokText(n.it)) || BIN.test(tokText(n.it)));
    const word =
      n.t === "tok" && (n.it.kind === "word" || (n.it.kind === "glyph" && !!n.it.upright));
    out.push({ ml: nodeMl(n, S), x0: n.x0, x1: n.x1, op: isOp, word });
  }
  // a wide gap (a \quad before a condition, between words) is kept as a space
  const ml: string[] = [];
  let prev: (typeof out)[number] | undefined;
  for (const o of out) {
    if (prev && S >= 0.85 * equationTextSize()) {
      const g = (o.x0 - prev.x1) / S - (o.op || prev.op ? 0.28 : 0);
      // a space between words of text ("which is contained in") is kept as drawn
      const words = (o.word || prev.word) && !o.op && !prev.op && g > 0.12;
      if (g > 0.45 || words) ml.push(`<mspace width="${g.toFixed(2)}em"/>`);
    }
    ml.push(o.ml);
    prev = o;
  }
  return ml;
}

function sizeOf(ns: EqNode[]): number {
  let s = 0;
  for (const n of ns) {
    let z = 0;
    if (n.t === "tok") z = n.it.kind === "glyph" || n.it.kind === "word" ? n.it.size : 0;
    else if (n.t === "scr") z = n.base ? sizeOf([n.base]) : 0;
    else if (n.t === "lines") z = sizeOf(n.rows.flat());
    else z = n.it.size;
    s = Math.max(s, z);
  }
  return s || equationTextSize();
}
const part = (ns: EqNode[]) => wrap(ns.length ? rowMl(ns, sizeOf(ns)) : ["<mrow></mrow>"]);

function scrMl(n: Extract<EqNode, { t: "scr" }>, S: number, baseMl?: string): string {
  let base = baseMl ?? (n.base ? nodeMl(n.base, S, { movable: false }) : "<mrow></mrow>");
  if (n.under.length && n.over.length)
    base = `<munderover>${base}${part(n.under)}${part(n.over)}</munderover>`;
  else if (n.under.length) base = `<munder>${base}${part(n.under)}</munder>`;
  else if (n.over.length) base = `<mover>${base}${part(n.over)}</mover>`;
  if (n.sub.length && n.sup.length) return `<msubsup>${base}${part(n.sub)}${part(n.sup)}</msubsup>`;
  if (n.sub.length) return `<msub>${base}${part(n.sub)}</msub>`;
  if (n.sup.length) return `<msup>${base}${part(n.sup)}</msup>`;
  return base;
}

function nodeMl(n: EqNode, S: number, opts: { movable?: boolean } = {}): string {
  switch (n.t) {
    case "tok":
      return tokMl(n.it, opts);
    case "scr":
      return scrMl(n, S);
    case "frac": {
      const f = `<mfrac>${part(n.num)}${part(n.den)}</mfrac>`;
      // parts set smaller than the line: a text-style fraction (\tfrac, or in a table)
      return n.it.size < 0.85 * S ? `<mstyle displaystyle="false">${f}</mstyle>` : f;
    }
    case "sqrt":
      return n.idx.length
        ? `<mroot>${part(n.rad)}${part(n.idx)}</mroot>`
        : `<msqrt>${part(n.rad)}</msqrt>`;
    case "acc": {
      if (n.it.fromRule)
        return `<mover accent="true">${part(n.base)}<mo stretchy="true">‾</mo></mover>`;
      const c = ACCENT_CHAR[n.it.accent ?? ""] ?? "^";
      const wide = n.it.wide && n.base.length > 1;
      return `<mover accent="true">${part(n.base)}<mo${wide ? ' stretchy="true"' : ""}>${esc(c)}</mo></mover>`;
    }
    case "under":
      return `<munder accentunder="true">${part(n.base)}<mo stretchy="true">_</mo></munder>`;
    case "lines":
      return linesMl(n.rows, S >= 0.85 * equationTextSize() && n === topLines);
    case "table":
      return tableMl(n);
  }
}

const spread = (v: number[]) => (v.length ? Math.max(...v) - Math.min(...v) : 0);

/** Lines of one equation (aligned, gathered): one table row each, split at a relation set at the same place. */
function linesMl(rows: EqNode[][], top = false): string {
  const relAt = (r: EqNode[]) =>
    r.findIndex(
      (n, k) =>
        n.t === "tok" &&
        n.it.kind === "glyph" &&
        (REL.test(tokText(n.it)) || (tokText(n.it) === ":" && isTok(r[k + 1], /^=$/))),
    );
  const relX = (r: EqNode[]) => r[relAt(r)]?.x0;
  const xs = rows.map(relX).filter((x): x is number => x !== undefined);
  let A: number | undefined;
  let best = 1;
  for (const x of xs) {
    const c = xs.filter((y) => Math.abs(y - x) < 1).length;
    if (c > best) {
      best = c;
      A = x;
    }
  }
  // MathML Core (Chromium, Firefox) ignores columnalign: the cell's text-align does it there
  const cell = (ns: EqNode[], lead = false, align = "center") => {
    const inner = `<mrow>${lead ? "<mi></mi>" : ""}${ns.length ? rowMl(ns, sizeOf(ns)).join("") : ""}</mrow>`;
    return `<mtd style="text-align:${align};padding:0.1em 0">${top ? `<mstyle displaystyle="true" scriptlevel="0">${inner}</mstyle>` : inner}</mtd>`;
  };
  if (A !== undefined) {
    const at = A;
    const trs = rows.map((r) => {
      const k = relAt(r);
      const rel = r[k];
      if (rel && Math.abs(rel.x0 - at) < 1)
        return `<mtr>${cell(r.slice(0, k), false, "right")}${cell(r.slice(k), true, "left")}</mtr>`;
      if (r[0] && r[0].x0 >= at - 1)
        return `<mtr>${cell([], false, "right")}${cell(r, false, "left")}</mtr>`;
      return `<mtr>${cell(r, false, "right")}${cell([], false, "left")}</mtr>`;
    });
    return `<mtable rowspacing="0.25em" columnalign="right left" columnspacing="0em">${trs.join("")}</mtable>`;
  }
  const lefts = rows.flatMap((r) => (r[0] ? [r[0].x0] : []));
  const rights = rows.flatMap((r) => {
    const z = r.at(-1);
    return z ? [z.x1] : [];
  });
  const align = spread(lefts) < 1 ? "left" : spread(rights) < 1 ? "right" : "center";
  return `<mtable rowspacing="0.25em" columnalign="${align}">${rows.map((r) => `<mtr>${cell(r, false, align)}</mtr>`).join("")}</mtable>`;
}

/** A matrix or cases: rows from the lines, columns from the gaps no row bridges. */
function tableMl(n: Extract<EqNode, { t: "table" }>): string {
  const S = n.it.size;
  const l = n.it.left ? tokMl(n.it.left) : "";
  const r = n.it.right ? tokMl(n.it.right) : "";
  const only = n.body.length === 1 ? n.body[0] : undefined;
  if (only?.t !== "lines") return `<mrow>${l}${rowMl(n.body, S).join("")}${r}</mrow>`;
  const body = only.rows;
  const all = body
    .flat()
    .map((x) => ({ a: x.x0, b: x.x1 }))
    .sort((p, q) => p.a - q.a);
  const cols: { a: number; b: number }[] = [];
  for (const { a, b } of all) {
    const c = cols.at(-1);
    if (c && a - c.b < 0.6 * S) c.b = Math.max(c.b, b);
    else cols.push({ a, b });
  }
  const colOf = (x: EqNode) => {
    const m = (x.x0 + x.x1) / 2;
    const k = cols.findIndex((c) => m >= c.a - 0.01 && m <= c.b + 0.01);
    return Math.max(k, 0);
  };
  const cells = body.map((row) => cols.map((_, k) => row.filter((x) => colOf(x) === k)));
  const aligns = cols.map((_, k) => {
    const used = cells.map((c) => c[k] ?? []).filter((c) => c.length);
    if (used.length < 2) return "center";
    const lefts = used.flatMap((c) => (c[0] ? [c[0].x0] : []));
    const rights = used.flatMap((c) => {
      const z = c.at(-1);
      return z ? [z.x1] : [];
    });
    return spread(lefts) < 1 ? "left" : spread(rights) < 1 ? "right" : "center";
  });
  const trs = cells.map(
    (row) =>
      `<mtr>${row.map((c, k) => `<mtd style="text-align:${aligns[k] ?? "center"};padding:0.1em 0.5em">${c.length ? `<mrow>${rowMl(c, sizeOf(c)).join("")}</mrow>` : "<mrow></mrow>"}</mtd>`).join("")}</mtr>`,
  );
  return `<mrow>${l}<mtable rowspacing="0.2em" columnspacing="1em" columnalign="${aligns.join(" ")}">${trs.join("")}</mtable>${r}</mrow>`;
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

export interface EquationMathml {
  /** The MathML, or null when the reading was unsure (the equation keeps its picture). */
  mathml: string | null;
  /** What made it unsure. */
  doubts: string[];
  /** The MathML written even when unsure (for testing). */
  draft: string;
  /** The reading in canonical form. */
  canonical: string;
}

/** A display equation's MathML, straight from the glyphs and rules the PDF draws. */
export function equationMathml(layout: EquationLayout): EquationMathml {
  const { tree, doubts } = layoutTree(joinNegations(layout));
  // a glyph the PDF gives no character or name for (a Type 3 font, a font without ToUnicode)
  // can't be written: the reading would leave it out
  if (layout.glyphs.some((g) => g.text === "" && !g.name)) doubt("glyph-without-character");
  const only = tree.length === 1 ? tree[0] : undefined;
  topLines = only?.t === "lines" ? only : undefined;
  const body = rowMl(tree, sizeOf(tree));
  topLines = undefined;
  const draft = `<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">${wrap(body.length ? body : ["<mrow></mrow>"])}</math>`;
  const canon = canonical(tree);
  if (!tree.length) doubt("empty");
  // the MathML must read back as the layout did (catches anything lost in the writing)
  if (mathmlCanonical(draft) !== canon) doubt("self-check");
  const ds = doubts.slice();
  return { mathml: ds.length ? null : draft, doubts: ds, draft, canonical: canon };
}
