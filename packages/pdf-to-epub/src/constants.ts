// Tunable constants from the rules (§3). Sizes are points unless the name ends in _EM, which
// is a multiple of the book's body size B, or of the local size where the comment says so.

// S1, W-01…W-03
export const MIN_TEXT_CHARS = 20;
export const SCAN_IMAGE_AREA = 0.85;

// S2, W-04…W-10
export const ROTATION_TOL = 5; // degrees
export const OVERPRINT_TOL = 0.1; // local em
// W-1253 (new in WP-CK): a copy of a run of two characters or more set this close (a drop
// shadow drawn as a second copy of the words, a little to the side) is a copy too.
export const SHADOW_TOL = 0.3; // local em
export const SPACE_MIN_EM = 0.15; // local em (smaller size)
// W-08 (changed in X4 round): between letters of two different fonts (an italic symbol and the
// upright word after it, "fr can", "Ls has") the word space is set narrower; this much is one.
export const SPACE_MIN_EM_FONT_CHANGE = 0.1; // local em (smaller size)
export const TAB_GAP_EM = 0.8; // local em (smaller size)
// W-08 (changed in WP-H round): after a sentence end ("year.") and before a capital ("The"), a
// clearly positive gap is the producer's sentence space (a pen move, no space glyph). Width
// rounding stays well under it; a word joined with no space ("requests.HTTPError") has 0.
export const SENTENCE_SPACE_MIN_EM = 0.02; // local em (smaller size)
// Our reading of W-08: a drawn space fills justified gaps up to this many em; wider gaps stay
// tab gaps even when a space spans them (pdf.js synthesises those across column gutters).
export const SPACE_FILL_MAX_EM = 3;
export const LETTERSPACE_UNIFORMITY = 0.2; // ± share of the median gap
export const DROPCAP_MIN_RATIO = 2.0; // × the text beside it, and × B
export const DROPCAP_MAX_LETTERS = 2;
export const DROPCAP_MIN_LINES = 2;
export const DROPCAP_MAX_LINES = 5;

// S3, W-11…W-13
export const BASELINE_TOL = 0.8; // × smaller size
export const BASELINE_TOL_ACROSS_GAP = 0.25; // × smaller size, W-11 across a gutter-wide gap
export const AXIS_EM = 0.25; // W-11, W-1540: height of the maths axis over the baseline, in em
export const HANG_MIN_BELOW = 0.75; // W-11, W-1540: share of a hanging glyph below its baseline
export const GUTTER_MIN_EM = 1.5; // × larger size: a gap this wide may be a column gutter (W-11)
export const ROW_OVERLAP = 0.5; // of the smaller height
// W-11 (paper round): a small run this long is a line of small type (a note), not a super/subscript.
export const SMALL_LINE_MIN_CHARS = 12;
export const SUPSUB_SIZE_RATIO = 0.85;
export const SUP_RAISE_EM = 0.25; // local em
export const SUPSUB_MIN_SHIFT_EM = 0.1; // local em

// S4, W-14…W-16
export const OUTLINE_MIN_ENTRIES = 3;
export const OUTLINE_MIN_RESOLVED = 0.8;

// S5, W-17…W-22
export const FURNITURE_SCAN_LINES = 2;
export const FURNITURE_GAP_LP = 1.5;
export const PAGENUM_MIN_PAGES = 3;
export const PAGENUM_MIN_FRACTION = 0.1;
export const RUNNING_HEAD_MAX_WORDS = 12;
export const RUNNING_HEAD_MIN_REPEAT = 3;
export const RUNNING_HEAD_MIN_WINDOW = 12; // pages
export const REPEAT_IMAGE_POS_TOL = 2;
export const REPEAT_IMAGE_MIN_FRACTION = 0.3;
export const WATERMARK_MIN_FRACTION = 0.5;

// S6, W-23…W-27
export const COLUMN_MIN_ROWS = 3;
export const COLUMN_CROSS_FACTOR = 0.15; // of rows, at least 1
export const COLUMN_MIN_GUTTER_EM = 1.5;
export const COLUMN_MIN_SHARE = 0.15; // of characters
export const COLUMN_MIN_CHARS_PER_ROW = 15;
// W-117 (paper round): a gutter narrower than COLUMN_MIN_GUTTER_EM counts only where the
// book-wide column grid has one (the same x on several pages).
export const COLUMN_NARROW_GUTTER_EM = 0.8;
export const COLUMN_GRID_MIN_PAGES = 2;
export const COLUMN_GRID_MIN_FRACTION = 0.25; // of pages with at least COLUMN_MIN_ROWS rows
export const COLUMN_GRID_ENOUGH_PAGES = 6; // pages; a gutter this often is a grid gutter anyway
export const COLUMN_GRID_TOL_EM = 1;

