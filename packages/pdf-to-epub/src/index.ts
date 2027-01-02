// pdf-to-epub: turns a PDF into a reflowable EPUB 3. See README.md and docs/rules.md.

import {
  CACHE_BYTES,
  CACHE_PNGS_SHARE,
  COVER_MAX_WORDS,
  COVER_PHOTO_SHARE,
  ISBN_SCAN_BACK_PAGES,
  ISBN_SCAN_FRONT_PAGES,
  MATH_CHAR_PAGE_FRACTION,
  MATH_PAGE_MAX_FRACTION,
  PICTURED_PAGES_MAX_FRACTION,
  WALL_CAP_MS,
} from "./constants.ts";
import type { EpubBook } from "./epub/model.ts";
import { keepPngs } from "./epub/png.ts";
import { zipEpubParts } from "./epub/writer.ts";
import { SourceCache } from "./extract/cache.ts";
import { addTally, noGlyphs } from "./extract/glyph-decision.ts";
import { pdfjsExtractor } from "./extract/pdfjs.ts";
import { readMirroredTitles } from "./script/mirrored.ts";
import { turnedRenderer, turnVerticalPage } from "./script/vertical.ts";
import {
  doiIdentifier,
  isbnRows,
  ownDoi,
  printedOn,
  printedTitle,
  referenceLines,
} from "./stages/book-details.ts";
import { readLateLetters } from "./stages/late-letters.ts";
import { imageType, resolveMetadata, sha256 } from "./stages/metadata.ts";
import { markParallelText } from "./stages/parallel-text.ts";
import { photoAlbum, slideBlocks } from "./stages/photo-slides.ts";
import { scriptSignals, triagePage } from "./stages/s1-page-triage.ts";
import { cleanPrebuiltLines, cleanRuns } from "./stages/s2-characters.ts";
import { finishDropcaps } from "./stages/s2-dropcaps.ts";
import {
  countLigatures,
  mapDingbatBullets,
  mapRingBullets,
  mapSymbolEncodings,
  repairSymbolFonts,
} from "./stages/s2-glyphs.ts";
import { type SidewaysLines, sidewaysPages } from "./stages/s2-sideways.ts";
import { caselessFonts, markSmallCaps } from "./stages/s2-smallcaps.ts";
import { type InlinePicture, markInlinePictures } from "./stages/s3-inline-pictures.ts";
import { buildLines } from "./stages/s3-lines.ts";
import { markStruck } from "./stages/s3-struck.ts";
import {
  flattenOutline,
  insertedScans,
  slideDeck,
  slidePage,
  triageBook,
} from "./stages/s4-book-triage.ts";
import { detectFurniture, giveBackHeads, textEdges } from "./stages/s5-furniture.ts";
import { columnGrid, orderPage } from "./stages/s6-reading-order.ts";
import { computeBookStats, printedHeads } from "./stages/s7-statistics.ts";
import { bookNoteSize, findNoteZone, noteOpen } from "./stages/s8-footnote-zones.ts";
import { buildParagraphs, isPoemBook, loneStop, signPiecesOnly } from "./stages/s9-paragraphs.ts";
import { referencePage } from "./stages/s9-reference.ts";
import {
  findScreenplay,
  joinSpeeches,
  mergeScriptBlocks,
  screenplayBlocks,
} from "./stages/s9-screenplay.ts";
import { speechDashes } from "./stages/s9-speech.ts";
import { classifyBlocks, statementBookGaps } from "./stages/s10-block-types.ts";
import { inlineText } from "./stages/s11-inline-styles.ts";
import { joinPages } from "./stages/s12-joins.ts";
import { resolveHyphens } from "./stages/s13-hyphenation.ts";
import { pairCards } from "./stages/s14-cards.ts";
import { demote, keepBoldLook, labelled, settleHeadings } from "./stages/s14-headings.ts";
import { linkFootnotes } from "./stages/s15-footnotes.ts";
import {
  candidateRef,
  findContentsPages,
  type HeadingRef,
  linkContents,
  pageForLabel,
  promoteHeadings,
  restorePageNumbers,
} from "./stages/s16-contents.ts";
import {
  detectFloats,
  floatMetrics,
  outsideFloats,
  placeFloats,
  retargetNav,
  unshownInTables,
} from "./stages/s16-floats.ts";
import {
  chooseCover,
  coverWords,
  type ImagePage,
  placeFigures,
  removePageBlocks,
} from "./stages/s16-images.ts";
import { drawInlinePictures } from "./stages/s16-inline-pictures.ts";
import { discoverIsbn, isbnScanPages } from "./stages/s16-isbn.ts";
import { bookLanguage, detectLanguage } from "./stages/s16-language.ts";
import {
  onlyPlotMarkers,
  type PagePicture,
  pagePictureAlt,
  picturePage,
  placePagePictures,
  possiblePlot,
} from "./stages/s16-page-pictures.ts";
import { placePhotoCredits } from "./stages/s16-photo-credits.ts";
import { posterFlow } from "./stages/s16-posters.ts";
import { markReferences, unlinkReferenceNumbers } from "./stages/s16-references.ts";
import { placeSideNames } from "./stages/s16-side-names.ts";
import { findSidewaysFloats, placeSideways, type SidewaysFloat } from "./stages/s16-sideways.ts";
import { continuedTables, cutBelowHeadings, facingTables } from "./stages/s16-table-continued.ts";
import {
  markTitleBlocks,
  moveLicenceNotes,
  panelColumns,
  titleFromPages,
} from "./stages/s16-title.ts";
import { qualityGate, textInPictures } from "./stages/s17-quality.ts";
import {
  type AssembleInput,
  type AssembleResult,
  assemble,
  assembleWith,
} from "./stages/s18-assemble.ts";
import {
  blockText,
  dropLinkIcons,
  dropLoneOrnaments,
  joinSignPieces,
  repairMarkPieces,
} from "./stages/s18-inlines.ts";
import { placeLinks } from "./stages/s18-links.ts";
import {
  type MathLetterCounts,
  mapMathLetters,
  mathLetterRules,
} from "./stages/s18-math-letters.ts";
import { restoreNavLines } from "./stages/s18-nav-lines.ts";
import {
  type Drop,
  furnitureDrops,
  ledgerReport,
  marginStampDrops,
  pageDrop,
  turnedTextDrops,
} from "./stages/s19-ledger.ts";
import { conversionDetails, type SkippedPage } from "./stages/s19-report.ts";
import type {
  Block,
  BookStats,
  ConvertOptions,
  ConvertResult,
  Destination,
  ExtractorSession,
  GiveUp,
  HeadingBlock,
  ItemsPage,
  Line,
  OutlineEntry,
  PageBlocks,
  PageInput,
  PageLayout,
  PageLines,
  PdfLink,
  Report,
  StageName,
} from "./types.ts";

export { convertInWorker } from "./client.ts";
export type * from "./epub/model.ts";
export { readOpfMetadata, updateEpubMetadata } from "./epub/update.ts";
export { writeEpub } from "./epub/writer.ts";
export type { PdfjsOptions } from "./extract/pdfjs.ts";
export { pdfjsExtractor } from "./extract/pdfjs.ts";
export type * from "./types.ts";

const CONVERTER = "pdf-to-epub 0.1.0";
const YIELD_EVERY_PAGES = 4;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function emptyReport(extractor: string): Report {
  return {
    extractor,
    pages: { total: 0, text: 0, "image-only": 0, "scanned-ocr": 0, blank: 0 },
    sources: { tags: false, outline: false, geometry: true },
    chapters: 0,
    headings: 0,
    footnotes: { found: 0, linked: 0 },
    furnitureLinesRemoved: 0,
    pagesSkipped: [],
    joins: { crossPage: 0 },
    hyphens: { joined: 0, kept: 0 },
    images: 0,
    rules: {},
    timings: {},
    warnings: [],
    metadata: {},
  };
}

const nonSpace = (text: string) => text.replace(/\s/g, "").length;
const linesChars = (lines: Line[]) => lines.reduce((n, l) => n + nonSpace(l.text), 0);
/** The top of a page's notes, or of a list of references that looked like notes: its text ends there. */
const textEnd = (notes: Line[], listed: Line[] = []): number | undefined =>
  notes.length || listed.length
    ? Math.min(...[...notes, ...listed].map((l) => l.box.y))
    : undefined;

/**
 * S10 marks a heading candidate as a paragraph with `flow.heading`; the book passes (S12, S14)
 * take candidates as `heading` blocks, so S12 never joins one (W-47) and S14 can rank them.
 */
function toCandidate(b: Block): Block {
  const cand = b.kind === "paragraph" ? b.flow?.heading : undefined;
  if (b.kind !== "paragraph" || !cand) return b;
  const title = inlineText(b.content).replace(/\s+/g, " ").trim();
  const label = cand.label ? inlineText(cand.label).replace(/\s+/g, " ").trim() : "";
  const heading: HeadingBlock = {
    kind: "heading",
    id: b.id,
    pageIndex: b.pageIndex,
    box: b.box,
    lines: b.lines,
    flow: b.flow,
    level: 1,
    content: b.content,
    navLabel: label ? labelled(label, title.replace(/[.:]\s*$/, "")) : title,
    chapterStart: false,
    source: "style",
  };
  if (cand.label) heading.label = cand.label;
  if (b.align && b.align !== "left") heading.align = b.align;
  return heading;
}

