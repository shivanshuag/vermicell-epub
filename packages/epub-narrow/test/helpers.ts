// Builds small EPUB 3 files for the tests, and reads results back.

import { strFromU8, strToU8, unzipSync, type Zippable, zipSync } from "fflate";
import { writePng } from "../src/png.ts";
import { type El, findAll, local, parseXml } from "../src/xml.ts";

export interface BookParts {
  /** Body markup per chapter. */
  chapters: string[];
  css?: string;
  /** Extra files under OEBPS/ (images). */
  files?: Record<string, Uint8Array>;
}

const mediaType = (p: string) =>
  p.endsWith(".png")
    ? "image/png"
    : p.endsWith(".jpg")
      ? "image/jpeg"
      : p.endsWith(".css")
        ? "text/css"
        : "application/octet-stream";

export function makeEpub(parts: BookParts): Uint8Array {
  const zip: Zippable = { mimetype: [strToU8("application/epub+zip"), { level: 0 }] };
  zip["META-INF/container.xml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
  );
  const items: string[] = [];
  const spine: string[] = [];
  parts.chapters.forEach((body, i) => {
    const name = `ch${i + 1}.xhtml`;
    zip[`OEBPS/${name}`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en" xml:lang="en">\n<head><title>Chapter ${i + 1}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>\n${body}\n</body>\n</html>\n`,
    );
    items.push(`<item id="c${i + 1}" href="${name}" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="c${i + 1}"/>`);
  });
  zip["OEBPS/style.css"] = strToU8(parts.css ?? "p { margin: 0; }\n");
  items.push(`<item id="css" href="style.css" media-type="text/css"/>`);
  for (const [p, data] of Object.entries(parts.files ?? {})) {
    zip[`OEBPS/${p}`] = data;
    items.push(
      `<item id="f-${p.replace(/[^a-z0-9]/gi, "-")}" href="${p}" media-type="${mediaType(p)}"/>`,
    );
  }
  zip["OEBPS/nav.xhtml"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol>${parts.chapters.map((_, i) => `<li><a href="ch${i + 1}.xhtml">Chapter ${i + 1}</a></li>`).join("")}</ol></nav></body></html>\n`,
  );
  items.push(
    `<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`,
  );
  zip["OEBPS/content.opf"] = strToU8(
    `<?xml version="1.0" encoding="UTF-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="uid">\n  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="uid">urn:uuid:00000000-0000-4000-8000-000000000000</dc:identifier><dc:title>Test</dc:title><dc:language>en</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata>\n  <manifest>\n    ${items.join("\n    ")}\n  </manifest>\n  <spine>${spine.join("")}</spine>\n</package>\n`,
  );
  return zipSync(zip);
}

export function files(epub: Uint8Array): Record<string, Uint8Array> {
  return unzipSync(epub);
}

export function chapter(epub: Uint8Array, n = 1): string {
  return strFromU8(files(epub)[`OEBPS/ch${n}.xhtml`] as Uint8Array);
}

export function body(epub: Uint8Array, n = 1): El {
  return findAll(parseXml(chapter(epub, n)).root, (e) => local(e) === "body")[0] as El;
}

/** A grey PNG of the given size with a darker band across the top row (to check turns). */
export function png(width: number, height: number): Uint8Array {
  const data = new Uint8Array(width * height).fill(200);
  for (let x = 0; x < width; x++) data[x] = 0;
  return writePng({ width, height, bpp: 1, data }, 0);
}
