// Formulas as text that keeps their grouping (W-1816). A page's MathML or TeX is read into a
// small tree and written as one line: a fraction as "a/(b + c)", a root as "√(x + 1)", scripts as
// <sup> and <sub>, with brackets wherever the flat line would otherwise say something else. What
// has no safe line (a table, a formula set at a brace, an unknown command) is refused, and the
// caller keeps what the page gives: its picture of the formula or its TeX.
//
// The rest of a formula is set in a line on the page too, so it is written as the page has it:
// brackets are added only for what the page shows by height (fractions, roots, scripts).

import { all, isElement, TEXT, tag, textOf } from "./dom.ts";

type Kind = "rel" | "bin" | "punct" | "open" | "close" | "big" | "fn" | "post" | "slash" | "bar";

type Item =
  | { k: "atom"; t: string; word?: boolean }
  | { k: "op"; t: string; as: Kind }
  | { k: "space" }
  | { k: "row"; c: Item[] }
  | { k: "frac"; n: Item; d: Item; choose?: boolean }
  | { k: "root"; c: Item; i?: Item }
  | { k: "script"; b: Item; sub?: Item; sup?: Item }
  | { k: "over"; c: Item; mark: "¯" | "∧" | "~" }
  | { k: "grid"; c: Item[][] }
  | { k: "lines"; c: Item[] };

/** A formula that has no safe line of text. */
class Unsafe extends Error {}
function refuse(why: string): never {
  throw new Unsafe(why);
}

// ------------------------------------------------------------------ writing

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const row = (c: Item[]): Item => (c.length === 1 && c[0] ? c[0] : { k: "row", c });

/** The items of a line: inner groups opened, for a group draws nothing. */
function items(n: Item): Item[] {
  return n.k === "row" ? n.c.flatMap(items) : [n];
}
const solid = (n: Item): Item[] => items(n).filter((x) => x.k !== "space");

/** What kind of sign an item is, with or without a script on it. */
const kindOf = (x: Item): Kind | undefined =>
  x.k === "op" ? x.as : x.k === "script" && x.b.k === "op" ? x.b.as : undefined;

/** One bracketed group, first sign to last: "(a + b)", "|x|", and with a script "(a + b)²". */
function fenced(c: Item[], scripted = false): boolean {
  const last = c[c.length - 1];
  if (c.length < 2 || !last || (!scripted && last.k === "script")) return false;
  if (c[0]?.k === "op" && c[0].as === "bar")
    return kindOf(last) === "bar" && !c.slice(1, -1).some((x) => kindOf(x) === "bar");
  let depth = 0;
  for (const [i, x] of c.entries()) {
    const as = kindOf(x);
    if (as === "open") depth++;
    if (as === "close") depth--;
    if (depth === 0 && i < c.length - 1) return false;
  }
  return depth === 0;
}

/** One sign or name, which a "/" or "√" beside it takes whole. */
function unit(n: Item): boolean {
  const c = solid(n);
  if (c.length === 2 && c[1]?.k === "op" && c[1].as === "post") return !!c[0] && unit(c[0]);
  if (fenced(c, true)) return true;
  const x = c[0];
  if (c.length !== 1 || !x) return false;
  if (x.k === "atom") return !x.word;
  if (x.k === "script") return x.b.k !== "op" && unit(x.b);
  if (x.k === "root") return !x.i;
  if (x.k === "over") return true;
  return x.k === "frac" && !!x.choose;
}

/** "dx", "∂t": the lower half of a derivative, which reads as one whole. */
function differential(n: Item): boolean {
  const c = solid(n);
  const d = c[0];
  return c.length === 2 && d?.k === "atom" && /^[dⅆ∂]$/.test(d.t) && !!c[1] && unit(c[1]);
}
/** "d", "dy", "∂²f": the upper half of one. */
function differentiated(n: Item): boolean {
  const c = solid(n);
  const d = c[0]?.k === "script" ? c[0].b : c[0];
  return c.length <= 2 && d?.k === "atom" && /^[dⅆ∂]$/.test(d.t);
}
const whole = (n: Item | undefined) => n?.k === "atom" && /^\d+$/.test(n.t);

/** A product: nothing in it but factors side by side, so "ab/c" reads as (ab)/c. */
function product(n: Item): boolean {
  let depth = 0;
  const c = solid(n);
  for (const [i, x] of c.entries()) {
    const as = kindOf(x);
    if (as === "open") depth++;
    else if (as === "close") depth--;
    else if (depth > 0) continue;
    else if (as) {
      if (as !== "post" && as !== "bar" && !(i === 0 && x.k === "op" && /^[−+]$/.test(x.t)))
        return false;
    } else if (x.k === "frac" ? !x.choose : x.k === "root" ? c.length > 1 : false) return false;
    else if (x.k === "atom" && x.word) return false;
  }
  return depth === 0 && c.length > 0;
}

/** Stands beside its neighbour as a factor, or begins or ends one. */
function factor(n: Item | undefined, side: "before" | "after"): boolean {
  if (!n || n.k === "space" || n.k === "lines" || n.k === "grid") return false;
  if (n.k === "atom") return !n.word;
  if (n.k === "script") return n.b.k === "op" ? factor(n.b, side) : true;
  if (n.k !== "op") return true;
  if (n.as === "fn" || n.as === "slash") return true;
  if (n.as === "post") return side === "before";
  if (n.as === "big" || n.as === "bar") return side === "after";
  return n.as === (side === "before" ? "close" : "open");
}