// S7, W-28…W-32
export const BODY_GAP_MIN_FRACTION = 0.25;
export const SPACING_BAND_TOL = 2;
export const SPACING_BAND_FRACTION = 0.25;
export const PARA_SPACE_MIN_FRACTION = 0.03;
export const PARA_FACTOR = 1.8;
export const SPACED_PARA_RATIO = 1.3;
export const SPACED_MIN_FRACTION = 0.1;
export const SAME_LEFT_TOL = 1.5;
export const FULL_LINE_FRACTION = 0.8;
export const INDENT_MIN_COUNT = 5;
export const INDENT_MIN_FRACTION = 0.5;
export const INDENT_MAX_EM = 4;
export const RIGHT_EDGE_PERCENTILE = 0.95;
export const LOCAL_STATS_MIN_LINES = 10;
export const LOCAL_STATS_MIN_DEVIATION = 2; // em
/** W-32: lines at the book's own margin or indent that keep a page on the book's margins. */
export const LOCAL_BOOK_MARGIN_LINES = 2;

// S7, W-28 (WP-M): two sizes within this share of each other are the same type size (F3).
// Smaller type (notes W-33, small paragraphs W-39) is cut from each document's own sizes
// (smallTypeCut in S7), not by a fixed ratio.
export const SAME_SIZE_TOL = 0.05;

// S8, W-33
export const NOTE_GAP_LP = 1.0;
export const NOTE_STEP_LP = 1.35; // W-33 (changed in integration): baseline step that separates

// S9, W-34…W-41
export const FIT_SLACK_EM = 0.25;
export const LINE_STEP_TOL = 0.2;
export const SIZE_CHANGE_RATIO = 0.25;
export const JUSTIFY_EDGE_TOL_PT = 1.5; // the tolerance is max(this, JUSTIFY_EDGE_TOL_EM × B)
export const JUSTIFY_EDGE_TOL_EM = 0.15;
export const VERSE_MIN_LINES = 2;
export const CENTER_TOL = 0.15; // of the side gap
export const RIGHT_ALIGN_RATIO = 1.8;
export const BLOCKQUOTE_MIN_EM = 1.5;
// Our reading of W-38 (not in §3): a run of same-left lines is verse when at least this share
// of its line ends look deliberate (the next word would have fitted, or the next line starts
// with a capital while this one stops short of the edge), and at least one had room.
export const VERSE_DELIBERATE_FRACTION = 0.5;
/** W-38: verse rows keep their indent in steps of this many em, up to VERSE_MAX_INDENT. */
export const VERSE_INDENT_STEP_EM = 1.5;
export const VERSE_MAX_INDENT = 3;

// S10, S14, W-42…W-58
export const HEADING_MAX_LINES = 3;
export const HEADING_MAX_WORDS = 20;
export const HEADING_SIZE_RATIO = 1.15;
export const ORPHAN_LINES = 5;
export const OUTLINE_TITLE_MATCH = 0.8;
export const MAX_HEADING_LEVELS = 3;
export const MIN_CHAPTERS = 3;
export const FRONT_MATTER_PAGES = 6;

// S13, W-50…W-53
export const HYPHEN_HALF_MIN_COUNT = 2;
export const HYPHEN_BOOK_WORD_EVIDENCE_MIN = 0.25; // W-52 "book that does not hyphenate"

