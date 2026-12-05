// Navigation: nav.xhtml (EPUB 3: contents, page list, landmarks) and toc.ncx for older
// Kindle and Kobo firmware (W-87, W-88).

import type { BookMetadata } from "../types.ts";
import { contentsLabel } from "./labels.ts";
import type { Landmark, NavPoint, PageTarget } from "./model.ts";
import { identifierValue } from "./opf.ts";

export { NAV_TITLE } from "./labels.ts";

import { escapeXml, xhtmlDocument } from "./xhtml.ts";

export function navXhtml(opts: {
  metadata: BookMetadata;
  toc: NavPoint[];
  pageList: PageTarget[];
  landmarks: Landmark[];
  stylesheet: string;
}): string {
  const list = (points: NavPoint[]): string =>
    `<ol>\n${points
      .map((p) => {
        const children = p.children.length ? `\n${list(p.children)}` : "";
        return `<li><a href="${escapeXml(p.href)}">${escapeXml(p.label)}</a>${children}</li>`;
      })
      .join("\n")}\n</ol>`;
  const navTitle = contentsLabel(opts.metadata.language);
  const sections = [
    `<nav epub:type="toc" id="toc" role="doc-toc">\n<h1>${escapeXml(navTitle)}</h1>\n${list(opts.toc)}\n</nav>`,
  ];
  if (opts.pageList.length) {
    const pages = opts.pageList
      .map((p) => `<li><a href="${escapeXml(p.href)}">${escapeXml(p.label)}</a></li>`)
      .join("\n");
    sections.push(
      `<nav epub:type="page-list" id="page-list" role="doc-pagelist" hidden="hidden">\n<h1>Pages</h1>\n<ol>\n${pages}\n</ol>\n</nav>`,
    );
  }
  if (opts.landmarks.length) {
    const marks = opts.landmarks
      .map(
        (l) =>
          `<li><a epub:type="${l.type}" href="${escapeXml(l.href)}">${escapeXml(l.label)}</a></li>`,
      )
      .join("\n");
    sections.push(
      `<nav epub:type="landmarks" id="landmarks" hidden="hidden">\n<h1>Landmarks</h1>\n<ol>\n${marks}\n</ol>\n</nav>`,
    );
  }
  return xhtmlDocument({
    // W-112: no book title or author outside the OPF and NCX, so updates stay small.
    title: navTitle,
    language: opts.metadata.language,
    body: sections.join("\n"),
    stylesheet: opts.stylesheet,
  });
}

export function ncxXml(opts: {
  metadata: BookMetadata;
  toc: NavPoint[];
  pageList: PageTarget[];
}): string {
  // Entries that point at the same place share a play order; the order follows the toc, then
  // the pages, which is what readers use it for (a stable sequence).
  const orders = new Map<string, number>();
  const order = (href: string) => {
    let n = orders.get(href);
    if (n === undefined) {
      n = orders.size + 1;
      orders.set(href, n);
    }
    return n;
  };
  let depth = 0;
  let counter = 0;
  const points = (list: NavPoint[], level: number): string =>
    list
      .map((p) => {
        depth = Math.max(depth, level);
        const id = `nav-${++counter}`;
        const children = p.children.length ? `\n${points(p.children, level + 1)}` : "";
        return `<navPoint id="${id}" playOrder="${order(p.href)}"><navLabel><text>${escapeXml(p.label)}</text></navLabel><content src="${escapeXml(p.href)}"/>${children}</navPoint>`;
      })
      .join("\n");
  const navMap = points(opts.toc, 1);
  const pageList = opts.pageList.length
    ? `\n<pageList>\n<navLabel><text>Pages</text></navLabel>\n${opts.pageList
        .map((p, i) => {
          const type = /^[ivxlcdm]+$/i.test(p.label) ? "front" : "normal";
          return `<pageTarget id="pt-${i + 1}" type="${type}" value="${i + 1}" playOrder="${order(p.href)}"><navLabel><text>${escapeXml(p.label)}</text></navLabel><content src="${escapeXml(p.href)}"/></pageTarget>`;
        })
        .join("\n")}\n</pageList>`
    : "";
  const uid = escapeXml(identifierValue({ scheme: "uuid", value: opts.metadata.uuid }));
  const maxPage = opts.pageList.reduce((max, p) => Math.max(max, Number(p.label) || 0), 0);
  return `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${escapeXml(opts.metadata.language)}">
<head>
<meta name="dtb:uid" content="${uid}"/>
<meta name="dtb:depth" content="${Math.max(1, depth)}"/>
<meta name="dtb:totalPageCount" content="${opts.pageList.length}"/>
<meta name="dtb:maxPageNumber" content="${maxPage}"/>
</head>
${ncxDocTitle(opts.metadata)}
<navMap>
${navMap}
</navMap>${pageList}
</ncx>
`;
}

/** The NCX's copy of the title and authors; `updateEpubMetadata` rewrites exactly this. */
export function ncxDocTitle(m: BookMetadata): string {
  const authors = m.authors
    .map((a) => `\n<docAuthor><text>${escapeXml(a.name)}</text></docAuthor>`)
    .join("");
  return `<docTitle><text>${escapeXml(m.title)}</text></docTitle>${authors}`;
}
