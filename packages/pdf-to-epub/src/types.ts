// The data model shared by every stage. Stages are pure functions from one of these shapes to
// the next, so each can be tested on its own and an extractor can enter the pipeline at raw
// items, pre-built lines or pre-built blocks (rules §1.3).
//
// Coordinates are PDF points with the origin at the top left of the page and y growing
// downward (rules §1.1). Extractors convert before handing data over.

import type { EqGlyph } from "./extract/math-glyphs.ts";

/** An axis-aligned rectangle, top-left origin. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// ---------------------------------------------------------------------------------------------
// Extractor output

/** What we know about one font. Flags come from the extractor when it has them (W-59 step 1). */
export interface FontInfo {
  /** The extractor's key for the font, as used by `RawItem.font`. */
  id: string;
  /** The PDF's own font name, e.g. "ABCDEF+Minion-It"; empty when unknown. */
  name: string;
  /** A generic family hint from the extractor ("serif", "sans-serif", "monospace"). */
  family?: string;
  bold?: boolean;
  black?: boolean;
  italic?: boolean;
  mono?: boolean;
  /** W-59 (WP-F): with `mono`, how many of the font's glyphs share one advance (0: they differ). */
  pitchGlyphs?: number;
  /** W-1510: capitals explicitly named at their ASCII codes in a symbol font. */
  namedCapitals?: string;
  /** W-1540: CMEX10 slots drawn with text equal to the original PDF code. */
  delimiterCodes?: string;
  /** W-2076: some of its hyphens had another character's text ("Figure 4,3" for "Figure 4-3"). */
  readHyphens?: boolean;
  /** W-2400: complete terms for equation descriptions only, null for ambiguous readings. */
  equationWords?: Map<string, string | null>;
  serif?: boolean;
  vertical?: boolean;
  /** W-2127: drawn under a scan of the page, so the print shows another face. */
  unseen?: boolean;
}

/** One text item as the extractor drew it. */
export interface RawItem {
  text: string;
  /** Left of the item's box. */
  x: number;
  /** Top of the item's box. */
  y: number;
  width: number;
  height: number;
  /** y of the baseline. */
  baseline: number;
  /** Font size: the vertical scale of the text transform. */
  size: number;
  /** Writing angle in degrees, counter-clockwise from horizontal. */
  angle: number;
  /** Key into the page's `fonts`. */
  font: string;
  dir: "ltr" | "rtl" | "ttb";
  /** Inside an /Artifact marked-content sequence (W-05). */
  artifact?: boolean;
  /** The struct-tree content id this item belongs to (W-05). */
  mcid?: string;
  /** W-2125: its letters are set apart, and the spaces read between them are closed. */
  setApart?: boolean;
  /** Glyphs the extractor could not map to Unicode, when it can tell (W-02). */
  unmapped?: number;
}

/** A picture drawn on the page. The bytes are fetched on demand (`ExtractorSession.image`). */
/** W-132: an image's placement axes as signs (see RawImage.orient). */
export type Orient = [number, number, number, number];

export interface RawImage {
  id: string;
  box: Box;
  /** Size of the image itself, in pixels. */
  pixelWidth: number;
  pixelHeight: number;
  /** An image mask (a stencil drawn in the fill colour) rather than a picture. */
  mask?: boolean;
  /** W-1674: solid colour of a stencil painted opaquely, outside any optional layer. */
  maskFill?: string;
  /** W-132: the page draws the image mirrored or turned by quarter turns: the placement
   * matrix's axes as signs [a, b, c, d] (each −1, 0 or 1; y down; upright is [1, 0, 0, −1], and
   * is left out). */
  orient?: Orient;
  /** W-132: the page draws the image at an angle that is not a quarter turn, or sheared: its
   * pixels cannot be turned to match; only the page's drawing of its box shows it. */
  slanted?: boolean;
  /** W-133: a rectangular clip trims an image placed square-on; the part of its own pixels left
   * showing, as fractions of its width and height: left, top, right, bottom. */
  crop?: [number, number, number, number];
  /** W-133: a clip trims the image in a way its pixels cannot be cut to (a shape, an image not
   * drawn upright); only the page's drawing of its box shows it. */
  clipShape?: boolean;
  /** W-133: the image's box before its clip trimmed it (a crop of a shape clip is drawn at the
   * resolution its pixels have across this box). */
  placed?: Box;
}

/** A resolved place in the document. */
export interface Destination {
  pageIndex: number;
  /** Top-left-origin y on the target page, when the destination carries one. */
  y?: number;
  /** (WP-H2) The destination's left x, when it carries one (an XYZ destination's left). */
  x?: number;
  /**
   * W-1330 (WP-DQ): the named destination's name, when the link names one: links naming the same
   * destination are one target, even when two destinations share a page and a y.
   */
  name?: string;
}

/** A link annotation (internal or web). */
export interface PdfLink {
  box: Box;
  url?: string;
  target?: Destination;
}

/** One bookmark, with its destination already resolved where possible (W-14). */
export interface OutlineEntry {
  title: string;
  target?: Destination;
  url?: string;
  bold?: boolean;
  italic?: boolean;
  children: OutlineEntry[];
}

/** A node of the PDF's accessibility tags. Leaves point at items by `RawItem.mcid`. */
export interface StructNode {
  role: string;
  alt?: string;
  lang?: string;
  children: Array<StructNode | StructLeaf>;
}

export interface StructLeaf {
  type: "content" | "object" | "annotation";
  id: string;
}

/** Metadata as the PDF states it: Info dictionary, XMP and the catalog's /Lang. */
export interface PdfMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
  creator?: string;
  producer?: string;
  language?: string;
  creationDate?: string;
  modDate?: string;
  /** XMP properties by name ("dc:title", "dc:language", …). */
  xmp: Record<string, string>;
}

/** Facts about the whole document, available before any page is read. */
export interface DocumentInfo {
  pageCount: number;
  metadata: PdfMetadata;
  outline: OutlineEntry[];
  /** One label per page ("i", "ii", "1"…), when the PDF defines them. */
  pageLabels?: string[];
  /** The PDF says it is tagged (/MarkInfo /Marked). */
  marked: boolean;
}