// Lists, tables, scene breaks, notes, contents (W-62…W-77)
export const BULLET_MAX_CHARS = 6;
export const HANGING_INDENT_TOL = 0.5; // local em
// W-2085: a book that sets its speech with dashes.
export const SPEECH_MIN_LINES = 8; // dash lines that open on a capital
export const SPEECH_OPEN_SHARE = 0.7; // of all dash lines
export const SPEECH_HANGING_MAX_SHARE = 0.1; // of the dash lines that wrap
export const SPEECH_CLOSED_SHARE = 0.7; // of the paragraphs, closed as sentences
export const SPEECH_MARKS_SHARE = 0.1; // of the paragraphs, with a question or an exclamation
export const TABLE_MIN_ROWS = 3;
export const TABLE_ALIGN_TOL = 0.5; // em
export const TABLE_MAX_PROSE_FRACTION = 0.3;
export const TABLE_LABEL_MAX_WORDS = 4; // W-65: a group label between a table's rows
export const TABLE_RENDER_DPI = 200;
export const SCENE_SYMBOL_MAX = 10;
export const ORNAMENT_MAX_EM = 6;
export const SCENE_GAP_PP = 1.3;
/** W-1449: numbered statement labels ("Theorem 2.1") that, with a proof, make a book of statements. */
export const MATHS_STATEMENTS_MIN = 3;
export const NOTE_MATCH_MIN = 0.6;
export const TOC_MIN_ENTRIES = 5;
export const TOC_MIN_FRACTION = 0.5;
export const CONTENTS_MATCH_MIN = 0.6; // of entries
/** W-360: entries each side of a gap needs before a contents block reads as two columns. */
export const CONTENTS_COLUMN_MIN_ENTRIES = 2; // entries
/** W-360: words a row needs to count as prose, for a column beside a contents block. */
export const CONTENTS_PROSE_WORDS = 4; // words
/** W-400: main entries a leader-dot index page needs before its order is judged. */
export const INDEX_ALPHA_MIN_ENTRIES = 8; // entries
/** W-400: the share of next main entries, at least, whose first letter does not go back. */
export const INDEX_ALPHA_SHARE = 0.85;

// Images and cover (W-79…W-82)
export const BACKGROUND_AREA = 0.9;
export const MIN_IMAGE_PX = 16;
export const MIN_IMAGE_AREA = 0.002;
export const RULE_ASPECT = 20;
export const MAX_IMAGE_PX = 2048;
/** W-581: a pixel picture whose PNG takes more bytes a pixel than this is a photo (JPEG). */
export const PHOTO_PNG_BYTES_PER_PX = 1;
export const CAPTION_MAX_GAP_LP = 2;
export const COVER_IMAGE_AREA = 0.8;
export const COVER_RENDER_PX = 1600;
export const COVER_MAX_WORDS = 40;
/** W-743: page 1 drawn whole as the cover keeps its pictures out of the text when its largest
 * picture covers at least this share of the page (a cover photo under its masthead). */
export const COVER_PHOTO_SHARE = 0.5;
// W-132: an extracted picture is checked against the page as drawn, both cut to a small grey grid.
export const SHOWN_RENDER_PX = 600; // the check render's long side, in pixels
export const SHOWN_GRID = 16; // grid cells along each side (fewer when the crop is smaller)
export const SHOWN_CELL_DIFF = 0.25; // a cell differs when its greys (0…1) are this far apart
export const SHOWN_MAX_CELLS = 0.1; // share of differing cells still "the same picture"
export const SHOWN_CHROMA_DIFF = 0.1; // a cell differs when its colourfulness (0…1) is this far apart
export const BLANK_SPREAD = 0.05; // a pixel this far (0…1, any channel) from the box's paper marks it
export const BLANK_MAX_MARKED = 0.005; // share of marked pixels a box can have and still be flat
export const BLANK_RING = 3; // band (check-render pixels) just outside a box sampled for the page's paper
export const FILL_MAX_OFF = 0.0004; // share of a picture's pixels off its main colour still a one-colour fill
export const CROP_INK_BESIDE_TEXT = 0.5; // W-134: a crop with at most this share of its ink outside text lines is text

