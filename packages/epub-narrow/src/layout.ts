// Step 3 (code and long words) and step 4 (fixed widths and side-by-side layout).

import { type Screen, widthCssPx } from "./screen.ts";
import {
  ancestors,
  attr,
  childEls,
  classes,
  type El,
  findAll,
  local,
  setAttr,
  textOf,
} from "./xml.ts";

export interface CodeStats {
  /** Preformatted blocks given wrapping. */
  pre: number;
  /** Inline code runs. */
  code: number;
  /** Words longer than the line can hold whole (URLs, identifiers). */
  longWords: number;
}

export interface LayoutStats {
  /** Fixed widths removed (attributes and CSS declarations). */
  widths: number;
  /** Floats removed. */
  floats: number;
  /** Multi-column declarations removed. */
  columns: number;
  /** Side-by-side groups of figures stacked. */
  stacked: number;
}

export const newCodeStats = (): CodeStats => ({ pre: 0, code: 0, longWords: 0 });
export const newLayoutStats = (): LayoutStats => ({ widths: 0, floats: 0, columns: 0, stacked: 0 });

/** A word this share of the line or longer is a "long word" (it may not fit beside others). */
const LONG_WORD_SHARE = 0.75;

/** Step 3: counts what needs wrapping. The wrapping itself is CSS (see narrowCss). */
export function scanCode(body: El, chars: number, stats: CodeStats): boolean {
  let found = false;
  for (const e of findAll(body)) {
    const n = local(e);
    if (n === "pre") {
      stats.pre++;
      found = true;
    } else if (n === "code" && !ancestors(e).some((a) => local(a) === "pre")) {
      stats.code++;
      found = true;
    }
  }
  const limit = Math.max(12, Math.floor(chars * LONG_WORD_SHARE));
  const visit = (e: El) => {
    if (local(e) === "pre") return;
    for (const c of e.children) {
      if (c.kind === "el") visit(c);
      else if (c.kind === "text")
        for (const w of textOf(c).split(/[\s]+/))
          if ([...w].length > limit) {
            stats.longWords++;
            found = true;
          }
    }
  };
  visit(body);
  return found;
}

// ---------------------------------------------------------------------------------------------
// Step 4

const PX_PER: Record<string, number> = {
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
  em: 16,
  rem: 16,
  ex: 8,
  ch: 8,
};

/** A length in CSS px, `pct` for a percentage, undefined for anything else (auto, calc…). */
export function lengthPx(v: string): number | { pct: number } | undefined {
  const m = v
    .trim()
    .match(/^(-?[0-9.]+)\s*(px|pt|pc|in|cm|mm|q|em|rem|ex|ch|%)?\s*(!important)?$/i);
  if (!m) return undefined;
  const n = Number.parseFloat(m[1] as string);
  const unit = (m[2] ?? "px").toLowerCase();
  if (unit === "%") return { pct: n };
  if (!m[2] && n !== 0) return n; // bare numbers in attributes are px
  return n * (PX_PER[unit] ?? 1);
}

const FIGURE_NAMES =
  /(^|[^a-z-])(figure|img|image|picture|svg|table|aside|photo|fig|gallery|sidebar|thumb)/i;

export interface DeclContext {
  screen: Screen;
  /** The element (for a style attribute) or the selector (for a stylesheet rule). */
  figureLike: boolean;
  /** An image keeps its width: the reader caps it at the screen (max-width: 100%), and an
   * equation sized in em must keep scaling with the text. */
  image?: boolean;
}

/** Rewrites one declaration block; returns the new text (undefined: unchanged). */
export function narrowDecls(
  decls: string,
  ctx: DeclContext,
  stats: LayoutStats,
): string | undefined {
  const parts = splitDecls(decls);
  const prop = (p: string) => p.slice(0, p.indexOf(":")).trim().toLowerCase();
  const value = (p: string) => p.slice(p.indexOf(":") + 1).trim();
  const screenPx = widthCssPx(ctx.screen);
  const width = parts.find((p) => prop(p) === "width");
  const w = width ? lengthPx(value(width)) : undefined;
  const narrowBox = typeof w === "number" ? w <= screenPx * 0.4 : w ? w.pct <= 40 : false;
  const hasFloat = parts.some((p) => prop(p) === "float" && /^(left|right)/i.test(value(p)));
  const inlineBlock = parts.some(
    (p) => prop(p) === "display" && /^inline-(block|flex|table)/i.test(value(p)),
  );
  const sideBySide =
    ctx.figureLike && (hasFloat || inlineBlock) && typeof w === "object" && w.pct < 70;
  let changed = false;
  const out = parts.filter((p) => {
    const k = prop(p);
    const v = value(p);
    if ((k === "width" || k === "min-width") && !ctx.image) {
      const len = lengthPx(v);
      if (typeof len === "number" && len > screenPx) {
        stats.widths++;
        changed = true;
        return false;
      }
      if (sideBySide && k === "width") {
        stats.stacked++;
        changed = true;
        return false;
      }
    }
    if (k === "float" && /^(left|right)/i.test(v) && ctx.figureLike && !narrowBox) {
      stats.floats++;
      changed = true;
      return false;
    }
    if (k === "display" && ctx.figureLike && /^inline-(block|flex|table)/i.test(v) && !narrowBox) {
      changed = true;
      return false;
    }
    if (/^(column-count|columns|column-width)$/.test(k) && !/^(auto|1)\b/i.test(v)) {
      stats.columns++;
      changed = true;
      return false;
    }
    return true;
  });
  return changed ? out.join(";") : undefined;
}

