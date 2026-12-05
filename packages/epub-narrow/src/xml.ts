// A small XML tree for XHTML and OPF files: parse, edit, write back. Everything the narrowing
// steps do not touch is written exactly as it was read (text and attribute values stay in their
// escaped form), so an untouched document comes out byte for byte the same.

export interface Text {
  kind: "text";
  /** Escaped, as in the source. */
  raw: string;
  parent?: El;
}

/** A comment, processing instruction, doctype or CDATA section: kept as it is. */
export interface Raw {
  kind: "raw";
  raw: string;
  parent?: El;
}

export interface El {
  kind: "el";
  name: string;
  /** Attribute name and escaped value, in source order. */
  attrs: Array<[string, string]>;
  children: Node[];
  /** Written as `<x/>` when it has no children. */
  selfClosing: boolean;
  parent?: El;
}

export type Node = Text | Raw | El;

export interface Doc {
  /** The prolog, root and anything after it. */
  nodes: Node[];
  root: El;
}

const NAME = /[^\s/>]+/y;
const ATTR = /\s*([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/y;

/** Parses a well-formed XML document. Throws on markup it cannot read. */
export function parseXml(src: string): Doc {
  const top: Node[] = [];
  const stack: El[] = [];
  const add = (n: Node) => {
    const p = stack[stack.length - 1];
    if (p) {
      n.parent = p;
      p.children.push(n);
    } else top.push(n);
  };
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      add({ kind: "text", raw: src.slice(i) });
      break;
    }
    if (lt > i) add({ kind: "text", raw: src.slice(i, lt) });
    if (src.startsWith("<!--", lt)) {
      const end = src.indexOf("-->", lt + 4);
      if (end < 0) throw new Error("unclosed comment");
      add({ kind: "raw", raw: src.slice(lt, end + 3) });
      i = end + 3;
    } else if (src.startsWith("<![CDATA[", lt)) {
      const end = src.indexOf("]]>", lt);
      if (end < 0) throw new Error("unclosed CDATA");
      add({ kind: "raw", raw: src.slice(lt, end + 3) });
      i = end + 3;
    } else if (src.startsWith("<?", lt)) {
      const end = src.indexOf("?>", lt);
      if (end < 0) throw new Error("unclosed processing instruction");
      add({ kind: "raw", raw: src.slice(lt, end + 2) });
      i = end + 2;
    } else if (src.startsWith("<!", lt)) {
      // A doctype, perhaps with an internal subset in brackets.
      let j = lt + 2;
      let depth = 0;
      for (; j < src.length; j++) {
        const c = src[j];
        if (c === "[") depth++;
        else if (c === "]") depth--;
        else if (c === ">" && depth <= 0) break;
      }
      add({ kind: "raw", raw: src.slice(lt, j + 1) });
      i = j + 1;
    } else if (src[lt + 1] === "/") {
      const end = src.indexOf(">", lt);
      if (end < 0) throw new Error("unclosed end tag");
      const name = src.slice(lt + 2, end).trim();
      const open = stack.pop();
      if (!open || open.name !== name) throw new Error(`mismatched </${name}>`);
      i = end + 1;
    } else {
      NAME.lastIndex = lt + 1;
      const m = NAME.exec(src);
      if (!m) throw new Error("bad tag");
      const el: El = { kind: "el", name: m[0], attrs: [], children: [], selfClosing: false };
      let j = NAME.lastIndex;
      for (;;) {
        ATTR.lastIndex = j;
        const a = ATTR.exec(src);
        if (!a) break;
        el.attrs.push([a[1] as string, a[3] ?? a[4] ?? ""]);
        j = ATTR.lastIndex;
      }
      while (j < src.length && /\s/.test(src[j] as string)) j++;
      if (src.startsWith("/>", j)) {
        el.selfClosing = true;
        add(el);
        i = j + 2;
      } else if (src[j] === ">") {
        add(el);
        stack.push(el);
        i = j + 1;
      } else throw new Error(`bad tag <${el.name}>`);
    }
  }
  if (stack.length) throw new Error(`unclosed <${stack[stack.length - 1]?.name}>`);
  const root = top.find((n): n is El => n.kind === "el");
  if (!root) throw new Error("no root element");
  return { nodes: top, root };
}

export function serialize(nodes: Node[]): string {
  let out = "";
  const visit = (n: Node) => {
    if (n.kind !== "el") {
      out += n.raw;
      return;
    }
    out += `<${n.name}`;
    for (const [k, v] of n.attrs) out += ` ${k}="${v.replace(/"/g, "&quot;")}"`;
    if (!n.children.length && n.selfClosing) {
      out += "/>";
      return;
    }
    out += ">";
    for (const c of n.children) visit(c);
    out += `</${n.name}>`;
  };
  for (const n of nodes) visit(n);
  return out;
}