/** Shared by every page entry point. */
/** W-1690: static geometry of blank, displayed PDF form controls. */
export interface BlankWidget {
  box: Box;
  kind: "checkbox" | "radio" | "text" | "signature";
}

interface PageBase {
  widgets?: BlankWidget[];
  index: number;
  width: number;
  height: number;
  images: RawImage[];
  links: PdfLink[];
  structTree?: StructNode;
  /** Painted vector paths (W-114), when the extractor can see them (pdf.js does). */
  paths?: PathBox[];
  /**
   * W-01 (round A): glyphs drawn visibly and glyphs drawn invisibly (text render mode 3 or 7,
   * the way an OCR layer sits over a scan), when the extractor can see the drawing (pdf.js can).
   */
  glyphPaint?: { visible: number; invisible: number };
  /**
   * W-1730: each glyph's own box, font and (TeX's cmex) name, in page points, on a page
   * `glyphPageWanted` names (maths with thin level rules); S3 reads formulas from them.
   */
  mathGlyphs?: EqGlyph[];
}

/**
 * W-114: the bounding box of one painted vector path (a stroke, a fill or both), in page
 * points. Clipping paths and invisible (white or transparent) fills are left out by the
 * extractor. Chart lines, table rules and algorithm boxes are made of these.
 */
export interface PathBox {
  box: Box;
  stroke: boolean;
  fill: boolean;
  /** W-862: a header or footer rule repeated through the document (set by S16). */
  furniture?: boolean;
  /** W-860: painted by a shading (`sh`) over its clip, not filled as a shape. */
  shading?: boolean;
  /** W-2080: the box round small paths past the page's limit: no shape, never read as a sign. */
  gathered?: boolean;
  /** W-2164: the width of the stroke, in page points; the box is that of the line's middle. */
  strokeWidth?: number;
}

/** Raw-item entry (pdf.js): starts at S1. */
export interface ItemsPage extends PageBase {
  entry: "items";
  items: RawItem[];
  /** W-150: text the extractor left out (hidden by a clip, W-133), for the drop ledger. */
  dropped?: Array<{ rule: string; kind?: string; text: string; size?: number }>;
  /** W-2147: the items that stand wholly past the lower edge of their clip, but near it. */
  pastClip?: RawItem[];
  /** W-1740: some of the page's glyphs were read from their fonts' own tables. */
  reread?: boolean;
  /** W-1911: ids of fonts that draw another script at Latin codes by a layout not known. */
  legacyFonts?: string[];
  /** W-1750: the text given for each joined sign that the fonts' tables read only in part. */
  unread?: string[];
  /** W-2295: how the glyphs' shapes agree with their text. */
  shapes?: import("./extract/glyph-decision.ts").GlyphTally;
  /** W-2397: letters of the pages before that this page's glyphs explain. */
  late?: import("./stages/late-letters.ts").LateLetter[];
  fonts: Record<string, FontInfo>;
}

/** Pre-built-lines entry (LiteParse, EdgeParse): character cleanup, then S4 (§1.3). */
export interface LinesPage extends PageBase {
  entry: "lines";
  lines: Line[];
  fonts: Record<string, FontInfo>;
}

/** Pre-built blocks in reading order: the extractor's breaks are hints (§1.3). */
export interface BlocksPage extends PageBase {
  entry: "blocks";
  lines: Line[];
  /** Each hint lists the indices into `lines` that the extractor grouped, in reading order. */
  blockHints: Array<{ lines: number[]; role?: string }>;
  fonts: Record<string, FontInfo>;
}

export type PageInput = ItemsPage | LinesPage | BlocksPage;

/** Decoded pixels for an image, for re-encoding (W-80). */
export interface ImageBytes {
  /** Already-encoded bytes (JPEG/PNG) when the PDF stores them that way… */
  encoded?: { bytes: Uint8Array; mediaType: "image/jpeg" | "image/png" };
  /** …otherwise raw RGBA pixels. */
  rgba?: { data: Uint8ClampedArray; width: number; height: number };
}

/** What to draw when rendering a page or a region of it (W-65, W-82, W-92). */
export interface RenderOptions {
  /** The region to draw, in page points; the whole page when absent. */
  box?: Box;
  /** Pixels per point (1 = 72 dpi). */
  scale: number;
  /** Preferred encoding; PNG when the platform has no JPEG encoder. */
  format?: "png" | "jpeg";
  /** W-114: return the RGBA pixels unencoded (S16 cuts several floats out of one render). */
  raw?: boolean;
  /**
   * W-1850: draw the page turned clockwise by this many degrees more, so text printed sideways
   * on it stands upright; `box` is then in the turned page's points.
   */
  turn?: 90 | 270;
}

/** Draws a page (or part of one) to pixels; injectable so S16 works without a canvas. */
export type PageRenderer = (
  pageIndex: number,
  options: RenderOptions,
) => Promise<ImageBytes | undefined>;

/** An open document. Pages stream in order, so per-page passes can run as they arrive. */
export interface ExtractorSession {
  info: DocumentInfo;
  /** With `ownText`, the text the PDF itself gives: no glyph is read from its font (W-1750). */
  pages(signal?: AbortSignal, ownText?: boolean): AsyncIterable<PageInput>;
  image(pageIndex: number, id: string): Promise<ImageBytes | undefined>;
  /** Renders a page region (S16). Absent, or resolving to undefined, when no canvas exists. */
  render?: PageRenderer;
  /** W-581: encodes pixels as a JPEG. Absent, or resolving to undefined, without an encoder. */
  jpeg?: (rgba: NonNullable<ImageBytes["rgba"]>) => Promise<Uint8Array | undefined>;
  close(): Promise<void>;
}

export interface Extractor {
  name: string;
  open(bytes: Uint8Array, signal?: AbortSignal): Promise<ExtractorSession>;
}

// ---------------------------------------------------------------------------------------------
// S1 Page triage

export type PageKind = "text" | "image-only" | "scanned-ocr" | "blank";

