// narrowEpub: a standard EPUB in, an EPUB for a narrow, tall screen out (about 30-40 characters
// per line). Pure: no file system or network, so it runs in Node and in the browser.
//
// Steps, each only where the book needs it:
//   1. wide tables become one block per row ("Column: value" lines); layout tables are unwrapped;
//   2. figure images drawn at part of the width are widened when their labels need it; figures
//      may be turned a quarter turn onto their own page (option turnFigures, default never);
//      equations that would be too small are reported;
//   3. preformatted code wraps, and long words (URLs, identifiers) may break;
//   4. fixed widths, floats and multiple columns wider than the screen go; side-by-side figures
//      stack.
// Text is never changed; metadata, contents, links, notes and the page list are kept.

import { strFromU8, strToU8 } from "fflate";
import { addItem, type Epub, readEpub, relativeHref, resolvePath, writeEpub } from "./epub.ts";
import { type ImageStats, narrowImages, newImageStats, type TurnFigures } from "./images.ts";
import {
  type CodeStats,
  type LayoutStats,
  narrowLayout,
  narrowStylesheet,
  newCodeStats,
  newLayoutStats,
  scanCode,
} from "./layout.ts";
import { charsPerLine, PALMA, type Screen, TEXT_WIDTH_SHARE } from "./screen.ts";
import { diffStructure, type Snapshot, type StructureChange, snapshot } from "./structure.ts";
import { narrowTables, newTableStats, type TableStats } from "./tables.ts";
import { attr, type El, el, findAll, local, parseXml, writeXml } from "./xml.ts";

export type { TurnFigures } from "./images.ts";
export { MOVE, PALMA, type Screen, SIX_INCH } from "./screen.ts";
export type { PathLink, StructureChange } from "./structure.ts";

export interface NarrowOptions {
  /** The target screen; default the Boox Palma (824 x 1648, 300 dpi). */
  screen?: Partial<Screen>;
  /** Steps to skip (all run by default). */
  skip?: Array<"tables" | "images" | "code" | "layout">;
  /** The separator after a column label in a row block (default ":"). */
  labelSeparator?: string;
  /** Which figures turn a quarter turn onto their own page (default "never"; see TurnFigures). */
  turnFigures?: TurnFigures;
  /**
   * W-1400: line-art pictures (equations, diagrams, charts) wider than this many pixels are
   * shrunk to it, keeping thin strokes, so that a reader that shrinks pictures by dropping pixels
   * loses none on this screen or on one down to about half as wide. Default: the screen's text
   * column (its width less the reader's margins, TEXT_WIDTH_SHARE); 0 leaves every picture as
   * it is.
   */
  pictureWidthPx?: number;
}

export interface NarrowReport {
  screen: Screen & { charsPerLine: number };
  turnFigures: TurnFigures;
  tables: TableStats;
  images: ImageStats;
  code: CodeStats;
  layout: LayoutStats;
  /** Content documents rewritten. */
  documentsChanged: number;
  /**
   * Content documents whose body changed in structure (the added stylesheet link aside), in
   * spine order, with where each rewritten element went in the other copy.
   */
  structure: StructureChange[];
  /** Things the steps could not do, and why. */
  warnings: string[];
  /**
   * Nothing that matters changed: no element was rewritten, no stylesheet was changed and no
   * part of the narrow stylesheet is needed. The result's `epub` is then the input itself, so
   * a caller can give a narrow screen the original book.
   */
  unchanged: boolean;
}

export interface NarrowResult {
  epub: Uint8Array;
  report: NarrowReport;
}

export const NARROW_CSS_PATH = "narrow.css";

const CSS_MARK = "/* Added for a narrow screen. */\n";
const NO_PARTS = { tables: false, turned: false, code: false, images: false };

/** The rules of one part of the narrow stylesheet. */
const narrowCssPart = (part: keyof typeof NO_PARTS) =>
  narrowCss({ ...NO_PARTS, [part]: true }).slice(CSS_MARK.length);

/** The narrow stylesheet an earlier run added to the book. */
function narrowSheetOf(epub: Epub): string | undefined {
  for (const item of epub.items) {
    const data = item.mediaType === "text/css" ? epub.files.get(item.path) : undefined;
    const css = data ? strFromU8(data) : "";
    if (css.startsWith(CSS_MARK)) return css;
  }
  return undefined;
}

