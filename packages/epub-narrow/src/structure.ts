// Where each element of a rewritten document went, so a reading position in one copy can be
// carried to the other. Paths are written the way reading apps built on crengine write them in
// an XPointer: from `body`, one step per element, its local name, and `[n]` (1-based, among the
// element siblings of the same name) only when there are several of that name.

import { type El, local, type Node, originOf } from "./xml.ts";

/** One element's place in the other copy. */
export interface PathLink {
  /** The element's path in this copy. */
  from: string;
  /** Its counterpart's path in the other copy. */
  to: string;
  /**
   * same: the element is there with the same children, so anything inside it carries (offsets
   * too); reshaped: it is there, but its own children changed, so a position in one of its own
   * text nodes goes to its start (child elements have links of their own when their path
   * changed); gone: it was rewritten, and a position anywhere in it goes to the start of `to`.
   */
  kind: "same" | "reshaped" | "gone";
}

/** A content document whose body changed in structure (not only in attributes). */
export interface StructureChange {
  /** 1-based place in the spine (the DocFragment number of crengine XPointers). */
  fragment: number;
  /** Zip path of the document. */
  path: string;
  /** Standard paths to narrow ones, the topmost first; elements not listed follow their parent. */
  toNarrow: PathLink[];
  /** Narrow paths to standard ones. */
  toStandard: PathLink[];
}

/** The body as it was before the steps: each element's children, in order. */
export interface Snapshot {
  body: El;
  children: Map<El, Node[]>;
  parents: Map<El, El>;
}

export function snapshot(body: El): Snapshot {
  const children = new Map<El, Node[]>();
  const parents = new Map<El, El>();
  const visit = (e: El) => {
    children.set(e, [...e.children]);
    for (const c of e.children)
      if (c.kind === "el") {
        parents.set(c, e);
        visit(c);
      }
  };
  visit(body);
  return { body, children, parents };
}

/** Each element under `body` (itself included) with its path, in document order. */
function paths(body: El, childrenOf: (e: El) => Node[]): Map<El, string> {
  const out = new Map<El, string>();
  const visit = (e: El, path: string) => {
    out.set(e, path);
    const kids = childrenOf(e).filter((c): c is El => c.kind === "el");
    const count = new Map<string, number>();
    for (const k of kids) count.set(local(k), (count.get(local(k)) ?? 0) + 1);
    const seen = new Map<string, number>();
    for (const k of kids) {
      const name = local(k);
      const n = (seen.get(name) ?? 0) + 1;
      seen.set(name, n);
      visit(k, `${path}/${(count.get(name) ?? 0) > 1 ? `${name}[${n}]` : name}`);
    }
  };
  visit(body, "body");
  return out;
}

/** The node `n` stands for in the original tree: itself, or what it was copied from. */
const sourceOf = (n: Node) => originOf(n) ?? n;

function sameChildren(a: Node[], b: Node[], match: (x: Node, y: Node) => boolean): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i] as Node;
    const y = b[i] as Node;
    if (x.kind !== y.kind) return false;
    if (x.kind === "el") {
      if (!match(x, y)) return false;
    } else if (x.raw !== (y as typeof x).raw) return false;
  }
  return true;
}

/** Translates `path` with the links made so far: the deepest link that is a prefix. */
function implied(links: Map<string, PathLink>, path: string): PathLink | undefined {
  for (let p = path; ; ) {
    const link = links.get(p);
    if (link) {
      if (p === path) return link;
      if (link.kind === "gone") return { from: path, to: link.to, kind: "gone" };
      return { from: path, to: link.to + path.slice(p.length), kind: "same" };
    }
    const i = p.lastIndexOf("/");
    if (i < 0) return { from: path, to: path, kind: "same" };
    p = p.slice(0, i);
  }
}