export interface PageTriage {
  index: number;
  kind: PageKind;
  /** W-91 (round A): the page draws its text (not an invisible OCR layer). */
  drawnText?: boolean;
  /** Non-space characters. */
  chars: number;
  letters: number;
  /** W-02 counts. */
  garble: { replacement: number; privateUse: number; control: number; unmapped: number };
  /** W-03 counts: characters in maths fonts or maths blocks, and non-horizontal runs. */
  mathChars: number;
  verticalRuns: number;
  verticalChars: number;
  /** W-121 counts: signs of a broken or legacy-font text layer. */
  script?: ScriptSignals;
  /** W-121: letters drawn by glyphs with no advance width (dots and parts mapped as letters). */
  zeroWidthLetters?: number;
  /** W-1740: some of the page's glyphs were read from their fonts' own tables. */
  reread?: boolean;
  /** W-1911: characters in fonts that draw another script at Latin codes, unread. */
  legacyChars?: number;
  /**
   * W-92 (changed in WP-BK): characters that are neither letters nor garble in any script:
   * decimal digits and dot leaders (three or more of one dot character in a row).
   */
  numerals?: number;
  /** Largest share of the page one image covers, and the share all images cover. */
  largestImageArea: number;
  imageArea: number;
}

/** W-121: per-page counts that show a text layer that maps glyphs to the wrong letters. */
export interface ScriptSignals {
  /** Devanagari characters, and vowel signs or viramas with no consonant before them. */
  devanagari: number;
  badMatras: number;
  /**
   * W-157 (WP-L3): letters of the other scripts whose profile knows its vowel signs (Bengali,
   * Tamil), and the signs with nothing to sit on. Absent when the page has none.
   */
  indic?: number;
  badIndicSigns?: number;
  /** Latin letters, Latin words, and Latin words with legacy-font debris inside them. */
  latinLetters: number;
  latinWords: number;
  oddLatinWords: number;
}

// ---------------------------------------------------------------------------------------------
// S2 Characters and spaces, S11 font parsing

/** Style read from a font (W-59). */
export interface FontStyle {
  bold: boolean;
  italic: boolean;
  mono: boolean;
  smallCaps: boolean;
  math: boolean;
  /** W-1510: capital glyphs to restore when writing the inline text. */
  mathCapitals?: Record<string, string>;
  /** W-2164: a rule runs through the middle of the text. */
  struck?: boolean;
}

/** A clean piece of text on one baseline in one font. */
export interface Run {
  text: string;
  /** W-2164: a fraction set round a bar or a slash, written on one line ("a/b"). */
  fraction?: boolean;
  /** W-1510: a mixed-font fraction or nested script, before and after alphabet recovery. */
  mathReading?: { source: string; text: string };
  x: number;
  /** Top of the box. */
  y: number;
  width: number;
  height: number;
  baseline: number;
  size: number;
  font: string;
  style: FontStyle;
  dir: "ltr" | "rtl";
  /** Position in the extractor's drawing order, for stable tie-breaks (W-96). */
  order: number;
  /** W-2125: its letters are set apart, and the spaces read between them are closed. */
  setApart?: boolean;
  /** Drawn twice on top of itself (W-06). */
  fakeBold?: boolean;
  /** W-270: a limit stacked over or under a big operator (S3); never its line's reference. */
  stackedLimit?: boolean;
  /**
   * W-1410: where a run moved for reading order (W-270's limit, set at its sign's end) is
   * drawn: the left of its ink. What masks or keeps a picture's ink goes by this.
   */
  drawnX?: number;
  /** W-1411: a run set aside as turned (W-04): its writing angle, degrees counter-clockwise. */
  angle?: number;
  artifact?: boolean;
  mcid?: string;
  /** W-109: a small-caps run counts at this size (its capitals' or B), not its own. */
  capSize?: number;
  /**
   * W-1382: the ink a run made of stacked terms covers (a fraction set on its line by W-1303),
   * when it reaches past the run's box.
   */
  ink?: { top: number; bottom: number };
}

export interface SpaceBox extends Box {
  /** W-2097: on a page whose fonts map every Thai sign twice. */
  doubledSigns?: true;
}

export interface CleanRuns {
  /** W-1540: raw delimiters for inline reading, separate from measured runs. */
  delimiters?: { order: number; item: RawItem; text: string; baseline: number }[];
  runs: Run[];
  /** Text more than ROTATION_TOL off horizontal (W-04); never joins body lines. */
  rotated: Run[];
  /**
   * Space characters the PDF draws itself. They are not runs, but a gap one fills is a word
   * space however wide it is (justified lines), never a tab gap (W-08).
   */
  spaces: SpaceBox[];
  /** W-150: the copies W-06 left out (for the drop ledger). */
  overprints?: Run[];
  /** W-1301: thin level strokes and fills on the page (fraction bars among them). */
  bars?: Box[];
  /** W-1730: the page's glyph boxes (`ItemsPage.mathGlyphs`), for formulas read from glyphs. */
  glyphs?: EqGlyph[];
}

// ---------------------------------------------------------------------------------------------
// S3 Lines

/** How a run is separated from the run before it on its line (W-08). */
export type Gap = "none" | "space" | "tab";

export interface LineRun extends Run {
  /** W-1540: a bracket beside this run, or a displaced letter it replaces. */
  openBracket?: string;
  closeBracket?: string;
  movedBracket?: boolean;
  tightBracket?: boolean;
  gapBefore: Gap;
  /** W-2097: the space before this run stands inside a word: the layout counts it, the book leaves it out. */
  insideWord?: boolean;
  script?: "sup" | "sub";
  /** W-1530: the source order of the base run this overlapping script belongs to. */
  scriptStack?: number;
}

/** "float": inside a float region (W-114); its text is in the region's picture, not the flow. */
export type FurnitureKind =
  | "page-number"
  | "running-head"
  | "artifact"
  | "watermark"
  | "rotated"
  | "line-number"
  | "float"
  /** W-1232/W-1233: a screenplay's margin numbers, "(MORE)", "CONTINUED", a repeated cue. */
  | "screenplay";

/**
 * A visual line within one column. A row of text split by a tab gap gives several lines that
 * share `row`; S6 decides whether the gap is a column gutter (W-11, W-25).
 */
