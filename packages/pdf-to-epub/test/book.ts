// A small hand-built book for the writer tests.

import type { EpubBook } from "../src/epub/model.ts";
import type { Block } from "../src/types.ts";
import { grayPng } from "./pdf.ts";

export function sampleBook(overrides: Partial<EpubBook> = {}): EpubBook {
  const ch1: Block[] = [
    {
      kind: "heading",
      id: "h1",
      pageIndex: 0,
      level: 1,
      navLabel: "Chapter One",
      chapterStart: true,
      source: "outline",
      content: [{ kind: "text", text: "Chapter One" }],
    },
    {
      kind: "paragraph",
      id: "p1",
      pageIndex: 0,
      content: [
        { kind: "page", pageIndex: 0, label: "1" },
        { kind: "text", text: "It was the best of times & the " },
        { kind: "text", text: "worst", style: { italic: true } },
        { kind: "text", text: " of times." },
        { kind: "noteref", noteId: "n1", marker: "1" },
      ],
    },
    {
      kind: "note",
      id: "n1",
      noteId: "n1",
      pageIndex: 0,
      marker: "1",
      content: [{ kind: "text", text: "A note <with> markup." }],
    },
  ];
  const ch2: Block[] = [
    {
      kind: "heading",
      id: "h2",
      pageIndex: 1,
      level: 1,
      navLabel: "Chapter Two",
      chapterStart: true,
      source: "outline",
      content: [{ kind: "text", text: "Chapter Two" }],
    },
    {
      kind: "paragraph",
      id: "p3",
      pageIndex: 1,
      content: [
        { kind: "page", pageIndex: 1, label: "2" },
        { kind: "text", text: "Short." },
      ],
    },
  ];
  return {
    metadata: {
      title: "A Tale of Two Tests",
      titleSort: "Tale of Two Tests, A",
      authors: [
        { name: "Ann Author", sortName: "Author, Ann" },
        { name: "Bo Writer", role: "trl" },
      ],
      language: "en",
      uuid: "6f1c3a2e-7b4d-5e8f-9a0b-1c2d3e4f5a6b",
      identifiers: [{ scheme: "isbn", value: "978-0-00-000000-2" }],
      series: { name: "Test Series", index: 2 },
      description: "A book used by the tests.",
      publisher: "Nobody",
      published: "1859",
      rights: "Public domain",
      subjects: ["Fiction"],
      modified: "2020-01-02T03:04:05Z",
    },
    chapters: [
      { id: "ch001", title: "Chapter One", blocks: ch1, type: "chapter" },
      { id: "ch002", title: "Chapter Two", blocks: ch2, type: "chapter" },
    ],
    toc: [
      { label: "Chapter One", href: "ch001.xhtml#h1", children: [] },
      { label: "Chapter Two", href: "ch002.xhtml#h2", children: [] },
    ],
    pageList: [
      { label: "1", href: "ch001.xhtml#page-1" },
      { label: "2", href: "ch002.xhtml#page-2" },
    ],
    landmarks: [],
    images: {},
    cover: { bytes: grayPng(60, 90), mediaType: "image/png" },
    ...overrides,
  };
}
