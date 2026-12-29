// S18/S19 assembly: a finished block stream → an EpubBook (and its bytes). Page markers for every
// page (W-104), front matter and the body start (W-105), chapter files with size splits and
// notes in one non-linear notes file (W-75), hrefs rewritten to `file#id`, the nav (W-87, W-101),
// landmarks, and the W-110 link check with one repair pass.

import { BODYMATTER_MAX_FRACTION, MAX_FILE_KB, MIN_FILE_KB, NAV_MAX_DEPTH } from "../constants.ts";
import { contentsLabel, notesLabel } from "../epub/labels.ts";
import type {
  EpubBook,
  EpubChapter,
  EpubImage,
  Landmark,
  NavPoint,
  PageTarget,
} from "../epub/model.ts";
import { epubEntries, zipEpub } from "../epub/writer.ts";
import { renderBlocks, safeId } from "../epub/xhtml.ts";
import type {
  Block,
  BookMetadata,
  ContentsBlock,
  GiveUp,
  HeadingBlock,
  Inline,
  NoteBlock,
} from "../types.ts";
import { withoutWordGaps } from "../word-gap.ts";
import { deepSectionEntry } from "./s14-headings.ts";
import { isContentsTitle, isScriptContentsTitle } from "./s16-contents.ts";
import { checkLinks, type LinkCheck } from "./s17-quality.ts";
import { blockText, gridLists, inlineLists, inlineText } from "./s18-inlines.ts";

/** A nav entry as S14 builds it (W-101): the target is a block id. */
export interface NavInput {
  label: string;
  target: string;
  level?: number;
  children: NavInput[];
}

export interface AssembleInput {
  blocks: Block[];
  metadata: BookMetadata;
  /** Number of PDF pages, so every page gets a marker (W-104). */
  pageCount: number;
  /** W-104 label per physical page; the 1-based index when missing. */
  pageLabels?: Array<string | undefined>;
  /** W-104: pages left out of the page list (their number is listed for another page). */
  unlistedPages?: number[];
  /** S14's nav tree; built from h1–h3 headings when absent (W-87). */
  nav?: NavInput[];
  /** S14's chapter starts (W-57); `chapterStart` headings when absent. */
  chapterStarts?: string[];
  images?: Record<string, EpubImage>;
  cover?: EpubBook["cover"];
  spaced?: boolean;
}

export interface AssembleCounts {
  chapterFiles: number;
  chapters: number;
  headings: Record<string, number>;
  paragraphs: number;
  footnotes: number;
  images: number;
  sceneBreaks: number;
  lists: number;
  navEntries: number;
  pageList: number;
  contents: "linked" | "none";
  sizeSplits: number;
}

export interface AssembleResult<T = Uint8Array> {
  book: EpubBook;
  /** The written bytes; absent when the link check failed after repair. */
  epub?: T;
  counts: AssembleCounts;
  links: LinkCheck;
  warnings: string[];
  giveUp?: GiveUp;
}

const FRONT_TITLES =
  /^(contents|table of contents|dedication|acknowledg(e)?ments?|epigraph|also by\b.*|praise for\b.*|foreword|preface|copyright|title page|half[- ]title)$/i;
const BACK_TITLES =
  /^(index|bibliography|glossary|about the author|about the authors|also by\b.*|colophon|endnotes|works cited|references)$/i;

const encoder = new TextEncoder();

export function headingText(h: HeadingBlock): string {
  return (h.navLabel || inlineText(h.content)).replace(/\s+/g, " ").trim();
}

// ---------------------------------------------------------------------------------------------
// W-104 page markers