// Quality gate and giving up (W-83…W-94)
export const MIN_RETENTION = 0.97;
// W-84 (changed in paper round): 0.05 → 0.1; interleaved columns measure 0.25 and more.
export const MAX_BROKEN_JOIN_FRACTION = 0.1;
// W-84 (WP-G round 2): split sentences give up only when this share of the PDF's follow-on
// line pairs is out of order in the book too (clean files ≤ 0.01, interleaved ≥ 0.05).
export const ORDER_MAX_BROKEN_FRACTION = 0.03;
// W-251 (WP-H): when over this share of the follow-on line pairs is out of order (the book reads
// out of order more often than in order), half of MAX_BROKEN_JOIN_FRACTION in split sentences
// is enough to give up.
export const ORDER_SCRAMBLED_FRACTION = 0.5;
// W-450 (WP-V): a page is read out of order when at least this many of its follow-on pairs of
// prose lines are broken, and over this share of them. Measured on dev and wide (65,874 pages):
// of the pages this takes, 92% are pages the judge calls seriously out of order (8+ broken joins);
// at 8 it is 81%, at 9 90%. The share barely matters between 0.1 and 0.2.
export const ORDER_PAGE_MIN_BROKEN = 10;
export const ORDER_PAGE_SCRAMBLED_FRACTION = 0.1;
// W-450 (WP-V): in a book W-84 gives up on, a page with this many broken prose pairs is pictured,
// whatever their share: the judge's line for a page read seriously out of order (8 broken joins).
export const ORDER_PAGE_SERIOUS_BROKEN = 8;
export const STRUCTURE_MIN_PAGES = 60;
export const MAX_FILE_KB = 260;
export const MIN_FILE_KB = 5;
export const SCAN_PAGE_MAX_FRACTION = 0.2;
// W-93 (round A): slide decks.
export const SLIDE_MIN_PAGES = 3;
export const SLIDE_MAX_WORDS = 100; // median words per page
export const SLIDE_MIN_TEXT_SIZE = 0.028; // median text size over the page's height
export const SLIDE_ASPECT_TOL = 0.05; // around 4:3, 16:10, 16:9
export const SLIDE_TITLE_RATIO = 1.2; // a title is this many times the page's median size…
export const SLIDE_MIN_TITLED = 0.2; // …on this share of the pages with text
export const GARBLE_MAX_FRACTION = 0.02;
export const MIN_LETTER_FRACTION = 0.6;
export const MATH_PAGE_MAX_FRACTION = 0.15;
export const MATH_CHAR_PAGE_FRACTION = 0.05;
// W-92 (WP-M): a maths line that runs on in a justified paragraph is not stray maths.
export const RUN_ON_LEFT_EM = 1.5;
export const RUN_ON_RIGHT_EM = 0.5;
export const RUN_ON_PITCH_LP = 1.6;
// W-180 (WP-P): a maths piece in a sentence's row, this near it (× B), is inline maths.
export const INLINE_PIECE_GAP_EM = 1.5;
// W-92 (round A): stacked maths left in the text (see stackedMaths in S16).
export const VERTICAL_MAX_FRACTION = 0.1;
// W-03 (changed in language round): upright CJK glyphs stacked into a column.
export const VERTICAL_CHAIN_MIN = 4; // glyphs
export const VERTICAL_STEP_MAX = 1.3; // × glyph size
// W-121 (new in language round): broken or legacy-font text layers.
export const BROKEN_MATRA_PER_1K = 3; // orphan vowel signs per 1000 Devanagari characters
export const ZERO_WIDTH_LETTERS_PER_1K = 20; // letters drawn with no advance, per 1000 letters
export const LEGACY_LATIN_MIN_FRACTION = 0.5; // of letters, in a book declared non-Latin
export const LEGACY_ODD_WORD_MIN_FRACTION = 0.05; // of Latin words
export const LEGACY_PAGE_ODD_MIN_FRACTION = 0.2; // of Latin words, on a page the tables read (W-1740)
export const LEGACY_CHARS_MAX_FRACTION = 0.2; // of characters, in unread legacy fonts (W-1911)
export const BROKEN_MIN_CHARS = 200; // script characters before a signal counts
// W-450 (WP-V): pages kept as pictures of the page (a wrong text layer, a scrambled page) stay
// under this share of the pages with text; a book more pictured than not is kept as the PDF.
export const PICTURED_PAGES_MAX_FRACTION = 0.5;
// W-94, W-1880: the one time limit, wall time for the whole conversion, against input that never
// ends (the default of `wallCapMs`). It is long because reaching it says how slow the machine is,
// not what the document is: a limit near the time a real book takes refuses it on one machine and
// converts it on another.
export const WALL_CAP_MS = 60 * 60 * 1000;
// W-1256, W-1257 (WP-CM): bytes a conversion keeps to avoid making a drawing, a picture or a
// PNG twice (the default of `cacheBytes`; a phone runs it too), and the PNGs' share of them
// (drawings and pictures share the rest).
export const CACHE_BYTES = 64 * 1024 * 1024;
export const CACHE_PNGS_SHARE = 0.25;

