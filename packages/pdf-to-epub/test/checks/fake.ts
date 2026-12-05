// Small hand-written EPUBs and PDF facts for the checks' unit tests.

import { strToU8, zipSync } from "fflate";
import { type Book, readBook } from "./epub.ts";
import type { PdfFacts, PdfLine } from "./pdf.ts";

export interface FakeEpub {
  /** Body XHTML of each chapter, in spine order (files ch1.xhtml, ch2.xhtml, …). */
  chapters: string[];
  /** The contents list's `<ol>…</ol>`. */
  toc?: string;
  /** Page list `<li>` items. */
  pages?: string[];
  /** Landmark `<li>` items; defaults to cover and toc. */
  landmarks?: string[];
}

const doc = (body: string) =>
  `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>t</title></head><body>${body}</body></html>`;

export function fakeEpub(f: FakeEpub): Uint8Array {
  const files: Record<string, Uint8Array> = {
    mimetype: strToU8("application/epub+zip"),
    "META-INF/container.xml": strToU8(
      `<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`,
    ),
  };
  const items = f.chapters.map(
    (_, i) => `<item id="c${i + 1}" href="ch${i + 1}.xhtml" media-type="application/xhtml+xml"/>`,
  );
  const spine = f.chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`);
  files["OEBPS/content.opf"] = strToU8(
    `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata/><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>${items.join("")}</manifest><spine><itemref idref="cover"/>${spine.join("")}</spine></package>`,
  );
  files["OEBPS/cover.xhtml"] = strToU8(doc(`<div class="cover"><img src="c.jpg" alt=""/></div>`));
  f.chapters.forEach((c, i) => {
    files[`OEBPS/ch${i + 1}.xhtml`] = strToU8(doc(c));
  });
  const marks = f.landmarks ?? [
    `<li><a epub:type="cover" href="cover.xhtml">Cover</a></li>`,
    `<li><a epub:type="toc" href="nav.xhtml#toc">Contents</a></li>`,
  ];
  files["OEBPS/nav.xhtml"] = strToU8(
    doc(
      `<nav epub:type="toc" id="toc"><h1>Contents</h1>${f.toc ?? "<ol></ol>"}</nav>` +
        (f.pages
          ? `<nav epub:type="page-list" id="page-list"><ol>${f.pages.join("")}</ol></nav>`
          : "") +
        `<nav epub:type="landmarks" id="landmarks"><ol>${marks.join("")}</ol></nav>`,
    ),
  );
  return zipSync(files);
}

export const fakeBook = (f: FakeEpub): Book => readBook(fakeEpub(f));

/** A PDF page of lines: each [text, x, right, y]. */
export function fakePdf(
  pages: Array<Array<[string, number, number, number]>>,
  outline: string[] = [],
): PdfFacts {
  return {
    outline,
    pages: pages.map((lines, index) => ({
      index,
      width: 600,
      height: 800,
      lines: lines.map(([text, x, right, y]): PdfLine => ({ text, x, right, y, size: 10 })),
    })),
  };
}

/** A body page: `n` full-width lines from x 72 to 528, starting at y 100. */
export const bodyLines = (n: number, text = "Lorem ipsum dolor sit amet consectetur") =>
  Array.from({ length: n }, (_, i): [string, number, number, number] => [
    `${text} ${i}`,
    72,
    528,
    100 + 14 * i,
  ]);