const PRIMES = /^[′″‴⁗']+$/;
const FEW: Record<string, string> = { "1": "¹", "2": "²", "3": "³" };

/** ":" and "=" beside each other are one sign, and a full stop that ends a line no factor. */
function joined(c: Item[]): Item[] {
  const out: Item[] = [];
  for (const [i, x] of c.entries()) {
    const last = out[out.length - 1];
    if (last?.k === "op" && last.t === ":" && x.k === "op" && x.t === "=")
      out[out.length - 1] = { k: "op", t: ":=", as: "rel" };
    else if (
      x.k === "atom" &&
      x.t === "." &&
      c.slice(i + 1).every((y) => y.k === "space" || words(y))
    )
      out.push({ k: "op", t: ".", as: "punct" });
    else out.push(x);
  }
  return out;
}
const words = (x: Item) => x.k === "atom" && !!x.word;

/** The bracket before `at` is closed again after it. */
function closed(c: Item[], at: number): boolean {
  let depth = 1;
  for (const x of c.slice(at + 1)) {
    if (kindOf(x) === "open") depth++;
    if (kindOf(x) === "close" && --depth === 0) return true;
  }
  return false;
}
const isOp = (x: Item | undefined, t: string) => x?.k === "op" && x.t === t;
const holdsRow = (c: Item[]) => c.some((x) => kindOf(x) === "rel");
/** Commas and semicolons of a cell's own would be read as those between cells. */
const parted = (n: Item, signs: RegExp) =>
  solid(n).some((x) => x.k === "op" && x.as === "punct" && signs.test(x.t));

/**
 * A matrix inside its brackets, row by row (W-1822): cells apart by commas, rows by semicolons,
 * "[1, 0; 0, 1]". A row of dots only is one "…".
 */
function gridLine(rows: Item[][], small: boolean): string {
  const [comma, semicolon] = small ? [",", ";"] : [", ", "; "];
  return rows
    .map((cells) => {
      const line = cells.map((c) => {
        if (!solid(c).length) refuse("an empty cell");
        if (parted(c, /[,;]/)) refuse("a comma in a cell");
        return write(c, small);
      });
      return line.every((t) => t === "…") ? "…" : line.join(comma);
    })
    .join(semicolon);
}

/**
 * What an open brace holds, line by line (W-1822): the values of a function, each with its
 * condition, or equations that hold together. "{0 if x < 1; 1 if x ≥ 1}".
 */
function casesLine(rows: Item[][]): string {
  const lines = rows.map((cells) => {
    // A cell that goes on by a relation belongs to the one before it.
    const parts: Item[][] = [];
    for (const cell of cells) {
      const c = solid(cell);
      const last = parts[parts.length - 1];
      const end = last?.[last.length - 1];
      if (!c[0]) continue;
      if (last && end && (kindOf(end) === "rel" || kindOf(c[0]) === "rel"))
        last.push(...items(cell));
      else parts.push(items(cell));
    }
    const [value, when] = parts;
    if (!value || parts.length > 2) return refuse("cases of more parts");
    if (parts.some((c) => parted(row(c.slice(0, -1)), /;/))) refuse("a semicolon in a case");
    const text = (c: Item[]) => write(row(c)).replace(/[\s,;.]+$/, "");
    if (!when) return holdsRow(value) ? text(value) : refuse("a case without its condition");
    const first = solid(row(when))[0];
    const said = first?.k === "atom" && (first.word || JOINING.test(first.t));
    const words = solid(row(when)).some((x) => x.k === "atom" && x.word);
    if (!said && !words && !holdsRow(when)) refuse("a case without its condition");
    if (!said && parted(row(value.slice(0, -1)), /,/)) refuse("a comma in a case");
    return `${text(value)}${said ? " " : ", "}${text(when)}`;
  });
  return lines.join("; ");
}

/** A line of text (HTML). In a script nothing is set smaller again: "x^2" there, not a third size. */
function write(n: Item, small = false): string {
  const all = joined(items(n));
  let out = "";
  const put = (s: string) => {
    out += /\s$/.test(out) ? s.replace(/^ +/, "") : s;
  };
  for (const [i, x] of all.entries()) {
    // (A space is no neighbour: "a/b c" is as doubtful as "a/bc".)
    const near = (step: 1 | -1) => {
      let j = i + step;
      while (all[j]?.k === "space") j += step;
      return all[j];
    };
    const prev = near(-1);
    const next = near(1);
    const beside = factor(prev, "before") || factor(next, "after");
    switch (x.k) {
      case "space":
        if (out && !small) put(" ");
        break;
      case "lines":
      case "grid": {
        const rows = x.k === "grid" ? x.c : x.c.map((c) => [c]);
        if (isOp(prev, "{") && !closed(all, i)) {
          if (small) refuse("cases in a script");
          put(`${casesLine(rows)}}`);
          break;
        }
        if (x.k === "grid") {
          const by = (n: Item | undefined, as: Kind) =>
            n?.k === "op" && (n.as === as || n.as === "bar");
          if (
            !by(prev, "open") ||
            !(
              by(next, "close") ||
              kindOf(next ?? row([])) === "close" ||
              kindOf(next ?? row([])) === "bar"
            )
          )
            refuse("a table without brackets");
          put(gridLine(rows, small));
          break;
        }
        if (small || all.length > 1) refuse("lines inside a line");
        out += x.c.map((r) => write(r)).join("<br/>");
        break;
      }
      case "over": {
        // The mark stands after the brackets it covers: "(f(x))¯", "(f ∗ g)^∧" with ∧ raised.
        if (small && x.mark !== "¯") refuse("a wide accent in a script");
        const inner = write(x.c, small);
        put(
          `${fenced(solid(x.c)) ? inner : `(${inner})`}${x.mark === "¯" ? x.mark : `<sup>${x.mark}</sup>`}`,
        );
        break;
      }
      case "row":
        break;
      case "atom":
        put(
          x.word
            ? `${out && !/^[\s,.;:)]/.test(x.t) ? " " : ""}${esc(x.t)}${next && !/\s$/.test(x.t) && !(next.k === "op" && next.as === "punct") ? " " : ""}`
            : esc(x.t),
        );
        break;
      case "op":
        // A matrix after a letter stands apart from it: it is no argument of a function.
        if (x.as === "open" && next?.k === "grid" && prev?.k === "atom" && !/\s$/.test(out))
          put(" ");
        put(sign(x, prev, next, small));
        break;
      case "frac": {
        if (x.choose) {
          put(`(${write(x.n, small)} choose ${write(x.d, small)})`);
          break;
        }
        const top = product(x.n) ? write(x.n, small) : `(${write(x.n, small)})`;
        const under =
          unit(x.d) || (differential(x.d) && differentiated(x.n))
            ? write(x.d, small)
            : `(${write(x.d, small)})`;
        if (!solid(x.n).length || !solid(x.d).length) refuse("half a fraction");
        // "1 1/2": a whole number and its fraction.
        if (
          whole(prev) &&
          whole(row(solid(x.n))) &&
          whole(row(solid(x.d))) &&
          !factor(next, "after")
        )
          put(` ${top}/${under}`);
        else put(beside ? `(${top}/${under})` : `${top}/${under}`);
        break;
      }
      case "root": {
        const inner = write(x.c, small);
        if (!solid(x.c).length) refuse("an empty root");
        const bare = fenced(solid(x.c)) || (unit(x.c) && !factor(next, "after"));
        const index = x.i && solid(x.i).length ? write(x.i, true) : "";
        if (index && small) refuse("a root's index in a script");
        const root = `${index ? `<sup>${index}</sup>` : ""}√${bare ? inner : `(${inner})`}`;
        // (After a factor the index would read as that factor's power.)
        put(index && factor(prev, "before") ? `(${root})` : root);
        break;
      }
      case "script":
        put(script(x, prev, next, small));
        break;
    }
  }
  return out;
}

function sign(
  x: { t: string; as: Kind },
  prev: Item | undefined,
  next: Item | undefined,
  small: boolean,
): string {
  const t = esc(x.t);
  if (x.as === "rel") return small ? t : `${prev ? " " : ""}${t}${next ? " " : ""}`;
  if (x.as === "bin") {
    // A sign with nothing before it, or after another sign, belongs to what follows ("−x").
    const alone = !prev || !next || (prev.k === "op" && !/^(close|post|bar)$/.test(prev.as));
    return small || alone ? t : ` ${t} `;
  }
  if (x.as === "punct") return next ? `${t}${small ? "" : " "}` : t;
  if (x.as === "fn")
    return `${spaced(prev) ? " " : ""}${t}${next && factor(next, "after") && !opens(next) ? " " : ""}`;
  if (x.as === "big") return `${spaced(prev) ? " " : ""}${t}`;
  return t;
}
const spaced = (prev: Item | undefined) =>
  factor(prev, "before") && !(prev?.k === "op" && prev.as === "slash");
const opens = (n: Item | undefined) => n?.k === "op" && n.as === "open";

function script(
  x: { b: Item; sub?: Item; sup?: Item },
  prev: Item | undefined,
  next: Item | undefined,
  small: boolean,
): string {
  const b = solid(x.b);
  const only = b.length === 1 ? b[0] : undefined;
  // What a script is set on is seen by its height too: (a/b)², (√x)².
  const tall =
    b.some((y) => (y.k === "frac" && !y.choose) || y.k === "root" || (y.k === "over" && x.sup)) &&
    !fenced(b);
  const op = only?.k === "op" ? only : undefined;
  let base = write(x.b, small);
  if (tall) base = `(${base})`;
  const lead = op && (op.as === "big" || op.as === "fn") && spaced(prev) ? " " : "";
  const parts: string[] = [];
  // Primes stand on the line: x′², not x to the power ′2.
  const up = x.sup ? solid(x.sup) : [];
  const power = up.findIndex((y) => !(y.k === "op" && PRIMES.test(y.t)));
  const marks = up.slice(0, power < 0 ? up.length : power);
  if (marks.length) parts.push(write(row(marks), true));
  let open = false;
  for (const [mark, n] of [
    ["_", x.sub],
    ["^", row(up.slice(marks.length))],
  ] as const) {
    if (!n || !solid(n).length) continue;
    const t = write(n, true).trim();
    if (!small) {
      parts.push(mark === "_" ? `<sub>${t}</sub>` : `<sup>${t}</sup>`);
      continue;
    }
    open = true;
    const one = solid(n);
    const plain = one.length === 1 && one[0]?.k === "atom" && !/<|&/.test(t);
    if (mark === "^" && FEW[t]) {
      parts.push(FEW[t] as string);
      open = false;
    } else parts.push(plain || fenced(one) ? `${mark}${t}` : `${mark}(${t})`);
  }
  // Words after an operator's limits, and after an index written on the line, stand apart.
  const after = op ? op.as === "big" || op.as === "fn" : open;
  const apart = after && next && (factor(next, "after") || next.k === "root") && !opens(next);
  const rel = op && (op.as === "rel" || op.as === "bin") && !small ? " " : "";
  return `${lead}${rel}${rel ? base.trim() : base}${parts.join("")}${rel || (apart ? " " : "")}`;
}

// ------------------------------------------------------------------ signs and names

const RELATIONS = "=≠<>≤≥≪≫≈≃≅≡∼∽∝∈∉∋⊂⊃⊆⊇⊄⊊⊋→←↔⇒⇐⇔⟶⟵⟷⟹⟸⟺↦⟼↪↠⇝∣∤⊢⊨⊥∥≺≻⪯⪰≲≳⩽⩾≐≜≝≔∴∵⇌↑↓⇀↗↘∀∃";
const BINARY = "+−±∓×÷·⋅∗∘∩∪⊎∖⊕⊗⊖⊙∧∨⋆⋄∙•⨯⊔⊓△▽⨂⨁*";
const BIG = "∑∏∐∫∬∭∮∯∰⋃⋂⨆⋁⋀⨀";
const FUNCTIONS = new Set(
  (
    "arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim liminf limsup ln log max min " +
    "Pr sec sin sinh sup tan tanh erf erfc sgn sign rank tr mod Re Im span diag Var Cov argmax argmin supp lcm Hom Aut End"
  ).split(" "),
);
/** Names under which limits are set: their limits are written as an index. */
const LIMITED = /^(lim|lim ?inf|lim ?sup|max|min|sup|inf|arg ?max|arg ?min|det|gcd|Pr|E|𝔼)$/;

/** Words that join two formulas on a line, or say when one holds. */
const JOINING = /^(and|or|if|for|with|where|when|otherwise|und|oder|falls|et|ou|si|y|o)$/;

/** Signs that draw nothing (function application, invisible times, plus and comma). */
const NOTHING = /[\u2061-\u2064\u200b\u2060]|\u200d|[\ufe00-\ufe0f]/g;

function operator(raw: string): Item {
  const t = raw.replace(NOTHING, "").replace(/\s+/g, " ").trim();
  if (!t) return row([]);
  const as = (k: Kind, s = t): Item => ({ k: "op", t: s, as: k });
  if (t === "-" || t === "−" || t === "–") return as("bin", "−");
  if (/^[([{⟨⌈⌊⟦]$/.test(t)) return as("open");
  if (/^[)\]}⟩⌉⌋⟧]$/.test(t)) return as("close");
  if (/^[,;]$/.test(t)) return as("punct");
  if (/^[|‖∣∥]$/.test(t)) return as("bar", t === "∣" ? "|" : t === "∥" ? "‖" : t);
  if (t === "/" || t === "∕") return as("slash", "/");
  if (/^[!%°]$/.test(t)) return as("post");
  if (PRIMES.test(t)) return as("post", t.replace(/'/g, "′"));
  if ([...t].length === 1) {
    if (RELATIONS.includes(t)) return as("rel");
    if (BINARY.includes(t)) return as("bin");
    if (BIG.includes(t)) return as("big");
    return { k: "atom", t };
  }
  if (/^[:≔=<>≤≥]+$/.test(t)) return as("rel");
  if (/^\p{L}[\p{L} ]*$/u.test(t)) return name(t);
  return /^[.…⋯]+$/.test(t) ? { k: "atom", t } : { k: "atom", t, word: /\s/.test(t) };
}

/** A name of several letters: a function, or one name. */
function name(t: string): Item {
  if (FUNCTIONS.has(t) || LIMITED.test(t)) {
    if ([...t].length > 1) return { k: "op", t, as: "fn" };
  }
  return { k: "atom", t, word: /\s/.test(t) };
}

/** Accents that one letter can carry, by the sign MathML or TeX sets over it. */
const ACCENTS: Record<string, string> = {
  "^": "\u0302",
  ˆ: "\u0302",
  "\u0302": "\u0302",
  "~": "\u0303",
  "˜": "\u0303",
  "∼": "\u0303",
  "¯": "\u0304",
  ˉ: "\u0304",
  "‾": "\u0304",
  "―": "\u0304",
  "→": "\u20d7",
  "\u20d7": "\u20d7",
  "\u20d1": "\u20d7",
  "˙": "\u0307",
  ".": "\u0307",
  "¨": "\u0308",
  ˇ: "\u030c",
  "˘": "\u0306",
  "´": "\u0301",
  "`": "\u0300",
  _: "\u0332",
};

/** Marks set over several letters, as they are written after their brackets (W-1822). */
const WIDE: Record<string, "¯" | "∧" | "~"> = { "\u0304": "¯", "\u0302": "∧", "\u0303": "~" };

function accent(base: Item, mark: string): Item {
  const one = solid(base);
  const x = one[0];
  // Over a letter with an index the accent is the letter's: "x̂₁". (Not with a power or a prime:
  // the transform of f′ is not the derivative of the transform.)
  if (one.length === 1 && x?.k === "script" && !x.sup) return { ...x, b: accent(x.b, mark) };
  const c = ACCENTS[mark] ?? refuse("an unknown accent");
  if (one.length !== 1 || x?.k !== "atom" || !/^[\p{L}\p{N}]$/u.test(x.t)) {
    const wide = WIDE[c];
    if (
      !wide ||
      !one.length ||
      one.some((y) => y.k === "lines" || y.k === "grid" || kindOf(y) === "rel")
    )
      return refuse("an accent over more than a letter");
    return { k: "over", c: base, mark: wide };
  }
  return { k: "atom", t: `${x.t}${c}`.normalize("NFC") };
}

/**
 * A sign with words or signs set over or under it (W-1822): a relation or an arrow carries them as
 * its index ("X →ᵈ Y", "=ᵈᵉᶠ"), a sum or a "max" as its limits, and an arrow over a letter is
 * that letter's accent.
 */
function stacked(base: Item, over: Item | undefined, under: Item | undefined): Item {
  const x = solid(base)[0];
  const top = over && solid(over);
  if (limited(base) || (solid(base).length === 1 && x?.k === "op" && x.as === "rel"))
    return {
      k: "script",
      b: base,
      ...(under ? { sub: under } : {}),
      ...(over ? { sup: over } : {}),
    };
  const mark = top?.length === 1 && top[0]?.k === "op" ? top[0].t : "";
  if (!under && (mark === "→" || mark === "⇀")) return accent(base, "→");
  return refuse("something set under or over something");
}

/** A brace over or under a part of a formula, with the words at it: "(a + b) [the sum]". */
function braced(base: Item, label: Item | undefined): Item {
  if (!label) return base;
  const words = solid(label);
  if (!words.length || !words.every((w) => w.k === "atom" && (w.word || /^\p{L}{2,}$/u.test(w.t))))
    return refuse("a brace with a formula at it");
  const c = solid(base);
  const group =
    fenced(c) || (c.length === 1 && unit(base)) ? base : row([operator("("), base, operator(")")]);
  return row([group, { k: "atom", t: `[${write(label)}]`, word: true }]);
}
const BRACES = /^[\u23de\u23df\ufe37\ufe38]$/;

/** Letters of a mathematical alphabet, which mean other things than plain ones (ℝ, ℱ). */
function alphabet(t: string, style: string): string {
  const start: Record<string, [number, number]> = {
    "double-struck": [0x1d538, 0x1d552],
    script: [0x1d49c, 0x1d4b6],
    fraktur: [0x1d504, 0x1d51e],
    bold: [0x1d400, 0x1d41a],
    italic: [0x1d434, 0x1d44e],
  };
  const holes: Record<string, string> = {
    "double-struck": "CℂHℍNℕPℙQℚRℝZℤ",
    script: "BℬEℰFℱHℋIℐLℒMℳRℛeℯgℊoℴ",
    fraktur: "CℭHℌIℑRℜZℨ",
    italic: "hℎ",
  };
  const from = start[style];
  if (!from) return t;
  return [...t]
    .map((c) => {
      const h = (holes[style] ?? "").indexOf(c);
      if (h >= 0 && /[A-Za-z]/.test(c)) return [...(holes[style] ?? "")][h + 1] ?? c;
      if (/[A-Z]/.test(c)) return String.fromCodePoint(from[0] + c.charCodeAt(0) - 65);
      if (/[a-z]/.test(c)) return String.fromCodePoint(from[1] + c.charCodeAt(0) - 97);
      const digits = style === "double-struck" ? 0x1d7d8 : style === "bold" ? 0x1d7ce : 0;
      if (/[0-9]/.test(c) && digits) return String.fromCodePoint(digits + c.charCodeAt(0) - 48);
      return c;
    })
    .join("");
}

/**
 * Bold and slanted letters of the mathematical alphabets, which few fonts have, as plain ones: a
 * letter of a formula is slanted anyway, and a bold one (a vector) is set in `<b>`. Two slanted
 * letters or more in a row are a name that the page has slanted, and stay so (W-1824).
 */
function plainLetters(html: string): string {
  const letter = (c: string): [string, boolean] => {
    const n = c.codePointAt(0) ?? 0;
    if (n >= 0x1d7ce && n <= 0x1d7d7) return [String.fromCharCode(48 + n - 0x1d7ce), true];
    if (n < 0x1d400 || n > 0x1d49b) return [c, false];
    const at = (n - 0x1d400) % 52;
    const face = Math.floor((n - 0x1d400) / 52);
    return [String.fromCharCode(at < 26 ? 65 + at : 71 + at), face !== 1];
  };
  const names = html.replace(
    /[\u{1d434}-\u{1d467}\u210e]{2,}(?!\p{M})/gu,
    (run) => `<i>${[...run].map((c) => (c === "\u210e" ? "h" : letter(c)[0])).join("")}</i>`,
  );
  return names.replace(/(?:[\u{1d400}-\u{1d49b}\u{1d7ce}-\u{1d7d7}]\p{M}*)+/gu, (run) => {
    let out = "";
    let was = false;
    for (const c of run) {
      const [t, bold]: [string, boolean] = /\p{M}/u.test(c) ? [c, was] : letter(c);
      if (bold !== was) out += bold ? "<b>" : "</b>";
      out += t;
      was = bold;
    }
    return `${out}${was ? "</b>" : ""}`.normalize("NFC");
  });
}

// ------------------------------------------------------------------ MathML

const children = (el: Element) => Array.from(el.children);

function mathml(el: Element): Item {
  const t = tag(el).replace(/^(m|mml):/, "");
  const kids = children(el);
  const at = (i: number): Item => {
    const k = kids[i];
    return k ? mathml(k) : row([]);
  };
  const text = () => textOf(el).replace(/\s+/g, " ").trim();
  switch (t) {
    case "math":
    case "mrow":
    case "mstyle":
    case "mpadded":
    case "merror":
    case "mtd":
    case "a":
      return row(kids.map(mathml));
    case "semantics":
    case "maction":
      return at(0);
    case "annotation":
    case "annotation-xml":
    case "mphantom":
    case "none":
    case "mprescripts":
      return row([]);
    case "mspace": {
      const w = el.getAttribute("width") ?? "";
      if (el.getAttribute("linebreak") === "newline") return refuse("a broken line");
      return !w.startsWith("-") && Number.parseFloat(w) >= (/em$/.test(w) ? 0.15 : 2)
        ? { k: "space" }
        : row([]);
    }
    case "mi": {
      const s = text().replace(NOTHING, "");
      if (!s) return row([]);
      const style = el.getAttribute("mathvariant") ?? "";
      if (/script|fraktur|double/.test(style))
        return { k: "atom", t: alphabet(s, style.replace(/^bold-/, "")) };
      if (/^bold/.test(style)) return { k: "atom", t: alphabet(s, "bold") };
      // (One letter is slanted without saying so; a name that is says so.)
      if (style === "italic" && /^[A-Za-z]{2,}$/.test(s))
        return { k: "atom", t: alphabet(s, style) };
      return /^[\p{L} ]+$/u.test(s) ? name(s) : operator(s);
    }
    case "mn":
      return { k: "atom", t: text() };
    case "ms":
      return { k: "atom", t: `"${text()}"` };
    case "mtext": {
      // (textOf would trim the spaces that keep the words from the signs beside them.)
      const s = (el.textContent ?? "").replace(/[\s\u00a0]+/g, " ");
      if (!s.trim()) return s ? { k: "space" } : row([]);
      const w = s.trim();
      // A word between two formulas, whose spaces the page set by other means.
      if (JOINING.test(w)) return { k: "atom", t: w, word: true };
      return /^[\p{L}\p{N}]$/u.test(w)
        ? { k: "atom", t: w }
        : /^[\p{L}\p{N}_-]+$/u.test(w) && w === s
          ? name(w)
          : { k: "atom", t: w, word: true };
    }
    case "mo":
      return operator(textOf(el));
    case "mfenced": {
      const open = el.getAttribute("open") ?? "(";
      const close = el.getAttribute("close") ?? ")";
      const marks = [...(el.getAttribute("separators") ?? ",").replace(/\s/g, "")];
      const inside = kids.flatMap((k, i) => {
        const mark = marks[Math.min(i, marks.length) - 1] ?? marks[marks.length - 1];
        return i && mark ? [operator(mark), mathml(k)] : [mathml(k)];
      });
      return row([operator(open), ...inside, operator(close)]);
    }
    case "mfrac":
      return {
        k: "frac",
        n: at(0),
        d: at(1),
        ...(/^0(\D|$)/.test(el.getAttribute("linethickness") ?? "") ? { choose: true } : {}),
      };
    case "msqrt":
      return { k: "root", c: row(kids.map(mathml)) };
    case "mroot":
      return { k: "root", c: at(0), i: at(1) };
    case "msub":
      return { k: "script", b: at(0), sub: at(1) };
    case "msup":
      return { k: "script", b: at(0), sup: at(1) };
    case "msubsup":
      return { k: "script", b: at(0), sub: at(1), sup: at(2) };
    case "munder":
    case "mover":
    case "munderover": {
      const base = at(0);
      if (limited(base)) {
        if (t === "munder") return { k: "script", b: base, sub: at(1) };
        if (t === "mover") return { k: "script", b: base, sup: at(1) };
        return { k: "script", b: base, sub: at(1), sup: at(2) };
      }
      const mark = kids[1] ? textOf(kids[1]).trim() : "";
      // A brace, and round it the words at the brace.
      const inner = kids[0];
      if (t !== "munderover" && BRACES.test(mark)) return base;
      if (
        t !== "munderover" &&
        inner &&
        /^(m:|mml:)?m(und|ov)er$/.test(tag(inner)) &&
        BRACES.test(textOf(inner.children[1]).trim())
      )
        return braced(base, at(1));
      if (t === "mover" && (ACCENTS[mark] || solid(base)[0]?.k !== "op")) return accent(base, mark);
      return t === "mover"
        ? stacked(base, at(1), undefined)
        : stacked(base, t === "munderover" ? at(2) : undefined, at(1));
    }
    case "mtable": {
      // Lines of an aligned display: the formula is the table, and what stands in a line's
      // second cell goes on from the first by a relation or a sign.
      const p = el.parentElement;
      const alone =
        !!p &&
        /^(math|mrow|mstyle|semantics)$/.test(tag(p)) &&
        !p.closest("mfrac, mtd, msqrt") &&
        solo(el);
      const rows = kids.filter((r) => /^m(labeled)?tr$/.test(tag(r)));
      const first = (cell: Item | undefined) => {
        const c = cell && solid(cell)[0];
        return c?.k === "op" && (c.as === "rel" || c.as === "bin");
      };
      if (!rows.length || rows.some((r) => tag(r) !== "mtr")) return refuse("a table");
      const cells = rows.map((r) => children(r).map(mathml));
      // Not alone: a matrix or cases, by the brackets round it (gridLine, casesLine).
      const grid: Item = { k: "grid", c: cells };
      if (!alone) return grid;
      if (cells.some((c) => c[1] && solid(c[1]).length && !first(c[1]))) return grid;
      // More columns: the relations stand in the second, and a remark or the next formula of the
      // line after them, set apart.
      if (cells.some((c) => c.length > 2) && !cells.some((c) => first(c[1])))
        return refuse("a table");
      return lines(
        cells.map((c) =>
          row(
            c.flatMap((x, n) => {
              const before = c[n - 1];
              const sign = before && first(before) && solid(before).length === 1;
              return n < 2 || sign || first(x) || !solid(x).length ? [x] : [APART, x];
            }),
          ),
        ),
      );
    }
    default:
      return refuse(t);
  }
}

/** Nothing stands beside `el` in the whole formula. */
function solo(el: Element): boolean {
  for (let e = el; tag(e) !== "math"; e = e.parentElement as Element) {
    const p = e.parentElement;
    if (!p) return true;
    if (children(p).some((k) => k !== e && !/^annotation/.test(tag(k)) && textOf(k).trim()))
      return false;
  }
  return true;
}

/** The wide space between two formulas of a line. */
const APART: Item = { k: "op", t: "\u2003", as: "punct" };
const lines = (rows: Item[]): Item => {
  const full = rows.filter((r) => solid(r).length);
  return full.length === 1 && full[0] ? full[0] : { k: "lines", c: full };
};

/** A sum, a product, an integral or a "lim", whose limits are its index. */
function limited(n: Item): boolean {
  const c = solid(n);
  const x = c[0];
  if (c.length !== 1 || !x) return false;
  if (x.k === "op") return x.as === "big" || (x.as === "fn" && LIMITED.test(x.t));
  return x.k === "atom" && LIMITED.test(x.t);
}

// ------------------------------------------------------------------ TeX

const SYMBOLS: Record<string, string> = Object.fromEntries(
  (
    "alpha α beta β gamma γ delta δ epsilon ϵ varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν " +
    "xi ξ pi π varpi ϖ rho ρ varrho ϱ sigma σ varsigma ς tau τ upsilon υ phi ϕ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ " +
    "Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Upsilon Υ Phi Φ Psi Ψ Omega Ω " +
    "pm ± mp ∓ times × div ÷ cdot · ast ∗ star ⋆ circ ∘ bullet ∙ cap ∩ cup ∪ setminus ∖ smallsetminus ∖ oplus ⊕ ominus ⊖ otimes ⊗ odot ⊙ " +
    "wedge ∧ land ∧ vee ∨ lor ∨ uplus ⊎ sqcup ⊔ sqcap ⊓ triangle △ diamond ⋄ " +
    "leq ≤ le ≤ leqslant ≤ geq ≥ ge ≥ geqslant ≥ neq ≠ ne ≠ ll ≪ gg ≫ approx ≈ simeq ≃ cong ≅ equiv ≡ sim ∼ propto ∝ asymp ≍ " +
    "in ∈ notin ∉ ni ∋ subset ⊂ supset ⊃ subseteq ⊆ supseteq ⊇ subsetneq ⊊ perp ⊥ parallel ∥ mid ∣ nmid ∤ vdash ⊢ models ⊨ " +
    "prec ≺ succ ≻ preceq ⪯ succeq ⪰ lesssim ≲ gtrsim ≳ doteq ≐ triangleq ≜ coloneqq ≔ " +
    "to → rightarrow → leftarrow ← gets ← leftrightarrow ↔ Rightarrow ⇒ Leftarrow ⇐ Leftrightarrow ⇔ implies ⟹ impliedby ⟸ iff ⟺ " +
    "longrightarrow ⟶ longleftarrow ⟵ longleftrightarrow ⟷ Longrightarrow ⟹ Longleftarrow ⟸ Longleftrightarrow ⟺ mapsto ↦ longmapsto ⟼ " +
    "hookrightarrow ↪ twoheadrightarrow ↠ rightsquigarrow ⇝ uparrow ↑ downarrow ↓ rightharpoonup ⇀ nearrow ↗ searrow ↘ " +
    "therefore ∴ because ∵ forall ∀ exists ∃ " +
    "sum ∑ prod ∏ coprod ∐ int ∫ iint ∬ iiint ∭ oint ∮ oiint ∯ oiiint ∰ bigcup ⋃ bigcap ⋂ bigsqcup ⨆ bigvee ⋁ bigwedge ⋀ bigodot ⨀ bigotimes ⨂ bigoplus ⨁ " +
    "infty ∞ partial ∂ nabla ∇ hbar ℏ ell ℓ Re ℜ Im ℑ aleph ℵ wp ℘ emptyset ∅ varnothing ∅ neg ¬ lnot ¬ angle ∠ top ⊤ bot ⊥ " +
    "dots … ldots … cdots ⋯ dotsc … dotsb ⋯ prime ′ dagger † ddagger ‡ square □ Box □ blacksquare ■ degree ° checkmark ✓ " +
    "langle ⟨ rangle ⟩ lfloor ⌊ rfloor ⌋ lceil ⌈ rceil ⌉ lbrace { rbrace } lbrack [ rbrack ] vert | lvert | rvert | Vert ‖ lVert ‖ rVert ‖ " +
    "imath ı jmath ȷ S § P ¶ pounds £ AA Å complement ∁ surd √ sharp ♯ flat ♭ natural ♮ backslash \\ colon : " +
    "R ℝ N ℕ Z ℤ Q ℚ C ℂ Reals ℝ reals ℝ natnums ℕ cnums ℂ Complex ℂ vdots … ddots … " +
    "{ { } } | ‖ % % & & # # $ $ _ _"
  )
    .split(" ")
    .reduce<Array<[string, string]>>((out, w, i, a) => {
      if (i % 2 === 0) out.push([w, a[i + 1] ?? ""]);
      return out;
    }, []),
);
/** Commands that set size, spacing or style only. */
const IGNORED = new Set(
  (
    "displaystyle textstyle scriptstyle scriptscriptstyle limits nolimits middle big Big bigg Bigg bigl bigr Bigl Bigr " +
    "biggl biggr Biggl Biggr bigm Bigm biggm Biggm ! / - @ rm bf it sf tt cal mathstrut strut nonumber notag small normalsize " +
    "relax mathopen mathclose mathord mathbin mathrel mathpunct mathinner hfill noindent centering allowbreak nobreak"
  ).split(" "),
);
const SPACES = new Set([
  ",",
  ":",
  ">",
  ";",
  " ",
  "quad",
  "qquad",
  "enspace",
  "thinspace",
  "medspace",
  "thickspace",
  "~",
]);
/** Commands whose argument is set in another face, by the face when it says something. */
const FACES: Record<string, string> = {
  mathbb: "double-struck",
  Bbb: "double-struck",
  mathds: "double-struck",
  mathcal: "script",
  mathscr: "script",
  mathfrak: "fraktur",
  mathbf: "bold",
  mathit: "italic",
  mathsf: "",
  mathtt: "",
  boldsymbol: "bold",
  bm: "bold",
  pmb: "bold",
  mathnormal: "",
  boxed: "",
  ensuremath: "",
  mathbin: "",
  mathrel: "",
  mathord: "",
  smash: "",
  tightmath: "",
};
const TEXTS =
  /^(text|textrm|textit|textbf|textsf|texttt|textnormal|textup|mbox|hbox|mathrm|operatorname|rm)$/;
const TEX_ACCENTS: Record<string, string> = {
  hat: "^",
  widehat: "^",
  tilde: "~",
  widetilde: "~",
  bar: "¯",
  overline: "¯",
  vec: "→",
  overrightarrow: "→",
  dot: "˙",
  ddot: "¨",
  check: "ˇ",
  breve: "˘",
  acute: "´",
  grave: "`",
  underline: "_",
};
/** Matrices, by the brackets they bring; the others stand in brackets of the formula's own. */
const MATRICES: Record<string, string> = {
  pmatrix: "()",
  bmatrix: "[]",
  Bmatrix: "{}",
  vmatrix: "||",
  Vmatrix: "‖‖",
  matrix: "",
  smallmatrix: "",
};
/** Arrows that stretch under what is set over them. */
const LONG_ARROWS: Record<string, string> = {
  xrightarrow: "→",
  xleftarrow: "←",
  xleftrightarrow: "↔",
  xRightarrow: "⇒",
  xLeftarrow: "⇐",
  xLeftrightarrow: "⇔",
  xmapsto: "↦",
  xhookrightarrow: "↪",
};
const LINES =
  /^(align|aligned|alignat|alignedat|split|gather|gathered|eqnarray|equation|multline|displaymath|math|array)\*?$/;

class Tex {
  private i = 0;
  private toks: string[];
  constructor(s: string) {
    this.toks =
      s
        .replace(/(^|[^\\])%[^\n]*\n/g, "$1")
        .match(/\\[A-Za-z]+\*?|\\[\s\S]|\d+(?:[.,]\d+)*|\s+|[\s\S]/gu) ?? [];
  }
  /** The whole formula. */
  all(): Item {
    const n = this.rows((t) => t === undefined);
    return n;
  }
  private peek(): string | undefined {
    return this.toks[this.i];
  }
  private skip(): void {
    while (/^\s+$/.test(this.peek() ?? "")) this.i++;
  }
  /** Lines up to `end`: cells and lines apart by "&" and "\\". */
  private rows(
    end: (t: string | undefined) => boolean,
    grid: "never" | "array" | "always" = "never",
  ): Item {
    const out: Item[] = [];
    const table: Item[][] = [];
    // An array is a table unless its relations have a column of their own.
    let tabular = grid === "always";
    let cells: Item[][] = [[]];
    // "a & = & b": the relation has a column of its own.
    const three = () => {
      const c = solid(row(cells[1] ?? []));
      return (
        cells.length === 3 && (!c.length || (c.length === 1 && kindOf(c[0] as Item) === "rel"))
      );
    };
    for (;;) {
      const t = this.peek();
      const stop = end(t);
      if (stop || t === "\\\\" || t === "\\cr") {
        // A line's second cell goes on from its first; an array of more columns is a table.
        if (cells.some((c) => c.length)) {
          if (grid === "array" && !three()) tabular = true;
          table.push(cells.map(row));
        }
        // (In an aligned display every second one begins another formula of the line.)
        const apart = (c: Item[], n: number) =>
          n >= 2 && n % 2 === 0 && !three() && solid(row(c)).length ? [APART, ...c] : c;
        out.push(row(cells.flatMap(apart)));
        if (stop) break;
        cells = [[]];
        this.i++;
        this.skip();
        if (this.peek() === "[") while (this.i < this.toks.length && this.toks[this.i++] !== "]");
        continue;
      }
      if (t === "&") {
        this.i++;
        cells.push([]);
        continue;
      }
      this.next(cells[cells.length - 1] as Item[]);
    }
    return tabular ? { k: "grid", c: table } : lines(out);
  }
  /** One argument: a braced group, a command or a sign. */
  private arg(): Item {
    this.skip();
    const t = this.peek();
    if (t === undefined || t === "}") return refuse("a missing argument");
    if (t === "{") return this.group();
    if (/^\d/.test(t) && t.length > 1) {
      // A bare argument is one digit: "\frac12".
      this.toks.splice(this.i, 1, ...t);
    }
    const out: Item[] = [];
    this.next(out);
    return row(out);
  }
  private group(): Item {
    this.i++;
    const out: Item[] = [];
    while (this.peek() !== "}") {
      if (this.peek() === undefined) return refuse("an open brace");
      if (this.peek() === "&" || this.peek() === "\\\\") return refuse("lines in a group");
      if (this.peek() === "\\over" || this.peek() === "\\choose") {
        const choose = this.peek() === "\\choose";
        this.i++;
        const d: Item[] = [];
        while (this.peek() !== "}") {
          if (this.peek() === undefined) return refuse("an open brace");
          this.next(d);
        }
        this.i++;
        return { k: "frac", n: row(out), d: row(d), ...(choose ? { choose } : {}) };
      }
      this.next(out);
    }
    this.i++;
    return row(out);
  }
  /** An argument in square brackets, which may be left out. */
  private option(): Item | undefined {
    this.skip();
    if (this.peek() !== "[") return undefined;
    this.i++;
    const n: Item[] = [];
    while (this.peek() !== "]") {
      if (this.peek() === undefined) refuse("an open bracket");
      this.next(n);
    }
    this.i++;
    return row(n);
  }
  /** The words of a text argument, as written. */
  private words(): string {
    this.skip();
    if (this.peek() !== "{") return this.toks[this.i++] ?? "";
    let depth = 0;
    let s = "";
    do {
      const t = this.toks[this.i++];
      if (t === undefined) return refuse("an open brace");
      if (t === "{") depth++;
      else if (t === "}") depth--;
      else if (SPACES.has(t.slice(1)) && t[0] === "\\") s += " ";
      else if (t[0] === "\\" && SYMBOLS[t.slice(1)] && t.length === 2) s += SYMBOLS[t.slice(1)];
      else if (t === "\\!") s += "";
      else if (t[0] === "\\" || t === "$") return refuse("a formula in words");
      else s += t === "~" ? " " : t;
    } while (depth > 0);
    return s;
  }
  private next(out: Item[]): void {
    const t = this.toks[this.i++] as string;
    if (/^\s/.test(t)) return;
    if (t === "{") {
      this.i--;
      out.push(this.group());
    } else if (t === "}") refuse("a loose brace");
    else if (t === "^" || t === "_") this.script(t, out);
    else if (t === "'" || t === "’" || t === "‘") this.script("'", out);
    else if (t === "~") out.push({ k: "space" });
    else if (t[0] === "\\") this.command(t.slice(1), out);
    else if (/^\d/.test(t)) out.push({ k: "atom", t });
    else if (/^\p{L}/u.test(t)) out.push({ k: "atom", t });
    else if (t === ".") out.push({ k: "atom", t });
    else if (t === ":") out.push({ k: "op", t, as: "rel" });
    else if (/^["`$#“”]$/.test(t)) refuse("a sign that is not mathematics");
    else out.push(operator(t));
  }
  private script(t: string, out: Item[]): void {
    let b: Item = out.pop() ?? row([]);
    while (b.k === "space" && out.length) b = out.pop() as Item;
    // A second script on the same base ("x_i^2") joins the first.
    const s: { k: "script"; b: Item; sub?: Item; sup?: Item } =
      b.k === "script" && !(t === "_" ? b.sub : b.sup && t === "^" && !primes(b.sup))
        ? b
        : { k: "script", b };
    if (t === "_") s.sub = this.arg();
    else {
      const prime: Item = { k: "op", t: "′", as: "post" };
      const n = t === "'" ? prime : this.arg();
      s.sup = s.sup ? row([s.sup, n]) : n;
    }
    out.push(s);
  }
  private command(c: string, out: Item[]): void {
    if (c === "sb" || c === "sp") {
      this.script(c === "sb" ? "_" : "^", out);
      return;
    }
    const symbol = SYMBOLS[c];
    if (symbol !== undefined) {
      if (c === "mid") out.push({ k: "op", t: "|", as: "rel" });
      else if (c === "ast" || c === "star" || c === "dagger" || c === "prime" || c === "circ")
        out.push(c === "prime" ? { k: "op", t: "′", as: "post" } : operator(symbol));
      else if (c === "parallel") out.push({ k: "op", t: "∥", as: "rel" });
      else if (c === "colon") out.push({ k: "op", t: ":", as: "punct" });
      else out.push(/^\p{L}$/u.test(symbol) ? { k: "atom", t: symbol } : operator(symbol));
      return;
    }
    if (c === "left" || c === "right") {
      this.skip();
      if (this.peek() === ".") this.i++;
      return;
    }
    if (IGNORED.has(c)) return;
    if (SPACES.has(c) || /^\s$/.test(c)) {
      out.push({ k: "space" });
      return;
    }
    if (FUNCTIONS.has(c)) {
      out.push({ k: "op", t: c, as: "fn" });
      return;
    }
    if (/^[dtc]?frac$/.test(c)) {
      out.push({ k: "frac", n: this.arg(), d: this.arg() });
      return;
    }
    if (/^[dt]?binom$/.test(c)) {
      out.push({ k: "frac", n: this.arg(), d: this.arg(), choose: true });
      return;
    }
    if (c === "sqrt") {
      const index = this.option();
      out.push({ k: "root", c: this.arg(), ...(index ? { i: index } : {}) });
      return;
    }
    if (TEXTS.test(c.replace(/\*$/, ""))) {
      const s = this.words();
      const w = s.trim();
      if (!w) {
        if (s) out.push({ k: "space" });
      } else if (/^(math|oper)/.test(c)) out.push(name(w.replace(/\s+/g, "")));
      else if (JOINING.test(w)) out.push({ k: "atom", t: w, word: true });
      else if (c === "textit" && /^[A-Za-z]{2,}$/.test(s))
        out.push({ k: "atom", t: alphabet(w, "italic") });
      else if (/^[\p{L}\p{N}_-]+$/u.test(s)) out.push(name(w));
      else out.push({ k: "atom", t: w.replace(/\s+/g, " "), word: true });
      return;
    }
    const face = FACES[c];
    if (face !== undefined) {
      const n = this.arg();
      const restyle = (x: Item): Item =>
        x.k === "atom"
          ? { ...x, t: alphabet(x.t, face) }
          : x.k === "row"
            ? row(x.c.map(restyle))
            : x;
      out.push(restyle(n));
      return;
    }
    const mark = TEX_ACCENTS[c];
    if (mark) {
      out.push(accent(this.arg(), mark));
      return;
    }
    if (c === "stackrel" || c === "overset" || c === "underset") {
      const label = this.arg();
      const under = c === "underset";
      out.push(stacked(this.arg(), under ? undefined : label, under ? label : undefined));
      return;
    }
    const arrow = LONG_ARROWS[c];
    if (arrow) {
      const under = this.option();
      const over = this.arg();
      const some = (n: Item | undefined) => (n && solid(n).length ? n : undefined);
      out.push(stacked(operator(arrow), some(over), some(under)));
      return;
    }
    if (c === "underbrace" || c === "overbrace") {
      const n = this.arg();
      this.skip();
      const label = this.peek() === (c === "underbrace" ? "_" : "^");
      if (label) this.i++;
      out.push(braced(n, label ? this.arg() : undefined));
      return;
    }
    if (c === "not") {
      const n: Item[] = [];
      this.next(n);
      const x = n[0];
      if (x?.k !== "op" || x.as !== "rel") refuse("not");
      out.push({ ...x, t: `${x.t}\u0338`.normalize("NFC") });
      return;
    }
    if (c === "mathop") {
      const n = solid(this.arg());
      const x = n[0];
      out.push(n.length === 1 && x?.k === "atom" ? { k: "op", t: x.t, as: "fn" } : row(n));
      return;
    }
    if (c === "bmod" || c === "pmod" || c === "mod") {
      if (c === "bmod") out.push({ k: "op", t: "mod", as: "rel" });
      else
        out.push({ k: "space" }, { k: "atom", t: `(mod`, word: true }, this.arg(), operator(")"));
      return;
    }
    if (c === "label" || c === "hspace" || c === "vspace" || c === "phantom" || c === "hphantom") {
      const s = this.words();
      if (/hspace/.test(c) && !s.startsWith("-")) out.push({ k: "space" });
      return;
    }
    if (c === "tag") {
      out.push({ k: "atom", t: `(${this.words()})`, word: true });
      return;
    }
    if (c === "begin") {
      const env = this.words();
      const fences = MATRICES[env];
      const cases = /^d?cases$/.test(env);
      if (fences === undefined && !cases && !LINES.test(env)) refuse(env);
      if (/^(align(ed)?at|array)/.test(env)) this.words();
      const grid = fences !== undefined || cases ? "always" : env === "array" ? "array" : "never";
      const inner = this.rows((t) => t === "\\end" || t === undefined, grid);
      this.i++;
      if (this.words() !== env) refuse("an open environment");
      if (cases) out.push(operator("{"), inner);
      else if (fences) out.push(operator(fences[0] ?? ""), inner, operator(fences[1] ?? ""));
      else out.push(inner);
      return;
    }
    refuse(`\\${c}`);
  }
}
const primes = (n: Item) => solid(n).every((x) => x.k === "op" && x.as === "post");

// ------------------------------------------------------------------ for the sanitiser

/** TeX without the marks round it: "\[ … \]", "\( … \)", "$$ … $$", "{\displaystyle …}". */
export function bareTex(s: string): string {
  let t = s.trim();
  for (let n = 0; n < 3; n++) {
    const inner =
      /^\\[[(]\s*([\s\S]*?)\s*\\[\])]$/.exec(t)?.[1] ??
      /^\$\$?\s*([\s\S]*?[^\\])\s*\$\$?$/.exec(t)?.[1] ??
      /^\{\\(?:displaystyle|textstyle)\s*([\s\S]*)\}$/.exec(t)?.[1];
    if (inner === undefined) break;
    t = inner.trim();
  }
  return t;
}

/** Holds a matrix, cases or a mark over several letters: a picture of it reads better. */
const setOut = (n: Item | undefined): boolean => {
  if (!n) return false;
  if (n.k === "grid" || n.k === "over") return true;
  if (n.k === "row" || n.k === "lines") return n.c.some(setOut);
  if (n.k === "frac") return setOut(n.n) || setOut(n.d);
  if (n.k === "root") return setOut(n.c) || setOut(n.i);
  return n.k === "script" && [n.b, n.sub, n.sup].some(setOut);
};

const line = (read: () => Item, pictured = false): string | undefined => {
  try {
    const n = read();
    if (pictured && setOut(n)) return undefined;
    if (!(n.k === "lines" ? n.c.length : solid(n).length)) return undefined;
    return (
      plainLetters(
        write(n)
          .replace(/ {2,}/g, " ")
          .replace(/ *\u2003 */g, "\u2003")
          .trim(),
      ) || undefined
    );
  } catch (e) {
    if (e instanceof Unsafe) return undefined;
    throw e;
  }
};

/**
 * A formula written in TeX as a line of text (HTML), or undefined when it has no safe one, or
 * when the page has a picture of it (`pictured`) that reads better.
 */
export function texLine(s: string, pictured = false): string | undefined {
  // A formula's number stands at the end of its line, wherever the TeX has it.
  const tex = bareTex(s).replace(
    /(\\tag\*?\s*\{[^{}]*\})((?:(?!\\\\|\\end\b)[\s\S])+)/g,
    (_, n: string, rest: string) => `${rest.trimEnd()} ${n}`,
  );
  return line(() => new Tex(tex).all(), pictured);
}

/** A MathML formula as a line of text (HTML), or undefined when it has no safe one. */
export function mathLine(el: Element): string | undefined {
  return line(() => mathml(el));
}

/** The TeX source a page keeps with a MathML formula: its description, annotation or data. */
export function texOf(el: Element): string | undefined {
  const alt = el.getAttribute("alttext");
  if (alt?.trim()) return alt;
  const note = Array.from(el.querySelectorAll("annotation")).find((a) =>
    /tex/i.test(a.getAttribute("encoding") ?? ""),
  );
  if (note && textOf(note).trim()) return textOf(note);
  try {
    // A wiki's own source of the formula, kept as data.
    const data = JSON.parse(el.getAttribute("data-mw") ?? "null") as {
      body?: { extsrc?: unknown };
    } | null;
    const src = data?.body?.extsrc;
    return typeof src === "string" && src.trim() ? src : undefined;
  } catch {
    return undefined;
  }
}

/** A picture's alt that is one TeX command: a sign of the formula it stands in. */
export const TEX_SIGN = /^\\[A-Za-z]+$/;

/** Marks a formula that shows its TeX, as its line would not tell two of its letters apart. */
export const KEEP_TEX = "data-h2e-keep-tex";
const SCRIPT_FACES = /\\(mathscr|mathcal|cal)\b\s*\{?\s*([A-Z])/g;

/**
 * TeX has two script faces and Unicode has one: where a page sets the same letter in both, for
 * two things, the formulas with the rarer face (\mathscr) show their TeX.
 */
function markScripts(doc: Document): void {
  const faces = { scr: new Set<string>(), cal: new Set<string>() };
  const found: Array<[Element, string]> = [];
  for (const el of all(doc, `math, [${TEX_MARK}]`)) {
    const tex = tag(el) === "math" ? texOf(el) : textOf(el);
    if (!tex) continue;
    for (const [, face, letter] of tex.matchAll(SCRIPT_FACES)) {
      if (!letter) continue;
      if (face === "mathscr") {
        faces.scr.add(letter);
        found.push([el, letter]);
      } else faces.cal.add(letter);
    }
  }
  for (const [el, letter] of found) if (faces.cal.has(letter)) el.setAttribute(KEEP_TEX, "1");
}

/**
 * Marks a formula written as TeX in the text (markFormulas): "display" for one the page sets on a
 * line of its own. Its text is the TeX as printed.
 */
export const TEX_MARK = "data-h2e-tex";

/** The page draws its TeX itself, by a script or in boxes named for one. */
const DRAWS =
  'script[src*="mathjax" i], script[src*="katex" i], script[type^="math/tex"], [class*="mathjax" i], [class*="katex" i], mjx-container';
const NOT_TEXT = new Set("code pre kbd samp textarea script style math svg".split(" "));
const DELIMITED = /\\\(([\s\S]+?)\\\)|\\\[([\s\S]+?)\\\]|\$\$((?:(?!\\[()])[^$])+?)\$\$/g;
const DELIMITED_ONE = new RegExp(
  `${DELIMITED.source}|(?<![\\w$\\\\])\\$((?!\\s)(?:[^$\\\\]|\\\\[\\s\\S])+?(?<!\\s))\\$(?![\\w$])`,
  "g",
);
/** Words and no command: what stands between two formulas, not one. */
const PROSE = /^[^\\]*\p{L}{2,}\s+\p{L}{2,}[^\\]*$/u;
/** A page's settings that read "$ … $" as a formula. */
const DOLLAR = /(?:inlineMath|delimiters)[\s\S]{0,200}?["']\$["']/;

/** Settings that read "$$ … $$" as a formula in the line. */
const DOUBLE_INLINE = /inlineMath["']?\s*[:=]\s*\[(?:\s*\[[^\]]*\]\s*,)*\s*\[\s*["']\$\$["']/;

/**
 * Formulas a script draws once the page is open (W-1817). A page saved after that holds each
 * twice, as signs placed one by one and as its MathML or TeX: the second is kept. A page saved
 * before holds the TeX between its marks ("\( … \)", "$$ … $$"): it is marked, so that the
 * clean-up reads it as one phrase and the sanitiser can write it as text. "$ … $" counts only
 * where the page's settings say so, and nothing does on a page that draws no TeX.
 */
export function markFormulas(doc: Document): void {
  if (doc.querySelector(DRAWS)) markTex(doc);
  markScripts(doc);
}
function markTex(doc: Document): void {
  const settings = all(doc, "script:not([src])").map((s) => s.textContent ?? "");
  const displays = settings.some((s) => DOUBLE_INLINE.test(s)) ? /^\\\[/ : /^(\\\[|\$\$)/;
  const marked = (tex: string) => {
    const span = doc.createElement("span");
    span.setAttribute(TEX_MARK, displays.test(tex) ? "display" : "1");
    span.textContent = tex;
    return span;
  };
  for (const box of all(doc, ".katex, mjx-container")) {
    const math = box.querySelector("math");
    if (!math) continue;
    if (box.closest(".katex-display") || box.getAttribute("display") === "true")
      math.setAttribute("display", "block");
    box.replaceWith(math);
  }
  for (const s of all(doc, 'script[type^="math/tex"]')) {
    const display = /mode\s*=\s*display/.test(s.getAttribute("type") ?? "");
    // The drawn copy, and the preview shown before it, stand just before the source.
    for (let p = s.previousElementSibling; p; p = s.previousElementSibling) {
      if (!/^MathJax/.test(p.getAttribute("class") ?? "")) break;
      p.remove();
    }
    const tex = textOf(s).trim();
    s.replaceWith(marked(display ? `\\[${tex}\\]` : `\\(${tex}\\)`));
  }
  const dollar = settings.some((s) => DOLLAR.test(s));
  const find = dollar ? DELIMITED_ONE : DELIMITED;
  const texts: Text[] = [];
  const walk = (n: Node) => {
    let next: ChildNode | null;
    for (let c = n.firstChild; c; c = next) {
      next = c.nextSibling;
      if (c.nodeType === TEXT) {
        // The parser may end a text at a character reference: "\\(x " and "< 1\\)" are one.
        const before = texts[texts.length - 1];
        if (before && c.previousSibling === before) {
          before.textContent = `${before.textContent ?? ""}${c.textContent ?? ""}`;
          c.remove();
        } else if (/\\[([]|\$/.test(c.textContent ?? "")) texts.push(c as Text);
      } else if (isElement(c) && c.firstChild) {
        const t = tag(c);
        if (NOT_TEXT.has(t) || (t === "a" && c.hasAttribute("href"))) continue;
        if (!c.hasAttribute(TEX_MARK)) walk(c);
      }
    }
  };
  if (doc.body) walk(doc.body);
  for (const t of texts) {
    if (!t.parentNode) continue;
    let s = t.textContent ?? "";
    // A formula of several lines, which the page's editor set apart by line breaks.
    // (The text after one may open the next.)
    for (;;) {
      const opened = Math.max(
        s.lastIndexOf("\\["),
        s.split("$$").length % 2 ? -1 : s.lastIndexOf("$$"),
      );
      if (opened < 0 || s.slice(opened).includes("\\]")) break;
      const end = s.startsWith("$$", opened) ? "$$" : "\\]";
      const run: ChildNode[] = [];
      let more = "";
      for (let n = t.nextSibling; n; n = n.nextSibling) {
        if (n.nodeType !== TEXT && !(isElement(n) && tag(n) === "br")) break;
        run.push(n);
        more += n.nodeType === TEXT ? (n.textContent ?? "") : "\n";
        if (more.includes(end)) break;
      }
      if (!more.includes(end)) break;
      for (const n of run) n.remove();
      s += more;
    }
    const parts: Array<string | Element> = [];
    let at = 0;
    for (const m of s.matchAll(find)) {
      if (m[3] && PROSE.test(m[3])) continue;
      parts.push(s.slice(at, m.index), marked(m[0]));
      at = m.index + m[0].length;
    }
    if (!at) {
      if (s !== t.textContent) t.textContent = s;
      continue;
    }
    parts.push(s.slice(at));
    t.replaceWith(...parts.filter((p) => p !== ""));
  }
}
