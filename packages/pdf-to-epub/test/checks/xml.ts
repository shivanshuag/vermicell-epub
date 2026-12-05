// A small, tolerant XML reader for the EPUBs the checks look at (ours and html-to-epub's are
// well-formed XHTML). No dependencies: elements, attributes, text and the XML entities.

export interface El {
  tag: string;
  attrs: Record<string, string>;
  children: Node[];
  parent?: El;
}
export type Node = El | string;

const NAMED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const n = e[1] === "x" || e[1] === "X" ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return NAMED[e] ?? m;
  });
}

export function parseXml(src: string): El {
  const root: El = { tag: "#root", attrs: {}, children: [] };
  let cur = root;
  let i = 0;
  while (i < src.length) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      cur.children.push(decodeEntities(src.slice(i)));
      break;
    }
    if (lt > i) cur.children.push(decodeEntities(src.slice(i, lt)));
    if (src.startsWith("<!--", lt)) {
      const e = src.indexOf("-->", lt);
      i = e < 0 ? src.length : e + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      const e = src.indexOf("]]>", lt);
      cur.children.push(src.slice(lt + 9, e < 0 ? src.length : e));
      i = e < 0 ? src.length : e + 3;
      continue;
    }
    if (src[lt + 1] === "?" || src[lt + 1] === "!") {
      const e = src.indexOf(">", lt);
      i = e < 0 ? src.length : e + 1;
      continue;
    }
    const gt = findTagEnd(src, lt);
    const body = src.slice(lt + 1, gt);
    i = gt + 1;
    if (body[0] === "/") {
      const tag = body.slice(1).trim();
      // Close up to the matching element (tolerant of stray closes).
      let e: El | undefined = cur;
      while (e && e.tag !== tag) e = e.parent;
      if (e?.parent) cur = e.parent;
      continue;
    }
    const selfClosing = body.endsWith("/");
    const inner = selfClosing ? body.slice(0, -1) : body;
    const m = /^([^\s/>]+)/.exec(inner);
    if (!m) continue;
    const el: El = { tag: m[1] as string, attrs: {}, children: [], parent: cur };
    const re = /([^\s=]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
    const rest = inner.slice(m[0].length);
    for (let a = re.exec(rest); a; a = re.exec(rest))
      el.attrs[a[1] as string] = decodeEntities(a[3] ?? a[4] ?? "");
    cur.children.push(el);
    if (!selfClosing) cur = el;
  }
  return root;
}

function findTagEnd(src: string, from: number): number {
  let q: string | undefined;
  for (let k = from + 1; k < src.length; k++) {
    const c = src[k];
    if (q) {
      if (c === q) q = undefined;
    } else if (c === '"' || c === "'") q = c;
    else if (c === ">") return k;
  }
  return src.length - 1;
}

/** The local name: `epub:type` stays as is, `html:p` → `p`. */
export const local = (tag: string) => tag.replace(/^[a-z]+:(?=[a-z])/i, "");

export function* walk(el: El): Generator<El> {
  for (const c of el.children) {
    if (typeof c === "string") continue;
    yield c;
    yield* walk(c);
  }
}

export const find = (el: El, pred: (e: El) => boolean) => {
  for (const e of walk(el)) if (pred(e)) return e;
  return undefined;
};
export const findAll = (el: El, pred: (e: El) => boolean) => [...walk(el)].filter(pred);

export function textOf(n: Node): string {
  if (typeof n === "string") return n;
  if (local(n.tag) === "br") return " ";
  return n.children.map(textOf).join("");
}

export const ancestors = (el: El) => {
  const out: El[] = [];
  for (let p = el.parent; p; p = p.parent) out.push(p);
  return out;
};