export interface Line {
  pageIndex: number;
  runs: LineRun[];
  text: string;
  box: Box;
  /** The reference baseline: the one carrying the most characters (W-12). */
  baseline: number;
  /** The reference size: the size carrying the most characters on that baseline. */
  size: number;
  dir: "ltr" | "rtl";
  row: number;
  /** This piece follows a tab gap on its row. */
  tabBefore: boolean;
  /** Starts with a re-attached drop cap (W-10). */
  dropcap?: boolean;
  /** Sits beside a drop cap, so its indent is not a paragraph cue (W-107). */
  besideDropcap?: boolean;
  /** W-2118: opens a note or a list entry with its number, which had a column of its own. */
  entry?: boolean;
  /** W-2076: a hyphen of the line was read from its outline (`FontInfo.readHyphens`). */
  readHyphen?: boolean;
  /** W-1890, W-1892: text of a panel that a picture would hold otherwise; S7 leaves it out. */
  panel?: true;
  /** Set by S5 when the line is page furniture. */
  furniture?: FurnitureKind;
  /** W-150: the rule that made the line furniture ("W-19"), for the drop ledger. */
  furnitureRule?: string;
  /**
   * W-05 (WP-K2): an Artifact line S5 made furniture though its short stack reads as a
   * sentence (an infographic's statement). S16 gives it back as text when no float took it.
   */
  artifactSentence?: boolean;
  /**
   * W-2364: a small heading that comes on many pages and stays all the same. The page's columns and
   * panels are judged without it, as they were when such a line was taken out.
   */
  returned?: true;
  /** W-1768: a page's foot line given back as text, set by S6: read last, no part of the text. */
  pageFoot?: boolean;
  /**
   * W-114: the id of the float region this line is drawn inside. Such a line also has
   * `furniture: "float"`, so every stage that skips furniture skips it; its text is shown by
   * the region's picture (and in its alt text). Caption lines are NOT marked: they stay body
   * text, and `FloatRegion.caption` points at them.
   */
  float?: string;
  /** W-114/W-81: the id of the float whose caption this line is part of (still body text). */
  caption?: string;
  /** W-92: the id of the float this line follows as text (`FloatRegion.tail`). */
  floatTail?: string;
  /** W-2112: it stood in a figure's box, and carries on the paragraph beside it. */
  figureEdge?: true;
  /**
   * W-1000: a legend entry W-981 took into a figure. It is still counted where the book's
   * column grid (W-117) is measured, as it was before W-981 took it.
   */
  legend?: boolean;
}

/**
 * W-114 Float regions (changed in paper round). A rectangle on a page that is output as a
 * picture of that part of the page (rendered, not extracted), because its text does not read
 * as prose: a vector or raster figure with its tick labels and legend, a table, a display
 * equation, an algorithm or listing box. Found per page after S5 and before S6, from the S3
 * lines, the extractor's images and its vector paths (`PageBase.paths`).
 *
 * For later stages:
 * - The lines inside `box` are marked `furniture: "float"` + `float: id`, so they never become
 *   body text. S6 should treat `box` as an obstacle: a float that crosses a column gutter is a
 *   full-width band boundary (W-25), like a spanning line; a float inside one column belongs to
 *   that column at its top y.
 * - The caption (W-81) stays body text; `caption` lists its lines (already in reading order).
 *   S16 builds `<figure><img/><figcaption>` from the block holding those lines, and places the
 *   figure at the caption (or by `box` in its column when there is no caption).
 * - A display equation's printed number ("(1.2)") is kept as text with an anchor (`number`).
 */
export interface FloatRegion {
  /** Book-unique, e.g. "float-p3-1". */
  id: string;
  pageIndex: number;
  kind: "figure" | "table" | "equation" | "algorithm";
  /** The area rendered as the picture, page points (caption and equation number excluded). */
  box: Box;
  /** The caption's lines, when one was found ("Figure 3:", "Table 2.", "Algorithm 1"). */
  caption?: Line[];
  /** W-2400: recovered letters only for the final equation image description. */
  equationDescription?: string;
  /** The text drawn inside `box`, for alt text when there is no caption. */
  text: string;
  /** W-1894: the words of a labelled picture (W-1832) in reading order, for its alt text. */
  labels?: string;
  /** A display equation's number as printed, without brackets ("1.2"). */
  number?: string;
  /** The region crosses a column gutter (full width on a multi-column page). */
  spanning?: boolean;
  /** Holds a raster picture (a photo, a scan): written as JPEG rather than PNG. */
  raster?: boolean;
  /** W-1674: paired stencils form one picture, drawn separately as line art. */
  stencil?: boolean;
  /**
   * W-92 (changed in X4 round): the rectangle actually drawn: `box` padded, the padding
   * clipped at the nearest prose line on each side so no prose bleeds into the picture.
   */
  crop?: Box;
  /**
   * W-80 (changed in WP-IG): where a display's rows start by their type, when its font's line
   * boxes reach further up, over the line of text above it.
   */
  rowsTop?: number;
  /**
   * W-92 (changed in X4 round): a citation set after the maths on the same line ("[14].")
   * stays text, written after the picture so its link survives. These lines have `floatTail`.
   */
  tail?: Line[];
  /**
   * W-92 (changed in X4 round): parts of prose lines that still fall inside `crop` (a line
   * running beside a tall display); painted white in the picture, except where `keep` (the
   * region's own line boxes) covers them.
   */
  mask?: Box[];
  keep?: Box[];
  /** W-130 (X4 round, fourth pass): a table's cells, when its text can be read as a grid. */
  grid?: TableGrid;
  /** W-131: the typical size (pt) of the text drawn inside it, when it has text. */
  textPt?: number;
  /** W-131: a plot (axis numbers along its edges), not a diagram. */
  chart?: boolean;
  /** W-131: page x (pt) where a display equation may be split: top-level =, +, −. */
  breaks?: number[];
  /** W-2115: one of a figure's lettered panels: the figure it is of, and its label's lines. */
  panel?: { group: string; label: Line[] };
}