/** The stylesheet added to every rewritten document; only the parts the book needs. */
export function narrowCss(parts: {
  tables: boolean;
  turned: boolean;
  code: boolean;
  images: boolean;
}): string {
  let css = CSS_MARK;
  if (parts.images) css += "img { max-width: 100%; height: auto; }\n";
  if (parts.code)
    css +=
      "pre { white-space: pre-wrap; overflow-wrap: anywhere; word-wrap: break-word; }\n" +
      "body, p, li, td, th, dd, a, code, kbd, samp { overflow-wrap: anywhere; word-wrap: break-word; }\n";
  if (parts.tables)
    css +=
      ".narrow-table { margin: 1em 0; }\n" +
      ".narrow-caption { font-size: 0.9em; margin: 0 0 0.4em; text-indent: 0; }\n" +
      ".narrow-row { margin: 0 0 0.5em; padding: 0.3em 0 0; border-top: thin solid; }\n" +
      ".narrow-row p, .narrow-row div { margin: 0.1em 0; text-indent: 0; text-align: left; }\n" +
      ".narrow-lead { font-weight: bold; }\n" +
      ".narrow-cell { padding-left: 1em; text-indent: -1em; }\n" +
      ".narrow-cell figure, .narrow-cell img { text-indent: 0; margin: 0.2em 0; }\n" +
      ".narrow-head { font-size: 0.85em; text-indent: 0; }\n" +
      ".narrow-unwrapped > div { margin: 0.5em 0; }\n";
  if (parts.turned)
    css +=
      ".narrow-turned { page-break-before: always; break-before: page; page-break-after: always; break-after: page; margin: 0; text-align: center; }\n" +
      ".narrow-turned img { display: block; margin: 0 auto; width: auto; max-width: 100%; height: auto; max-height: 85vh; }\n";
  return css;
}

