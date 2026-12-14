// Charts and maps drawn as SVG: kept as pictures. An SVG in the page (`<svg role="img">`, one in
// a figure, or a large drawing) is cleaned and given the page's styles for its shapes and text;
// an SVG picture file is cleaned the same way. Pictures an SVG holds (a map's base image) are
// fetched and put inside it as data URLs, so the SVG is whole on its own. The cleaned SVG is
// then drawn as a PNG for the book (src/images/rasterize.ts), as readers draw SVG unevenly or
// not at all; it is stored as an SVG file only when no renderer is at hand. A chart drawn with
// positioned boxes (`role="img"` on a div) cannot be kept as a picture: its description takes
// its place, so its axis labels and dots do not come out as a run of loose numbers.

import { all, isElement, TEXT, tag, textOf } from "./dom.ts";

const SVG_NS = "http://www.w3.org/2000/svg";
const XLINK_NS = "http://www.w3.org/1999/xlink";

/** Marks an `<img>` made here from an SVG in the page (its src is a data URL). */
export const SVG_MARK = "data-h2e-svg";

/** Element names as SVG writes them (an HTML parser may give them lowercased). */
const ELEMENT_CASE = new Map(
  [
    "svg",
    "g",
    "defs",
    "symbol",
    "use",
    "title",
    "desc",
    "path",
    "rect",
    "circle",
    "ellipse",
    "line",
    "polyline",
    "polygon",
    "text",
    "tspan",
    "textPath",
    "image",
    "linearGradient",
    "radialGradient",
    "stop",
    "clipPath",
    "mask",
    "pattern",
    "marker",
    "style",
    "filter",
    "feBlend",
    "feColorMatrix",
    "feComponentTransfer",
    "feComposite",
    "feConvolveMatrix",
    "feDiffuseLighting",
    "feDisplacementMap",
    "feDistantLight",
    "feDropShadow",
    "feFlood",
    "feFuncA",
    "feFuncB",
    "feFuncG",
    "feFuncR",
    "feGaussianBlur",
    "feImage",
    "feMerge",
    "feMergeNode",
    "feMorphology",
    "feOffset",
    "fePointLight",
    "feSpecularLighting",
    "feSpotLight",
    "feTile",
    "feTurbulence",
  ].map((n) => [n.toLowerCase(), n]),
);

/** Elements whose content is left out with them (scripts, HTML inside, animation, links' targets). */
const DROPPED = new Set([
  "script",
  "foreignobject",
  "animate",
  "animatemotion",
  "animatetransform",
  "animatecolor",
  "set",
  "metadata",
  "iframe",
  "video",
  "audio",
  "canvas",
]);

/** Attribute names as SVG writes them. */
const ATTRIBUTE_CASE = new Map(
  [
    "viewBox",
    "preserveAspectRatio",
    "gradientUnits",
    "gradientTransform",
    "patternUnits",
    "patternContentUnits",
    "patternTransform",
    "clipPathUnits",
    "maskUnits",
    "maskContentUnits",
    "markerWidth",
    "markerHeight",
    "markerUnits",
    "refX",
    "refY",
    "textLength",
    "lengthAdjust",
    "startOffset",
    "spreadMethod",
    "stdDeviation",
    "baseFrequency",
    "numOctaves",
    "kernelMatrix",
    "kernelUnitLength",
    "tableValues",
    "pathLength",
    "primitiveUnits",
    "filterUnits",
    "xChannelSelector",
    "yChannelSelector",
    "surfaceScale",
    "specularConstant",
    "specularExponent",
    "diffuseConstant",
    "limitingConeAngle",
    "pointsAtX",
    "pointsAtY",
    "pointsAtZ",
    "edgeMode",
    "stitchTiles",
    "targetX",
    "targetY",
  ].map((n) => [n.toLowerCase(), n]),
);

/** Drawing elements: an SVG with none of these (outside its definitions) shows nothing. */
const SHAPES = new Set([
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "image",
  "use",
]);