/** W-130: a table read from its text: rows of cells, the first `head` rows its header. */
export interface TableGrid {
  head: number;
  /** Text inside the float but outside the table's rules (a DOI line, a note under it). */
  notes?: Line[];
  /** W-1048: a banner over the columns ("Dependent variable: …"), written above the table. */
  lead?: Line[];
  /** W-1831: the page x of the edges between its columns, left to right. */
  columns?: number[];
  /** W-1831: pictures in the table's box that stand in no cell, shown after it. */
  after?: Box[];
  rows: Array<
    Array<{
      lines: Line[];
      span?: number;
      rowHeader?: boolean;
      choices?: { box: Box; label: string }[];
      /** W-1781: photos drawn in the cell, shown after its words. */
      photos?: Box[];
    }>
  >;
}

/** Everything per-page that later passes need; raw items are released after S3. */
export interface PageLines {
  widgets?: BlankWidget[];
  index: number;
  width: number;
  height: number;
  label?: string;
  lines: Line[];
  rotated: Run[];
  images: RawImage[];
  links: PdfLink[];
  triage: PageTriage;
  fonts: Record<string, FontInfo>;
  structTree?: StructNode;
  /** W-114: painted vector paths, from the extractor. */
  paths?: PathBox[];
  /** W-114: float regions (figures, tables, equations, algorithm boxes), set before S6. */
  floats?: FloatRegion[];
}

// ---------------------------------------------------------------------------------------------
// S4 Book triage

/** Why the book is better kept as the PDF (W-91…W-94, W-110, W-111). */
export type GiveUpCode =
  | "scanned"
  | "garbled"
  | "broken-text"
  | "maths"
  | "vertical"
  | "layout"
  | "slides"
  | "no-line-boxes"
  | "quality-retention"
  | "quality-joins"
  | "low-structure"
  | "dead-link"
  | "no-text"
  | "encrypted"
  | "damaged"
  | "timeout"
  | "error";

export interface GiveUp {
  code: GiveUpCode;
  /** A sentence for people. */
  message: string;
  /** The page that decided, when one did. */
  page?: number;
  /** The rule that decided, e.g. "W-91". */
  rule?: string;
}

export interface BookTriage {
  mode: "tagged" | "untagged";
  /** W-14: the outline has enough entries, and enough of them resolve. */
  outlineUsable: boolean;
  pageKinds: Record<PageKind, number>;
  giveUp?: GiveUp;
  /**
   * W-450 (WP-V): the pages whose own text layer is wrong, kept as pictures of the page so the
   * rest of the book converts; `giveUp` is what the book would have given up with.
   */
  pictured?: { pages: number[]; rule: string; giveUp: GiveUp };
}

// ---------------------------------------------------------------------------------------------
// S5 Page furniture

/** The printed page number of one PDF page, for the page list (W-18, W-104). */
export interface PageNumbering {
  pageIndex: number;
  /** The label W-104 uses: the PDF's page label, else the printed number, else the index. */
  label: string;
  /** The number printed on the page, when W-18 found one. */
  printed?: string;
  source: "pdf-label" | "printed" | "offset" | "index";
  roman: boolean;
  /** False when another page with the same number is in the page list instead (W-104). */
  listed?: boolean;
}

export interface FurnitureResult {
  /** The same pages, with furniture lines tagged in `Line.furniture` (never deleted, W-20). */
  pages: PageLines[];
  numbering: PageNumbering[];
  /** W-21: ids of repeated (furniture) images, by page index. */
  images: Record<number, string[]>;
  /** Lines tagged, and how often each rule fired. */
  removed: number;
  rules: Record<string, number>;
  /** W-1840: the lines of the notes kept at the pages' feet. */
  notes: ReadonlySet<Line>;
}

// ---------------------------------------------------------------------------------------------
// S6 Reading order

export interface Region {
  pageIndex: number;
  kind: "column" | "band";
  /** Band number top to bottom, and column within the band in reading order. */
  band: number;
  column: number;
  box: Box;
  lines: Line[];
}

/** One page's regions in reading order (W-23…W-25). */
export interface PageLayout {
  pageIndex: number;
  regions: Region[];
  /** Columns found (1 when the page reads as a single column). */
  columns: number;
  /** x of each column boundary (the middle of its gutter). */
  gutters: number[];
}

// ---------------------------------------------------------------------------------------------
// S7 Book statistics

export interface MarginStats {
  left: number;
  /** First-line indent position, when the book (or page) is indented. */
  indent?: number;
  right: number;
  width: number;
}

export interface BookStats {
  /** B: the body font size (W-28). */
  bodySize: number;
  /** The largest size that is smaller than body type (W-33, W-39; `smallTypeCut`). */
  smallSize?: number;
  bodyFont: string;
  bodyItalic: boolean;
  /** LP and PP (W-29). */
  linePitch: number;
  paraPitch: number;
  spaced: boolean;
  /** W-30/W-31, odd and even pages separately (page index 0 is page 1, odd). */
  odd: MarginStats;
  even: MarginStats;
  /** W-32 local overrides by page index. */
  pages: Record<number, MarginStats>;
  /** Most common first-body-line top and last-body-line bottom, odd and even (W-17). */
  bodyTop: { odd: number; even: number };
  bodyBottom: { odd: number; even: number };
  /** W-2085: the book sets its speech with dashes, so a dash opening a line is no bullet. */
  speech?: boolean;
  /** W-2128: many of the book's pages are poems by their own lines. */
  poems?: boolean;
}

// ---------------------------------------------------------------------------------------------
// S8 Footnote zones, S9 Paragraphs, S10 Block types (per page)

/** S8 output: a page's body regions with the note zone taken out (W-33). */
export interface PageZones {
  /** W-2260: the lines of a list of references that looked like notes: the text ends above them. */
  listed?: Line[];
  pageIndex: number;
  /** The body regions, in reading order, without the note lines. */
  regions: Region[];
  /** The note zone's lines in reading order; empty when the page has none. */
  notes: Line[];
  /** The zone's top line has no marker and continues the previous page's last note (W-74). */
  continuesNote: boolean;
}

/** A list item's marker as S9 found it (W-62, W-63). */
export interface ItemMarker {
  marker: string;
  family: "bullet" | "digit" | "letter" | "roman";
  /** Left of the marker, and of the first character after it (the hanging indent). */
  left: number;
  hangingIndent: number;
}