/** Tests and the development scripts can look at what the stages handed on. Not public. */
export interface Inspected {
  pages: PageLines[];
  /** W-114's regions and W-92's recount, before the maths give-up. */
  floats: ReturnType<typeof detectFloats>;
  layouts: PageLayout[];
  stats: BookStats;
  pageBlocks: PageBlocks[];
  /** S13's decisions. */
  hyphens: ReturnType<typeof resolveHyphens>;
  /** S14's result: blocks, nav and chapter starts. */
  headings: ReturnType<typeof settleHeadings>;
  /** S14's input. */
  s14in: { blocks: Block[]; outline: OutlineEntry[]; outlineUsable: boolean; stats: BookStats };
  /** After S14 (headings settled, before footnotes and front matter). */
  headed: Block[];
  /** Before S17. */
  blocks: Block[];
  /** W-150: the full drop ledger (the report holds counts and a sample). */
  ledger: Drop[];
}
interface InspectOptions extends ConvertOptions {
  inspect?: <K extends keyof Inspected>(name: K, value: Inspected[K]) => void;
}

/** W-450: what one pass of the conversion is told, and what it hands back for a second one. */
interface Pass {
  /** Pages to keep as pictures from the start (the second pass). */
  picturePages?: PagePicture[];
  /** Set by the first pass: the pages its book read out of order (W-84), for a second pass. */
  rerun?: PagePicture[];
  /** W-1256: the drawings and pictures both passes share. */
  cache?: SourceCache;
  /** W-1880: when the conversion started, for every pass of it. */
  started?: number;
  /** W-1750: only judge the text the PDF itself gives; `verdict` is what S4 says of it. */
  ownText?: boolean;
  verdict?: GiveUp;
}

/**
 * Converts a PDF. Resolves to `{ epub, report }`, or to `{ gaveUp, report }` when the book
 * would read better as the PDF (scanned, garbled, maths…). Never throws for a bad PDF: any
 * failure becomes a give-up (W-94). Rejects only when `signal` aborts.
 *
 * W-450 (new in WP-V): when the book reads a few of its pages out of order (W-84), it is
 * converted again with those pages kept as pictures of the page. Should that second pass fail,
 * the first pass's result stands.
 */
export async function convertPdf(
  bytes: Uint8Array,
  options: ConvertOptions = {},
): Promise<ConvertResult> {
  return convertWith(bytes, options, assemble);
}

/** W-2456: write the returned pieces consecutively to avoid a second book-sized buffer. */
export function convertPdfParts(
  bytes: Uint8Array,
  options: ConvertOptions = {},
): Promise<ConvertResult<Uint8Array[]>> {
  return convertWith(bytes, options, (input) => assembleWith(input, zipEpubParts));
}

type Assembly<T> = (input: AssembleInput) => AssembleResult<T>;

async function convertWith<T>(
  bytes: Uint8Array,
  options: ConvertOptions,
  assemble: Assembly<T>,
): Promise<ConvertResult<T>> {
  // W-1256, W-1257: what the conversion may keep to avoid making things twice.
  const cacheBytes = Math.max(0, options.cacheBytes ?? CACHE_BYTES);
  const pngs = keepPngs(Math.floor(cacheBytes * CACHE_PNGS_SHARE));
  try {
    return await convertTwice(bytes, options, new SourceCache(cacheBytes), assemble);
  } finally {
    pngs.done();
  }
}

async function convertTwice<T>(
  bytes: Uint8Array,
  options: ConvertOptions,
  cache: SourceCache,
  assemble: Assembly<T>,
): Promise<ConvertResult<T>> {
  const inspect = (options as InspectOptions).inspect;
  // The first pass's look-ins are held back until it is known which pass's result is returned.
  const held: Array<[keyof Inspected, unknown]> = [];
  const replay = () => {
    for (const [k, v] of held) inspect?.(k, v as never);
  };
  const started = performance.now();
  const first: Pass = { cache, started };
  const result = await convertOnce(
    bytes,
    inspect
      ? ({
          ...options,
          inspect: (k: keyof Inspected, v: unknown) => {
            held.push([k, v]);
          },
        } as InspectOptions)
      : options,
    first,
    assemble,
  );
  if (!first.rerun?.length) {
    replay();
    return result;
  }
  const second = await convertOnce(
    bytes,
    options,
    {
      picturePages: first.rerun,
      cache,
      started,
    },
    assemble,
  );
  // W-1880: a second pass that runs out of time is a conversion that did. The first pass's book
  // in its place would be one book on a slow machine and another on a fast one.
  if (second.gaveUp?.code === "error") {
    replay();
    return result;
  }
  return second;
}