// S16 and S19 book-level extras (W-97…W-113).
export const ISBN_SCAN_FRONT_PAGES = 8;
export const ISBN_SCAN_BACK_PAGES = 3; // text pages
export const ISBN_LIST_PAGE_MIN = 3; // different ISBNs
export const LANG_SAMPLE_WORDS = 5000;
export const LANG_MIN_STOPWORD_FRACTION = 0.15; // of tokens
export const LANG_MIN_MARGIN = 1.5; // × runner-up
export const NAV_MAX_DEPTH = 3;
export const CONTENTS_PAGE_TOL = 1; // page
export const LINK_RECT_OVERLAP = 0.5; // of run area
export const LINK_DEST_Y_TOL = 0.5; // LP
export const BODYMATTER_MAX_FRACTION = 0.25; // of text
export const SMALLCAPS_MIN_RATIO = 0.6;
export const SMALLCAPS_MAX_RATIO = 0.85;
export const GLYPH_MAP_MIN_WORDS = 50;
export const GLYPH_MAP_LEXICON_MIN = 0.8;
export const REPORT_MAX_WARNINGS = 200;
/** W-150: drops listed in the report sample (the full ledger goes to `inspect("ledger")`). */
export const LEDGER_SAMPLE_MAX = 40;

// W-114 float regions, W-92 equation snapshots, W-115 reference lists (changed in paper round).
export const FLOAT_RENDER_SCALE = 3; // px per pt (216 dpi): ≥ 2 device px on phones at text width
export const FLOAT_MAX_RENDER_PX = 2400; // long side
export const FLOAT_ZOOM_PX = 2048; // px across for a full-width figure: 2× a ~1024 px reader (W-114)
export const FLOAT_ZOOM_MAX_AREA = 1_000_000; // px²: the zoom scale stops here (W-114)
export const FLOAT_PAD_PT = 2;
export const FLOAT_CLUSTER_GAP_EM = 0.8; // × B: paths closer than this belong together
export const FLOAT_MIN_PATHS = 4;
export const FLOAT_MIN_WIDTH_EM = 4; // × B
export const FLOAT_MIN_HEIGHT_EM = 2; // × B
export const FLOAT_LABEL_REACH_LP = 1.2; // labels just outside a figure join it
export const FLOAT_PROSE_MIN_WORDS = 7;
// W-114, W-38 (WP-F3): text at least this × B inside an uncaptioned figure is display type (a heading
// over a banner or photo), not a label: labels are set at or under the body size.
export const DISPLAY_TYPE_RATIO = 1.5;
export const FLOAT_TINT_THIN_EM = 0.35; // × B: a tint's border and corner pieces are thinner (W-114)
/** W-862: a rule at the same place on this many pages or more is a header or footer rule. */
export const REPEAT_RULE_MIN_PAGES = 3;
/** W-862: such a rule lies in this outer share of the page's height (as ARTIFACT_EDGE_SHARE). */
export const REPEAT_RULE_EDGE_SHARE = 0.1;
/** W-863: an edge rule this many line pitches or more apart from the rest of a figure leaves it. */
export const FLOAT_EDGE_RULE_APART_LP = 0.5;
/** W-864: grid lines this many or more, evenly spaced, are one chart's grid. */
export const FLOAT_GRID_MIN_LINES = 3;
/** W-864: the largest over the smallest gap between grid lines (even spacing). */
export const FLOAT_GRID_EVEN_RATIO = 1.15;
/** W-867: a column of tick labels this many body sizes or less beside a chart is its axis. */
export const FLOAT_AXIS_REACH_EM = 2.5;
// W-681 (WP-AH): text at least this × B on a filled panel is the page's text, not a figure's
// label; a figure's labels are set smaller.
export const TEXT_PANEL_MIN_SIZE = 0.8;
export const RULE_MAX_THICK_PT = 1.5;
export const TABLE_MIN_CELL_ROWS = 2; // rows of 2+ cells under a "Table N" caption
export const EQUATION_MATH_FRACTION = 0.3; // W-92: of a display line's characters
export const EQUATION_MIN_INSET_EM = 1.5; // × B from the column's left
export const EQUATION_JOIN_LP = 1.15; // rows of one display closer than this
export const REFERENCE_MIN_ENTRIES = 3;

/** Most painted paths kept one by one per page (W-114); past it, small ones are gathered. */
export const MAX_PATHS_PER_PAGE = 6000;
