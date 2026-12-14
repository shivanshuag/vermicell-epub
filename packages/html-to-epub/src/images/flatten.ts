// An SVG made plain for renderers that read little CSS and no markers (Skia's SVG module, which
// nodeSvgRenderer uses): the SVG's own style sheet and style attributes become presentation
// attributes, in cascade order, and markers (arrowheads, dots on line ends) become plain shapes
// drawn at the vertices they mark. Browsers need none of this. Pure DOM, so browser-safe.

/** Properties that are also SVG presentation attributes (CSS transform is not: other syntax). */
const PRESENTATION = new Set([
  "alignment-baseline",
  "baseline-shift",
  "clip-path",
  "clip-rule",
  "color",
  "display",
  "dominant-baseline",
  "fill",
  "fill-opacity",
  "fill-rule",
  "filter",
  "flood-color",
  "flood-opacity",
  "font-family",
  "font-size",
  "font-style",
  "font-variant",
  "font-weight",
  "letter-spacing",
  "marker-end",
  "marker-mid",
  "marker-start",
  "mask",
  "opacity",
  "overflow",
  "paint-order",
  "stop-color",
  "stop-opacity",
  "stroke",
  "stroke-dasharray",
  "stroke-dashoffset",
  "stroke-linecap",
  "stroke-linejoin",
  "stroke-miterlimit",
  "stroke-opacity",
  "stroke-width",
  "text-anchor",
  "text-decoration",
  "visibility",
  "word-spacing",
]);

type Decls = Map<string, string>;

/** `a: b; c: d` → map (lower-case names, `!important` dropped). */
function declarations(css: string): Decls {
  const out: Decls = new Map();
  for (const part of css.split(/;(?![^(]*\))/)) {
    const i = part.indexOf(":");
    if (i < 0) continue;
    const name = part.slice(0, i).trim().toLowerCase();
    const value = part
      .slice(i + 1)
      .replace(/!\s*important\s*$/i, "")
      .trim();
    if (name && value) out.set(name, value);
  }
  return out;
}

/** The `font` shorthand as longhands: style, weight, size, family (line height and the rest dropped). */
function fontShorthand(value: string): Decls {
  const out: Decls = new Map();
  const m =
    /^(.*?)(\d[\d.]*(?:px|pt|em|rem|%)?|(?:x+-)?(?:small|large)|medium|smaller|larger)(?:\s*\/\s*\S+)?\s+(.+)$/i.exec(
      value.trim(),
    );
  if (!m) return out;
  for (const word of (m[1] ?? "").trim().split(/\s+/)) {
    if (/^(italic|oblique)$/i.test(word)) out.set("font-style", word);
    else if (/^(bold|bolder|lighter|\d00)$/i.test(word)) out.set("font-weight", word);
  }
  out.set("font-size", m[2] ?? "");
  out.set("font-family", m[3] ?? "");
  return out;
}

