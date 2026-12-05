// The screen being narrowed for, and what fits on it.

export interface Screen {
  /** Screen width and height in device pixels (portrait). */
  widthPx: number;
  heightPx: number;
  dpi: number;
  /** The reader's body font size in points (the physical size on the screen). */
  fontPt: number;
  /** Text inside an image shown smaller than this (points, physical) counts as unreadable. */
  minTextPt: number;
  /** Characters per line of body text; computed from the above when not given. */
  charsPerLine?: number;
}

/** Boox Palma: 824 x 1648 at 300 dpi. */
export const PALMA: Screen = { widthPx: 824, heightPx: 1648, dpi: 300, fontPt: 10, minTextPt: 6 };
/** reMarkable Paper Pro Move: 954 x 1696 at 264 dpi. */
export const MOVE: Screen = { widthPx: 954, heightPx: 1696, dpi: 264, fontPt: 10, minTextPt: 6 };

/**
 * A 6-inch reader (758 x 1024) at KOReader's default font: 52 to 55 characters per line of body
 * text, measured on screenshots; the low end is used. The width a standard EPUB's tables are
 * fitted to (the fit pass, fitTables).
 */
export const SIX_INCH: Screen = {
  widthPx: 758,
  heightPx: 1024,
  dpi: 167,
  fontPt: 11,
  minTextPt: 6,
  charsPerLine: 52,
};
/** Share of the screen width the text column gets (the reader's margins take the rest). */
export const TEXT_WIDTH_SHARE = 0.9;
/** Share of the screen height a page-filling block gets (status bar, margins). */
export const TEXT_HEIGHT_SHARE = 0.85;
/** An average character is about half an em wide. */
export const CHAR_EM = 0.5;

export const widthPt = (s: Screen) => ((s.widthPx * 72) / s.dpi) * TEXT_WIDTH_SHARE;
export const heightPt = (s: Screen) => ((s.heightPx * 72) / s.dpi) * TEXT_HEIGHT_SHARE;
/** The text column in CSS px (96 per inch). */
export const widthCssPx = (s: Screen) => (widthPt(s) * 96) / 72;

export function charsPerLine(s: Screen): number {
  return s.charsPerLine ?? Math.round(widthPt(s) / (s.fontPt * CHAR_EM));
}