/** Styles the page's CSS can give an SVG's shapes and text (copied as attributes). */
const PAINT = [
  "fill",
  "fill-opacity",
  "fill-rule",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "opacity",
  "font-family",
  "font-size",
  "font-weight",
  "font-style",
  "text-anchor",
  "dominant-baseline",
  "letter-spacing",
  "stop-color",
  "stop-opacity",
  "visibility",
];

const localName = (el: Element): string => (el.localName || el.tagName).toLowerCase();

/** The SVG's size in user units: width/height in pixels, or its viewBox's. */
export function svgSize(svg: Element): { w?: number; h?: number } {
  const px = (v: string | null) => {
    const m = /^\s*([\d.]+)\s*(px)?\s*$/.exec(v ?? "");
    return m ? Number(m[1]) : undefined;
  };
  let w = px(svg.getAttribute("width"));
  let h = px(svg.getAttribute("height"));
  const vb = (svg.getAttribute("viewBox") ?? svg.getAttribute("viewbox") ?? "")
    .trim()
    .split(/[\s,]+/)
    .map(Number);
  if (vb.length === 4 && vb.every(Number.isFinite) && (vb[2] ?? 0) > 0 && (vb[3] ?? 0) > 0) {
    const [, , vw = 0, vh = 0] = vb;
    if (w === undefined && h === undefined) {
      w = vw;
      h = vh;
    } else if (w === undefined && h) w = (h * vw) / vh;
    else if (h === undefined && w) h = (w * vh) / vw;
  }
  return { w, h };
}

/** Drawing elements outside definitions (defs, symbols, clip paths, masks, patterns, markers). */
function shapeCount(svg: Element): number {
  let n = 0;
  for (const el of all(svg, "*")) {
    if (!SHAPES.has(localName(el))) continue;
    let inDefs = false;
    for (let p = el.parentElement; p && p !== svg; p = p.parentElement) {
      if (/^(defs|symbol|clippath|mask|pattern|marker)$/.test(localName(p))) {
        inDefs = true;
        break;
      }
    }
    if (!inDefs) n++;
  }
  return n;
}

// --- The page's CSS, for the shapes of an SVG in it -------------------------------------------

interface Rule {
  selector: string;
  decls: Map<string, string>;
  order: number;
  spec: number;
}

/** Rules of the page's `<style>` elements (not in media queries) that set paint or variables. */
function pageRules(doc: Document): Rule[] {
  const rules: Rule[] = [];
  let order = 0;
  for (const style of all(doc, "style")) {
    const css = (style.textContent ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
    // Top-level rules only: blocks inside an at-rule (media queries, supports) are skipped.
    let depth = 0;
    let start = 0;
    let atBlock = false;
    for (let i = 0; i < css.length; i++) {
      const c = css[i];
      if (c === "{") {
        if (depth === 0) {
          const head = css.slice(start, i).trim();
          atBlock = head.startsWith("@");
          if (!atBlock) {
            const end = css.indexOf("}", i);
            if (end < 0) break;
            const body = css.slice(i + 1, end);
            const decls = declarations(body);
            if ([...decls.keys()].some((k) => k.startsWith("--") || PAINT.includes(k)))
              for (const sel of splitSelectors(head))
                rules.push({ selector: sel, decls, order: order++, spec: specificity(sel) });
            i = end;
            start = end + 1;
            continue;
          }
        }
        depth++;
      } else if (c === "}") {
        depth = Math.max(0, depth - 1);
        if (depth === 0) start = i + 1;
      } else if (c === ";" && depth === 0) start = i + 1;
    }
  }
  return rules;
}

function declarations(body: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of body.split(";")) {
    const k = part.indexOf(":");
    if (k < 0) continue;
    const name = part.slice(0, k).trim().toLowerCase();
    const value = part
      .slice(k + 1)
      .replace(/!important/i, "")
      .trim();
    if (name && value) out.set(name.startsWith("--") ? part.slice(0, k).trim() : name, value);
  }
  return out;
}