/** Selector specificity as one number: ids, then classes, attributes and pseudo-classes, then types. */
function specificity(selector: string): number {
  const ids = (selector.match(/#[\w-]+/g) ?? []).length;
  const classes = (selector.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
  const types = (selector.replace(/[#.:][\w-]+|\[[^\]]*\]/g, " ").match(/[a-z][\w-]*/gi) ?? [])
    .length;
  return ids * 10000 + classes * 100 + types;
}

/** Top-level rules of a style sheet (at-rules and their blocks skipped). */
function rules(css: string): Array<{ selector: string; decls: Decls }> {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Array<{ selector: string; decls: Decls }> = [];
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    if (open < 0) break;
    const head = text.slice(i, open).trim();
    // the matching close brace (blocks nest in at-rules)
    let depth = 1;
    let j = open + 1;
    while (j < text.length && depth > 0) {
      if (text[j] === "{") depth++;
      else if (text[j] === "}") depth--;
      j++;
    }
    if (!head.startsWith("@"))
      out.push({ selector: head, decls: declarations(text.slice(open + 1, j - 1)) });
    i = j;
  }
  return out;
}

/** Numbers in a CSS length the attribute form reads plainly: `2px` → `2`. */
const plain = (name: string, value: string) =>
  /^(stroke-width|stroke-dashoffset|font-size|letter-spacing|word-spacing|stroke-miterlimit)$/.test(
    name,
  ) || name === "stroke-dasharray"
    ? value.replace(/(\d)px\b/g, "$1")
    : value;

/** The SVG's style sheet and style attributes written as presentation attributes. */
function flattenStyles(svg: Element): void {
  const sheets = [...svg.querySelectorAll("style")];
  const matched = new Map<Element, Array<{ spec: number; order: number; decls: Decls }>>();
  let order = 0;
  for (const sheet of sheets) {
    for (const rule of rules(sheet.textContent ?? "")) {
      for (const sel of rule.selector.split(",")) {
        const s = sel.trim();
        // states and generated content are not drawn
        if (!s || /::|:(hover|focus|active|visited|before|after)\b/.test(s)) continue;
        let els: Element[];
        try {
          els = [...svg.querySelectorAll(s)];
        } catch {
          continue;
        }
        if (svg.matches?.(s)) els.unshift(svg);
        order++;
        for (const el of els) {
          const list = matched.get(el) ?? [];
          list.push({ spec: specificity(s), order, decls: rule.decls });
          matched.set(el, list);
        }
      }
    }
  }
  for (const el of [svg, ...svg.querySelectorAll("*")]) {
    const decls: Decls = new Map();
    const add = (from: Decls) => {
      for (const [k, v] of from) {
        if (k === "font") for (const [fk, fv] of fontShorthand(v)) decls.set(fk, fv);
        else decls.set(k, v);
      }
    };
    for (const m of (matched.get(el) ?? []).sort((a, b) => a.spec - b.spec || a.order - b.order))
      add(m.decls);
    add(declarations(el.getAttribute("style") ?? ""));
    if (!decls.size) continue;
    const rest: string[] = [];
    for (const [k, v] of decls) {
      if (PRESENTATION.has(k) && !/var\(|inherit|initial|unset/.test(v))
        el.setAttribute(k, plain(k, v));
      else rest.push(`${k}:${v}`);
    }
    if (rest.length) el.setAttribute("style", rest.join(";"));
    else el.removeAttribute("style");
  }
  for (const sheet of sheets) sheet.remove();
}

interface Vertex {
  x: number;
  y: number;
  /** Direction into and out of the vertex, in degrees (undefined at an open end). */
  inA?: number;
  outA?: number;
}

const angle = (x0: number, y0: number, x1: number, y1: number) =>
  (Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI;

const numbers = (s: string) => (s.match(/-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? []).map(Number);

/** Vertices of a path, with the tangent directions at each (curves: toward their control points). */
function pathVertices(d: string): Vertex[] {
  const out: Vertex[] = [];
  const tokens = d.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0;
  let cmd = "";
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  let cx = 0;
  let cy = 0; // last control point, for S and T
  const n = () => Number(tokens[i++]);
  const seg = (inFrom: [number, number], nx: number, ny: number, outFrom: [number, number]) => {
    const last = out[out.length - 1];
    if (last) last.outA = angle(last.x, last.y, inFrom[0], inFrom[1]);
    out.push({ x: nx, y: ny, inA: angle(outFrom[0], outFrom[1], nx, ny) });
  };
  while (i < tokens.length) {
    const t = tokens[i] ?? "";
    if (/[a-z]/i.test(t)) {
      cmd = t;
      i++;
    } else if (!cmd) break;
    const rel = cmd === cmd.toLowerCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    switch (cmd.toLowerCase()) {
      case "m": {
        x = ox + n();
        y = oy + n();
        sx = x;
        sy = y;
        out.push({ x, y });
        cmd = rel ? "l" : "L"; // further pairs are line-tos
        break;
      }
      case "l": {
        const nx = ox + n();
        const ny = oy + n();
        seg([nx, ny], nx, ny, [x, y]);
        x = nx;
        y = ny;
        break;
      }
      case "h": {
        const nx = ox + n();
        seg([nx, y], nx, y, [x, y]);
        x = nx;
        break;
      }
      case "v": {
        const ny = oy + n();
        seg([x, ny], x, ny, [x, y]);
        y = ny;
        break;
      }
      case "c":
      case "s":
      case "q":
      case "t": {
        const c = cmd.toLowerCase();
        let c1: [number, number];
        let c2: [number, number];
        if (c === "c") {
          c1 = [ox + n(), oy + n()];
          c2 = [ox + n(), oy + n()];
        } else if (c === "s") {
          c1 = [2 * x - cx, 2 * y - cy];
          c2 = [ox + n(), oy + n()];
        } else if (c === "q") {
          c1 = [ox + n(), oy + n()];
          c2 = c1;
        } else {
          c1 = [2 * x - cx, 2 * y - cy];
          c2 = c1;
        }
        const nx = ox + n();
        const ny = oy + n();
        const first: [number, number] = c1[0] === x && c1[1] === y ? c2 : c1;
        const lastC: [number, number] = c2[0] === nx && c2[1] === ny ? c1 : c2;
        seg(first, nx, ny, lastC);
        cx = c2[0];
        cy = c2[1];
        x = nx;
        y = ny;
        break;
      }
      case "a": {
        i += 5; // radii, rotation, flags: the chord stands in for the tangent
        const nx = ox + n();
        const ny = oy + n();
        seg([nx, ny], nx, ny, [x, y]);
        x = nx;
        y = ny;
        break;
      }
      case "z": {
        if (x !== sx || y !== sy) seg([sx, sy], sx, sy, [x, y]);
        x = sx;
        y = sy;
        cmd = "";
        break;
      }
      default:
        return out;
    }
    if (!/[cs]/i.test(cmd) && !/[qt]/i.test(cmd)) {
      cx = x;
      cy = y;
    }
    if (Number.isNaN(x) || Number.isNaN(y)) return out.filter((v) => !Number.isNaN(v.x));
  }
  return out;
}

function vertices(el: Element): Vertex[] {
  const name = el.localName.toLowerCase();
  const num = (a: string) => Number(el.getAttribute(a) ?? 0) || 0;
  if (name === "line") {
    const [x1, y1, x2, y2] = [num("x1"), num("y1"), num("x2"), num("y2")];
    const a = angle(x1, y1, x2, y2);
    return [
      { x: x1, y: y1, outA: a },
      { x: x2, y: y2, inA: a },
    ];
  }
  if (name === "polyline" || name === "polygon") {
    const p = numbers(el.getAttribute("points") ?? "");
    let d = "";
    for (let i = 0; i + 1 < p.length; i += 2) d += `${i ? "L" : "M"}${p[i]} ${p[i + 1]}`;
    return pathVertices(name === "polygon" ? `${d}Z` : d);
  }
  if (name === "path") return pathVertices(el.getAttribute("d") ?? "");
  return [];
}

/** An inherited presentation value: the element's own, else its nearest ancestor's. */
function inherited(el: Element, name: string): string | null {
  for (let e: Element | null = el; e; e = e.parentElement) {
    const v = e.getAttribute(name);
    if (v != null) return v;
  }
  return null;
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** The element's font size in user units: px or plain numbers, pt, em and % of the parent's; 16 at the root. */
function fontSize(el: Element): number {
  let factor = 1;
  for (let e: Element | null = el; e; e = e.parentElement) {
    const m = /^\s*(-?[\d.]+)\s*(px|pt|em|%)?\s*$/.exec(e.getAttribute("font-size") ?? "");
    const v = m ? Number.parseFloat(m[1] ?? "") : Number.NaN;
    if (!Number.isFinite(v)) continue;
    if (m?.[2] === "em") factor *= v;
    else if (m?.[2] === "%") factor *= v / 100;
    else return factor * (m?.[2] === "pt" ? (v * 4) / 3 : v);
  }
  return factor * 16;
}

/**
 * Text positions written in em or ex (`dy="-0.4em"` for an exponent) as user units, from the
 * element's own font size (an ex taken as half an em); Skia reads only plain lengths there.
 */
function resolveTextLengths(svg: Element): void {
  for (const el of Array.from(svg.querySelectorAll("text, tspan"))) {
    for (const name of ["x", "y", "dx", "dy"]) {
      const value = el.getAttribute(name);
      if (!value || !/e[mx]\b/.test(value)) continue;
      const em = fontSize(el);
      const out = value
        .trim()
        .split(/[\s,]+/)
        .map((part) => {
          const m = /^(-?[\d.]+(?:e[-+]?\d+)?)(em|ex)$/.exec(part);
          if (!m) return part;
          return String(round(Number.parseFloat(m[1] ?? "0") * em * (m[2] === "ex" ? 0.5 : 1)));
        });
      el.setAttribute(name, out.join(" "));
    }
  }
}

/** Markers drawn as plain shapes after the element they mark. */
function expandMarkers(svg: Element): void {
  const doc = svg.ownerDocument;
  const byId = new Map<string, Element>();
  for (const m of svg.querySelectorAll("marker")) {
    const id = m.getAttribute("id");
    if (id) byId.set(id, m);
  }
  for (const el of [...svg.querySelectorAll("line, polyline, polygon, path")]) {
    if (el.closest("marker")) continue;
    const ref = (which: string) => {
      const v = inherited(el, `marker-${which}`);
      const id = v && /url\(\s*['"]?#([^'")\s]+)/.exec(v)?.[1];
      return id ? byId.get(id) : undefined;
    };
    const start = ref("start");
    const mid = ref("mid");
    const end = ref("end");
    for (const a of ["marker-start", "marker-mid", "marker-end"]) el.removeAttribute(a);
    if (!start && !mid && !end) continue;
    const vs = vertices(el);
    if (!vs.length) continue;
    const sw = Number.parseFloat(inherited(el, "stroke-width") ?? "1") || 1;
    const after: Element[] = [];
    vs.forEach((v, i) => {
      const marker = i === 0 ? start : i === vs.length - 1 ? end : mid;
      if (!marker) return;
      const orient = marker.getAttribute("orient") ?? "0";
      let a: number;
      if (/^auto/.test(orient)) {
        const inA = v.inA ?? v.outA ?? 0;
        const outA = v.outA ?? v.inA ?? 0;
        // the bisector of the two directions, the short way round
        let diff = outA - inA;
        if (diff > 180) diff -= 360;
        if (diff < -180) diff += 360;
        a = inA + diff / 2;
        if (i === 0 && orient === "auto-start-reverse") a += 180;
      } else a = Number.parseFloat(orient) || 0;
      const user = marker.getAttribute("markerUnits") === "userSpaceOnUse";
      const k = user ? 1 : sw;
      const mw = Number.parseFloat(marker.getAttribute("markerWidth") ?? "3") || 3;
      const mh = Number.parseFloat(marker.getAttribute("markerHeight") ?? "3") || 3;
      const refX = Number.parseFloat(marker.getAttribute("refX") ?? "0") || 0;
      const refY = Number.parseFloat(marker.getAttribute("refY") ?? "0") || 0;
      // With a viewBox, its content is scaled to fit (xMidYMid meet); the alignment then cancels
      // out, since the reference point, in content units, is what lands on the vertex.
      const vb = numbers(marker.getAttribute("viewBox") ?? "");
      const [, , vw = 0, vh = 0] = vb;
      const s = vb.length === 4 && vw > 0 && vh > 0 ? Math.min(mw / vw, mh / vh) : 1;
      const g = doc.createElementNS("http://www.w3.org/2000/svg", "g");
      g.setAttribute(
        "transform",
        `translate(${round(v.x)} ${round(v.y)}) rotate(${round(a)}) scale(${round(k * s)}) translate(${round(-refX)} ${round(-refY)})`,
      );
      for (const attr of [...marker.attributes]) {
        if (PRESENTATION.has(attr.name) && !/^marker-/.test(attr.name))
          g.setAttribute(attr.name, attr.value);
      }
      for (const child of [...marker.childNodes]) g.appendChild(child.cloneNode(true));
      after.push(g);
    });
    let at: Element = el;
    for (const g of after) {
      at.after(g);
      at = g;
    }
  }
  for (const m of [...svg.querySelectorAll("marker")]) m.remove();
}

/** The SVG root made plain: styles as attributes, markers as shapes. Changes it in place. */
export function flattenSvg(svg: Element): void {
  flattenStyles(svg);
  resolveTextLengths(svg);
  expandMarkers(svg);
}
