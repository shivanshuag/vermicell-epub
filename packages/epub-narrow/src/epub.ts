// Reading and writing the EPUB container: the zip, the package document and its manifest.

import { strFromU8, strToU8, unzipSync, type Zippable, zipSync } from "fflate";
import { attr, type Doc, type El, el, findAll, local, parseXml, writeXml } from "./xml.ts";

export interface ManifestItem {
  id: string;
  /** Path inside the zip. */
  path: string;
  mediaType: string;
  properties: string[];
}

export interface Epub {
  /** Zip entries in their original order. */
  files: Map<string, Uint8Array>;
  opfPath: string;
  opf: Doc;
  items: ManifestItem[];
  /** Manifest ids in spine order. */
  spine: string[];
  /** 2 or 3, from the package version. */
  version: number;
}

export const dirOf = (p: string) => p.slice(0, p.lastIndexOf("/") + 1);

/** Resolves `href` (relative to the file at `from`) to a zip path, without any fragment. */
export function resolvePath(from: string, href: string): string {
  const clean = decodeURIComponentSafe(href.split("#")[0]?.split("?")[0] ?? "");
  if (/^[a-z][a-z0-9+.-]*:/i.test(clean)) return clean;
  const parts = (clean.startsWith("/") ? clean.slice(1) : dirOf(from) + clean).split("/");
  const out: string[] = [];
  for (const p of parts) {
    if (p === "..") out.pop();
    else if (p !== "." && p !== "") out.push(p);
  }
  return out.join("/");
}

/** `to` as an href relative to the file at `from`. */
export function relativeHref(from: string, to: string): string {
  const a = dirOf(from).split("/").filter(Boolean);
  const b = to.split("/");
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  return [...a.slice(i).map(() => ".."), ...b.slice(i)].join("/");
}

function decodeURIComponentSafe(s: string): string {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

export function readEpub(bytes: Uint8Array): Epub {
  const raw = unzipSync(bytes);
  const files = new Map<string, Uint8Array>(Object.entries(raw));
  const container = files.get("META-INF/container.xml");
  if (!container) throw new Error("not an EPUB: no META-INF/container.xml");
  const rootfile = findAll(parseXml(strFromU8(container)).root, (e) => local(e) === "rootfile")[0];
  const opfPath = rootfile ? attr(rootfile, "full-path") : undefined;
  const opfBytes = opfPath ? files.get(opfPath) : undefined;
  if (!opfPath || !opfBytes) throw new Error("not an EPUB: no package document");
  const opf = parseXml(strFromU8(opfBytes));
  const items: ManifestItem[] = findAll(opf.root, (e) => local(e) === "item").map((e) => ({
    id: attr(e, "id") ?? "",
    path: resolvePath(opfPath, attr(e, "href") ?? ""),
    mediaType: attr(e, "media-type") ?? "",
    properties: (attr(e, "properties") ?? "").split(/\s+/).filter(Boolean),
  }));
  const spine = findAll(opf.root, (e) => local(e) === "itemref").map((e) => attr(e, "idref") ?? "");
  const version = Number.parseFloat(attr(opf.root, "version") ?? "3") >= 3 ? 3 : 2;
  return { files, opfPath, opf, items, spine, version };
}

/** Adds a manifest item for a new file (written by `writeEpub`). */
export function addItem(epub: Epub, path: string, mediaType: string, bytes: Uint8Array): void {
  const manifest = findAll(epub.opf.root, (e) => local(e) === "manifest")[0] as El | undefined;
  if (!manifest) throw new Error("no manifest");
  let id = path.replace(/^.*\//, "").replace(/[^A-Za-z0-9_.-]/g, "-");
  if (!/^[A-Za-z_]/.test(id)) id = `x-${id}`;
  while (epub.items.some((i) => i.id === id)) id = `${id}-1`;
  const prefix = manifest.name.includes(":")
    ? manifest.name.slice(0, manifest.name.indexOf(":") + 1)
    : "";
  const item = el(`${prefix}item`, {
    id,
    href: relativeHref(epub.opfPath, path),
    "media-type": mediaType,
  });
  item.selfClosing = true;
  manifest.children.push({ kind: "text", raw: "\n    ", parent: manifest });
  item.parent = manifest;
  manifest.children.push(item);
  manifest.children.push({ kind: "text", raw: "\n  ", parent: manifest });
  epub.items.push({ id, path, mediaType, properties: [] });
  epub.files.set(path, bytes);
}

export function writeEpub(epub: Epub): Uint8Array {
  epub.files.set(epub.opfPath, strToU8(writeXml(epub.opf)));
  const zip: Zippable = {};
  // The mimetype first and stored, as the OCF spec asks.
  zip.mimetype = [strToU8("application/epub+zip"), { level: 0 }];
  for (const [path, data] of epub.files) {
    if (path === "mimetype" || path.endsWith("/")) continue;
    const stored = /\.(jpe?g|png|gif|webp|woff2?|mp3|mp4)$/i.test(path);
    zip[path] = [data, { level: stored ? 0 : 9 }];
  }
  // A fixed time on every entry, so the same book always gives the same bytes.
  return zipSync(zip, { mtime: new Date(1980, 0, 1) });
}