async function convertOnce<T>(
  bytes: Uint8Array,
  options: ConvertOptions,
  pass: Pass,
  assemble: Assembly<T>,
): Promise<ConvertResult<T>> {
  const extractor = options.extractor ?? pdfjsExtractor();
  const { signal, onProgress } = options;
  const inspect = (options as InspectOptions).inspect;
  const report = emptyReport(extractor.name);
  const started = pass.started ?? performance.now();
  const warnings: string[] = [];
  const addRules = (rules: Record<string, number>) => {
    for (const [k, v] of Object.entries(rules)) report.rules[k] = (report.rules[k] ?? 0) + v;
  };
  const timed = <T>(stage: StageName, fn: () => T): T => {
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      report.timings[stage] = (report.timings[stage] ?? 0) + performance.now() - t0;
    }
  };
  const timedAsync = async <T>(stage: StageName, fn: () => Promise<T>): Promise<T> => {
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      report.timings[stage] = (report.timings[stage] ?? 0) + performance.now() - t0;
    }
  };
  const stage = (s: StageName) => {
    signal?.throwIfAborted();
    onProgress?.({ phase: "rebuild", stage: s });
  };
  // W-1880: time only ever ends a conversion. No choice about the book may ask for it.
  const overTime = () => timeCapPassed(performance.now() - started, options.wallCapMs);
  const timeout: GiveUp = {
    code: "timeout",
    rule: "W-94",
    message: "The conversion took too long.",
  };
  const finish = (g?: GiveUp) => {
    report.warnings.push(...warnings);
    if (g) report.gaveUp = g;
  };
  const giveUp = (g: GiveUp): ConvertResult<T> => {
    finish(g);
    return { gaveUp: g, report };
  };

  let session: ExtractorSession | undefined;
  try {
    signal?.throwIfAborted();
    const fingerprint = await sha256(bytes);
    let t0 = performance.now();
    try {
      session = await extractor.open(bytes, signal);
      if (pass.cache) session = pass.cache.wrap(session);
    } catch (err) {
      if (signal?.aborted) throw err;
      const name = (err as Error).name;
      return giveUp(
        name === "PasswordException"
          ? { code: "encrypted", message: "This PDF needs a password." }
          : { code: "damaged", message: "This PDF couldn't be read; it may be damaged." },
      );
    }
    const { info } = session;
    report.timings.extract = performance.now() - t0;

    // Pass A, per page as it streams in: S1–S3. Raw items are dropped after S3 (rules §1.2).
    let pages: PageLines[] = [];
    // W-150: the drop ledger, every piece of text a rule leaves out.
    const drops: Drop[] = [];
    // W-1782: the formulas drawn as inline pictures, by id.
    const inlinePictures = new Map<string, InlinePicture>();
    // W-158: the pages turned for vertical writing, with their own size.
    const turned = new Map<number, { width: number; height: number }>();
    let scanLayers = 0;
    // W-1850: the lines of text printed sideways, by page, read turned back.
    const sideways = new Map<number, SidewaysLines[]>();
    let missingLineBoxes = false;
    let ligatures = 0;
    let glyphPages = 0;
    let struck = 0;
    let lateLetters = 0;
    let inPart = 0;
    const iterator = session.pages(signal, pass.ownText)[Symbol.asyncIterator]();
    for (;;) {
      t0 = performance.now();
      const next = await iterator.next();
      report.timings.extract += performance.now() - t0;
      if (next.done) break;
      let page: PageInput = next.value;
      if (page.entry === "items" && page.shapes) {
        report.glyphs ??= noGlyphs();
        addTally(report.glyphs, page.shapes);
      }
      // W-2397: a font's letters can show what they are only here.
      if (page.entry === "items" && page.late)
        lateLetters += readLateLetters(pages, page.late, page.index);
      // W-158 (WP-J): a page set in vertical columns is turned so its columns read as lines.
      const turnedPage = page.entry === "items" ? turnVerticalPage(page) : undefined;
      if (turnedPage) {
        page = turnedPage.page;
        turned.set(page.index, { width: turnedPage.width, height: turnedPage.height });
        for (const r of turnedPage.ruby)
          drops.push({ rule: "W-158", kind: "ruby", pageIndex: page.index, ...r });
      }
      onProgress?.({ phase: "extract", page: page.index + 1, pages: info.pageCount });
      // pdf.js runs in this thread and only ever awaits promises, so give queued messages
      // (a worker's cancel request) a turn now and then.
      if (page.index % YIELD_EVERY_PAGES === 0) await yieldToEventLoop();
      signal?.throwIfAborted();
      const triage = timed("s1", () => triagePage(page));
      let lines: PageLines["lines"];
      let rotated: PageLines["rotated"] = [];
      if (page.entry === "items") {
        // W-2127: such a layer may leave out parts of the print; the report says so.
        if (Object.values(page.fonts).some((f) => f.unseen)) scanLayers++;
        const read = (page: ItemsPage) => {
          const c = cleanRuns(page);
          // W-108 symbol-font repair, then W-109 small caps, before lines are built.
          // W-1081: symbol-font bullets first, so they never count as unmapped text.
          const fontName = (id: string) => page.fonts[id]?.name ?? "";
          const bullets = mapRingBullets(mapDingbatBullets(c.runs, fontName));
          // W-1246: the classic symbol fonts' codes read in their own encodings.
          const repaired = repairSymbolFonts(mapSymbolEncodings(bullets, fontName));
          return {
            ...c,
            runs: markSmallCaps(repaired.runs),
            // W-1730: the glyph boxes, for S3's formulas; not kept past S3.
            ...(page.mathGlyphs && !turnedPage ? { glyphs: page.mathGlyphs } : {}),
          };
        };
        const items = page;
        const clean = timed("s2", () => {
          for (const item of items.items) ligatures += countLigatures(item.text);
          if (items.mathGlyphs && !turnedPage) glyphPages++;
          return read(items);
        });
        rotated = clean.rotated;
        for (const d of page.dropped ?? [])
          drops.push({ kind: "clipped", ...d, pageIndex: page.index });
        for (const r of clean.overprints ?? [])
          drops.push({
            rule: "W-06",
            kind: "overprint",
            pageIndex: page.index,
            text: r.text,
            size: r.size,
          });
        lines = timed("s3", () => buildLines(clean, page.index));
        if (!turnedPage) struck += markStruck(lines, page.paths ?? []);
        for (const p of markInlinePictures(lines, page.index, 0)) inlinePictures.set(p.id, p);
        if (rotated.length && !turnedPage) {
          const turns = timed("s3", () =>
            sidewaysPages(items).map(
              ({ turn, page: side }): SidewaysLines => ({
                turn,
                page: {
                  index: side.index,
                  width: side.width,
                  height: side.height,
                  lines: buildLines(read(side), side.index),
                  rotated: [],
                  images: side.images,
                  paths: side.paths,
                  links: [],
                  triage,
                  fonts: side.fonts,
                },
              }),
            ),
          );
          if (turns.length) sideways.set(page.index, turns);
        }
      } else {
        // §1.3: pre-built lines get character cleanup only.
        if (page.lines.some((l) => !l.box || l.runs.some((r) => !r.font))) missingLineBoxes = true;
        lines = timed("s2", () => cleanPrebuiltLines(page)).lines;
      }
      // W-121: script signals on the built lines, whose words match what the reader would see.
      triage.script = scriptSignals(lines.map((l) => l.text).join("\n"));
      // W-1750: a joined sign read in part may leave a mark out of its word.
      for (const text of (page.entry === "items" && page.unread) || []) {
        inPart++;
        drops.push({ rule: "W-1750", kind: "sign-in-part", pageIndex: page.index, text });
      }
      pages.push({
        index: page.index,
        width: page.width,
        height: page.height,
        label: info.pageLabels?.[page.index],
        lines,
        rotated,
        images: page.images,
        paths: page.paths,
        links: page.links,
        widgets: turned.has(page.index) ? undefined : page.widgets,
        triage,
        fonts: page.fonts,
        structTree: page.structTree,
      });
      if (overTime()) return giveUp(timeout);
    }
    if (ligatures) report.rules["W-108"] = ligatures;
    if (lateLetters) report.rules["W-2397"] = lateLetters;
    if (struck) report.rules["W-2164"] = struck;
    if (glyphPages) report.rules["W-1730"] = glyphPages;
    if (turned.size) {
      report.rules["W-158"] = turned.size;
      // A destination's height on a turned page is no place on it any more: its page start.
      const unplace = (t: { pageIndex: number; y?: number } | undefined) => {
        if (t && turned.has(t.pageIndex)) delete t.y;
      };
      const walk = (list: OutlineEntry[]) => {
        for (const e of list) {
          unplace(e.target);
          walk(e.children);
        }
      };
      walk(info.outline);
      for (const p of pages) for (const l of p.links) unplace(l.target);
    }

    // W-2133: bookmarks whose words are spelled backwards.
    const mirrored = readMirroredTitles(info.outline, function* () {
      for (const p of pages) for (const l of p.lines) yield l.text;
    });
    if (mirrored) report.rules["W-2133"] = mirrored;

    // W-1750: the fonts' tables left signs open, so the PDF's own text decides, by the same
    // tests, whether its text layer is too broken to convert.
    if (inPart) {
      const own: Pass = { ownText: true, started };
      await convertOnce(bytes, { ...options, onProgress: undefined }, own, assemble);
      signal?.throwIfAborted();
      const code = own.verdict?.code;
      if (own.verdict && (code === "broken-text" || code === "garbled")) return giveUp(own.verdict);
      if (overTime()) return giveUp(timeout);
    }

    // Pass B: S4 book triage, failing fast before the heavy passes (W-16).
    stage("s4");
    const declaredLanguage = info.metadata.language ?? info.metadata.xmp["dc:language"];
    const book = timed("s4", () =>
      triageBook({
        pages: pages.map((p) => p.triage),
        outline: info.outline,
        missingLineBoxes,
        language: declaredLanguage,
      }),
    );
    if (pass.ownText) {
      pass.verdict = book.giveUp;
      return { gaveUp: book.giveUp ?? timeout, report };
    }
    report.pages = { total: pages.length, ...book.pageKinds };
    report.sources = { tags: book.mode === "tagged", outline: book.outlineUsable, geometry: true };
    // W-92 (changed in paper round): the maths give-up waits for W-114, which turns display
    // equations into pictures; only the maths left inline then counts.
    const mathsGiveUp = book.giveUp?.code === "maths" && session.render ? book.giveUp : undefined;
    // W-93: only a deck dominated by captioned images has a photo reading order.
    const slides = timed("s4", () => slideDeck(pages.map(slidePage), info.metadata));
    if (slides) {
      if (!session.render || book.giveUp || book.pictured || turned.size || !photoAlbum(pages))
        return giveUp(slides);
      stage("s16");
      const draw = session.render.bind(session);
      const album = await timedAsync("s16", () =>
        slideBlocks(pages, async (i, o) => {
          signal?.throwIfAborted();
          if (overTime()) return;
          return draw(i, o);
        }),
      );
      if (overTime()) return giveUp(timeout);
      if (!album) return giveUp(slides);
      inspect?.("pages", pages);
      inspect?.("blocks", album.blocks);
      inspect?.("ledger", drops);
      report.dropped = ledgerReport(drops);
      stage("s17");
      const quality = timed("s17", () =>
        qualityGate({
          blocks: album.blocks,
          extractedChars: pages.reduce((n, p) => n + linesChars(p.lines), 0),
          removedOnPurpose: linesChars(album.picturedLines),
          pages: pages.length,
          lines: pages,
          hasStructure: true,
        }),
      );
      if (quality.giveUp) return giveUp(quality.giveUp);
      const language = detectLanguage(album.blocks.map(blockText).join(" "));
      const { metadata, sources } = resolveMetadata(
        options.metadata ?? {},
        info.metadata,
        fingerprint,
        { title: pages[0]?.lines[0]?.text, language: language.language },
      );
      stage("s18");
      const links = placeLinks({ blocks: album.blocks, pages });
      const bytes = options.metadata?.cover;
      const mediaType = bytes && imageType(bytes);
      const out = timed("s18", () =>
        assemble({
          blocks: links.blocks,
          metadata,
          pageCount: pages.length,
          pageLabels: info.pageLabels,
          images: album.images,
          spaced: true,
          cover: bytes && mediaType ? { bytes, mediaType } : undefined,
        }),
      );
      if (out.giveUp || !out.epub) return giveUp(out.giveUp ?? slides);
      warnings.push(...links.warnings, ...out.warnings);
      report.metadata = sources;
      report.rules["W-93"] = pages.length;
      report.chapters = out.counts.chapters;
      report.headings = album.blocks.filter((b) => b.kind === "heading").length;
      report.images = out.counts.images;
      report.details = conversionDetails({
        converter: CONVERTER,
        extractor: extractor.name,
        timings: report.timings as Record<string, number>,
        pages: {
          total: pages.length,
          text: book.pageKinds.text,
          imageOnly: book.pageKinds["image-only"],
          blank: book.pageKinds.blank,
          scanned: book.pageKinds["scanned-ocr"],
          skipped: [],
          pictured: album.pictured,
        },
        sources: {
          mode: book.mode,
          outline: info.outline.length ? "unusable" : "none",
          headingLevels: "style",
        },
        metadata: sources,
        language,
        quality,
        counts: {
          ...out.counts,
          footnotesLinked: 0,
          footnotesUnlinked: 0,
          tablesAsImages: 0,
          tablesAsRows: 0,
          links: { internal: links.internal, external: links.external, dropped: links.dropped },
          contentsPage: "none",
        },
        warnings,
      }) as unknown as Record<string, unknown>;
      finish();
      return { epub: out.epub, report };
    }
    if (book.giveUp && !mathsGiveUp) return giveUp(book.giveUp);
    // W-450 (new in WP-V): pages whose own text is wrong (W-121, W-92), or that the book read out
    // of order (W-84, a second pass), are kept as pictures of the page. With no renderer there
    // is no picture to keep: the book gives up as before.
    const picturedPages = new Map<number, string>();
    for (const p of pass.picturePages ?? []) picturedPages.set(p.pageIndex, p.rule);
    if (book.pictured) {
      if (!session.render) return giveUp(book.pictured.giveUp);
      for (const i of book.pictured.pages) picturedPages.set(i, book.pictured.rule);
    }
    // W-1570. Let W-114 find captioned plots before committing to a whole-page picture.
    const pendingPlots = new Map<number, PageLines["lines"]>();
    for (const page of pages) {
      if (!picturedPages.has(page.index)) continue;
      if (
        picturedPages.get(page.index) === "W-121" &&
        !pass.picturePages?.some((p) => p.pageIndex === page.index) &&
        possiblePlot(page, declaredLanguage)
      )
        pendingPlots.set(page.index, page.lines);
      else picturePage(page);
    }
    // W-340 (WP-P): a scan inserted among born-digital pages is a picture: its invisible OCR
    // layer goes to the ledger, and the page is kept as a full-page figure (W-80).
    for (const i of insertedScans(pages.map((p) => p.triage))) {
      const page = pages.find((p) => p.index === i);
      if (page?.triage.kind !== "scanned-ocr") continue;
      drops.push(...pageDrop("W-340", "picture-text", i, page.lines));
      page.lines = [];
      page.triage.kind = "image-only";
      addRules({ "W-340": 1 });
    }

    if (scanLayers) {
      report.rules["W-2127"] = scanLayers;
      warnings.push(
        `scan-layer: ${scanLayers} pages are scans over their text; it may miss parts of the print`,
      );
    }

    // S2, book-level half: W-107 drop caps need the whole book's words.
    stage("s2");
    const dropcaps = timed("s2", () => finishDropcaps(pages));
    pages = dropcaps.pages;
    if (dropcaps.dropcaps) report.rules["W-107"] = dropcaps.dropcaps;
    const caseless = timed("s2", () => caselessFonts(pages));
    pages = caseless.pages;
    if (caseless.fonts.length) report.rules["W-664"] = caseless.fonts.length;

    // S5 page furniture (whole book).
    stage("s5");
    const outlineTitles = flattenOutline(info.outline).map((e) => e.entry.title);
    const furniture = timed("s5", () =>
      detectFurniture(pages, {
        pageLabels: info.pageLabels,
        title: options.metadata?.title ?? info.metadata.title,
        author: options.metadata?.authors?.[0]?.name ?? info.metadata.author,
        outlineTitles,
        outlineTargets: flattenOutline(info.outline).flatMap((e) =>
          e.entry.target ? [{ title: e.entry.title, pageIndex: e.entry.target.pageIndex }] : [],
        ),
      }),
    );
    pages = furniture.pages;
    addRules(furniture.rules);
    report.furnitureLinesRemoved = furniture.removed;
    const pageLabel = (i: number) => furniture.numbering[i]?.label ?? String(i + 1);
    const pageLabels = pages.map((p) => pageLabel(p.index));

    // W-1230: a screenplay's pages are laid out by its indents (S9), never as floats.
    const script = timed("s9", () => findScreenplay(pages));
    if (script) addRules({ "W-1230": script.pages.size });
    // W-1241: the script is set at one speech indent; W-1240: its speeches are double-spaced.
    if (script?.model.speech) addRules({ "W-1241": script.pages.size });
    if (script && script.model.dialoguePitch > script.model.pitch)
      addRules({ "W-1240": script.pages.size });

    const referencePages = new Map<number, PageBlocks>();
    for (const [i, page] of pages.entries()) {
      if (script?.pages.has(page.index)) continue;
      const reference = timed("s9", () => referencePage(page, pages[i + 1]));
      if (!reference) continue;
      referencePages.set(page.index, reference.blocks);
      addRules({ [reference.rule]: 1 });
    }

    // W-114 float regions (figures, tables, algorithm boxes, display equations), before S6.
    const floats = timed("s16", () =>
      detectFloats(pages, {
        render: Boolean(session?.render),
        repeated: furniture.images,
        skip: new Set([...(script?.pages ?? []), ...referencePages.keys()]),
      }),
    );
    addRules(floats.rules);
    if (pendingPlots.size) {
      for (const page of pages) {
        const original = pendingPlots.get(page.index);
        if (!original) continue;
        if (onlyPlotMarkers(page, declaredLanguage)) {
          picturedPages.delete(page.index);
          addRules({ "W-1570": 1 });
        } else {
          // Restore the complete pre-furniture page, even if a marker looked like a folio.
          page.lines = original;
        }
      }
      pendingPlots.clear();
    }
    // W-450: a pictured page's floats are in its picture; the page is one float.
    const pagePictures = picturedPages.size
      ? placePagePictures(pages, floats.floats, new Set(picturedPages.keys()))
      : undefined;
    if (pagePictures) {
      floats.floats = pagePictures.floats;
      addRules({ "W-450": pagePictures.made.length });
    }
    giveBackHeads(pages);
    // W-2155: a table that goes on from the page before has no headings of its own.
    const goOn = timed("s16", () => continuedTables(pages, floats.floats));
    if (goOn) addRules({ "W-2155": goOn });
    // W-2158: a table cut below its headings has none either.
    const cut = timed("s16", () => cutBelowHeadings(pages, floats.floats));
    if (cut) addRules({ "W-2158": cut });
    // W-2350: the right half of a table over two facing pages has the names of its rows.
    const facing = timed("s16", () => facingTables(pages, floats.floats));
    if (facing) addRules({ "W-2350": facing });
    inspect?.("floats", floats);
    // W-1850/W-1851: tables and captioned figures printed sideways beside upright text.
    const sideFloats: Array<SidewaysFloat & { pageIndex: number }> = [];
    // W-2212: first the names of groups of rows, printed sideways in cells of an upright table.
    for (const page of sideways.size ? pages : []) {
      const lines = sideways.get(page.index);
      const names = lines && !picturedPages.has(page.index) ? placeSideNames(page, lines) : 0;
      if (names) addRules({ "W-2212": names });
    }
    if (sideways.size && session.render) {
      const m = timed("s16", () => floatMetrics(pages));
      for (const page of pages) {
        const lines = sideways.get(page.index);
        if (!lines || picturedPages.has(page.index) || script?.pages.has(page.index)) continue;
        for (const f of timed("s16", () => findSidewaysFloats(page, lines, m)))
          sideFloats.push({ ...f, pageIndex: page.index });
      }
      sideways.clear();
    }
    // W-181 (WP-P): and the stray maths is a real share of the book's text, as much as makes
    // one page maths-heavy: pages whose text is nearly all pictures leave a few characters,
    // and two stray scripts there count that page while the book reads as text.
    if (
      mathsGiveUp &&
      floats.mathPages / Math.max(1, floats.textPages) > MATH_PAGE_MAX_FRACTION &&
      floats.strayShare > MATH_CHAR_PAGE_FRACTION
    )
      return giveUp(mathsGiveUp);

    // S6 reading order (per page), then S7 book statistics.
    stage("s6");
    const layouts: PageLayout[] = [];
    // W-117: the book-wide column grid, for narrow gutters and pages with full-width bands.
    const grid = timed("s6", () => columnGrid(pages));
    for (const page of pages) {
      if (page.index % 16 === 0) await yieldToEventLoop();
      signal?.throwIfAborted();
      // W-67 (WP-T3): index columns are looked for in the back third, where W-67 finds index pages.
      const back = page.index >= (2 / 3) * pages.length;
      layouts.push(timed("s6", () => orderPage(page, { grid, back })));
    }
    const besideTitle = new Set(
      layouts.flatMap((o) =>
        o.regions.flatMap((r) =>
          r.lines.flatMap((l) => (l.caption?.startsWith("beside-title-") ? [l.caption] : [])),
        ),
      ),
    );
    if (besideTitle.size) addRules({ "W-2165": besideTitle.size });
    stage("s7");
    const order = (page: PageLines) =>
      orderPage(page, { grid, back: page.index >= (2 / 3) * pages.length });
    // W-31 (changed with W-2087): the margins are those of the pages as printed, so that taking a
    // head out changes no other page.
    const stats = timed("s7", () =>
      computeBookStats(
        textEdges(layouts, furniture.notes),
        textEdges(printedHeads(pages, layouts, order), furniture.notes),
      ),
    );
    // W-2085: a book that opens its speech with dashes.
    if (timed("s9", () => speechDashes(layouts, stats))) stats.speech = true;
    // W-2128: a book with many poems.
    if (timed("s7", () => isPoemBook(layouts, stats))) stats.poems = true;
    inspect?.("pages", pages);
    inspect?.("layouts", layouts);
    inspect?.("stats", stats);

    // Pass E, per page: S8 note zones, S9 paragraphs, S10 block types (S11 styles inside).
    stage("s8");
    const pageBlocks: PageBlocks[] = [];
    let previous: PageBlocks | undefined;
    let previousNoteOpen = false;
    // W-1210: the book's note size, and whether the page before had notes.
    const noteSize = timed("s8", () => bookNoteSize(layouts));
    let notesPage = -2;
    let previousText: Line[] = [];
    const listed = new Map<number, Line[]>();
    for (const page of pages) {
      if (page.index % 16 === 0) await yieldToEventLoop();
      signal?.throwIfAborted();
      const layout =
        layouts[page.index] ??
        orderPage(page, { grid, back: page.index >= (2 / 3) * pages.length });
      const zones = timed("s8", () =>
        findNoteZone(page.index, layout.regions, stats, {
          previousNoteOpen,
          previousHadNotes: notesPage === page.index - 1,
          noteSize,
          captions: new Set(page.floats?.flatMap((f) => f.caption ?? [])),
          images: page.images,
          previousText,
        }),
      );
      previousText = zones.regions.flatMap((r) => r.lines);
      if (zones.listed?.length) listed.set(page.index, zones.listed);
      const reference = referencePages.get(page.index);
      if (reference) {
        pageBlocks.push(reference);
        previous = reference;
        continue;
      }
      // W-1231: a screenplay page is laid out by the script's indents.
      if (script?.pages.has(page.index)) {
        const sp = timed("s9", () => screenplayBlocks(page, script, stats));
        addRules(sp.rules);
        pageBlocks.push(sp.blocks);
        previous = sp.blocks;
        continue;
      }
      if (zones.notes.length) notesPage = page.index;
      if (zones.notes.length) previousNoteOpen = noteOpen(zones);
      else if (zones.regions.some((r) => r.lines.length)) previousNoteOpen = false;
      // W-34 (changed in round A): text may wrap around a float or a picture.
      const obstacles = [
        ...(page.floats ?? []).map((f) => f.box),
        ...page.images
          .filter(
            (im) => im.box.height >= 2 * stats.linePitch && im.box.width >= 2 * stats.bodySize,
          )
          .map((im) => im.box),
      ];
      const built = timed("s9", () => buildParagraphs(zones, stats, obstacles));
      // W-1247: a paragraph of big-sign pieces alone says nothing; the ledger keeps it.
      const paragraphs = built.filter((p) => {
        // W-1421: a lone stop no sentence and no display ends says nothing either.
        const stop = loneStop(p, stats.linePitch, obstacles);
        if (!stop && !signPiecesOnly(p)) return true;
        const text = p.lines.map((l) => l.text).join("\n");
        drops.push({
          rule: stop ? "W-1421" : "W-1247",
          kind: stop ? "lone-stop" : "sign-piece",
          pageIndex: page.index,
          text,
          size: p.size,
        });
        return false;
      });
      const pb = timed("s10", () =>
        classifyBlocks(zones, paragraphs, stats, {
          pageCount: pages.length,
          width: page.width,
          height: page.height,
          images: page.images,
          links: page.links,
          fonts: page.fonts,
          previousShort: previous?.short,
          previousMidSentence: previous?.endsMidSentence,
          previousContentsPage: previous?.contentsPage,
          floats: page.floats?.map((f) => f.box),
        }),
      );
      pb.blocks = pb.blocks.map(toCandidate);
      pageBlocks.push(pb);
      previous = pb;
      if (overTime()) return giveUp(timeout);
    }

    // W-1233: a speech broken by the page reads as one.
    if (script) addRules(joinSpeeches(pageBlocks, script, pageLabel));
    // W-1449: a book of statements and proofs has no scene breaks made of gaps.
    else {
      const gaps = statementBookGaps(pageBlocks);
      if (gaps) addRules({ "W-1449": gaps });
    }
    inspect?.("pageBlocks", pageBlocks);

    // Pass F, whole book. S12 cross-page joins.
    stage("s12");
    const targets: Destination[] = flattenOutline(info.outline).flatMap((e) =>
      e.entry.target ? [e.entry.target] : [],
    );
    const pageAt = new Map(pages.map((p) => [p.index, p]));
    const joined = timed("s12", () =>
      joinPages({
        pages: pageBlocks.map((pb) => ({
          index: pb.pageIndex,
          label: pageLabel(pb.pageIndex),
          blocks: pb.blocks,
          noteTop: textEnd(pb.notes, listed.get(pb.pageIndex)),
          equations: pageAt
            .get(pb.pageIndex)
            ?.floats?.filter((f) => f.kind === "equation")
            .map((f) => f.box),
          floats: pageAt
            .get(pb.pageIndex)
            ?.floats?.filter((f) => f.kind !== "equation")
            .map((f) => {
              // Its top: a caption set above the picture starts the float.
              const y = Math.min(f.box.y, ...(f.caption ?? []).map((l) => l.box.y));
              return {
                ...f.box,
                y,
                height: f.box.y + f.box.height - y,
                headerless: f.kind === "table" && f.grid?.head === 0,
                table: f.kind === "table",
                caption: f.caption,
              };
            }),
          drawn: pageAt.get(pb.pageIndex)?.lines.filter((l) => l.furniture === "float"),
          // W-641: a page of pictures only does not end the paragraph before it.
          pictured: pageAt
            .get(pb.pageIndex)
            ?.images.some(
              (im) => im.box.height >= 2 * stats.linePitch && im.box.width >= 2 * stats.bodySize,
            ),
        })),
        stats,
        targets,
      }),
    );
    addRules(joined.rules);
    report.joins = { crossPage: joined.joins.crossPage + joined.joins.crossColumn };

    // S13 hyphenation: every join marker S9–S12 left is decided and removed here.
    stage("s13");
    const hyphens = timed("s13", () =>
      resolveHyphens(joined.blocks, undefined, undefined, new Set([...listed.values()].flat())),
    );
    addRules(hyphens.rules);
    report.hyphens = { joined: hyphens.joined, kept: hyphens.kept };
    inspect?.("hyphens", hyphens);
    // Integration seam: no S9/S11/S12 join marker may reach the EPUB, wherever it sits.
    const stray = dropStrayJoins(joined.blocks);
    if (stray) warnings.push(`${stray} join markers left after S13 were dropped`);

    // S14 headings, levels and chapter starts.
    stage("s14");
    const cards = pairCards(joined.blocks, pages, stats.bodySize);
    if (cards) addRules({ "W-1703": 1 });
    inspect?.("s14in", {
      blocks: joined.blocks,
      outline: info.outline,
      outlineUsable: book.outlineUsable,
      stats,
    });
    const shortPages = new Set(pageBlocks.filter((pb) => pb.short).map((pb) => pb.pageIndex));
    // W-1236: a screenplay's own blocks keep the headings it gave them.
    const scriptBlocks = script ? joined.blocks.filter((b) => script.ids.has(b.id)) : [];
    const headings = timed("s14", () =>
      settleHeadings({
        blocks: scriptBlocks.length
          ? joined.blocks.filter((b) => !script?.ids.has(b.id))
          : joined.blocks,
        outline: info.outline,
        outlineUsable: book.outlineUsable,
        tagged: book.mode === "tagged",
        stats,
        shortPages,
        title: options.metadata?.title ?? info.metadata.title,
      }),
    );
    addRules(headings.rules);
    warnings.push(...headings.warnings);
    for (const b of headings.twice) {
      drops.push(
        ...pageDrop("W-2010", "title-twice", b.pageIndex, b.lines ?? []).map((d) => ({
          ...d,
          wholePage: false,
        })),
      );
    }
    if (scriptBlocks.length) {
      const merged = mergeScriptBlocks(headings.blocks, scriptBlocks, headings.nav);
      headings.blocks = merged.blocks;
      headings.nav = merged.nav;
    }
    let blocks = headings.blocks;
    // W-1703: both sides of a tear-off leaflet contain body text. A title-page
    // classification can split the first column in the middle of a sentence.
    if (cards) {
      for (const b of blocks)
        if (b.kind === "paragraph" && b.className === "title-page") delete b.className;
    }
    // W-115 reference lists: one block per entry.
    const references = timed("s14", () => {
      const own = ownDoi(info.metadata, pages[0], referenceLines(blocks));
      return markReferences(blocks, stats.bodySize, own);
    });
    blocks = references.blocks;
    addRules(references.rules);
    // W-882: a wholly bold paragraph keeps its bold look.
    const bold = keepBoldLook(blocks, stats);
    blocks = bold.blocks;
    if (bold.count) addRules({ "W-882": bold.count });
    inspect?.("headings", headings);
    inspect?.("headed", blocks);

    // S15 footnotes.
    stage("s15");
    // W-92: a citation kept as text after an equation picture is linked like body text.
    const bodyLines = (p: PageLines) => p.lines.filter((l) => !l.furniture || l.floatTail);
    // W-103 (changed in WP-K2): a table written as text (W-130) is linked like body text.
    const textFloats = (p: PageLines) =>
      new Set((p.floats ?? []).filter((f) => f.grid).map((f) => f.id));
    const linkPages = pages.map((p) => ({ index: p.index, links: p.links, lines: bodyLines(p) }));
    const notes = timed("s15", () =>
      linkFootnotes({
        blocks,
        zones: pageBlocks
          .filter((pb) => pb.notes.length)
          .map((pb) => ({
            pageIndex: pb.pageIndex,
            lines: pb.notes,
            continues: pb.continuesNote,
          })),
        // W-2091: a list of notes may go on in a table.
        pages: linkPages.map((p, i) => ({
          ...p,
          floatLines: pages[i]?.lines.filter((l) => l.float),
        })),
      }),
    );
    blocks = notes.blocks;
    // W-700 (WP-AI): the notes' line-end hyphens and dashes are decided as the body's were
    // (S13), against the lexicon of the book's text; no marker reaches S16.
    const noteHyphens = timed("s15", () => resolveHyphens(blocks, undefined, hyphens.unhyphenated));
    addRules(noteHyphens.rules);
    report.hyphens = {
      joined: report.hyphens.joined + noteHyphens.joined,
      kept: report.hyphens.kept + noteHyphens.kept,
    };
    dropStrayJoins(blocks);
    warnings.push(...notes.warnings);
    report.footnotes = { found: notes.found, linked: notes.linked };
    // W-1932: notes that found no reference took no link: theirs are ordinary links to that text.
    const usedLinks = new Set<PdfLink>(notes.trusted ? notes.usedLinks : []);

    // S16 front matter: the printed contents page (W-77, W-102), the cover (W-82), figures
    // (W-79…W-81), ISBN (W-99) and language (W-100).
    stage("s16");
    const skipped: SkippedPage[] = [];
    let removedChars = linesChars(pages.flatMap((p) => p.lines.filter((l) => l.furniture)));
    for (const b of headings.twice) removedChars += linesChars(b.lines ?? []);
    // W-400: the leader dots taken off index lines.
    for (const pb of pageBlocks) removedChars += pb.leaderChars ?? 0;
    let contentsOutcome: "linked" | "dropped" | "none" = "none";
    const contentsPages = timed("s16", () =>
      findContentsPages(
        pages.map((p) => ({ index: p.index, lines: bodyLines(p), links: p.links })),
      ),
    );
    // W-480: the pages with body text, against which a run of contents pages is measured.
    const withText = pages.filter((p) => bodyLines(p).some((l) => l.text.trim() !== "")).length;
    for (const contents of contentsPages) {
      // W-360: on a page the block shares with other text, only the blocks made of the
      // block's own lines go; the rest keeps its reading order.
      const partial: Record<number, Line[]> = {};
      for (const [p, v] of Object.entries(contents.partial ?? {})) partial[Number(p)] = v.lines;
      const lineKey = (l: Line) => `${l.pageIndex}:${l.box.x.toFixed(1)}:${l.box.y.toFixed(1)}`;
      let takenKeys = new Set(Object.values(partial).flatMap((ls) => ls.map(lineKey)));
      // A block holding both the contents' lines and other text means the page's blocks did
      // not split there (S10 read it all as entries): the whole page is the block, as before.
      for (const b of blocks) {
        if (!partial[b.pageIndex] || !b.lines?.length) continue;
        const inside = b.lines.filter((l) => takenKeys.has(lineKey(l))).length;
        if (inside === 0 || inside === b.lines.length) continue;
        const p = b.pageIndex;
        delete partial[p];
        const at = contents.rows.findIndex((r) => r.pageIndex === p);
        const rest = contents.rows.filter((r) => r.pageIndex !== p);
        rest.splice(at < 0 ? rest.length : at, 0, ...(contents.partial?.[p]?.wholeRows ?? []));
        contents.rows = rest;
      }
      takenKeys = new Set(Object.values(partial).flatMap((ls) => ls.map(lineKey)));
      // A label + title heading (W-44) is listed by either part too ("PART I." / "NUMBER…").
      // W-2012: a head the outline leaves out is matched as the text it was before that rule.
      const refs = blocks.flatMap((b): HeadingRef[] =>
        b.kind === "heading" && headings.unlisted.has(b.id)
          ? candidateRef(demote(b, "heading-like")).map((r) => ({ ...r, level: b.level }))
          : b.kind === "heading"
            ? [b.navLabel, ...(b.label ? [inlineText(b.label), inlineText(b.content)] : [])].map(
                (text) => ({ id: b.id, pageIndex: b.pageIndex, text, box: b.box, level: b.level }),
              )
            : // W-1146: short text, for entries that name it by page and whole title.
              candidateRef(b),
      );
      const linked = timed("s16", () =>
        linkContents(contents, refs, {
          pageForNumber: pageForLabel(pageLabels),
          linePitch: stats.linePitch,
          textPages: withText,
        }),
      );
      warnings.push(...linked.warnings);
      // W-480: no contents page after all; its blocks stay as they are.
      if (linked.notContents) continue;
      // W-1146: heading-like text the entries found becomes headings, listed in the nav.
      if (linked.block && linked.promoted?.size) {
        const rank = new Map<string, number>();
        linked.block.entries.forEach((e, i) => {
          if (e.target && !rank.has(e.target)) rank.set(e.target, i);
        });
        const made = promoteHeadings(
          blocks,
          linked.promoted,
          headings.nav,
          rank,
          headings.unlisted,
        );
        for (const id of linked.promoted.keys())
          if (!made.refused.has(id)) headings.unlisted.delete(id);
        blocks = made.blocks;
        headings.nav = made.nav;
        // A paragraph left as it is gets no contents link (W-1146).
        for (const e of linked.block.entries)
          if (e.target && made.refused.has(e.target) && !headings.unlisted.has(e.target))
            delete e.target;
        if (made.count) addRules({ "W-1146": made.count });
      }
      for (const l of linked.usedLinks) usedLinks.add(l);
      const takenBlock = (b: Block) =>
        !!partial[b.pageIndex] &&
        !!b.lines?.length &&
        b.lines.every((l) => takenKeys.has(lineKey(l)));
      const onPages = new Set(contents.pages.filter((p) => !partial[p]));
      const at = blocks.findIndex((b) => onPages.has(b.pageIndex) || takenBlock(b));
      let kept = blocks.filter((b) => !takenBlock(b));
      for (const p of contents.pages) if (!partial[p]) kept = removePageBlocks(kept, p);
      const contentsLinesOf = (p: number) => partial[p] ?? bodyLines(pages[p] as PageLines);
      const contentsDrop = (rule: string, p: number) =>
        partial[p]
          ? pageDrop(rule, "contents", p, contentsLinesOf(p)).map((d) => ({
              ...d,
              wholePage: false,
            }))
          : pageDrop(rule, "contents", p, contentsLinesOf(p));
      if (linked.block) {
        contentsOutcome = "linked";
        let insertAt = at < 0 ? kept.length : Math.min(at, kept.length);
        // W-360: a block sharing its page goes after the page's text that starts above it (the
        // editorial's other column), not between its columns.
        const first = contents.pages[0] as number;
        const shared = partial[first];
        if (shared?.length) {
          const top = Math.min(...shared.map((l) => l.box.y));
          kept.forEach((b, i) => {
            if (b.pageIndex === first && b.box && b.box.y < top && i >= insertAt) insertAt = i + 1;
          });
        }
        kept.splice(insertAt, 0, linked.block);
      } else {
        if (contentsOutcome === "none") contentsOutcome = "dropped";
        for (const p of contents.pages) {
          if (!partial[p])
            skipped.push({ pageIndex: p, label: pageLabel(p), reason: "contents-dropped" });
          removedChars += linesChars(contentsLinesOf(p));
          drops.push(...contentsDrop("W-77", p));
        }
      }
      if (linked.block)
        // The linked block's own text replaces the pages' text, so count the pages as removed
        // and the block as kept.
        for (const p of contents.pages) {
          removedChars += linesChars(contentsLinesOf(p));
          // W-150: the linked contents block's text replaces the page's.
          drops.push(...contentsDrop("W-102", p));
        }
      blocks = kept;
    }
    // W-1882: the entries of the contents blocks left as they are show their page numbers.
    const numbered = restorePageNumbers(blocks);
    if (numbered.entries) addRules({ "W-1882": numbered.entries });
    removedChars += numbered.leaderChars;
    const unprovenChars = numbered.unproven;

    const imagePage = (p: PageLines): ImagePage => ({
      index: p.index,
      width: p.width,
      height: p.height,
      kind: p.triage.kind,
      // W-114: pictures inside a float region are drawn into the float's picture.
      images: outsideFloats(p.images, p.floats),
      lines: p.lines,
      regions: layouts[p.index]?.regions.map((r) => r.box),
    });
    const source = {
      image: (pageIndex: number, id: string) => (session as ExtractorSession).image(pageIndex, id),
      // Bound: an unbound session method loses its document and the render silently fails.
      render:
        session.render && turned.size
          ? turnedRenderer(session.render.bind(session), turned)
          : session.render?.bind(session),
      jpeg: session.jpeg?.bind(session),
    };
    const first = pages[0];
    const skipPages = new Set<number>();
    let cover: EpubBook["cover"];
    // W-743 (WP-AK): page 1 drawn as the cover (whole, or its page-sized picture with all
    // that is drawn over it) while its text stays in the book.
    let renderedCover: number | undefined;
    const callerCover = options.metadata?.cover;
    if (callerCover && !imageType(callerCover))
      warnings.push("cover-unreadable: the cover is not a JPEG or PNG; left out.");
    if (first) {
      const chosen = await timedAsync("s16", () =>
        chooseCover({
          page: imagePage(first),
          source,
          callerCover: callerCover && imageType(callerCover) ? callerCover : undefined,
          // W-82 (changed in WP-G): a one-page document's text is not a cover.
          otherText: pages.some((p) => p.index !== first.index && bodyLines(p).length > 0),
          // W-1236 (WP-BY): a screenplay's first page is typed text, never drawn as the cover.
          renderPage: script ? false : undefined,
        }),
      );
      warnings.push(...chosen.warnings);
      cover = chosen.cover;
      // W-743: only a cover photo (its largest picture over COVER_PHOTO_SHARE of the page) in a
      // book of more pages; an article's first page drawn as the cover keeps its figures.
      const pageArea = first.width * first.height || 1;
      const biggest = Math.max(
        0,
        ...first.images.filter((i) => !i.mask).map((i) => i.box.width * i.box.height),
        ...floats.floats
          .filter((f) => f.pageIndex === first.index)
          .map((f) => f.box.width * f.box.height),
      );
      if (
        (chosen.how === "render" || (chosen.how === "image" && source.render !== undefined)) &&
        !chosen.removePage &&
        pages.length > 1 &&
        biggest >= COVER_PHOTO_SHARE * pageArea
      )
        renderedCover = first.index;
      // W-82, W-112: where the opening page is already reflowed as prose,
      // keep its rendered copy available without making it the opening screen.
      // Count only lines from this page, even in a paragraph continued on page 2.
      if (
        cover &&
        chosen.how === "render" &&
        first.triage.kind === "text" &&
        !first.images.length &&
        biggest === 0 &&
        !picturedPages.has(first.index)
      ) {
        let words = 0;
        for (const b of blocks) {
          if (
            b.pageIndex !== first.index ||
            b.kind !== "paragraph" ||
            b.role ||
            b.className === "title-page"
          )
            continue;
          for (const l of b.lines ?? [])
            if (l.pageIndex === first.index) words += coverWords(l.text);
          if (words > COVER_MAX_WORDS) {
            cover.auxiliary = true;
            break;
          }
        }
      }
      // W-1236: a screenplay's title page stays: its text is the title.
      if (chosen.removePage && !script?.titlePages.has(first.index)) {
        blocks = removePageBlocks(blocks, first.index);
        skipPages.add(first.index);
        skipped.push({ pageIndex: first.index, label: pageLabel(first.index), reason: "cover" });
        removedChars += linesChars(bodyLines(first));
        drops.push(
          ...pageDrop(
            "W-82",
            chosen.how === "image" ? "cover-picture" : "cover",
            first.index,
            bodyLines(first),
          ),
        );
      }
    }
    const figures = await timedAsync("s16", () =>
      placeFigures({
        blocks,
        pages: pages.map(imagePage),
        source,
        repeated: furniture.images,
        skipPages,
        coverPage: renderedCover,
        linePitch: stats.linePitch,
        bodySize: stats.bodySize,
        overTime,
      }),
    );
    // W-1283 (new in WP-CY): a figure stage that passed the hard cap gives up; a book without
    // the figures it has not drawn yet would be missing content.
    if (figures.stopped) return giveUp(timeout);
    blocks = figures.blocks;
    warnings.push(...figures.warnings);
    report.images = figures.figures;
    // W-114/W-92: float regions become pictures of the page, captions kept as text.
    const placedFloats = await timedAsync("s16", () =>
      placeFloats({
        blocks,
        // W-743: a picture region on a page drawn whole as the cover, with no text inside it,
        // is in the cover already.
        floats: floats.floats.filter(
          (f) =>
            !skipPages.has(f.pageIndex) &&
            !(
              f.pageIndex === renderedCover &&
              !pages[f.pageIndex]?.lines.some((l) => l.float === f.id)
            ),
        ),
        render: source.render,
        bodySize: stats.bodySize,
        stats,
        columnWidth: (pageIndex, box) => {
          const mid = box.x + box.width / 2;
          const r = layouts[pageIndex]?.regions.find(
            (g) => mid >= g.box.x && mid <= g.box.x + g.box.width,
          );
          return r?.box.width ?? (pages[pageIndex]?.width ?? box.width) * 0.75;
        },
        overTime,
      }),
    );
    if (placedFloats.stopped) return giveUp(timeout);
    // W-70/W-114: a contents entry whose block went into a float points at what follows it.
    const navBefore = blocks.map((b) => b.id);
    blocks = placedFloats.blocks;
    // W-450: a page picture is a page of its own, with alt text saying what it is and why.
    const pictureIds = new Map((pagePictures?.made ?? []).map((f) => [f.id, f.pageIndex]));
    if (pictureIds.size) {
      const shown = new Set<number>();
      blocks = blocks.map((b) => {
        const at = b.kind === "figure" ? pictureIds.get(b.id) : undefined;
        if (b.kind !== "figure" || at === undefined) return b;
        shown.add(at);
        const rule = picturedPages.get(at) ?? "";
        return { ...b, fullPage: true, width: 1, alt: pagePictureAlt(pageLabel(at), rule) };
      });
      for (const [i, rule] of picturedPages)
        warnings.push(
          shown.has(i)
            ? `page-picture: page ${pageLabel(i)} kept as a picture of the page (${rule})`
            : `page-picture-missing: page ${pageLabel(i)} could not be drawn; its text is left out (${rule})`,
        );
    }
    headings.nav = retargetNav(headings.nav, navBefore, blocks, placedFloats.captionTitles);
    warnings.push(...placedFloats.warnings);
    Object.assign(figures.images, placedFloats.images);
    report.images += placedFloats.placed;

    // W-1850/W-1851: and what is printed sideways, drawn or written upright.
    const besides = await timedAsync("s16", () =>
      placeSideways(
        blocks,
        sideFloats.filter((f) => !skipPages.has(f.pageIndex) && f.pageIndex !== renderedCover),
        { render: source.render, bodySize: stats.bodySize, overTime },
      ),
    );
    if (besides.stopped) return giveUp(timeout);
    blocks = besides.blocks;
    warnings.push(...besides.warnings);
    Object.assign(figures.images, besides.images);
    report.images += Object.keys(besides.images).length;
    for (const f of sideFloats) {
      if (besides.failed.some((x) => x.runs === f.runs) || skipPages.has(f.pageIndex))
        pages[f.pageIndex]?.rotated.push(...f.runs);
      else if (f.pageIndex !== renderedCover)
        addRules({
          [f.prose ? "W-2061" : f.region?.kind === "table" ? "W-1850" : "W-1851"]: 1,
        });
    }

    // W-1775: credits printed up the side of a picture are text under it.
    const credits = timed("s16", () =>
      placePhotoCredits(
        blocks,
        pages.filter((p) => !skipPages.has(p.index) && p.index !== renderedCover),
        stats.bodySize,
      ),
    );
    blocks = credits.blocks;
    drops.push(...credits.drops);
    if (credits.placed) addRules({ "W-1775": credits.placed });
    if (credits.kept) addRules({ "W-1852": credits.kept });

    const single = pages.length === 1 ? pages[0] : undefined;
    const draw = source.render;
    const poster =
      single?.triage.kind === "text" && draw
        ? await timedAsync("s16", () => posterFlow(single, draw, overTime))
        : undefined;
    if (overTime()) return giveUp(timeout);
    if (poster) {
      blocks = poster.blocks;
      headings.nav = [];
      headings.chapterStarts = [];
      figures.images = poster.images;
      figures.tablesAsImages = figures.tablesAsRows = 0;
      report.images = Object.keys(poster.images).length;
      addRules(poster.rules);
    }
    const textPages = pages.filter((p) => p.triage.kind === "text" && bodyLines(p).length > 0);
    const scan = isbnScanPages(textPages);
    const cited = referenceLines(blocks);
    const backFrom =
      textPages.length > ISBN_SCAN_FRONT_PAGES + ISBN_SCAN_BACK_PAGES
        ? (textPages[textPages.length - ISBN_SCAN_BACK_PAGES] as PageLines).index
        : Number.POSITIVE_INFINITY;
    const isbn = timed("s16", () =>
      discoverIsbn(
        scan.map((p) => ({ index: p.index, lines: isbnRows(bodyLines(p), cited) })),
        backFrom,
      ),
    );
    warnings.push(...isbn.warnings);
    const language = timed("s16", () => bookLanguage(blocks));

    // W-1480: account for unmapped pieces of combining marks (W-150, W-83).
    const markPieces = repairMarkPieces(blocks);
    if (markPieces.length) {
      addRules({ "W-1480": markPieces.length });
      for (const piece of markPieces) {
        drops.push(piece);
        removedChars += nonSpace(piece.text);
      }
    }
    // W-705 (WP-AI): lone undecodable ornaments go.
    const ornaments = dropLoneOrnaments(blocks);
    if (ornaments) addRules({ "W-705": ornaments });
    // W-1247: a tall sign's pieces read as the sign.
    const pieces = joinSignPieces(blocks);
    if (pieces) addRules({ "W-1247": pieces });
    inspect?.("blocks", blocks);
    // W-150: S5's furniture joins the ledger last (S16 may have taken lines back as floats).
    // W-1853: and what is still set aside as turned, on every page not drawn whole.
    const named = credits.runs;
    const stamps = marginStampDrops(pages, named);
    const readPages = poster ? [] : pages.filter((p) => p.index !== renderedCover);
    const turnedText = turnedTextDrops(readPages, named);
    if (turnedText.length) addRules({ "W-1853": turnedText.length });
    drops.unshift(...furnitureDrops(pages), ...stamps, ...turnedText);
    inspect?.("ledger", drops);
    // W-1831: a picture in a table's box that the table does not show is in the ledger.
    const unshown = pages
      .filter((p) => !skipPages.has(p.index))
      .flatMap((p) =>
        unshownInTables(p.images, p.floats).map((id) => ({ pageIndex: p.index, id })),
      );
    report.dropped = ledgerReport(
      drops,
      stats.bodySize,
      [...figures.dropped, ...unshown.map((d) => ({ ...d, reason: "in a table" }))],
      figures.inlineSkipped,
    );

    // S17 quality gate (W-83…W-85); the link check (W-110) runs inside S18's assembly.
    stage("s17");
    const extractedChars = pages.reduce((n, p) => n + linesChars(p.lines), 0);
    const quality = timed("s17", () =>
      qualityGate({
        blocks,
        extractedChars,
        removedOnPurpose: removedChars,
        unproven: unprovenChars,
        pages: pages.length,
        lines: pages,
        hasStructure:
          book.outlineUsable || headings.source === "tags" || headings.chapterStarts.length > 1,
      }),
    );
    if (quality.lowStructure)
      warnings.push("low-structure: no outline, tagged headings or chapter starts were found");
    const noText = !blocks.some((b) => b.kind !== "note" && blockText(b).trim() !== "");
    const reportParts = (g?: GiveUp) => ({
      giveUp: g,
      converter: CONVERTER,
      extractor: extractor.name,
      timings: report.timings as Record<string, number>,
      pages: {
        total: pages.length,
        text: book.pageKinds.text,
        imageOnly: book.pageKinds["image-only"],
        blank: book.pageKinds.blank,
        scanned: book.pageKinds["scanned-ocr"],
        skipped,
        ...(picturedPages.size
          ? { pictured: [...picturedPages].map(([pageIndex, rule]) => ({ pageIndex, rule })) }
          : {}),
      },
      sources: {
        mode: book.mode,
        outline: book.outlineUsable
          ? ("used" as const)
          : info.outline.length
            ? ("unusable" as const)
            : ("none" as const),
        headingLevels: headings.source,
      },
      isbnCandidates: isbn.candidates,
      language,
      quality,
    });
    if (noText)
      return giveUp({ code: "no-text", message: "No text was found to put in the book." });
    // W-450 (new in WP-V): pages the book reads out of order (W-84, `scrambledPages`) are kept
    // as pictures in a second pass, while they stay a minority of the pages with text. The first pass still finishes: its result stands if the second fails.
    if (
      !pass.picturePages &&
      session.render &&
      quality.scrambledPages.length &&
      quality.scrambledPages.length + picturedPages.size <
        PICTURED_PAGES_MAX_FRACTION * pages.filter((p) => p.triage.chars > 0).length
    )
      pass.rerun = quality.scrambledPages.map((pageIndex) => ({ pageIndex, rule: "W-84" }));
    if (quality.giveUp) return giveUp(quality.giveUp);
    // W-190 (new in WP-R): a book that is its pictures, with a title over them.
    const pictured = textInPictures(blocks, pages);
    if (pictured) return giveUp(pictured);

    // S18 assembly: PDF links (W-103), files, nav, page list, landmarks, link check (W-110).
    stage("s18");
    onProgress?.({ phase: "write" });
    const links = timed("s18", () =>
      placeLinks({
        blocks,
        pages: pages.map((p) => {
          const tables = textFloats(p);
          const lines = p.lines.filter(
            (l) => !l.furniture || l.floatTail || (l.float && tables.has(l.float)),
          );
          return {
            index: p.index,
            links: p.links,
            textFloats: tables,
            floats: p.floats,
            lines,
            panelLines: p.lines,
          };
        }),
        linePitch: stats.linePitch,
        skip: usedLinks,
      }),
    );
    blocks = unlinkReferenceNumbers(links.blocks).blocks;
    const breaks = restoreNavLines(blocks, headings.nav);
    if (breaks) addRules({ "W-2613": breaks });
    if (links.addresses) addRules({ "W-1933": links.addresses });
    if (links.doiTargets) addRules({ "W-2572": links.doiTargets });
    // W-2361: icons with no text of their own that are links go. Only now are the links known.
    const icons = dropLinkIcons(blocks);
    if (icons) addRules({ "W-2361": icons });
    // W-123: maths italic/bold letters become plain letters in <i>/<b>, in text, alt and nav.
    const mathLetters: MathLetterCounts = { mapped: {}, kept: {} };
    blocks = mapMathLetters(blocks, mathLetters);
    const nav = mapMathLetters(headings.nav, mathLetters);
    addRules(mathLetterRules(mathLetters));
    warnings.push(...links.warnings);
    const pageTitle = poster ? poster.title : titleFromPages(pages, stats.bodySize);
    blocks = moveLicenceNotes(markTitleBlocks(blocks, pageTitle));
    const panels = pages.length === 1 && pages[0] ? panelColumns(blocks, pages[0].lines) : blocks;
    const usePanelHeadings = panels !== blocks && !nav.length;
    blocks = panels;
    const doi = ownDoi(info.metadata, pages[0], cited);
    const metadataTitle = poster ? pageTitle : printedTitle(pages, stats.bodySize);
    const { metadata, sources } = resolveMetadata(
      options.metadata ?? {},
      info.metadata,
      fingerprint,
      {
        language: language.language,
        isbn: isbn.identifier,
        source: isbn.source,
        // W-1990 to W-1992: the title whole, and the details checked against the first pages.
        title: metadataTitle,
        printed: printedOn(pages, doi),
        doi: doiIdentifier(
          ownDoi(info.metadata, pages[0], cited, { forMetadata: true, title: metadataTitle }),
        ),
        // W-1236: a screenplay's title is the first lines of its title page.
        scriptTitle: script?.title,
        screenplay: script !== undefined,
        scriptRunningTitle: script?.runningTitle,
      },
    );
    report.metadata = sources;
    const insideScene = new Set<string>();
    const parallel = markParallelText(blocks, pages, insideScene, nav);
    if (parallel) addRules({ "W-1620": parallel });
    // W-1782: the inline pictures the book still holds, drawn.
    if (inlinePictures.size) {
      const drawn = await timedAsync("s16", () =>
        drawInlinePictures(blocks, inlinePictures, source.render, figures.images),
      );
      if (drawn) addRules({ "W-1782": drawn });
    }
    const out = timed("s18", () =>
      assemble({
        blocks,
        metadata,
        pageCount: pages.length,
        pageLabels,
        unlistedPages: furniture.numbering
          .filter((n) => n.listed === false)
          .map((n) => n.pageIndex),
        nav: poster || usePanelHeadings ? undefined : nav,
        chapterStarts: headings.chapterStarts.filter((id) => !insideScene.has(id)),
        images: figures.images,
        cover,
        spaced: stats.spaced,
      }),
    );
    warnings.push(...out.warnings);
    report.chapters = out.counts.chapters;
    report.headings = Object.values(out.counts.headings).reduce((a, b) => a + b, 0);
    report.pagesSkipped = skipped.map((s) => s.pageIndex);

    // S19 report (W-111).
    const counts = {
      ...out.counts,
      footnotesLinked: notes.linked,
      footnotesUnlinked: Math.max(0, notes.found - notes.linked),
      tablesAsImages: figures.tablesAsImages,
      tablesAsRows: figures.tablesAsRows,
      links: { internal: links.internal, external: links.external, dropped: links.dropped },
      contentsPage: contentsOutcome,
      dropcaps: dropcaps.dropcaps,
      ligatures,
    };
    const details = (g?: GiveUp) =>
      conversionDetails({
        ...reportParts(g),
        metadata: sources,
        counts,
        warnings: [...report.warnings, ...warnings],
      }) as unknown as Record<string, unknown>;
    if (out.giveUp || !out.epub) {
      const g = out.giveUp ?? {
        code: "error" as const,
        rule: "W-110",
        message: "The book could not be written.",
      };
      report.details = details(g);
      return giveUp(g);
    }
    report.details = details();
    finish();
    return { epub: out.epub, report };
  } catch (err) {
    if (signal?.aborted) throw signal.reason ?? err;
    warnings.push(errorText(err));
    return giveUp({
      code: "error",
      rule: "W-94",
      message: "Something went wrong converting this PDF.",
    });
  } finally {
    await session?.close().catch(() => {});
  }
}

