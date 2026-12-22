import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { sampleBook } from "../../test/book.ts";
import { epubcheck, hasEpubcheck } from "../../test/epubcheck.ts";
import { grayPng } from "../../test/pdf.ts";
import type { Block } from "../types.ts";
import { updateEpubMetadata } from "./update.ts";
import { stylesheet, writeEpub, zipEpub } from "./writer.ts";
import { entry, readZip } from "./zip.ts";

const files = (epub: Uint8Array) => unzipSync(epub);
const text = (epub: Uint8Array, path: string) => strFromU8(files(epub)[path] as Uint8Array);

/** Reads the local file headers in order: [name, compression method]. */
function zipEntries(zip: Uint8Array): Array<[string, number]> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const out: Array<[string, number]> = [];
  let at = 0;
  while (view.getUint32(at, true) === 0x04034b50) {
    const method = view.getUint16(at + 8, true);
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    out.push([strFromU8(zip.subarray(at + 30, at + 30 + nameLength)), method]);
    at += 30 + nameLength + extra + size;
  }
  return out;
}

describe("EPUB writer", () => {
  it("puts an uncompressed mimetype first, at the fixed offset readers expect", () => {
    const epub = writeEpub(sampleBook());
    const entries = zipEntries(epub);
    expect(entries[0]).toEqual(["mimetype", 0]);
    expect(strFromU8(epub.subarray(30, 38))).toBe("mimetype");
    expect(strFromU8(epub.subarray(38, 58))).toBe("application/epub+zip");
    expect(entries.map(([name]) => name)).toContain("META-INF/container.xml");
  });

  it("is deterministic", () => {
    expect(writeEpub(sampleBook())).toEqual(writeEpub(sampleBook()));
  });

  it("writes full metadata with fixed ids, series both ways, and the cover (W-98, W-112)", () => {
    const opf = text(writeEpub(sampleBook()), "OEBPS/content.opf");
    expect(opf).toContain('unique-identifier="pub-id"');
    expect(opf).toContain(
      '<dc:identifier id="pub-id">urn:uuid:6f1c3a2e-7b4d-5e8f-9a0b-1c2d3e4f5a6b</dc:identifier>',
    );
    expect(opf).toContain('<dc:identifier id="isbn">urn:isbn:9780000000002</dc:identifier>');
    expect(opf).toContain('<dc:title id="title">A Tale of Two Tests</dc:title>');
    expect(opf).toContain('<meta refines="#title" property="title-type">main</meta>');
    expect(opf).toContain('<meta refines="#title" property="file-as">Tale of Two Tests, A</meta>');
    expect(opf).toContain('<dc:creator id="creator-1">Ann Author</dc:creator>');
    expect(opf).toContain('<meta refines="#creator-1" property="file-as">Author, Ann</meta>');
    expect(opf).toContain(
      '<meta refines="#creator-2" property="role" scheme="marc:relators">trl</meta>',
    );
    expect(opf).toContain('<dc:language id="lang">en</dc:language>');
    expect(opf).toContain("<dc:date>1859</dc:date>");
    expect(opf).toContain("<dc:rights>Public domain</dc:rights>");
    expect(opf).toContain('<meta property="belongs-to-collection" id="series">Test Series</meta>');
    expect(opf).toContain('<meta refines="#series" property="collection-type">series</meta>');
    expect(opf).toContain('<meta refines="#series" property="group-position">2</meta>');
    expect(opf).toContain('<meta name="calibre:series" content="Test Series"/>');
    expect(opf).toContain('<meta name="calibre:series_index" content="2"/>');
    expect(opf).toContain('<meta property="dcterms:modified">2020-01-02T03:04:05Z</meta>');
    expect(opf).not.toMatch(/opf:(role|file-as)/);
    expect(opf).toContain(
      '<item id="cover-image" href="images/cover.png" media-type="image/png" properties="cover-image"/>',
    );
    expect(opf).toContain('<meta name="cover" content="cover-image"/>');
    expect(opf).toMatch(/<spine toc="ncx">\s*<itemref idref="cover" linear="yes"\/>/);
    expect(opf).toMatch(
      /<reference type="cover"[^>]*\/>\s*<reference type="toc"[^>]*\/>\s*<\/guide>/,
    );
    // W-105: no "start here" reference; a reader opens at the first page.
    expect(opf).not.toContain('type="text"');
  });

  it("keeps the book title out of chapter, nav and cover pages (W-112)", () => {
    const epub = writeEpub(sampleBook());
    for (const path of ["OEBPS/ch001.xhtml", "OEBPS/nav.xhtml", "OEBPS/cover.xhtml"]) {
      expect(text(epub, path)).not.toContain("A Tale of Two Tests");
    }
    expect(text(epub, "OEBPS/toc.ncx")).toContain("<docAuthor><text>Bo Writer</text></docAuthor>");
  });

  it("writes a nav with toc, page-list and landmarks, and an NCX with a pageList", () => {
    const epub = writeEpub(sampleBook());
    const nav = text(epub, "OEBPS/nav.xhtml");
    expect(nav).toContain('epub:type="toc"');
    expect(nav).toContain('epub:type="page-list"');
    expect(nav).toContain('epub:type="landmarks"');
    expect(nav).toMatch(
      /<a epub:type="cover" href="cover.xhtml">[\s\S]*<a epub:type="toc"[^<]*<\/a><\/li>\s*<\/ol>/,
    );
    expect(nav).not.toContain('epub:type="bodymatter"');
    const ncx = text(epub, "OEBPS/toc.ncx");
    expect(ncx).toContain("<pageList>");
    expect(ncx).toContain("ch002.xhtml#page-2");
  });

  it("escapes text and links notes both ways", () => {
    const ch = text(writeEpub(sampleBook()), "OEBPS/ch001.xhtml");
    expect(ch).toContain("best of times &amp; the <i>worst</i>");
    expect(ch).toContain("A note &lt;with&gt; markup.");
    expect(ch).toContain('epub:type="noteref"');
    expect(ch).toContain('epub:type="footnote"');
    expect(ch).toContain(
      '<span epub:type="pagebreak" role="doc-pagebreak" id="page-1" aria-label="1"/>',
    );
  });

  it("leaves body text sizes, indents and margins to the reader", () => {
    const css = stylesheet();
    const bodyRules = css.match(/(^|\n)\s*(body|p)\s*\{[^}]*\}/g) ?? [];
    for (const rule of bodyRules)
      expect(rule).not.toMatch(/font-size|text-indent|margin|padding|line-height/);
    expect(css).not.toMatch(/font-family|justify|line-height|\d(px|pt)\b|#[0-9a-f]{3}|color/i);
    // W-922: headings get only a ragged alignment, ahead of .center so a centred one stays so.
    const heads = css.match(/(^|\n)\s*h[1-6]\b[^{]*\{[^}]*\}/g) ?? [];
    for (const rule of heads) expect(rule).toMatch(/\{ text-align: left; \}$/);
  });

  it("sets headings ragged, never justified (W-922)", () => {
    const css = stylesheet();
    expect(css).toMatch(/h1, h2, h3, h4, h5, h6, \.heading-like \{ text-align: left; \}/);
    expect(css.indexOf("h1, h2")).toBeLessThan(css.indexOf(".center {"));
  });

  it.skipIf(!hasEpubcheck)("passes EPUBCheck", async () => {
    expect(await epubcheck(writeEpub(sampleBook()))).toEqual([]);
    expect(await epubcheck(writeEpub(sampleBook({ cover: undefined, pageList: [] })))).toEqual([]);
  });
});