export function narrowEpub(bytes: Uint8Array, options: NarrowOptions = {}): NarrowResult {
  const screen: Screen = { ...PALMA, ...options.screen };
  const chars = charsPerLine(screen);
  const skip = new Set(options.skip ?? []);
  const report: NarrowReport = {
    screen: { ...screen, charsPerLine: chars },
    turnFigures: options.turnFigures ?? "never",
    tables: newTableStats(),
    images: newImageStats(),
    code: newCodeStats(),
    layout: newLayoutStats(),
    documentsChanged: 0,
    structure: [],
    warnings: [],
    unchanged: false,
  };
  const epub = readEpub(bytes);
  const xhtml = epub.items.filter(
    (i) => i.mediaType === "application/xhtml+xml" && !i.properties.includes("nav"),
  );
  const cover = new Set(
    epub.items.filter((i) => i.properties.includes("cover-image")).map((i) => i.path),
  );
  const coverId = findAll(epub.opf.root, (e) => local(e) === "meta" && attr(e, "name") === "cover")
    .map((e) => attr(e, "content"))
    .find(Boolean);
  for (const i of epub.items) if (i.id === coverId) cover.add(i.path);

  // How often each image is used, so a turned image used only once can replace the original.
  const uses = new Map<string, number>();
  const docs = new Map<string, { doc: ReturnType<typeof parseXml>; body: El; before: Snapshot }>();
  for (const item of xhtml) {
    const data = epub.files.get(item.path);
    if (!data) continue;
    let doc: ReturnType<typeof parseXml>;
    try {
      doc = parseXml(strFromU8(data));
    } catch (e) {
      report.warnings.push(
        `${item.path}: not well-formed, left as it is (${(e as Error).message})`,
      );
      continue;
    }
    const body = findAll(doc.root, (e) => local(e) === "body")[0];
    if (!body) continue;
    docs.set(item.path, { doc, body, before: snapshot(body) });
    for (const img of findAll(body, (e) => local(e) === "img")) {
      const p = resolvePath(item.path, attr(img, "src") ?? "");
      uses.set(p, (uses.get(p) ?? 0) + 1);
    }
  }

  const need = { tables: false, turned: false, code: false, images: false };
  const added = new Map<string, string>();
  // A picture's new pixels: in its own file when it is a PNG used once, else in a new PNG (the
  // original kept: something other than an <img> may still point at it).
  const store = (
    path: string,
    p: string,
    data: Uint8Array,
    suffix: string,
    type: "png" | "jpeg" = "png",
  ) => {
    const ext = type === "png" ? /\.png$/i : /\.jpe?g$/i;
    if ((uses.get(p) ?? 0) <= 1 && ext.test(p)) {
      epub.files.set(p, data);
      return relativeHref(path, p);
    }
    let to = added.get(`${p}|${suffix}`);
    if (!to) {
      to = p.replace(/(\.[a-z]+)?$/i, `-${suffix}.${type === "png" ? "png" : "jpg"}`);
      addItem(epub, to, `image/${type}`, data);
      added.set(`${p}|${suffix}`, to);
    }
    return relativeHref(path, to);
  };
  const pictureWidthPx = Math.max(
    0,
    Math.round(options.pictureWidthPx ?? screen.widthPx * TEXT_WIDTH_SHARE),
  );
  for (const [path, { doc, body }] of docs) {
    let changed = false;
    if (!skip.has("images")) {
      const before = report.images.turned;
      changed =
        narrowImages(
          body,
          {
            screen,
            docPath: path,
            resolve: (src) => resolvePath(path, src),
            read: (p) => epub.files.get(p),
            skip: cover,
            turnFigures: options.turnFigures ?? "never",
            storeTurned: (p, data) => store(path, p, data, "turned"),
            pictureWidthPx,
            storeShrunk: (p, data, type) => store(path, p, data, "narrow", type),
          },
          report.images,
        ) || changed;
      if (report.images.turned > before) need.turned = need.images = true;
    }
    if (!skip.has("tables")) {
      const before = report.tables.rows + report.tables.unwrapped;
      if (narrowTables(body, chars, report.tables, path, options.labelSeparator)) changed = true;
      if (report.tables.rows + report.tables.unwrapped > before) need.tables = true;
    }
    if (!skip.has("code") && scanCode(body, chars, report.code)) need.code = true;
    if (!skip.has("layout") && narrowLayout(body, screen, report.layout)) {
      changed = true;
      need.images = true;
    }
    if (changed) {
      epub.files.set(path, strToU8(writeXml(doc)));
      report.documentsChanged++;
    }
  }

  const spineOf = new Map<string, number>();
  epub.spine.forEach((id, i) => {
    const item = epub.items.find((it) => it.id === id);
    if (item && !spineOf.has(item.path)) spineOf.set(item.path, i + 1);
  });
  for (const [path, { before }] of docs) {
    const fragment = spineOf.get(path);
    if (fragment === undefined) continue;
    const change = diffStructure(before, fragment, path);
    if (change) report.structure.push(change);
  }
  report.structure.sort((a, b) => a.fragment - b.fragment);

  let sheetsChanged = false;
  if (!skip.has("layout"))
    for (const item of epub.items.filter((i) => i.mediaType === "text/css")) {
      const data = epub.files.get(item.path);
      if (!data) continue;
      const next = narrowStylesheet(strFromU8(data), screen, report.layout);
      if (next !== undefined) {
        epub.files.set(item.path, strToU8(next));
        sheetsChanged = true;
      }
    }

  // W-1993: a book narrowed before has the sheet; what it holds is not needed again.
  const before = narrowSheetOf(epub);
  if (before)
    for (const part of Object.keys(need) as Array<keyof typeof need>)
      if (need[part] && before.includes(narrowCssPart(part))) need[part] = false;

  const needed = need.tables || need.turned || need.code || need.images;
  if (report.documentsChanged === 0 && !sheetsChanged && !needed && report.images.shrunk === 0) {
    report.unchanged = true;
    return { epub: bytes, report };
  }
  if (need.tables || need.turned || need.code || need.images) {
    const cssPath = cssPathFor(epub);
    addItem(epub, cssPath, "text/css", strToU8(narrowCss(need)));
    // Linked last in every content document, so it wins over the book's own sheet.
    for (const [path, { doc }] of docs) {
      const head = findAll(doc.root, (e) => local(e) === "head")[0];
      if (!head) continue;
      const link = el(head.name.includes(":") ? `${head.name.split(":")[0]}:link` : "link", {
        rel: "stylesheet",
        type: "text/css",
        href: relativeHref(path, cssPath),
      });
      link.selfClosing = true;
      head.children.push(link);
      link.parent = head;
      epub.files.set(path, strToU8(writeXml(doc)));
    }
  }
  return { epub: writeEpub(epub), report };
}

function cssPathFor(epub: Epub): string {
  const dir = epub.opfPath.includes("/")
    ? epub.opfPath.slice(0, epub.opfPath.lastIndexOf("/") + 1)
    : "";
  let p = `${dir}${NARROW_CSS_PATH}`;
  while (epub.files.has(p)) p = p.replace(/\.css$/, "-1.css");
  return p;
}
