// The content documents of an EPUB in reading order, without inflating anything else.

import { strFromU8, unzipSync } from "fflate";
import { resolvePath } from "./epub.ts";
import { attr, findAll, local, parseXml } from "./xml.ts";

export interface SpineDocument {
  /** Zip path. */
  path: string;
  /** As stored (inflated). */
  bytes: Uint8Array;
}

export function readSpine(epub: Uint8Array): SpineDocument[] {
  const meta = unzipSync(epub, {
    filter: (f) => f.name === "META-INF/container.xml" || f.name.toLowerCase().endsWith(".opf"),
  });
  const container = meta["META-INF/container.xml"];
  if (!container) throw new Error("not an EPUB: no META-INF/container.xml");
  const rootfile = findAll(parseXml(strFromU8(container)).root, (e) => local(e) === "rootfile")[0];
  const opfPath = rootfile ? attr(rootfile, "full-path") : undefined;
  const opfBytes = opfPath ? meta[opfPath] : undefined;
  if (!opfPath || !opfBytes) throw new Error("not an EPUB: no package document");
  const opf = parseXml(strFromU8(opfBytes)).root;
  const hrefs = new Map<string, string>();
  for (const e of findAll(opf, (e) => local(e) === "item"))
    hrefs.set(attr(e, "id") ?? "", resolvePath(opfPath, attr(e, "href") ?? ""));
  const paths = findAll(opf, (e) => local(e) === "itemref").map(
    (e) => hrefs.get(attr(e, "idref") ?? "") ?? "",
  );
  const wanted = new Set(paths);
  const files = unzipSync(epub, { filter: (f) => wanted.has(f.name) });
  return paths.map((path) => ({ path, bytes: files[path] ?? new Uint8Array() }));
}
