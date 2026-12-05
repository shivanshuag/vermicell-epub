// Reads an EPUB 3 into what the checks need: spine documents, the nav (contents, page list,
// landmarks) and every element by id. Works on any EPUB 3, ours or html-to-epub's.

import { strFromU8, unzipSync } from "fflate";
import { type El, find, findAll, local, parseXml, textOf, walk } from "./xml.ts";

export interface NavEntry {
  label: string;
  href: string;
  /** Resolved: spine-relative path and fragment. */
  path: string;
  fragment?: string;
  depth: number;
  children: NavEntry[];
}

export interface Doc {
  path: string;
  root: El;
  body: El;
}

export interface Book {
  docs: Doc[];
  /** Spine order (paths). */
  spine: string[];
  navPath?: string;
  toc: NavEntry[];
  pageList: NavEntry[];
  landmarks: Array<NavEntry & { type: string }>;
  /** `path#id` → element. */
  ids: Map<string, El>;
  /** Element → document it is in. */
  docOf: Map<El, Doc>;
  /** Every file in the zip. */
  files: Set<string>;
  /** The OPF guide's reference types (EPUB 2). */
  guide: string[];
}

export const BLOCK_TAGS = new Set([
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "div",
  "blockquote",
  "figcaption",
  "pre",
  "td",
  "th",
  "dt",
  "dd",
  "aside",
  "section",
  "figure",
  "nav",
  "table",
  "tr",
  "ol",
  "ul",
  "dl",
  "body",
  "header",
  "footer",
  "article",
  "main",
]);

export const headingLevel = (el: El) => {
  const m = /^h([1-6])$/.exec(local(el.tag));
  return m ? Number(m[1]) : 0;
};

function dirOf(path: string) {
  const i = path.lastIndexOf("/");
  return i < 0 ? "" : path.slice(0, i + 1);
}

/** Resolves `href` against the file at `from` (zip paths). */
export function resolveHref(from: string, href: string): { path: string; fragment?: string } {
  const [raw = "", frag] = href.split("#", 2) as [string, string | undefined];
  const file = decodeURIComponent(raw);
  if (!file) return { path: from, fragment: frag };
  const parts = (dirOf(from) + file).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return { path: out.join("/"), fragment: frag ? decodeURIComponent(frag) : undefined };
}

export const isExternal = (href: string) => /^[a-z][a-z0-9+.-]*:/i.test(href);

export function readBook(bytes: Uint8Array): Book {
  const zip = unzipSync(bytes);
  const text = (p: string) => {
    const f = zip[p];
    return f ? strFromU8(f) : undefined;
  };
  const container = parseXml(text("META-INF/container.xml") ?? "");
  const opfPath = find(container, (e) => local(e.tag) === "rootfile")?.attrs["full-path"] ?? "";
  const opf = parseXml(text(opfPath) ?? "");
  const manifest = new Map<string, { href: string; props: string; type: string }>();
  for (const item of findAll(opf, (e) => local(e.tag) === "item")) {
    manifest.set(item.attrs.id ?? "", {
      href: resolveHref(opfPath, item.attrs.href ?? "").path,
      props: item.attrs.properties ?? "",
      type: item.attrs["media-type"] ?? "",
    });
  }
  const spine = findAll(opf, (e) => local(e.tag) === "itemref")
    .map((r) => manifest.get(r.attrs.idref ?? "")?.href)
    .filter((p): p is string => !!p);
  const navPath = [...manifest.values()].find((m) => m.props.split(/\s+/).includes("nav"))?.href;

  const docs: Doc[] = [];
  const ids = new Map<string, El>();
  const docOf = new Map<El, Doc>();
  const load = (path: string) => {
    const src = text(path);
    if (src === undefined) return undefined;
    const root = parseXml(src);
    const body = find(root, (e) => local(e.tag) === "body") ?? root;
    const doc = { path, root, body };
    for (const e of walk(root)) {
      docOf.set(e, doc);
      if (e.attrs.id) ids.set(`${path}#${e.attrs.id}`, e);
    }
    return doc;
  };
  for (const p of spine) {
    const d = load(p);
    if (d) docs.push(d);
  }
  let navDoc = docs.find((d) => d.path === navPath);
  if (!navDoc && navPath) navDoc = load(navPath);

  const navOf = (type: string) =>
    navDoc
      ? find(
          navDoc.root,
          (e) => local(e.tag) === "nav" && (e.attrs["epub:type"] ?? "").split(/\s+/).includes(type),
        )
      : undefined;
  const entries = (ol: El | undefined, depth: number): NavEntry[] => {
    if (!ol || !navPath) return [];
    const out: NavEntry[] = [];
    for (const li of ol.children) {
      if (typeof li === "string" || local(li.tag) !== "li") continue;
      const a = li.children.find(
        (c): c is El => typeof c !== "string" && ["a", "span"].includes(local(c.tag)),
      );
      const sub = li.children.find((c): c is El => typeof c !== "string" && local(c.tag) === "ol");
      const href = a?.attrs.href ?? "";
      const r = href ? resolveHref(navPath, href) : { path: "", fragment: undefined };
      out.push({
        label: a ? norm(textOf(a)) : "",
        href,
        path: r.path,
        fragment: r.fragment,
        depth,
        children: entries(sub, depth + 1),
      });
    }
    return out;
  };
  const firstOl = (nav: El | undefined) =>
    nav?.children.find((c): c is El => typeof c !== "string" && local(c.tag) === "ol");
  const toc = entries(firstOl(navOf("toc")), 1);
  const pageList = entries(firstOl(navOf("page-list")), 1);
  const landmarkNav = navOf("landmarks");
  const landmarks = landmarkNav
    ? findAll(landmarkNav, (e) => local(e.tag) === "a").map((a) => {
        const r = resolveHref(navPath ?? "", a.attrs.href ?? "");
        return {
          label: norm(textOf(a)),
          href: a.attrs.href ?? "",
          path: r.path,
          fragment: r.fragment,
          depth: 1,
          children: [],
          type: a.attrs["epub:type"] ?? "",
        };
      })
    : [];
  return {
    docs,
    spine,
    navPath,
    toc,
    pageList,
    landmarks,
    ids,
    docOf,
    files: new Set(Object.keys(zip)),
    guide: findAll(opf, (e) => local(e.tag) === "reference").map((e) => e.attrs.type ?? ""),
  };
}

/** Collapses white space. */
export const norm = (s: string) => s.replace(/\s+/g, " ").trim();
/** Letters and digits only, lower case, NFKC: for matching labels to headings. */
export const key = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** All entries of a nav tree, in order. */
export const flatten = (list: NavEntry[]): NavEntry[] =>
  list.flatMap((e) => [e, ...flatten(e.children)]);

/** The element a resolved (path, fragment) lands on: the element by id, or the file's body. */
export function target(book: Book, path: string, fragment?: string): El | undefined {
  if (fragment) return book.ids.get(`${path}#${fragment}`);
  return book.docs.find((d) => d.path === path)?.body;
}

/** Document order across the spine: [spine index, element index in document]. */
export function orderOf(book: Book): Map<El, number> {
  const order = new Map<El, number>();
  let n = 0;
  for (const d of book.docs) for (const e of walk(d.root)) order.set(e, n++);
  return order;
}

/** Every heading element in book order. */
export function headings(book: Book): El[] {
  return book.docs
    .filter((d) => d.path !== book.navPath)
    .flatMap((d) => findAll(d.body, (e) => headingLevel(e) > 0));
}