/** Removes any `{ kind: "join" }` inline still in the block tree and returns how many. */
function dropStrayJoins(value: unknown): number {
  let n = 0;
  const walk = (v: unknown) => {
    if (Array.isArray(v)) {
      for (let i = v.length - 1; i >= 0; i--) {
        const x = v[i] as { kind?: unknown } | null;
        if (x && typeof x === "object" && x.kind === "join") {
          v.splice(i, 1);
          n++;
        } else walk(x);
      }
    } else if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) if (k !== "lines" && k !== "box") walk(x);
    }
  };
  walk(value);
  return n;
}

/**
 * W-1281: an exception as the report's warning: its name and message, then its stack. V8's stack
 * starts with them; SpiderMonkey's and JavaScriptCore's hold the frames alone, so a failure
 * there (an out-of-memory error among them) said nothing of what it was.
 */
export function errorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const head = `${err.name}: ${err.message}`;
  const stack = err.stack ?? "";
  return stack.startsWith(head) ? stack : stack ? `${head}\n${stack}` : head;
}

/**
 * W-94, W-1880: whether a conversion has run for longer than it may: `wallCapMs` of wall time, by
 * default `WALL_CAP_MS` (an hour), whatever the page count and wherever it runs.
 */
export function timeCapPassed(wallMs: number, wallCapMs: number = WALL_CAP_MS): boolean {
  return wallMs > wallCapMs;
}