export const writeXml = (doc: Doc) => serialize(doc.nodes);

// ---------------------------------------------------------------------------------------------
// Escaping

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decode(raw: string): string {
  return raw.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (m, e: string) => {
    if (e[0] === "#") {
      const cp = e[1] === "x" ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
      return Number.isFinite(cp) && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[e] ?? m;
  });
}

export const escapeText = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// ---------------------------------------------------------------------------------------------
// Tree helpers

/** The local name, without a namespace prefix, lower-cased. */
export const local = (e: El) => e.name.slice(e.name.indexOf(":") + 1).toLowerCase();

export function attr(e: El, name: string): string | undefined {
  const a = e.attrs.find(([k]) => k === name);
  return a ? decode(a[1]) : undefined;
}

export function setAttr(e: El, name: string, value: string | undefined): void {
  const i = e.attrs.findIndex(([k]) => k === name);
  if (value === undefined) {
    if (i >= 0) e.attrs.splice(i, 1);
    return;
  }
  const v = escapeText(value).replace(/"/g, "&quot;");
  if (i >= 0) (e.attrs[i] as [string, string])[1] = v;
  else e.attrs.push([name, v]);
}

export const classes = (e: El) => (attr(e, "class") ?? "").split(/\s+/).filter(Boolean);
export const hasClass = (e: El, c: string) => classes(e).includes(c);

export function addClass(e: El, c: string): void {
  const list = classes(e);
  if (!list.includes(c)) setAttr(e, "class", [...list, c].join(" "));
}

export function el(name: string, attrs: Record<string, string> = {}, children: Node[] = []): El {
  const e: El = { kind: "el", name, attrs: [], children: [], selfClosing: false };
  for (const [k, v] of Object.entries(attrs)) setAttr(e, k, v);
  for (const c of children) append(e, c);
  return e;
}

export const text = (s: string): Text => ({ kind: "text", raw: escapeText(s) });

export function append(parent: El, n: Node): void {
  detach(n);
  n.parent = parent;
  parent.children.push(n);
}

export function detach(n: Node): void {
  const p = n.parent;
  if (!p) return;
  const i = p.children.indexOf(n);
  if (i >= 0) p.children.splice(i, 1);
  n.parent = undefined;
}

/** Puts `nodes` where `old` is. */
export function replaceWith(old: Node, nodes: Node[]): void {
  const p = old.parent;
  if (!p) return;
  const i = p.children.indexOf(old);
  for (const n of nodes) detach(n);
  p.children.splice(i, 1, ...nodes);
  for (const n of nodes) n.parent = p;
  old.parent = undefined;
}

export function insertBefore(ref: Node, n: Node): void {
  const p = ref.parent;
  if (!p) return;
  detach(n);
  p.children.splice(p.children.indexOf(ref), 0, n);
  n.parent = p;
}

/** Every element under `root` (itself included) in document order. */
export function findAll(root: El, pred: (e: El) => boolean = () => true): El[] {
  const out: El[] = [];
  const visit = (e: El) => {
    if (pred(e)) out.push(e);
    for (const c of e.children) if (c.kind === "el") visit(c);
  };
  visit(root);
  return out;
}

export const childEls = (e: El) => e.children.filter((c): c is El => c.kind === "el");

export function ancestors(n: Node): El[] {
  const out: El[] = [];
  for (let p = n.parent; p; p = p.parent) out.push(p);
  return out;
}

/** The decoded text under `n`. */
export function textOf(n: Node): string {
  if (n.kind === "text") return decode(n.raw);
  if (n.kind === "raw") return n.raw.startsWith("<![CDATA[") ? n.raw.slice(9, -3) : "";
  return n.children.map(textOf).join("");
}

/** What each copy was made from (the first original, through copies of copies). */
const origins = new WeakMap<Node, Node>();

/** The node `n` was copied from with clone(), if it is a copy. */
export const originOf = (n: Node): Node | undefined => origins.get(n);

/** A deep copy (no parent). */
export function clone<T extends Node>(n: T): T {
  const from = origins.get(n) ?? n;
  if (n.kind !== "el") {
    const c = { ...n, parent: undefined };
    origins.set(c, from);
    return c;
  }
  const e = n as El;
  const c: El = {
    kind: "el",
    name: e.name,
    attrs: e.attrs.map(([k, v]) => [k, v] as [string, string]),
    children: [],
    selfClosing: e.selfClosing,
  };
  origins.set(c, from);
  for (const ch of e.children) append(c, clone(ch));
  return c as T;
}