/** S9 output: one paragraph-like group of lines in one region. */
export interface Paragraph {
  pageIndex: number;
  /** Index of its region in `PageZones.regions`. */
  region: number;
  /** Prose joins its lines; verse keeps them as rows (W-38); code keeps them verbatim (W-41). */
  kind: "prose" | "verse" | "code";
  lines: Line[];
  box: Box;
  /** The reference size: the size carrying most characters (small caps at their capitals). */
  size: number;
  attrs: ParagraphAttrs;
  item?: ItemMarker;
  /** Baseline step from the line above, and to the line below, in the region (none at an edge). */
  stepBefore?: number;
  stepAfter?: number;
  /** W-35 for the last line. */
  endsSentence: boolean;
  /** The last line's spare room to the region's right edge, in pt (W-34; S12 uses it, W-47). */
  lastLineSpare: number;
  /** Which signal started it: a W-36 letter, "verse", "code", "start" (region top) (debugging). */
  signal: string;
}

/** What S10 decided about a page-level paragraph that later book passes need. */
export interface HeadingCandidate {
  /** W-42 cues: (a) size, (b) style, (c) centred and isolated, (d) pattern, (e) after a short page. */
  cues: Array<"size" | "style" | "centred" | "pattern" | "after-short-page">;
  /** Size ÷ B. */
  sizeRatio: number;
  bold: boolean;
  italic: boolean;
  allCaps: boolean;
  smallCaps: boolean;
  centred: boolean;
  /** W-43: which pattern matched. */
  pattern?: "chapter" | "front-back" | "number";
  /** W-44: the "Chapter 3" label printed above this title, merged into it. */
  label?: Inline[];
}

export interface BlockFlow {
  /** Index of the block's region on its page. */
  region: number;
  endsSentence: boolean;
  /** See `Paragraph.lastLineSpare`. */
  lastLineSpare: number;
  stepBefore?: number;
  stepAfter?: number;
  /** The first line starts at the paragraph indent (W-36b), or the block continues a list item. */
  startsIndented?: boolean;
  /** W-42: S14 decides whether it becomes a heading, and at what level. */
  heading?: HeadingCandidate;
  /** W-81: the caption of this image (S16 builds the figure). */
  captionOf?: string;
  /** Never join this block to its neighbours, inside or across pages (W-65…W-67, W-73, W-81). */
  noJoin?: boolean;
}

/** S10 output for one page. */
export interface PageBlocks {
  pageIndex: number;
  /** Body blocks in reading order. Paragraph content is already styled (S11). */
  blocks: Block[];
  /** The page's note-zone lines (S8), for S15. */
  notes: Line[];
  continuesNote: boolean;
  /** W-77: a printed contents page. */
  contentsPage: boolean;
  /** W-67: an index page. */
  indexPage: boolean;
  /** W-400: leader dots taken off index lines (characters, for W-83's removed-on-purpose). */
  leaderChars?: number;
  /** W-45: the last body block ends well above the body bottom. */
  short: boolean;
  /** W-46: the last body text ends mid-sentence. */
  endsMidSentence: boolean;
}

// ---------------------------------------------------------------------------------------------
// Inline content (S11, S15, S12)

export interface InlineStyle {
  /** W-1691: keyboard input paired with its action. */
  keyboard?: boolean;
  bold?: boolean;
  italic?: boolean;
  mono?: boolean;
  smallCaps?: boolean;
  /** W-2164: struck out. */
  struck?: boolean;
  sup?: boolean;
  sub?: boolean;
  /** W-1381: a script inside the sup or sub (a subscript's own subscript, "p_{I}" under δ). */
  inner?: "sup" | "sub";
  /** W-1530: the source order of the base run this overlapping script belongs to. */
  scriptStack?: number;
}

export type Inline =
  | { kind: "text"; text: string; style?: InlineStyle; href?: string }
  /** A PDF page starts here (W-48). */
  | { kind: "page"; pageIndex: number; label: string }
  | { kind: "noteref"; noteId: string; marker: string }
  | { kind: "break" }
  /** `photo` (W-1781): a photo in a table's cell, marked for the narrow pass. */
  | { kind: "image"; imageId: string; alt: string; photo?: boolean }
  /**
   * W-50, W-53: a line join that S13 decides, left by S9 (inside a page) and S12 (across a page
   * or column). The text inline before it ends with the line-end character exactly as printed
   * (a "-", U+2010 or kept soft hyphen U+00AD for "hyphen"; an em or en dash, or "--", for
   * "dash"), the text inline after it starts the next line, and no space is put on either side.
   * Emit it whenever L1's last character is one of `-` U+2010 U+00AD – — or L2 starts with – or
   * —; every other line join is a plain space (W-40). `lineJoin()` in s13-hyphenation.ts says
   * which to emit. S13 removes every marker, so later stages and the writer never see one.
   */
  | { kind: "join"; mark: "hyphen" | "dash" };

// ---------------------------------------------------------------------------------------------
// Blocks (S9, S10 onwards)

export type BlockKind =
  | "paragraph"
  | "heading"
  | "verse"
  | "code"
  | "list"
  | "scene-break"
  | "scene-gap"
  | "figure"
  | "table"
  | "contents"
  | "note"
  | "aside";

export interface BlockBase {
  /** Unique within the book; becomes the element id where one is needed. */
  id: string;
  pageIndex: number;
  /** Where the block sat on its first page, for outline matching and image placement. */
  box?: Box;
  /** The source lines, kept until S18 so joins and hyphen decisions can look back. */
  lines?: Line[];
  /** Page markers written just before the block, for kinds with no inline text (W-104). */
  pageMarkers?: Array<{ pageIndex: number; label: string }>;
  /** What S9–S10 measured, for the book passes (S12–S16). Never written to the EPUB. */
  flow?: BlockFlow;
}