/** Splits on semicolons outside quotes and brackets. */
function splitDecls(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let quote = "";
  let cur = "";
  for (const ch of s) {
    if (quote) {
      if (ch === quote) quote = "";
    } else if (ch === '"' || ch === "'") quote = ch;
    else if (ch === "(") depth++;
    else if (ch === ")") depth--;
    else if (ch === ";" && depth <= 0) {
      if (cur.trim()) out.push(cur);
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur);
  return out.filter((p) => p.includes(":"));
}

/** Step 4 over a stylesheet's rules. */
export function narrowStylesheet(
  css: string,
  screen: Screen,
  stats: LayoutStats,
): string | undefined {
  let changed = false;
  // Comments out of the way first, so braces in them cannot confuse the rule scan.
  const comments: string[] = [];
  const masked = css.replace(/\/\*[\s\S]*?\*\//g, (m) => {
    comments.push(m);
    return `/*${comments.length - 1}*/`;
  });
  const out = masked.replace(/([^{}]*)\{([^{}]*)\}/g, (all, selector: string, decls: string) => {
    if (selector.trim().startsWith("@")) return all;
    const sel = selector.replace(/\/\*\d+\*\//g, "");
    const next = narrowDecls(decls, { screen, figureLike: FIGURE_NAMES.test(sel) }, stats);
    if (next === undefined) return all;
    changed = true;
    return `${selector}{${next}}`;
  });
  return changed
    ? out.replace(/\/\*(\d+)\*\//g, (_, i: string) => comments[Number(i)] ?? "")
    : undefined;
}

const WIDTH_ATTR = new Set([
  "table",
  "td",
  "th",
  "col",
  "colgroup",
  "tr",
  "div",
  "pre",
  "figure",
  "section",
  "iframe",
  "hr",
]);

const isFigureEl = (e: El) =>
  ["figure", "img", "picture", "svg", "table", "aside", "video"].includes(local(e)) ||
  classes(e).some((c) => FIGURE_NAMES.test(c));

/** Step 4 over a document's attributes and style attributes. */
export function narrowLayout(body: El, screen: Screen, stats: LayoutStats): boolean {
  let changed = false;
  const screenPx = widthCssPx(screen);
  for (const e of findAll(body)) {
    const name = local(e);
    if (WIDTH_ATTR.has(name)) {
      const w = attr(e, "width");
      const len = w === undefined ? undefined : lengthPx(w);
      if (w !== undefined && !(typeof len === "object" && len.pct >= 100)) {
        setAttr(e, "width", undefined);
        stats.widths++;
        changed = true;
      }
      if (name === "table" && attr(e, "height") !== undefined) {
        setAttr(e, "height", undefined);
        changed = true;
      }
    }
    if (name === "img") {
      const len = lengthPx(attr(e, "width") ?? "");
      if (typeof len === "number" && len > screenPx) {
        setAttr(e, "width", undefined);
        setAttr(e, "height", undefined);
        stats.widths++;
        changed = true;
      }
    }
    const style = attr(e, "style");
    if (style) {
      const next = narrowDecls(
        style,
        { screen, figureLike: isFigureEl(e), image: name === "img" },
        stats,
      );
      if (next !== undefined) {
        setAttr(e, "style", next.trim() || undefined);
        changed = true;
      }
    }
    // A flex or grid row of two or more figures stacks.
    if (style && /display\s*:\s*(flex|inline-flex|grid)/i.test(style)) {
      const figs = childEls(e).filter(
        (c) =>
          local(c) === "figure" ||
          local(c) === "img" ||
          findAll(c, (x) => local(x) === "img").length,
      );
      if (figs.length >= 2 && !/flex-direction\s*:\s*column/i.test(style)) {
        const kept = (attr(e, "style") ?? "")
          .split(";")
          .filter(
            (d) =>
              d.trim() &&
              !/^\s*(display|flex-wrap|flex-flow|grid-template[-a-z]*|gap|column-gap)\s*:/i.test(d),
          )
          .join(";");
        setAttr(e, "style", kept || undefined);
        stats.stacked++;
        changed = true;
      }
    }
  }
  return changed;
}