/** The structural changes between the snapshot and the body as it is now, or undefined. */
export function diffStructure(
  before: Snapshot,
  fragment: number,
  path: string,
): StructureChange | undefined {
  const body = before.body;
  const oldChildren = (e: El) => before.children.get(e) ?? [];
  const oldPaths = paths(body, oldChildren);
  const newPaths = paths(body, (e) => e.children);

  // Elements copied into the new tree, by the original they came from (first copy only).
  const copies = new Map<Node, El>();
  for (const e of newPaths.keys()) {
    const s = sourceOf(e);
    if (s !== e && !copies.has(s)) copies.set(s, e);
  }
  // Each text node of the new tree by itself and by its original (first copy only), with the
  // element it is in now; and each original text node with the element it was in.
  const newTextIn = new Map<Node, El>();
  for (const e of newPaths.keys())
    for (const c of e.children)
      if (c.kind === "text") {
        newTextIn.set(c, e);
        const s = sourceOf(c);
        if (s !== c && !newTextIn.has(s)) newTextIn.set(s, e);
      }
  const oldTextIn = new Map<Node, El>();
  for (const [e, kids] of before.children)
    for (const k of kids) if (k.kind === "text") oldTextIn.set(k, e);
  /**
   * For an element rewritten with its parent: the new element that holds the first of its own
   * content still there (a cell of a table rebuilt as row blocks: the line with its text).
   */
  const keptInNarrow = (e: El): El | undefined => {
    for (const k of oldChildren(e)) {
      if (k.kind === "text") {
        const at = /\S/.test(k.raw) ? newTextIn.get(k) : undefined;
        if (at) return at;
      } else if (k.kind === "el") {
        const at = newPaths.has(k) ? k : (copies.get(k) ?? keptInNarrow(k));
        if (at) return at;
      }
    }
    return undefined;
  };
  /** The other way: the old element that held the first original content of a new element. */
  const keptInStandard = (e: El): El | undefined => {
    for (const k of e.children) {
      if (k.kind === "text") {
        const at = /\S/.test(k.raw) ? oldTextIn.get(k) : undefined;
        if (at) return at;
      } else if (k.kind === "el") {
        const s = sourceOf(k);
        const at = s.kind === "el" && oldPaths.has(s) ? s : keptInStandard(k);
        if (at) return at;
      }
    }
    return undefined;
  };
  // Where a removed element was, the first new element put in its place.
  const placeholder = new Map<El, El>();
  for (const [p, kids] of before.children) {
    if (!newPaths.has(p)) continue;
    const now = p.children;
    kids.forEach((k, i) => {
      if (k.kind !== "el" || newPaths.has(k)) return;
      // The last surviving sibling before it, then the first new element after that.
      let at = -1;
      for (let j = i - 1; j >= 0; j--) {
        const prev = kids[j] as Node;
        const where = now.indexOf(prev);
        if (where >= 0) {
          at = where;
          break;
        }
      }
      for (let j = at + 1; j < now.length; j++) {
        const n = now[j] as Node;
        if (kids.includes(n)) break;
        if (n.kind === "el" && !before.children.has(n)) {
          placeholder.set(k, n);
          break;
        }
      }
    });
  }

  const toNarrow = new Map<string, PathLink>();
  for (const [e, from] of oldPaths) {
    const target = newPaths.has(e) ? e : copies.get(e);
    let link: PathLink | undefined;
    if (target) {
      const to = newPaths.get(target) as string;
      const same = sameChildren(oldChildren(e), target.children, (x, y) => sourceOf(y) === x);
      link = { from, to, kind: same ? "same" : "reshaped" };
    } else {
      const up = before.parents.get(e);
      const parentLink = up ? implied(toNarrow, oldPaths.get(up) as string) : undefined;
      if (parentLink?.kind === "gone") {
        // Rewritten with its parent: where its own content went, else the parent's link.
        const kept = keptInNarrow(e);
        if (!kept) continue;
        link = { from, to: newPaths.get(kept) as string, kind: "gone" };
      } else {
        const ph = placeholder.get(e);
        link = {
          from,
          to: ph ? (newPaths.get(ph) as string) : (parentLink?.to ?? "body"),
          kind: "gone",
        };
      }
    }
    const now = implied(toNarrow, from);
    if (!now || now.to !== link.to || now.kind !== link.kind) toNarrow.set(from, link);
  }

  // The other way: new elements go to what they replaced, copies to their originals.
  const replaced = new Map<El, El>();
  for (const [old, ph] of placeholder) if (!replaced.has(ph)) replaced.set(ph, old);
  const toStandard = new Map<string, PathLink>();
  for (const [e, from] of newPaths) {
    const s = sourceOf(e);
    const source = s.kind === "el" && oldPaths.has(s) ? s : undefined;
    let link: PathLink | undefined;
    if (source) {
      const to = oldPaths.get(source) as string;
      const same = sameChildren(e.children, oldChildren(source), (x, y) => sourceOf(x) === y);
      link = { from, to, kind: same ? "same" : "reshaped" };
    } else {
      const parentLink = e.parent
        ? implied(toStandard, newPaths.get(e.parent) as string)
        : undefined;
      const was = replaced.get(e);
      if (!was && parentLink?.kind === "gone") {
        const kept = keptInStandard(e);
        if (!kept) continue;
        link = { from, to: oldPaths.get(kept) as string, kind: "gone" };
      } else
        link = {
          from,
          to: was ? (oldPaths.get(was) as string) : (parentLink?.to ?? "body"),
          kind: "gone",
        };
    }
    const now = implied(toStandard, from);
    if (!now || now.to !== link.to || now.kind !== link.kind) toStandard.set(from, link);
  }

  if (!toNarrow.size && !toStandard.size) return undefined;
  return { fragment, path, toNarrow: [...toNarrow.values()], toStandard: [...toStandard.values()] };
}
