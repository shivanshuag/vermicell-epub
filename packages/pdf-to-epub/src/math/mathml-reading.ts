// W-1611: MathML read back in the canonical form of `equation-layout.ts`, so the MathML written
// for an equation can be checked against the reading it was written from (the self-check).

import { ACCENTS, canonicalSymbols } from "./equation-layout.ts";

interface XNode {
  tag: string;
  attrs: Record<string, string>;
  children: XNode[];
  text: string;
}

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

const XML_PART =
  /<!--[\s\S]*?-->|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
const XML_ATTR = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;

/** A small parser for well-formed MathML (as written by `equation-mathml.ts`). */
function parseXml(xml: string): XNode {
  const root: XNode = { tag: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  for (const m of xml.matchAll(XML_PART)) {
    const top = stack.at(-1) ?? root;
    if (m[5] !== undefined) {
      top.text += unescapeXml(m[5]);
      continue;
    }
    const tag = m[2];
    if (!tag) continue;
    if (m[1]) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const attrs: Record<string, string> = {};
    for (const a of (m[3] ?? "").matchAll(XML_ATTR))
      if (a[1]) attrs[a[1]] = unescapeXml(a[2] ?? a[3] ?? "");
    const node: XNode = { tag: tag.replace(/^.*:/, ""), attrs, children: [], text: "" };
    top.children.push(node);
    if (!m[4]) stack.push(node);
  }
  return root;
}

const TOKENS = new Set(["mi", "mn", "mo", "mtext", "ms"]);
const BIG = /^[∑∏∫∮⋃⋂⨁⨂∐⋁⋀]$|^(lim|liminf|limsup|max|min|sup|inf|argmax|argmin|det|Pr|gcd)$/;

function mathText(n: XNode): string {
  return TOKENS.has(n.tag) ? n.text : n.children.map(mathText).join("");
}

const accentOf = (x: XNode | undefined) =>
  x && x.tag === "mo" ? ACCENTS[x.text.trim()] : undefined;

function readMath(n: XNode | undefined): string {
  if (!n) return "";
  const [a, b, c] = n.children;
  switch (n.tag) {
    case "mi":
    case "mn":
    case "mo":
    case "mtext":
    case "ms":
      return canonicalSymbols(n.text);
    case "annotation":
    case "annotation-xml":
    case "mphantom":
    case "mspace":
    case "none":
    case "mprescripts":
      return "";
    case "semantics":
      return readMath(a);
    case "mfrac":
      // a fraction without a bar (\binom, \atop) has no rule to find: never equal
      if (/^0(\.0*)?([a-z]+)?$/.test(n.attrs.linethickness ?? ""))
        return `⟦S${readMath(a)}∕${readMath(b)}⟧`;
      return `⟦F${readMath(a)}∕${readMath(b)}⟧`;
    case "msub":
      return readMath(a) + script("_", b);
    case "msup":
      return readMath(a) + script("^", b);
    case "msubsup":
      return readMath(a) + script("_", b) + script("^", c);
    case "munder":
    case "mover":
    case "munderover": {
      // an arrow over a symbol is left out on both sides
      if (n.tag === "mover" && b?.tag === "mo" && /^(?:[←→↔⟵⟶⟷]|\u20d7)$/.test(b.text.trim()))
        return readMath(a);
      const acc = accentOf(b);
      if (
        n.tag === "mover" &&
        acc &&
        (n.attrs.accent === "true" || !BIG.test(a ? mathText(a).trim() : ""))
      )
        return `⟦A:${acc}${readMath(a)}⟧`;
      if (n.tag === "munder" && acc === "bar" && n.attrs.accentunder === "true")
        return `⟦U${readMath(a)}⟧`;
      const under = n.tag === "mover" ? undefined : b;
      const over = n.tag === "munder" ? undefined : n.tag === "mover" ? b : c;
      return readMath(a) + script("_", under) + script("^", over);
    }
    case "msqrt":
      return `⟦√${n.children.map(readMath).join("")}⟧`;
    case "mroot": {
      const idx = readMath(b);
      return `⟦√${readMath(a)}${idx ? `⟦i${idx}⟧` : ""}⟧`;
    }
    case "mmultiscripts":
      // not read from the PDF: never equal
      return `⟦M${n.children.map(readMath).join("")}⟧`;
    default:
      // math, mrow, mstyle, mpadded, mtable, mtr, mtd, …: in order
      return n.children.map(readMath).join("");
  }
}

function script(k: "_" | "^", n: XNode | undefined): string {
  if (!n) return "";
  const s = readMath(n);
  return s ? `⟦${k}${s}⟧` : "";
}

/** MathML in the canonical form of `canonical` (equation-layout.ts). */
export function mathmlCanonical(mathml: string): string {
  return readMath(parseXml(mathml));
}
