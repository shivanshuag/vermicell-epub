import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import { updateEpubMetadata } from "../src/epub/update.ts";
import { convertPdf } from "../src/index.ts";
import { sampleBook } from "./book.ts";
import { epubcheck, hasEpubcheck } from "./epubcheck.ts";
import { extractor, makePdf, type PageSpec } from "./pdf.ts";

const article = {
  texts: [
    "Early in the morning we left the station in search of a quiet path.",
    "The road curved past a meadow where the ponies had gathered.",
    "Our small party followed the river, looking for a bridge to cross.",
    "Just after noon we reached a barn near the edge of the woods.",
    "Above the ridge a group of crows circled in the clear blue air.",
  ].map((text, i) => ({ text, x: 48, y: 95 + i * 16, size: 11 })),
};
const short = { texts: [{ text: "A walk in spring", x: 60, y: 80, size: 28 }] };
const cover = sampleBook().cover?.bytes;
async function build(first: PageSpec, caller = false) {
  const pdf = await makePdf([
    first,
    { texts: [{ text: "On the following day we visited the farm.", x: 48, y: 95 }] },
  ]);
  const result = await convertPdf(pdf, { extractor, metadata: caller ? { cover } : undefined });
  expect(result.gaveUp).toBeUndefined();
  return result.epub as Uint8Array;
}
const read = (epub: Uint8Array, path = "content.opf") =>
  strFromU8(unzipSync(epub)[`OEBPS/${path}`] as Uint8Array);

it("opens a text article at its reflowable first chapter and keeps the page image available", async () => {
  const epub = await build(article);
  const opf = read(epub);
  expect(opf).toMatch(/<spine[^>]*>\s*<itemref idref="ch001" linear="yes"/);
  expect(opf).toContain('<itemref idref="cover" linear="no"/>');
  expect(opf).toContain('properties="cover-image"');
  expect(read(epub, "ch001.xhtml")).toContain("Early in the morning");
  expect(read(epub, "nav.xhtml")).toContain('epub:type="cover" href="cover.xhtml"');
  expect(read(epub, "cover.xhtml")).toContain("<img");
  expect(read(updateEpubMetadata(epub, { cover: null }))).not.toContain('idref="cover"');
  expect(read(updateEpubMetadata(epub, { cover }))).toMatch(
    /<spine[^>]*>\s*<itemref idref="cover" linear="yes"/,
  );
});
it("keeps a title, artwork or an explicit cover first", async () => {
  for (const epub of [
    await build(short),
    await build({ ...article, images: [{ x: 60, y: 200, width: 180, height: 160 }] }),
    await build(article, true),
  ])
    expect(read(epub)).toMatch(/<spine[^>]*>\s*<itemref idref="cover" linear="yes"/);
});

it.skipIf(!hasEpubcheck)(
  "passes EPUBCheck with the cover outside the linear flow",
  async () => {
    expect(await epubcheck(await build(article))).toEqual([]);
  },
  30000,
);
