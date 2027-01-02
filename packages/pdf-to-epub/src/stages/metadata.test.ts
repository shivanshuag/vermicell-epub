import { describe, expect, it } from "vitest";
import type { PdfMetadata } from "../types.ts";
import {
  FIXED_MODIFIED,
  isoTimestamp,
  resolveMetadata,
  titleFromFileName,
  usableAuthors,
  usableTitle,
} from "./metadata.ts";

const hash = new Uint8Array(32).fill(7);
const pdf = (extra: Partial<PdfMetadata> = {}): PdfMetadata => ({ xmp: {}, ...extra });

describe("metadata precedence (W-97) and PDF fallbacks (W-89)", () => {
  it("takes non-empty caller values over the PDF's, and never merges lists", () => {
    const { metadata, sources } = resolveMetadata(
      { title: "  Given  ", authors: [{ name: "Caller Author" }], language: "" },
      pdf({ title: "PDF Title", author: "PDF Author", language: "de" }),
      hash,
    );
    expect(metadata.title).toBe("Given");
    expect(metadata.authors).toEqual([{ name: "Caller Author" }]);
    expect(metadata.language).toBe("de");
    expect(sources.title?.source).toBe("caller");
    expect(sources.language?.source).toBe("pdf");
  });

  it("prefers XMP and skips junk titles, down to the file name and 'Untitled'", () => {
    expect(
      resolveMetadata({}, pdf({ title: "Info", xmp: { "dc:title": "From XMP" } }), hash).metadata
        .title,
    ).toBe("From XMP");
    expect(
      resolveMetadata(
        { fileName: "the_time_machine.pdf" },
        pdf({ title: "Microsoft Word - draft.docx" }),
        hash,
      ).metadata.title,
    ).toBe("the time machine");
    expect(resolveMetadata({}, pdf({ title: "Document" }), hash)).toMatchObject({
      metadata: { title: "Untitled", language: "und", authors: [], modified: FIXED_MODIFIED },
      sources: { title: { source: "default" } },
    });
  });

  it("recognises junk", () => {
    for (const t of [
      "",
      "...",
      "Untitled",
      "BOOK",
      "report.pdf",
      "final_v2",
      "12345",
      "LibreOffice - x",
    ]) {
      expect(usableTitle(t), t).toBeUndefined();
    }
    expect(usableTitle("Writer", ["Writer"])).toBeUndefined();
    expect(usableTitle("Moby-Dick; or, The Whale")).toBe("Moby-Dick; or, The Whale");
    expect(usableAuthors("Administrator")).toEqual([]);
    expect(usableAuthors("jsmith42")).toEqual([]);
    expect(usableAuthors("me@example.com")).toEqual([]);
    expect(usableAuthors("Mary Shelley; Percy Shelley")).toEqual(["Mary Shelley", "Percy Shelley"]);
    expect(titleFromFileName("C:\\books\\war_and_peace.PDF")).toBe("war and peace");
  });

  it("uses the PDF's ModDate for dcterms:modified, never its CreationDate as the publication date", () => {
    const { metadata } = resolveMetadata(
      {},
      pdf({ modDate: "D:20240203040506Z", creationDate: "D:19990101" }),
      hash,
    );
    expect(metadata.modified).toBe("2024-02-03T04:05:06Z");
    expect(metadata.published).toBeUndefined();
    expect(isoTimestamp("2021-05")).toBe("2021-05-01T00:00:00Z");
  });

  it("derives a stable UUID from the file hash and adds the ISBN shorthand", () => {
    const a = resolveMetadata({ isbn: "978-0-00-000000-2" }, pdf(), hash).metadata;
    expect(a.uuid).toBe(resolveMetadata({}, pdf(), hash).metadata.uuid);
    expect(a.uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a.identifiers).toEqual([{ scheme: "isbn", value: "978-0-00-000000-2" }]);
  });
});

it("unwraps complete XMP paragraphs before selecting a description (W-2614)", () => {
  const text = "A journey across the river, the hills and the fields beyond.";
  const read = (s: string, description?: string) =>
    resolveMetadata({ description }, pdf({ xmp: { "dc:description": s } }), hash);
  const wrapped = `<p class="lead">SUMMARY: ${text}</p>`;
  expect(read(wrapped).metadata.description).toBe(text);
  expect(read(wrapped).sources.description).toEqual({ value: text, source: "pdf" });
  expect(read(`<p>${text}</p><p>A & B</p>`).metadata.description).toBe(`${text}\n\nA & B`);
  expect(read(wrapped, wrapped).metadata.description).toBe(wrapped);
  for (const s of [
    `SUMMARY: ${text}`,
    `<p>${text}`,
    `<p>${text}</p> trailing`,
    `<p>1 < 2. ${text}</p>`,
  ])
    expect(read(s).metadata.description).toBe(s);
  expect(
    read('<p class="description">SUMMARY: short synopsis</p>').metadata.description,
  ).toBeUndefined();
});