/** Returns the blocks with a marker for every page, in order, each exactly once. */
export function ensurePageMarkers(
  blocks: Block[],
  pageCount: number,
  label: (page: number) => string,
  warnings: string[] = [],
): Block[] {
  let next = 0;
  const out: Block[] = [];
  const marks = (to: number) => {
    const m: Array<{ pageIndex: number; label: string }> = [];
    for (; next <= to && next < pageCount; next++) m.push({ pageIndex: next, label: label(next) });
    return m;
  };
  for (const block of blocks) {
    if (block.kind === "note") {
      out.push(stripPageInlines(block));
      continue;
    }
    const copy = cloneShallow(block);
    const inlinePages: Array<{ pageIndex: number; label: string }> = [];
    // Markers for pages up to and including this block's first page go before it.
    const before = block.pageIndex >= next ? marks(block.pageIndex) : [];
    const lists = inlineLists(copy);
    // W-104: a heading's text never holds a page marker; its markers go just before it (a
    // heading joined across a page break gets the next page's marker there too).
    const textual = copy.kind === "paragraph" || copy.kind === "verse";
    // Inline page markers inside the block: keep the first of each page, add skipped pages.
    for (const list of lists) {
      for (let i = 0; i < list.length; i++) {
        const inline = list[i] as Inline;
        if (inline.kind !== "page") continue;
        if (inline.pageIndex < next) {
          list.splice(i, 1);
          i--;
          continue;
        }
        const fill = marks(inline.pageIndex);
        inlinePages.push(...fill);
        const inl = fill.map((m) => ({ kind: "page" as const, ...m }));
        list.splice(i, 1, ...inl);
        i += inl.length - 1;
      }
    }
    for (const m of block.pageMarkers ?? [])
      if (m.pageIndex >= next) before.push(...marks(m.pageIndex));
    if (copy.kind === "heading") {
      for (const list of lists) {
        for (let i = list.length - 1; i >= 0; i--) {
          const inline = list[i] as Inline;
          if (inline.kind === "page") list.splice(i, 1);
        }
      }
      // marks() already advanced past the pages found inline; list them in order.
      const inline = inlinePages.splice(0);
      before.push(...inline);
      before.sort((a, b) => a.pageIndex - b.pageIndex);
    }
    if (before.length) {
      const first = lists[0];
      if (textual && first) first.unshift(...before.map((m) => ({ kind: "page" as const, ...m })));
      else copy.pageMarkers = before;
    } else delete copy.pageMarkers;
    if (!textual && copy.pageMarkers === undefined && block.pageMarkers?.length === 0)
      delete copy.pageMarkers;
    out.push(copy);
  }
  const rest = marks(pageCount - 1);
  if (rest.length) {
    // W-104: pages with no content after the last block still get listed, at the end.
    out.push({
      kind: "paragraph",
      id: "pages-end",
      pageIndex: rest[0]?.pageIndex ?? 0,
      content: rest.map((m) => ({ kind: "page" as const, ...m })),
    });
  }
  const seen = new Map<string, number>();
  for (let p = 0; p < pageCount; p++) seen.set(label(p), (seen.get(label(p)) ?? 0) + 1);
  const repeated = [...seen].filter(([, n]) => n > 1).length;
  if (repeated) warnings.push(`page-label-repeated: ${repeated} labels name more than one page`);
  return out;
}

function stripPageInlines<T extends Block>(block: T): T {
  const copy = cloneShallow(block);
  for (const list of inlineLists(copy)) {
    for (let i = list.length - 1; i >= 0; i--) if (list[i]?.kind === "page") list.splice(i, 1);
  }
  return copy;
}

/** A copy whose inline lists can be edited; source lines stay shared. */
function cloneShallow<T extends Block>(block: T): T {
  const { lines, flow, ...rest } = block;
  const copy = structuredClone(rest) as T;
  if (lines) copy.lines = lines;
  if (flow) copy.flow = flow;
  return copy;
}

// ---------------------------------------------------------------------------------------------
// W-105 front matter and the body start

function isFrontBlock(b: Block): boolean {
  if (b.kind === "contents") return true;
  if (b.kind === "paragraph" && b.className === "title-page") return true;
  if (b.kind === "heading" && FRONT_TITLES.test(headingText(b).replace(/[.:]+$/, ""))) return true;
  return false;
}

/** Index of the body-matter start (W-105). */
export function bodyStart(blocks: Block[], starts: Set<string>): number {
  const total = blocks.reduce((n, b) => n + blockText(b).length, 0) || 1;
  let seen = 0;
  let frontEnd = 0;
  let frontHeading = false;
  for (let i = 0; i < blocks.length; i++) {
    const b = blocks[i] as Block;
    if (seen / total > BODYMATTER_MAX_FRACTION) break;
    if (b.kind === "heading" && starts.has(b.id)) {
      if (FRONT_TITLES.test(headingText(b).replace(/[.:]+$/, ""))) {
        frontHeading = true;
      } else {
        // A part heading right above chapter 1 is the start.
        let at = i;
        for (let j = i - 1; j >= 0; j--) {
          const p = blocks[j] as Block;
          if (p.kind === "heading" && p.level < b.level) at = j;
          else if (p.kind !== "heading" && blockText(p).trim()) break;
        }
        return at;
      }
    } else if (b.kind === "heading") frontHeading = FRONT_TITLES.test(headingText(b));
    if (isFrontBlock(b) || frontHeading) frontEnd = i + 1;
    seen += blockText(b).length;
  }
  return Math.min(frontEnd, Math.max(0, blocks.length - 1));
}

