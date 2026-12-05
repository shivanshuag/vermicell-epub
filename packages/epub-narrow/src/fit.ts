// The fit pass on its own, for the converters: every table in a standard EPUB fitted to a
// 6-inch screen (see fitTables in tables.ts). No EPUB reading or images, so it is cheap to import.

export { SIX_INCH } from "./screen.ts";
export {
  FIT_TABLE_CSS,
  type FitStats,
  fitTables,
  fitTablesXhtml,
  neededChars,
  newFitStats,
  REPEAT_CLASS,
  SMALL_TABLE_FONT_SCALE,
} from "./tables.ts";

import { charsPerLine, SIX_INCH } from "./screen.ts";

/** Characters per line of body text on the 6-inch screen the fit pass measures against. */
export const SIX_INCH_CHARS = charsPerLine(SIX_INCH);