describe("W-1611 a chapter with MathML", () => {
  const book = () => {
    const base = sampleBook();
    const [first, ...rest] = base.chapters;
    if (!first) throw new Error("sample book has no chapters");
    const equation: Block = {
      kind: "figure",
      id: "e1",
      pageIndex: 0,
      imageId: "eq1",
      width: 1,
      alt: "Equation (1): a over b",
      float: "equation",
      widthEm: 4,
      number: "1",
      mathml:
        '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block"><mfrac><mi>a</mi><mi>b</mi></mfrac></math>',
    };
    return sampleBook({
      chapters: [{ ...first, blocks: [...first.blocks, equation] }, ...rest],
      images: { eq1: { href: "images/p1-1.png", mediaType: "image/png", bytes: grayPng(40, 12) } },
    });
  };

  it("marks only that chapter as holding MathML (EPUB 3 manifest property)", () => {
    const opf = text(writeEpub(book()), "OEBPS/content.opf");
    expect(opf).toContain(
      '<item id="ch001" href="ch001.xhtml" media-type="application/xhtml+xml" properties="mathml"/>',
    );
    expect(opf).toContain(
      '<item id="ch002" href="ch002.xhtml" media-type="application/xhtml+xml"/>',
    );
  });

  it("writes no mathml property for a book without MathML", () => {
    expect(text(writeEpub(sampleBook()), "OEBPS/content.opf")).not.toContain('"mathml"');
  });

  it.skipIf(!hasEpubcheck)("passes EPUBCheck", async () => {
    expect(await epubcheck(writeEpub(book()))).toEqual([]);
  });
});