// ---------------------------------------------------------------------------------------------
// W-86 files

interface FilePlan {
  blocks: Block[];
  type: NonNullable<EpubChapter["type"]>;
  linear?: false;
}

const sizeOf = (blocks: Block[]) =>
  encoder.encode(renderBlocks(blocks, { images: {} })).length + 600;

/** Splits the stream into files: chapter starts, the body start, full-page figures. */
export function planFiles(blocks: Block[], starts: Set<string>, body: number): FilePlan[] {
  const files: FilePlan[] = [];
  let current: Block[] = [];
  let type: FilePlan["type"] = body > 0 ? "frontmatter" : "chapter";
  let afterBody = body === 0;
  const flush = () => {
    if (current.some((b) => b.kind !== "note")) files.push({ blocks: current, type });
    else if (current.length && files.length) files.at(-1)?.blocks.push(...current);
    else if (current.length) files.push({ blocks: current, type });
    current = [];
  };
  let tocBefore: FilePlan["type"] | undefined;
  blocks.forEach((b, i) => {
    const full = b.kind === "figure" && b.fullPage;
    // W-57 (changed after KOReader review): a chapter start right after a heading-only file
    // ("PART I" then "CHAPTER I") joins it, so no file holds only a heading.
    const headingOnly = current.length > 0 && current.every((x) => x.kind === "heading");
    const prevFull =
      blocks[i - 1]?.kind === "figure" && (blocks[i - 1] as { fullPage?: boolean }).fullPage;
    const startsFile =
      i === body ||
      (b.kind === "heading" && starts.has(b.id) && i > body && !headingOnly) ||
      full ||
      (prevFull && b.kind !== "note");
    if (startsFile && current.length) flush();
    if (i === body) afterBody = true;
    if (afterBody) {
      type = "chapter";
      if (b.kind === "heading" && starts.has(b.id) && BACK_TITLES.test(headingText(b)))
        type = "backmatter";
    }
    // W-105 (changed after KOReader review): a printed contents is always a file of its own,
    // so the title or imprint matter before it and the text after it start on a new page.
    if (b.kind === "contents") {
      if (current.length) flush();
      tocBefore = afterBody ? "chapter" : "frontmatter";
      type = "toc";
    } else if (tocBefore && b.kind !== "note") {
      const next = afterBody ? type : "frontmatter";
      type = "toc";
      if (current.length) flush();
      type = next === "toc" ? tocBefore : next;
      tocBefore = undefined;
    }
    current.push(b);
  });
  flush();
  return files;
}