export interface ParagraphAttrs {
  /** W-1620: language declared in the parallel text's credits. */
  language?: string;
  /** "left" (W-128): flush left although its class would centre it (a title page's text). */
  align?: "center" | "right" | "left";
  blockquote?: boolean;
  small?: boolean;
  /** Starts after a blank gap (W-70); set when it is not a full scene gap. */
  gapBefore?: boolean;
  /** W-1448/W-1449: starts after a gap as wide as a scene break's, kept no break in a statement. */
  statementGap?: boolean;
  /** Indented first line, as printed (used by the joins; never emitted as CSS). */
  indented?: boolean;
  /** Visually a heading but not in the nav (W-55), or title-page text (W-56). */
  /** W-115 (paper round): "reference" is one entry of a reference list. */
  /** W-901 (WP-AS): "bold" is a short paragraph set wholly bold (W-882), kept bold. */
  /** W-1231 (WP-BX): "script-…" is one element of a screenplay (cue, dialogue, …). */
  className?: "heading-like" | "title-page" | "reference" | "bold" | ScriptClass;
  dropcap?: boolean;
}

export interface ParagraphBlock extends BlockBase, ParagraphAttrs {
  /** W-1690: blank controls sharing the paragraph's printed label. */
  fields?: (BlankWidget["kind"] | "-" | "–")[];
  kind: "paragraph";
  content: Inline[];
  /** W-126: the opening page's title, or the author line right below it. */
  role?: "title" | "byline";
  /** W-2276: the outline lists it, so it goes on no paragraph above it. */
  listed?: true;
}

export interface HeadingBlock extends BlockBase {
  /** W-1620: a declared language in an illustrated translation. */
  language?: string;
  kind: "heading";
  /** 1–6. */
  level: number;
  content: Inline[];
  /** A "Chapter 3" label above the title (W-44). */
  label?: Inline[];
  /** The text used in the nav. */
  navLabel: string;
  chapterStart: boolean;
  source: "tags" | "outline" | "style" | "pattern" | "contents";
  /** W-2270: found by its words in text that looked like no heading; it opens no reference list. */
  wasText?: boolean;
  /** As printed (W-39 test), kept from the candidate for the W-56 style key. */
  align?: "center" | "right";
  /**
   * W-1231: a screenplay's scene heading or title. W-1305: "run-in", a head cut off the start
   * of its paragraph, shown run into it.
   */
  className?: "script-slug" | "script-title" | "run-in";
}

/** W-1231: the classes of a screenplay's elements. */
export type ScriptClass =
  | "script-action"
  | "script-shot"
  | "script-cue"
  | "script-paren"
  | "script-dialogue"
  | "script-trans"
  | "script-title"
  | "script-title-small"
  | "script-omit"
  | "script-note";

export interface VerseBlock extends BlockBase {
  /** W-1620: successive rows can be in different languages on a title page. */
  rowLanguages?: (string | undefined)[];
  kind: "verse";
  /** One entry per printed line (W-38). */
  rows: Inline[][];
  /**
   * Per row, how far it is indented from the block's left, in steps of about 1.5 em (0–3),
   * so alternating and hanging verse indents survive (W-38, changed after KOReader review).
   */
  indents?: number[];
  align?: "center";
}

export interface CodeBlock extends BlockBase {
  kind: "code";
  text: string;
}

export interface ListItem {
  /** W-1660: PDF annotations can target the item or link from its marker. */
  anchorId?: string;
  markerHref?: string;
  marker: string;
  content: Inline[];
  children?: ListBlock;
  /** W-1390: the item's own source lines, kept until S16 so a float can split the list. */
  lines?: Line[];
}

export interface ListBlock extends BlockBase {
  kind: "list";
  ordered: boolean;
  items: ListItem[];
}

export interface SceneBreakBlock extends BlockBase {
  kind: "scene-break";
  symbol?: string;
  imageId?: string;
}

export interface SceneGapBlock extends BlockBase {
  kind: "scene-gap";
}

export interface FigureBlock extends BlockBase {
  kind: "figure";
  imageId: string;
  /** Width as a share of the region (W-80), 0–1. */
  width: number;
  alt: string;
  caption?: Inline[];
  /** An image-only page: page breaks before and after. */
  fullPage?: boolean;
  table?: boolean;
  /** A PDF link whose rectangle covers the image (W-103). */
  href?: string;
  /** W-114: a picture of a float region of the page, and which kind. */
  float?: FloatRegion["kind"];
  /** W-114: width in em of the reader's text (equations, tables), so text in it reads at size. */
  widthEm?: number;
  /** W-92: a display equation's printed number ("1.2"), written as text beside the picture. */
  number?: string;
  /** W-92 (changed in X4 round): text written right after the picture (a citation, "[14]."). */
  tail?: Inline[];
  /**
   * W-131: hints for a later pass (a narrow-screen one): the picture's text size at print
   * size, its scale, what it shows, and where an equation may be split (image px).
   */
  hints?: {
    textPt?: number;
    pxPerPt?: number;
    kind?: "diagram" | "photo" | "chart" | "equation" | "table-image" | "table";
    breaks?: number[];
  };
  /** W-130: a table written as an HTML table instead of its picture (`imageId` is then ""). */
  grid?: {
    head: number;
    rows: Array<Array<{ content: Inline[]; span?: number; rowHeader?: boolean }>>;
    /** Written under the table. */
    notes?: Inline[];
    /** W-103: a mark in a cell links to the note under its table. */
    noteId?: string;
    /** W-1048: a banner over the columns, written above the table. */
    lead?: Inline[];
  };
}

export interface TableBlock extends BlockBase {
  kind: "table";
  /** Fallback rows when no renderer is available (W-65 step 3). */
  rows: string[][];
}

export interface ContentsEntry {
  content: Inline[];
  /** The heading block id it links to, when matched (W-77). */
  target?: string;
  /** Nesting depth from the entry's indent, 1 = outermost (W-102). */
  level?: number;
  /** The printed page number after the leaders, when there is one (W-66). */
  pageNumber?: string;
  /** W-1882: the leader dots printed between the two, spaces left out. */
  leaders?: number;
  /** W-1142: a subtitle or the authors printed under the entry, shown after its link. */
  after?: Inline[];
}

export interface ContentsBlock extends BlockBase {
  kind: "contents";
  entries: ContentsEntry[];
  /** The page's own title ("Contents"), shown as its heading (W-102). */
  title?: string;
  /** The title's heading level, from the contents entry's place (W-500); 1 when absent. */
  level?: number;
}