describe("updateEpubMetadata (W-113)", () => {
  it("changes the metadata and keeps the rest byte for byte", () => {
    const before = writeEpub(sampleBook());
    const after = updateEpubMetadata(before, {
      title: "A New Title",
      authors: [{ name: "Cy Editor", role: "edt" }],
      series: { name: "Other Series", index: 1.5 },
      description: null,
    });
    const opf = text(after, "OEBPS/content.opf");
    expect(opf).toContain('<dc:title id="title">A New Title</dc:title>');
    expect(opf).not.toContain("A Tale of Two Tests");
    expect(opf).toContain(
      '<meta refines="#creator-1" property="role" scheme="marc:relators">edt</meta>',
    );
    expect(opf).not.toContain("Ann Author");
    expect(opf).toContain('<meta name="calibre:series_index" content="1.5"/>');
    expect(opf).not.toContain("A book used by the tests.");
    // Untouched fields, the unique identifier and the modified date survive.
    expect(opf).toContain(
      '<dc:identifier id="pub-id">urn:uuid:6f1c3a2e-7b4d-5e8f-9a0b-1c2d3e4f5a6b</dc:identifier>',
    );
    expect(opf).toContain("urn:isbn:9780000000002");
    expect(opf).toContain("<dc:publisher>Nobody</dc:publisher>");
    expect(opf).toContain("2020-01-02T03:04:05Z");
    expect(opf.match(/<dc:title\b/g)).toHaveLength(1);
    expect(text(after, "OEBPS/toc.ncx")).toContain(
      "<docTitle><text>A New Title</text></docTitle>\n<docAuthor><text>Cy Editor</text></docAuthor>",
    );

    const raw = (zip: Uint8Array) => new Map(readZip(zip).map((e) => [e.name, e.raw]));
    const old = raw(before);
    for (const [name, bytes] of raw(after)) {
      if (name.endsWith(".opf") || name.endsWith(".ncx")) continue;
      expect(bytes, name).toEqual(old.get(name));
    }
    expect(zipEntries(after)[0]).toEqual(["mimetype", 0]);
  });

  it("is deterministic and leaves the input alone", () => {
    const before = writeEpub(sampleBook());
    const copy = before.slice();
    const a = updateEpubMetadata(before, { title: "X" });
    expect(updateEpubMetadata(before, { title: "X" })).toEqual(a);
    expect(before).toEqual(copy);
  });

  it("keeps unknown meta elements", () => {
    const epub = updateEpubMetadata(writeEpub(sampleBook()), { title: "Y" });
    const files = unzipSync(epub);
    const opfPath = "OEBPS/content.opf";
    files[opfPath] = new TextEncoder().encode(
      strFromU8(files[opfPath] as Uint8Array).replace(
        "</metadata>",
        '<meta property="custom:thing">kept</meta>\n</metadata>',
      ),
    );
    const tweaked = zipEpub(Object.entries(files).map(([name, data]) => entry(name, data)));
    expect(text(updateEpubMetadata(tweaked, { title: "Z" }), opfPath)).toContain(
      '<meta property="custom:thing">kept</meta>',
    );
  });

  it("changes the language on every XHTML root and nowhere else", () => {
    const after = updateEpubMetadata(writeEpub(sampleBook()), { language: "fr" });
    const ch = text(after, "OEBPS/ch001.xhtml");
    expect(ch).toContain('lang="fr" xml:lang="fr"');
    expect(ch).toBe(
      text(writeEpub(sampleBook()), "OEBPS/ch001.xhtml").replace(
        'lang="en" xml:lang="en"',
        'lang="fr" xml:lang="fr"',
      ),
    );
    expect(text(after, "OEBPS/content.opf")).toContain('<dc:language id="lang">fr</dc:language>');
  });

  it("adds, replaces and removes the cover", () => {
    const png = sampleBook().cover?.bytes as Uint8Array;
    const added = updateEpubMetadata(writeEpub(sampleBook({ cover: undefined })), { cover: png });
    const opf = text(added, "OEBPS/content.opf");
    expect(opf).toContain('properties="cover-image"');
    expect(opf).toContain('<meta name="cover" content="cover-image"/>');
    expect(opf).toMatch(/<spine toc="ncx">\s*<itemref idref="cover" linear="yes"\/>/);
    expect(files(added)["OEBPS/cover.xhtml"]).toBeDefined();

    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
    const replaced = updateEpubMetadata(added, { cover: jpeg });
    expect(files(replaced)["OEBPS/images/cover.jpg"]).toEqual(jpeg);
    expect(files(replaced)["OEBPS/images/cover.png"]).toBeUndefined();
    expect(text(replaced, "OEBPS/cover.xhtml")).toContain('src="images/cover.jpg"');

    const removed = updateEpubMetadata(added, { cover: null });
    expect(text(removed, "OEBPS/content.opf")).not.toMatch(/cover/);
    expect(files(removed)["OEBPS/cover.xhtml"]).toBeUndefined();
  });

  it("throws on bad input", () => {
    expect(() => updateEpubMetadata(new Uint8Array([1, 2, 3]), { title: "X" })).toThrow();
    expect(() =>
      updateEpubMetadata(writeEpub(sampleBook()), { cover: new Uint8Array([1, 2, 3]) }),
    ).toThrow(/JPEG or PNG/);
  });

  it.skipIf(!hasEpubcheck)("still passes EPUBCheck", async () => {
    const png = sampleBook().cover?.bytes as Uint8Array;
    const added = updateEpubMetadata(writeEpub(sampleBook({ cover: undefined })), {
      title: "Renamed",
      cover: png,
      language: "fr",
      subtitle: "A Subtitle",
    });
    expect(await epubcheck(added)).toEqual([]);
    expect(
      await epubcheck(updateEpubMetadata(writeEpub(sampleBook()), { cover: null, series: null })),
    ).toEqual([]);
  });
});