/** W-86: files over MAX_FILE_KB split at the best boundary nearest the middle. */
export function splitLarge(plan: FilePlan, counter = { n: 0 }): FilePlan[] {
  const size = sizeOf(plan.blocks);
  if (size <= MAX_FILE_KB * 1024 || plan.blocks.length < 2) return [plan];
  const sizes = plan.blocks.map((b) => sizeOf([b]) - 600);
  const prefix: number[] = [];
  let sum = 0;
  for (const s of sizes) {
    sum += s;
    prefix.push(sum);
  }
  const total = sum;
  const min = MIN_FILE_KB * 1024;
  let best = -1;
  let bestScore = Number.POSITIVE_INFINITY;
  for (let i = 1; i < plan.blocks.length; i++) {
    const b = plan.blocks[i] as Block;
    // Notes stay with the block before them.
    if (b.kind === "note") continue;
    const left = prefix[i - 1] as number;
    if (left < min || total - left < min) continue;
    const rank =
      b.kind === "heading"
        ? 0
        : b.kind === "scene-break" || b.kind === "scene-gap"
          ? 1
          : b.kind === "paragraph"
            ? 2
            : 3;
    const score = rank * total + Math.abs(total / 2 - left);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  if (best < 0) return [plan];
  counter.n++;
  return [
    ...splitLarge({ blocks: plan.blocks.slice(0, best), type: plan.type }, counter),
    ...splitLarge({ blocks: plan.blocks.slice(best), type: plan.type }, counter),
  ];
}

/**
 * W-75 (changed after KOReader review): every note that has a reference goes, in reference
 * order, to one notes file at the end of the book, kept out of the linear reading order.
 * KOReader shows a note in its in-page footnote area *and* again wherever the aside sits in the
 * flow, so a note kept in its chapter file showed twice; a note in a non-linear file shows once
 * at the foot of the page that cites it, and still opens as a pop-up. A note with no reference
 * stays at the end of its own file (W-86).
 */
function notesToFile(files: FilePlan[], language?: string): FilePlan | undefined {
  const refOrder = new Map<string, number>();
  for (const f of files)
    for (const b of f.blocks)
      for (const list of inlineLists(b))
        for (const x of list)
          if (x.kind === "noteref" && !refOrder.has(x.noteId))
            refOrder.set(x.noteId, refOrder.size);
  const moved: NoteBlock[] = [];
  for (const f of files) {
    const left: NoteBlock[] = [];
    f.blocks = f.blocks.filter((b) => {
      if (b.kind !== "note") return true;
      if (refOrder.has(b.noteId)) moved.push(b);
      else left.push(b);
      return false;
    });
    f.blocks.push(...left);
  }
  if (moved.length === 0) return undefined;
  moved.sort((a, b) => (refOrder.get(a.noteId) ?? 0) - (refOrder.get(b.noteId) ?? 0));
  const title: HeadingBlock = {
    kind: "heading",
    id: "notes",
    pageIndex: moved[0]?.pageIndex ?? 0,
    level: 1,
    // W-1122 (changed in WP-BE): in the book's language.
    content: [{ kind: "text", text: notesLabel(language) }],
    navLabel: notesLabel(language),
    chapterStart: false,
    source: "style",
  };
  return { blocks: [title, ...moved], type: "backmatter", linear: false };
}

const CONTENTS_TITLE = /^\s*(?:table\s+of\s+)?contents\.?\s*$/iu;

/**
 * W-102 (changed in check round): a printed contents shows one heading. A contents page that
 * runs on to the next page continues the one before it, and a "Contents" heading just before
 * the list is the list's title (the list takes its id, so contents entries that pointed at the
 * heading point at the list), not a second heading above the writer's own.
 */
function oneContents(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    const prev = out.at(-1);
    if (b.kind === "contents" && prev?.kind === "contents") {
      out[out.length - 1] = {
        ...prev,
        entries: [...prev.entries, ...b.entries],
        pageMarkers: [...(prev.pageMarkers ?? []), ...(b.pageMarkers ?? [])],
      };
      continue;
    }
    if (
      b.kind === "contents" &&
      prev?.kind === "heading" &&
      // W-1122 (changed in WP-BE): or the title in another script.
      (CONTENTS_TITLE.test(headingText(prev)) || isScriptContentsTitle(headingText(prev))) &&
      b.pageIndex - prev.pageIndex <= 1
    ) {
      out[out.length - 1] = {
        ...b,
        id: prev.id,
        title: headingText(prev).trim(),
        pageMarkers: [...(prev.pageMarkers ?? []), ...(b.pageMarkers ?? [])],
      };
      continue;
    }
    out.push(b);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Assembly

export function assemble(given: AssembleInput): AssembleResult {
  return assembleWith(given, zipEpub);
}

export function assembleWith<T>(
  given: AssembleInput,
  pack: (entries: ReturnType<typeof epubEntries>) => T,
): AssembleResult<T> {
  // W-2097: the spaces inside words have done their part in the layout.
  const input = {
    ...given,
    blocks: withoutWordGaps(given.blocks),
    nav: withoutWordGaps(given.nav),
  };
  const warnings: string[] = [];
  const label = (p: number) => input.pageLabels?.[p] || String(p + 1);
  const starts = new Set(
    input.chapterStarts ??
      input.blocks.filter((b) => b.kind === "heading" && b.chapterStart).map((b) => b.id),
  );
  let blocks = ensurePageMarkers(input.blocks, input.pageCount, label, warnings);
  // Block ids must be unique (W-110).
  const used = new Set<string>();
  blocks = blocks.map((b) => {
    let id = safeId(b.id);
    for (let n = 2; used.has(id); n++) id = `${safeId(b.id)}-${n}`;
    used.add(id);
    return id === b.id ? b : { ...b, id };
  });
  blocks = oneContents(blocks);

  const body = bodyStart(blocks, starts);
  const counter = { n: 0 };
  const plans = planFiles(blocks, starts, body).flatMap((p) => splitLarge(p, counter));
  // A file left empty by the move (it held only notes) is dropped.
  const notesPlan = notesToFile(plans, input.metadata.language);
  for (let i = plans.length - 1; i >= 0; i--)
    if ((plans[i] as FilePlan).blocks.length === 0) plans.splice(i, 1);
  if (notesPlan) {
    let id = "notes";
    for (let n = 2; used.has(id); n++) id = `notes-${n}`;
    (notesPlan.blocks[0] as HeadingBlock).id = id;
    plans.push(notesPlan);
  }

  // Where each id ended up.
  const fileOf = new Map<string, string>();
  const chapters: EpubChapter[] = plans.map((p, i) => {
    const id = `ch${String(i + 1).padStart(3, "0")}`;
    const heading = p.blocks.find((b): b is HeadingBlock => b.kind === "heading");
    const contents = p.blocks.find((b) => b.kind === "contents");
    const title =
      (heading && headingText(heading)) ||
      (contents?.kind === "contents"
        ? (contents.title ?? contentsLabel(input.metadata.language))
        : undefined) ||
      (p.type === "frontmatter" ? "Front matter" : `Section ${i + 1}`);
    const chapter: EpubChapter = { id, title, blocks: p.blocks, type: p.type };
    if (p.linear === false) chapter.linear = false;
    return chapter;
  });
  const anchorFiles: Record<string, string> = {};
  for (const ch of chapters) {
    const file = `${ch.id}.xhtml`;
    for (const b of ch.blocks) {
      fileOf.set(b.id, file);
      if (b.kind === "figure" && b.grid?.noteId && b.grid.notes?.length)
        fileOf.set(b.grid.noteId, file);
      if (b.kind === "list")
        for (const item of b.items) if (item.anchorId) fileOf.set(item.anchorId, file);
      if (b.kind === "note") {
        fileOf.set(safeId(b.noteId), file);
        anchorFiles[safeId(b.noteId)] = file;
      }
      for (const list of inlineLists(b))
        for (const x of list) {
          if (x.kind === "page") fileOf.set(`page-${x.pageIndex + 1}`, file);
          else if (x.kind === "noteref") anchorFiles[`ref-${safeId(x.noteId)}`] ??= file;
        }
      for (const m of b.pageMarkers ?? []) fileOf.set(`page-${m.pageIndex + 1}`, file);
    }
  }
  const href = (id: string) => {
    const f = fileOf.get(id);
    return f ? `${f}#${id}` : undefined;
  };

  // Rewrite `#id` hrefs (W-103), contents targets (W-102) and figure links; repair once (W-110).
  let unwrapped = 0;
  let retargeted = 0;
  let unlinked = 0;
  const order = blocks.map((b) => b.id);
  const nearestBefore = (id: string): string | undefined => {
    const i = order.indexOf(id);
    for (let j = i - 1; j >= 0; j--) if (fileOf.has(order[j] as string)) return order[j];
    return undefined;
  };
  for (const ch of chapters) {
    ch.blocks = ch.blocks.map((b) => {
      let changed = false;
      const copy = cloneShallow(b);
      // W-103 (changed in WP-K2): links in a text table's cells too.
      if (copy.kind === "figure" && copy.grid) copy.grid = structuredClone(copy.grid);
      for (const list of [...inlineLists(copy), ...gridLists(copy)]) {
        for (const x of list) {
          if (x.kind !== "text" || !x.href?.startsWith("#")) continue;
          const to = href(x.href.slice(1));
          changed = true;
          if (to) x.href = to;
          else {
            delete x.href;
            unwrapped++;
          }
        }
      }
      if (copy.kind === "contents") {
        for (const e of copy.entries) {
          if (!e.target) continue;
          changed = true;
          const raw = e.target.replace(/^#/, "");
          const to = href(safeId(raw)) ?? href(raw);
          if (to) e.target = to;
          else {
            const near = nearestBefore(raw);
            if (near) {
              e.target = href(near);
              retargeted++;
            } else {
              delete e.target;
              unlinked++;
            }
          }
        }
      }
      if (copy.kind === "list")
        for (const item of copy.items) {
          if (item.markerHref?.startsWith("#")) {
            changed = true;
            item.markerHref = href(item.markerHref.slice(1));
            if (!item.markerHref) unwrapped++;
          }
        }
      if (copy.kind === "figure" && copy.href?.startsWith("#")) {
        changed = true;
        const to = href(copy.href.slice(1));
        if (to) copy.href = to;
        else delete copy.href;
      }
      return changed ? copy : b;
    });
  }
  if (unwrapped) warnings.push(`link-unwrapped: ${unwrapped} links lost their target`);
  if (retargeted) warnings.push(`link-retargeted: ${retargeted} contents entries`);
  if (unlinked) warnings.push(`contents-entry-unlinked: ${unlinked} entries kept as plain text`);

  // W-87/W-101 nav.
  const nav = input.nav ?? navFromHeadings(blocks);
  let navCount = 0;
  const toPoints = (entries: NavInput[], depth: number): NavPoint[] =>
    entries.flatMap((e) => {
      const to = href(safeId(e.target)) ?? href(e.target);
      // W-1447: a numbered entry one level deeper stays (S14 kept only those there).
      const children =
        depth < NAV_MAX_DEPTH
          ? toPoints(e.children, depth + 1)
          : depth === NAV_MAX_DEPTH
            ? toPoints(
                e.children.filter((c) => deepSectionEntry(c.label)),
                depth + 1,
              )
            : [];
      if (!to) {
        warnings.push(`nav-dropped: "${e.label}" has no target in the book`);
        return children; // children move up a level
      }
      navCount++;
      return [{ label: cleanLabel(e.label), href: to, children }];
    });
  let toc = toPoints(nav, 1);
  const first = chapters[0];
  const bodyBlock = blocks[body];
  const bodyHref = (bodyBlock && href(bodyBlock.id)) ?? (first ? `${first.id}.xhtml` : undefined);
  if (navCount < 2 && bodyHref) {
    const start = bodyHref.split("#")[0] as string;
    // W-2184: the only heading, further on in the book ("References"), stays after "Start".
    const at = (h: string) => chapters.findIndex((c) => h.split("#")[0] === `${c.id}.xhtml`);
    const only = toc.filter((e) => at(e.href) > at(start));
    toc = [{ label: "Start", href: start, children: [] }, ...only];
    navCount = toc.length;
  }

  const contentsBlock = blocks.find((b) => b.kind === "contents");
  const contentsHref = contentsBlock ? href(contentsBlock.id) : undefined;
  // W-101 (changed in check round): every heading the book shows is in the contents, so the
  // printed contents page and the notes file get entries too, in book order.
  if (navCount >= 2) {
    const fileOf = (h: string) => chapters.findIndex((c) => h.split("#")[0] === `${c.id}.xhtml`);
    const all = (list: NavPoint[]): NavPoint[] => list.flatMap((e) => [e, ...all(e.children)]);
    const add = (label: string, to: string) => {
      if (all(toc).some((e) => e.href === to)) return;
      const point: NavPoint = { label, href: to, children: [] };
      // Into the entry whose part of the book holds the page, before the first entry after it.
      let list = toc;
      for (;;) {
        const at = list.findIndex((e) => fileOf(e.href) > fileOf(to));
        const host = list[(at < 0 ? list.length : at) - 1];
        if (host && all(host.children).some((e) => fileOf(e.href) > fileOf(to))) {
          list = host.children;
          continue;
        }
        if (at < 0) list.push(point);
        else list.splice(at, 0, point);
        return;
      }
    };
    if (contentsHref && contentsBlock?.kind === "contents")
      // W-1122 (changed in WP-BE): an unprinted title in the book's language.
      add(cleanLabel(contentsBlock.title || contentsLabel(input.metadata.language)), contentsHref);
    const notesHref = href("notes");
    if (notesHref) add(notesLabel(input.metadata.language), notesHref);
  }
  if (navCount >= 2) {
    const at = headedBlocks(chapters);
    contentsLeaves(toc, at);
    if (contentsHref) contentsTitleOnce(toc, at, contentsHref);
  }
  settleLevels(chapters, toc);

  // W-105 landmarks.
  const landmarks: Landmark[] = [];
  if (contentsHref)
    landmarks.push({
      type: "toc",
      label:
        (contentsBlock?.kind === "contents" && contentsBlock.title) ||
        contentsLabel(input.metadata.language),
      href: contentsHref,
    });

  // W-104 page list, in reading order; a repeated number is listed once.
  const pageList: PageTarget[] = [];
  const unlisted = new Set(input.unlistedPages ?? []);
  for (const ch of chapters)
    for (const b of ch.blocks) {
      for (const m of b.pageMarkers ?? [])
        if (!unlisted.has(m.pageIndex))
          pageList.push({ label: m.label, href: `${ch.id}.xhtml#page-${m.pageIndex + 1}` });
      for (const list of inlineLists(b))
        for (const x of list)
          if (x.kind === "page" && !unlisted.has(x.pageIndex))
            pageList.push({ label: x.label, href: `${ch.id}.xhtml#page-${x.pageIndex + 1}` });
    }

  const book: EpubBook = {
    metadata: input.metadata,
    chapters,
    toc,
    pageList,
    landmarks,
    images: input.images ?? {},
    cover: input.cover,
    spaced: input.spaced,
  };
  if (notesPlan) book.anchorFiles = anchorFiles;

  const entries = epubEntries(book);
  const links = checkLinks(entries);
  const counts = countBlocks(blocks, chapters.length, starts.size, navCount, pageList.length);
  counts.contents = contentsHref ? "linked" : "none";
  counts.sizeSplits = counter.n;
  counts.images = Object.keys(book.images).length;
  const result: AssembleResult<T> = { book, counts, links, warnings };
  if (links.dead.length || links.duplicateIds.length) {
    const what = links.dead[0]
      ? `${links.dead[0].file} → ${links.dead[0].href}`
      : `duplicate id ${links.duplicateIds[0]?.id}`;
    result.giveUp = {
      code: "dead-link",
      rule: "W-110",
      message: `A link in the book would not resolve (${what}).`,
    };
    return result;
  }
  result.epub = pack(entries);
  return result;
}

/** W-101 labels: no trailing page numbers, leader dots, soft hyphens or line breaks. */
export function cleanLabel(label: string): string {
  return (
    label
      .replace(/­/g, "")
      // A page number set apart by leaders or a wide gap; "Letter 1" keeps its number.
      // W-1123 (changed in WP-BE): other leader dots too.
      .replace(/(?:(?:\s*[.·・･‥⋯]){2,}|\s*…+|\s{2,}|\t)\s*\d{1,4}\s*$/u, "")
      .replace(/(?:\s*[.…·・･‥⋯]){2,}\s*$/u, "")
      .replace(/\s+/g, " ")
      .trim() || label.trim()
  );
}

type Headed = HeadingBlock | ContentsBlock;

/** `file#id` → the heading or printed contents block there. */
function headedBlocks(chapters: EpubChapter[]): Map<string, Headed> {
  const at = new Map<string, Headed>();
  for (const ch of chapters)
    for (const b of ch.blocks)
      if (b.kind === "heading" || b.kind === "contents") at.set(`${ch.id}.xhtml#${b.id}`, b);
  return at;
}

/**
 * W-771 (WP-AL): the printed contents has one entry. A heading that names the contents
 * ("Indice", "Contents") on the printed contents' page or a page next to it, other than the
 * contents block itself, is that page's title (or its running head), and a second contents block
 * there is the rest of the same contents: its entry goes, its
 * children (none after W-501) move up. The heading stays in the text.
 */
export function contentsTitleOnce(
  list: NavPoint[],
  at: Map<string, Headed>,
  contentsHref: string,
): void {
  const contents = at.get(contentsHref);
  if (!contents) return;
  for (let i = 0; i < list.length; i++) {
    const e = list[i] as NavPoint;
    const b = at.get(e.href);
    if (
      e.href !== contentsHref &&
      b &&
      (b.kind === "contents" || isContentsTitle(headingText(b))) &&
      Math.abs(b.pageIndex - contents.pageIndex) <= 1
    ) {
      list.splice(i, 1, ...e.children);
      i--;
      continue;
    }
    contentsTitleOnce(e.children, at, contentsHref);
  }
}

/**
 * W-501: a contents page holds no sections. An entry that lands on the printed contents (or on
 * a heading that names it, "Contents", "Inhalt") is a leaf: the entries under it, which a
 * single heading above everything or a contents title at the top rank gathered there, follow
 * it as its siblings.
 */
export function contentsLeaves(list: NavPoint[], at: Map<string, Headed>): void {
  for (let i = 0; i < list.length; i++) {
    const e = list[i] as NavPoint;
    const b = at.get(e.href);
    const isContents =
      b?.kind === "contents" || (b?.kind === "heading" && isContentsTitle(headingText(b)));
    if (isContents && e.children.length) {
      list.splice(i + 1, 0, ...e.children);
      e.children = [];
    }
    contentsLeaves(e.children, at);
  }
}

/**
 * W-500: heading levels follow the book's contents. An entry's heading is one level below the
 * heading of the nearest entry above it that has one (so entries at one depth share a level,
 * and an entry's children sit one level down); a heading with no entry sits one level below
 * the heading it falls under, by the levels S14 gave. No level is skipped, and the printed
 * contents page's title takes the level of its place.
 */
export function settleLevels(chapters: EpubChapter[], toc: NavPoint[]): void {
  const at = headedBlocks(chapters);
  const assigned = new Map<string, number>();
  const walk = (list: NavPoint[], parent: number) => {
    for (const e of list) {
      const b = at.get(e.href);
      let level = parent;
      if (b) {
        level = assigned.get(b.id) ?? Math.min(parent + 1, 6);
        assigned.set(b.id, level);
      }
      walk(e.children, level);
    }
  };
  walk(toc, 0);
  const stack: Array<{ orig: number; level: number }> = [];
  for (const ch of chapters)
    ch.blocks = ch.blocks.map((b) => {
      if (b.kind !== "heading" && b.kind !== "contents") return b;
      const orig = b.level ?? 1;
      let level = assigned.get(b.id);
      if (level !== undefined) {
        while (stack.length && (stack.at(-1) as { level: number }).level >= level) stack.pop();
      } else {
        while (stack.length && (stack.at(-1) as { orig: number }).orig >= orig) stack.pop();
        level = Math.min((stack.at(-1)?.level ?? 0) + 1, 6);
      }
      stack.push({ orig, level });
      if (level === orig && b.kind === "heading") return b;
      return { ...b, level };
    });
}

/** W-87 fallback: h1–h3 headings, nested by level with no skipped levels (W-101). */
export function navFromHeadings(blocks: Block[]): NavInput[] {
  const roots: NavInput[] = [];
  const stack: Array<{ level: number; node: NavInput }> = [];
  let unnamed = 0;
  for (const b of blocks) {
    if (b.kind !== "heading" || b.level > 3) continue;
    const node: NavInput = {
      label: headingText(b) || `Section ${++unnamed}`,
      target: b.id,
      children: [],
    };
    while (stack.length && (stack.at(-1) as { level: number }).level >= b.level) stack.pop();
    if (stack.length >= NAV_MAX_DEPTH) continue;
    (stack.at(-1)?.node.children ?? roots).push(node);
    stack.push({ level: b.level, node });
  }
  return roots;
}

function countBlocks(
  blocks: Block[],
  files: number,
  chapters: number,
  navEntries: number,
  pageList: number,
): AssembleCounts {
  const c: AssembleCounts = {
    chapterFiles: files,
    chapters,
    headings: {},
    paragraphs: 0,
    footnotes: 0,
    images: 0,
    sceneBreaks: 0,
    lists: 0,
    navEntries,
    pageList,
    contents: "none",
    sizeSplits: 0,
  };
  for (const b of blocks) {
    if (b.kind === "heading") c.headings[`h${b.level}`] = (c.headings[`h${b.level}`] ?? 0) + 1;
    else if (b.kind === "paragraph") c.paragraphs++;
    else if (b.kind === "note") c.footnotes++;
    else if (b.kind === "scene-break" || b.kind === "scene-gap") c.sceneBreaks++;
    else if (b.kind === "list") c.lists++;
  }
  return c;
}