export interface NoteBlock extends BlockBase {
  kind: "note";
  /** Book-unique (W-75). */
  noteId: string;
  marker: string;
  content: Inline[];
  /** Further paragraphs of a note that has several (W-71, W-74). */
  more?: Inline[][];
}

export interface AsideBlock extends BlockBase {
  kind: "aside";
  blocks: Block[];
}

export type Block =
  | ParagraphBlock
  | HeadingBlock
  | VerseBlock
  | CodeBlock
  | ListBlock
  | SceneBreakBlock
  | SceneGapBlock
  | FigureBlock
  | TableBlock
  | ContentsBlock
  | NoteBlock
  | AsideBlock;

// ---------------------------------------------------------------------------------------------
// Metadata (W-89, W-97, W-98)

export interface Identifier {
  /** "isbn", "doi", "asin", "uuid", or any other scheme name. */
  scheme: string;
  value: string;
}

export interface Author {
  /** As printed. */
  name: string;
  /** Written as `file-as` when given; never invented. */
  sortName?: string;
  /** A MARC relator code: "aut" (the default), "edt", "trl", "ill"… */
  role?: string;
}

export interface Series {
  name: string;
  /** May be fractional (2.5). */
  index?: number;
}

/** A JPEG or PNG; the type is read from the bytes. */
export type CoverImage = Uint8Array;

/** Metadata supplied by the caller (W-97). A non-empty value here wins over the PDF's. */
export interface MetadataInput {
  title?: string;
  titleSort?: string;
  subtitle?: string;
  authors?: Author[];
  series?: Series;
  identifiers?: Identifier[];
  /** Shorthand for an `isbn` identifier. */
  isbn?: string;
  /** Plain text. */
  description?: string;
  publisher?: string;
  /** YYYY, YYYY-MM or YYYY-MM-DD. */
  published?: string;
  /** BCP 47, e.g. "en" or "fr-CA". */
  language?: string;
  subjects?: string[];
  rights?: string;
  cover?: CoverImage;
  /** The original file name, used only as the last title fallback (W-89). */
  fileName?: string;
  /** dcterms:modified. Defaults to the PDF's ModDate, then a fixed date (W-96, W-98). */
  modified?: string;
}

/** For `updateEpubMetadata` (W-113): a present field replaces, `null` removes, absent keeps. */
export type MetadataUpdate = {
  [K in Exclude<keyof MetadataInput, "fileName">]?: MetadataInput[K] | null;
};

export type MetadataSource = "caller" | "pdf" | "detected" | "default";

/** Fully resolved metadata, as written to the OPF. */
export interface BookMetadata {
  title: string;
  titleSort?: string;
  subtitle?: string;
  authors: Author[];
  language: string;
  /** The package's unique identifier, `urn:uuid:` + this (W-96). Never changes. */
  uuid: string;
  /** Further identifiers (ISBN, DOI…), in the caller's order. */
  identifiers: Identifier[];
  /** The printed edition this book was made from, as `dc:source` (W-99, a print-only ISBN). */
  source?: Identifier;
  series?: Series;
  description?: string;
  publisher?: string;
  published?: string;
  subjects: string[];
  rights?: string;
  /** CCYY-MM-DDThh:mm:ssZ. */
  modified: string;
}

// ---------------------------------------------------------------------------------------------
// Report (W-95)

export type StageName =
  | "extract"
  | "s1"
  | "s2"
  | "s3"
  | "s4"
  | "s5"
  | "s6"
  | "s7"
  | "s8"
  | "s9"
  | "s10"
  | "s11"
  | "s12"
  | "s13"
  | "s14"
  | "s15"
  | "s16"
  | "s17"
  | "s18";

export interface Report {
  extractor: string;
  pages: { total: number } & Record<PageKind, number>;
  sources: { tags: boolean; outline: boolean; geometry: boolean };
  chapters: number;
  headings: number;
  footnotes: { found: number; linked: number };
  furnitureLinesRemoved: number;
  pagesSkipped: number[];
  joins: { crossPage: number };
  hyphens: { joined: number; kept: number };
  images: number;
  /** How often each rule fired, by rule id ("W-08": 1234). */
  rules: Record<string, number>;
  /** Milliseconds per stage. */
  timings: Partial<Record<StageName, number>>;
  warnings: string[];
  gaveUp?: GiveUp;
  /** Every metadata field's value and where it came from (W-111). */
  metadata: Record<string, { value: unknown; source: MetadataSource }>;
  /** The full W-111 report (`conversionDetails` in s19-report.ts), once S16–S19 are wired. */
  details?: Record<string, unknown>;
  /** W-150: the drop ledger, counts per rule and a sample (`ledgerReport` in s19-ledger.ts). */
  dropped?: import("./stages/s19-ledger.ts").LedgerReport;
  /** W-2295: drawn glyphs by whether their shapes are their text's, and those that differ. */
  glyphs?: import("./extract/glyph-decision.ts").GlyphTally;
}

// ---------------------------------------------------------------------------------------------
// API

export type ProgressEvent =
  | { phase: "extract"; page: number; pages: number }
  | { phase: "rebuild"; stage: StageName }
  | { phase: "write" };

export interface ConvertOptions {
  metadata?: MetadataInput;
  /** Defaults to pdf.js. */
  extractor?: Extractor;
  onProgress?: (event: ProgressEvent) => void;
  signal?: AbortSignal;
  /**
   * Bytes the conversion may keep to avoid drawing, decoding or compressing the same thing
   * twice (W-1256, W-1257): more is faster on books with many pictures, never different.
   * Defaults to `CACHE_BYTES` (64 MiB), small enough for a phone; 0 keeps nothing.
   */
  cacheBytes?: number;
  /**
   * The conversion gives up after this many ms of wall time, whatever the page count (W-94,
   * W-1880). Defaults to `WALL_CAP_MS` (an hour), so that the same PDF gives the same book on a
   * slow machine as on a fast one. A host that cannot wait so long passes less, or stops the
   * process or worker the conversion runs in.
   */
  wallCapMs?: number;
}

export type ConvertResult<T = Uint8Array> =
  | { epub: T; report: Report; gaveUp?: undefined }
  | { epub?: undefined; gaveUp: GiveUp; report: Report };
