// What the EPUB writer takes: chapters as block lists plus the navigation, already resolved to
// file names and anchors by S18 assembly.

import type { Block, BookMetadata } from "../types.ts";

export interface EpubChapter {
  /** Manifest id and file stem, e.g. "ch001" → ch001.xhtml. */
  id: string;
  title: string;
  blocks: Block[];
  /** Marks the section for readers (epub:type). */
  type?: "chapter" | "frontmatter" | "backmatter" | "toc";
  /** False keeps the file out of the linear reading order (the notes file, W-75). */
  linear?: boolean;
}

export interface NavPoint {
  label: string;
  /** "ch001.xhtml#h-12". */
  href: string;
  children: NavPoint[];
}

export interface PageTarget {
  label: string;
  href: string;
}

export interface Landmark {
  type: "cover" | "toc";
  label: string;
  href: string;
}

export interface EpubImage {
  /** Path inside the book, relative to the OPF, e.g. "images/p12-1.png". */
  href: string;
  mediaType: "image/jpeg" | "image/png" | "image/gif" | "image/svg+xml";
  bytes: Uint8Array;
  /** W-1782: a formula's picture set on a line: its width and depth under the baseline, em. */
  inline?: { widthEm: number; depthEm: number };
}

export interface EpubBook {
  metadata: BookMetadata;
  chapters: EpubChapter[];
  toc: NavPoint[];
  pageList: PageTarget[];
  landmarks: Landmark[];
  /** Images referenced from blocks by `imageId`, keyed by that id. */
  images: Record<string, EpubImage>;
  cover?: {
    bytes: Uint8Array;
    mediaType: "image/jpeg" | "image/png";
    /** W-112: an optional facsimile of a page that opens the book in reflowable text. */
    auxiliary?: boolean;
  };
  /** The book separates paragraphs with space rather than indents (W-29, W-90). */
  spaced?: boolean;
  /**
   * The file holding each note (`fn-k`) and each note reference (`ref-fn-k`) when notes live in
   * a file of their own (W-75); links within one file stay `#id`.
   */
  anchorFiles?: Record<string, string>;
}