function splitSelectors(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const c of s) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (c === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
    } else cur += c;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function specificity(sel: string): number {
  const ids = (sel.match(/#[\w-]+/g) ?? []).length;
  const classes = (sel.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
  const tags = (sel.replace(/\[[^\]]*\]|\([^)]*\)/g, "").match(/(^|[\s>+~])[a-z][\w-]*/gi) ?? [])
    .length;
  return ids * 10000 + classes * 100 + tags;
}

function matches(el: Element, selector: string): boolean {
  try {
    return el.matches(selector);
  } catch {
    return false; // a selector this DOM does not understand
  }
}

/** Inline style declarations of an element. */
function inlineStyle(el: Element): Map<string, string> {
  return declarations(el.getAttribute("style") ?? "");
}

class PageStyles {
  private rules: Rule[];
  private cache = new Map<Element, Map<string, string>>();
  constructor(doc: Document) {
    this.rules = pageRules(doc);
  }

  get empty(): boolean {
    return this.rules.length === 0;
  }

  /** The declarations the page's rules give an element, by cascade order, then its own style. */
  of(el: Element): Map<string, string> {
    const known = this.cache.get(el);
    if (known) return known;
    const hit = this.rules
      .filter((r) => matches(el, r.selector))
      .sort((a, b) => a.spec - b.spec || a.order - b.order);
    const out = new Map<string, string>();
    for (const r of hit) for (const [k, v] of r.decls) out.set(k, v);
    for (const [k, v] of inlineStyle(el)) out.set(k, v);
    this.cache.set(el, out);
    return out;
  }

  /** A custom property's value, inherited from the nearest element that sets it. */
  variable(el: Element, name: string): string | undefined {
    for (let p: Element | null = el; p; p = p.parentElement) {
      const v = this.of(p).get(name);
      if (v !== undefined) return v;
    }
    return undefined;
  }

  /** `var(--x, fallback)` resolved; undefined when it cannot be. */
  resolve(el: Element, value: string, depth = 0): string | undefined {
    if (depth > 8) return undefined;
    if (!value.includes("var(")) return value;
    const m = /var\(\s*(--[\w-]+)\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/.exec(value);
    if (!m) return undefined;
    const v = this.variable(el, m[1] ?? "") ?? m[2]?.trim();
    if (v === undefined) return undefined;
    return this.resolve(el, value.replace(m[0], v), depth + 1);
  }
}

/** A value an e-reader's SVG renderer reads: no CSS functions but colours and references. */
function plainValue(v: string): boolean {
  const fns = v.match(/[a-z-]+\(/gi) ?? [];
  return fns.every((f) => /^(rgba?|hsla?|url)\($/i.test(f));
}

/**
 * Copies the page's CSS for an SVG's elements into attributes, as a standalone SVG file has no
 * stylesheet. A text halo (`paint-order: stroke` with a stroke) is left out: renderers without
 * paint order draw the halo over the letters.
 */
function applyPageStyles(svg: Element, styles: PageStyles): void {
  for (const el of [svg, ...all(svg, "*")]) {
    const decl = styles.of(el);
    if (!decl.size) continue;
    const halo = /^\s*stroke/.test(decl.get("paint-order") ?? "");
    if (decl.get("display")?.trim() === "none") {
      el.setAttribute("data-h2e-gone", "1");
      continue;
    }
    for (const k of PAINT) {
      const raw = decl.get(k);
      if (raw === undefined) continue;
      if (halo && k.startsWith("stroke")) continue;
      const v = styles.resolve(el, raw);
      if (v === undefined || !plainValue(v) || /^(inherit|initial|unset|revert)$/.test(v)) continue;
      el.setAttribute(k, v);
    }
    if (halo) {
      el.removeAttribute("stroke");
      el.removeAttribute("stroke-width");
    }
    // currentColor takes the colour the element would have on the page.
    for (const k of ["fill", "stroke"]) {
      if (!/currentcolor/i.test(el.getAttribute(k) ?? "")) continue;
      let color: string | undefined;
      for (let p: Element | null = el; p && !color; p = p.parentElement) {
        const c = styles.of(p).get("color");
        if (c) color = styles.resolve(p, c);
      }
      if (color && plainValue(color)) el.setAttribute(k, color);
    }
    el.removeAttribute("style");
  }
}

/**
 * Attributes that name a CSS variable (`fill="var(--base, #fff)"`, as chart libraries write
 * them) take the page's value for it, else their fallback; an SVG file's renderer reads no
 * variables, and an unread fill is black.
 */
function resolveAttributeVariables(svg: Element, styles: PageStyles): void {
  for (const el of [svg, ...all(svg, "*")]) {
    for (const name of el.getAttributeNames()) {
      const value = el.getAttribute(name) ?? "";
      if (!value.includes("var(")) continue;
      const v = styles.resolve(el, value);
      if (v !== undefined && plainValue(v)) el.setAttribute(name, v.trim());
      else el.removeAttribute(name);
    }
  }
}

/** `var(--x, fallback)` replaced by its fallback; undefined when one has none. */
function variableFallback(value: string): string | undefined {
  let v = value;
  for (let i = 0; i < 8 && v.includes("var("); i++) {
    const m = /var\(\s*--[\w-]+\s*(?:,\s*([^()]*(?:\([^()]*\)[^()]*)*))?\)/.exec(v);
    if (!m || m[1] === undefined) return undefined;
    v = v.replace(m[0], m[1].trim());
  }
  return v.includes("var(") ? undefined : v;
}

// --- Cleaning and writing an SVG ---------------------------------------------------------------

const escapeXml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export interface SvgWriteOptions {
  /** Resolves a picture's address (an `<image>`'s href) against the page. */
  resolve?: (href: string) => string | undefined;
}

/**
 * The SVG as a standalone XML document: SVG elements only (no scripts, HTML or animation), no
 * event handlers, page data or ARIA attributes, links only to its own parts or to pictures (an
 * http(s) picture is fetched and put inside later), names in SVG's case.
 */
export function writeSvg(svg: Element, opts: SvgWriteOptions = {}): string {
  const usesXlink = { v: false };
  const body = writeChildren(svg, opts, usesXlink);
  const attrs = writeAttributes(svg, opts, usesXlink, true);
  const size = svgSize(svg);
  let extra = "";
  if (!/ width="/.test(attrs) && size.w) extra += ` width="${round(size.w)}"`;
  if (!/ height="/.test(attrs) && size.h) extra += ` height="${round(size.h)}"`;
  return `<svg xmlns="${SVG_NS}"${usesXlink.v ? ` xmlns:xlink="${XLINK_NS}"` : ""}${attrs}${extra}>${body}</svg>`;
}

const round = (n: number) => String(Math.round(n * 100) / 100);

function writeChildren(el: Element, opts: SvgWriteOptions, xl: { v: boolean }): string {
  let out = "";
  for (const n of Array.from(el.childNodes)) {
    if (n.nodeType === TEXT) out += escapeXml(n.textContent ?? "");
    else if (isElement(n)) out += writeElement(n, opts, xl);
  }
  return out;
}

function writeElement(el: Element, opts: SvgWriteOptions, xl: { v: boolean }): string {
  const name = localName(el);
  if (el.hasAttribute("data-h2e-gone") || DROPPED.has(name)) return "";
  // A link's content is drawn without the link.
  if (name === "a" || name === "switch") return writeChildren(el, opts, xl);
  const svgName = ELEMENT_CASE.get(name);
  if (!svgName) return "";
  if (name === "style") {
    const css = (el.textContent ?? "").replace(/<!\[CDATA\[|\]\]>/g, "");
    return `<style>${escapeXml(css)}</style>`;
  }
  const attrs = writeAttributes(el, opts, xl, false);
  if (name === "image" && !/ xlink:href="/.test(attrs)) return "";
  const inner = writeChildren(el, opts, xl);
  return inner ? `<${svgName}${attrs}>${inner}</${svgName}>` : `<${svgName}${attrs}/>`;
}

function writeAttributes(
  el: Element,
  opts: SvgWriteOptions,
  xl: { v: boolean },
  root: boolean,
): string {
  let out = "";
  let href: string | undefined;
  for (const raw of el.getAttributeNames()) {
    const lower = raw.toLowerCase();
    let value = el.getAttribute(raw) ?? "";
    if (lower === "href" || lower === "xlink:href") {
      href ??= value.trim();
      continue;
    }
    // An HTML parse keeps `xmlns:xlink` and `xml:space` by their local names only.
    if (lower === "xlink") continue;
    if (lower === "space") {
      if (/^(preserve|default)$/.test(value)) out += ` xml:space="${value}"`;
      continue;
    }
    if (value.includes("var(") && lower !== "style") {
      const v = variableFallback(value);
      if (v === undefined || !plainValue(v)) continue;
      value = v;
    }
    if (
      lower.startsWith("on") ||
      lower.startsWith("data-") ||
      lower.startsWith("aria-") ||
      lower.startsWith("xmlns") ||
      lower.includes(":") ||
      /^(role|tabindex|focusable|class|id|style|version|baseprofile|x-|is)$/.test(lower) ||
      !/^[a-z][\w.-]*$/.test(lower)
    ) {
      if (lower === "xml:space") out += ` xml:space="${escapeXml(value)}"`;
      if (lower === "id" && !root) out += ` id="${escapeXml(value)}"`;
      if (lower === "class") out += ` class="${escapeXml(value)}"`;
      if (lower === "style") {
        const kept = [...declarations(value)].filter(
          ([k, v]) => !k.startsWith("--") && plainValue(v),
        );
        if (kept.length)
          out += ` style="${escapeXml(kept.map(([k, v]) => `${k}:${v}`).join(";"))}"`;
      }
      continue;
    }
    if (root && (lower === "width" || lower === "height") && !/^\s*[\d.]+\s*(px)?\s*$/.test(value))
      continue;
    if (/url\(\s*['"]?(?!#)/i.test(value)) continue; // outside references
    const name = ATTRIBUTE_CASE.get(lower) ?? lower;
    out += ` ${name}="${escapeXml(root && (lower === "width" || lower === "height") ? value.replace(/px/, "").trim() : value)}"`;
  }
  if (href) {
    const local = href.startsWith("#");
    const data = /^data:image\/(png|jpe?g|gif);base64,/i.test(href);
    const resolved = !local && !data ? opts.resolve?.(href) : undefined;
    const keep = local
      ? href
      : data
        ? href
        : localName(el) === "image" && resolved && /^https?:/i.test(resolved)
          ? resolved
          : undefined;
    if (keep) {
      xl.v = true;
      out += ` xlink:href="${escapeXml(keep)}"`;
    }
  }
  return out;
}

// --- SVGs in the page ---------------------------------------------------------------------------

/** Where a page's icons sit: an SVG in these is a control or a logo, not a picture. */
const CONTROL =
  "a, button, nav, header, footer, label, summary, select, [role=button], [role=link]";
/** Formula renderers draw with SVG; their text is read elsewhere. */
const FORMULA = /(^|[\s_-])(math|mathjax|katex|mjx|formula|equation)/i;

/** The SVG's own label: aria-label, aria-labelledby's text, or its title. */
function svgLabel(svg: Element): string {
  const doc = svg.ownerDocument;
  const by = (svg.getAttribute("aria-labelledby") ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .map((id) => textOf(doc.getElementById(id)))
    .join(" ");
  const title = Array.from(svg.children).find((c) => localName(c) === "title");
  return (svg.getAttribute("aria-label") || by || textOf(title) || "").replace(/\s+/g, " ").trim();
}

/** Inside a formula, a control or a drawing marked as decoration. */
function decorative(svg: Element): boolean {
  if (svg.closest(CONTROL)) return true;
  for (let p: Element | null = svg; p; p = p.parentElement) {
    if (p.getAttribute("aria-hidden") === "true") return true;
    if (tag(p).startsWith("mjx-") || FORMULA.test(p.getAttribute("class") ?? "")) return true;
  }
  return false;
}

/**
 * A picture drawn in SVG, not an icon: at least 100 by 50 units, three shapes or a picture, and
 * named as a picture (role=img, a label or a title), set in a figure, or at least 200 by 100.
 */
export function chartSvg(svg: Element): boolean {
  if (decorative(svg)) return false;
  if (svg.parentElement?.closest("svg")) return false;
  const { w, h } = svgSize(svg);
  if (!w || !h || Math.max(w, h) < 100 || Math.min(w, h) < 50) return false;
  const shapes = shapeCount(svg);
  if (shapes < 3 && !all(svg, "image").length) return false;
  const named = svg.getAttribute("role") === "img" || !!svgLabel(svg);
  return named || !!svg.closest("figure") || (Math.max(w, h) >= 200 && Math.min(w, h) >= 100);
}

/** Copies symbols and shapes an SVG reuses (`<use href="#x">`) from elsewhere in the page. */
function bringDefinitions(svg: Element): void {
  const doc = svg.ownerDocument;
  const ids = new Set<string>();
  for (const u of all(svg, "*")) {
    if (localName(u) !== "use") continue;
    const href = u.getAttribute("href") ?? u.getAttribute("xlink:href") ?? "";
    if (href.startsWith("#")) ids.add(href.slice(1));
  }
  const missing = [...ids].filter((id) => !svg.querySelector(`[id="${CSS_escape(id)}"]`));
  if (!missing.length) return;
  const defs = doc.createElementNS(SVG_NS, "defs");
  for (const id of missing) {
    const target = doc.getElementById(id);
    if (target) defs.append(target.cloneNode(true));
  }
  if (defs.children.length) svg.prepend(defs);
}

const CSS_escape = (s: string) => s.replace(/["\\]/g, "\\$&");

/** A chart drawn with positioned boxes: role=img on a block with parts, and a description. */
export function drawnChart(el: Element): string | undefined {
  if (!/^(div|section|figure|ul|ol)$/.test(tag(el))) return undefined;
  const label = (el.getAttribute("aria-label") ?? "").replace(/\s+/g, " ").trim();
  if (label.split(" ").length < 3) return undefined;
  // Its parts: boxes and their labels (a spinner or a logo box has no text of its own).
  if (all(el, "*").length < 5 || !textOf(el).trim()) return undefined;
  // Prose inside is the page's text, not a drawing.
  if (all(el, "p").some((p) => textOf(p).split(/\s+/).length >= 12)) return undefined;
  return label;
}

/** Utf-8 text as a data URL. */
export function svgDataUrl(markup: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
}

/**
 * Turns the page's SVG pictures (charts, maps, diagrams) into `<img>` elements holding them as
 * data URLs, with the page's styles copied in, before clean-up removes SVGs as icons; and a chart
 * drawn with positioned boxes into its description. Returns how many pictures were made.
 */
export function chartSvgs(doc: Document, base: string): number {
  const body = doc.body;
  if (!body) return 0;
  let styles: PageStyles | undefined;
  let n = 0;
  for (const el of all(body, "[role=img]")) {
    if (!body.contains(el) || tag(el) === "svg" || tag(el) === "img") continue;
    const label = drawnChart(el);
    if (!label) continue;
    // The chart's own SVG layers (lines under the boxes) and parts go with it.
    const p = doc.createElement("p");
    p.textContent = label;
    p.setAttribute("data-h2e-chart", "1");
    el.replaceWith(p);
  }
  for (const svg of all(body, "svg")) {
    if (!body.contains(svg) || !chartSvg(svg)) continue;
    styles ??= new PageStyles(doc);
    const label = svgLabel(svg);
    bringDefinitions(svg);
    if (!styles.empty && all(svg, "*").length <= 5000) {
      applyPageStyles(svg, styles);
      resolveAttributeVariables(svg, styles);
    }
    const markup = writeSvg(svg, {
      resolve: (href) => {
        try {
          return new URL(href, base).href;
        } catch {
          return undefined;
        }
      },
    });
    const img = doc.createElement("img");
    img.setAttribute("src", svgDataUrl(markup));
    img.setAttribute("alt", label);
    img.setAttribute(SVG_MARK, "1");
    const { w, h } = svgSize(svg);
    if (w && h) {
      img.setAttribute("width", String(Math.round(w)));
      img.setAttribute("height", String(Math.round(h)));
    }
    svg.replaceWith(img);
    // A chart set alone in a box (no figure, no line of text around it) is a box of one picture
    // and no prose to Readability, which drops it: it becomes a figure.
    if (!img.closest("figure, p, li, td, th, dd, dt, a, h1, h2, h3, h4, h5, h6")) {
      const fig = doc.createElement("figure");
      img.replaceWith(fig);
      fig.append(img);
    }
    n++;
  }
  for (const fig of all(body, "figure")) {
    if (!fig.querySelector(`img[${SVG_MARK}], p[data-h2e-chart]`)) continue;
    viewSwitches(fig);
    spaceKeys(fig);
  }
  return n;
}

/** Most words in one option of a chart's view switch (viewSwitches). */
const SWITCH_OPTION_WORDS = 3;

/**
 * A chart's view switches (a group of radio buttons: "Scale: Linear · Log", a choice of image)
 * change the live chart; the book shows the view the page opens on, so a switch's options would
 * only be stray words in the caption. A group of two or more options of a few words each becomes
 * the setting shown ("Scale: Linear", from its legend and its checked option), or goes when it
 * names none. An option carrying more (a size and a score beside a format's name) is data: its
 * group is kept.
 */
function viewSwitches(fig: Element): void {
  for (const group of all(fig, "fieldset, [role=radiogroup]")) {
    if (!group.isConnected) continue;
    const inputs = all(group, "input").filter((i) =>
      /^(radio|checkbox)$/i.test(i.getAttribute("type") ?? ""),
    );
    if (inputs.length < 2) continue;
    const option = (i: Element) => textOf(i.closest("label") ?? i.parentElement ?? i).trim();
    const short = (t: string) => t !== "" && t.split(/\s+/).length <= SWITCH_OPTION_WORDS;
    if (!inputs.every((i) => short(option(i)))) continue;
    const legend = group.querySelector("legend");
    const name = legend ? textOf(legend).trim() : "";
    const on = inputs.filter((i) => i.hasAttribute("checked"));
    if (name && on.length === 1) {
      const span = fig.ownerDocument.createElement("span");
      span.textContent = `${name}: ${option(on[0] as Element)}`;
      group.replaceWith(span);
    } else group.remove();
  }
  // A key whose entries are toggle buttons (aria-pressed): the series shown are the pressed
  // ones, the others are not drawn. The names shown become one line of the caption (buttons go
  // in clean-up; a list would be set again after the figure).
  const keys = new Set<Element>();
  for (const b of all(fig, "button[aria-pressed]")) {
    const list = b.closest("ul, ol");
    if (list && fig.contains(list)) keys.add(list);
    else if (b.getAttribute("aria-pressed") === "false") b.remove();
    else b.replaceWith(fig.ownerDocument.createTextNode(` ${textOf(b).trim()} `));
  }
  for (const list of keys) {
    const items = all(list, "li");
    const shown = (li: Element) =>
      all(li, "button[aria-pressed]").every((b) => b.getAttribute("aria-pressed") !== "false");
    if (!items.every((li) => li.querySelector("button[aria-pressed]"))) continue;
    const span = fig.ownerDocument.createElement("span");
    span.textContent = items
      .filter(shown)
      .map((li) => textOf(li).trim())
      .filter(Boolean)
      .join(" · ");
    list.replaceWith(span);
  }
}

/** Words a box around a chart may hold besides its caption: a source line or a "data" link. */
const CHART_BOX_WORDS = 12;

/**
 * A box holding a chart picture (chartSvgs) and, outside captions, no more than a source line:
 * Readability weighs it as a box of links ("Data", "Source") and drops the chart with it.
 */
export function chartBox(node: Element): boolean {
  if (!node.querySelector(`img[${SVG_MARK}], p[data-h2e-chart]`)) return false;
  const copy = node.cloneNode(true) as Element;
  for (const c of all(copy, "figcaption, p[data-h2e-chart]")) c.remove();
  return textOf(copy).trim().split(/\s+/).filter(Boolean).length <= CHART_BOX_WORDS;
}

const INLINE_ITEM = /^(span|strong|b|em|i|small|label|abbr)$/;

/**
 * A chart's key (legend) is a row of labels set apart by CSS only (`<span>Under 10%</span><span>
 * 10–24%</span>`): its labels would run together into one word. A row of two or more such labels,
 * touching, with no text of their own between them, gets " · " between them.
 */
function spaceKeys(fig: Element): void {
  for (const row of all(fig, "div, p")) {
    const kids = Array.from(row.childNodes);
    const items = kids.filter(isElement);
    if (items.length < 2) continue;
    if (kids.some((k) => k.nodeType === TEXT && (k.textContent ?? "").trim())) continue;
    if (!items.every((e) => INLINE_ITEM.test(tag(e)) && /^[\p{L}\p{N}]/u.test(textOf(e).trim())))
      continue;
    for (const e of items.slice(1)) {
      const prev = e.previousSibling;
      const spaced = prev?.nodeType === TEXT && /\s/.test(prev.textContent ?? "");
      e.before(row.ownerDocument.createTextNode(spaced ? "· " : " · "));
    }
  }
}

// --- SVG files ----------------------------------------------------------------------------------

/** The text of an SVG data URL, or undefined. */
export function svgFromDataUrl(url: string): string | undefined {
  const m = /^data:image\/svg\+xml(;[^,]*)?,/i.exec(url);
  if (!m) return undefined;
  const rest = url.slice(m[0].length);
  try {
    if (/;base64/i.test(m[1] ?? "")) {
      const bin = atob(rest);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder().decode(bytes);
    }
    return decodeURIComponent(rest);
  } catch {
    return undefined;
  }
}

export function base64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

export interface PreparedSvg {
  markup: string;
  width: number;
  height: number;
}

/**
 * An SVG file made fit for a book: parsed, cleaned and written again, its http(s) pictures
 * fetched (through `embed`, which gives a data URL or nothing) and put inside. Undefined when it
 * cannot be read or shows nothing.
 */
export async function prepareSvgMarkup(
  text: string,
  parse: (html: string) => Promise<Document>,
  embed: (url: string) => Promise<string | undefined>,
): Promise<PreparedSvg | { dropped: string }> {
  const clean = text
    .replace(/^\uFEFF/, "")
    .replace(/<\?xml[^>]*\?>/g, "")
    .replace(/<!DOCTYPE[^[>]*(\[[\s\S]*?\])?\s*>/i, "")
    .replace(/<!--[\s\S]*?-->/g, "");
  let doc: Document;
  try {
    doc = await parse(`<!DOCTYPE html><html><body>${clean}</body></html>`);
  } catch {
    return { dropped: "svg unreadable" };
  }
  const svg = doc.body ? all(doc.body, "svg")[0] : undefined;
  if (!svg) return { dropped: "svg unreadable" };
  const { w, h } = svgSize(svg);
  if (!w || !h) return { dropped: "svg without size" };
  if (Math.max(w, h) < 48) return { dropped: "tiny" };
  if (Math.min(w, h) <= 8) return { dropped: "spacer" };
  if (!shapeCount(svg)) return { dropped: "svg shows nothing" };
  for (const img of all(svg, "*")) {
    if (localName(img) !== "image") continue;
    const href = img.getAttribute("href") ?? img.getAttribute("xlink:href") ?? "";
    if (!/^https?:/i.test(href)) continue;
    const data = await embed(href);
    if (data) {
      img.removeAttribute("href");
      img.setAttribute("xlink:href", data);
    } else img.remove();
  }
  const markup = writeSvg(svg);
  return { markup, width: Math.round(w), height: Math.round(h) };
}
