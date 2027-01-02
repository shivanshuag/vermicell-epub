# Numeric limits in pdf-to-epub: static audit (WP-L phase 1)

This file lists every numeric limit that decides an outcome in `src/`: the named constants
(`src/constants.ts` and module-level constants in the stages and extractor) and the inline
literals in comparisons, cut-offs and ratios. It is phase 1 of the overfitting audit: what each
limit measures, its unit, its history, how exact it looks, what pins it, and which limits
overlap. Phase 2 (measured margins and sensitivity on the open dev set, at the end) gives
each limit a verdict: robust, fragile, overfit or dead. The open dev set, its judge and the
sample check are described in METHOD.md at the repository root; only the scoreboard corpus is
public, in `bench/`.

Snapshot: dc02407 (round A and speed fixes), measured on 2026-11-21. a148431 and 53b4a48 came
later: they add the picture-check constants (SHOWN_*, BLANK_*, FILL_MAX_OFF), which are not
audited here, and remove MISSING_OBJECT_WAIT_MS.
Inline line numbers can be off by a few lines; the function name is the stable key.

## How to read it

- **Kind.** *Relative* limits scale with the document: × B (the book's body size), × the local
  type size, × line or paragraph pitch, a share of a box or page dimension, a ratio of two of
  the document's own measurements, or a share of the document's own counts. *Absolute* limits are
  points, pixels or counts. An absolute point limit on something that scales with the type
  (a left-edge tolerance, a size difference) is the warning sign and is in **bold**.
- **History.** Git history is shallow: the package entered git in 576f61a (2026-11-19) with all
  the work up to and including the paper round squashed into one commit, and only 7 commits
  touch it. So a value's *git* history is "first seen in commit X, values A→B", and earlier
  changes are known only from the "(changed in …)" notes in the code and in rules.md. Rounds:
  576f61a = initial (rules, integration, KOReader review, paper round), 7dbaf96 = language
  round, 02f16e6 = X4 round, 6f33c36 = review round (X4 fourth pass), c244c90 = regression
  guards, 1c7f2b7 = check round, 6ae87c1 = fix round 3, 27f415a = round A, b8c9891 and dc02407 = speed fixes.
- **Doc tie.** "yes" where the code comment or rules.md names one document (or one
  document's text) as the reason for the value.
- **Exact.** *round* = one significant figure or a half (0.5, 2, 0.25, 1.5); *2 digits* = a
  second significant figure (0.15, 1.3, 0.85); exact-looking ones are in bold.
- **Tests.** *By name*: test files that use the constant. *By rule*: test files that mention
  its W-id. (real) = reads a real PDF from a corpus; (synth) = synthetic lines. Every limit is
  also pinned indirectly by `test/scoreboard.test.ts` (SCOREBOARD=1: no document of the 108 in
  bench/pdf/scoreboard.json may get worse), which is a real-document pin on everything at once.
- **Overlap.** Family id from the overlap table below.

## Summary

**Named limits: 219** (177 in constants.ts, 42 module-level in stages and extractor).

- By kind: relative 125, absolute count 66, absolute pt/ppi (scales with the document) 10, output/resource settings 13, degrees 1.
- By exactness: round 185, 2 digits 20, 2 digits, exact-looking 9, 2+ digits 3.
- By git history: initial 171, round A 17, review 10, X4 8, language 8, check 2, uncommitted 1 (round first seen). Value changed in git: MAX_SECONDS_PER_PAGE 0.5→1. Changed before git (from notes): ROTATION_TOL, DROPCAP_MIN_LINES, DROPCAP_MAX_LINES, BASELINE_TOL_ACROSS_GAP, GUTTER_MIN_EM, LOCAL_BOOK_MARGIN_LINES, NOTE_STEP_LP, VERSE_INDENT_STEP_EM, VERSE_MAX_INDENT, HEADING_SIZE_RATIO, BULLET_MAX_CHARS, MAX_BROKEN_JOIN_FRACTION.
- Dead (not referenced outside constants.ts): TAG_MIN_COVERAGE, TAG_LINE_PARA_MAX, FRONT_MATTER_SPLIT_KB, LAYOUT_FAIL_MAX_FRACTION, MAX_REGIONS_PER_PAGE.
- Not in rules.md §3 (undocumented): 46: SPACE_FILL_MAX_EM, JUSTIFY_EDGE_TOL_PT, JUSTIFY_EDGE_TOL_EM, VERSE_DELIBERATE_FRACTION, LAST_LINE_ROOM_EM, VERTICAL_MAX_FRACTION, FLOAT_PROSE_MIN_WORDS, RULE_MAX_THICK_PT, TABLE_MIN_CELL_ROWS, MAX_FORM_DEPTH, OBJECT_CAP_MS, MAX_CANVAS_PIXELS, MARK_REACH, MARK_SHIFT, MAX_PATHS_PER_PAGE, YIELD_EVERY_PAGES, OCR_TEXT_SPAN, VISIBLE_TEXT_MIN_FRACTION, SCAN_MIN_PPI, OUTLINE_NUMBERED_MATCH, MAX_ALT, RULE_THICK, COLUMN_GAP_EM, MAX_EMPTY, SAME_SIZE, TITLE_MIN_RATIO, MAX_TITLE_LINES, MAX_TITLE_WORDS, MAX_BYLINE_BLOCKS, MAX_BYLINE_CHARS, LICENCE_MAX_CHARS, ATTACH_REACH_EM, SIZE_DIFF, SLOT_BASELINE_TOL, BODY_EDGE_TOL, BODY_EDGE_MIN_ROWS, STRIP_GAP_LP, GRID_PAGE_WIDE, GRID_MULTI_WIDE, SWAP_MIN_SHARE, SWAP_MAX_RATIO, LOCAL_MODE_MIN, REGION_PITCH_MIN_STEPS, REGION_PITCH_MAX_RATIO, REGION_PITCH_MIN_RATIO, WRAP_RUN_MIN.
- Tied to one document by a note: COLUMN_GRID_ENOUGH_PAGES, LOCAL_BOOK_MARGIN_LINES, VERSE_INDENT_STEP_EM, SLIDE_MIN_TEXT_SIZE, VERTICAL_CHAIN_MIN, BROKEN_MATRA_PER_1K, VISIBLE_TEXT_MIN_FRACTION, OUTLINE_NUMBERED_MATCH, GRID_SOLO_CROSS, REGION_PITCH_MIN_STEPS, WRAP_RUN_MIN.
- Pinned by name in a test: BASELINE_TOL (s6-reading-order(real), speed-round(synth)); PARA_FACTOR (s7-statistics(synth)); INDENT_MAX_EM (s7-statistics(synth)); MAX_IMAGE_PX (s16-images(synth)); MAX_FILE_KB (s18-assemble(synth)); SMALLCAPS_MIN_RATIO (speed-round(synth)); SMALLCAPS_MAX_RATIO (speed-round(synth)); FLOAT_ZOOM_PX (x4-round(synth)). Everything else is pinned only through its rule's tests or the scoreboard.

**Inline limits: 329** lines with a deciding literal (not indices, midpoints, unit conversions or loop bounds).

- By kind (auto-classified from the expression; a line with an absolute part counts as absolute): relative to type size or pitch 106, relative to a box, page or count 94, absolute count 67, absolute value (mostly pt) 37, other 18, fallback default 7.
- By exactness: round 313, 2-digit 16.
- By round last changed (git blame): initial 162, review 76, X4 35, fix 3 15, language 13, check 10, round A 9, guards 6, speed 3.
- By file: s16-floats.ts 125, extract/pdfjs.ts 29, s16-tables.ts 26, s10-block-types.ts 18, s3-lines.ts 18, s9-paragraphs.ts 13, s14-headings.ts 9, s6-reading-order.ts 9, s16-title.ts 8, s1-page-triage.ts 8, s5-furniture.ts 7, s7-statistics.ts 7, s16-images.ts 6, s18-assemble.ts 6, s15-footnotes.ts 5, s16-contents.ts 5, s16-references.ts 4, s2-characters.ts 4, extract/liteparse.ts 3, s4-book-triage.ts 3, extract/engine.ts 2, index.ts 2, s13-hyphenation.ts 2, extract/edgeparse.ts 1, fonts.ts 1, s12-joins.ts 1, s16-float-alt.ts 1, s16-language.ts 1, s18-links.ts 1, s2-dropcaps.ts 1, s2-glyphs.ts 1, s2-smallcaps.ts 1, s8-footnote-zones.ts 1.
- The equation detector (`equations` in s16-floats) alone holds 50 inline limit lines, and s16-floats has 18 "(changed in …)" notes on W-92, most citing a single formula from one paper ("ð14Þ", "eq. 13", "PairAcc(p, S) (1)", "ig(s) a2s2 + 1").

### Static flags (phase 2 will confirm or clear these)

1. **Dead constants** (5): TAG_MIN_COVERAGE, TAG_LINE_PARA_MAX, FRONT_MATTER_SPLIT_KB,
   LAYOUT_FAIL_MAX_FRACTION, MAX_REGIONS_PER_PAGE. rules.md still describes their rules
   (W-15, W-78, W-93), so either the rule is unimplemented or the constant is stale.
2. **Absolute points on scaling quantities**: SAME_LEFT_TOL 1.5 pt (five stages),
   SPACING_BAND_TOL 2 pt, REPEAT_IMAGE_POS_TOL 2 pt, BODY_EDGE_TOL 2 pt, SLOT_BASELINE_TOL 1 pt,
   RULE_MAX_THICK_PT / RULE_THICK 1.5 pt, FLOAT_PAD_PT 2 pt, and inline size-equality tests in
   points (s7 0.05 pt and 0.5 pt, s16-floats 0.6 / 0.8 / 1 pt, s16-images B − 0.5 pt, s3 0.5 pt
   baselines, s16-tables ±1 / ±2 pt). JUSTIFY_EDGE_TOL already uses the safer max(pt, em) form.
3. **Duplicates**: GUTTER_MIN_EM = COLUMN_MIN_GUTTER_EM (1.5, different bases); RULE_THICK =
   RULE_MAX_THICK_PT; NAV_MAX_DEPTH = MAX_HEADING_LEVELS = inline "level > 3" (s18) and
   "min(level, 3)" (s16-contents); FURNITURE_GAP_LP = STRIP_GAP_LP; SIZE_DIFF = SAME_SIZE;
   BACKGROUND_AREA = s16-floats' inline 0.9 page area; COLUMN_GAP_EM = TAB_GAP_EM =
   COLUMN_NARROW_GUTTER_EM (0.8); the "step < 0.5 × min size" pitch filter is copied in
   s5-furniture.linePitch and s6-reading-order.linePitch; s9's "justified when both edges on half
   the lines" is copied in two functions.
4. **One-document ties**: LOCAL_BOOK_MARGIN_LINES (alice p. 35), COLUMN_GRID_ENOUGH_PAGES (one
   long paper), GRID_SOLO_CROSS (test pins one paper), MAX_BROKEN_JOIN_FRACTION (raised to
   pass interleaved-column papers), OUTLINE_NUMBERED_MATCH (one outline's wording),
   VISIBLE_TEXT_MIN_FRACTION and SLIDE_* (six born-digital files), REGION_PITCH_* and
   WRAP_RUN_MIN (web prints), the W-126 byline test (2–30 words, 85 % capitals: one maths paper),
   W-44's 2 × PP reach (alice), and the W-92 equation literals (one formula per change).
5. **Exact-looking values**: NOTE_MAX_SIZE_RATIO 0.92, NOTE_STEP_LP 1.35, HEADING_SIZE_RATIO 1.15,
   EQUATION_JOIN_LP 1.15, TITLE_MIN_RATIO 1.05, REGION_PITCH_MIN_RATIO 1.05, SLIDE_MIN_TEXT_SIZE
   0.028, MIN_RETENTION 0.97, MAX_FILE_KB 260; inline 0.95 × B (s16-floats, s9), 0.5 × 0.95
   (s16-floats), 0.08 / 0.04 × size (pdfjs), 0.35 × B (EQUATION join gap), 0.12 × size (crop pad).
6. **Tuned on a tiny corpus.** The values were first set against 8 books + 9 papers + 10
   non-English documents (27 files); the open dev set (about 1,600 files) only arrived in round
   A.

## Overlap families

| Id | Question | Limits | Note |
|---|---|---|---|
| F1 | same baseline / same line | BASELINE_TOL 0.8 loc, BASELINE_TOL_ACROSS_GAP 0.25 loc, SUPSUB_MIN_SHIFT_EM 0.1, MARK_SHIFT 0.3, SLOT_BASELINE_TOL 1 pt; inline: s3 0.05 em and 0.5 pt, s16-tables 0.3 × size (3 sites), s16-floats 0.3 × size and 0.2 × B, s16-title 0.5 × size, pdfjs 0.05 × size | Six different tolerances for one question; two are absolute pt. |
| F2 | word gap / tab gap / gutter | SPACE_MIN_EM 0.15, SPACE_MIN_EM_FONT_CHANGE 0.1, SENTENCE_SPACE_MIN_EM 0.02, TAB_GAP_EM 0.8, SPACE_FILL_MAX_EM 3, GUTTER_MIN_EM 1.5, COLUMN_MIN_GUTTER_EM 1.5, COLUMN_NARROW_GUTTER_EM 0.8, COLUMN_GAP_EM 0.8 (tables); inline: s16-floats cellGaps 1.5 × size, s16-tables 0.2 × size | GUTTER_MIN_EM and COLUMN_MIN_GUTTER_EM are the same limit in two stages, one × larger local size, one × B. |
| F3 | same type size | SIZE_DIFF 0.05, SAME_SIZE 0.05, SIZE_CHANGE_RATIO 0.25; inline: s9 0.05 × B (2 sites), s10 0.1 × size, s7 0.05 pt and 0.5 pt, s16-floats 0.6 / 0.8 / 1 pt, s16-images B − 0.5 pt, rounding bins 0.25 / 0.5 pt (s3, s7, s16-floats) | Mix of relative (5 %) and absolute (0.05–1 pt) tests for the same idea. At 6 pt type 0.6 pt is 10 %; at 24 pt it is 2.5 %. |
| F4 | smaller type (note, script, small caps) | NOTE_MAX_SIZE_RATIO 0.92, SMALL_TEXT_RATIO 0.9, SUPSUB_SIZE_RATIO 0.85, SMALLCAPS_MIN/MAX 0.6/0.85, SCRIPT_RATIO 0.7; inline: pdfjs 0.4–0.85, s16-floats 0.8 / 0.9 / 0.95 × B | Seven cut-offs between 0.7 and 0.95 of body size, none derived from the document's size histogram. |
| F5 | larger type (heading, title) | HEADING_SIZE_RATIO 1.15, TITLE_MIN_RATIO 1.05, SLIDE_TITLE_RATIO 1.2, DROPCAP_MIN_RATIO 2 | Title and heading use different ratios for 'larger than body'. |
| F6 | vertical gap in pitches | FURNITURE_GAP_LP 1.5, STRIP_GAP_LP 1.5, NOTE_GAP_LP 1.0, NOTE_STEP_LP 1.35, PARA_FACTOR 1.8, SPACED_PARA_RATIO 1.3, SCENE_GAP_PP 1.3, LINE_STEP_TOL 0.2, REGION_PITCH 1.05–1.6, EQUATION_JOIN_LP 1.15, FLOAT_LABEL_REACH_LP 1.2, CAPTION_MAX_GAP_LP 2, VERTICAL_STEP_MAX 1.3, SPACING_BAND_TOL 2 pt; inline: s6 1.3 / 1.5 × pitch, s10 2 × max(PP, LP) (2 sites) and 1.2 ×, s14 2 × PP, s7 2 × LP and 3 × height, s16-floats 1.6 × size and 1.6 × LP, s16-title 2 × size, s16-tables 1.5 × size | About 25 gap limits. Most are relative (good) but each stage picks its own multiple; the document's own gap histogram (S7 already builds it) is not reused. |
| F7 | same left / same edge | SAME_LEFT_TOL 1.5 pt, JUSTIFY_EDGE_TOL max(1.5 pt, 0.15 B), HANGING_INDENT_TOL 0.5 loc, TABLE_ALIGN_TOL 0.5 B, COLUMN_GRID_TOL_EM 1, REPEAT_IMAGE_POS_TOL 2 pt, BODY_EDGE_TOL 2 pt; inline: s16-references 0.4 × B, s10 0.9 × size, s15 max(1.5 pt, 0.3 em), s6 min(0.25 em, w/4), s16-floats ±2 pt frames, s16-tables ±1 / ±2 pt | SAME_LEFT_TOL is absolute and used in five stages; JUSTIFY_EDGE_TOL shows the max(pt, em) form that should replace it. |
| F8 | overlap share | ROW_OVERLAP 0.5, LINK_RECT_OVERLAP 0.5; inline: s3 0.5 × min, pdfjs 0.5 × min, s16-floats 0.3 × min (5 sites) and 0.5 × (4 sites), s16-tables 0.3 / 0.5 | 0.3 vs 0.5 for the same kind of test; no stated reason. |
| F9 | rule line | RULE_MAX_THICK_PT 1.5 pt (s16-floats), RULE_THICK 1.5 pt (s16-tables), RULE_ASPECT 20; inline: s16-floats width ≥ 3 × B, s16-tables width/height ≥ 2 pt | Exact duplicate constant in two files; absolute pt. |
| F10 | share of the page covered | SCAN_IMAGE_AREA 0.85, BACKGROUND_AREA 0.9, COVER_IMAGE_AREA 0.8, OCR_TEXT_SPAN 0.5; inline: s16-floats 0.9 page area, 0.98 page, 0.6 page height | s16-floats re-implements BACKGROUND_AREA inline. |
| F11 | smallest picture | MIN_IMAGE_PX 16 px, MIN_IMAGE_AREA 0.002, FLOAT_MIN_WIDTH_EM 4, FLOAT_MIN_HEIGHT_EM 2; inline: s16-floats 4 pt, 10 × 6 B ornament box | Three units (source px, page share, pt). |
| F12 | 'is prose' word / char counts | FLOAT_PROSE_MIN_WORDS 7, HEADING_MAX_WORDS 20, MAX_TITLE_WORDS 30, COVER_MAX_WORDS 40, RUNNING_HEAD_MAX_WORDS 12, TABLE_LABEL_MAX_WORDS 4, SLIDE_MAX_WORDS 100; inline: s16-floats ≤ 25 words (3 sites), ≤ 12, ≤ 6 (2), ≤ 24 chars (2), > 60 inside words, /\p{Ll}{5,}/, plainWords(…, 3); s10 ≥ 8 words per cell, ≤ 3 words; isByline 2–30 words | Absolute counts are reasonable for words, but the equation code alone has six different word limits. |
| F13 | maths share | EQUATION_MATH_FRACTION 0.3, MATH_CHAR_PAGE_FRACTION 0.05, MATH_PAGE_MAX_FRACTION 0.15; (WP-Q: after the crops, only maths on lines with under two prose words counts, against MATH_CHAR_PAGE_FRACTION; MATH_INLINE_FACTOR removed); inline: s16-floats share ≥ 0.1 (fix round 3), math < 0.1, math/chars ≥ 0.5 |  |
| F14 | heading depth | MAX_HEADING_LEVELS 3, NAV_MAX_DEPTH 3; inline: s18-assemble level > 3, s16-contents min(level, 3), s14 level ≤ 2 and depth ≤ 2 | Same number in five places; one constant would do. |
| F15 | output resolution | MAX_IMAGE_PX 2048, FLOAT_ZOOM_PX 2048, FLOAT_MAX_RENDER_PX 2400, COVER_RENDER_PX 1600, MAX_CANVAS_PIXELS 4096², FLOAT_ZOOM_MAX_AREA 1e6, TABLE_RENDER_DPI 200, FLOAT_RENDER_SCALE 3 | Product settings, not detection limits; not overfitting candidates. |
| F16 | front of the book | FRONT_MATTER_PAGES 6, ISBN_SCAN_FRONT_PAGES 8; inline: s10 isIndexPage last third (2/3) | Absolute page counts, not scaled to length. |
| F17 | lines allowed to cross a gutter | COLUMN_CROSS_FACTOR 0.15, GRID_SOLO_CROSS 0.3, ORDER_VIOLATION_MAX 0.1 | GRID_SOLO_CROSS doubles the allowance for one case (round A). |
| F18 | text similarity | OUTLINE_TITLE_MATCH 0.8, OUTLINE_NUMBERED_MATCH 0.5, NOTE_MATCH_MIN 0.6, CONTENTS_MATCH_MIN 0.6, GLYPH_MAP_LEXICON_MIN 0.8 |  |
| F19 | 'most lines' shares | FULL_LINE_FRACTION 0.8, INDENT_MIN_FRACTION 0.5, VERSE_DELIBERATE_FRACTION 0.5; inline: s9 both ≥ n/2 (2 sites), s9 flush ≥ max(3, 0.6 n), s10 isIndexPage > n/2 |  |
| F20 | super/subscript detection | SUPSUB_SIZE_RATIO 0.85, SUP_RAISE_EM 0.25, SUPSUB_MIN_SHIFT_EM 0.1, SMALL_LINE_MIN_CHARS 12 (S3); SCRIPT_RATIO 0.7, SCRIPT_DROP 0.15 + ~20 literals in pdfjs splitTrailingScripts (extractor) | Two separate script detectors with their own limits. |

## A. Named limits

| Name | Value | Defined in | Measures | Unit / kind | Exact | Rule | Git: first seen, values | Notes, history, doc tie | Tests by name | Tests by rule | Overlap |
|---|---|---|---|---|---|---|---|---|---|---|---|
| MIN_TEXT_CHARS | 20 | constants.ts | chars on a page below which the page has no text layer | count | round | W-01 | initial | W-01 scan test |  | 1: s1-page-triage(synth) |  |
| SCAN_IMAGE_AREA | 0.85 | constants.ts | image area / page area for a scan page | share of box/page | 2 digits | W-01 | initial |  |  | 1: s1-page-triage(synth) | F10 |
| ROTATION_TOL | 5 | constants.ts | degrees off horizontal/vertical still counted upright | degrees | round | W-04 | initial |  |  | 1: s2-characters(synth) |  |
| OVERPRINT_TOL | 0.1 | constants.ts | offset between duplicate runs, × run size | × local size | round | W-06 | initial |  |  | 1: s2-characters(synth) |  |
| SPACE_MIN_EM | 0.15 | constants.ts | gap that is a word space, × smaller size | × local size | 2 digits | W-08 | initial |  |  | 3: language-round(synth), s2-characters(synth), x4-round(synth) | F2 |
| SENTENCE_SPACE_MIN_EM | 0.02 | constants.ts | gap that is a space after a sentence end and before a capital, × smaller size | × local size | 2 digits | W-08 | WP-H | measured: a government newsletter's sentence gaps 0.03–0.10 em, code joins exactly 0 | insertSpaces sentence-gap test | 1: s2-characters(synth) | F2 |
| SPACE_MIN_EM_FONT_CHANGE | 0.1 | constants.ts | word-space gap at a font change, × smaller size | × local size | round | W-08 | X4 | X4 round; examples 'fr can', 'Ls has' in comment |  | 3: language-round(synth), s2-characters(synth), x4-round(synth) | F2 |
| TAB_GAP_EM | 0.8 | constants.ts | gap that is a tab/cell gap, × smaller size | × local size | round | W-08 | initial |  |  | 3: language-round(synth), s2-characters(synth), x4-round(synth) | F2 |
| SPACE_FILL_MAX_EM | 3 | constants.ts | widest gap a drawn space may fill, × size | × local size | round | *not in §3* | initial | not in rules.md §3 |  | none | F2 |
| LETTERSPACE_UNIFORMITY | 0.2 | constants.ts | spread of letter gaps around their median for letter-spaced text | ratio of doc measures | round | W-09 | initial |  |  | 1: koreader-review(synth) |  |
| DROPCAP_MIN_RATIO | 2.0 | constants.ts | drop-cap size / neighbour size and / B | ratio of doc measures | round | W-10, W-107 | initial |  |  | 4: koreader-review(synth), s2-additions(real), s3-lines(synth), s7-statistics(synth) | F5 |
| DROPCAP_MAX_LETTERS | 2 | constants.ts | letters in a drop cap | count | round | W-10, W-107 | initial |  |  | 4: koreader-review(synth), s2-additions(real), s3-lines(synth), s7-statistics(synth) |  |
| DROPCAP_MIN_LINES | 2 | constants.ts | lines a drop cap spans (min) | count | round | W-10, W-107 | initial |  |  | 4: koreader-review(synth), s2-additions(real), s3-lines(synth), s7-statistics(synth) |  |
| DROPCAP_MAX_LINES | 5 | constants.ts | lines a drop cap spans (max) | count | round | W-10, W-107 | initial | widened from 4 |  | 4: koreader-review(synth), s2-additions(real), s3-lines(synth), s7-statistics(synth) |  |
| BASELINE_TOL | 0.8 | constants.ts | baseline difference for one line, × smaller size | × local size | round | W-11 | initial |  | s6-reading-order(real), speed-round(synth) | 4: language-round(synth), s3-lines(synth), s6-reading-order(real), x4-round(synth) | F1 |
| BASELINE_TOL_ACROSS_GAP | 0.25 | constants.ts | baseline difference across a gutter-wide gap, × smaller size | × local size | round | W-11 | initial | changed in integration (pre-git) |  | 4: language-round(synth), s3-lines(synth), s6-reading-order(real), x4-round(synth) | F1 |
| GUTTER_MIN_EM | 1.5 | constants.ts | gap that may be a gutter (S3), × larger size | × local size | round | W-11 | initial | changed in integration (pre-git); same value as COLUMN_MIN_GUTTER_EM |  | 4: language-round(synth), s3-lines(synth), s6-reading-order(real), x4-round(synth) | F2 |
| ROW_OVERLAP | 0.5 | constants.ts | vertical overlap for same row, share of smaller height | share of box/page | round | W-11, W-23 | initial |  |  | 4: language-round(synth), s3-lines(synth), s6-reading-order(real), x4-round(synth) | F8 |
| SMALL_LINE_MIN_CHARS | 12 | constants.ts | chars in a small run that make it a line of small type, not a script | count | round | W-11 | initial | paper round |  | 4: language-round(synth), s3-lines(synth), s6-reading-order(real), x4-round(synth) | F20 |
| SUPSUB_SIZE_RATIO | 0.85 | constants.ts | script size / line size | ratio of doc measures | 2 digits | W-12 | initial |  |  | 3: language-round(synth), s3-lines(synth), x4-round(synth) | F4,F20 |
| SUP_RAISE_EM | 0.25 | constants.ts | raise that makes a superscript, × local size | × local size | round | W-12 | initial |  |  | 3: language-round(synth), s3-lines(synth), x4-round(synth) | F20 |
| SUPSUB_MIN_SHIFT_EM | 0.1 | constants.ts | min baseline shift of a script, × local size | × local size | round | W-12 | initial |  |  | 3: language-round(synth), s3-lines(synth), x4-round(synth) | F1,F20 |
| OUTLINE_MIN_ENTRIES | 3 | constants.ts | outline entries to trust the outline | count | round | W-14, W-87 | initial |  |  | 2: s18-assemble(synth), s4-book-triage(synth) |  |
| OUTLINE_MIN_RESOLVED | 0.8 | constants.ts | share of outline entries that resolve to a page | share of doc counts | round | W-14 | initial |  |  | 1: s4-book-triage(synth) |  |
| ~~TAG_MIN_COVERAGE~~ | 0.9 | constants.ts | share of text covered by structure tags | share of doc counts | round | W-15 | initial | DEAD: not referenced |  | none |  |
| ~~TAG_LINE_PARA_MAX~~ | 0.3 | constants.ts | share of tagged paragraphs that are single lines | share of doc counts | round | W-15 | initial | DEAD: not referenced |  | none |  |
| ORDER_VIOLATION_MAX | 0.1 | constants.ts | share of out-of-order steps tolerated in a trusted order | share of doc counts | round | W-15, W-26 | initial |  |  | 1: s6-reading-order(real) | F17 |
| FURNITURE_SCAN_LINES | 2 | constants.ts | lines from top/bottom scanned for furniture | count | round | W-17 | initial |  |  | 1: s5-furniture(real) |  |
| FURNITURE_GAP_LP | 1.5 | constants.ts | gap that separates furniture from body, × LP | × line pitch | round | W-17 | initial | same value/role as STRIP_GAP_LP |  | 1: s5-furniture(real) | F6 |
| PAGENUM_MIN_PAGES | 3 | constants.ts | pages with a page-number pattern | count | round | W-18 | initial |  |  | 1: s5-furniture(real) |  |
| PAGENUM_MIN_FRACTION | 0.1 | constants.ts | share of pages with a page-number pattern | share of doc counts | round | W-18 | initial |  |  | 1: s5-furniture(real) |  |
| RUNNING_HEAD_MAX_WORDS | 12 | constants.ts | words in a running head | count | round | W-18 | initial |  |  | 1: s5-furniture(real) | F12 |
| RUNNING_HEAD_MIN_REPEAT | 3 | constants.ts | repeats of a running head | count | round | W-19 | initial |  |  | 1: s5-furniture(real) |  |
| RUNNING_HEAD_MIN_WINDOW | 12 | constants.ts | page window for running-head repeats | count | round | W-19 | initial | absolute pages; not scaled to book length |  | 1: s5-furniture(real) |  |
| REPEAT_IMAGE_POS_TOL | 2 | constants.ts | position difference of a repeated image, pt | **pt (absolute)** | round | W-21 | initial | absolute pt on a page-scaled quantity |  | none | F7 |
| REPEAT_IMAGE_MIN_FRACTION | 0.3 | constants.ts | share of pages with the repeated image | share of doc counts | round | W-21 | initial |  |  | none |  |
| WATERMARK_MIN_FRACTION | 0.5 | constants.ts | share of pages carrying the watermark | share of doc counts | round | W-22 | initial |  |  | 1: s5-furniture(real) |  |
| COLUMN_MIN_ROWS | 3 | constants.ts | rows a column gutter must run | count | round | W-23, W-24 | initial |  |  | 1: s6-reading-order(real) |  |
| COLUMN_CROSS_FACTOR | 0.15 | constants.ts | share of rows allowed to cross a gutter | share of doc counts | 2 digits | W-23 | initial |  |  | 1: s6-reading-order(real) | F17 |
| COLUMN_MIN_GUTTER_EM | 1.5 | constants.ts | gutter width, × B | × B (body size) | round | W-23 | initial | same as GUTTER_MIN_EM |  | 1: s6-reading-order(real) | F2 |
| COLUMN_MIN_SHARE | 0.15 | constants.ts | share of chars in the smaller column | share of doc counts | 2 digits | W-24 | initial |  |  | 1: s6-reading-order(real) |  |
| COLUMN_MIN_CHARS_PER_ROW | 15 | constants.ts | chars per row in a column | count | round | W-24 | initial |  |  | 1: s6-reading-order(real) |  |
| COLUMN_NARROW_GUTTER_EM | 0.8 | constants.ts | narrow gutter accepted only on a grid, × B | × B (body size) | round | W-117 | initial | paper round (narrow-gutter papers) |  | 2: round-a(real), s6-reading-order(real) | F2 |
| COLUMN_GRID_MIN_PAGES | 2 | constants.ts | pages sharing a grid gutter | count | round | W-117 | initial | paper round |  | 2: round-a(real), s6-reading-order(real) |  |
| COLUMN_GRID_MIN_FRACTION | 0.25 | constants.ts | share of pages sharing a grid gutter | share of doc counts | round | W-117 | initial | paper round |  | 2: round-a(real), s6-reading-order(real) |  |
| COLUMN_GRID_ENOUGH_PAGES | 6 | constants.ts | pages that make a grid gutter regardless of share | count | round | W-117 | check | check round; rules.md: 'for a long paper with single-column appendix pages' (one document) **(doc tie)** |  | 2: round-a(real), s6-reading-order(real) |  |
| COLUMN_GRID_TOL_EM | 1 | constants.ts | x tolerance for the same gutter on two pages, × median size | × B (body size) | round | W-117 | initial | paper round |  | 2: round-a(real), s6-reading-order(real) | F7 |
| BODY_GAP_MIN_FRACTION | 0.25 | constants.ts | share of steps that are body-line steps | share of doc counts | round | W-29 | initial |  |  | 1: s7-statistics(synth) |  |
| SPACING_BAND_TOL | 2 | constants.ts | band width when finding the modal line step, pt | **pt (absolute)** | round | W-29 | initial | absolute pt on a size-scaled quantity |  | 1: s7-statistics(synth) | F6 |
| SPACING_BAND_FRACTION | 0.25 | constants.ts | neighbour count share to widen the band | share of doc counts | round | W-29 | initial |  |  | 1: s7-statistics(synth) |  |
| PARA_SPACE_MIN_FRACTION | 0.03 | constants.ts | share of steps that are paragraph spaces | share of doc counts | round | W-29 | initial |  |  | 1: s7-statistics(synth) |  |
| PARA_FACTOR | 1.8 | constants.ts | paragraph step / line step | ratio of doc measures | 2 digits | W-29 | initial |  | s7-statistics(synth) | 1: s7-statistics(synth) | F6 |
| SPACED_PARA_RATIO | 1.3 | constants.ts | para pitch / line pitch for a spaced book | ratio of doc measures | 2 digits | W-29 | initial |  |  | 1: s7-statistics(synth) | F6 |
| SPACED_MIN_FRACTION | 0.1 | constants.ts | share of spaced steps for a spaced book | share of doc counts | round | W-29 | initial |  |  | 1: s7-statistics(synth) |  |
| SAME_LEFT_TOL | 1.5 | constants.ts | two lefts are the same, pt | **pt (absolute)** | round | W-30, W-36 | initial | absolute pt on a size-scaled quantity; used in 5 stages |  | 4: round-a(real), s7-statistics(synth), s9-paragraphs(real), x4-round(synth) | F7 |
| FULL_LINE_FRACTION | 0.8 | constants.ts | line width / measure for a full line | share of box/page | round | W-30 | initial |  |  | 1: s7-statistics(synth) | F19 |
| INDENT_MIN_COUNT | 5 | constants.ts | indented lines to find the indent | count | round | W-30 | initial |  |  | 1: s7-statistics(synth) |  |
| INDENT_MIN_FRACTION | 0.5 | constants.ts | share of paragraph starts at the indent | share of doc counts | round | W-30 | initial |  |  | 1: s7-statistics(synth) | F19 |
| INDENT_MAX_EM | 4 | constants.ts | largest first-line indent, × B | × B (body size) | round | W-30 | initial |  | s7-statistics(synth) | 1: s7-statistics(synth) |  |
| RIGHT_EDGE_PERCENTILE | 0.95 | constants.ts | percentile of line rights taken as the right edge; in S9 a measure half the lines reach wins (W-460, WP-W2) | ratio of doc measures | 2 digits | W-31, W-460 | initial |  |  | 1: s7-statistics(synth) |  |
| LOCAL_STATS_MIN_LINES | 10 | constants.ts | lines for page-local statistics | count | round | W-32 | initial |  |  | 1: s7-statistics(synth) |  |
| LOCAL_STATS_MIN_DEVIATION | 2 | constants.ts | page margin deviation for local stats, × B | × B (body size) | round | W-32 | initial |  |  | 1: s7-statistics(synth) |  |
| LOCAL_BOOK_MARGIN_LINES | 2 | constants.ts | lines at the book margin that pin a page's margin | count | round | W-32 | initial | KOReader review; rules.md names alice p. 35 **(doc tie)** |  | 1: s7-statistics(synth) |  |
| NOTE_MAX_SIZE_RATIO | 0.92 | constants.ts | note size / B | ratio of doc measures | **2 digits, exact-looking** | W-33 | initial | exact-looking (0.92) |  | 1: s8-footnote-zones(real) | F4 |
| NOTE_GAP_LP | 1.0 | constants.ts | gap above a note zone, × LP | × line pitch | round | W-33 | initial |  |  | 1: s8-footnote-zones(real) | F6 |
| NOTE_STEP_LP | 1.35 | constants.ts | baseline step separating a note zone, × LP | × line pitch | **2 digits, exact-looking** | W-33 | initial | changed in integration (pre-git); exact-looking (1.35) |  | 1: s8-footnote-zones(real) | F6 |
| FIT_SLACK_EM | 0.25 | constants.ts | slack when testing if the next word fits, × size | × local size | round | W-34 | initial |  |  | 3: language-round(synth), round-a(real), s9-paragraphs(real) |  |
| LINE_STEP_TOL | 0.2 | constants.ts | tolerance on line step vs LP (share) | ratio of doc measures | round | W-36 | initial |  |  | 3: round-a(real), s9-paragraphs(real), x4-round(synth) | F6 |
| SIZE_CHANGE_RATIO | 0.25 | constants.ts | size change that breaks a paragraph | ratio of doc measures | round | W-36 | initial |  |  | 3: round-a(real), s9-paragraphs(real), x4-round(synth) | F3 |
| JUSTIFY_EDGE_TOL_PT | 1.5 | constants.ts | edge tolerance floor, pt | **pt (absolute)** | round | *not in §3* | initial | max(pt, em) form is the good pattern |  | none | F7 |
| JUSTIFY_EDGE_TOL_EM | 0.15 | constants.ts | edge tolerance, × B | × B (body size) | 2 digits | *not in §3* | initial |  |  | none | F7 |
| VERSE_MIN_LINES | 2 | constants.ts | lines in a verse run | count | round | W-38 | initial |  |  | 2: koreader-review(synth), s9-paragraphs(real) |  |
| CENTER_TOL | 0.15 | constants.ts | centring tolerance, share of side gap | share of box/page | 2 digits | W-39 | initial |  |  | 2: s9-paragraphs(real), x4-round(synth) |  |
| RIGHT_ALIGN_RATIO | 1.8 | constants.ts | left gap / right gap for right-aligned | ratio of doc measures | 2 digits | W-39 | initial |  |  | 2: s9-paragraphs(real), x4-round(synth) |  |
| BLOCKQUOTE_MIN_EM | 1.5 | constants.ts | inset for a block quote, × B | × B (body size) | round | W-39 | initial |  |  | 2: s9-paragraphs(real), x4-round(synth) |  |
| SMALL_TEXT_RATIO | 0.9 | constants.ts | small text / B | ratio of doc measures | round | W-39 | initial |  |  | 2: s9-paragraphs(real), x4-round(synth) | F4 |
| VERSE_DELIBERATE_FRACTION | 0.5 | constants.ts | share of deliberate line ends for verse | share of doc counts | round | *not in §3* | initial |  |  | none | F19 |
| VERSE_INDENT_STEP_EM | 1.5 | constants.ts | verse indent step, × B | × B (body size) | round | W-38 | initial | KOReader review (alice, dickinson) **(doc tie)** |  | 2: koreader-review(synth), s9-paragraphs(real) |  |
| VERSE_MAX_INDENT | 3 | constants.ts | max verse indent steps | count | round | W-38 | initial | KOReader review |  | 2: koreader-review(synth), s9-paragraphs(real) |  |
| LAST_LINE_ROOM_EM | 2 | constants.ts | room after a region's last line, × size | × local size | round | *not in §3* | initial | not in rules.md §3 |  | none |  |
| HEADING_MAX_LINES | 3 | constants.ts | lines in a heading | count | round | W-42 | initial |  |  | 3: language-round(synth), s10-block-types(real), x4-round(synth) |  |
| HEADING_MAX_WORDS | 20 | constants.ts | words in a heading | count | round | W-42 | initial |  |  | 3: language-round(synth), s10-block-types(real), x4-round(synth) | F12 |
| HEADING_SIZE_RATIO | 1.15 | constants.ts | heading size / B | ratio of doc measures | **2 digits, exact-looking** | W-42 | initial | raised from 1.1; exact-looking |  | 3: language-round(synth), s10-block-types(real), x4-round(synth) | F5 |
| ORPHAN_LINES | 5 | constants.ts | lines that make a short page/orphan | count | round | W-45, W-47 | initial |  |  | 3: koreader-review(synth), s10-block-types(real), s12-joins(synth) |  |
| OUTLINE_TITLE_MATCH | 0.8 | constants.ts | text similarity heading vs outline title | share of doc counts | round | W-54 | initial |  |  | 1: s14-headings(synth) | F18 |
| OUTLINE_PAGES_AHEAD | 2 | s14-headings.ts | pages past an outline target searched for its heading | pages | round | W-54 | WP-F2 | was 1 (the next page only) |  | 1: s14-headings(synth) |  |
| MAX_HEADING_LEVELS | 3 | constants.ts | heading levels kept | count | round | W-56 | initial |  |  | 1: s14-headings(synth) | F14 |
| MIN_CHAPTERS | 3 | constants.ts | chapters for a chapter level | count | round | W-56 | initial |  |  | 1: s14-headings(synth) |  |
| FRONT_MATTER_PAGES | 6 | constants.ts | pages counted as front matter | count | round | W-56, W-89 | initial | absolute pages; not scaled to book length |  | 3: metadata(synth), s14-headings(synth), x4-round(synth) | F16 |
| HYPHEN_HALF_MIN_COUNT | 2 | constants.ts | occurrences of a half-word to trust it | count | round | W-52 | initial |  |  | 2: language-round(synth), s13-hyphenation(synth) |  |
| HYPHEN_BOOK_WORD_EVIDENCE_MIN | 0.25 | constants.ts | share of hyphen decisions with word evidence | share of doc counts | round | W-52 | initial |  |  | 2: language-round(synth), s13-hyphenation(synth) |  |
| BULLET_MAX_CHARS | 6 | constants.ts | chars in a list bullet | count | round | W-62 | initial | reduced from 10 |  | 2: s10-block-types(real), s9-paragraphs(real) |  |
| HANGING_INDENT_TOL | 0.5 | constants.ts | hanging-indent alignment, × local size | × local size | round | W-63 | initial |  |  | 1: s10-block-types(real) | F7 |
| SPEECH_MIN_LINES | 8 | constants.ts | lines that open with a dash and a capital, in a book of speech | count | round | W-2085 | WP-HR |  |  | 1: wphr-round(synth) |  |
| SPEECH_OPEN_SHARE | 0.7 | constants.ts | their share of all lines that open with a dash | share of doc counts | round | W-2085 | WP-HR |  |  | 1: wphr-round(synth) |  |
| SPEECH_HANGING_MAX_SHARE | 0.1 | constants.ts | share of the wrapped ones whose second line hangs | share of doc counts | round | W-2085 | WP-HR |  |  | 1: wphr-round(synth) |  |
| SPEECH_CLOSED_SHARE | 0.7 | constants.ts | share of their paragraphs that close as a sentence | share of doc counts | round | W-2085 | WP-HR |  |  | 1: wphr-round(synth) |  |
| SPEECH_MARKS_SHARE | 0.1 | constants.ts | share of their paragraphs with ? or ! | share of doc counts | round | W-2085 | WP-HR |  |  | 1: wphr-round(synth) |  |
| TABLE_MIN_ROWS | 3 | constants.ts | rows in a table | count | round | W-65 | initial |  |  | 2: s10-block-types(real), s16-images(synth) |  |
| TABLE_ALIGN_TOL | 0.5 | constants.ts | column alignment, × B | × B (body size) | round | W-65 | initial |  |  | 2: s10-block-types(real), s16-images(synth) | F7 |
| TABLE_MAX_PROSE_FRACTION | 0.3 | constants.ts | share of prose rows in a table | share of doc counts | round | W-65 | initial |  |  | 2: s10-block-types(real), s16-images(synth) |  |
| TABLE_LABEL_MAX_WORDS | 4 | constants.ts | words in a group label between table rows | count | round | W-65 | round A | round A (working tree) |  | 2: s10-block-types(real), s16-images(synth) | F12 |
| TABLE_RENDER_DPI | 200 | constants.ts | table snapshot resolution | px (output) | round | W-65 | initial | output setting |  | 2: s10-block-types(real), s16-images(synth) | F15 |
| SCENE_SYMBOL_MAX | 10 | constants.ts | symbols in a scene-break line | count | round | W-68 | initial |  |  | 3: language-round(synth), s10-block-types(real), s9-paragraphs(real) |  |
| ORNAMENT_MAX_EM | 6 | constants.ts | ornament size, × B | × B (body size) | round | W-69 | initial |  |  | none |  |
| SCENE_GAP_PP | 1.3 | constants.ts | gap that is a scene break, × PP | × para pitch | 2 digits | W-70 | initial |  |  | 2: s10-block-types(real), x4-round(synth) | F6 |
| NOTE_MATCH_MIN | 0.6 | constants.ts | share of note markers matched | share of doc counts | round | W-73 | initial |  |  | 1: s15-footnotes(synth) | F18 |
| TOC_MIN_ENTRIES | 5 | constants.ts | entries on a contents page | count | round | W-77 | initial |  |  | 2: s10-block-types(real), s16-front-matter(synth) |  |
| TOC_MIN_FRACTION | 0.5 | constants.ts | share of contents-like lines | share of doc counts | round | W-77 | initial |  |  | 2: s10-block-types(real), s16-front-matter(synth) |  |
| CONTENTS_MATCH_MIN | 0.6 | constants.ts | share of contents entries matched | share of doc counts | round | W-77, W-102 | initial |  |  | 5: koreader-review(synth), s10-block-types(real), s15-s19-books(real), s16-front-matter(synth), … | F18 |
| ~~FRONT_MATTER_SPLIT_KB~~ | 20 | constants.ts | front matter file split size | KB (output) | round | W-78 | initial | DEAD: not referenced |  | none |  |
| BACKGROUND_AREA | 0.9 | constants.ts | image area / page for a background | share of box/page | round | W-79 | initial |  |  | 1: s16-images(synth) | F10 |
| MIN_IMAGE_PX | 16 | constants.ts | smallest image kept, source px | px (output) | round | W-79 | initial | pixels of the source image, not page size |  | 1: s16-images(synth) | F11 |
| MIN_IMAGE_AREA | 0.002 | constants.ts | smallest image kept, share of page area | share of box/page | round | W-79 | initial |  |  | 1: s16-images(synth) | F11 |
| RULE_ASPECT | 20 | constants.ts | aspect ratio that makes an image a rule | ratio of doc measures | round | W-79 | initial |  |  | 1: s16-images(synth) | F9 |
| MAX_IMAGE_PX | 2048 | constants.ts | largest output image side | px (output) | round | W-80 | initial | output setting | s16-images(synth) | 2: round-a(real), s16-images(synth) | F15 |
| PHOTO_PNG_BYTES_PER_PX | 1 | constants.ts | PNG bytes a pixel over which an opaque pixel picture is written as a JPEG | bytes / px (output) | round | W-581 | review | output setting: an RGB photo's PNG takes 2–3 bytes a pixel, a chart's or a text scan's well under 0.5 |  | 1: wpac-round(synth) | F15 |
| CAPTION_MAX_GAP_LP | 2 | constants.ts | caption distance from figure, × LP | × line pitch | round | W-81 | initial |  |  | 2: s10-block-types(real), s16-images(synth) | F6 |
| COVER_IMAGE_AREA | 0.8 | constants.ts | image share of page 1 for a cover | share of box/page | round | W-82 | initial |  |  | 2: s15-s19-books(real), s16-images(synth) | F10 |
| COVER_RENDER_PX | 1600 | constants.ts | rendered cover long side | px (output) | 2+ digits | W-82 | initial | output setting |  | 2: s15-s19-books(real), s16-images(synth) | F15 |
| COVER_MAX_WORDS | 40 | constants.ts | words on a page-1 image cover | count | round | W-82 | initial |  |  | 2: s15-s19-books(real), s16-images(synth) | F12 |
| MIN_RETENTION | 0.97 | constants.ts | share of extracted text in the EPUB (give-up) | share of doc counts | **2 digits, exact-looking** | W-83 | initial | exact-looking (0.97) |  | 1: s18-assemble(synth) |  |
| MAX_BROKEN_JOIN_FRACTION | 0.1 | constants.ts | share of broken paragraph joins (give-up) | share of doc counts | round | W-84 | initial | changed 0.05→0.1 in paper round: 'interleaved columns measure 0.25' (set to pass papers) |  | 1: round-a(real) |  |
| ORDER_MAX_BROKEN_FRACTION | 0.03 | constants.ts | share of the PDF's follow-on line pairs out of order in the book (W-84 give-up needs it too) | share of doc counts | round | W-84 | WP-G round 2 |  |  | 1: wpg-round(synth) |  |
| MAX_MEDIAN_PARA_WORDS | 400 | constants.ts | median paragraph words (give-up) | count | round | W-84 | initial |  |  | 1: round-a(real) |  |
| STRUCTURE_MIN_PAGES | 60 | constants.ts | pages above which no structure is a give-up | count | round | W-85 | initial |  |  | 1: s18-assemble(synth) |  |
| MAX_FILE_KB | 260 | constants.ts | XHTML file split size | KB (output) | **2 digits, exact-looking** | W-86 | initial | product limit | s18-assemble(synth) | 1: s18-assemble(synth) |  |
| MIN_FILE_KB | 5 | constants.ts | smallest split file | KB (output) | round | W-86 | initial |  |  | 1: s18-assemble(synth) |  |
| SCAN_PAGE_MAX_FRACTION | 0.2 | constants.ts | share of scan pages before giving up | share of doc counts | round | W-91 | initial |  |  | 2: s15-s19-books(real), s4-book-triage(synth) |  |
| SLIDE_MIN_PAGES | 3 | constants.ts | pages for a slide deck | count | round | W-93 | round A | round A |  | 1: s4-book-triage(synth) |  |
| SLIDE_MAX_WORDS | 100 | constants.ts | median words per page for a deck | count | round | W-93 | round A | round A |  | 1: s4-book-triage(synth) | F12 |
| SLIDE_MIN_TEXT_SIZE | 0.028 | constants.ts | median text size / page height for a deck | share of box/page | **2 digits, exact-looking** | W-93 | round A | round A; exact-looking (0.028); 'six born-digital files' in rules.md **(doc tie)** |  | 1: s4-book-triage(synth) |  |
| SLIDE_ASPECT_TOL | 0.05 | constants.ts | tolerance around screen aspect ratios | ratio of doc measures | round | W-93 | round A | round A |  | 1: s4-book-triage(synth) |  |
| SLIDE_TITLE_RATIO | 1.2 | constants.ts | title size / page median size | ratio of doc measures | 2 digits | W-93 | round A | round A |  | 1: s4-book-triage(synth) | F5 |
| SLIDE_MIN_TITLED | 0.2 | constants.ts | share of pages with a title | share of doc counts | round | W-93 | round A | round A |  | 1: s4-book-triage(synth) |  |
| GARBLE_MAX_FRACTION | 0.02 | constants.ts | share of garbled chars (give-up) | share of doc counts | round | W-92 | initial |  |  | 2: s4-book-triage(synth), x4-round(synth) |  |
| MIN_LETTER_FRACTION | 0.6 | constants.ts | share of letters among chars less digits and dot leaders (give-up; WP-BK: value unchanged; W-450 keeps all chars) | share of doc counts | round | W-92 | initial |  |  | 2: s4-book-triage(synth), x4-round(synth) |  |
| MATH_PAGE_MAX_FRACTION | 0.15 | constants.ts | share of maths pages (give-up) | share of doc counts | 2 digits | W-92 | initial |  |  | 2: s4-book-triage(synth), x4-round(synth) | F13 |
| MATH_CHAR_PAGE_FRACTION | 0.05 | constants.ts | maths chars share that makes a maths page; (WP-P, W-181) also the stray maths share over the whole book that the maths give-up needs | share of doc counts | round | W-92 | initial |  |  | 2: s4-book-triage(synth), x4-round(synth) | F13 |
| VERTICAL_MAX_FRACTION | 0.1 | constants.ts | share of vertical-text pages (give-up) | share of doc counts | round | *not in §3* | initial |  |  | none |  |
| VERTICAL_CHAIN_MIN | 4 | constants.ts | glyphs in a vertical chain | count | round | W-03 | language | language round (ja-vertical) **(doc tie)** |  | 3: fonts(synth), language-round(synth), s1-page-triage(synth) |  |
| VERTICAL_STEP_MAX | 1.3 | constants.ts | step between stacked glyphs, × glyph size | × local size | 2 digits | W-03 | language | language round |  | 3: fonts(synth), language-round(synth), s1-page-triage(synth) | F6 |
| BROKEN_MATRA_PER_1K | 3 | constants.ts | orphan vowel signs per 1000 Devanagari chars (WP-L3: also Bengali and Tamil, W-157) | share of doc counts | round | W-121 | language | language round (two Hindi files) **(doc tie)** |  | 1: language-round(synth) |  |
| VERTICAL_PAGE_SHARE | 0.5 | script/vertical.ts | share of a page's characters in vertical CJK columns that turns the page | share of page counts | 1 digit | W-158 | language | WP-J | most of the page: a vertical title or a sidebar never turns a page |  | 1: vertical(synth) |  |
| VERTICAL_PAGE_MIN_CHARS | 40 | script/vertical.ts | …and at least this many such characters | chars | round | W-158 | language | WP-J | two short columns; a caption page is not a vertical page |  | 1: vertical(synth) |  |
| RUBY_MAX_SIZE | 0.7 | script/vertical.ts | ruby or a note marker beside a column is at most this size of the column's | × local size | 1 digit | W-158 | language | WP-J | ruby is set at half the base size; body text in one size never qualifies |  | 1: vertical(synth) |  |
| RAISE | 0.35 | script/vertical.ts | a note marker beside a column is raised this much on the turned line | × local size | 2 digits | W-158 | language | WP-J | a superscript's usual raise, so S11 takes it as one |  | 1: vertical(synth) |  |
| CODE_ENTRY (length) | 8 | s14-headings.ts | a code title is one token of at least this many characters | chars | round | W-159 | outline | WP-J | shorter tokens ("H2O", "Covid-19") are names |  | 1: s14-headings(synth) |  |
| CODE_ENTRY (digits) | 3 | s14-headings.ts | ...with a hyphen, at least this many digits | digits | round | W-159 | outline | WP-J | a year or a number after a hyphen ("Covid-19") is a name; a serial is not |  | 1: s14-headings(synth) |  |
| FILE_ENTRY (length) | 255 | s14-headings.ts | a file-name title is at most this long, extension included | chars | file-system limit | W-159, W-462 | outline | WP-W2 | a file name's own limit; merged files keep long names. The stem must still end in a file extension, so a reference with a ".pdf" link is a paragraph, never an outline title |  | 1: s14-headings(synth) |  |
| OUTLINE_MIN_ENTRIES (W-159) | 3 | constants.ts | glued sequence numbers are stripped only over this many siblings | entries | round | W-159 | outline | WP-J | two titles starting 1, 2 can be chance |  | 1: s14-headings(synth) |  |
| ZERO_WIDTH_LETTERS_PER_1K | 20 | constants.ts | zero-advance letters per 1000 | share of doc counts | round | W-121 | language | language round |  | 1: language-round(synth) |  |
| LEGACY_LATIN_MIN_FRACTION | 0.5 | constants.ts | Latin share in a non-Latin book (legacy font) | share of doc counts | round | W-121 | language | language round |  | 1: language-round(synth) |  |
| LEGACY_ODD_WORD_MIN_FRACTION | 0.05 | constants.ts | odd Latin word share | share of doc counts | round | W-121 | language | language round |  | 1: language-round(synth) |  |
| BROKEN_MIN_CHARS | 200 | constants.ts | script chars before broken-layer signals count | count | round | W-121 | language | language round |  | 1: language-round(synth) |  |
| ~~LAYOUT_FAIL_MAX_FRACTION~~ | 0.25 | constants.ts | share of pages with failed layout | share of doc counts | round | W-93 | initial | DEAD: not referenced |  | 1: s4-book-triage(synth) |  |
| ~~MAX_REGIONS_PER_PAGE~~ | 6 | constants.ts | regions per page before a layout failure | count | round | W-93 | initial | DEAD: not referenced |  | 1: s4-book-triage(synth) |  |
| ISBN_SCAN_FRONT_PAGES | 8 | constants.ts | front pages scanned for ISBN | count | round | W-99 | initial |  |  | 2: s15-s19-books(real), s16-front-matter(synth) | F16 |
| ISBN_SCAN_BACK_PAGES | 3 | constants.ts | back pages scanned for ISBN | count | round | W-99 | initial |  |  | 2: s15-s19-books(real), s16-front-matter(synth) |  |
| ISBN_LIST_PAGE_MIN | 3 | constants.ts | ISBNs that make a page a list | count | round | W-99 | initial |  |  | 2: s15-s19-books(real), s16-front-matter(synth) |  |
| LANG_SAMPLE_WORDS | 5000 | constants.ts | words sampled for language detection | count | round | W-100 | initial | cost limit |  | 2: s15-s19-books(real), s16-front-matter(synth) |  |
| LANG_MIN_STOPWORD_FRACTION | 0.15 | constants.ts | stopword share for a language | share of doc counts | 2 digits | W-100 | initial |  |  | 2: s15-s19-books(real), s16-front-matter(synth) |  |
| LANG_MIN_MARGIN | 1.5 | constants.ts | winner / runner-up stopword ratio | ratio of doc measures | round | W-100 | initial |  |  | 2: s15-s19-books(real), s16-front-matter(synth) |  |
| NAV_MAX_DEPTH | 3 | constants.ts | nav depth | count | round | W-101 | initial | duplicate of MAX_HEADING_LEVELS |  | 2: s14-headings(synth), s18-assemble(synth) | F14 |
| CONTENTS_PAGE_TOL | 1 | constants.ts | printed page vs found page tolerance | count | round | W-102 | initial |  |  | 4: koreader-review(synth), s15-s19-books(real), s16-front-matter(synth), s18-assemble(synth) |  |
| LINK_RECT_OVERLAP | 0.5 | constants.ts | link rect / run overlap share | share of box/page | round | W-103 | initial |  |  | 3: s15-footnotes(synth), s18-assemble(synth), s18-links(synth) | F8 |
| LINK_DEST_Y_TOL | 0.5 | constants.ts | link destination y tolerance, × LP | × line pitch | round | W-103 | initial |  |  | 3: s15-footnotes(synth), s18-assemble(synth), s18-links(synth) |  |
| BODYMATTER_MAX_FRACTION | 0.25 | constants.ts | share of text before body matter | share of doc counts | round | W-105 | initial |  |  | 3: src/epub/writer(real), koreader-review(synth), s18-assemble(synth) |  |
| SMALLCAPS_MIN_RATIO | 0.6 | constants.ts | small-cap height / cap size (min) | ratio of doc measures | round | W-109 | initial |  | speed-round(synth) | 3: language-round(synth), s2-additions(real), speed-round(synth) | F4 |
| SMALLCAPS_MAX_RATIO | 0.85 | constants.ts | small-cap height / cap size (max) | ratio of doc measures | 2 digits | W-109 | initial |  | speed-round(synth) | 3: language-round(synth), s2-additions(real), speed-round(synth) | F4 |
| GLYPH_MAP_MIN_WORDS | 50 | constants.ts | words before a glyph map is judged | count | round | W-108 | initial |  |  | 2: koreader-review(synth), s2-additions(real) |  |
| GLYPH_MAP_LEXICON_MIN | 0.8 | constants.ts | lexicon hit share for a glyph map | share of doc counts | round | W-108 | initial |  |  | 2: koreader-review(synth), s2-additions(real) | F18 |
| REPORT_MAX_WARNINGS | 200 | constants.ts | warnings kept in the report | count | round | W-111 | initial | output cap |  | 1: s18-assemble(synth) |  |
| FLOAT_RENDER_SCALE | 3 | constants.ts | float render px per pt | px (output) | round | W-114 | initial | output setting |  | 2: s16-floats(synth), x4-round(synth) | F15 |
| FLOAT_MAX_RENDER_PX | 2400 | constants.ts | float render long side cap | px (output) | 2+ digits | W-114 | initial | output setting |  | 2: s16-floats(synth), x4-round(synth) | F15 |
| FLOAT_ZOOM_PX | 2048 | constants.ts | full-width figure render width | px (output) | round | W-114 | review | X4 round 4th pass; = MAX_IMAGE_PX | x4-round(synth) | 2: s16-floats(synth), x4-round(synth) | F15 |
| FLOAT_ZOOM_MAX_AREA | 1_000_000 | constants.ts | figure render area cap | px (output) | round | W-114 | review | X4 round 4th pass |  | 2: s16-floats(synth), x4-round(synth) | F15 |
| FLOAT_PAD_PT | 2 | constants.ts | padding around a float crop, pt | **pt (absolute)** | round | W-114 | initial | absolute pt on a page-scaled crop |  | 2: s16-floats(synth), x4-round(synth) |  |
| FLOAT_CLUSTER_GAP_EM | 0.8 | constants.ts | path gap that joins a figure cluster, × B | × B (body size) | round | W-114 | initial |  |  | 2: s16-floats(synth), x4-round(synth) |  |
| FLOAT_MIN_PATHS | 4 | constants.ts | paths in a vector figure | count | round | W-114 | initial |  |  | 2: s16-floats(synth), x4-round(synth) |  |
| FLOAT_MIN_WIDTH_EM | 4 | constants.ts | figure width, × B | × B (body size) | round | W-114 | initial |  |  | 2: s16-floats(synth), x4-round(synth) | F11 |
| FLOAT_MIN_HEIGHT_EM | 2 | constants.ts | figure height, × B | × B (body size) | round | W-114 | initial |  |  | 2: s16-floats(synth), x4-round(synth) | F11 |
| FLOAT_LABEL_REACH_LP | 1.2 | constants.ts | labels outside a figure that join it, × LP | × line pitch | 2 digits | W-114 | initial |  |  | 2: s16-floats(synth), x4-round(synth) | F6 |
| FLOAT_TINT_THIN_EM | 0.35 | constants.ts | a text tint's border and corner pieces are at most this thick (or twice this across), × B | × B (body size) | 2 digits | W-114, W-27 | WP-B | also: a tint is at least 12 B wide (inline, s16-floats textTints), the 12 B of a full-width rule |  | 2: s16-floats(synth), s9-paragraphs(synth) |  |
| TEXT_PANEL_MIN_SIZE | 0.8 | constants.ts | text on a filled panel at least this × B is the page's text, not a figure's label (smaller type stays a label) | × B (body size) | 1 digit | W-681 | WP-AH | also inline in textPanels: 3 lines and FLOAT_PROSE_MIN_WORDS words (running text), 3 pieces on a baseline (a row of cells), 12 B wide (as textTints), label bars ≤ 1.5 LP |  | 1: wpah-round(synth) |  |
| PAGE_EDGE_TOL | 1 | extract/pdfjs.ts | a clip edge within this of the page's edge (or past it) is the page's edge and does not cut a path's box | pt | integer | W-680 | WP-AH | a rounding margin, not tuned |  | 1: wpah-round(synth) |  |
| FLOAT_PROSE_MIN_WORDS | 7 | constants.ts | words that make a line prose (not a label); also W-190 (WP-R): only such lines in a figure count as pictured text | count | round | *not in §3* | initial | not in rules.md §3 |  | none | F12 |
| DISPLAY_TYPE_RATIO | 1.5 | constants.ts | a line in an uncaptioned figure at least this × B is display type (a heading over a backdrop), kept as text; also (S9, W-38) up to HEADING_MAX_LINES lines all this size are a title, never verse | × B (body size) | round | W-114 | WP-F3 | typographic: figure labels sit at or under the body size, 1.5 em is display size, above the sets' running heading levels (1.15–1.4 em); not tuned to a file |  | 1: s16-floats(synth) |  |
| RULE_MAX_THICK_PT | 1.5 | constants.ts | thickest rule, pt | **pt (absolute)** | round | *not in §3* | initial | duplicate of RULE_THICK (s16-tables); absolute pt |  | none | F9 |
| TABLE_MIN_CELL_ROWS | 2 | constants.ts | rows of 2+ cells under a 'Table N' caption | count | round | *not in §3* | initial |  |  | none |  |
| EQUATION_MATH_FRACTION | 0.3 | constants.ts | maths char share of a display line | share of doc counts | round | W-92 | initial |  |  | 2: s4-book-triage(synth), x4-round(synth) | F13 |
| EQUATION_MIN_INSET_EM | 1.5 | constants.ts | display inset from column left, × B | × B (body size) | round | W-92 | initial |  |  | 2: s4-book-triage(synth), x4-round(synth) |  |
| EQUATION_JOIN_LP | 1.15 | constants.ts | rows of one display closer than this, × LP | × line pitch | **2 digits, exact-looking** | W-92 | initial | exact-looking (1.15) |  | 2: s4-book-triage(synth), x4-round(synth) | F6 |
| REFERENCE_MIN_ENTRIES | 3 | constants.ts | entries in a reference list | count | round | W-115 | initial |  |  | 1: s16-references(synth) |  |
| MAX_FORM_DEPTH | 8 | extract/actual-text.ts | Form XObject recursion depth | count | round | *not in §3* | language | safety cap |  | none |  |
| OBJECT_CAP_MS | 120_000 | extract/pdfjs.ts | ? | ? | round | *not in §3* | uncommitted |  |  | none |  |
| MAX_CANVAS_PIXELS | 4096 * 4096 | extract/pdfjs.ts | largest render canvas | px (output) | round | *not in §3* | initial | resource cap |  | none | F15 |
| MARK_REACH | 0.25 | extract/pdfjs.ts | combining mark reach past its base, × em | × local size | round | *not in §3* | X4 | X4 round (Devanagari) |  | none |  |
| SCRIPT_RATIO | 0.7 | extract/pdfjs.ts | trailing script size / item size (extractor) | ratio of doc measures | round | W-127 | review | X4 round; a second script detector |  | 1: x4-round(synth) | F4,F20 |
| SCRIPT_DROP | 0.15 | extract/pdfjs.ts | trailing script drop, × size (extractor) | × local size | 2 digits | W-127 | review | X4 round |  | 1: x4-round(synth) | F20 |
| MARK_SHIFT | 0.3 | extract/pdfjs.ts | cluster-copy baseline shift, × size | × local size | round | *not in §3* | X4 | X4 round |  | none | F1 |
| MAX_PATHS_PER_PAGE | 6000 | extract/pdfjs.ts | vector paths read one by one per page; twice as many in all (MAX_PATHS_GATHERED) | count | 2+ digits | W-2080 | initial, WP-HQ | resource cap |  | 1: lost-drawings(synth) |  |
| GATHER_SQUARE_PT | 8 | extract/pdfjs.ts | side of the squares that small paths past the cap are gathered in | pt | round | W-2080 | WP-HQ | under the gap of a figure's cluster in any body size |  | 1: lost-drawings(synth) |  |
| PLOT_MIN_FILLS | 200 | stages/s16-floats.ts | small fills among uncaptioned rules on a page past the path cap that make them a plot's frame | count | round | W-2080 | WP-HQ | no table has so many in its cells |  | 1: lost-drawings(synth) |  |
| PLOT_TITLE_REACH_LP | 3 | stages/s16-floats.ts | how far over a plot past the path cap its title can stand | line pitches | round | W-2080 | WP-HQ | a surface seen from the side leaves blank over it |  | 1: lost-drawings(synth) |  |
| NAMED_PARTS_MIN | 2 | stages/s16-floats.ts | names round a small drawing that make it a figure | count | round | W-2082 | WP-HQ |  |  | 1: lost-drawings(synth) |  |
| PART_NAME_MAX_CHARS | 5 | stages/s16-floats.ts | longest such name | characters | round | W-2082 | WP-HQ |  |  | 1: lost-drawings(synth) |  |
| YIELD_EVERY_PAGES | 4 | index.ts | pages between event-loop yields | count | round | *not in §3* | initial | scheduling only (no outcome) |  | none |  |
| OCR_TEXT_SPAN | 0.5 | stages/s1-page-triage.ts | text span share of the page for an OCR layer | share of box/page | round | *not in §3* | initial |  |  | none |  |
| VISIBLE_TEXT_MIN_FRACTION | 0.5 | stages/s1-page-triage.ts | share of glyphs painted: not a scan | share of doc counts | round | *not in §3* | round A | round A; 'six born-digital files' (slides, a government report, magazines) **(doc tie)** |  | none |  |
| SCAN_MIN_PPI | 50 | stages/s1-page-triage.ts | image ppi for a scan | ppi | round | *not in §3* | initial |  |  | none |  |
| OUTLINE_NUMBERED_MATCH | 0.5 | stages/s14-headings.ts | similarity for numbered heading vs outline | share of doc counts | round | *not in §3* | check | check round; example '4.3.1 WHERE IS w COMPUTED?' **(doc tie)** |  | none | F18 |
| MAX_ALT | 300 | stages/s16-float-alt.ts | alt text length | count | round | *not in §3* | X4 | output cap |  | none |  |
| RULE_THICK | 1.5 | stages/s16-tables.ts | thickest table rule, pt | **pt (absolute)** | round | *not in §3* | review | duplicate of RULE_MAX_THICK_PT |  | none | F9 |
| COLUMN_GAP_EM | 0.8 | stages/s16-tables.ts | gap between table cells, × B | × B (body size) | round | *not in §3* | review | = TAB_GAP_EM / COLUMN_NARROW_GUTTER_EM value |  | none | F2 |
| MAX_EMPTY | 0.5 | stages/s16-tables.ts | share of empty cells before falling back to a picture | share of doc counts | round | *not in §3* | review |  |  | none |  |
| SAME_SIZE | 0.05 | stages/s16-title.ts | title lines same size, share | ratio of doc measures | round | *not in §3* | X4 | = SIZE_DIFF |  | none | F3 |
| TITLE_MIN_RATIO | 1.05 | stages/s16-title.ts | title size / B | ratio of doc measures | **2 digits, exact-looking** | *not in §3* | X4 | differs from HEADING_SIZE_RATIO 1.15 |  | none | F5 |
| MAX_TITLE_LINES | 3 | stages/s16-title.ts | lines in a title | count | round | *not in §3* | X4 |  |  | none |  |
| MAX_TITLE_WORDS | 30 | stages/s16-title.ts | words in a title | count | round | *not in §3* | X4 |  |  | none | F12 |
| MAX_BYLINE_BLOCKS | 8 | stages/s16-title.ts | blocks scanned for a byline | count | round | *not in §3* | review |  |  | none |  |
| MAX_BYLINE_CHARS | 400 | stages/s16-title.ts | chars in a byline | count | round | *not in §3* | review |  |  | none |  |
| LICENCE_MAX_CHARS | 900 | stages/s16-title.ts | chars in a licence box | count | round | *not in §3* | review | review round |  | none |  |
| ATTACH_REACH_EM | 2 | stages/s3-lines.ts | reach for attaching a leftover run, × size | × local size | round | *not in §3* | initial |  |  | none |  |
| HANG_MAX_CHARS | 2 | stages/s3-lines.ts | characters of a run that can be a hanging sign | count | round | W-11 | WP-M | one sign, or a sign and its paired piece |  | 1: s3-lines(synth) |  |
| HANG_MIN_BELOW | 0.75 | constants.ts | share of the run's box below its baseline for a hanging sign | share of box | round | W-11, W-1540 | WP-M, WP-EH | cmex boxes lie wholly below the baseline (ascent ~0); text glyphs ~0.2 |  | 1: s3-lines(synth) |  |
| HANG_AXIS_MIN_EM | 0.2 | stages/s3-lines.ts | least distance of the row's axis under the sign's baseline, × sign size | × local size | round | W-11 | WP-M | a sign level with the row is clustered by baseline already |  | 1: s3-lines(synth) |  |
| HANG_AXIS_MAX_EM | 1.6 | stages/s3-lines.ts | most distance of the row's axis under the sign's baseline, × sign size | × local size | round | W-11, W-1348 | WP-M, WP-DR | display ∑ is ~1.4 em tall, its top ~0.7 em over the axis; \Bigg brackets reach 1.5 em; past that the sign is another row's |  | 1: s3-lines(synth) |  |
| AXIS_EM | 0.25 | constants.ts | maths axis over the baseline, × reference size | × local size | round | W-11, W-1540 | WP-M, WP-EH | TeX axis height 0.25 em (cmsy) |  | 1: s3-lines(synth) |  |
| RUN_ON_LEFT_EM | 1.5 | constants.ts | a run-on maths line's left within this of its frame's, × B | × body size | round | W-92 | WP-M | allows the paragraph indent |  | 1: s16-floats(synth) |  |
| RUN_ON_RIGHT_EM | 0.5 | constants.ts | a run-on maths line's right within this of its frame's, × B | × body size | round | W-92 | WP-M | justified lines end together |  | 1: s16-floats(synth) |  |
| RUN_ON_PITCH_LP | 1.6 | constants.ts | the sentence beside a run-on line is within this many line pitches | × LP | round | W-92 | WP-M | one line step plus a grown step around tall maths |  | 1: s16-floats(synth) |  |
| INLINE_PIECE_GAP_EM | 1.5 | constants.ts | a maths piece within this of a sentence's box across, level with it, is that sentence's inline maths, × B | × body size | round | W-180 | WP-P | as RUN_ON_LEFT_EM: a word gap and a script's offset are well under it; a column gutter is more |  | 1: s16-floats(synth) |  |
| SIZE_DIFF | 0.05 | stages/s5-furniture.ts | same size for furniture, share | ratio of doc measures | round | *not in §3* | initial |  |  | none | F3 |
| SLOT_BASELINE_TOL | 1 | stages/s5-furniture.ts | furniture slot baseline tolerance, pt | **pt (absolute)** | round | *not in §3* | initial | absolute pt |  | none | F1 |
| BODY_EDGE_TOL | 2 | stages/s5-furniture.ts | body top/bottom edge mode tolerance, pt | **pt (absolute)** | round | *not in §3* | initial | absolute pt |  | none | F7 |
| BODY_EDGE_MIN_ROWS | 5 | stages/s5-furniture.ts | rows for a body edge | count | round | *not in §3* | initial |  |  | none |  |
| STRIP_GAP_LP | 1.5 | stages/s6-reading-order.ts | gap separating a strip, × LP | × line pitch | round | *not in §3* | initial | same as FURNITURE_GAP_LP |  | none | F6 |
| GRID_PAGE_WIDE | 0.8 | stages/s6-reading-order.ts | column-wide line limit, share of text width | share of box/page | round | *not in §3* | round A | round A |  | none |  |
| GRID_MULTI_WIDE | 1.5 | stages/s6-reading-order.ts | column-wide limit with n gutters, × width/(n+1) | share of box/page | round | *not in §3* | round A | round A; derived for 3-column papers |  | none |  |
| GRID_SOLO_CROSS | 0.3 | stages/s6-reading-order.ts | share of rows allowed to cross a single grid gutter | share of doc counts | round | W-117 | round A | round A; test pins one two-column paper **(doc tie)** |  | 2: round-a(real), s6-reading-order(real) | F17 |
| SWAP_MIN_SHARE | 0.5 | stages/s7-statistics.ts | second size count share for body-size swap | share of doc counts | round | *not in §3* | initial |  |  | none |  |
| SWAP_MAX_RATIO | 2.5 | stages/s7-statistics.ts | peak ratio for body-size swap | ratio of doc measures | round | *not in §3* | initial |  |  | none |  |
| LOCAL_MODE_MIN | 3 | stages/s7-statistics.ts | lines sharing a local modal left | count | round | *not in §3* | initial |  |  | none |  |
| REGION_PITCH_MIN_STEPS | 3 | stages/s9-paragraphs.ts | steps to measure a region's own pitch | count | round | *not in §3* | round A | round A (web prints) **(doc tie)** |  | none |  |
| REGION_PITCH_MAX_RATIO | 1.6 | stages/s9-paragraphs.ts | region pitch / book pitch upper limit | ratio of doc measures | 2 digits | *not in §3* | round A | round A; WP-J: a wider step is still taken when WIDE_PITCH_MIN_SHARE holds |  | none | F6 |
| WIDE_PITCH_MIN_SHARE | 0.8 | stages/s9-paragraphs.ts | share of a region's no-room in-sentence steps at the wide step, for a pitch over REGION_PITCH_MAX_RATIO to be the line step | share of doc counts | 1 digit | W-36 (a) | WP-J |  |  | wpj-round(synthetic) |  |
| REGION_PITCH_MIN_RATIO | 1.05 | stages/s9-paragraphs.ts | region pitch / book pitch lower limit | ratio of doc measures | **2 digits, exact-looking** | *not in §3* | round A | round A; exact-looking (1.05) |  | none | F6 |
| WRAP_RUN_MIN | 4 | stages/s9-paragraphs.ts | lines at one short right edge = a wrap measure; also the least lines reaching a measure for W-460's snap (reused, WP-W2) | count | round | *not in §3* | round A | round A (web print with CSS background) **(doc tie)** |  | none |  |

## B. Inline limits

One row per source line holding a deciding literal. *Kind* is classified from the expression
(× type size or pitch, × a box or page dimension, a share of a count, a raw count, an absolute
value, or a fallback default used when a statistic is missing) and is right for most rows but
not all. *Round* is the commit that last touched the line (git blame).

### extract/edgeparse.ts (1)

Tests importing it: none directly (only through convertPdf / the scoreboard).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 117 | readText | 0.2 | × type size/pitch | round | initial | `height: Math.max(baseline - top, 0) + size * 0.2,` |

### extract/engine.ts (2)

Tests importing it: none directly (only through convertPdf / the scoreboard).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 70 | fontFor | 600 | **absolute** | round | initial | `if (weight !== undefined && weight >= 600) font.bold = true;` |
| 71 | fontFor | 850 | **absolute** | round | initial | `if (weight !== undefined && weight >= 850) font.black = true;` |

### extract/liteparse.ts (3)

Tests importing it: none directly (only through convertPdf / the scoreboard).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 131 | readText | 0.8 | × box/page | round | initial | `t.fontDescent !== undefined ? t.y + t.height + t.fontDescent : t.y + t.height * 0.8;` |
| 132 | readText | 0.8 | × type size/pitch | round | initial | `const ascent = t.fontAscent ?? size * 0.8;` |
| 133 | readText | 0.2 | × type size/pitch | round | initial | `const descent = t.fontDescent ?? -size * 0.2;` |

### extract/pdfjs.ts (29)

Tests importing it: language-round (synth), x4-round (synth), test/pdf (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 350 | toRgba | 2 | other | round | initial | `out[j + 2] = src[i + 2] ?? 0;` |
| 613 | applyActualText | 0.05 | × box/page | round | language | `const tol = 0.05 * Math.abs((base.transform as number[])[0] ?? 1);` |
| 634 | applyActualText | 0.5 | × box/page | round | X4 | `: overlap > 0.5 * Math.min(right - left, last.right - last.left))));` |
| 671 | dropClusterCopies | 0.05 | × type size/pitch | round | X4 | `const tol = 0.05 * it.size;` |
| 688 | dropClusterCopies | 4 | count | round | X4 | `[...prev.text].length <= 4 &&` |
| 732 | splitTrailingScripts | 8 | count | round | review | `chars.length <= 8 &&` |
| 737 | splitTrailingScripts | 0.85 | × type size/pitch | 2-digit | review | `sp.size < 0.85 * it.size &&` |
| 738 | splitTrailingScripts | 0.4 | × type size/pitch | round | review | `sp.size > 0.4 * it.size &&` |
| 739 | splitTrailingScripts | 0.08 | × type size/pitch | 2-digit | review | `Math.abs(sp.baseline - it.baseline) > 0.08 * it.size &&` |
| 740 | splitTrailingScripts | 0.6 | × type size/pitch | round | review | `Math.abs(sp.baseline - it.baseline) < 0.6 * it.size &&` |
| 741 | splitTrailingScripts | 0.3 | × box/page | round | review | `sp.x > it.x + 0.3 * it.width &&` |
| 742 | splitTrailingScripts | 0.05 | × type size/pitch | round | review | `sp.x < it.x + it.width - 0.05 * it.size;` |
| 751 | splitTrailingScripts | 0.2 | × type size/pitch | round | review | `base > 0.2 * it.size &&` |
| 752 | splitTrailingScripts | 1.2 | × type size/pitch | round | review | `base < 1.2 * it.size &&` |
| 753 | splitTrailingScripts | 0.1 | share of a count | round | review | `rest > 0.1 * n * it.size &&` |
| 754 | splitTrailingScripts | 0.8 | share of a count | round | review | `rest < 0.8 * n * it.size` |
| 780 | splitTrailingScripts | 5 | count | round | review | `chars.length <= 5 &&` |
| 784 | splitTrailingScripts | 0.05 | × type size/pitch | round | review | `Math.abs(nx.baseline - it.baseline) < 0.05 * it.size &&` |
| 785 | splitTrailingScripts | 0.04 | × type size/pitch | 2-digit | review | `it.x + it.width - nx.x > 0.04 * it.size &&` |
| 786 | splitTrailingScripts | 0.6 | × type size/pitch | round | review | `it.x + it.width - nx.x < 0.6 * it.size;` |
| 793 | splitTrailingScripts | 0.2 | × type size/pitch | round | review | `base > 0.2 * it.size &&` |
| 794 | splitTrailingScripts | 1.2 | × type size/pitch | round | review | `base < 1.2 * it.size &&` |
| 795 | splitTrailingScripts | 0.1 | share of a count | round | review | `rest > 0.1 * n * it.size &&` |
| 796 | splitTrailingScripts | 0.8 | share of a count | round | review | `rest < 0.8 * n * it.size` |
| 824 | splitTrailingScripts | 0.85 | × type size/pitch | 2-digit | review | `it.size < 0.85 * sp.size &&` |
| 825 | splitTrailingScripts | 0.08 | × type size/pitch | 2-digit | review | `Math.abs(sp.baseline - it.baseline) > 0.08 * sp.size &&` |
| 826 | splitTrailingScripts | 0.6 | × type size/pitch | round | review | `Math.abs(sp.baseline - it.baseline) < 0.6 * sp.size &&` |
| 838 | splitTrailingScripts | 0.25 | × box/page | round | review | `width: Math.max(0, sp.x - (it.x + w1 + 0.25 * sp.size)),` |
| 1134 | readPaths | 4 | count | round | initial | `if (!mm \\|\\| mm.length < 4) break;` |

### fonts.ts (1)

Tests importing it: fonts (synth), language-round (synth), s1-page-triage (synth), x4-round (synth), test/corpus (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 50 | baseFontName | 6 | count | round | initial | `return name.replace(/^[A-Z]{6}\+/, "");` |

### index.ts (2)

Tests importing it: round-a (real), s5-furniture (real), test/convert (real), test/corpus (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 376 | convertPdf | 2 | × type size/pitch | round | round A | `(im) => im.box.height >= 2 * stats.linePitch && im.box.width >= 2 * stats.bodySize,` |
| 595 | convertPdf | 0.75 | × box/page | round | initial | `return r?.box.width ?? (pages[pageIndex]?.width ?? box.width) * 0.75;` |

### s1-page-triage.ts (8)

Tests importing it: language-round (synth), s15-s19-books (real), s1-page-triage (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 146 | fromItems | 90 | count | round | language | `Math.abs(normaliseAngle(item.angle)) > 90 - ROTATION_TOL \\|\\|` |
| 149 | fromItems | 0.05 | × type size/pitch | round | language | `zeroWidth: item.width < 0.05 * item.size,` |
| 184 | stackedGlyphs | 0.15 | × type size/pitch | 2-digit | language | `Math.abs(item.x - prev.x) <= 0.15 * size &&` |
| 185 | stackedGlyphs | 0.5 | × type size/pitch | round | language | `item.baseline - prev.baseline > 0.5 * size &&` |
| 228 | scriptSignals | 3 | count | round | language | `if (LATIN_WORD.test(word) && word.length >= 3) {` |
| 250 | scanResolution | 72 | other | round | initial | `const inches = Math.max(img.box.width, img.box.height) / 72;` |
| 264 | normaliseAngle | 180, 360 | **absolute** + count | round | initial | `if (a > 180) a -= 360;` |
| 265 | normaliseAngle | 180, 360 | **absolute** + count | round | initial | `if (a <= -180) a += 360;` |

### s10-block-types.ts (18)

Tests importing it: koreader-review (synth), s10-block-types (real), x4-round (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 102 | patternText | 2, 3 | count | round | initial | `return caps && tokens.length > 2 && avg <= 3 ? [t, t.replace(/ /g, "")] : [t];` |
| 242 | isIndexPage | 2, 3 | other + share of a count | round | initial | `if (zones.pageIndex < (2 / 3) * ctx.pageCount) return false;` |
| 244 | isIndexPage | 5 | count | round | initial | `if (lines.length < 5) return false;` |
| 253 | isIndexPage | 0.75 | × box/page | round | initial | `return l.box.width < 0.75 * width;` |
| 456 | classifyBlocks | 2 | × type size/pitch | round | initial | `(before.flow?.stepAfter ?? Infinity) <= 2 * Math.max(stats.paraPitch, stats.linePitch);` |
| 544 | tableRun | 2 | count | round | round A | `xs.length >= 2 && xs.filter((x) => known.some((f) => Math.abs(f - x) <= tol)).length >= 2` |
| 580 | tableRun | 8 | count | round | initial | `prose += q.lines.filter((l) => cells(l).some((c) => words(c) >= 8)).length;` |
| 613 | sameList | 0.1 | × box/page | round | check | `if (Math.abs(next.size - prev.size) > 0.1 * prev.size) return false;` |
| 616 | sameList | 0.9 | × type size/pitch | round | initial | `return next.item.left >= (prev.item?.left ?? 0) + 0.9 * next.size;` |
| 634 | isolatedNumber | 3 | count | round | initial | `return iso && words(text) <= 3;` |
| 662 | listBlock | 0.5 | × box/page | round | initial | `while (stack.length > 1 && left < (stack.at(-1) as { left: number }).left - 0.5 * em)` |
| 666 | listBlock | 3 | count | round | initial | `if (parent && left >= top.left + em && stack.length < 3) {` |
| 746 | pairLabels | 2 | × type size/pitch | round | initial | `const reach = 2 * Math.max(stats.paraPitch, stats.linePitch);` |
| 791 | captions | 0.1 | × box/page | round | initial | `Math.abs(box.x + box.width / 2 - (im.box.x + im.box.width / 2)) <= 0.1 * im.box.width;` |
| 822 | ornaments | 0.1 | × box/page | round | initial | `if (Math.abs(centre - textCentre) > 0.1 * m.width) continue;` |
| 851 | sceneGaps | 2 | × box/page | round | initial | `const sceneStep = Math.max(SCENE_GAP_PP * PP, 2 * LP);` |
| 852 | sceneGaps | 1.2 | × type size/pitch | round | initial | `const markStep = 1.2 * Math.max(PP, LP);` |
| 917 | asides | 2 | × type size/pitch | round | initial | `const inset = 2 * stats.bodySize;` |

### s12-joins.ts (1)

Tests importing it: koreader-review (synth), round-a (real), s12-joins (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 274 | segmentRight | 3 | count | round | initial | `if (rights.length < 3) return m.right;` |

### s13-hyphenation.ts (2)

Tests importing it: language-round (synth), s12-joins (synth), s13-hyphenation (synth), test/stream (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 195 | decideHyphen | 3 | count | round | initial | `return { join: !(keep && [...a].length >= 3), step: "no-evidence" };` |
| 322 | doesNotHyphenate | 10 | count | round | initial | `return reached >= 10 && byWord < HYPHEN_BOOK_WORD_EVIDENCE_MIN * reached;` |

### s14-headings.ts (9)

Tests importing it: s12-s14-books (real), s14-headings (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 106 | unspace | 3, 0.7 | count + share of a count | round | initial | `if (tokens.length < 3 \\|\\| short < tokens.length * 0.7) return t;` |
| 154 | cleanNavLabel | 3, 2 | count | round | initial | `.replace(/(?:\s*(?:\.\s*){3,}\\|\s*…+\\|\s{2,})\s*\d+\s*$/u, "")` |
| 155 | cleanNavLabel | 3 | count | round | initial | `.replace(/\s*\.{3,}\s*$/u, "")` |
| 413 | mergeLabels | 2 | × type size/pitch | round | initial | `if (al && bl && bl.baseline - bl.size - al.baseline > 2 * stats.paraPitch) continue;` |
| 604 | applyOutline | 2 | count | round | initial | `const level = (keyLevels.get(keys.get(b.id) ?? "")?.get(1) ?? 0) >= 2 ? 1 : undefined;` |
| 752 | findMatch | 2 | other | round | initial | `(groups[p === page ? (after ? 0 : 1) : 2] as number[]).push(i);` |
| 892 | markChapters | 2 | **absolute** | round | initial | `for (const h of headings) if (h.level <= 2) starts.add(h.id);` |
| 895 | markChapters | 2 | **absolute** | round | initial | `if (!levelOf.has(e.target) && e.depth <= 2 && !e.titlePage) starts.add(e.target);` |
| 898 | markChapters | 2 | other | round | initial | `const chapterLevel = count(1) < MIN_CHAPTERS && count(2) >= MIN_CHAPTERS ? 2 : 1;` |
| 851 | namesBody | 3 | count | round | WP-H round (new) | `return !eligible(b) && opens(text, 3);` (a body paragraph opening with 3+ title words is a bookmark; 1–2 words are W-54's run-in heads) |
| 1023 | titleScore | 4 | count | round | WP-H round (new) | `if (a.length >= 4 && a === solid(title)) return 1;` (letters and digits, so "A" never matches "a.") |

### s15-footnotes.ts (5)

Tests importing it: language-round (synth), s15-footnotes (synth), s15-s19-books (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 63 | digitValue | 9 | other | round | language | `while (zero > cp - 9 && /\p{Nd}/u.test(String.fromCodePoint(zero - 1))) zero--;` |
| 102 | splitZones | 10 | fallback default | round | initial | `const em = median(lines.map((l) => l.size)) \\|\\| 10;` |
| 103 | splitZones | 1.5, 0.3 | **absolute** + × box/page | round | initial | `const tol = Math.max(1.5, 0.3 * em);` |
| 112 | splitZones | 3 | × box/page | round | initial | `if (marker && atStart && line.box.x <= left + 3 * em) {` |
| 225 | sequential | 0.9 | count | round | initial | `return ok / numeric.length >= 0.9;` |

### s16-contents.ts (5)

Tests importing it: koreader-review (synth), s16-front-matter (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 113 | pageRows | 2 | × type size/pitch | round | initial | `last.box.x + last.box.width >= right - 2 * last.size` |
| 124 | pageRows | 2 | count | round | initial | `.replace(/(?:\s*\.){2,}\s*$/, "")` |
| 153 | findContentsPages | 2, 0.3 | count | round | initial | `(continues && entries >= 2 && entries / Math.max(1, content) >= 0.3);` |
| 205 | linkContents | 14 | fallback default | round | initial | `const lp = options.linePitch ?? 14;` |
| 224 | linkContents | 3 | × box/page | round | initial | `: onPage.filter((h) => !h.box \\|\\| Math.abs(h.box.y - (dest.y as number)) <= 3 * lp);` |

### s16-float-alt.ts (1)

Tests importing it: s16-float-alt (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 43 | equationText | 2 | count | round | X4 | `.replace(/\S*(?:ffi){2,}\S*/gu, " ")` |

### s16-floats.ts (125)

Tests importing it: fix-round (synth), round-a (real), s16-floats (synth), speed-round (synth), x4-round (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 154 | floatMetrics | 0.6 | count | round | initial | `.filter((l) => !l.furniture && Math.abs(l.size - bodySize) < 0.6 && !l.tabBefore)` |
| 160 | floatMetrics | 0.9, 2.5 | × type size/pitch | round | initial | `if (xOverlap(a.box, b.box) > 0 && step > 0.9 * bodySize && step < 2.5 * bodySize)` |
| 165 | floatMetrics | 1.2 | × type size/pitch | round | initial | `const linePitch = steps[Math.floor(steps.length / 2)] ?? bodySize * 1.2;` |
| 197 | frames | 12 | × type size/pitch | round | initial | `(l) => Math.abs(l.size - m.bodySize) < 1 && l.box.width >= 12 * m.bodySize && !l.tabBefore,` |
| 203 | frames | 2 | × type size/pitch | round | initial | `Math.abs(o.box.x - l.box.x) < 2 * m.bodySize &&` |
| 204 | frames | 2 | × type size/pitch | round | initial | `Math.abs(right(o.box) - right(l.box)) < 2 * m.bodySize,` |
| 212 | frames | 3, 0.08 | count + share of a count | 2-digit | initial | `const min = Math.max(3, 0.08 * prose.length);` |
| 220 | frames | 2 | other | round | initial | `(g) => g !== f && g.n > f.n && g.box.x <= f.box.x + 2 && right(g.box) >= right(f.box) - 2,` |
| 228 | frameAt | 2 | other | round | initial | `const holding = fs.filter((f) => x >= f.x - 2 && x <= right(f) + 2);` |
| 260 | findCaptions | 1.5 | × type size/pitch | round | initial | `l.box.x - right(o.box) < 1.5 * m.bodySize,` |
| 269 | findCaptions | 1.6 | × type size/pitch | round | initial | `if (step > 1.6 * Math.max(last.size, n.size)) break;` |
| 271 | findCaptions | 0.6 | **absolute** | round | initial | `Math.abs(n.size - l.size) > 0.6 \\|\\|` |
| 272 | findCaptions | 0.3 | × box/page | round | initial | `xOverlap(n.box, l.box) < 0.3 * Math.min(n.box.width, l.box.width)` |
| 283 | findCaptions | 0.5 | × box/page | round | fix 3 | `r.y < n.box.y + 0.5 * n.box.height &&` |
| 286 | findCaptions | 0.8 | × box/page | round | fix 3 | `r.width >= 0.8 * Math.max(n.box.width, last.box.width),` |
| 308 | isHRule | 3 | × type size/pitch | round | initial | `p.box.height <= RULE_MAX_THICK_PT && p.box.width >= 3 * m.bodySize;` |
| 333 | proseLines | 0.8 | count | round | initial | `Math.abs(l.size - m.bodySize) < 0.8 &&` |
| 334 | proseLines | 0.6 | × box/page | round | initial | `l.box.width >= 0.6 * width &&` |
| 336 | proseLines | 2 | count | round | fix 3 | `cellGaps(l) < 2,` |
| 350 | cellGaps | 1.5 | × box/page | round | fix 3 | `if (b.x - (a.x + a.width) > 1.5 * l.size) n++;` |
| 361 | ruleStacks | 0.8 | × type size/pitch | round | initial | `.filter((p) => !furniture.some((f) => near(f.box, p.box, m.bodySize, 0.8 * m.linePitch)))` |
| 366 | ruleStacks | 3 | **absolute** | round | initial | `const tol = 3;` |
| 377 | ruleStacks | 0.5 | **absolute** | round | initial | `const inside = lines.filter((l) => centreIn(l.box, box, 0.5));` |
| 381 | ruleStacks | 0.3 | × box/page | round | initial | `xOverlap(c.box, box) > 0.3 * Math.min(c.box.width, box.width) &&` |
| 389 | ruleStacks | 3, 0.6 | count + × box/page | round | initial | `const bare = !cap && (group.length < 3 \\|\\| box.height > 0.6 * page.height);` |
| 430 | graphicClusters | 0.6 | × type size/pitch | round | initial | `if (furniture.some((f) => near(f.box, p.box, m.bodySize, 0.6 * m.linePitch))) continue;` |
| 431 | graphicClusters | 0.98 | × box/page | 2-digit | initial | `if (p.box.width > page.width * 0.98 && p.box.height > page.height * 0.98) continue;` |
| 435 | graphicClusters | 4 | **absolute** | round | initial | `if (im.box.width < 4 \\|\\| im.box.height < 4) continue;` |
| 436 | graphicClusters | 0.9 | × box/page | round | initial | `if (im.box.width * im.box.height > 0.9 * page.width * page.height) continue;` |
| 497 | graphicClusters | 30 | × type size/pitch | round | initial | `Math.min(c.box.width, 30 * m.bodySize),` |
| 527 | growOverLabels | 0.95, 4, 0.35 | count + × box/page + × type size/pitch | 2-digit | initial | `l.size < 0.95 * m.bodySize \\|\\| words(l.text) <= 4 \\|\\| l.box.width < 0.35 * b.width;` |
| 528 | growOverLabels | 1.05 | × box/page | round | initial | `if (!label \\|\\| l.box.width > 1.05 * b.width) return false;` |
| 529 | growOverLabels | 0.5 | × box/page | round | initial | `const vertical = xOverlap(l.box, b) > 0.5 * l.box.width && near(l.box, b, 0, reachY);` |
| 531 | growOverLabels | 0.8 | × type size/pitch | round | initial | `l.box.y < bottom(b) && bottom(l.box) > b.y && near(l.box, b, 0.8 * m.bodySize, 0);` |
| 603 | equations | 0.9, 0.5 | × box/page | round | review | `const narrow = box.width <= 0.9 * width \\|\\| (inset && right(box) <= f.right - 0.5 * B);` |
| 616 | equations | 0.5 | × type size/pitch | round | fix 3 | `l.box.y + l.box.height / 2 >= box.y - 0.5 * B &&` |
| 617 | equations | 0.5 | × type size/pitch | round | fix 3 | `l.box.y + l.box.height / 2 <= bottom(box) + 0.5 * B,` |
| 619 | equations | 0.1 | **absolute** | round | fix 3 | `if (numbered && (share >= 0.1 \\|\\| /[=<>≤≥∈]/.test(s.body.map((l) => l.text).join(" "))))` |
| 620 | equations | 0.5 | × type size/pitch | round | initial | `return inset \\|\\| box.x >= f.left + 0.5 * B;` |
| 622 | equations | 25 | count | round | initial | `inset && share > EQUATION_MATH_FRACTION && words(s.body.map((l) => l.text).join(" ")) <= 25` |
| 631 | equations | 2 | count | round | review | `const plainWords = (l: Line, least = 2) =>` |
| 643 | equations | 3, 2, 0.5 | **absolute** + count + share of a count | round | review | `return ws >= 3 && plain >= 2 && plain >= 0.5 * ws;` |
| 653 | equations | 0.2 | × box/page | round | review | `l.baseline > s.box.y + 0.2 * s.box.height &&` |
| 654 | equations | 0.2 | × box/page | round | speed | `l.baseline < bottom(s.box) - 0.2 * s.box.height &&` |
| 658 | equations | 0.75 | × type size/pitch | round | review | `const top = Math.max(o.baseline - 0.75 * o.size, l.baseline - 0.75 * l.size);` |
| 659 | equations | 0.2 | × type size/pitch | round | review | `const low = Math.min(o.baseline + 0.2 * o.size, l.baseline + 0.2 * l.size);` |
| 660 | equations | 0.5, 0.95 | × box/page + × type size/pitch | 2-digit | review | `return low - top >= 0.5 * 0.95 * Math.min(o.size, l.size);` |
| 663 | equations | 1.5 | × type size/pitch | round | review | `Math.max(o.box.x - right(l.box), l.box.x - right(o.box)) <= 1.5 * B;` |
| 682 | equations | 3 | count | round | review | `plainWords(l, 3) > 0 \\|\\|` |
| 683 | equations | 0.2, 3 | **absolute** + × type size/pitch | round | review | `row.some((o) => o.box.x >= right(l.box) - 0.2 * B && plainWords(o, 3) > 0) \\|\\|` |
| 685 | equations | 3, 2 | count | round | review | `return startsLeft && runsOn && row.reduce((n, o) => n + plainWords(o, 3), 0) >= 2;` |
| 709 | equations | 24 | count | round | initial | `s.chars <= 24 &&` |
| 710 | equations | 0.95, 0.5, 0.9 | count + × box/page + × type size/pitch | 2-digit | initial | `(s.box.height < 0.95 * B \\|\\| s.math / s.chars >= 0.5 \\|\\| s.pieces.every((p) => p.size < 0.9 * B));` |
| 717 | equations | 24 | count | round | review | `if (!s.number \\|\\| cand.includes(s) \\|\\| s.chars > 24) continue;` |
| 718 | equations | 3 | count | round | review | `if (s.body.some((p) => plainWords(p, 3) > 0)) continue;` |
| 720 | equations | 0.2 | × type size/pitch | round | review | `if (c.number \\|\\| c.box.y < bottom(s.box) - 0.2 * B \\|\\| c.box.y - bottom(s.box) > joinGap)` |
| 727 | equations | 1.5 | × type size/pitch | round | review | `return cy >= c.box.y && cy <= bottom(c.box) + 1.5 * B && xOverlap(l.box, c.box) > -B;` |
| 741 | equations | 12, 5 | count | round | X4 | `if (words(text) > 12 \\|\\| /\p{Ll}{5,}/u.test(text)) return false;` |
| 743 | equations | 0.9 | × box/page | round | X4 | `if (o.box.x < f.left + EQUATION_MIN_INSET_EM * B \\|\\| o.box.width > 0.9 * (f.right - f.left))` |
| 757 | equations | 25 | count | round | review | `if (words(o.body.map((l) => l.text).join(" ")) > 25) return false;` |
| 765 | equations | 0.3 | × box/page | round | review | `0.3 * Math.min(o.box.height, b.height),` |
| 768 | equations | 0.5, 0.9 | × box/page + × type size/pitch | round | review | `return o.box.x >= f.left + 0.5 * B && o.box.width <= 0.9 * (f.right - f.left);` |
| 789 | equations | 6 | count | round | review | `(o.chars <= 6 \\|\\|` |
| 790 | equations | 0.2 | × type size/pitch | round | review | `(gapV <= 0.2 * B &&` |
| 791 | equations | 6 | count | round | review | `words(o.body.map((l) => l.text).join(" ")) <= 6 &&` |
| 792 | equations | 3 | count | round | review | `o.pieces.every((p) => plainWords(p, 3) === 0))) &&` |
| 828 | equations | 2 | × box/page | round | initial | `if (p.box.height > RULE_MAX_THICK_PT * 2 && p.box.width > RULE_MAX_THICK_PT * 2) continue;` |
| 829 | equations | 0.3, 0.5 | × box/page | round | initial | `if (near(p.box, box, 0, 0.3 * B) && xOverlap(p.box, box) > 0.5 * p.box.width)` |
| 842 | equations | 0.3 | × type size/pitch | round | initial | `l.box.y + l.box.height / 2 >= box.y - 0.3 * B &&` |
| 843 | equations | 0.3 | × type size/pitch | round | initial | `l.box.y + l.box.height / 2 <= bottom(box) + 0.3 * B &&` |
| 858 | equations | 2 | count | round | X4 | `nonSpace(l.text) <= 2 &&` |
| 859 | equations | 2 | count | round | X4 | `!/\p{L}{2}/u.test(l.text) &&` |
| 860 | equations | 0.5 | × box/page | round | X4 | `Math.min(bottom(l.box), bottom(box)) - Math.max(l.box.y, box.y) >= 0.5 * l.box.height &&` |
| 862 | equations | 1.5 | × type size/pitch | round | X4 | `box.x - right(l.box) <= 1.5 * B;` |
| 865 | equations | 0.5 | × type size/pitch | round | X4 | `l.box.x >= box.x - 0.5 * B &&` |
| 866 | equations | 0.5 | × type size/pitch | round | X4 | `right(l.box) <= right(box) + 0.5 * B &&` |
| 868 | equations | 0.2 | × box/page | round | X4 | `l.box.y < bottom(box) - 0.2 * l.box.height;` |
| 878 | equations | 0.2 | × type size/pitch | round | review | `Math.abs(o.baseline - l.baseline) < 0.2 * B &&` |
| 879 | equations | 0.3 | × type size/pitch | round | review | `Math.abs(l.box.x - right(o.box)) < 0.3 * B,` |
| 894 | equations | 2, 1.5 | × box/page + × type size/pitch | round | initial | `if (!num && box.width < 2 * B && box.height < 1.5 * B) continue;` |
| 897 | equations | 0.8 | × box/page | round | review | `if (!num && box.height < B && body.every((l) => l.size < 0.8 * B)) continue;` |
| 903 | equations | 4 | × type size/pitch | round | X4 | `w.box.width < 4 * B &&` |
| 905 | equations | 0.5 | × type size/pitch | round | X4 | `w.box.y + w.box.height / 2 >= box.y - 0.5 * B &&` |
| 906 | equations | 0.5 | × type size/pitch | round | X4 | `w.box.y + w.box.height / 2 <= bottom(box) + 0.5 * B` |
| 948 | splitNumber | 0.1 | × box/page | round | X4 | `if (math < 0.1 * nonSpace(body.text) && !/[=<>≤≥∈∑∫]/u.test(body.text)) return [l];` |
| 949 | splitNumber | 25 | count | round | X4 | `if (words(body.text) > 25) return [l];` |
| 1021 | pullMarks | 0.5 | × box/page | round | X4 | `if (ov < 0.5 * Math.min(l.box.height, e.box.height)) continue;` |
| 1022 | pullMarks | 0.3 | × type size/pitch | round | X4 | `if (right(l.box) < e.box.x - 0.3 * B \\|\\| l.box.x >= e.box.x) continue;` |
| 1027 | pullMarks | 2, 0.5 | count + × box/page | round | X4 | `if (t.length > 2 \\|\\| r.x + r.width < e.box.x - 0.5 * B) break;` |
| 1103 | loneSign | 1.6 | × type size/pitch | round | review | `l.box.height > 1.6 * l.size &&` |
| 1104 | loneSign | 2 | count | round | speed | `nonSpace(l.text) <= 2 &&` |
| 1139 | proseInside | 1.6, 2 | count + × type size/pitch | round | speed | `const sign = l.box.height > 1.6 * l.size && nonSpace(l.text) <= 2;` |
| 1153 | proseInside | 0.5 | **absolute** | round | X4 | `if (w > 0.5 && h > 0.5) out.push({ x, y, width: w, height: h });` |
| 1165 | trimWhite | 16 | count | round | X4 | `(data[i + 3] as number) > 16 &&` |
| 1166 | trimWhite | 235 | count | round | X4 | `((data[i] as number) < 235 \\|\\| (data[i + 1] as number) < 235 \\|\\| (data[i + 2] as number) < 235);` |
| 1247 | cropBox | 2 | count | round | X4 | `if (!number && !other && nonSpace(l.text) <= 2) continue;` |
| 1268 | cropBox | 0.3 | × box/page | round | review | `const level = mine.some((o) => o !== l && Math.abs(o.baseline - l.baseline) < 0.3 * l.size);` |
| 1271 | cropBox | 0.2 | × box/page | round | review | `(b.y < bottom(f.box) - 0.2 * f.box.height && bottom(b) > f.box.y + 0.2 * f.box.height)` |
| 1274 | cropBox | 0.12 | × type size/pitch | 2-digit | X4 | `const pad = 0.12 * l.size;` |
| 1281 | cropBox | 0.05 | × box/page | round | X4 | `const inset = 0.05 * b.height;` |
| 1301 | splitMarks | 0.3 | × box/page | round | review | `if (l.runs.every((r) => Math.abs(r.baseline - l.baseline) < 0.3 * l.size)) return [l];` |
| 1330 | detectPageFloats | 0.5 | × box/page | round | initial | `if (cands.some((o) => near(o.box, c.box, 0) && xOverlap(o.box, c.box) > 0.5 * c.box.width)) {` |
| 1341 | detectPageFloats | 2, 0.4 | count + share of a count | round | initial | `if (prose.length >= 2 && prose.length >= 0.4 * inside.length) continue;` |
| 1345 | detectPageFloats | 60, 4 | count + × box/page | round | initial | `if (!cap && insideWords > 60 && insideWords > 4 * Math.max(1, c.paths.length + c.images))` |
| 1347 | detectPageFloats | 2 | **absolute** | round | initial | `if (!cap && (c.box.x < -2 \\|\\| right(c.box) > page.width + 2)) continue; // bleeds off the page` |
| 1353 | detectPageFloats | 10 | × type size/pitch | round | initial | `c.box.width < 10 * B &&` |
| 1354 | detectPageFloats | 6 | × type size/pitch | round | initial | `c.box.height < 6 * B` |
| 1424 | detectPageFloats | 3, 1.5 | × type size/pitch | round | initial | `(o) => o !== c && o.kind === "figure" && near(o.box, c.box, 3 * B, 1.5 * m.linePitch),` |
| 1468 | detectPageFloats | 0.7 | × box/page | round | initial | `fsAll.some((f) => f.width < 0.7 * union(fsAll).width && right(f) < box.x + box.width / 2) &&` |
| 1469 | detectPageFloats | 0.7 | × box/page | round | initial | `box.width > 0.7 * union(fsAll).width;` |
| 1490 | detectPageFloats | 0.5 | × box/page | round | check | `!inside.some((l) => l !== head && Math.abs(l.baseline - head.baseline) < 0.5 * B)` |
| 1513 | detectPageFloats | 0.8 | × box/page | round | review | `e.lines.filter((l) => l !== e.numberLine && l.size >= 0.8 * B).map((l) => l.baseline);` |
| 1520 | detectPageFloats | 0.8 | × type size/pitch | round | review | `l.size < 0.8 * B &&` |
| 1521 | detectPageFloats | 0.5 | × box/page | round | review | `l.box.y < Math.max(bottom(a.box), aBase + 0.5 * B) &&` |
| 1535 | detectPageFloats | 2 | × type size/pitch | round | initial | `if (e.box.width < 2 * m.bodySize) continue;` |
| 1615 | floatHints | 3 | count | round | fix 3 | `if (numeric.length >= 3) f.chart = true;` |
| 1643 | equationBreaks | 0.1 | × box/page | round | fix 3 | `if (x - main.box.x < 0.1 * main.box.width \\|\\| right(main.box) - x < 0.1 * main.box.width)` |
| 1657 | nearestCaption | 0.3 | × box/page | round | initial | `if (xOverlap(c.box, box) < 0.3 * Math.min(c.box.width, box.width)) continue;` |
| 1687 | cellTable | 0.3 | × box/page | round | initial | `.filter((r) => xOverlap(r.box, cap.box) > 0.3 * Math.min(r.box.width, cap.box.width));` |
| 1696 | cellTable | 1.6 | other | round | initial | `if (gap > (got.length ? 1.6 : CAPTION_MAX_GAP_LP) * m.linePitch) break;` |
| 1698 | cellTable | 6, 0.8 | count + × box/page | round | initial | `const short = r.lines.every((l) => words(l.text) <= 6) && r.box.width < 0.8 * cap.box.width;` |
| 1811 | outsideFloats | 2 | **absolute** | round | initial | `return images.filter((im) => !floats.some((f) => centreIn(im.box, padBox(f.box, 2))));` |
| 1821 | blockHoldsLine | 0.5 | **absolute** | round | initial | `Math.abs(l.box.y - line.box.y) < 0.5 &&` |
| 1822 | blockHoldsLine | 0.5 | **absolute** | round | initial | `Math.abs(l.box.x - line.box.x) < 0.5,` |
| 2023 | placeFloats | 0.5, 0.05 | **absolute** | round | initial | `width: share < 0.5 ? Math.max(0.05, share) : 1,` |

### s16-images.ts (6)

Tests importing it: s15-s19-books (real), s16-images (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 77 | filterImages | 0.01 | **absolute** | 2-digit | initial | `Math.max(0.01, Math.min(image.box.width, image.box.height));` |
| 150 | placeFigures | 14 | fallback default | round | initial | `const lp = input.linePitch ?? 14;` |
| 180 | placeFigures | 1.5 | × box/page | round | initial | `image.box.height <= 1.5 * l.box.height &&` |
| 221 | placeFigures | 0.5, 0.05 | **absolute** | round | initial | `width: imageOnly ? 1 : share < 0.5 ? Math.max(0.05, share) : 1,` |
| 270 | placeFigures | 0.5 | **absolute** | round | initial | `width: share < 0.5 ? share : 1,` |
| 339 | attachCaption | 0.5 | other | round | initial | `c.block.small \\|\\| (bodySize !== undefined && size !== undefined && size < bodySize - 0.5);` |

### s16-language.ts (1)

Tests importing it: s15-s19-books (real), s16-front-matter (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 75 | detectLanguage | 0.05 | share of a count | round | initial | `if (script === "han" && (counts.get("kana") ?? 0) > 0.05 * top) script = "kana";` |

### s16-references.ts (4)

Tests importing it: s16-references (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 41 | referenceRange | 9 | other | round | initial | `level = b.kind === "heading" ? b.level : 9;` |
| 67 | referenceRange | 2 | × box/page | round | initial | `if (n >= REFERENCE_MIN_ENTRIES * 2) return [i, j];` |
| 85 | continues | 0.4 | × type size/pitch | round | initial | `if (sameColumn && n0.box.x > p0.box.x + 0.4 * bodySize) return true;` |
| 86 | continues | 0.4 | × type size/pitch | round | initial | `if (sameColumn && Math.abs(n0.box.x - p0.box.x) <= 0.4 * bodySize && AUTHOR_START.test(text))` |
| 16 | ENTRY_MARKER | 1500–2099 | **absolute** | round | WP-H round (new) | `(?!(?:1[5-9]\|20)\d\d\.)` (a year is not an entry label; same range as s9 YEAR_MARKER) |

### s16-tables.ts (26)

Tests importing it: fix-round (synth), x4-round (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 82 | tableGrid | 4 | count | round | review | `if (atoms.length < 4) return undefined;` |
| 86 | tableGrid | 2 | other | round | guards | `p.y <= bottom(box) + 2 &&` |
| 87 | tableGrid | 2 | other | round | guards | `bottom(p) >= box.y - 2;` |
| 89 | tableGrid | 2 | **absolute** | round | review | `const horizontal = paths.filter((p) => p.height <= RULE_THICK && p.width >= 2);` |
| 90 | tableGrid | 2 | **absolute** | round | review | `const vertical = paths.filter((p) => p.width <= RULE_THICK && p.height >= 2);` |
| 99 | tableGrid | 0.6 | × box/page | round | review | `.filter((r) => r.cover >= 0.6 * box.width)` |
| 108 | tableGrid | 4 | count | round | review | `if (atoms.length < 4) return undefined;` |
| 117 | tableGrid | 2, 0.4 | count + × box/page | round | review | `.filter((r) => r.at > box.x + 2 && r.at < right(box) - 2 && r.cover >= 0.4 * box.height)` |
| 130 | tableGrid | 0.5 | × box/page | round | fix 3 | `.filter((r) => r.at > top + 1 && r.at < end - 1 && r.cover >= 0.5 * box.width)` |
| 137 | tableGrid | 0.5 | × box/page | round | review | `const body = atoms.filter((a) => a.run.baseline > firstBase + 0.5 * B);` |
| 138 | tableGrid | 4 | count | round | review | `seps = gapSeparators(body.length >= 4 ? body : atoms, box, B);` |
| 147 | tableGrid | 0.6 | × box/page | round | fix 3 | `const partial = horizontal.filter((p) => p.width < 0.6 * box.width);` |
| 152 | tableGrid | 1.2 | × type size/pitch | round | fix 3 | `p.y < a.run.baseline + 1.2 * a.run.size &&` |
| 153 | tableGrid | 0.5 | × box/page | round | fix 3 | `Math.min(right(p), right(a.box)) - Math.max(p.x, a.box.x) > 0.5 * a.box.width,` |
| 157 | tableGrid | 0.3 | × type size/pitch | round | review | `Math.abs(a.run.baseline - firstBaseline) <= 0.3 * a.run.size &&` |
| 186 | tableGrid | 0.3 | × type size/pitch | round | review | `const sameLine = prev && Math.abs(prev.run.baseline - a.run.baseline) <= 0.3 * a.run.size;` |
| 196 | tableGrid | 0.3 | × type size/pitch | round | guards | `Math.abs(o.run.baseline - a.run.baseline) > 0.3 * a.run.size` |
| 217 | tableGrid | 1.5 | × box/page | round | review | `if (b.run.baseline - a.run.baseline <= 1.5 * size) {` |
| 221 | tableGrid | 0.3 | × box/page | round | review | `const cut = stripe(atoms, bottom(a.box), b.box.y, 0.3 * size);` |
| 232 | tableGrid | 0.5 | × box/page | round | review | `if (!bases.length \\|\\| b - (bases.at(-1) as number) > 0.5 * B) bases.push(b);` |
| 298 | tableGrid | 0.6 | × box/page | round | fix 3 | `horizontal.some((p) => Math.abs(p.y - y) <= 1 && p.width >= 0.6 * box.width),` |
| 305 | tableGrid | 3 | **absolute** | round | fix 3 | `const head = headRows >= 1 && headRows <= 3 ? headRows : 1;` |
| 393 | stacked | 0.3 | × box/page | round | guards | `over > 0.3 * Math.min(a.box.width, b.box.width) &&` |
| 394 | stacked | 0.1 | × type size/pitch | round | guards | `Math.abs(a.run.baseline - b.run.baseline) > 0.1 * size &&` |
| 395 | stacked | 0.7 | × type size/pitch | round | guards | `Math.abs(a.run.baseline - b.run.baseline) < 0.7 * size` |
| 418 | cellLines | 0.2 | × type size/pitch | round | check | `const apart = r.x - (prev.x + prev.width) > 0.2 * r.size;` |

### s16-title.ts (8)

Tests importing it: fix-round (synth), x4-round (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 14 | usable | 3 | count | round | X4 | `!l.furniture && !l.dropcap && (l.text.match(/\p{L}/gu)?.length ?? 0) >= 3;` |
| 67 | titleRun | 0.5 | × box/page | round | X4 | `if (prev && Math.abs(l.baseline - prev.baseline) < 0.5 * size) continue;` |
| 70 | titleRun | 2 | × box/page | round | X4 | `if (prev && l.baseline - prev.baseline > 2 * size) break;` |
| 323 | blockAlign | 0.5 | × box/page | round | review | `if (spread(lefts) <= 0.5 * size) return "left";` |
| 324 | blockAlign | 0.5, 0.03 | × box/page + × type size/pitch | 2-digit | review | `if (spread(mids) <= Math.max(0.5 * size, 0.03 * Math.max(...lines.map((l) => l.box.width))))` |
| 334 | isByline | 2, 30 | count | round | X4 | `if (ws.length < 2 \\|\\| ws.length > 30) return false;` |
| 336 | isByline | 0.85 | share of a count | 2-digit | X4 | `return named >= 0.85 * ws.length;` |
| 366 | moveLicenceNotes | 3 | count | round | review | `if (LICENCE_CUES.filter((re) => re.test(text)).length < 3) continue;` |

### s18-assemble.ts (6)

Tests importing it: koreader-review (synth), s18-assemble (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 293 | splitLarge | 600 | other | round | initial | `const sizes = plan.blocks.map((b) => sizeOf([b]) - 600);` |
| 560 | assemble | 2 | **absolute** | round | initial | `if (navCount < 2 && bodyHref) {` |
| 569 | assemble | 2 | **absolute** | round | check | `if (navCount >= 2) {` |
| 658 | cleanLabel | 2, 4 | count + other | round | initial | `.replace(/(?:(?:\s*\.){2,}\\|\s*…+\\|\s{2,}\\|\t)\s*\d{1,4}\s*$/u, "")` |
| 659 | cleanLabel | 2 | count | round | initial | `.replace(/(?:\s*\.){2,}\s*$/, "")` |
| 671 | navFromHeadings | 3 | **absolute** | round | initial | `if (b.kind !== "heading" \\|\\| b.level > 3) continue;` |

### s18-links.ts (1)

Tests importing it: s18-assemble (synth), s18-links (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 186 | snapAnchor | 3 | other | round | check | `(s[b - 1] === "." && !/(?:^\\|[^\p{L}\p{N}])\p{L}{1,3}$/u.test(s.slice(a, b - 1))))` |

### s2-characters.ts (4)

Tests importing it: koreader-review (synth), language-round (synth), s2-additions (real), s2-characters (synth), s3-lines (synth), s5-furniture (real), s6-reading-order (real), x4-round (synth), test/corpus (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 143 | cleanPrebuiltLines | 2 | count | round | initial | `/(?<=^\\|\s\s)(?:\p{L}\p{M}* ){2,}\p{L}\p{M}*(?: ?[\p{Po}\p{Pe}\p{Pf}])?(?=\s\s\\|\s*$)/gu;` |
| 284 | cleanText | 2 | count | round | initial | `.replace(/ {2,}/g, " ");` |
| 417 | closeLetterSpacing | 3 | **absolute** | round | initial | `if (j - i >= 3) {` |
| 443 | closeSpacedNumerals | 2 | count | round | initial | `const m = /(?:^\\|\s)(\p{Lu}{2,})((?: [IVXLCDM])+ [IVXLCDM])\.?$/u.exec(text);` |

### s2-dropcaps.ts (1)

Tests importing it: s2-additions (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 78 | finishDropcaps | 0.1 | × type size/pitch | round | initial | `if (other.box.x < capRight - cap.size * 0.1 \\|\\| other.box.x > capRight + line.size) continue;` |

### s2-glyphs.ts (1)

Tests importing it: s2-additions (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 129 | componentChar | 4 | count | round | initial | `let m = /^uni((?:[0-9A-F]{4})+)$/.exec(part);` |

### s2-smallcaps.ts (1)

Tests importing it: language-round (synth), s2-additions (real), speed-round (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 128 | fullSizeNeighbour | 2 | × box/page | round | initial | `if (dist > 2 * other.size) continue;` |

### s3-lines.ts (18)

Tests importing it: language-round (synth), s2-additions (real), s3-lines (synth), s5-furniture (real), s6-reading-order (real), x4-round (synth), test/corpus (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 44 | buildLines | 0.5, 10 | **absolute** + fallback default | round | initial | `const pageSize = modeBy(runs, (r) => round(r.size, 0.5), charCount) ?? 10;` |
| 69 | buildLines | 0.5 | **absolute** | round | review | `const size = modeBy(leftovers, (r) => round(r.size, 0.5), charCount) ?? 0;` |
| 119 | clusterByBaseline | 0.05 | × type size/pitch | round | language | `const squeezed = dist < 0.05 * em && CJK_PUNCT_RUN.test(run.text.trim());` |
| 128 | clusterByBaseline | 0.05 | × type size/pitch | round | check | `Math.abs(run.baseline - r.baseline) < 0.05 * em &&` |
| 129 | clusterByBaseline | 0.5 | × box/page | round | check | `(run.x > r.x + 0.5 * r.width \\|\\|` |
| 130 | clusterByBaseline | 0.5 | × box/page | round | check | `r.x > run.x + 0.5 * run.width \\|\\|` |
| 136 | clusterByBaseline | 0.5 | × box/page | round | X4 | `(r) => horizontalOverlap(r, run) > 0.5 * Math.min(r.width, run.width) && !onward(r),` |
| 242 | makeLine | 0.5 | count | round | review | `let baseline = modeBy(runs, (r) => round(r.baseline, 0.5), charCount) ?? first.baseline;` |
| 243 | makeLine | 0.5 | **absolute** | round | review | `let onBaseline = runs.filter((r) => Math.abs(r.baseline - baseline) <= 0.5);` |
| 245 | makeLine | 0.25 | **absolute** | round | initial | `modeBy(onBaseline.length ? onBaseline : runs, (r) => round(r.size, 0.25), charCount) ??` |
| 256 | makeLine | 4, 0.5 | **absolute** + count | round | review | `if (top && refChars <= 4 && Math.abs(top.baseline - baseline) > 0.5) {` |
| 259 | makeLine | 0.5 | **absolute** | round | review | `onBaseline = runs.filter((r) => Math.abs(r.baseline - baseline) <= 0.5);` |
| 344 | overAccents | 0.1 | other | round | check | `if (next.x < run.x + run.width - 0.1 && next.x + next.width > run.x + 0.1) {` |
| 355 | overAccents | 0.1 | other | round | check | `if (!mark \\|\\| next.gapBefore !== "none" \\|\\| next.x >= run.x + run.width - 0.1) continue;` |
| 408 | attachDropcaps | 0.25 | × type size/pitch | round | initial | `l.box.x >= right - 0.25 * cap.size &&` |
| 420 | attachDropcaps | 1.2 | × type size/pitch | round | initial | `Math.abs(first.box.y - cap.y) <= Math.max(pitch, first.size * 1.2);` |
| 422 | attachDropcaps | 0.25 | × type size/pitch | round | initial | `first !== undefined && Math.abs(first.baseline - cap.baseline) <= 0.25 * first.size;` |
| 460 | isMostlyRtl | 2 | × box/page | round | initial | `return letters > 0 && rtl * 2 > letters;` |

### s4-book-triage.ts (3)

Tests importing it: language-round (synth), s15-s19-books (real), s4-book-triage (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 202 | brokenTextLayer | 1000 | × box/page | round | language | `(1000 * t.badMatras) / t.devanagari > BROKEN_MATRA_PER_1K` |
| 215 | brokenTextLayer | 1000 | × box/page | round | language | `if (letters >= BROKEN_MIN_CHARS && (1000 * zeroWidth) / letters > ZERO_WIDTH_LETTERS_PER_1K) {` |
| 275 | slideDeck | 1.1 | × box/page | round | round A | `if (!same \\|\\| first.width < 1.1 * first.height) return undefined;` |

### s5-furniture.ts (7)

Tests importing it: s5-furniture (real), s6-reading-order (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 169 | detectFurniture | 3 | count | round | X4 | `if (list.length >= 3) for (const line of list) tag(line, "artifact", "W-125");` |
| 352 | linePitch | 0.5 | × type size/pitch | round | initial | `if (step < 0.5 * Math.min(a.size, b.size)) continue;` |
| 410 | pageNumbers | 2 | count | round | initial | `const min = Math.min(PAGENUM_MIN_PAGES, Math.max(2, Math.ceil(PAGENUM_MIN_FRACTION * pageCount)));` |
| 463 | pageNumbers | 3 | count | round | WP-H round (new) | `/^\d{1,3}\.$/` (a section number "1." to "999." before words is not a folio, W-18) |
| 567 | normaliseWatermark | 3 | count | round | initial | `return (key.match(/\p{L}/gu)?.length ?? 0) >= 3 ? key : "";` |
| 618 | repeatedImages | 2 | count | round | initial | `const min = Math.max(2, REPEAT_IMAGE_MIN_FRACTION * pages.length);` |
| 640 | isOrnament | 10 | fallback default | round | initial | `const size = body.map((l) => l.size).sort((a, b) => a - b)[Math.floor(body.length / 2)] ?? 10;` |
| 641 | isOrnament | 6, 3 | × type size/pitch | round | initial | `const small = image.box.width <= 6 * size && image.box.height <= 3 * size;` |

### s6-reading-order.ts (9)

Tests importing it: round-a (real), s6-reading-order (real), s7-statistics (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 77 | orderPage | 2 | share of a count | round | initial | `const rtl = lines.filter((l) => l.dir === "rtl").length * 2 > lines.length;` |
| 141 | tableRow | 4, 0.4 | count + share of a count | round | round A | `return words.length >= 4 && figures >= 0.4 * words.length;` |
| 244 | columnGrid | 10 | fallback default | round | initial | `const tol = COLUMN_GRID_TOL_EM * (ems[Math.floor(ems.length / 2)] ?? 10);` |
| 302 | linePitch | 0.5 | × type size/pitch | round | initial | `if (step < 0.5 * Math.min(a.size, b.size)) continue;` |
| 515 | intrudes | 0.25, 4 | other + × type size/pitch | round | initial | `const tol = Math.min(0.25 * em, (g.right - g.left) / 4);` |
| 592 | regionsFor | 0.5, 1.3 | × box/page + × type size/pitch | round | round A | `if (pitch <= 0 \\|\\| step < 0.5 * pitch \\|\\| step > 1.3 * pitch) return false;` |
| 596 | regionsFor | 1.5 | × type size/pitch | round | round A | `return next.line.baseline - piece.line.baseline > 1.5 * pitch;` |
| 676 | violationShare | 0.5 | × type size/pitch | round | initial | `if (overlap > 0 && b.baseline < a.baseline - 0.5 * Math.min(a.size, b.size)) bad++;` |
| 689 | medianSize | 10 | fallback default | round | initial | `return sizes[Math.floor(sizes.length / 2)] ?? 10;` |

### s7-statistics.ts (7)

Tests importing it: s7-statistics (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 102 | bodyFont | 10 | fallback default | round | initial | `const size = argMax(sizes) ?? 10;` |
| 106 | bodyFont | 0.05 | **absolute** | round | initial | `if (Math.abs(runSize(run) - size) > 0.05) continue;` |
| 138 | pitches | 3 | × box/page | round | initial | `if (step <= 0 \\|\\| step > 3 * height) continue;` |
| 140 | pitches | 0.5 | count | round | initial | `if (Math.abs(a.size - B) < 0.5 && Math.abs(b.size - B) < 0.5) body.push(step);` |
| 145 | pitches | 1.2 | × type size/pitch | round | initial | `const fallback = 1.2 * B;` |
| 157 | pitches | 3 | count | round | initial | `(b) => b.peak > main.top && b.count >= Math.max(3, PARA_SPACE_MIN_FRACTION * main.count),` |
| 252 | indentOffset | 2 | × type size/pitch | round | initial | `if (reaches && b.baseline - a.baseline <= 2 * LP && b.box.x < a.box.x - SAME_LEFT_TOL) {` |

### s8-footnote-zones.ts (1)

Tests importing it: s10-block-types (real), s8-footnote-zones (real), s9-paragraphs (real).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 21 | startsWithNoteMarker | 3 | other | round | language | `if (first.script === "sup" && /^(\p{Nd}{1,3}\\|[*†‡§¶‖]+\\|[a-zA-Z])$/u.test(first.text.trim()))` |

### s9-paragraphs.ts (13)

Tests importing it: language-round (synth), round-a (real), s10-block-types (real), s9-paragraphs (real), x4-round (synth).

| Line | Function | Literals | Kind | Exact | Last changed | Code |
|---|---|---|---|---|---|---|
| 86 | regionFrame | 0.8 | × box/page | round | initial | `(region.column === 0 && region.box.width >= 0.8 * m.width);` |
| 192 | YEAR_MARKER | 1500–2099 | **absolute** | round | WP-H round (new) | `const YEAR_MARKER = /^[([]?(?:1[5-9]\|20)\d\d[.)\]]$/;` (a year is not a list marker, W-62) |
| 196 | listMarker | 6 | other | round | initial | `/^(\S{1,6}?)(\s+)(?=\S)/u.exec(text) ??` |
| 210 | listMarker | 2 | count | round | initial | `if (!family && /^(\(?[A-Za-z]\)\\|[A-Za-z]\.\\|[a-z]{2}\))$/.test(token)) family = "letter";` |
| 240 | contentsEntry | 3 | count | round | initial | `const m = /^(.*?)\s*(?:(?:\.\s?){3,}\\|…+)\s*([\divxlcdm]+)$/iu.exec(t);` |
| 249 | contentsEntry | 2 | × type size/pitch | round | initial | `Math.abs(last.x + last.width - frame.right) <= 2 * frame.edgeTol` |
| 308 | regionParagraphs | 2 | share of a count | round | language | `if (lines.filter((l) => l.dir === "rtl").length * 2 > lines.length) {` |
| 332 | wrapRights | 0.5 | × box/page | round | round A | `return overlap > 0.5 * l.box.height && lineRight(l) <= o.x + frame.edgeTol;` |
| 356 | wrapRights | 4 | × type size/pitch | round | round A | `if (j - k >= WRAP_RUN_MIN && r < frame.right - 4 * frame.edgeTol) {` |
| 413 | mirroredFrame | 0.5, 4 | × box/page + × type size/pitch | round | language | `if (d > 0.5 * B && d <= 4 * B)` |
| 493 | withRegionPitch | 0.05 | × type size/pitch | round | round A | `const body = (l: Line) => Math.abs(l.size - stats.bodySize) <= 0.05 * stats.bodySize;` |
| 595 | boundarySignal | 0.05 | × type size/pitch | round | X4 | `Math.abs(b.line.size - B) <= 0.05 * B` |
| 641 | hangingIndent | 0.95 | × type size/pitch | 2-digit | initial | `const small = a.line.size < 0.95 * frame.bodySize;` |
| 760 | isVerse | 4, 3, 0.6 | count + share of a count | round | initial | `if (seg.length >= 4 && flush >= Math.max(3, 0.6 * seg.length)) return false;` |

## Phase 2: margins and sensitivity

Measured on HEAD dc02407, 2026-11-21. Nothing in `src/` changed for this: the instrumented
build is generated into a copy of the package outside the repo, so the shipped code pays
nothing and needs no flag.

**Instrumentation.** A codemod (kept outside the repository) parses
every non-test file in `src/` and rewrites each threshold comparison (`<`, `<=`, `>`, `>=`)
where one side holds a named limit, a local alias of one (`const tol = BASELINE_TOL * size`),
or a numeric literal. The rewritten comparison gives the same boolean as before. When
`WPL_OUT=<file>` is set, it also records the measured value as r, the factor the limit would
have to be scaled by to flip this decision:

- r = other side ÷ limit side when the limit side is a product such as `K × B`;
- r = (other − X) ÷ T when the limit side is a sum `X ± T` and T holds the limit, as in
  `r < frame.right − 4 × edgeTol`.

ln r goes into a histogram with bins 0.02 wide. Each named limit's definition and each inline
literal is wrapped too: `WPL_SCALE=KEY=f` multiplies that value by f, and `KEY=@v` sets it to v.

The codemod found 785 comparison sites in 54 files, covering 221 named limits.

**No behaviour change.** With neither variable set, the instrumented build gave byte-identical
EPUBs to the pristine copy on the 25 quick-tier EPUBs (books, papers and langs). The quick
scoreboard on the pristine copy showed 0 worse. With `WPL_OUT` set, the 772 baseline EPUBs
matched apart from the run-to-run noise described below.

**Margins.** All 745 reading-labelled PDFs of the open dev set were converted with `WPL_OUT`,
two at a time, with the usual checks, and so were the 27 PDFs of the original
tuning corpus (8 books, 9 papers, 10 langs: the files the limits were set on, prefixed `t-`).
Each document weighs 1 in the margins, whatever its number of evaluations.

**Sensitivity.** The fixed sample is 201 reading PDFs, stratified by category. They are the
first in md5("wpl"+id) order within each category, in proportion to its size, with at least 2
per category. The 27 tuning PDFs are added to it. Each picked limit runs at ×0.75 and ×1.25,
or ±1 for counts up to 9: that is 108 runs. The machine is small, so the ±10 % steps ran only
where ±25 % showed a cliff:
- NOTE_MAX_SIZE_RATIO at ×0.9, ×1.1 and ×0.82;
- MAX_BROKEN_JOIN_FRACTION at ×0.9;
- REGION_PITCH_MIN_RATIO at ×1.1;
- the byline 0.85 at ×1.1.

After the first 4 runs, the 6 slowest tuning files were dropped from the sample (frankenstein,
poincare, four papers and a Hindi document), leaving 21.

A document is converted for a run only when the margins put one of its evaluations of that
limit inside the band. Its other documents cannot change, because no decision moves. As a
check, every run also converts up to 4 evaluated documents outside the band. A check document
moved in 3 of 114 runs:
- FLOAT_RENDER_SCALE, which is a render setting, so this was expected;
- NOTE_STEP_LP ×1.25;
- s16-floats.ts:1256 ×0.75.

So the shortcut holds, with a small leak.

When a band held more dev documents than the cap, the run used the first ones in sample order,
and the counts are scaled up to the whole band (marked *). The cap was 50 in the first 4 runs,
30 in the ±10 % runs and 15 in the rest. All tuning files in the band always ran. Outcomes are the dev-set
report's buckets: reads well, bad, gave up right, wrong give-up. A flip is a change
between reads well, bad and give-up. Findings are the no-key check counts. EPUBCheck is not
run.

**Run-to-run noise.** 4 of 772 documents gave a different EPUB between two identical baseline
runs, and so did a re-run of the same 4. In one of them (a scanned magazine, 3 runs) the
difference is one image, stored as a 25 KB PNG in some runs and an 8 KB JPEG in others. The likely
cause is the wall-clock limit `MISSING_OBJECT_WAIT_MS = 200` in extract/pdfjs.ts: an image
object that is not ready within 200 ms takes the other path, so the output depends on machine
load. These 4 files are left out of the sensitivity counts. 46 other documents, re-run as a noise check, were
identical. Commit a148431, which came after these runs, removed that limit.

### Verdict counts

Named limits by kind:

| kind | robust | fragile | overfit | dead | close | n/a | total |
|---|--:|--:|--:|--:|--:|--:|--:|
| absolute pt | 0 | 0 | 0 | 0 | 6 | 3 | 9 |
| count | 26 | 2 | 0 | 5 | 26 | 7 | 66 |
| degrees | 0 | 0 | 0 | 0 | 1 | 0 | 1 |
| relative | 55 | 5 | 0 | 13 | 46 | 6 | 125 |
| setting | 4 | 0 | 0 | 2 | 5 | 6 | 17 |
| **all** | **85** | **7** | **0** | **20** | **84** | **22** | **218** |

Named limits by history (value changes known from git or from the notes):

| history | robust | fragile | overfit | dead | close | n/a | total |
|---|--:|--:|--:|--:|--:|--:|--:|
| changed, doc-tied | 2 | 0 | 0 | 0 | 0 | 0 | 2 |
| changed | 3 | 1 | 0 | 0 | 0 | 2 | 6 |
| doc-tied | 6 | 1 | 0 | 2 | 0 | 0 | 9 |
| neither | 74 | 5 | 0 | 18 | 84 | 20 | 201 |
| **all** | **85** | **7** | **0** | **20** | **84** | **22** | **218** |

Inline literals in comparisons by kind (auto-classified; 69 literals left out as not limits: hex codes, epsilons, encoder internals, loop bounds, midpoints):

| kind | robust | fragile | overfit | dead | close | n/a | total |
|---|--:|--:|--:|--:|--:|--:|--:|
| absolute pt | 15 | 0 | 0 | 2 | 16 | 0 | 33 |
| count | 25 | 0 | 0 | 4 | 50 | 0 | 79 |
| not in the phase-1 list | 30 | 0 | 1 | 22 | 33 | 0 | 86 |
| other | 8 | 0 | 0 | 0 | 3 | 0 | 11 |
| relative | 90 | 1 | 0 | 3 | 58 | 0 | 152 |
| **all** | **168** | **1** | **1** | **31** | **160** | **0** | **361** |

### What the measurements say

- **Many limits are close; few of them matter.** Limits sit inside dense clusters of measured
  values: 97 named limits (and 217 inline literals) have more than their share of documents
  within ±10 %. Most of these clusters are artefacts of the measurement:
  - counts, where every document scores exactly on the limit;
  - shares bounded at 1, such as MIN_RETENTION, where 98 % of documents measure 0.97–1.07;
  - comparisons that are only a fallback for another one.

  In the sensitivity runs, the 30 most crowded literals and limits were scaled by ±25 % (±1 for
  counts). 4 of them turned out not to be limits (a pixel or box centre, a heading level). Of the
  other 26, only 7 changed any outcome on the sample. 5 changed no EPUB at all, although the
  decision itself moved on 100 to 200 documents each. Those 5 decide nothing: another rule makes
  the same call. The verdict "close" in the counts means a limit was crowded in the margins
  and was not run.
- **Overfitting to the 27-file tuning corpus is rare.** Only one limit has the pure pattern
  (dev set flat, a tuning file flips). Across all runs, tuning files changed at about the rate of
  dev files with the same margins (the enrichment is near 1). The exceptions are MIN_CHAPTERS
  and the equivalent markChapters comparison (4×), and four single-file cases (one change each).
- **The real fragility is in the give-up gates.** Outcome flips cluster on the gates and on a
  handful of documents that sit on a gate. Two journal papers flip from bad
  to wrong give-up under five different limits, because they sit just under
  MAX_BROKEN_JOIN_FRACTION. A small nudge anywhere in the pipeline tips them over.

Verdicts: *robust* means no outcome flip at ±25 % (±1 for counts), or in a gap by the margins.
*fragile* means an outcome flip at ±10 % or ±1, or about 2 or more flips (scaled to the band) at
±25 %. *overfit* means a tuning file goes from reads well to worse while the dev set stays flat.
*dead* means never evaluated, always the same answer, or (when run) no EPUB change although the
decision moved on 10 or more documents. *close* means crowded in the margins (more than its share
of documents within ±10 %) but not run. *n/a* means used only in arithmetic or as a setting, so
this method cannot measure it.

### Worst 15

| # | Limit | Verdict | Evidence (dev sample unless marked; T = tuning file) | Proposed fix |
|--:|---|---|---|---|
| 1 | MAX_BROKEN_JOIN_FRACTION 0.1 (W-84 give-up; raised from 0.05 "to pass papers") | fragile, one-sided cliff | ×0.9: 4 flips. ×0.75: 9 flips (8 bad and 1 reads well → give-up; 7 of the 9 are wrong give-ups). ×1.25: 0 changes. The value sits just above a cluster of bad conversions, and lowering it turns them into wrong give-ups, not right ones. | Do not tune the number. Measure the gate per column flow (broken joins ÷ joins inside one flow), so that interleaved columns stop pushing up the share it was raised to absorb. A check on unseen files at 0.075 agrees: no gain (below). |
| 2 | NOTE_MAX_SIZE_RATIO 0.92 (exact-looking) | fragile, cliff 10 % above | ×1.1: 3 dev and 2 T (two papers) go from reads well to bad (nav-on-heading +60). ×1.25: worse again. ×0.9: 11 changes, 0 flips. ×0.82: 1 flip (bad → wrong give-up, a gate-edge document). 74 % of evaluations lie within ±10 %. | Derive it from the document's size histogram: the midpoint between the note-size cluster and B, capped below 1. Failing that, use 0.85 from the flat side. Unseen-file check below. |
| 3 | SMALL_TEXT_RATIO 0.9 | fragile both ways | ×0.75: 21 changes, 1 flip. ×1.25: 32 changes, 1 flip (wrong give-up → bad). 68 % of evaluations lie within 10 % above. | Merge with #2: both cut "smaller than body" type, at 0.9 and 0.92. Use one threshold derived from the size histogram. |
| 4 | REGION_PITCH_MIN_RATIO 1.05 (round A, web prints) | fragile, cliff above | 92 % of evaluations sit 0–10 % below. ×1.1: a Russian encyclopedia web print goes from reads well to wrong give-up (W-84). ×1.25: a French document as well. ×0.75: 6 changes, 0 flips. | Replace the fixed 5 % with the region's own pitch noise (for example 1 + 2σ of its line steps ÷ LP). |
| 5 | s14-headings.ts:105 `[...x].length <= 2` (unspace letter-spaced runs) | **overfit** | At 1: T t-hume goes from reads well to bad (nav-on-heading), dev 1 change, 0 flips. At 3: 2 dev changes, 0 flips. Only t-hume needs the value. | Count grapheme clusters, not code points, and give the rule a test outside t-hume. 3 is equally flat on dev. |
| 6 | s16-floats.ts:897 `l.size < 0.8 × B` (W-92 equations) | fragile | ×0.75: one maths paper goes from reads well to bad (bleed). ×1.25: another goes from bad to reads well, bleed −6. It is a monotone slope, not an optimum. | Base it on the math-font share or the size histogram (script size) rather than 0.8 B. |
| 7 | s16-floats.ts:894 `box.width < 2 × B` (W-92) | robust, but not at the optimum | ×1.25: 7 changes and 1 flip, bad → reads well. ×0.75: 0 changes. The value sits on the wrong side of a flat region. | Same detector as #6. Re-derive it there, checked on unseen files first. |
| 8 | W-92 literals s16-floats.ts:711 0.35, :720 0.2, :903 4 | dead (in practice) | ±25 %: 0 EPUB changes, with 31–36 documents in the 0.35 band and none in the others. Each was "changed in" a W-92 note for one formula. | Remove them, or fold them into one equation-join rule with a test. |
| 9 | s16-floats.ts:1166 `< 235` (ink, grey level 0–255) | robust, absolute | ±25 %: the same 19 documents' crops change either way, 0 flips. It is an absolute paper-white assumption. | Derive it from the page background, for example the 95th-percentile grey − 20. |
| 10 | REGION_PITCH_MIN_STEPS 3 (round A, web prints) | dead | At 2 and at 4 the decision moves on 83 documents and no EPUB changes. | Remove it; REGION_PITCH_MIN_RATIO makes the call. |
| 11 | Redundant comparisons: s16-floats.ts:603 `right(box) <= f.right − 0.5 B` (display inset); s10-block-types.ts:242 `pageIndex < 2/3 × pageCount` (index page); s10-block-types.ts:270 `lines.length <= 2` (contents title); s1-page-triage.ts:228 `word.length >= 3`; extract/pdfjs.ts:698 `chars.length >= 2` | dead | ±25 % or ±1 moves the decision on 100–200 documents each, and no EPUB changes. | Remove each, or merge it with the check that actually decides. Keep any that guard degenerate input, with a comment saying so. |
| 12 | MISSING_OBJECT_WAIT_MS 200 (extract/pdfjs.ts; a wall-clock limit) | n/a, but it makes output nondeterministic | The likely cause of the run-to-run noise (above): 4 of 772 EPUBs differ between identical runs. In a scanned magazine one image comes out as PNG or as JPEG depending on load. | Already done after this audit: a148431 ("pictures no longer depend on machine load") removed the constant. Rerun the 4 noisy documents to confirm. |
| 13 | VERSE_MIN_LINES 2; GRID_SOLO_CROSS 0.3 (test pins one paper) | fragile (mild) | VERSE at 3: 20 changes, 1 flip. GRID ×0.75: 1 flip, 2 changes each way in a 23-document band. Both flips are gate-edge documents (see #1). | Keep both. Neither is held by its pin. |
| 14 | MIN_CHAPTERS 3 (markChapters) | watch | At 2: T dickinson and a Chinese tuning document change, while dev has about 5 changes and 0 flips (4× tuning enrichment). | Keep it. Add a dev-set case to the test. |
| 15 | Dead named constants: TAG_MIN_COVERAGE, TAG_LINE_PARA_MAX, FRONT_MATTER_SPLIT_KB, LAYOUT_FAIL_MAX_FRACTION, MAX_REGIONS_PER_PAGE (unused); LAST_LINE_ROOM_EM, ORDER_VIOLATION_MAX (never reached on 745 PDFs); SLIDE_MIN_TEXT_SIZE, SLIDE_MIN_TITLED (one-sided on reading material) | dead | No comparison, or no evaluation, or always the same answer. | Remove the unused five, or implement the W-15/W-78/W-93 text that describes them. Check the never-reached two against their rule. The SLIDE pair only acts on slides, so judge it on the slide set, not here. |

Duplicates to merge: GUTTER_MIN_EM and COLUMN_MIN_GUTTER_EM, both 1.5. The margins put 722 documents
within ±10 %, but ±25 % changed 3–4 EPUBs and flipped none, so merging them is safe. The other
phase-1 duplicates (RULE_THICK and RULE_MAX_THICK_PT; NAV_MAX_DEPTH and MAX_HEADING_LEVELS) were not
crowded.

### One-file patches

Rules whose limits were set for one document, and what the measurements say about each:

- **Pure one-file patch:** s14-headings `unspace` (≤ 2 characters, t-hume).
- **Doc-tied, but in a gap or harmless:**
  - W-126 byline, s16-title.ts:334–336 (one maths paper). At ×1.25 the 0.85 changed 21 EPUBs, 7 of
    them tuning files, and flipped none.
  - W-44, s14-headings.ts:413 and s10-block-types.ts:746. 0–2 documents in the band, no change.
  - LOCAL_BOOK_MARGIN_LINES (alice): at 1 or 3, 0–1 changes.
  - VERSE_INDENT_STEP_EM (alice, dickinson): 1–2 changes.
  - COLUMN_GRID_ENOUGH_PAGES (one long paper): no change at 5 or 7.
  - OUTLINE_NUMBERED_MATCH, VISIBLE_TEXT_MIN_FRACTION, BROKEN_MATRA_PER_1K, VERTICAL_CHAIN_MIN:
    nothing near them in the sample.
- **Doc-tied and on a cliff:** REGION_PITCH_MIN_RATIO (#4), REGION_PITCH_MIN_STEPS (#10, dead),
  WRAP_RUN_MIN (robust: ±1 gives 2–3 changes and 0 flips), and the W-92 equation literals (#6–#8).
  MAX_BROKEN_JOIN_FRACTION (#1) was raised to pass one class of paper.

### Check on unseen files

The instrumented build was run twice on a set of unseen test files (821 files, two at a time),
and only the aggregates were read.
- **Base:** no `WPL_SCALE`, which is HEAD's behaviour.
- **Variant:** the two value changes the dev runs pointed to, NOTE_MAX_SIZE_RATIO 0.92 → 0.85 (the
  flat side) and MAX_BROKEN_JOIN_FRACTION 0.1 → 0.075 (below the cliff).

The scratch tree lacked the text-density tool, so the report's text-density probe failed on
files it had no density for, and their give-ups counted as "gave up right". That was fixed and
both runs were re-aggregated without converting again. The dev buckets above are re-scored the same way.

| group | files | reads well: base → variant | gave up right: base → variant | bad: base → variant | wrong give-up: base → variant | right outcome |
|---|--:|---|---|---|---|---|
| all reading | 747 | 542 → 537 | 49 → 54 | 109 → 102 | 43 → 50 | 79.1 → 79.1 % |
| PDF reading | 368 | 186 → 181 | 42 → 47 | 106 → 99 | 34 → 41 | 62.0 → 62.0 % |
| pdf: book-scanned | 24 | 2 → 2 | 22 → 22 | 0 → 0 | 0 → 0 | 100.0 → 100.0 % |
| pdf: book-typeset | 52 | 47 → 47 | 0 → 0 | 5 → 5 | 0 → 0 | 90.4 → 90.4 % |
| pdf: edge | 7 | 3 → 3 | 0 → 0 | 2 → 2 | 2 → 2 | 42.9 → 42.9 % |
| pdf: large | 1 | 1 → 1 | 0 → 0 | 0 → 0 | 0 → 0 | 100.0 → 100.0 % |
| pdf: magazine | 9 | 0 → 0 | 0 → 0 | 3 → 3 | 6 → 6 | 0.0 → 0.0 % |
| pdf: manual | 16 | 6 → 6 | 4 → 4 | 3 → 3 | 3 → 3 | 62.5 → 62.5 % |
| pdf: paper | 147 | 57 → 53 | 1 → 5 | 68 → 62 | 21 → 27 | 39.5 → 39.5 % |
| pdf: paper-scanned | 4 | 3 → 3 | 1 → 1 | 0 → 0 | 0 → 0 | 100.0 → 100.0 % |
| pdf: report | 61 | 32 → 31 | 14 → 15 | 14 → 13 | 1 → 2 | 75.4 → 75.4 % |
| pdf: resaved | 10 | 6 → 6 | 0 → 0 | 4 → 4 | 0 → 0 | 60.0 → 60.0 % |
| pdf: thesis | 8 | 4 → 4 | 0 → 0 | 4 → 4 | 0 → 0 | 50.0 → 50.0 % |
| pdf: web-print | 29 | 25 → 25 | 0 → 0 | 3 → 3 | 1 → 1 | 86.2 → 86.2 % |

Failure classes (files per class over reading material, base → variant; only classes that moved):

- nav-on-heading: … lands on <p> …, not a heading: 41 → 40
- bleed: equation (mask leaves # pt²): 27 → 25
- wrong give-up (pdf): quality-joins W-84: 20 → 27
- key (jats): heading recall under 0.5: 18 → 16
- key (jats): word precision under 0.8: 8 → 7
- nav-on-heading: … lands on <ol> …, not a heading: 3 → 1

Minor findings in all: 586 → 566.

**Reading.** Right outcomes on PDF reading material stay at 62.0 %. Lowering the W-84 gate trades 7
bad EPUBs for 7 more wrong give-ups (quality-joins 20 → 27) and costs 5 reads-well files. The note
change cannot be told apart in a combined run; its classes moved by 1–2 files. Neither value change
is worth making. The fixes proposed above (derive the gate per flow, derive the small-type
threshold from the size histogram) are the ones to try, each with its own run on unseen files.

### Sensitivity runs

Tuning files are named as follows: the open books by name (alice, dickinson, frankenstein, hume, poincare, pp-two-column, arxiv-bambidrop), the tuning papers named here as paper A–H, and the non-English tuning files by language.

Per run: dev outcome flips (reads well / bad / give-up; * = scaled up from a capped band) / dev EPUBs changed (also scaled to the band) · t tuning-corpus flips / tuning EPUBs changed. Counts limits (±1 step) list −1 then +1. Docs known to vary between identical runs are left out. MIN_RETENTION at ×1.25 (a share above 1) is left out as meaningless; NOTE_MAX_SIZE_RATIO also ran at ×0.82 (27 changes, 1 flip, bad → wrong give-up).

| limit | value | picked as | evaluated docs | ±10 % band docs | −25 % | −10 % | +10 % | +25 % | verdict | tuning files that move |
|---|---|---|--:|--:|---|---|---|---|---|---|
| MIN_RETENTION | 0.97 | fragile | 612 | 605 | 1 / 1 · t 0/0 |  |  |  | **robust** |  |
| REGION_PITCH_MIN_RATIO | 1.05 | fragile+tied | 569 | 551 | 0 / 12 · t 0/1 |  | 1 / 3 · t 0/0 | 2 / 7 · t 0/0 | **fragile** | frankenstein |
| NOTE_MAX_SIZE_RATIO | 0.92 | fragile | 611 | 609 | 2* / 52 · t 0/12 | 0 / 27 · t 0/2 | 16* / 114 · t 2/10 | 13* / 111 · t 3/14 | **fragile** | hume, poincare, pp-two-column, paper A, paper C, paper E, … |
| stages/s16-floats.ts:603:0.5 | 0.5 | fragile | 455 | 436 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **dead** |  |
| stages/s9-paragraphs.ts:641:0.95 | 0.95 | fragile | 378 | 361 | 0 / 5 · t 0/2 |  |  | 0 / 10 · t 0/1 | **robust** | paper A, paper F, alice |
| stages/s16-floats.ts:527:0.95 | 0.95 | fragile | 402 | 396 | 0 / 46 · t 0/1 |  |  | 0 / 34 · t 0/1 | **robust** | paper F |
| FURNITURE_SCAN_LINES | 2 | fragile | 626 | 625 | −1: 11* / 32 · t 0/1 |  |  | +1: 0 / 0 · t 0/0 | **fragile** | paper C |
| ORPHAN_LINES | 5 | fragile | 611 | 561 | −1: 0 / 13 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **robust** |  |
| stages/s16-floats.ts:603:0.9 | 0.9 | fragile | 625 | 621 | 0 / 0 · t 0/1 |  |  | 0 / 11 · t 0/1 | **robust** | paper A, arxiv-bambidrop |
| stages/s14-headings.ts:898:2 | 2 | fragile | 271 | 271 | 0 / 5 · t 0/2 |  |  | 0 / 5 · t 0/2 | **not a limit (centre or level)** | dickinson, a Chinese file |
| stages/s16-floats.ts:1166:235 | 235 | fragile | 143 | 143 | 0 / 32 · t 0/6 |  |  | 0 / 32 · t 0/6 | **robust** | arxiv-bambidrop, paper A, paper B, paper C, paper D, paper F |
| EQUATION_MIN_INSET_EM | 1.5 | fragile | 625 | 585 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/1 | **robust** | paper F |
| stages/s1-page-triage.ts:228:3 | 3 | fragile | 738 | 731 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **dead** |  |
| stages/s16-floats.ts:597:2 | 2 | fragile | 625 | 622 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **not a limit (centre or level)** |  |
| VERSE_MIN_LINES | 2 | fragile | 608 | 604 | −1: 0 / 0 · t 0/0 |  |  | +1: 11* / 130 · t 0/8 | **fragile** | alice, dickinson, pp-two-column, paper B, paper C, a Hindi file, … |
| stages/s9-paragraphs.ts:833:2 | 2 | fragile | 608 | 594 | −1: 0 / 22 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **robust** |  |
| stages/s10-block-types.ts:270:2 | 2 | fragile | 611 | 602 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **dead** |  |
| MIN_CHAPTERS | 3 | fragile | 310 | 271 | −1: 0 / 5 · t 0/2 |  |  | +1: 0 / 0 · t 0/0 | **robust** | dickinson, a Chinese file |
| FLOAT_RENDER_SCALE | 3 | fragile | 214 | 169 | 0 / 42 · t 0/6 |  |  | 0 / 43 · t 0/6 | **robust** | arxiv-bambidrop, paper A, paper B, paper C, paper D, paper F |
| stages/s16-floats.ts:1206:0.5 | 0.5 | fragile | 154 | 149 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **not a limit (centre or level)** |  |
| stages/s10-block-types.ts:910:2 | 2 | fragile | 608 | 598 | −1: 0 / 54 · t 0/2 |  |  | +1: 0 / 11 · t 0/1 | **robust** | paper F, a Chinese file, alice |
| stages/s8-footnote-zones.ts:56:2 | 2 | fragile | 611 | 279 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 32 · t 0/2 | **robust** | paper A, paper F |
| stages/s16-floats.ts:1256:2 | 2 | fragile | 290 | 191 | 0 / 4 · t 0/0 |  |  | 0 / 0 · t 0/0 | **robust** |  |
| stages/s9-paragraphs.ts:760:3 | 3 | fragile | 590 | 440 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 26 · t 0/0 | **robust** |  |
| extract/pdfjs.ts:698:2 | 2 | fragile | 734 | 693 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **dead** |  |
| SMALL_TEXT_RATIO | 0.9 | fragile | 611 | 482 | 9* / 117 · t 0/8 |  |  | 11* / 163 · t 0/17 | **fragile** | alice, dickinson, paper B, paper C, paper D, paper F, … |
| stages/s16-floats.ts:710:0.95 | 0.95 | fragile | 137 | 115 | 0 / 3 · t 0/1 |  |  | 0 / 10 · t 0/1 | **robust** | paper F, paper C |
| stages/s14-headings.ts:105:2 | 2 | fragile | 583 | 531 | −1: 0 / 0 · t 1/1 |  |  | +1: 0 / 10 · t 0/1 | **overfit** | hume, alice |
| stages/s16-floats.ts:135:2 | 2 | fragile | 553 | 542 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **not a limit (centre or level)** |  |
| stages/s10-block-types.ts:242:2 | 2 | fragile | 612 | 524 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **dead** |  |
| COLUMN_GRID_ENOUGH_PAGES | 6 | tied/changed | 122 | 0 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **robust** |  |
| LOCAL_BOOK_MARGIN_LINES | 2 | tied/changed | 0 | 0 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 0 · t 0/1 | **robust** | paper F |
| VERSE_INDENT_STEP_EM | 1.5 | tied/changed | 0 | 0 | 0 / 13 · t 0/0 |  |  | 0 / 27 · t 0/0 | **robust** |  |
| SLIDE_MIN_TEXT_SIZE | 0.028 | tied/changed | 2 | 0 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **dead** |  |
| VERTICAL_CHAIN_MIN | 4 | tied/changed | 745 | 2 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **robust** |  |
| BROKEN_MATRA_PER_1K | 3 | tied/changed | 10 | 0 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **robust** |  |
| VISIBLE_TEXT_MIN_FRACTION | 0.5 | tied/changed | 745 | 0 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **robust** |  |
| OUTLINE_NUMBERED_MATCH | 0.5 | tied/changed | 15 | 3 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **robust** |  |
| GRID_SOLO_CROSS | 0.3 | tied/changed | 171 | 56 | 2* / 3 · t 0/0 |  |  | 0 / 3 · t 0/0 | **fragile** |  |
| REGION_PITCH_MIN_STEPS | 3 | tied/changed | 611 | 210 | −1: 0 / 0 · t 0/0 |  |  | +1: 0 / 0 · t 0/0 | **dead** |  |
| WRAP_RUN_MIN | 4 | tied/changed | 607 | 468 | −1: 0 / 10 · t 0/1 |  |  | +1: 0 / 17 · t 0/1 | **robust** | paper F, paper H |
| MAX_BROKEN_JOIN_FRACTION | 0.1 | tied/changed | 601 | 13 | 9 / 9 · t 0/0 | 4 / 4 · t 0/0 |  | 0 / 0 · t 0/0 | **fragile** |  |
| BASELINE_TOL_ACROSS_GAP | 0.25 | tied/changed | 744 | 450 | 0 / 19 · t 0/3 |  |  | 0 / 45 · t 1/3 | **robust** | arxiv-bambidrop, paper B, paper C, paper D |
| GUTTER_MIN_EM | 1.5 | tied/changed | 744 | 722 | 0 / 27 · t 0/1 |  |  | 0 / 26 · t 0/2 | **robust** | paper C, paper F |
| NOTE_STEP_LP | 1.35 | tied/changed | 384 | 170 | 0 / 27 · t 0/0 |  |  | 0 / 25 · t 0/4 | **robust** | hume, paper A, paper F, paper H |
| stages/s16-title.ts:336:0.85 | 0.85 | tied/changed | 253 | 61 | 0 / 9 · t 0/0 |  | 0 / 4 · t 0/0 | 0 / 51 · t 0/7 | **robust** | arxiv-bambidrop, paper A, paper B, paper C, paper D, paper F, … |
| stages/s16-title.ts:334:30 | 30 | tied/changed | 256 | 12 | 0 / 1 · t 0/0 |  |  | 0 / 0 · t 0/0 | **robust** |  |
| stages/s14-headings.ts:413:2 | 2 | tied/changed | 14 | 0 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **robust** |  |
| stages/s10-block-types.ts:746:2 | 2 | tied/changed | 69 | 1 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **robust** |  |
| stages/s16-floats.ts:720:0.2 | 0.2 | tied/changed | 23 | 0 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **robust** |  |
| stages/s16-floats.ts:711:0.35 | 0.35 | tied/changed | 172 | 107 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **dead** |  |
| stages/s16-floats.ts:894:2 | 2 | tied/changed | 159 | 26 | 0 / 0 · t 0/0 |  |  | 1 / 6 · t 0/1 | **robust** | paper F |
| stages/s16-floats.ts:897:0.8 | 0.8 | tied/changed | 89 | 19 | 1 / 7 · t 0/0 |  |  | 1 / 9 · t 0/1 | **fragile** | paper F |
| stages/s16-floats.ts:903:4 | 4 | tied/changed | 0 | 0 | 0 / 0 · t 0/0 |  |  | 0 / 0 · t 0/0 | **dead** |  |

### Margins, every named limit

docs = dev reading PDFs where the limit was evaluated; ±10 % = documents with an evaluation within ±10 % of the limit; D = density at the limit over density around it (under 0.35: a gap; 1 or more: a cluster; 99 = nothing around it, the values sit on the limit, typical of counts); shape = share of evaluations per 0.1 of ln(value/limit) from −0.5 to +0.5 (the limit is between the 5th and 6th figure). Verdict: from the sensitivity runs where there was one, else from the margins.

| limit | kind | docs | ±10 % | D | shape (−0.5…+0.5) | margins | verdict |
|---|---|--:|--:|--:|---|---|---|
| ATTACH_REACH_EM | relative | 676 | 607 | 1.45 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| BACKGROUND_AREA | relative | 399 | 6 | 0.24 | 0 1 1 0 0 0 2 0 0 0 | robust | robust |
| BASELINE_TOL | relative | 744 | 713 | 2.37 | 0 0 0 0 4 1 0 1 5 7 | fragile | close |
| BASELINE_TOL_ACROSS_GAP | relative | 744 | 450 | 0.26 | 0 0 0 0 0 0 0 0 2 3 | robust | robust (s) |
| BLOCKQUOTE_MIN_EM | relative | 608 | 284 | 1.63 | 5 1 4 1 2 2 1 1 1 1 | fragile | close |
| BODYMATTER_MAX_FRACTION | relative | 562 | 74 | 1.53 | 1 1 1 1 1 1 0 0 0 0 | fragile | close |
| BODY_EDGE_MIN_ROWS | count | 626 | 107 | 2.01 | 0 0 0 0 0 1 0 0 0 0 | fragile | close |
| BODY_EDGE_TOL | absolute pt | 0 | 0 | 0 |  | not in a comparison | n/a |
| BODY_GAP_MIN_FRACTION | relative | 612 | 38 | 1.4 | 1 1 1 2 2 1 2 1 1 1 | fragile | close |
| BROKEN_MATRA_PER_1K | relative | 10 | 0 | 0 | 0 0 0 0 0 0 0 10 0 0 | robust | robust (s) |
| BROKEN_MIN_CHARS | count | 638 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | robust | robust |
| BULLET_MAX_CHARS | count | 609 | 593 | 2.82 | 20 0 0 17 0 15 0 0 0 0 | one-sided (never true) | dead |
| CAPTION_MAX_GAP_LP | relative | 447 | 207 | 0.85 | 2 1 1 2 1 1 1 1 1 1 | fragile | close |
| CENTER_TOL | relative | 608 | 395 | 0.75 | 0 1 1 1 0 0 1 0 1 1 | moderate | robust |
| COLUMN_CROSS_FACTOR | relative | 610 | 559 | 5.54 | 0 0 0 0 0 2 0 0 0 1 | fragile | close |
| COLUMN_GAP_EM | relative | 181 | 43 | 0.95 | 0 0 0 0 0 0 0 0 1 0 | fragile | close |
| COLUMN_GRID_ENOUGH_PAGES | count | 122 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | robust | robust (s) |
| COLUMN_GRID_MIN_FRACTION | relative | 272 | 28 | 11.61 | 1 0 0 0 0 8 0 2 0 4 | fragile | close |
| COLUMN_GRID_MIN_PAGES | count | 272 | 28 | 11.61 | 1 0 0 0 0 8 0 2 0 4 | fragile | close |
| COLUMN_GRID_TOL_EM | relative | 226 | 16 | 1.55 | 0 0 1 0 1 1 1 1 0 0 | fragile | close |
| COLUMN_MIN_CHARS_PER_ROW | count | 394 | 69 | 0.79 | 1 1 2 2 1 2 2 3 4 5 | moderate | robust |
| COLUMN_MIN_GUTTER_EM | relative | 440 | 144 | 0.98 | 5 2 3 6 3 9 13 10 6 7 | fragile | close |
| COLUMN_MIN_ROWS | count | 611 | 318 | 4.12 | 3 0 0 0 0 3 0 2 0 0 | fragile | close |
| COLUMN_MIN_SHARE | relative | 440 | 61 | 0.67 | 1 2 1 1 1 1 1 1 1 1 | moderate | robust |
| COLUMN_NARROW_GUTTER_EM | relative | 0 | 0 | 0 |  | not in a comparison | n/a |
| CONTENTS_MATCH_MIN | relative | 82 | 6 | 0.85 | 1 2 2 0 5 2 5 6 12 18 | fragile | close |
| CONTENTS_PAGE_TOL | count | 80 | 73 | 99 | 0 0 0 0 0 5 0 0 0 0 | fragile | close |
| COVER_IMAGE_AREA | relative | 215 | 1 | 0.19 | 1 0 0 0 0 1 0 8 0 0 | robust | robust |
| COVER_MAX_WORDS | count | 612 | 8 | 2.17 | 1 0 0 1 0 1 0 0 0 0 | moderate | robust |
| COVER_RENDER_PX | setting | 0 | 0 | 0 |  | not in a comparison | n/a |
| DOS_TIME | setting | 0 | 0 | 0 |  | not in a comparison | n/a |
| DROPCAP_MAX_LETTERS | count | 0 | 0 | 0 |  | not in a comparison | n/a |
| DROPCAP_MAX_LINES | count | 49 | 6 | 2.06 | 0 0 9 0 0 7 2 0 0 1 | robust | robust |
| DROPCAP_MIN_LINES | count | 108 | 36 | 99 | 0 0 0 0 0 13 0 0 0 7 | fragile | close |
| DROPCAP_MIN_RATIO | relative | 690 | 118 | 1.07 | 1 1 1 0 0 0 0 0 0 0 | fragile | close |
| EQUATION_JOIN_LP | relative | 172 | 107 | 0.86 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| EQUATION_MATH_FRACTION | relative | 589 | 102 | 0.91 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| EQUATION_MIN_INSET_EM | relative | 625 | 585 | 1.28 | 2 11 28 14 17 5 2 1 1 1 | fragile | robust (s) |
| FIT_SLACK_EM | relative | 607 | 175 | 0.98 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| FLOAT_CLUSTER_GAP_EM | relative | 536 | 340 | 0.98 | 1 1 1 1 1 1 1 2 1 4 | fragile | close |
| FLOAT_LABEL_REACH_LP | relative | 0 | 0 | 0 |  | not in a comparison | n/a |
| FLOAT_MAX_RENDER_PX | setting | 214 | 169 | 7.45 | 5 12 7 7 3 56 0 0 0 0 | fragile | close |
| FLOAT_MIN_HEIGHT_EM | relative | 502 | 98 | 1.81 | 0 1 1 1 2 2 1 1 1 2 | fragile | close |
| FLOAT_MIN_PATHS | count | 550 | 267 | 2.64 | 0 0 3 0 0 4 0 2 0 1 | fragile | close |
| FLOAT_MIN_WIDTH_EM | relative | 513 | 53 | 0.87 | 0 1 1 1 1 1 1 1 2 1 | fragile | close |
| FLOAT_PAD_PT | absolute pt | 0 | 0 | 0 |  | not in a comparison | n/a |
| FLOAT_PROSE_MIN_WORDS | count | 387 | 180 | 0.6 | 0 5 0 5 0 5 6 6 5 6 | moderate | robust |
| FLOAT_RENDER_SCALE | setting | 214 | 169 | 7.45 | 5 12 7 7 3 56 0 0 0 0 | fragile | robust (s) |
| FLOAT_ZOOM_MAX_AREA | setting | 214 | 169 | 7.45 | 5 12 7 7 3 56 0 0 0 0 | fragile | close |
| FLOAT_ZOOM_PX | setting | 214 | 169 | 7.45 | 5 12 7 7 3 56 0 0 0 0 | fragile | close |
| FRONT_MATTER_PAGES | count | 605 | 435 | 0.69 | 9 0 0 8 0 2 1 1 0 1 | moderate | robust |
| FRONT_MATTER_SPLIT_KB | setting | 0 | 0 | 0 |  | not in a comparison | dead |
| FULL_LINE_FRACTION | relative | 610 | 605 | 0.25 | 2 2 2 2 3 4 13 59 0 0 | robust | robust |
| FURNITURE_GAP_LP | relative | 626 | 333 | 0.7 | 39 4 3 2 2 3 3 4 4 3 | moderate | robust |
| FURNITURE_SCAN_LINES | count | 626 | 625 | 154.03 | 0 0 0 0 2 36 1 0 0 0 | fragile | fragile (s) |
| GARBLE_MAX_FRACTION | relative | 635 | 1 | 1.08 | 0 0 0 0 0 0 0 0 0 0 | robust | robust |
| GLYPH_MAP_LEXICON_MIN | relative | 4 | 1 | 0.17 | 0 0 0 0 1 0 1 20 0 0 | robust | robust |
| GLYPH_MAP_MIN_WORDS | count | 91 | 3 | 0.61 | 0 1 0 0 0 0 1 0 0 0 | robust | robust |
| GRID_MULTI_WIDE | relative | 171 | 141 | 1.23 | 9 1 1 3 6 2 7 10 0 0 | fragile | close |
| GRID_PAGE_WIDE | relative | 171 | 141 | 1.23 | 9 1 1 3 6 2 7 10 0 0 | fragile | close |
| GRID_SOLO_CROSS | relative | 171 | 56 | 2.5 | 3 2 3 3 2 8 2 1 1 1 | fragile | fragile (s) |
| GUTTER_MIN_EM | relative | 744 | 722 | 1.04 | 0 1 1 1 1 1 1 1 1 1 | fragile | robust (s) |
| HANGING_INDENT_TOL | relative | 0 | 0 | 0 |  | not in a comparison | n/a |
| HEADING_MAX_LINES | count | 608 | 571 | 4.38 | 15 0 0 0 0 9 0 7 0 0 | fragile | close |
| HEADING_MAX_WORDS | count | 608 | 539 | 1.13 | 2 3 4 4 2 5 3 3 4 3 | fragile | close |
| HEADING_SIZE_RATIO | relative | 608 | 451 | 0.11 | 2 6 5 79 2 1 2 1 0 0 | robust | robust |
| HYPHEN_BOOK_WORD_EVIDENCE_MIN | relative | 369 | 6 | 1.39 | 0 1 0 0 1 1 0 1 2 2 | moderate | robust |
| HYPHEN_HALF_MIN_COUNT | count | 467 | 200 | 99 | 0 0 0 0 0 4 0 0 0 3 | fragile | close |
| INDENT_MAX_EM | relative | 520 | 13 | 0.3 | 3 1 5 1 0 1 1 0 0 0 | robust | robust |
| INDENT_MIN_COUNT | count | 592 | 108 | 0.98 | 0 0 5 0 0 4 4 0 4 3 | fragile | close |
| INDENT_MIN_FRACTION | relative | 408 | 24 | 0.53 | 2 1 1 1 1 2 3 5 9 8 | moderate | robust |
| ISBN_LIST_PAGE_MIN | count | 30 | 2 | 99 | 13 0 0 0 0 4 0 0 0 0 | robust | robust |
| ISBN_SCAN_BACK_PAGES | count | 612 | 61 | 1.87 | 4 3 4 0 4 6 2 3 6 4 | fragile | close |
| ISBN_SCAN_FRONT_PAGES | count | 612 | 61 | 1.87 | 4 3 4 0 4 6 2 3 6 4 | fragile | close |
| JUSTIFY_EDGE_TOL_EM | relative | 611 | 361 | 1.11 | 0 0 1 0 1 1 1 1 1 1 | fragile | close |
| JUSTIFY_EDGE_TOL_PT | absolute pt | 611 | 361 | 1.11 | 0 0 1 0 1 1 1 1 1 1 | fragile | close |
| LANG_MIN_MARGIN | relative | 545 | 2 | 0.43 | 0 0 0 0 0 0 1 1 1 0 | one-sided (always true) | dead |
| LANG_MIN_STOPWORD_FRACTION | relative | 560 | 3 | 1.95 | 0 0 0 0 0 0 0 0 0 2 | robust | robust |
| LANG_SAMPLE_WORDS | count | 0 | 0 | 0 |  | not in a comparison | n/a |
| LAST_LINE_ROOM_EM | relative | 0 | 0 | 0 |  | never reached | dead |
| LAYOUT_FAIL_MAX_FRACTION | relative | 0 | 0 | 0 |  | not in a comparison | dead |
| LEGACY_LATIN_MIN_FRACTION | relative | 2 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | one-sided (always true) | dead |
| LEGACY_ODD_WORD_MIN_FRACTION | relative | 2 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | one-sided (never true) | dead |
| LETTERSPACE_UNIFORMITY | relative | 172 | 36 | 0.08 | 3 5 9 57 1 1 1 1 0 0 | robust | robust |
| LICENCE_MAX_CHARS | count | 556 | 331 | 1.16 | 2 2 2 2 2 2 2 1 1 1 | fragile | close |
| LINE_STEP_TOL | relative | 607 | 529 | 0.26 | 3 4 15 47 2 4 4 3 3 4 | robust | robust |
| LINK_DEST_Y_TOL | relative | 391 | 52 | 0.76 | 0 0 0 0 0 0 0 0 0 0 | moderate | robust |
| LINK_RECT_OVERLAP | relative | 428 | 317 | 0.92 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| LOCAL_BOOK_MARGIN_LINES | count | 0 | 0 | 0 |  | not in a comparison | robust (s) |
| LOCAL_MODE_MIN | count | 0 | 0 | 0 |  | not in a comparison | n/a |
| LOCAL_STATS_MIN_DEVIATION | relative | 607 | 91 | 0.67 | 0 1 2 1 1 0 0 1 0 1 | moderate | robust |
| LOCAL_STATS_MIN_LINES | count | 612 | 191 | 1.09 | 0 1 1 1 0 2 1 1 1 2 | fragile | close |
| MARK_REACH | relative | 1 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | one-sided (always true) | dead |
| MARK_SHIFT | relative | 15 | 0 | 0 | 0 0 0 2 0 0 0 6 1 0 | robust | robust |
| MATH_CHAR_PAGE_FRACTION | relative | 638 | 83 | 1.14 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| MATH_INLINE_FACTOR | setting | 625 | 38 | 1.03 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| MATH_PAGE_MAX_FRACTION | relative | 631 | 5 | 1.22 | 0 0 0 0 0 0 0 0 0 0 | moderate | robust |
| MAX_ALT | count | 424 | 80 | 1.39 | 1 1 0 1 1 1 1 0 0 0 | fragile | close |
| MAX_BROKEN_JOIN_FRACTION | relative | 601 | 13 | 1.08 | 1 2 1 2 1 1 1 1 1 1 | moderate | fragile (s) |
| MAX_BYLINE_BLOCKS | count | 385 | 5 | 0.95 | 1 0 0 0 0 0 0 0 0 0 | robust | robust |
| MAX_BYLINE_CHARS | count | 309 | 13 | 1.92 | 1 1 0 1 0 2 1 0 1 0 | moderate | robust |
| MAX_CANVAS_PIXELS | setting | 612 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | one-sided (never true) | dead |
| MAX_EMPTY | relative | 200 | 11 | 1.58 | 2 1 1 1 0 2 0 1 0 0 | fragile | close |
| MAX_FILE_KB | setting | 562 | 14 | 0.57 | 1 0 0 0 0 0 0 0 0 0 | moderate | robust |
| MAX_FORM_DEPTH | count | 19 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | one-sided (never true) | dead |
| MAX_HEADING_LEVELS | count | 271 | 104 | 5.4 | 11 0 0 0 0 6 0 4 0 0 | fragile | close |
| MAX_IMAGE_PX | setting | 0 | 0 | 0 |  | not in a comparison | n/a |
| MAX_MEDIAN_PARA_WORDS | count | 562 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | one-sided (never true) | dead |
| MAX_PATHS_PER_PAGE | count | 745 | 9 | 1.16 | 0 0 0 0 0 0 0 0 0 0 | moderate | robust |
| MAX_REGIONS_PER_PAGE | count | 0 | 0 | 0 |  | not in a comparison | dead |
| MAX_TITLE_LINES | count | 510 | 111 | 99 | 6 0 0 0 0 2 0 0 0 0 | fragile | close |
| MAX_TITLE_WORDS | count | 510 | 2 | 0.43 | 2 2 0 0 0 0 0 0 0 0 | robust | robust |
| MIN_CHAPTERS | count | 310 | 271 | 63.54 | 4 0 0 0 0 41 0 2 0 3 | fragile | robust (s) |
| MIN_FILE_KB | setting | 36 | 36 | 1.2 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| MIN_IMAGE_AREA | relative | 232 | 9 | 0.53 | 0 1 0 2 1 1 5 1 1 4 | moderate | robust |
| MIN_IMAGE_PX | setting | 294 | 14 | 0.17 | 1 0 0 20 0 1 0 0 0 1 | robust | robust |
| MIN_LETTER_FRACTION | relative | 633 | 0 | 0 | 0 0 0 0 0 0 1 6 37 56 | robust | robust |
| MIN_RETENTION | relative | 612 | 605 | 99 | 0 0 0 0 1 98 0 0 0 0 | fragile | robust (s) |
| MIN_TEXT_CHARS | count | 745 | 27 | 1.84 | 0 0 0 0 0 0 0 0 0 0 | moderate | robust |
| NAV_MAX_DEPTH | count | 573 | 199 | 37.35 | 38 0 0 0 0 11 0 1 0 0 | fragile | close |
| NOTE_GAP_LP | relative | 440 | 137 | 1.14 | 1 2 3 2 2 3 3 2 1 1 | fragile | close |
| NOTE_MATCH_MIN | relative | 181 | 1 | 0.12 | 1 0 1 7 0 1 4 2 3 8 | robust | robust |
| NOTE_MAX_SIZE_RATIO | relative | 611 | 609 | 9.7 | 1 1 4 17 24 50 1 1 1 1 | fragile | fragile (s) |
| NOTE_STEP_LP | relative | 384 | 170 | 0.6 | 21 23 3 3 3 4 5 5 1 0 | moderate | robust (s) |
| OBJECT_CAP_MS | setting | 0 | 0 |  |  | not in a comparison | n/a |
| OCR_TEXT_SPAN | relative | 120 | 53 | 0.58 | 1 1 1 2 1 2 2 3 6 19 | moderate | robust |
| ORDER_VIOLATION_MAX | relative | 0 | 0 | 0 |  | never reached | dead |
| ORNAMENT_MAX_EM | relative | 390 | 55 | 0.74 | 1 2 1 1 1 1 1 2 2 2 | moderate | robust |
| ORPHAN_LINES | count | 611 | 561 | 5.05 | 1 1 1 2 3 30 16 2 0 0 | fragile | robust (s) |
| OUTLINE_MIN_ENTRIES | count | 745 | 2 | 0.81 | 0 0 0 0 0 0 0 1 0 0 | robust | robust |
| OUTLINE_MIN_RESOLVED | relative | 319 | 0 | 0 | 0 0 0 0 0 0 2 98 0 0 | robust | robust |
| OUTLINE_NUMBERED_MATCH | relative | 15 | 3 | 0.56 | 0 0 2 4 1 3 4 11 1 7 | robust | robust (s) |
| OUTLINE_TITLE_MATCH | relative | 302 | 117 | 0.14 | 1 0 0 1 0 1 1 19 0 0 | robust | robust |
| OVERPRINT_TOL | relative | 455 | 47 | 2.11 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| PAGENUM_MIN_FRACTION | relative | 380 | 35 | 80.87 | 2 0 0 0 0 3 0 0 0 1 | fragile | close |
| PAGENUM_MIN_PAGES | count | 380 | 35 | 80.87 | 2 0 0 0 0 3 0 0 0 1 | fragile | close |
| PARA_FACTOR | relative | 0 | 0 | 0 |  | not in a comparison | n/a |
| PARA_SPACE_MIN_FRACTION | relative | 560 | 91 | 1.19 | 4 1 1 3 1 3 2 3 1 1 | fragile | close |
| REFERENCE_MIN_ENTRIES | count | 373 | 2 | 0.21 | 0 0 0 0 0 0 0 0 0 0 | robust | robust |
| REGION_PITCH_MAX_RATIO | relative | 82 | 15 | 0.51 | 13 42 9 6 5 6 6 3 5 1 | moderate | robust |
| REGION_PITCH_MIN_RATIO | relative | 569 | 551 | 67.03 | 0 0 1 3 92 1 0 0 0 0 | fragile | fragile (s) |
| REGION_PITCH_MIN_STEPS | count | 611 | 210 | 3.14 | 2 0 0 0 0 1 0 1 0 0 | fragile | dead (s) |
| REPEAT_IMAGE_MIN_FRACTION | relative | 402 | 5 | 18.52 | 0 0 0 0 0 0 0 0 0 0 | robust | robust |
| REPEAT_IMAGE_POS_TOL | absolute pt | 192 | 12 | 1.62 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| REPORT_MAX_WARNINGS | count | 0 | 0 | 0 |  | not in a comparison | n/a |
| RIGHT_ALIGN_RATIO | relative | 522 | 163 | 0.84 | 1 2 1 1 1 1 1 1 1 1 | fragile | close |
| RIGHT_EDGE_PERCENTILE | relative | 610 | 605 | 0.25 | 2 2 2 2 3 4 13 59 0 0 | robust | robust |
| ROTATION_TOL | degrees | 745 | 200 | 106.1 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| ROW_OVERLAP | relative | 734 | 278 | 0.72 | 0 0 0 0 0 0 0 0 0 0 | moderate | robust |
| RULE_ASPECT | relative | 392 | 19 | 6.25 | 1 0 0 0 1 1 0 0 0 0 | moderate | robust |
| RULE_MAX_THICK_PT | absolute pt | 546 | 260 | 2.05 | 2 1 1 1 2 1 1 1 1 1 | fragile | close |
| RULE_THICK | absolute pt | 230 | 33 | 1.68 | 1 1 0 0 1 0 0 1 0 1 | fragile | close |
| RUNNING_HEAD_MAX_WORDS | count | 445 | 126 | 1.86 | 4 0 3 2 2 3 1 2 1 1 | fragile | close |
| RUNNING_HEAD_MIN_REPEAT | count | 626 | 149 | 2.81 | 1 0 0 0 0 0 0 0 0 0 | fragile | close |
| RUNNING_HEAD_MIN_WINDOW | count | 221 | 6 | 2.92 | 1 0 0 0 0 1 0 1 0 1 | robust | robust |
| SAME_LEFT_TOL | absolute pt | 611 | 167 | 0.84 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| SAME_SIZE | relative | 562 | 64 | 25.86 | 0 0 0 1 1 8 0 0 0 0 | fragile | close |
| SCAN_IMAGE_AREA | relative | 745 | 11 | 0.07 | 0 0 0 0 0 0 16 0 0 0 | robust | robust |
| SCAN_MIN_PPI | setting | 518 | 9 | 0.64 | 0 0 0 0 0 0 0 0 2 0 | moderate | robust |
| SCAN_PAGE_MAX_FRACTION | relative | 745 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | robust | robust |
| SCENE_GAP_PP | relative | 605 | 439 | 0.78 | 10 8 11 9 4 4 2 2 1 1 | moderate | robust |
| SCENE_SYMBOL_MAX | count | 611 | 579 | 1.16 | 0 1 1 1 0 2 1 1 1 2 | fragile | close |
| SCRIPT_DROP | relative | 0 | 0 | 0 |  | not in a comparison | n/a |
| SCRIPT_RATIO | relative | 0 | 0 | 0 |  | not in a comparison | n/a |
| SIZE_CHANGE_RATIO | relative | 607 | 135 | 0.88 | 0 0 1 0 0 0 0 0 0 0 | fragile | close |
| SIZE_DIFF | relative | 626 | 37 | 2.81 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| SLIDE_ASPECT_TOL | relative | 2 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | robust | robust |
| SLIDE_MAX_WORDS | count | 6 | 0 | 0 | 0 0 0 0 0 0 0 0 0 17 | robust | robust |
| SLIDE_MIN_PAGES | count | 745 | 25 | 2.91 | 3 0 0 0 0 3 0 4 0 0 | moderate | robust |
| SLIDE_MIN_TEXT_SIZE | relative | 2 | 0 | 0 | 0 0 0 0 0 0 50 0 0 0 | one-sided (never true) | dead (s) |
| SLIDE_MIN_TITLED | relative | 2 | 1 | 99 | 0 0 0 0 50 0 0 0 0 0 | one-sided (never true) | dead |
| SLIDE_TITLE_RATIO | relative | 2 | 1 | 0.11 | 0 0 0 86 0 3 0 6 0 0 | robust | robust |
| SLOT_BASELINE_TOL | absolute pt | 0 | 0 | 0 |  | not in a comparison | n/a |
| SMALLCAPS_MAX_RATIO | relative | 313 | 173 | 1.41 | 0 2 17 37 16 15 14 0 0 0 | fragile | close |
| SMALLCAPS_MIN_RATIO | relative | 321 | 92 | 0.24 | 1 1 0 2 2 3 42 16 11 17 | robust | robust |
| SMALL_LINE_MIN_CHARS | count | 674 | 452 | 1.88 | 2 0 1 1 2 2 1 2 1 1 | fragile | close |
| SMALL_TEXT_RATIO | relative | 611 | 482 | 0.56 | 0 1 2 6 7 8 68 4 2 1 | moderate | fragile (s) |
| SPACED_MIN_FRACTION | relative | 254 | 31 | 1.36 | 5 5 6 6 9 4 5 4 4 2 | fragile | close |
| SPACED_PARA_RATIO | relative | 610 | 104 | 0.67 | 0 0 42 7 10 7 9 8 17 0 | moderate | robust |
| SPACE_FILL_MAX_EM | relative | 711 | 543 | 1.01 | 4 3 4 2 2 2 2 2 2 2 | fragile | close |
| SPACE_MIN_EM | relative | 719 | 304 | 0.44 | 0 0 0 1 0 0 1 1 2 2 | moderate | robust |
| SPACE_MIN_EM_FONT_CHANGE | relative | 690 | 292 | 1.04 | 2 2 1 1 1 1 1 1 1 0 | fragile | close |
| SPACING_BAND_FRACTION | relative | 579 | 184 | 0.97 | 2 1 4 1 1 3 1 6 1 2 | fragile | close |
| SPACING_BAND_TOL | absolute pt | 604 | 325 | 1.45 | 0 0 4 0 0 3 0 3 0 4 | fragile | close |
| STRIP_GAP_LP | relative | 516 | 332 | 0.83 | 2 1 1 1 1 1 0 0 1 0 | fragile | close |
| STRUCTURE_MIN_PAGES | count | 612 | 10 | 0.64 | 2 1 2 2 0 1 1 2 2 1 | moderate | robust |
| SUPSUB_MIN_SHIFT_EM | relative | 744 | 214 | 0.63 | 0 0 0 0 0 0 0 0 0 0 | moderate | robust |
| SUPSUB_SIZE_RATIO | relative | 744 | 669 | 0.18 | 0 0 1 3 2 3 84 2 1 1 | robust | robust |
| SUP_RAISE_EM | relative | 357 | 193 | 1.28 | 4 4 5 5 4 4 3 3 2 3 | fragile | close |
| SWAP_MAX_RATIO | relative | 20 | 0 | 0 | 15 10 5 5 0 0 5 5 0 0 | robust | robust |
| SWAP_MIN_SHARE | relative | 209 | 9 | 1.95 | 1 2 1 1 1 3 2 1 1 1 | moderate | robust |
| TABLE_ALIGN_TOL | relative | 178 | 16 | 1.19 | 0 0 0 0 0 0 0 0 0 0 | fragile | close |
| TABLE_LABEL_MAX_WORDS | count | 140 | 24 | 1.89 | 0 0 6 0 0 5 0 3 0 7 | fragile | close |
| TABLE_MAX_PROSE_FRACTION | relative | 30 | 0 | 0 | 0 0 0 1 0 0 1 0 0 0 | robust | robust |
| TABLE_MIN_CELL_ROWS | count | 441 | 84 | 99 | 0 0 0 0 0 3 0 0 0 3 | fragile | close |
| TABLE_MIN_ROWS | count | 178 | 12 | 4.6 | 5 0 0 0 0 1 0 1 0 0 | fragile | close |
| TABLE_RENDER_DPI | setting | 0 | 0 | 0 |  | not in a comparison | n/a |
| TAB_GAP_EM | relative | 734 | 623 | 1.01 | 2 2 8 6 4 3 2 2 1 1 | fragile | close |
| TAG_LINE_PARA_MAX | relative | 0 | 0 | 0 |  | not in a comparison | dead |
| TAG_MIN_COVERAGE | relative | 0 | 0 | 0 |  | not in a comparison | dead |
| TITLE_MIN_RATIO | relative | 562 | 80 | 2.68 | 0 0 0 0 12 2 7 4 6 13 | fragile | close |
| TOC_MIN_ENTRIES | count | 612 | 6 | 1.96 | 0 0 0 0 0 0 0 0 0 0 | moderate | robust |
| TOC_MIN_FRACTION | relative | 137 | 9 | 0.94 | 2 1 0 0 1 1 2 1 3 2 | fragile | close |
| VERSE_DELIBERATE_FRACTION | relative | 577 | 347 | 5.68 | 4 0 1 1 1 12 2 3 1 2 | fragile | close |
| VERSE_INDENT_STEP_EM | relative | 0 | 0 | 0 |  | not in a comparison | robust (s) |
| VERSE_MAX_INDENT | count | 0 | 0 | 0 |  | not in a comparison | n/a |
| VERSE_MIN_LINES | count | 608 | 604 | 99 | 0 0 0 0 0 19 0 0 0 12 | fragile | fragile (s) |
| VERTICAL_CHAIN_MIN | count | 745 | 2 | 1.26 | 0 0 0 0 0 0 0 0 0 0 | robust | robust (s) |
| VERTICAL_MAX_FRACTION | relative | 551 | 2 | 1.63 | 0 0 0 0 0 0 0 0 0 0 | robust | robust |
| VERTICAL_STEP_MAX | relative | 10 | 6 | 2.76 | 2 2 12 6 13 23 3 0 21 0 | robust | robust |
| VISIBLE_TEXT_MIN_FRACTION | relative | 745 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | robust | robust (s) |
| WATERMARK_MIN_FRACTION | relative | 626 | 91 | 2.57 | 1 0 0 0 0 0 0 0 0 0 | fragile | close |
| WRAP_RUN_MIN | count | 607 | 468 | 1.48 | 0 0 4 0 0 2 0 2 0 1 | fragile | robust (s) |
| YIELD_EVERY_PAGES | count | 0 | 0 | 0 |  | not in a comparison | n/a |
| ZERO_WIDTH_LETTERS_PER_1K | relative | 634 | 0 | 0 | 0 0 0 0 0 0 0 0 0 0 | one-sided (never true) | dead |

### Margins, inline literals: the 40 closest to their decisions

| file:line:literal | function | comparison | docs | ±10 % | D | verdict |
|---|---|---|--:|--:|--:|---|
| stages/s16-floats.ts:603:0.5 | display | `right(box) <= f.right - 0.5 * B` | 455 | 436 | 40.77 | dead (s) |
| stages/s9-paragraphs.ts:641:0.95 | hangingIndent | `a.line.size < 0.95 * frame.bodySize` | 378 | 361 | 30.73 | robust (s) |
| stages/s16-floats.ts:527:0.95 | growOverLabels | `l.size < 0.95 * m.bodySize` | 402 | 396 | 11.25 | robust (s) |
| stages/s16-floats.ts:603:0.9 | display | `box.width <= 0.9 * width` | 625 | 621 | 2.27 | robust (s) |
| stages/s16-floats.ts:1166:235 | ink | `(data[i] as number) < 235` | 143 | 143 | 821.74 | robust (s) |
| stages/s1-page-triage.ts:228:3 | scriptSignals | `word.length >= 3` | 738 | 731 | 4.53 | dead (s) |
| stages/s9-paragraphs.ts:833:2 | attributes | `infos.length <= 2` | 608 | 594 | 99 | robust (s) |
| stages/s10-block-types.ts:270:2 | isContentsPage | `p.lines.length <= 2` | 611 | 602 | 99 | dead (s) |
| stages/s10-block-types.ts:910:2 | asides | `b.lines.length < 2` | 608 | 598 | 99 | robust (s) |
| stages/s8-footnote-zones.ts:56:2 | footRegions | `cols.length < 2` | 611 | 279 | 99 | robust (s) |
| stages/s16-floats.ts:1256:2 | cropBox | `cy < fy` | 290 | 191 | 4.77 | robust (s) |
| stages/s9-paragraphs.ts:760:3 | isVerse | `flush >= Math.max(3, 0.6 * seg.length)` | 590 | 440 | 2.35 | robust (s) |
| stages/s9-paragraphs.ts:760:0.6 | isVerse | `flush >= Math.max(3, 0.6 * seg.length)` | 590 | 440 | 2.35 | close |
| extract/pdfjs.ts:698:2 | splitTrailingScripts | `chars.length >= 2` | 734 | 693 | 99 | dead (s) |
| stages/s16-floats.ts:710:0.95 | small | `s.box.height < 0.95 * B` | 137 | 115 | 6.86 | robust (s) |
| stages/s14-headings.ts:105:2 | unspace | `[...x].length <= 2` | 583 | 531 | 99 | overfit (s) |
| stages/s10-block-types.ts:242:2 | isIndexPage | `zones.pageIndex < (2 / 3) * ctx.pageCount` | 612 | 524 | 1.08 | dead (s) |
| stages/s10-block-types.ts:242:3 | isIndexPage | `zones.pageIndex < (2 / 3) * ctx.pageCount` | 612 | 524 | 1.08 | close |
| stages/s9-paragraphs.ts:760:4 | isVerse | `seg.length >= 4` | 607 | 551 | 1.43 | close |
| stages/s10-block-types.ts:102:2 | patternText | `tokens.length > 2` | 422 | 261 | 99 | close |
| stages/s10-block-types.ts:544:2 | isRow | `xs.length >= 2` | 178 | 137 | 99 | close |
| stages/s10-block-types.ts:852:1.2 | sceneGaps | `step > markStep` | 603 | 428 | 0.7 | robust |
| stages/s14-headings.ts:892:2 | markChapters | `h.level <= 2` | 289 | 192 | 99 | close |
| stages/s16-references.ts:33:9 | referenceRange | `b.level <= level` | 81 | 59 | 99 | close |
| stages/s16-floats.ts:375:2 | flush | `group.length >= 2` | 525 | 357 | 99 | close |
| stages/s14-headings.ts:895:2 | markChapters | `e.depth <= 2` | 217 | 132 | 99 | close |
| extract/pdfjs.ts:746:2 | splitTrailingScripts | `chars.length >= 2` | 745 | 721 | 99 | close |
| stages/s14-headings.ts:106:3 | unspace | `tokens.length < 3` | 583 | 408 | 4.13 | close |
| stages/s16-floats.ts:389:3 | flush | `group.length < 3` | 402 | 207 | 8.83 | close |
| stages/s16-floats.ts:758:2 | mathRow | `o.box.x >= f.left + 0.5 * B` | 63 | 55 | 10.14 | close |
| stages/s16-floats.ts:768:0.5 | mathRow | `o.box.x >= f.left + 0.5 * B` | 63 | 52 | 10.22 | close |
| extract/pdfjs.ts:747:5 | splitTrailingScripts | `chars.length <= 5` | 745 | 723 | 1.21 | close |
| stages/s10-block-types.ts:851:2 | sceneGaps | `step > sceneStep` | 605 | 439 | 0.78 | robust |
| stages/s10-block-types.ts:253:0.75 | isIndexPage | `l.box.width < 0.75 * width` | 552 | 533 | 0.27 | robust |
| extract/pdfjs.ts:699:8 | splitTrailingScripts | `chars.length <= 8` | 734 | 668 | 0.7 | robust |
| stages/s16-floats.ts:836:2 | inProseRow | `o.box.x <= f.left + B` | 176 | 157 | 2.02 | close |
| stages/s16-floats.ts:212:3 | frames | `o.n >= min` | 625 | 508 | 3.92 | close |
| stages/s16-floats.ts:212:0.08 | frames | `o.n >= min` | 625 | 508 | 3.92 | close |
| stages/s16-floats.ts:1909:2 | placeFloats | `group.length < 2` | 384 | 188 | 99 | close |
| stages/s16-floats.ts:620:0.5 | display | `box.x >= f.left + 0.5 * B` | 44 | 36 | 7.03 | close |

### Tools and data

The codemod, the conversion runner and the scripts that computed the margins, picked the limits
and ran the sensitivity tests were kept outside the repository, as was the data (baseline
results and histograms for 772 documents, the margins, one summary per sensitivity run, and the
sample). Without `WPL_OUT` or `WPL_SCALE` the instrumented build behaves exactly like `src/`;
the only extra work is one function call per comparison. Comparison sites are matched by file,
line and literal, so the site list has to be regenerated whenever the code moves.


## Phase 3: acting on phase 2 (WP-M)

What phase 2 asked for, and what was done. Fewer rules count as progress.

**Dead limits removed.** No EPUB changed: the 25 quick-tier EPUBs were byte-identical before
and after (md5), and the quick scoreboard showed 0 worse, 0 better.
- Named, never read or unreachable: `TAG_MIN_COVERAGE`, `TAG_LINE_PARA_MAX`,
  `ORDER_VIOLATION_MAX` (W-15 and W-26 were never built: no caller passed a trusted order, so
  the `trusted` option, the layout field and `violationShare` went too), `FRONT_MATTER_SPLIT_KB`
  (W-78), `LAYOUT_FAIL_MAX_FRACTION` and `MAX_REGIONS_PER_PAGE` (W-93), `LAST_LINE_ROOM_EM`
  (hadRoom's no-next-line branch; every caller passes a line).
- `MAX_MEDIAN_PARA_WORDS` (W-84): the over-joined give-up never fired on the open dev set.
- `REGION_PITCH_MIN_STEPS` (W-36 a): dead at ±1; one step inside a sentence is enough.
- Inline: the `\S{1,6}` list-marker patterns now come from `BULLET_MAX_CHARS` (the duplicate
  length check is gone); `chars.length >= 2` twice in splitTrailingScripts (implied by the
  width check and by the pattern); `p.lines.length <= 2` before isContentsTitle (it tests the
  whole text); `got.length >= 2` beside `TABLE_MIN_CELL_ROWS` (2); the W-92 "inset and short of
  the right edge by 0.5 B" clause (no decision moved at ±25 %); `word.length >= 3` in s1 triage
  (dead by sensitivity).

**Merged.** `SAME_SIZE_TOL` (0.05) is the one same-type-size tolerance. It replaces s16-title's
`SAME_SIZE`, s5-furniture's `SIZE_DIFF` and two `0.05 × B` literals in S9.

**Derived per document (W-28a).** `NOTE_MAX_SIZE_RATIO` (0.92, W-33), `SMALL_TEXT_RATIO` (0.9,
W-39) and the s16-floats sliver literal `0.8 × B` (W-92) asked the same question with three
numbers. They are replaced by one small-type cut from the document's own size histogram:
halfway between the smallest size in B's same-size band and the next smaller size in use, or
the band's edge when there is none. Size steps are discrete, so this sits in the gap that the
document itself leaves. On the tuning corpus the old ratios and the new cut agree wherever a
document's sizes sit far from 0.9 B. They differ on the three papers whose note or caption size
is 0.90–0.94 B (paper A 0.917, paper F 0.9, paper H 0.944), where the old cuts fell inside
the size step. Quick scoreboard: those three EPUBs changed, and 0 got worse.

**s14 `unspace` (the t-hume overfit).** Replaced, not dropped. Its test, "70 % of the pieces
are at most 2 characters", is gone. A line of three or more pieces is now letter-spaced when,
with the spaces taken out, it spells a chapter word plus a number, or a front or back matter
word, or when every piece is one grapheme. Hume's "PA RT I I" and other kerned-pair cases
still close up, and ordinary short words ("IN A BOX") no longer can.

**REGION_PITCH_MIN_RATIO (1.05, W-36 a).** Removed. A region's median in-sentence step is used
whenever it is under `REGION_PITCH_MAX_RATIO` (1.6) × LP. The old floor kept the book's pitch
for regions set up to 5 % wider. Because the steps measured are inside sentences, they are
line steps by definition. Quick scoreboard: no further change.

**MAX_BROKEN_JOIN_FRACTION (0.1, W-84).** Kept fixed. A per-document version was considered:
half of the document's own in-paragraph mid-sentence line-join rate, which is the rate a
scrambled order would show. It would loosen the gate from 0.1 to about 0.3 on prose. Only a
full dev-set run could show that it is not worse, and there was no machine time for a second
one. So the gate stays as it was, and its two documents on the cliff (phase 2) still sit on it.

**Scoring.** The dev-set reports now fail when the text-density tool is missing or crashes (no
binary, a missing library, a signal, or an exit status above 3). They used to score 0 words
silently. An environment variable points the report at another run's results.

**Measured.** Full scoreboard: 0 worse, 0 better, 108 documents. Dev-set runs with
CONVERT_JOBS=2, compared with the 26551aa baseline (reading material only):

| set | PDF reads well | PDF right outcome | web reads well | web right outcome |
|---|--:|--:|--:|--:|
| dev, 26551aa | 44.4 % | 61.6 % | 94.5 % | 97.2 % |
| dev, WP-M | 44.6 % | 61.7 % | 94.5 % | 97.2 % |
| unseen, 26551aa | 50.5 % | 62.0 % | 93.9 % | 95.8 % |
| unseen, WP-M | 50.3 % | 62.0 % | 93.9 % | 95.8 % |

On dev, 4 PDFs changed outcome. Two papers now give up on quality-joins (W-84), which is the
cliff phase 2 found: they sat just under `MAX_BROKEN_JOIN_FRACTION`, and the small-type change
moved them over it. One more paper now gives up on maths (W-92), and one paper that gave up on
quality-joins now converts. On the unseen set, one PDF moved from reads well to wrong give-up.
Its file was not inspected: that set's files stay unopened. All of these changes are within the gate's
known fragility.

## WP-G: wrong give-ups and paper headings

The rules were changed by what each document's own data says, not by moving a cut.

**Added (no new named limit).**
- W-04 page turn (extractor): a page is read turned back when one quarter or half turn holds
  more of its characters than all other angles together. That is a majority; the angle test
  reuses `ROTATION_TOL`.
- W-133 text under a clip (extractor): text drawn wholly outside its clip box is dropped. The
  1 pt slack on the clip box is the same as in the extractor's other point comparisons.
- W-42 face cue (S14): a face is a heading face when at least two paragraphs set wholly in it
  are heading-shaped, and those are more than half of the paragraphs set wholly in it. That
  is a repeat and a majority; the shape reuses `HEADING_MAX_LINES` and `HEADING_MAX_WORDS`.
- W-84 order-aware counting: two kinds of pair are not counted.
  - Pairs with a non-prose side: fewer than two letter-only words, and not a bare number.
    "Two words" is the smallest count that makes a phrase.
  - Pairs that open on a one-letter label.

**Removed or unchanged.** No limit was removed.
- `MAX_BROKEN_JOIN_FRACTION` (0.1) is unchanged. On the 39 quality-joins give-ups, the
  fraction did not separate the 23 wrong ones (0.11–0.93) from the 16 judged right
  (0.10–0.71), so a per-document cut would only have moved the cliff.
- A page-break exemption was tried and dropped: it let through scanned theses with a missed
  join on every page.
- `MATH_PAGE_MAX_FRACTION` and `VERTICAL_MAX_FRACTION` are unchanged.

## WP-G round 2: wrong give-ups and lost text

**Added.**
- `ORDER_MAX_BROKEN_FRACTION` 0.03 (constants, W-84): the share of the PDF's follow-on line
  pairs the book may put out of order before split sentences give up. The follow-on test is
  local: `FOLLOW_ON_MAX_STEP` 2.5 × size, `FOLLOW_ON_SIZE_TOL` 15% and `ROW_BASELINE_TOL`
  0.3 × size (s17-quality), the same geometry as the word-order check (join gap 2.5 × size,
  join size 15%); the same-row gap reuses `GUTTER_MIN_EM`.
- `UNSPACED_WORD_CHARS` 5 (scripts.ts, W-82, W-2095): characters of an unspaced script per word, the
  usual length of a Thai or Khmer word.
- W-22's row test (s5) reuses `SAME_SIZE_TOL` and `GUTTER_MIN_EM`, with the 0.3 × size row
  tolerance as above. W-82's one-page and image-cover guards and W-83's list labels have no
  number.

**Removed or unchanged.** `MAX_BROKEN_JOIN_FRACTION`, `MIN_RETENTION` and `COVER_MAX_WORDS`
are unchanged.

**Overfitting audit.** The order share was measured on 35 dev files, none of them named in
code or tests: 13 that read well (0 to 0.026; one maths paper with no splits at 0.057, which
the split test leaves alone), 8 bad by word-order (0.004 to 0.60) and the 10 quality-joins
files (in order 0.000 to 0.010; woven 0.05 to 0.52). 0.03 sits in the gap between the two
groups of joins files, with room on both sides, not at a single file's value. 5 characters per
word is a language average, not a file's. The W-22 row test and the W-82 guards are geometric
or yes/no tests.

## WP-E: equation crops, alignment, captions, lost text, tables read as prose

The rules were changed by what each document's own data says; no named limit was added or
removed.

**Added (no new named limit).**
- W-92 touching ink: a hair of 0.05 em both ways, on the crop's own ink measure (0.76 em above,
  0.22 em below the baseline), so a piece is the display's exactly when its ink would be cut by
  the crop. A row's next piece within 1 em (one space of the type) joins too.
- W-92 scripts back on the text: over or under a piece's end within half its size across, and
  between 0.15 and 1 of its size up or down (new, typographic: a script is raised or lowered
  by a fraction of the type size, never a whole line).
- W-39 inset block: the lines' lefts agree within the frame's own edge tolerance.
- W-114 table notes: reuse `FLOAT_LABEL_REACH_LP` under a captioned table's last rule, small
  type only (below 0.95 of the body size, the label test's own cut).
- W-114 merge: a guessed table takes in an uncaptioned figure over more than half the figure's
  width, the 0.5 step 2 already widens a rule stack by (reused, not new).
- W-114 caption row pieces: within 1.5 B, the reach that already keeps a caption from starting
  right of other text; sizes within 0.6 pt, as for the caption's other lines.
- W-114 label prose guard: reuses W-114's prose test; no number of its own.
- W-114 bold label: a face change, no number.
- W-114 rule pieces: end to end within 1 pt, the rule grouping's tolerance.
- W-130 row starts: more than half of the columns (a majority).
- W-19 repeat key: digits kept when the text has two or more words (the smallest phrase).
- W-22 watermark: a mark drawn at more than one place on more than half of its pages is not a
  watermark (a majority).

**Removed or unchanged.** No limit was removed. `TABLE_MIN_CELL_ROWS`, `COLUMN_GAP_EM` and
`MAX_EMPTY` are unchanged.

## WP-T: tables on a 6-inch screen

One fit pass for both converters, in `epub-narrow` (W-135); the narrow EPUB's measure is reused,
so most numbers are not new.

**Added.**
- `SIX_INCH` 52 characters a line: measured on a KOReader shot at 758 × 1024 (52–55 body
  characters); the smaller end, so a table that fits here fits the real screen.
- `SMALL_TABLE_FONT_SCALE` 0.75: 8 pt at an 11 pt body, the smallest type a 6-inch screen still
  reads (the narrow EPUB's own minimum is 6 pt).
- `SHORT_CELL_CHARS` 16: two soft column widths (`COLUMN_SOFT_CHARS` × 2). A number with its
  unit and error ("0.912 ± 0.004") fits; a phrase does not.

**Reused.** `TABLE_FONT_SCALE` 0.9, `COLUMN_SOFT_CHARS` 8, `COLUMN_GAP_CHARS` 1.5 (narrow EPUB).

**Removed.** html-to-epub's `WIDE_TABLE` = 5 (more than five columns became rows whatever they
held) is gone; the fit test decides.

**Measured (dev set, 1681 files; reading rates unchanged: PDF 52.6 % reads well, web 94.5 %;
unseen PDF 221/368, web 356/379, as at 4f0b97b; scoreboard 0 worse, 16 better).**

| output | tables | fit as is | wrapped | smaller type | row blocks | one-row, wrapped |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| PDF EPUB | 1450 | 313 | 745 | 67 | 317 | 8 |
| web EPUB | 327 | 102 | 173 | 4 | 41 | 7 |

So 392 PDF tables (in 127 books) and 52 web tables (27 pages) were wider than a 6-inch screen
even wrapped; all 392 + 52 now fit, are set smaller or are stacked. Against the old five-column
cut on web pages: 149 tables of six or more columns now stay tables (they fit wrapped or
smaller), 13 of five or fewer now stack. One check artefact: a data table of short internal
links ("Gr. A" to "Groupe A") kept as a table now reads to the printed-contents check as a
contents list (a French encyclopedia page, +1 file in that finding; no rate moves).

## WP-S: paper headings and contents entries off a heading

No named limit was added or removed; the new rules reuse limits that already exist, and each
inline number below is a count or a majority.

**Added (no new named limit).**
- W-54 unnamed outline: fewer than `OUTLINE_MIN_ENTRIES` entries left once figure and table
  entries are dropped; half or more of the titles generated ids; or fewer than
  `OUTLINE_MIN_ENTRIES` distinct names that are at most half of the titles (majorities).
- W-54 text page: a page with a paragraph over 2 × `HEADING_MAX_WORDS` words carries body text
  (twice the longest heading: plainly a paragraph).
- W-54 eligible: `HEADING_MAX_WORDS` alone also admits a block over `HEADING_MAX_LINES` lines.
- W-54 verse cut: 1 to `HEADING_MAX_LINES` consecutive rows, at most `HEADING_MAX_WORDS` words,
  matching at `OUTLINE_TITLE_MATCH`; the target page (the next only for an entry below its last text).
- W-54 pieces: up to 3 pieces (`HEADING_MAX_LINES`), each within −1 to 2 line pitches of the
  one before (one blank line at most, or an overlap of one line), each at least
  `OUTLINE_TITLE_MATCH` within the title.
- W-55 top level: the shallowest level with 2 or more matches (W-55's own two-match count).
- W-56 lettering: letters-only means one grapheme a word, or under 3 letters in all (panel
  labels "A", "B", "WT"; a real word is longer).
- W-56 front: at least 2 candidates (a key used once is one line, not display text), on one of
  the first `FRONT_MATTER_PAGES` pages, before that page's first paragraph over
  2 × `HEADING_MAX_WORDS` words.

**Removed or unchanged.** No limit was removed. `MAX_HEADING_LEVELS`, `OUTLINE_TITLE_MATCH`
and `HEADING_SIZE_RATIO` are unchanged.

## WP-Q: maths papers that gave up wrongly

W-92's recount after float detection (the maths give-up) and two display rules in W-92's
equation finder.

**Causes (dev set, 16 maths give-ups, 15 reading).** All 16 used proper maths fonts. 11 gave up
on inline maths density alone: maths-font letters inside sentences, which read well as text
(S11 keeps the scripts). 5 gave up on display pieces left as text (sum limits on lines of their
own, "Σ" drawn as "X", unsplit derivations); those give up rightly and still do.

**Changed.** The after-float count is now maths **outside sentences**: the strict maths
characters of a body line with fewer than two prose words in its text-font runs, against
`MATH_CHAR_PAGE_FRACTION` (0.05) of the page's characters. Two prose words is the smallest
sentence ("Let" alone beside maths is not one).

**Removed.** `MATH_INLINE_FACTOR` 3 (the × 3 on all maths after the crops).

**Added.**
- A row runs on within its own column only (both pieces inside either's frame, ± 1 B); no new
  number.
- W-80: a block wholly above or below a display, left of it with no column start between, is
  in its column (the display goes before it); no new number.
- Two displays sharing a row (overlap over half the shorter's height, a majority) under 1.5 B
  apart (the row gap already used) and inside one column (± 1 B) are one picture, unless both
  are numbered. No new number.

**Kept.** `MAX_BROKEN_JOIN_FRACTION` 0.1 is already the document's own share (broken joins over
its paragraphs); its 17 give-ups split paragraphs mid-sentence (S9), not a maths count, so it
is unchanged.

**Measured (dev set, 1681 files).** PDF reading reads well 392 → 400 (52.6 % → 53.7 %); wrong
give-ups 45 → 35 (maths 15 → 5). Of the 10 reading maths papers that now convert, 7 read well
and 3 are bad: two papers (one equation bleed each) and a thesis (text-missing 4 %, mostly its
list of figures). One more paper lost its equation bleed (side-by-side rule) and reads well.
Unseen PDF 221/368 and web 356/379, unchanged. Scoreboard 0 worse, 16 better.

**Re-measured after the placement and same-column changes:** dev PDF 400 reads well, wrong
give-ups 35 (maths 5), equation bleed 12; unseen PDF 221/368, web 356/379; scoreboard 0 worse,
16 better. The KOReader shots still show maths set as text in four of these papers
(display pieces read as lines: sums, limits, norms), which the checks do not count.

**Maths pieces set as text (new check).** The dev-set checks now count `display-text`: lines
outside any picture that are a lone big operator (∑ ∏ ∫ ⋃ ⋂, or P X Q R Z in a maths font, with
at most two more characters), a big glyph (over 1.2 B) a crop cuts, or small/script-only runs
with no text-font word beside one of those or an equation picture (within 2 B). Pieces within
3 B are one display. A file is bad when these exceed one in twenty of its displays (equation
pictures plus these), and at least 3. New numbers: `DISPLAY_TEXT_SHARE` 0.05 and
`DISPLAY_TEXT_MIN` 3 (the dev-set reports); 1.2 B, 2 B, 3 B and the 0.8 B small size in
the check. The take-in of stray pieces (rules.md) adds 4 characters, ± 0.3 B, ± 1 B, 0.9 B.

Eye check (KOReader shots, PDF beside EPUB): of 10 files flagged, 9 show real maths set as text
(a lone Σ or "P", a sum's limits as a line, a display set as lines); one is a false positive
(figure tick labels "10 10" by a crop). Of 10 passing, 4 still showed pieces as text (all
under one in ten), which set the share at one in twenty; 6 looked right.
Overfitting audit: 0.05 and 3 came from these dev files only; the unseen set was not opened.

**Re-measured with the check:** dev PDF reading 418/745 reads well (display-text makes 30 files
bad on that alone), wrong give-ups 35; unseen PDF 235/368, web 356/379. Three of the four papers above
are now bad from display-text (one also bleed); the fourth is bad from bleed. Scoreboard: the new
check's counts (paper C, paper G) and maths tokens now inside pictures
(text-missing +1 in paper G) are the only worse numbers.

## WP-F: styles inside words, and two order and style checks

**Causes.** pdf.js marks a font fixed-pitch from its flag or when every listed width is equal,
so small side fonts (one ligature, a few digits or symbols) read as code: one journal paper had
"identi<code>fi</code>ed" in 137 of its 542 styled spans. Line-end hyphen joins also left
half-styled words ("<b>appar</b>ently"). Ligatures already come out as plain "fi"/"fl" (no
U+FB00–FB06 in the 250-file sample).

**Added.**

| Name | Value | File | Meaning | Unit | Rule | Origin |
|---|---|---|---|---|---|---|
| `MONO_MIN_GLYPHS` | 16 | src/stages/fonts.ts | the pitch flag (or family "monospace") makes code only when this many listed glyphs share one advance | glyphs | W-59 | font survey of 152 sample PDFs: real code fonts list 22–82 equal widths; flagged side, symbol and digit fonts 1–10 |
| equal-width share | 0.9 | src/extract/pdfjs.ts (`equalWidthGlyphs`) | the top advance must cover this share of the listed widths, else 0 | fraction | W-59 | a fixed-pitch font has one advance; 10% leaves room for a zero or odd glyph |
| `ORDER_N` | 4 | test/checks/checks.ts | word-order: words at each line edge and across a join (2+2) | words | check | shorter runs repeat by chance in a paper |
| join gap | 2.5 × size | test/checks/checks.ts | word-order: the next line follows on when its baseline is this close below | size | check | a line pitch up to 1.5 plus a paragraph gap |
| join size | 15% | test/checks/checks.ts | word-order: two lines' sizes within this to be one text | fraction | check | body and a 10%-smaller caption stay apart |
| broken per page | 2 | test/checks/checks.ts | word-order: a page is a finding at 2+ broken joins (1 is a moved float or note) | joins | check | — |
| `WORD_ORDER_PAGE_MIN` | 8 | dev-set judge (not public) | judge: word-order serious at this many broken joins on one page | joins | judge | sample eye check: 8+ were interleaving (columns, side boxes, figure labels); 6–7 name lists in columns; 2–4 maths and labels |
| `STYLE_MID_WORD_MIN`, `_SHARE` | 10, 0.05 | dev-set judge (not public) | judge: style-mid-word serious at 10+ spans and over 5% of the styled spans | spans, fraction | judge | the bug: 137/542 (25%); others seen 1–6 per book |

**Changed.** W-59: the TeX mono names are `CMTT`, `SFTT`, `CMITT`. W-60: styles snap to word
edges (`wordStyles`, majority style, plainer on a tie) in S11, in S13 after a join, and in
`linesToInlines`. No new number.

**Overfitting audit.** `MONO_MIN_GLYPHS` sits in a gap (10 to 22) across the whole sample's
fonts, not one file. The judge thresholds were set on the dev sample only. The checks have no
tuned number beyond the n-gram size and line geometry, which follow from line pitch.
Right-to-left lines are skipped, because pdf.js drawing order is not reading order there.

## WP-M: maths set as text, wrong maths give-ups, sentence spaces

**Added.** `HANG_MAX_CHARS` 2, `HANG_MIN_BELOW` 0.75, `HANG_AXIS_MIN_EM` 0.2,
`HANG_AXIS_MAX_EM` 1.4 and `AXIS_EM` 0.25 (s3-lines, W-11: signs that hang from their baseline
join the row they are drawn across); `RUN_ON_LEFT_EM` 1.5, `RUN_ON_RIGHT_EM` 0.5 and
`RUN_ON_PITCH_LP` 1.6 (constants, W-92: a maths line running on in a justified paragraph is not
stray maths). The small-run overlap test (W-11) now uses `ATTACH_REACH_EM` for the local row; no
new number. W-36 (a)'s in-sentence step is measured less the lines' own extra ink; W-08's
sentence end takes a bracket or a digit before the stop; W-54's page entries take "Front/Back
page N". No new numbers there. W-36 (h)'s new guard (a denominator under its row) reuses
`LINE_STEP_TOL` (the step must be under (1 − `LINE_STEP_TOL`) × LP), and W-92's text-touch test
reuses W-11's `hangs`; no new number.

**Measured (dev, the 49 class files).** display-text serious 43 → 12; maths give-ups 5 → 4
(one more paper converts); another paper's W-84 split sentences 11 → 0.

## WP-H2: contents entries off a heading, swallowed headings, run-in heads, column order

**Causes.** Two tables' full-width rules at the top and foot of a two-column page made one
stack, because no half-width line counted as prose against the page-wide rule: the text and
headings between became one picture. Mirrored margins moved the whole text block on even
pages, so the book-wide column grid (W-117) missed them and their columns interleaved. One
typesetting system names its styles only by a dotted suffix (".B", ".I"), so its bold heads
read as body text. Numbered run-in subsection heads stayed inside their paragraphs. Unprinted
outline entries in the right column anchored on the left column's paragraph.

**Added.**

| Name | Value | File | Meaning | Unit | Rule | Origin |
|---|---|---|---|---|---|---|
| `TEXT_LEFT_SHARE` | 0.1 | src/stages/s6-reading-order.ts | a page's text left edge is the leftmost x (rounded to 1 pt) where at least this share of its lines, and at least 2, start | fraction | W-117 | a two-column page starts half its lines at each column edge, a hanging-indent reference page few at the outer edge; 10% keeps stray marginal labels out |
| run-in count | 2 | src/stages/s14-headings.ts (`numberedRunIns`) | W-138 cuts run-in heads only when at least two paragraphs qualify | paragraphs | W-138 | one numbered styled paragraph is as likely a list item |
| destination x slack | 1 × B | src/stages/s14-headings.ts (`anchorAt`) | a block spans an entry's x from one body size left of its box | body size | W-54 | XYZ lefts sit at or a little left of the text |
| `OWN_PITCH_MAX_ALIGNED` | 0.5 | src/stages/s6-reading-order.ts | a narrow gutter with no grid stands when at most this share of the smaller side's lines share a baseline with the other side | fraction | W-24 | two streams at different pitches align by chance on few lines; table rows and labels align on all of them |
| side baseline tolerance | 0.25 × em | src/stages/s6-reading-order.ts (`sideColumns`) | two lines share a baseline within this | em | W-24 | well under any line pitch, over rounding |

**Changed.** W-114 (prose measured against its own column), W-59 (dotted style suffixes),
W-117 (grid gutters moved by the text left edge), W-54 (destination x), W-56 (keys that nest
nothing share the next key's level), W-24 (narrow side columns at their own pitch; the
`COLUMN_MIN_SHARE` and `COLUMN_MIN_CHARS_PER_ROW` tests skipped for them), new W-138. No existing
number changed.

**Overfitting audit.** None of the three numbers came from one file: the share and the count
are round values chosen from the page shapes above, and the slack is one body size. The dotted
suffix was found by a survey of every font name in the dev sample, not in one PDF.

## WP-T (round 2): tables read as prose

**Causes.** Most serious word-order pages that were not columns were tables S16 never took as
floats: borderless tables whose caption has no stop after its number ("Table 3 Factors …"),
tables with no caption at all (a glossary in four columns), and tables whose drawn box covered
only the row labels, so the rows of numbers stayed as paragraphs.

**Added** (all inline in src/stages/s16-floats.ts; no new named constant).

| Name | Value | Function | Meaning | Unit | Rule | Origin |
|---|---|---|---|---|---|---|
| cell row pieces | 3 | `geometricTables` | a row with at least this many pieces can be a table row | pieces | W-139 | two pieces per row is every two-column page and every contents line |
| cell gap | 1.5 × piece size | `geometricTables` | pieces of a cell row stand this far apart | em | W-139 | reuses W-114's `cellGaps` 1.5 em; a loose justified line's pieces sit about 1 em apart |
| run step | 2.5 × type size | `geometricTables` | rows of one table follow on within this | em | W-139 | a table row pitch is 1.2–1.6 em; a skipped empty row stays under 2.5 |
| beside-table size gap | 0.6 pt | `columnTextBeside` (s16-floats.ts) | a column's piece on a table's row is that column's text only when its size differs from the row's other pieces by more | pt | W-139 | WP-R; the same 0.6 pt as S16's other same-size tests (captions, `proseLines`) |
| beside-table reach | 2 × LP | `columnTextBeside` (s16-floats.ts) | such a piece sits within this of prose (or another such piece) in its own column | LP | W-139 | WP-R; a heading's space above and below is under two line pitches |
| flush measure | COLUMN_MIN_CHARS_PER_ROW × 0.5 em | `flushGap` (s6-reading-order.ts) | a side meets a narrow gap flush only with text this wide there | em | W-23 | WP-R; reuses W-24's column width (the same room `detect` leaves) |
| shared edge | ½ of the cell rows, at least `TABLE_MIN_ROWS` | `geometricTables` | a column edge is one that this many cell rows share | share | W-139 | a share of the table's own rows, not a count |
| aligned pieces | 2 per row | `geometricTables` | a cell row must line up with two shared edges | pieces | W-139 | one shared edge is only a common left margin |
| index share | ½ of the pieces | `geometricTables` | a run where more pieces end in page numbers is an index | share | W-139 | an index line ends in a number list; a table cell rarely does |
| growth reach | 2 × the table's median row pitch (at least LP) | `growTable` | rows above or below that join a table | pitch | W-140 | the table's own pitch; twice it bridges a group gap, not a paragraph gap |
| header slack | ± 2 B (middle), ± 3 B (edges) | `growTable` | how far past the table's extent a header row may reach | body size | W-140 | a "p-value" header over an "ns" column overhangs by about its own width |
| picture share | over ½ of the pieces numeric | `detectPageFloats` | a W-139 table with no grid is drawn only when most of its pieces are numbers; else its lines stay text | share | W-139 | a share of the table's own pieces |
| narrow-column prose | ½ × `FLOAT_PROSE_MIN_WORDS` words, 0.85 of the column | `proseInFrame` | a justified line of a narrow column is prose | words, share | W-114, W-139 | a line filling its column is prose at any word count over a few |

**Changed.** W-114 (the prose test also counts small print against its own size's columns),
new W-139 and W-140. No existing number changed; `TABLE_MIN_ROWS`, `TABLE_ALIGN_TOL`,
`TABLE_MIN_CELL_ROWS` and `FLOAT_PROSE_MIN_WORDS` are reused.

**Overfitting audit.** Every new limit is a multiple of the page's own measures (type size, B,
LP, the table's own row pitch) or a share of the table's own rows and pieces. None came from
one file: the cell gap reuses W-114's, the 2.5 em step and the 2-pitch reach are the round
values a table's pitch allows, and the three-piece floor is what keeps two-column prose and
contents lines out by structure, not by size. They were checked on the eye-read pages of nine
files (journal papers from three publishers, a manual glossary) and the unit tests, which include pages that must not
fire (three justified columns, a loose justified line, a contents page).

## WP-C (reading order: columns)

**Added.**

| Name | Value | File | Meaning | Unit | Rule | Origin |
|---|---|---|---|---|---|---|
| `FLUSH_TOL_EM` | 0.5 | src/stages/s6-reading-order.ts | a narrow gap is met flush on a side when the text there ends (left) or starts (right, plus two ems for an indent or a hanging number) this close to it | em | W-23 | half an em is over a justified line's hang (a hyphen, kerning) and well under a ragged line's spread |
| `SIDE_PITCH_DIFF` | 0.1 | src/stages/s6-reading-order.ts | two sides of a narrow side gutter whose own line pitches differ by more than this share of the larger are two streams | fraction | W-24 | one stream has one pitch to within a few per cent; a side column in smaller type steps 10–20% tighter |
| own pitch step | under 1.6 × size | src/stages/s6-reading-order.ts (`ownPitch`) | steps counted for a stream's own pitch | em | W-24 | over a line pitch (1.2–1.4 em), under a paragraph or note gap |
| room beside a gutter | `COLUMN_MIN_CHARS_PER_ROW` × 0.5 em | src/stages/s6-reading-order.ts (`detect`) | a flush gutter is added to the other tests' gutters only this far from each | pt | W-23 | W-24's characters per row at an average glyph width; a real column is two to four times as wide |
| `BESIDE_SPAN_EM` | 1 | src/stages/s6-reading-order.ts | a line spanning some columns has another column's text beside it when a baseline there is this close | em | W-25 | one line pitch is 1.1–1.3 em, so a running column always has a baseline this close; text a paragraph gap away does not count |
| `FLUSH_SHARE` | 0.6 | src/stages/s6-reading-order.ts | the share of the rows with text on both sides of a narrow gap that must meet it flush on each side | fraction | W-23 | a justified column ends flush on all but its paragraphs' last lines and heads (80–95%); a ragged one on few |
| `RAGGED_TOL_EM` | 2.5 | src/stages/s6-reading-order.ts | how far short of a narrow gap the text on its left may end and still count as a column side, when no row crosses the gap | em | W-23 | added in WP-F2: run widths off by up to 2 em in a magazine's fonts; a table's ragged label column ends further off |

**Changed.** W-25 (a line over some columns with text beside it is read in its first
column), W-24 (side gutters judged one by one; a different own pitch makes two streams),
W-23 (narrow gutters of the page's own where two justified measures meet; strips
also cut at a run of rows with no page-wide line; a block of a page with gutters may add its
own), W-114's float barrier (not with a body line
beside the float). Reused: `COLUMN_NARROW_GUTTER_EM`, `COLUMN_MIN_ROWS`, `GRID_PAGE_WIDE`,
`STRIP_GAP_LP`, W-24's tests. No existing number changed.

**Overfitting audit.** The new limits are in em of the page's own type size, a share of the
page's own rows or a share of the page's own line pitch. The narrow gap's width floor is W-117's existing 0.8 em, and W-24 still judges
every column. The values are round and not taken from any one file: the pages that moved
(three-column newsletters, two-column journals with 1.1–1.45 em gutters, captions and figures
over columns, a verse book with side glosses) came from several producers; the gloss pitches
differ by 13% while one stream's median pitch is steady to a few per cent, and the unit tests hold a ragged narrow gap that
must stay one column.

## WP-T3 (index columns, tables)

**Added.**

| Name | Value | File | Meaning | Unit | Rule | Origin |
|---|---|---|---|---|---|---|
| `INDEX_COLUMN_SHARE` | 0.4 | src/stages/s6-reading-order.ts | the share of a column's lines, at least, that end in a page-number list after a comma, for an index column | fraction | W-67 | an index column ends nearly every line so (85–98%); entries turned over onto a second line leave about half; prose and tables rarely end a line ", 12" |
| `TABLE_CELL_MAX_WORDS` | 3 | src/stages/s16-floats.ts | a short table cell, lined up with the table's cells, has at most this many words | words | W-140 | a figure, a label or a name; a prose line in a column holds 6–12 |

**Changed.** W-139 (a run with full lines of words in two of its columns just above or below
is running text; reuses `FLOAT_PROSE_MIN_WORDS` / 2 and the prose test's 0.85 of a column's measure). W-140 (a header-only region under its caption grows; rows of short lined-up
cells are table rows despite one wide cell). W-67 (index columns split in S6 at a gap down to `COLUMN_NARROW_GUTTER_EM`, on
back-third pages, without W-24's characters per row). Reused: `COLUMN_NARROW_GUTTER_EM`,
`COLUMN_MIN_ROWS`, `COLUMN_MIN_SHARE`, W-67's back third, `TAB_GAP_EM`, `TABLE_ALIGN_TOL`, `SPACE_MIN_EM`.

**Overfitting audit.** One new round share; the gap floor, rows and character share are W-117's
and W-24's. The pages that moved come from five producers (two TeX book classes, a Sphinx
manual, a linguistics series, a textbook site), in two sets.

## WP-K: no lost content

**Causes.** The drop ledger (W-150) made every deliberate drop visible, and the checker counts
what is missing beyond it. The losses it found: a title page taken as a typographic cover
(W-151), a boxed Artifact summary in larger type and a cover set as Artifact (W-05), a slide
deck's wrapped titles taken as running heads (W-19), a cover title taken as a folio (W-18); the rest of the residue was the
checker's own (letter spacing, run-together words, broken text layers).

**Added.**

| Name | Value | File | Meaning | Unit | Rule | Origin |
|---|---|---|---|---|---|---|
| LEDGER_SAMPLE_MAX | 40 | src/constants.ts | drops listed with their text in the report | drops | W-150 | like REPORT_MAX_WARNINGS, a cap on report size |
| HEAD_WRAP_GAP | 1.5 | src/stages/s5-furniture.ts | a top-edge line within this many of its sizes over a like line wraps into it (no running head) | × line size | W-19 | a line pitch is 1.2–1.4 × size; a head's gap to the text is larger |
| PHRASE_SPACE_MIN_EM | 0.07 | src/stages/s2-characters.ts | on a page whose Thai signs are given twice, a space item after a sign is a space when its gap is this much wider than the line's letter-spacing | em | W-2097 | gaps inside words are within 0.05 em of the letter-spacing, printed spaces 0.08 em or more over it |
| LETTER_GAPS_MIN | 3 | src/stages/s2-characters.ts | gaps without a space item a line needs to measure its letter-spacing | gaps | W-2097 | the fewest with a middle one |
| CJK_WORD_CHARS | 2 | src/stages/s5-furniture.ts | characters that count as a word in a repeated line of Chinese or Japanese | characters | W-2095 | most words of both are one to three characters long |
| MARK_HEIGHT_TOL | 4 | src/stages/s5-furniture.ts | copies of a repeated text this close in height, from the top or the foot of the page, are at one height | pt | W-1760 | about half a small line: a stamp drifts by a point or two, a line in a paragraph moves by whole lines |
| DISPLAY_TYPE_RATIO (reused) | 1.5 | src/constants.ts | no folio in display type; page 1's display type stays | × B | W-18, W-05 | WP-F3's display-type limit |
| LEDGER_EDGE_SHARE | 0.1 | src/stages/s19-ledger.ts | the page's outer share, top and bottom, where a dropped line counts as at the edge | share of page height | W-150 audit | the same tenth as ARTIFACT_EDGE_SHARE |
| ledger text cut | 120 | src/stages/s19-ledger.ts | characters of a sampled drop's text | characters | W-150 | report size only |
| ARTIFACT_KEEP_MIN_SIZE | 0.8 | src/stages/s5-furniture.ts | an Artifact block kept as text is at least this share of the body size | share of B | W-05 | small print (notes, stamps) sits under 0.8 B; a boxed summary is at or over B |
| ARTIFACT_SENTENCE_MIN_WORDS | 4 | src/stages/s5-furniture.ts | an Artifact stack reads as a sentence with at least this many words | words | W-05 | WP-K2: "the gap has closed" has four; a label rarely does with lower-case words and a stop |
| ARTIFACT_SENTENCE_LONG_WORDS | 7 | src/stages/s5-furniture.ts | with no full stop, a cased stack of this many words, mostly lower case, is a sentence | words | W-05 | WP-K2: a statement cut by the band; labels are shorter |
| LINE_NUMBER_MIN_RUN | 5 | src/stages/s5-furniture.ts | a margin column of rising numbers is line numbers with this many or more | numbers | W-160 | WP-K2: fewer is a short list or a figure's ticks |
| LINE_NUMBER_MAX_STEP | 5 | src/stages/s5-furniture.ts | line numbers rise by at most this from one to the next (every line, or every fifth) | count | W-160 | WP-K2: numbering every line or every fifth line |
| LINE_NUMBER_ON_TEXT | 0.8 | src/stages/s5-furniture.ts | this share of a line-number column sits on text lines' baselines | share | W-160 | WP-K2: a number beside a blank line or a display now and then |
| LINE_NUMBER_GAP_EM | 0.5 | src/stages/s5-furniture.ts | line numbers lie this far outside the text block, and align within it | em of B | W-160 | WP-K2: half an em; margin numbers sit an em or more off |
| ARTIFACT_EDGE_SHARE | 0.1 | src/stages/s5-furniture.ts | top and bottom share of the page where Artifact blocks stay furniture | share of page height | W-05 | letterheads and running heads sit in the outer tenth; a round share |
| ONE_OFF_MIN_WORDS (added, WP-C) | 3 | src/stages/s5-furniture.ts | words (two letters or more) a one-page Artifact line at the page edge needs to be held as text | words | W-200 | the drop audit's bar for one-off furniture (DROP_UNIQUE_MIN_WORDS): a phrase, not a label |
| ARTIFACT_EDGE_SHARE (reused, WP-V) | 0.1 | src/stages/s5-furniture.ts (exported to s16-floats.ts) | Artifact lines inside this share at the top or bottom are no chart labels; their paths stay out of the clusters | share of page height | W-152 | the same edge as W-05; no new limit |
| DROP_SUSPICIOUS_WORDS | 25 | test/checks/checks.ts | one drop explaining more words is suspicious | words | W-150 audit | about two lines of prose; no furniture line is that long |
| DROP_REPEAT_PAGES | 3 | test/checks/checks.ts | a long drop printed on this many pages is furniture | pages | W-150 audit | the fewest pages a repeat says anything (W-19 asks for repeats too) |
| DROP_PAGE_MIN_WORDS | 10 | test/checks/checks.ts | a whole-page drop of fewer words is not flagged | words | W-150 audit | a sentence |
| DROP_PAGE_SHARE | 0.5 | test/checks/checks.ts | a whole-page drop is flagged when it is this share of the page's words | share | W-150 audit | most of the page |
| DROP_FRONT_MIN_WORDS | 3 | test/checks/checks.ts | body-size text dropped on page 1 or 2, flagged from this many words | words | W-150 audit | a title and author |
| DROP_UNIQUE_MIN_WORDS | 3 | test/checks/checks.ts | furniture printed on one page only, flagged from this many words | words | W-150 audit | a running head is rarely shorter |
| LOST_MIN_WORDS | 10 | dev-set judge (not public) | the judge's content-lost class needs this many unexplained words | words | judge | so a short file's single word is no loss |
| LOST_SHARE | 0.005 | dev-set judge (not public) | … and over this share of the PDF's words | share | judge | "a small share": half a per cent |
| float overlap (content-lost) | 0.5 | test/checks/checks.ts | a line with its middle height in a float and this share of its width inside is the picture's text | share of line width | content-lost | half: a display equation's row running on to its number |
| countable word | 2 letters | test/checks/checks.ts | content-lost counts words of two letters or more (one character for CJK/Thai) | letters | content-lost | lone letters are maths variables, split differently on each side |
| glued piece (content-lost) | 5 letters | test/checks/checks.ts | a missing piece this long that no EPUB word is, inside a drop's text with spaces taken out, is the drop's | letters | content-lost | shorter pieces are found inside any text by chance |
| MATH_SHORT_SHARE | 0.3 | test/checks/checks.ts | a PDF line with a maths sign and this share of one- or two-character pieces is maths-dense | share of pieces | content-lost | WP-K2: prose has few such pieces; inline maths has many |
| MATH_STREAM_MIN | 8 | test/checks/checks.ts | a maths line's letter run matched in the EPUB's letters, and a scrambled drop, need this many letters | letters | content-lost | WP-K2: shorter runs are found in any text's letters by chance |
| DROP_LETTERS_SHARE | 0.8 | test/checks/checks.ts | a drop holding this share of a PDF line's letters, in another order, explains that line | share of letters | content-lost | WP-K2: a side tab read in another order, a few letters overprinted away |
| word-like token | a vowel, one alphabet, two letters | test/checks/checks.ts | only unexplained tokens with a word's letters (Latin, Greek, Cyrillic) count toward the content-lost verdict | none | judge | maths symbol runs and table marks are no lost sentence |
| BOX_MIN_WIDTH_EM | 6 | src/stages/s6-boxes.ts | a side box is at least this wide | × the page's median type size | W-170 (WP-M) | a box of prose holds a few words a line; rules, bars and bullets are narrower |
| BOX_MIN_HEIGHT_EM | 2 | src/stages/s6-boxes.ts | … and at least this tall | × the page's median type size | W-170 (WP-M) | two lines of text; a one-line bar (a heading's tint) is no box of prose |
| BOX_MIN_LINES | 2 | src/stages/s6-boxes.ts | lines of two or more words inside a side box, at least | lines | W-170 (WP-M) | a tinted single line is a heading or a label, read in place |
| BOX_EDGE_GAP_EM | 0.6 | src/stages/s6-boxes.ts | where a box's edge cuts a line, the gap between the pieces is at least this | × the line's size | W-170 (WP-M) | a word space is 0.2–0.35 em; a gutter or a box's padding is an em or more |
| BOX_PAGE_SHARE | 0.6 | src/stages/s6-boxes.ts | a box over this share of the page's area is its backdrop | share of page area | W-170 (WP-M) | a page-sized fill sits behind everything; a sidebar or pull quote is a fraction of the page |
| banded-row test (W-170) | 1.5 em gap, 3 em tall | src/stages/s6-boxes.ts | a box with the same left and right edges this close above or below is a table's banded row, unless both are taller | × median type size | W-170 (WP-M) | as `stripeOf` in s16-floats.ts: banded rows are a line or two tall and touch; cards in a grid are taller |
| PICTURED_TEXT_MIN_SHARE | 0.3 | src/stages/s17-quality.ts | the book's text outside figure regions must hold this share of the words when figures hold the rest as lines | share of words | W-190 (WP-R) | the dev-set judge calls an EPUB under 30% of the PDF's words nearly empty |
| ORDER_SCRAMBLED_FRACTION | 0.5 | src/constants.ts | over this share of the PDF's follow-on line pairs out of order in the book, the W-84 split share that gives up is halved | share of line pairs | W-251 (WP-H) | the book reads out of order more often than in order; woven columns seen so far measure 0.05–0.52, clean books ≤ 0.03 |
| LIMIT_CHAIN_EM | 0.3 | src/stages/s3-lines.ts | a small run starting within this of a hanging sign's (or the last such run's) end is the sign's limit, for the sign's reach to its row | × the sign's size | W-213 (WP-D) | a limit is set tight after its sign (thin space or less); a word space is 0.25 em or more and the next word is full size |
| heading cut (W-210) | 2 words, display type | src/stages/s16-floats.ts | a line in display type with two or more words, touching no piece of a cluster, cuts the cluster | words; × B (DISPLAY_TYPE_RATIO) | W-210 (WP-D) | reuses DISPLAY_TYPE_RATIO; a one-word label in big type (a chart's big number) is the picture's |
| outdented run (W-211) | past the gutter's middle, 1 em clear | src/stages/s6-reading-order.ts | a run starting past a gutter's middle, an em or more after the run before it, is the right column's | gutter mid; × em | W-211 (WP-D) | a line across the page covers the gutter's middle; a hanging number sits well right of it |
| OUTLINE_SAME_PLACE | 2 | src/stages/s14-headings.ts | two outline entries of one title and page more than this apart in y are two places, not a repeated entry | × LP | W-230 (WP-F3), W-159 | new; a repeated bookmark points at the same spot (0 apart), an abstract's sub-head and the section of that name sit many lines apart |
| heading rows (W-230) | 3 rows | src/stages/s14-headings.ts | a heading in pieces joins up to 3 rows; a one-line piece overlapping the row before (a superscript) adds none | rows (= HEADING_MAX_LINES' value, the literal it replaced counted blocks) | W-230 (WP-F3), W-54 | changed: counted blocks before |
| LABEL_REACH_EM | 2 | src/stages/s6-reading-order.ts | a note label drawn over a line of words starts within this of the line's left edge to be read before it | × the line's size | W-220 (WP-E2) | a label overprinted on a note's first word sits over that word; a word or two in is still the start, a label further in is something else (a formula's script) |
| note label (W-220) | 1–4 digits or `* † ‡ §`, bracketed or bare; the line 3+ words of 3+ letters, starting with a letter | src/stages/s6-reading-order.ts | what counts as a label over a prose line | characters; words | W-220 (WP-E2) | note labels are short numbers or signs; a line of maths starting with a sign or holding few words is a formula, whose pieces keep left-edge order |
| WRAP_START_STEP | 1.3 | src/stages/s16-floats.ts | a line starts a table cell when the step from the line above in its column is this many times the column's own smallest step | × column's line step | W-240 (WP-G2) | a wrapped cell's lines follow at the column's own step (1.0×); a new row leaves a blank or a row gap of 1.4× or more |
| WRAP_SHORT_ROW_SHARE | 0.25 | src/stages/s16-floats.ts | at least this share of a wrapped table's rows (between its first and last row starts) hold fewer pieces than its head row | share of rows | W-240 (WP-G2) | running columns share their baselines (a few short rows at paragraph ends); wrapped cells end at different depths on most rows |
| wrapped-table run (W-240) | 3+ pieces 1.5 em apart; size ± 0.6 pt; step 2.5 × 1.2 × size | src/stages/s16-floats.ts | a wrapped table's head row and how far its run goes on | pieces; em; pt | W-240 (WP-G2) | reuses W-139's cell row and run step; 0.6 pt is W-139's column-text size test |
| MARKER_MAX_SIZE | 0.85 | src/stages/s5-furniture.ts | a page marker run drawn over its line is at most this share of the line's size | × line size | W-260 (WP-I) | new; margin page markers are set in small type (about half the text's size); a call in body type inside the line is a citation |
| MARKER_CLEAR_EM | 3 | src/stages/s5-furniture.ts | a page marker alone on its line stands this far from any other line on its row | × B | W-260 (WP-I) | new; a note's label sits a word space or a tab (1–2 em) from its note; a margin marker sits beside the text block |
| MARKER_MIN_COUNT | 5 | src/stages/s5-furniture.ts | fewer page markers than this in the book are none | markers | W-260 (WP-I) | new; as LINE_NUMBER_MIN_RUN: a few bracketed numbers say nothing of a sequence |
| MARKER_RISE_SHARE | 0.8 | src/stages/s5-furniture.ts | the share of steps from one page marker to the next (arabic and roman apart) that rise | share of steps | W-260 (WP-I) | new; as LINE_NUMBER_ON_TEXT: an old edition's pages rise through the book (a few read out of order beside a float); labels numbered per page or chapter restart |
| SIDE_PICTURE_MIN_EM | 3 | src/stages/s16-side-captions.ts | a picture or empty frame with a side caption is at least this wide and tall | × the page's median line size | W-261 (WP-I) | new; a picture is several lines tall; an icon or a rule is under an em or two |
| SHARED_MIN_LINES | 2 | src/stages/s16-side-captions.ts | a caption and column sharing one photograph's width each have at least this many lines | lines | W-261 | a repeated left edge distinguishes a column and a caption from isolated labels |
| SIDE_CAPTION_GAP | 1.5 | src/stages/s16-side-captions.ts | a side caption starts within this under its picture (or ends within it over it) | × the caption's size | W-261 (WP-I) | new; a caption sits a line's gap from its picture |
| SIDE_CAPTION_STEP | 1.6 | src/stages/s16-side-captions.ts | a side caption's lines follow within this | × the line's size | W-261 (WP-I) | the line step `findCaptions` uses for a caption's reach |
| SIDE_CAPTION_MAX_LINES | 4 | src/stages/s16-side-captions.ts | a side caption is at most this many lines | lines | W-261 (WP-I) | new; a short caption; longer blocks are judged as side columns by W-23 |
| SIDE_CAPTION_SMALLER_PT | 0.5 | src/stages/s16-side-captions.ts | the text beside a side caption is this much larger, at least; the caption's lines are at one size within it | pt | W-261 (WP-I) | as W-81's "smaller than the body" test (`size < bodySize - 0.5`) |
| CAPTION_INDENT_EM | 0.5 | src/stages/s16-floats.ts | a line this far right of the line under it, after a sentence's end, starts a paragraph and ends a caption's reach | × the caption's size | W-262 (WP-I) | new; a first-line indent is 1–2 em; lines of one caption start flush (a ragged left is under half an em) |
| MARKER_PAGE_SHARE | 0.25 | src/stages/s5-furniture.ts | page markers stand on at least this share of the book's text pages | share of pages | W-260 (WP-I) | new; an old edition's pages run through the whole reprint (one or more per page); a notes section's labels fill its last few pages |
| LIMIT_STACK_GAP_EM | 0.6 | src/stages/s3-lines.ts | a small run centred on a big operator in a line, starting within this under the sign's ink (or ending within it over its top), is the sign's stacked limit | × the sign's size | W-270 (WP-J) | new; TeX sets a stacked limit a thin space (0.1–0.3 em) from the sign; the next line's text is a line gap (over an em) away |
| LIMIT_STACK_OVERLAP_EM | 0.3 | src/stages/s3-lines.ts | how far a stacked limit's box may reach into the sign's ink and still count | × the sign's size | W-270 (WP-J) | new; the sign's ink is estimated from the row's axis (W-11), so a limit's box can reach a little into it |
| LOOSE_LIMIT_FOOT_EM | 0.4 | src/stages/s3-lines.ts | a loose (unmeasured) sign's upper limit ends within this of the sign's baseline (its top) | × the sign's size | W-270 (WP-J) | new; as above, the limit sits a thin space over the sign's top |
| LOOSE_LIMIT_UNDER_EM | 0.8–2.2 | src/stages/s3-lines.ts | a loose sign's lower limit starts this far under its baseline | × the sign's size | W-270 (WP-J) | new; a text-style sum is about 1 em tall, a display one 1.4 em, plus the gap and the limit's own ascent |
| LOOSE_SIGN_TOP | 0.05 | src/stages/s3-lines.ts | a loose sign's box is set to start this far over its baseline, so it hangs | × the run's height | W-270 (WP-J) | geometry only: W-11's hanging test wants under a quarter of the box over the baseline |
| SAME_POINT | 0.25 | src/extract/pdfjs.ts | runs starting within this of the nearest run to a text entry count as drawn at that same point; a shown one there keeps the entry | pt | W-282 (WP-K3) | new; a fake-bold overprint is offset by a few hundredths to 0.3 pt along one axis; a pasted copy of a line sits 0.7 pt and more away. Replaces the old ±1 pt rounded neighbourhood (about 1.5 pt) |
| PANEL_CAPTION_MIN_WORDS | 2 | src/stages/s16-floats.ts | a panel caption has at least this many prose words after its "(a)" label | words | W-300 (WP-L) | new; a panel label alone or with one variable name is a label of the plot; two words make a phrase |
| ROW_MATE_BASELINE_EM | 0.15 | src/stages/s16-floats.ts | a piece is on a display row's baseline within this of the larger size | × size | W-302 (WP-L) | new; F1 family: pieces of one row share the baseline exactly, a script sits 0.3 em and more off it |
| IN_ORDER_GAP | 2 | test/checks/checks.ts | words the EPUB may set between two of a hidden copy's words and still count as in order | words | W-301 (WP-L, checker) | new; inline maths pieces ("f W1,W2") split a caption's words in the EPUB |
| HIDDEN_COPY_MIN_WORDS | 2 | test/checks/checks.ts | a W-133 drop is tested as a hidden copy only with this many countable words | words | W-301 (WP-L, checker) | new; one word matches by chance anywhere |
| CENTRED_HEAD_INSET_EM | 2 | src/stages/s10-block-types.ts | a centred one-line item ends a flush list only when it starts this far right of the list's first item | × the item's size | W-290 (WP-F4) | new; a nested item sits 1 em deeper (listBlock), so twice that is clear of any nesting; a centred head in a column sits many ems in |
| ONE_OFF_MIN_WORDS (changed, WP-M) | 3 | src/stages/s5-furniture.ts | now also the words a one-off Artifact line inside the page's middle (any size) needs to be held as text; its stack-mates need one letter | words | W-200, W-310 | unchanged value; a chart's tick labels ("20 to 24") fall under it |
| RUNNING_HEAD_MIN_REPEAT, WATERMARK_MIN_FRACTION (reused, WP-M) | 3, 0.5 | src/constants.ts | W-310: a middle-of-page Artifact line printed on fewer pages than this, and under this share of the text pages, is one-off | pages, share | W-310 (as W-191) | no new limit: what repeats less than a running head is not furniture |
| NESTED_MIN_ROWS (WP-O) | 2 | src/stages/s6-reading-order.ts | a column region is ordered again on its own only with this many times COLUMN_MIN_ROWS lines | × COLUMN_MIN_ROWS | W-320 (WP-O) | new; derived from W-24's own minimum (two inner columns need COLUMN_MIN_ROWS rows each); fewer lines can hold no two columns |
| NESTED_MAX_DEPTH (WP-AB) | 2 | src/stages/s6-reading-order.ts | how many times a column found inside a column region is ordered again in turn (the page's regions, then their columns' columns) | levels | W-560 (WP-AB) | new; a spread's column holds at most one more column (a caption beside it); deeper levels only cut text that W-24 already judged |
| COLUMN_MIN_GUTTER_EM, COLUMN_NARROW_GUTTER_EM, COLUMN_MIN_ROWS (reused, WP-O) | 1.5, 0.8, 3 | src/constants.ts | W-320 runs W-23/W-24 unchanged inside a column; W-321 tests a gap's real width (not its 1 pt cells) against them | em, rows | W-320, W-321 | no new limit; W-321 removes a hidden up-to-2 pt shortfall of the cell count |
| SCAN_PAGE_MAX_FRACTION (reused, WP-P) | 0.2 | src/constants.ts | W-91 no longer counts a scanned page between two pages that draw their text | share of text-bearing pages | W-91, W-340 | unchanged value; no new limit: the test is the page's neighbours |
| HEADING_MAX_WORDS, OUTLINE_TITLE_MATCH (reused, WP-P) | 20, 0.8 | src/constants.ts | W-341: the most words of the block below a label that may join it as its title, and the match it needs with the rest of the entry's title | words, Dice score | W-341 (as W-54) | no new limit |
| namesPage word length (WP-P, checker) | 3 | test/checks/checks.ts | a contents entry's words of this many letters or more must all be absent from its page for it to count as a page bookmark | letters | checker (nav-on-heading) | new; shorter words ("de", "of", "le") are printed on any page |
| CONTENTS_COLUMN_MIN_ENTRIES (WP-Q2) | 2 | src/constants.ts | a gap splits a contents block into columns only when each side holds this many entries of its own | entries | W-360 (WP-Q2) | new; one entry beside a gap can be a stray number or header; two make a column of entries |
| CONTENTS_PROSE_WORDS (WP-Q2) | 4 | src/constants.ts | a row of this many words counts as prose when telling an editorial column (or paragraph) on a contents page from the contents | words | W-360 (WP-Q2) | new; a label column ("Chapter 1", "Part II") has two or three words a row; a prose line has eight or more |
| CHART_LINE_MIN_EM (WP-Q2) | 4 | src/stages/s16-floats.ts | the width a stroked non-rule path needs to count as a chart's data line among gridlines | × B | W-361 (WP-Q2) | new; a tick mark or arrowhead is under 1 em; a data line runs most of the plot |
| RULE_ON_TOL_PT (WP-Q2) | 1.5 | src/stages/s16-floats.ts | how near a stroke's top and bottom must sit to rules to be a cell's or table's frame, not a data line | pt | W-361 (WP-Q2) | new; equal to RULE_MAX_THICK_PT, the thickness a rule may have |
| PIECE_SIZE_DIFF (WP-R2) | 0.15 | src/stages/s6-boxes.ts | a piece cut from a line takes its own size when it differs from the line's by more than this share | share of the larger size | W-380 | new; the same share as W-84's FOLLOW_ON_SIZE_TOL (two lines of one size) |
| PULL_MIN_SIZE (WP-R2) | 1.4 | src/stages/s6-boxes.ts | a pull quote's type is at least this many times the page's median size | × median size | W-381 | new; well over body variation (1.0–1.15) and under common display sizes (1.5–2×) |
| PULL_MIN_LINES, PULL_MIN_WORDS (WP-R2) | 2, 4 | src/stages/s6-boxes.ts | a pull quote's lines and words, at least | lines, words | W-381 | new; as W-170's BOX_MIN_LINES; a one-line big line is a heading |
| PULL_MAX_STEP (WP-R2) | 2 | src/stages/s6-boxes.ts | successive lines of one quote sit at most this many of their size apart | × size | W-381 | new; a line pitch is 1.1–1.5 × size |
| PULL_WRAP_EM (WP-R2) | 3 | src/stages/s6-boxes.ts | the wrapped text runs on over the quote's width within this many ems plus the quote's height above or below it | em of the page | W-381 | new; the runaround clearance is up to about the quote's height |
| BIG_LABEL_RATIO (WP-R2) | 2 | src/stages/s6-reading-order.ts | a label this many times a line's size, set over it, is a line of its own | × size | W-382 | new; a superscript or a run of mixed body sizes is under 1.5× |
| SAME_LEFT_TOL (reused, WP-R2) | — | src/constants.ts | W-383: two lines end at the same right edge | pt | W-383 | no new limit |
| GRID_PAGE_WIDE, COLUMN_CROSS_FACTOR, FLUSH_TOL_EM, COLUMN_MIN_ROWS, COLUMN_NARROW_GUTTER_EM (reused, WP-R2) | — | src/stages/s6-reading-order.ts, src/constants.ts | W-384: which lines count as crossing a grid gutter, how many rows make it lie inside a column, a flush column edge, and the page's gap | — | W-384 | no new limit |
| COLUMN_MIN_ROWS, COLUMN_MIN_CHARS_PER_ROW, COLUMN_NARROW_GUTTER_EM (reused, WP-R2) | — | src/constants.ts | W-385: a short column inside a gap, and the gutters each side of it | — | W-385 | no new limit |
| COLUMN_NARROW_GUTTER_EM, COLUMN_MIN_ROWS (reused, WP-T) | 0.8, 3 | src/constants.ts | W-421: for the flush test a gap is as wide as the median row leaves it (over at least this many rows) | em, rows | W-421 | no new limit |
| SPAN_CHAIN_SIZE (WP-T) | 1.3 | src/stages/s6-reading-order.ts | a piece this many times the page's median size is display type, and spans with a spanning piece of its title | × median size | W-422 | new; above body variation (1.0–1.15), under PULL_MIN_SIZE so a deck title at 1.3× in pieces counts |
| SPAN_CHAIN_GAP (WP-T) | 0.5 | src/stages/s6-reading-order.ts | the farthest a title's piece may sit from a spanning piece of it | × the piece's size | W-422 | new; the letters and words of one title sit under half their size apart |
| COLUMN_CROSS_FACTOR (reused, WP-T) | 0.15 | src/constants.ts | W-423: a block whose rows run through the page's gutters in more than this share keeps its own gutters | share of rows | W-423 | no new limit |
| SAME_SIZE_TOL, PULL_MAX_STEP, PULL_WRAP_EM, PULL_MIN_LINES, PULL_MIN_WORDS (reused, WP-T) | 0.05, 2, 3, 2, 4 | src/constants.ts, src/stages/s6-boxes.ts | W-424: type over SAME_SIZE_TOL off the body size is an inset's; its lines' step, the wrap reach and its size as for W-381; it takes in whole lines within 0.5 em of its width (as W-381's 0.5 em row slack) and joins paragraphs overlapping by half their width, within 15 % in size (as W-381's stack test) | — | W-424 | no new limit |
| INDEX_ALPHA_MIN_ENTRIES (WP-S2) | 8 | src/constants.ts | main entries a leader-dot page needs before its alphabetical order is judged | entries | W-400 | new; a third of a usual index page's 25-40 main entries, more than any contents page's run of chapters that start in order by chance |
| INDEX_ALPHA_SHARE (WP-S2) | 0.85 | src/constants.ts | share of consecutive main entries whose first letter does not go back | share of pairs | W-400 | new; an index is sorted (misses come from symbols and cut entries); chapter titles in order of reading are near 0.5 |
| INDEX_BACK_SHARE (WP-S2) | 2/3 | src/stages/s16-contents.ts | a leader-dot index is looked for past this share of the pages | share of pages | W-400 | the back third of W-67 |
| NOTE_MIN_WORDS (WP-S2) | 6 | src/stages/s5-furniture.ts | words a piece beside a folio needs before a closing full stop makes it a sentence | words | W-403 | new; under RUNNING_HEAD_MAX_WORDS, above a short title that ends in an abbreviation |
| ARTIFACT_SENTENCE_MIN_WORDS, ARTIFACT_SENTENCE_LONG_WORDS (reused, WP-S2) | 4, 7 | src/stages/s5-furniture.ts | W-402: a repeated line reads as text with this many words and a full stop, or this many words | words | W-402 | no new limit (W-05's reading of a sentence, without its case test) |
| LEDGER_EDGE_SHARE (reused, WP-S2) | 0.1 | src/stages/s19-ledger.ts | W-402: a repeated line clear of this outer share is in the text flow | share of page height | W-402 | no new limit |
| CONTENTS_MATCH_MIN (changed, WP-S2) | 0.6 | src/constants.ts | now sets only the contents-unlinked warning; the page is kept either way | share | W-401 | no new limit |
| LINK_LAYER_SHARE (WP-U) | 0.2 | src/stages/s14-headings.ts | share of an outline's entries that are web or mail addresses for the whole outline to be the PDF's links | share of entries | W-440 | new; a section outline has no address titles at all, a link outline about a third; with at least OUTLINE_MIN_ENTRIES of them |
| HEADING_SIZE_RATIO (reused, WP-U) | 1.15 | src/constants.ts | W-441, W-444: a line in heading type | × body size | W-441, W-444 | no new limit; W-441's two line pitches and one em at the left edge are W-54's "just under" |
| W-443 tolerances (WP-U) | 0.25, 0.1, 0.15 | src/stages/s3-lines.ts | a lone first letter's baseline, size and gap to the rest of its line | × its size | W-443 | the W-107 drop-cap tolerances (baseline 0.25 em); 0.15 em is under a word space |
| PICTURED_PAGES_MAX_FRACTION (WP-V) | 0.5 | src/constants.ts | pages kept as pictures (W-121/W-92 broken text, W-84 scrambled) stay under this share of the pages with text; more, and the book gives up as before | share of pages with text | W-450 | new; among the books that gave up on W-121 or W-92 on the open sets, the pages failing alone were 21% of one book and 76% or more of every other (most 85–100%) |
| ORDER_PAGE_MIN_BROKEN (WP-V) | 10 | src/constants.ts | a page is scrambled with at least this many broken follow-on pairs of prose lines | pairs | W-450 | new; dev + wide, 65,874 pages: of the pages taken, 92% are judge-serious (8+ broken joins); at 8 81%, at 9 90% |
| ORDER_PAGE_SCRAMBLED_FRACTION (WP-V) | 0.1 | src/constants.ts | … and over this share of the page's prose pairs | share of pairs | W-450 | new; between 0.1 and 0.2 the pages taken change by 5 of 61; keeps a moved float on a long page out |
| ORDER_PAGE_SERIOUS_BROKEN (WP-V) | 8 | src/constants.ts | in a book W-84 gives up on, a page with this many broken prose pairs is pictured, whatever their share | pairs | W-450 | new; the judge's line for a page read seriously out of order; the alternative is the whole book as the PDF |
| PROSE_LINE_WORDS (WP-V) | 4 | src/stages/s17-quality.ts | a line of prose for W-450's pair count has this many words of two letters or more | words | W-450 | new; the judge's word-order test reads 4 words each side of a join; maths and table pieces draw their runs in any order |
| PAGE_PICTURE_PAD_PT (WP-V) | 6 | src/stages/s16-page-pictures.ts | margin round a page picture's content | pt | W-450 | new; layout only |
| BACKGROUND_SHARE (WP-V) | 0.9 | src/stages/s16-page-pictures.ts | a path covering this share of the page is its background, left out of the picture's box | share of page area | W-450 | new; a page fill covers it all, a box or rule much less |
| CONTENTS_MOST_SHARE (WP-X) | 0.5 | src/stages/s16-contents.ts | a run of contents pages over this share of the pages with text, matching under CONTENTS_MATCH_MIN of its entries, is the book itself (a catalogue or index), not its contents: its text stays | share of pages with text | W-480 | new; a book's own contents is a few pages of it; half is the plain line between "part of the book" and "the book" |
| CONTENTS_MOST_PAGES_MIN (WP-X) | 3 | src/stages/s16-contents.ts | … and at least this many pages, so a two-page leaflet with a contents page is not judged by share | pages | W-480 | new; keeps the share test off very short documents |
| DROPCAP_REST_BASELINE_EM (WP-X) | 0.1 | src/stages/s3-lines.ts | W-443's line takes a lone first letter back only when its first run sits within this many of the letter's size of the letter's baseline | em of the letter's size | W-481 | new; a subscript or superscript sits 0.15 em or more off (SUPSUB_MIN_SHIFT_EM's scale); a word's rest shares the baseline |
| WORD_EDGE (WP-X) | 2 letters | src/stages/s6-reading-order.ts | a row counts for W-421's gap only when the last word before the gap and the first after it hold two letters in a row | letters | W-482 | new; tells words from table numbers and lone symbols; not a tuned count |
| SPELLING_MIN_LETTERS (WP-Y) | 6 | src/stages/s14-headings.ts | W-54 counts two words of this many letters or more that differ by one letter as one word spelt two ways | letters | W-502 | new; in shorter words one letter is often the whole difference ("Part 1"/"Part 2" are numbers, "Notes"/"Notas", "form"/"from") |
| SIDE_BLOCK_ROWS (WP-Z) | 0.7 | src/stages/s6-reading-order.ts | a side block has a line beside at least this share of the fuller side's rows over its own height; and this share of the fuller side's lines there must be running text | share of rows | W-520 | new; a box of running text fills its height line by line; labels and terms beside an entry's first row only do not |
| SIDE_RUN_ON_MIN (WP-Z) | 2 | src/stages/s6-reading-order.ts | a side block's line ends run on into a lower-case line at least this many times | line pairs | W-520 | new; one run-on can be chance |
| SIDE_RUN_ON_SHARE (WP-Z) | 0.5 | src/stages/s6-reading-order.ts | … and at this share of its line pairs, at least | share of line pairs | W-520 | new; running text wraps mid-sentence on most lines, a label column never does |
| THROUGH_EM (WP-Z) | 1 | src/stages/s6-reading-order.ts | a run goes through a gutter when it reaches this far past each side | em | W-521 | new; a line ending just inside the next column's edge is a caption reaching in, not a line across |
| COLUMN_LINE_SHARE (WP-Z) | 0.5 | src/stages/s6-reading-order.ts | a line inside one column and this share of its width, or more, is the column's own line; a row with one crosses nothing | share of column width | W-521 | new; half the column tells a body line from a short label or number |
| PROSE_WORDS (WP-Z) | 2 | src/stages/s6-reading-order.ts | a side block's run-on pair counts only when both lines hold this many words of two letters or more | words | W-520 | new; code tokens, one-word cells and glosses have fewer; a narrow box's line holds two or more |
| ENTRY_PAGE_NUMBER_SLACK (WP-AA) | 2 | src/stages/s14-headings.ts | a number opening an outline entry is the page's number when it is within this many of the place of the page it points at | pages | W-542 | new; a cover and an insert move a magazine's printed numbers one or two off the PDF's |
| ENTRY_PAGE_NUMBERS_MIN (WP-AA) | 3 | src/stages/s14-headings.ts | entries opening with their page's number before W-542 reads the outline's numbers as page numbers | entries | W-542 | new; one or two may be section numbers that happen to sit on their page |
| DIAGRAM_LINK_EM (WP-AD) | 0.6 | src/stages/s16-diagrams.ts | a connector touches a text box, or another connector, when it comes this close | × B | W-600 | new; an arrowhead stops a hair short of its box, the dashes of a dashed line sit under half an em apart |
| DIAGRAM_MIN_BOXES (WP-AD) | 3 | src/stages/s16-diagrams.ts | a diagram links at least this many text boxes | text boxes | W-600 | new; two linked boxes may be a callout and its pointer |
| DIAGRAM_CELL_GAP_EM (WP-AD) | 0.4 | src/stages/s16-diagrams.ts | text boxes closer than this are a table's cells, not a diagram's boxes | × B | W-600 | new; a diagram spaces its boxes for its arrows, a shaded table's cells touch or share a hairline |
| DIAGRAM_MAX_LOOSE_SHARE (WP-AD) | 0.5 | src/stages/s16-diagrams.ts | a diagram's words outside its text boxes (containers' own lines included) stay at or under this share of all its words | share of words | W-600 | new; a flow chart's loose labels ("Yes", "No", a page number) are a few words beside its boxes' sentences, a map's legend list outweighs its one- or two-word tags |
| DIAGRAM_PROSE_WORDS (WP-AD) | 6 | src/stages/s16-diagrams.ts | a line outside the boxes with this many words, at the body size, is running text: no diagram | words | W-600 | new; a chart's loose labels ("Yes", "No", "Stage 2") are shorter |
| GRID_MIN_ROWS (WP-AD) | 3 | src/stages/s16-diagrams.ts | a ruled grid has at least this many rows with text on both sides of an inner divider | rows | W-601 | new; a framed two-column page or a box with a side gloss has one or two |
| GRID_MIN_FILLED_SHARE (WP-AD) | 0.5 | src/stages/s16-diagrams.ts | at least this share of a ruled grid's cells hold text | share of cells | W-601 | new; a table's blank cells (a corner, a missing value) are a few, a street map's blocks are nearly all empty |
| COLUMN_RULE_COVER (WP-CF) | 0.9 | src/stages/s16-diagrams.ts | a column-ruled grid's inner dividers run down, and two of its level rules run across, at least this share of its box | share of the box's height or width | W-1245 | new; a column rule drawn a row at a time covers nearly all of it, a divider under only part of a table (a split header) does not |
| COLUMN_RULED_MIN_DIVIDERS (WP-CF) | 2 | src/stages/s16-diagrams.ts | a column-ruled grid has at least this many inner dividers (three columns) | dividers | W-1245 | new; a framed page of two columns, or a box with a side gloss, has one |
| HEAD_MAX_WORDS (WP-AD) | 6 | src/stages/s16-tables.ts | a first-row cell of this many words (of three letters or more), ending at a stop, makes the row data, not a header | words | W-602 | new; column headings are short labels without a full stop |
| SERIES_MARKER bounds (WP-AE) | 1–3 digits; roman 2–6 letters | src/stages/s9-paragraphs.ts | a series marker is a number of up to three digits, one letter, or two to six roman letters, after an optional capitalised word and bracket | characters | W-620 | new; three digits cover any printed list, and one roman letter is read as a letter (i, v, x follow h, u, w) |
| WRAP_RUN_MIN (reused, WP-AE) | 4 | src/stages/s9-paragraphs.ts | lines running past a strong measure at the text's left or indent that make a wider measure, which then wins | count | W-621 | reused; the same count that makes a wrap run makes the run past it, and the narrow measure needs that many lines at the column's left |
| ORPHAN_LINES (reused, WP-AE) | 5 | src/constants.ts | body ending within this many line pitches above the notes zone fills the page (not short) | line pitches | W-623 | reused; the short-page test's own distance, measured to the notes instead of the page bottom |
| FIT_SLACK_EM (reused, WP-AE) | 0.25 | src/constants.ts | W-622's room against L2's own right edge uses the same next-word slack | × body size | W-622 | reused |
| SAME_SIZE_TOL (reused, WP-AF) | 0.05 | src/constants.ts | a block whose median line size differs from the held paragraph's by more than this share is set apart from it; N must be within it of P | share of the larger size | W-640 | reused; W-28's own test of one type size |
| ORPHAN_LINES (reused, WP-AF) | 5 | src/constants.ts | P's column is full when P ends within this many LP of the first set-apart line below it in its column | line pitches | W-640 | reused; W-47's full-column distance, measured to the box instead of the body bottom |
| obstacle size (reused, WP-AF) | 2 LP × 2 em | src/index.ts | an image this size or larger makes a page "pictured" for W-641 | LP, em | W-641 | reused; S9's wrap-obstacle size (W-34) |
| SAME_SIZE_TOL (reused, WP-AF) | 0.05 | src/constants.ts | a note running over a page (W-74) must be smaller than the page's other text by more than this share | share of the size | W-642 | reused |
| CASELESS_MIN_SHARE (WP-AG) | 0.25 | src/stages/s2-smallcaps.ts | share of a font's words of 4+ letters that flip from lowercase to a capital inside before its case is taken as noise | share of words | W-664 | new; broken small-caps fonts measured 0.37–1.0 on a dev set, body and heading fonts 0.00–0.09 (law books full of "EuGH", "BVerfG" at 0.02) |
| CASELESS_MIN_WORDS (WP-AG) | 10 | src/stages/s2-smallcaps.ts | fewest flipping words for W-664 | words | W-664 | new; a few names in a small display font ("McLean", "iPhone") never make it caseless |
| SUPSUB_MIN_SHIFT_EM (reused, WP-ES) | 0.1 | src/constants.ts | largest baseline separation between touching runs whose letters may count as one word for caseless small caps | × larger run size | W-664 | reuses W-12’s script shift |
| raised note marker digits (WP-AG) | removed (WP-AT) | src/stages/s8-footnote-zones.ts, src/stages/s15-footnotes.ts | most digits of a superscript note number at a note line's start | digits | W-666 | changed (was 3); books numbered through past 999; plain numbers stay at 3; WP-AT: removed, a raised number of any length is a marker |
| CHAPTER_KEY_SHARE (WP-AG) | 0.5 | src/stages/s14-headings.ts | share of a style key's headings that open with a chapter label (and at least 2) for the key to rank first among keys of its size | share of headings | W-667 | new; half: a chapter key may also hold an untitled "Introduction" or "Conclusion" |
| PEER_TITLE words (WP-AG) | 1–3 | src/stages/s14-headings.ts | words in every heading of a key above the chapter key for it to share the chapters' level | words | W-667 | new; front and back matter heads ("Table des matières", "About the Author"); a part title carries a number |
| HANG_MIN_LINES (WP-AG) | 2 | src/stages/s15-footnotes.ts | fewest unmarked note lines off the margin for a zone to have a hanging edge | lines | W-668 | new; one wrapped note is no pattern |
| HANG_SHARE (WP-AG) | 0.6 | src/stages/s15-footnotes.ts | share of a zone's unmarked lines that start off the margin, and of those at one x, for a hanging edge | share of lines | W-668 | new; a first-line-indent zone has its paragraph openers as a minority |
| HANG_MIN_ZONES (WP-AG) | 3 | src/stages/s15-footnotes.ts | fewest note zones with their own hanging edge for the book's edge to apply to short zones | zones | W-668 | new; a pattern seen on three pages |
| TITLE_RUN_ON_PITCH (WP-AI) | 1.5 | src/stages/s14-headings.ts | largest baseline step between two lines of one title for a heading below a labelled title to be its rest | × the title's size | W-706 | new; display titles are set at 1.1–1.3 × their size, a subtitle or section head sits a line or more further |
| W-702 reach (WP-AI) | 2 × max(PP, LP, title size, label size) | src/stages/s14-headings.ts | farthest a display title's top may sit below a chapter word label's baseline | pt | W-702, W-44 | new; derived from the label's and title's own sizes ; **removed in WP-AL** under a chapter word label (W-764): the title is the next block on the page wherever it sits |
| SPREAD_MARGIN (WP-AG) | 0.1 | src/extract/pdfjs.ts | how near a bookmark moved to its facing page must land to an on-page bookmark's left x for the book to read as spreads | share of page width | W-663 | new; mirrored margins differ by a few percent, a stray anchor lands a quarter width away |
| facingPage half width (WP-AG) | 0.5 | src/extract/pdfjs.ts | a destination x more than this share of the page width off the page's side names the facing page | × page width | W-663 | new; a spread puts the facing page a whole width away, a point in the margin is well inside half |
| GLYPH_ORDER_OFFSET (WP-AJ) | 29 | src/extract/pdfjs.ts | glyph n of the standard TrueType order draws the character n + 29 (glyph 3 the space, 97 the "~"); the printable range read in that order is U+0021–U+0061, the control codes U+0003–U+001F | code points | W-721, W-722 | new; the format's own glyph order, not tuned |
| BLOCK_GAP (WP-AJ) | 0.5 | src/script/vertical.ts | a piece without CJK letters lying more than this × its size past the ends of a vertical page's lettered columns is not set in a column; pieces within this of each other along one column run on as one | × size | W-723 | new; pieces set in one column touch (pitch about 1 em, gap near 0), a page number sits a line or more past the columns' foot; a blank cell (about 1.2 em) is bridged only by the full-width rule, not by this gap |
| PULL_CREDIT_LINES (WP-AK) | 2 | src/stages/s6-boxes.ts | most credit lines (name, then role or institution) a quote in display type takes from under it | lines | W-742 | new; a credit is a name and at most one more line |
| STRONG_END (WP-AK) | . ! ? … : ; and CJK, Devanagari, Arabic stops | src/stages/s9-paragraphs.ts | marks at a line's end that let a new left end the segment (W-740) and a short line end the paragraph (W-741) | characters | W-740, W-741 | new; not a dash, which may close an aside mid-sentence |
| COVER_PHOTO_SHARE (WP-AK) | 0.5 | src/constants.ts | page 1 drawn whole as the cover keeps its pictures out of the text when its largest picture covers at least this share of the page | share of page area | W-743 | new; a cover photo under a masthead fills most of the page, a figure on an article's first page a quarter or less; step 1 takes 0.8 (COVER_IMAGE_AREA) |
| TRACKING_MIN_EM (WP-AL) | 0.05 | src/extract/tracked.ts | letter gap (lower quartile of character spacing plus pen moves between letters, at most the character spacing) at or above which a text operator is tracked: its letters were spread, and pdf.js's spaces between them are no word spaces | em | W-760 | new; normal text sets 0 to 0.02 em, letter-spaced display lines 0.1 em and more; measured whole in the same round |
| TJ space move (WP-AL) | −150 (0.15 em) | src/extract/tracked.ts | a gap between two letters this much wider than the operator's letter gap draws a word space | 1/1000 em | W-760 | new; a word space is 0.2–0.33 em, kerning moves under 0.1 em; relative to the letter gap in the same round |
| MAX_PLACES (WP-AL) | 50 | src/extract/tracked.ts | most occurrences of an item's letters on a page that W-760 still checks against the drawn stream; past it the item is left as it is | occurrences | W-760 | new; a cost bound, not a quality limit: short common items ("a", "de") are left as pdf.js spaced them |
| LABEL_TITLE_MAX_WORDS (WP-AL) | 2 × HEADING_MAX_WORDS | src/stages/s14-headings.ts | most words of a title under a chapter word label (W-764), of a title joined from two heading blocks (W-766), and of a title over several blocks or after bylines (W-770) | words | W-764, W-766, W-770 | new; derived from HEADING_MAX_WORDS: press titles under a label run to two or three lines |
| CONTENTS_FRONT_SHARE (WP-AL) | 0.1 | src/stages/s14-headings.ts | a contents title counts as the book's contents page (W-765) only on a page before the larger of FRONT_MATTER_PAGES and this share of the pages | share of pages | W-765 | new; front matter is the first few pages; a contents title in a back-of-book index or an appendix must not make the whole book front matter |
| RUNNING_TEXT_WORDS (WP-AL) | 2 × HEADING_MAX_WORDS | src/stages/s14-headings.ts | a paragraph longer than this is running text: a page with one is no title page (W-765) | words | W-765 | new; derived from HEADING_MAX_WORDS; an imprint or dedication line is shorter |
| MAX_BYLINES (WP-AL) | removed (WP-AT) | src/stages/s14-headings.ts | most byline blocks W-770 skips between a chapter label and its title | blocks | W-770 | new; one block per author line, edited volumes list one to three; WP-AT: removed, the page and LABEL_TITLE_MAX_WORDS bound the run |
| TITLE_BLOCKS (WP-AL) | removed (WP-AT) | src/stages/s14-headings.ts | most blocks in a row W-770 joins into one title under a label | blocks | W-770 | new; a title in large capitals, a subtitle, a third line at most; matched against the outline's title, so a looser bound adds no false joins; WP-AT: removed, the page and LABEL_TITLE_MAX_WORDS bound the run |
| LEADER_ENTRY (WP-AL) | 4 dots, then a number of 1–4 digits | src/stages/s14-headings.ts | a paragraph ending in this many leader dots or more and a page number is a contents line; a page after the contents page where two or more, and at least half, of the paragraphs are such lines continues the contents (W-765) | dots, digits | W-765 | new; leaders run to dozens of dots, an ellipsis is three |
| OWN_MEASURE_LINES (WP-AM) | 2 | src/stages/s9-paragraphs.ts | other lines of a segment, at L1's left, whose widest sets the segment's own measure for W-783 | count | W-783 | new; one other line is no measure (a two-line note) |
| COLUMN_MIN_CHARS_PER_ROW (reused, WP-AM) | 15 | src/stages/s6-reading-order.ts | at half an em each, the room within which two grid gutters are rivals (W-780) | characters | W-780 | reused; as detect's room for an added gutter |
| COLUMN_CROSS_FACTOR (reused, WP-AM) | 0.15 | src/constants.ts | share of the rows that reach into a thin run at the text's edge that may cover a gap inside it (W-781); share of the page's rows past which a rival grid gutter is crossed (W-780) | share of rows | W-780, W-781 | reused |
| COLUMN_MIN_ROWS (reused, WP-AM) | 3 | src/constants.ts | lines on each side of a W-781 gap that share some height with a line on the other side | count | W-781 | reused; as W-23 asks of a gutter |
| SIDE_TEXT_MIN_LINES | 4 | src/stages/s16-floats.ts | a block of running text inside a figure's area has at least this many lines | lines | W-822 | new (WP-AO); W-681's 3 lines plus one, as the first and last may be a label and a short end |
| SIDE_TEXT_PITCH | 1.6 | src/stages/s16-floats.ts | the block's baselines are under this × the lines' size apart | × size | W-822 | new (WP-AO); as growOverLabels' 1.6 LP paragraph-line test (WP-O2) |
| SIDE_TEXT_LINE_WORDS | 3 | src/stages/s16-floats.ts | each inner line of the block holds at least this many words of two letters or more | words | W-822 | new (WP-AO); a label is 4 words or fewer in growOverLabels, a small-type prose line holds 4 or more |
| FLOAT_MIN_WIDTH_EM, FLOAT_MIN_HEIGHT_EM (reused, WP-AO) | 4, 2 | src/constants.ts | a figure whose crop the page's text cuts below this × B wide or tall is a backdrop strip and is not made | × B | W-821 | reused; a figure cluster's least size |
| REPEAT_IMAGE_POS_TOL (reused, WP-AO); half the page height | 2 pt; 0.5 | src/stages/s5-furniture.ts | a line on a repeated band lies inside the image within this; the band image is under half the page high (a band, not a background) | pt; × page height | W-823 | reused W-21 tolerance; one half, a natural split between a strip and a page background |
| REPEAT_RULE_MIN_PAGES, REPEAT_RULE_EDGE_SHARE, 1.5 pt, a third (reused, WP-AQ) | 3; 0.1; 1.5 pt; 1/3 | src/constants.ts, src/stages/s16-floats.ts | W-862's test turned a quarter: an upright rule as thin, a third of the page tall, in the outer tenth of the page's width, repeated on 3 pages, is a side of a page border | pages; × page width; pt; × page height | W-873 | reused W-862 limits (WP-AQ) |
| 0.9 × page area (reused, WP-AQ) | 0.9 | src/stages/s16-floats.ts | an image over this share of the page is its backdrop photo, and shadings on that page are effects on it | × page area | W-874 | reused W-114's full-page image limit |
| CAPTION_MAX_GAP_LP (reused, WP-AQ later) | 2 | src/constants.ts | a drawing starting this many line pitches or less under the rule below a caption is what the caption heads, so the rule stack is cut there | × LP | W-875 changed | reused the caption gap limit; the 3 pt stack tolerance (W-114) widens the rule's extent |
| FLOAT_TINT_THIN_EM (reused, WP-AQ) | — | src/stages/s16-floats.ts | a chart grid's mark is a piece taller than this (or than it is wide): no thin level rule | × B | W-864 (changed) | reused tint limit |
| REPEAT_RULE_MIN_PAGES | 3 | src/constants.ts | a rule at the same place on this many pages or more is a header or footer rule | pages | W-862 | new (WP-AQ); the least count that is a repeat and not a pair of facing pages |
| REPEAT_RULE_EDGE_SHARE | 0.1 | src/constants.ts | such a rule lies in this outer share of the page's height | × page height | W-862 | new (WP-AQ); as ARTIFACT_EDGE_SHARE (S5's furniture band) |
| REPEAT_IMAGE_POS_TOL (reused, WP-AQ); 1.5 pt; a third of the page width | 2 pt; 1.5 pt; 1/3 | src/stages/s16-floats.ts | a repeated rule's margins and edge distance agree within the tolerance; a rule is at most 1.5 pt thick (as RULE_THICK in s16-tables.ts) and a third of the page wide or more | pt; pt; × page width | W-862, W-864 | reused W-21 tolerance and the tables' rule thickness |
| FLOAT_EDGE_RULE_APART_LP | 0.5 | src/constants.ts | a rule at a figure's top or bottom this many line pitches or more from the rest of it, and a body size wider on a side, leaves the figure | × LP | W-863 | new (WP-AQ); half a line: a plot's own axis touches its marks, a notes rule sits a line's white away |
| FLOAT_GRID_MIN_LINES | 3 | src/constants.ts | grid lines (W-864) and tick labels (W-867) this many or more | lines | W-864, W-867 | new (WP-AQ); the least count that has a spacing to compare |
| FLOAT_GRID_EVEN_RATIO | 1.15 | src/constants.ts | the largest gap between grid lines or tick labels over the smallest | ratio | W-864, W-867 | new (WP-AQ); grids are drawn evenly; 15% leaves room for rounding of small gaps |
| FLOAT_AXIS_REACH_EM | 2.5 | src/constants.ts | a column of tick labels this far or less beside a chart is its value axis | × B | W-867 | new (WP-AQ); a tick label of three or four figures plus the gap to the axis |
| 0.98 × page width (W-869) | 0.98 | src/stages/s16-floats.ts | a fill this wide or wider is a page-wide backdrop band | × page width | W-869 | reused W-114's whole-page fill share |
| 0.9 × rules' width (W-872) | 0.9 | src/stages/s16-floats.ts | fills in one row of a ruled table covering this share of its width are a shaded row, not bars | × rules' width | W-872 | new (WP-AQ); a row's cell fills tile it, less the gaps between cells |
| 0.8 × size (W-867) | 0.8 | src/stages/s16-floats.ts | tick labels at least this × their size apart | × size | W-867 | new (WP-AQ) |
| 1.6 × size (W-866) | 1.6 | src/stages/s16-floats.ts | a line this close under a non-label line of its size carries it on | × size | W-866 | reused growOverLabels' 1.6 paragraph-line pitch (WP-O2) |
| HANG_MIN_PAIRS (WP-AN) | 2 | src/stages/s7-statistics.ts | fewest hanging pairs (a full line at the region's left, then a line further right) at one offset for that offset to be the region's hanging indent | count | W-800 | new; one wrapped note is no pattern |
| STEP2_MIN_SHARE (WP-AN) | 1/30 | src/stages/s7-statistics.ts | least share of all line starts W-30 step 2's cluster must hold | share of line starts | W-800 | new; a book indented by its paragraphs starts one line in 3–10 there; a few pull quotes' hanging marks among a thousand lines are far under 1 in 30 |
| VERSE_WRAPS_MIN (WP-AN) | 3 | src/stages/s9-paragraphs.ts | sentences that run on from a line with no room into a line at the same left that make a segment prose | count | W-802 | new; one or two can be a stanza's enjambed long lines |
| LEAD_IN_MAX_WORDS (WP-AP) | 4 | src/stages/s9-paragraphs.ts | most words of a credit line's lead-in before its colon ("Umschlaggestaltung:", "Bei Fragen wenden Sie sich:") | words | W-842 | new; imprint and credit labels run one to three words; a sentence with a colon later on has more before it |
| ABBREVIATION_MAX_LETTERS (WP-AP) | 4 | src/stages/s9-paragraphs.ts | most letters of a lead-in's first word when it ends in a stop ("Dr.", "Abb.", "Hrsg.") | letters | W-842 | new; abbreviations in credit labels run one to four letters; a word that ends a sentence ("Linguística.", "Neuausgabe.") is longer |
| HEADING_MAX_LINES (reused, WP-AP) | 3 | src/constants.ts | most lines of a bold numbered section head that W-845 keeps from verse and W-846 frees from HEADING_MAX_WORDS | lines | W-845, W-846 | reused |
| DISPLAY_TYPE_RATIO (reused, WP-AP) | 1.5 | src/constants.ts | size over the body from which a title under a bare chapter word may run past HEADING_MAX_LINES (W-841), a line is no code (W-848), an index page's title keeps its heading test (W-844), and stacked capitals are one title (W-849) | ratio | W-841, W-844, W-848, W-849 | reused |
| SAME_LEFT_TOL, SAME_SIZE_TOL (reused, WP-AP) | as set | src/constants.ts | an index turnover's indent and size (W-843, W-850), a contents turnover's left and size (W-847), a section head's size against the body (W-845) | pt, ratio | W-843, W-845, W-847, W-850 | reused; W-850 also takes one em of the line's size as its reach to the column's edge, as a word of room |
| SPACED_MIN_LETTERS (WP-AR) | 6 | src/stages/s14-headings.ts | fewest pieces of a letter-spaced display line W-886 reads back | pieces | W-886 | new; under it, short all-capital words ("U S A") stay as set |
| CLOSED_MIN_LETTERS (WP-AR) | 20 | src/stages/s14-headings.ts | fewest capitals of a closed-up display line W-886 reads back | letters | W-886 | new; longer than nearly every real word, so a long word in capitals is left alone |
| RESPACE_MAX_WORD (WP-AR) | 30 | src/stages/s14-headings.ts | longest word W-886 looks up | letters | W-886 | new; a bound on the search only |
| drop-cap gap, size ratio (WP-AR, inline) | 0.5 em; 2 | src/stages/s3-lines.ts | a capital beside the lower-case rest of its word: at most this far from it, at least this many times its size | em, ratio | W-880 | new; a drop cap sits close and big; an index letter beside its entries is the entries' size |
| edge reach (WP-AR, inline) | 0.25 em | src/extract/pdfjs.ts | how far after a letter dropped off the left edge the kept text must start | em | W-881 | new; the letter's own advance plus kerning |
| SAME_SIZE_TOL (reused, WP-AR) | as set | src/constants.ts | a bare number's title beside it (W-883) | ratio | W-883 | reused |
| FIT_SLACK_EM (reused, WP-AR) | as set | src/constants.ts | slack on the room a one-letter word and its next word need (W-885) | em | W-885 | reused |
| RUNNING_HEAD_MIN_REPEAT, RUNNING_HEAD_MIN_WINDOW, HEAD_WRAP_GAP (reused, WP-AR) | 3, 12, as set | src/constants.ts | a long or two-line chapter running head repeats within the window (W-887) | pages | W-887 | reused |
| OWN_MEASURE_REACH (WP-AN) | 3 | src/stages/s9-paragraphs.ts | lines either side of L1 within which W-783's own measure is taken | lines | W-809 | new; with OWN_MEASURE_LINES = 2, enough for a measure, near enough to follow text set round a picture |
| BESIDE_SPAN_EM (reused, WP-AN) | 1 | src/stages/s6-reading-order.ts | how far from a gutter-spanning line's baseline column text beside it counts for W-807 | em | W-807 | reused; as `besideSpans` |
| `SHARED_SLOT_EM` | 0.5 | src/stages/s5-furniture.ts | edge rows whose heights overlap share a W-17 scan slot only when their baselines are this close | em of the smaller size | W-805 | a folio or date set off its running head's baseline moves a few points; lines set solid overlap by box height but sit a whole line (1 em or more) apart, so half an em splits the two |
| `SAME_BASELINE_EM` | 0.1 | src/stages/s5-furniture.ts | edge rows whose baselines are closer than this are pieces of one line and never share a W-805 slot | em of the smaller size | W-805 | pieces of one line sit on one baseline (a fraction of a point apart from rounding); a date or number set off a running head moves a point or more, over 0.1 em at furniture sizes |
| HEADING_MAX_LINES, HEADING_MAX_WORDS (reused, WP-AS) | 3, 20 | src/constants.ts | most lines and words of a repeated band's text on one page that W-900 takes as a running head; most lines and words of a wholly bold paragraph that keeps its bold look (W-901) | lines, words | W-900, W-901 | reused; a heading's length: a section's name wrapped on a band, an index letter or a name stays within it, a notice or a standfirst paragraph runs past it |
| SAME_LEFT_TOL (reused, WP-AU) | 1.5 (× 2 right of the margin) | src/constants.ts | how far right of the margin a page's first line may start and still continue the paragraph across the page break | pt | W-921 | reused; S7's margin is the leftmost line of its modal cluster, up to SAME_LEFT_TOL left of the mode, so a plain line sits up to twice that right of the margin |
| HEADING_MAX_LINES, HEADING_MAX_WORDS (reused, WP-AU) | 3, 20 | src/constants.ts | most lines and words of a numbered head with a subtitle in its own style that W-923 keeps whole | lines, words | W-923 | reused; a heading's length |
| `CAPTION_GRID_SLACK` | 1.05 | src/stages/s16-floats.ts | a caption's next line within this many body line pitches still runs the caption on | LP | W-940 | a caption set on the body's grid steps exactly one LP; 5% covers rounding of baselines, and a blank line (2 LP) still ends it |
| `CELL_TILE_SHARE` | 0.95 | src/stages/s16-floats.ts | share of the grid's area that tiled cell fills cover | share | W-941 | abutting cells cover all of it; a few points lost to rounding or a missing corner cell still pass, a diagram's spaced shapes cover far less |
| GRID_MIN_ROWS (reused, WP-AV) | 3 | src/stages/s16-diagrams.ts | fewest rows of fills, cut at every column edge, for W-941's tiled grid | rows | W-941 | reused; W-601's least rows of a ruled grid |
| `CAPTION_GRID_SMALL` | 0.9 | src/stages/s16-floats.ts | most size of a caption's lines, as a share of the body size, for W-940's run-on at the body's pitch | × B | W-940 | captions set smaller than the text (9 pt by 12, 8 by 10) are below it; a body-size "caption" (a paragraph that starts "Table 3 lists") is not |
| SAME_LEFT_TOL, SAME_SIZE_TOL (reused, WP-AW) | as set (× 2 right of the margin) | src/constants.ts | whether N's first line sits at the book's indent, whether N is in P's size, and W-921's hung margin, for W-960's capital run-on | pt, ratio | W-960 | reused; W-47's indent test, W-640's size test and W-921's margin |
| ITEM_LABEL (WP-AW) | a letter, ≤ 3 digits, or both, then "." or ")" | src/stages/s9-paragraphs.ts | a line opening with an item label keeps W-34's room (W-965) | characters | W-965 | the shape of a list label (a., 3), v1.); three digits cover any item count, a word is never matched |
| SAME_LEFT_TOL (reused, WP-AW) | as set | src/constants.ts | a gloss word starting at a word of the line above (W-966); at least 3 such words and more than half | pt, words | W-966 | reused; W-47's same-left test. Three words: two can align by chance in any two lines |
| FIT_SLACK_EM (reused, WP-AW) | as set | src/constants.ts | slack on the room L2's first two words need where a sentence runs on (W-961) | em | W-961 | reused; two words, not a number: a ragged composer breaks at most one word early |
| FULL_LINE_FRACTION, FLOAT_PROSE_MIN_WORDS (reused, WP-AW) | as set | src/constants.ts | a segment set to a measure, for W-961..W-963: its widest line spans this share of its column, and its lines carry this many words on average | share, words | W-961, W-962, W-963 | reused; S7's full line and the floats' prose line: a stanza of short phrases (5 words a line in a narrow column) is no ragged prose |
| `CAPTION_POINTER_STEP` | 1.6 | src/stages/s16-floats.ts | a float's name alone on its line, at most this many of its size below the line above, may end that line's sentence | × size | W-2372 | the usual reach from line to line in a caption, 1.6 × size; text under a blank line is further down |
| `LABEL_TITLE_STEP` | 2.2 | src/stages/s16-floats.ts | a lone caption label's title lies within this many of the larger size below the label's baseline | × size | W-980 | a title one line (1.2–1.6 em) or a line and a gap under its label; at 2.2 em a paragraph a blank line down (2.4 em or more at 1.2 leading) is out |
| TABLE_CELL_MAX_WORDS (reused, WP-AX) | 3 | src/stages/s16-floats.ts | most words of a piece on the title's baseline that makes it a table's head row, not a title (W-980) | words | W-980 | reused; a cell's length |
| `LEGEND_KEY_MAX_EM` | 3 | src/stages/s16-floats.ts | widest legend key (swatch, line sample) | × B | W-981 | swatches are about an em; line samples two or three; a bar of a chart is wider or taller |
| `LEGEND_KEY_STEP_LP` | 3 | src/stages/s16-floats.ts | keys in a legend's column follow on within this many line pitches | LP | W-981 | entries of one, two or three wrapped lines; a key further down belongs to something else |
| `FRAME_TOP_REACH_EM` | 0.6 | src/stages/s16-tables.ts | a rule across a table this far above its first text still closes its frame | × B | W-983 | a head cell's padding is a few points (4 pt at 10–11 pt type); a rule a full line up belongs to something else (a caption's underline) |
| COLUMN_GAP_EM (reused, WP-AX) | 0.8 | src/stages/s16-tables.ts | a gap this wide between words on one baseline means the table has columns, so W-984 does not make it one column | × B | W-984 | reused; W-130's column gap |
| FLOAT_PROSE_MIN_WORDS (reused, WP-AX) | 7 | src/constants.ts | fewest words of a plain body-size line under a lone caption label that make it running text, not the label's title (W-980) | words | W-980 | reused; a line of prose |
| (none, WP-AY) | | src/stages/s6-reading-order.ts | W-1000 adds no limit: it marks the lines W-981 brought in (W-981's own box test) and counts them in W-117's search | | W-1000 | no new number |
| `OPEN_FRAME_HEAD_LINES` | 3 | src/stages/s16-tables.ts | a table's frame that holds this many lines or fewer (and more lines under it in columns) holds only the header: the body runs on under it | lines | W-1041 | new (WP-BA); a header is one to three lines (W-130 counts up to 3 head rows); a frame holding a body holds more |
| `RULE_JOIN` | 1.5 | src/stages/s16-tables.ts | level rule pieces this close (pt) meet: one rule drawn a cell at a time | pt | W-1042 | new (WP-BA); pieces drawn per cell meet within a point (0 to 1 pt seen); booktabs trims its partial rules by about 0.5 em (4 to 5 pt), so they stay apart |
| FRAME_TOP_REACH_EM (reused, WP-BA) | 0.6 | src/stages/s16-tables.ts | a rule across a table this far under its last text still closes its frame | × B | W-1040 | reused; W-983's reach, mirrored |
| COLUMN_GAP_EM (reused, WP-BA) | 0.8 | src/stages/s16-tables.ts | the white gap the lines under an open frame must keep to be its body | × B | W-1041 | reused; W-130's column gap |
| (none, WP-BA) | | src/stages/s16-tables.ts | W-1043 adds no limit: alignment within B (the body size), W-130's 0.3 × size for one baseline | | W-1043 | no new number |
| (none, WP-BA) | | src/stages/s16-floats.ts | W-1044 adds no limit: the crop `cropBox` already cut | | W-1044 | no new number |
| W-1041/W-1045 line reach (WP-BA) | 2 | src/stages/s16-tables.ts | a line further than this from the table's last line taken (× B) ends the walk under or over the frame | × B | W-1041, W-1045 | new (WP-BA); a blank of two lines is a break, a row's own leading is under one |
| W-1042 head bold margin (WP-BA) | 0.5 | src/stages/s16-tables.ts | rows over a border drawn a cell at a time make a header of 2+ rows only when their share of bold words is this much over the body's | share | W-1042 | new (WP-BA); a set-apart header is all or mostly bold over a plain body; a carried-over data row is styled as the body |
| W-1042 full-width ends (WP-BA) | 1 | src/stages/s16-tables.ts | rule pieces that meet end the header only when they reach within this of both table edges | × B | W-1042 | new (WP-BA); the body size, as W-1043's alignment |
| (none, WP-BA) | | src/stages/s16-tables.ts | W-1047 adds no limit: it retries the grid without W-1045's rows or W-1041's body | | W-1047 | no new number |
| (none, WP-BA) | | src/stages/s16-tables.ts | W-1048 adds no limit: a banner is one cell across every column, or a label ending in a colon and its value | | W-1048 | no new number; "three columns or more" and "two body rows" are the narrow layout's own minimum |
| FLOAT_PROSE_MIN_WORDS (reused, WP-BA) | 7 | src/constants.ts | a line under or over a picture's drawing with this many words of letters is prose, cut off the crop | words | W-1046 | reused; W-114's prose line |
| ENTRY_HEAD (WP-BB) | 80 | src/stages/s16-references.ts | in a list with no hanging indent, a line starts an entry only with a year within its first this many characters | characters | W-1061 | new; an author list with initials and a year is well under it; a turnover with a year further on is not cut |
| (shares, WP-BB) | 1/5, 1/3 | src/stages/s16-references.ts | share of margin blocks that must read as entries for a heading other than the last to start a list; 1/3 under the weak words (Literature, Sources, Quellen) | ratio | W-1060 | new; lists of archive sources and primary works open without a year, prose under "Sources" has almost none |
| REFERENCE_MIN_ENTRIES (reused, WP-BB) | 3 | src/constants.ts | margin blocks a W-1060 list needs | count | W-1060 | reused |
| RUNNING_TEXT_WORDS (reused, WP-BB) | 2 × HEADING_MAX_WORDS | src/stages/s14-headings.ts | a title above an author line is at most this long; a paragraph under it this long is running text | words | W-1063 | reused |
| HEADING_MAX_WORDS (reused, WP-BB) | | src/stages/s14-headings.ts | a printed title that takes an author's nav entry is at most this long | words | W-1063 | reused |
| ENTRY_HEAD (reused, WP-BB) | 80 | src/stages/s16-references.ts | a block opens like an entry with a year within this many characters; a page with none ends a W-1060 list | characters | W-1064 | reused |
| (half, WP-BB) | 1/2 | src/stages/s14-headings.ts | a line whose capitalised words are this share or more of the book's lower-case words is no author line | ratio | W-1063 | new; a name of two common words stays a heading (the old behaviour) |
| HEADING_SIZE_RATIO (reused, WP-BB) | 1.15 | src/constants.ts | an author line the outline names is set under this many times the body size | ratio | W-1063 | reused |
| `TRAILING_CAP_SIZE_TOL` | 0.1 | src/stages/s3-lines.ts | a held-apart letter and the line it ends share their size within this share | × the letter's size | W-1100 | new (WP-BD); the two are one display face, set alike; a drop cap is at least twice its lines' size (DROPCAP_MIN_RATIO) |
| `TRAILING_CAP_GAP_EM` | 0.5 | src/stages/s3-lines.ts | a held-apart letter rejoins a line that stops at most this far before it | × the letter's size | W-1100 | new (WP-BD); a word space is about a third of an em, letter gaps less; W-880's lower-case rest uses the same half em |
| (quarter, WP-BD) | 0.25 | src/stages/s3-lines.ts | the letter's baseline within this of the line's, and the line may overlap it by this much | × the letter's size | W-1100 | reused; W-107's and W-443's baseline and overlap tolerances |
| `SIDE_FOLIO_MIN_LINES` | 5 | src/stages/s5-furniture.ts | lines of prose (3+ words) a page needs before a number beside them is in its margin | lines | W-1101 | new (WP-BD); BODY_EDGE_MIN_ROWS's count for a page with a body |
| SAME_SIZE_TOL (reused, WP-BD) | 0.05 | src/constants.ts | a side folio is no larger than the body size by more than this | share | W-1101 | reused |
| (body em, WP-BD) | 1 | src/stages/s5-furniture.ts | a side folio lies this far or more outside the span of the page's prose | × B | W-1101 | new (WP-BD); a word or column gap is under it; a margin is wider |
| `SOFT_END_TOL` | 0.5 | src/extract/pdfjs.ts | an item ends this close to where a line-end soft hyphen starts | pt | W-1102 | new (WP-BD); both come from the same text state, so they agree to rounding |
| `SOFT_NEXT_EM` | 0.5 | src/extract/pdfjs.ts | text starting this close after a soft hyphen on its baseline means the line goes on (no line end) | em | W-1102 | new (WP-BD); a word space, well under a column gutter (over 1 em) |
| `GUTTER_EDGE_EM` | 0.5 | src/stages/s16-floats.ts | how far from the next column's left edge the part of a display's row cut off at the gutter starts | em | W-1867 | new (WP-HC); a column's lines start at its edge, a word space inside a line of prose falls anywhere |
| `MARK_OVER_BEFORE` | 1 | src/extract/pdfjs.ts | how far before a combining mark with a width its own glyph may start | the mark's advance | W-2139 | new (WP-HC); a letter twice the arrow's width centred under it starts half an advance before; a glyph after a mark drawn after its letter starts past the whole advance |
| `MARK_OVER_FROM` | 0.5 | src/extract/pdfjs.ts | how far into a combining mark with a width its own glyph must start | the mark's advance | W-2139 | new (WP-HC); TeX starts the letter under its accent within a tenth of the arrow; the next glyph after a mark drawn after its letter starts at its end |
| `WRAP_MIN_WORDS` | 4 | src/stages/s9-paragraphs.ts | a segment wrapped to its own measure carries this many words (two letters or more) a line on average; W-1103's room test is otherwise W-961's two-word test against the segment's widest line | words per line | W-1103 | new (WP-BD); a ragged deck or caption carries 6 to 10; an address line, an index entry or a line of a display's symbols 1 to 3 |
| FLOAT_PROSE_MIN_WORDS (reused, WP-BC) | 7 | src/constants.ts | a lone mono line with this many words of letters, making most of its tokens, is prose, not code | words | W-1080 | reused; W-114's prose line. "Most" is a plain majority; the code marks are a fixed list of characters, no number |
| CONTENTS_TURNOVER_STEP (WP-BF) | 0.9 | src/stages/s16-contents.ts | rows of one title are set at most this share of the usual step between the page's entries in that look (the median), and at least 1 pt closer | share of a step | W-1140 | new; measured from the page itself. The 1 pt keeps two equal steps from matching through rounding |
| SAME_LEFT_TOL, SAME_SIZE_TOL, CONTENTS_PAGE_TOL, OUTLINE_TITLE_MATCH, NAV_MAX_DEPTH, HEADING_MAX_WORDS, TOC_MIN_ENTRIES (reused, WP-BF) | 1.5 pt, 0.05, 1, 0.8, 3, 20, 5 | src/constants.ts | W-1140…W-1147 reuse them (HEADING_MAX_WORDS bounds a plain paragraph W-1146 may take; TOC_MIN_ENTRIES is the fewest title-matched entries W-1147 reads an offset from, with a plain majority agreeing); other gaps are measured in the row's own size (one size for a label or subtitle gap, half a size for W-1145's right edge, 0.95 of the size for a smaller subtitle row) | | W-1140…W-1146 | reused; no number tuned to a file |
| (none, WP-BE) | | src/stages/scripts.ts, s2-characters.ts, s16-contents.ts, epub/labels.ts | W-1120…W-1123 add no limit: character classes (kana marks, Thai and Lao following signs, leader dots), word lists (contents titles, labels) and a plain majority of a row's pieces for right-to-left order | | W-1120…W-1123 | no new number |
| FLOW_PITCH (WP-BH) | 1.6 | src/stages/s16-floats.ts | a line carries on the one above or below when their baselines are under this × its size apart | × size | W-1161 | new; as SIDE_TEXT_PITCH (W-822) and growOverLabels' 1.6 paragraph-line test |
| (two em, half a width; WP-BH) | 2, 0.5 | src/stages/s16-floats.ts | W-1160 counts an image as a picture when its longer side is this many × B or more; W-1161's lines carry on each other when they overlap across this share of the narrower one's width | × B; share of a width | W-1160, W-1161 | new; two em as the stray-mark floor of the display test in the same file; a plain half (a wrapped line lies wholly under the line it carries on) |
| (a line's marks; WP-BH) | 0.2, 0.5, 0.9, 1.5 | src/stages/s16-floats.ts | W-1161: an underline is at most 0.2 × the line's size thick, lies from 0.2 size above its baseline to 0.5 below, and 0.9 of its width under the line; a bullet is at most 0.5 size square and ends within 1.5 sizes left of the line's start | × size; share of a width | W-1161 | new; set by type: an underline sits just under the baseline and is a hairline, a bullet is a glyph-sized mark one en or so before the text |
| SIDE_TEXT_PARA_GAP (WP-BH) | 2.5 | src/stages/s16-floats.ts | a block's next paragraph starts under this × the line's size below the block's last line | × size | W-1162 | new; a line pitch (1.2 to 1.6) plus a paragraph space of up to about one size |
| FLOAT_CLUSTER_GAP_EM, SIDE_TEXT_MIN_LINES, SIDE_TEXT_LINE_WORDS, TEXT_PANEL_MIN_SIZE, FLOAT_PROSE_MIN_WORDS (reused, WP-BH) | 0.8, 4, 3, 0.8, 7 | src/stages/s16-floats.ts, src/constants.ts | W-1160 regroups bands by the cluster gap; W-1163 and W-1164 measure running text as W-822 and W-681 do; W-1163's "most lines" is 60%, W-1164's "half its words" a plain half; W-1161 and W-1165 count prose lines as W-114 does; W-1161's half an em past the ink is under the side reach growOverLabels uses (0.8 B) | | W-1160…W-1165 | reused; no number tuned to a file |
| (control-code ranges, WP-BL) | U+0000–U+001F, U+007F–U+009F | src/extract/pdfjs.ts | W-1180 reads a code from its glyph name only when pdf.js gives it as a C0 or C1 control code | code points | W-1180 | new; the Unicode control ranges, no number tuned: printable codes are what pdf.js has read already |
| (misread characters in the checks, WP-BP) | U+0000–U+00FF, U+FFFD | test/checks/pdf.ts | the checks read a page's glyph names (W-1181) only when its text has one of these: a control code, a Latin-1 character, U+FFFD | code points | W-1181 | new; the characters pdf.js gives a glyph it may have misread, no number tuned |
| MIN_LETTER_FRACTION (reused, WP-BK) | 0.6 | src/constants.ts | W-92's letter share is now taken over the characters less decimal digits (`\p{Nd}`) and dot leaders; W-450's test of the pages left over keeps it over all characters | share of doc counts | W-92, W-450 | reused, value unchanged; on good text the share of scripted characters was 0.62 to 0.92 where the share of all characters was 0.35 to 0.58 |
| (three dots, WP-BK) | 3 | src/stages/s1-page-triage.ts | a run of three or more of one dot character (. … · ‥ ․) is a leader, counted neither as letters nor against them | characters | W-92 | new; the shortest run a leader and a typed ellipsis share; neither is a letter |
| MIN_TEXT_CHARS (reused, WP-BK) | 20 | src/constants.ts | W-92's digit and leader allowance applies only when the book's scripted characters average this many or more a text page; below it the letter share stays over all characters | characters per page | W-92 | reused; W-01's floor for a page with text |
| (none, WP-BK) | | src/script/thai.ts, src/stages/s1-page-triage.ts, src/stages/s2-characters.ts | W-157's Thai change adds no limit: a character class of Thai marks (none is written twice) and U+FFFD next to a Thai letter | | W-157 | no new number |
| SUPSUB_MIN_SHIFT_EM (reused, WP-BO) | 0.1 | src/constants.ts | W-109: a capital set further than this × its full-size neighbour's size off that neighbour's baseline is a script, not small caps; W-08: two runs over the same x on baselines further apart than this × the next run's size are a stack of scripts | × size | W-109, W-08 | reused; W-12's own script shift, so the three rules agree on what a script is |
| `STACK_DEPTH` (WP-BO) | 3 | src/stages/s2-characters.ts | runs looked back over for the stack the run before a gap belongs to | runs | W-08 | new; a stack is a subscript and a superscript (two runs), with an accent over their symbol at most a third; not tuned |
| (accent's middle, WP-BO) | 1/2 | src/stages/s2-characters.ts | a carried accent takes a combining mark only when the middle of its box lies over the next letter's box | share of a width | W-116 | new; the plain middle, as an accent is centred over its letter |
| (none, WP-BO) | | src/stages/s3-lines.ts | W-12's "only attached" reference test adds no limit: it reads the gaps W-08 already set and the script ratio SUPSUB_SIZE_RATIO | | W-12 | reused |
| (none, WP-BQ) | | src/stages/s13-hyphenation.ts | W-1200 adds no limit: the inline before a join is read with the one before it only when it holds the line-end hyphen alone (one character), neither raised | | W-1200 | no new number |
| `NOTE_SIZE_MIN_PAGES` (WP-BT) | 3 | src/stages/s8-footnote-zones.ts | pages whose foot shows a run in one smaller size opening with a marker the text raises, before that size counts as the book's note size | pages | W-1210 | new; one or two such feet can be a table or list whose number matches an exponent; three pages make a convention of the book's. Not tuned: books with notes show it on tens of pages |
| SAME_SIZE_TOL (reused, WP-BT) | 0.05 | src/constants.ts | W-1210: a foot line is in the note size within this share; the line above a note foot is larger by more than it | share of size | W-1210 | reused; W-28a's tolerance for one size |
| `SCRIPT_MONO_SHARE` (WP-BX) | 0.8 | src/stages/s9-screenplay.ts | share of a page's characters in a fixed-pitch face (by font, or a 0.6 em advance) for it to count towards a screenplay | share of characters | W-1230 | new; typed scripts are wholly fixed-pitch (1.0 on every dev script); the margin leaves room for a bold or proportional title. Not tuned |
| `TYPEWRITER_ADVANCE` ± `ADVANCE_TOL` (WP-BX) | 0.6 ± 0.04 | src/stages/s9-screenplay.ts | a run of 6 or more characters advancing this many em per character is typewritten when its font gives no fixed-pitch flag | em per character | W-1230 | new; Courier and its clones advance exactly 0.6 em; proportional text averages about 0.45–0.5 |
| `SCRIPT_EVEN_SHARE`, `EVEN_TOL`, `EVEN_MIN_RUNS` (WP-BX) | 0.9, 0.03, 20 | src/stages/s9-screenplay.ts | a font is fixed-pitch when 0.9 of its runs of 6 to 15 characters (at least 20 runs) advance alike within 3% | share of runs, share of advance, runs | W-1230 | new; for typewriter fonts whose size is not the type's size, so the 0.6 em test fails; in a proportional face short words differ by 10% and more. Not tuned |
| `SCRIPT_MIN_CUES` (WP-BX) | 6 | src/stages/s9-screenplay.ts | character cues a book shows at least to be a screenplay | cues | W-1230 | new; a script page carries 3–10 cues, so a script of two pages passes; a code listing or form shows none. Not tuned |
| `SCRIPT_CUE_SHARE` (WP-BX) | 0.6 | src/stages/s9-screenplay.ts | share of cues within 3 characters of the median cue indent | share of cues | W-1230 | new; the format fixes the cue indent; every dev script has over 0.9 |
| `SCRIPT_MIN_SCENES` (WP-BX) | 2 | src/stages/s9-screenplay.ts | scene headings, numbered headings or transitions a screenplay shows at least | count | W-1230 | new; any script has a scene heading per page or two |
| `SCRIPT_FIT_SHARE` (WP-BX) | 0.8 | src/stages/s9-screenplay.ts | share of a book's rows (on fixed-pitch pages) that start at one of the four indents | share of rows | W-1230 | new; dev scripts fit 0.9–1.0 (title pages, cast lists lower it); typewritten prose and code fit far less |
| `SCRIPT_PAGE_FIT_SHARE` (WP-BX) | 0.6 | src/stages/s9-screenplay.ts | share of one page's rows on the indents for it to be laid out as script | share of rows | W-1230 | new; a cast list or song page falls back to the normal stages |
| `SCRIPT_INDENT_TOL` (WP-BX) | 1.5 | src/stages/s9-screenplay.ts | an indent matches within this many characters | characters | W-1230, W-1232 | new; typed indents are exact to the character; one and a half allows a hanging bracket or a star |
| `SCRIPT_INDENT_MIN_STEP` (WP-BX) | 3 | src/stages/s9-screenplay.ts | dialogue lies at least this many characters right of action, and cues right of dialogue | characters | W-1230 | new; the convention puts 10 characters between each; 3 keeps a code listing's 2-space steps out |
| `SCRIPT_GAP_PITCH` (WP-BX) | 1.5 | src/stages/s9-screenplay.ts | a baseline step above this many line pitches is a blank line (a new element) | line pitches | W-1231 | new; a typed blank line is 2 pitches |
| `SCRIPT_CUE_MAX_CHARS` (WP-BX) | 50 | src/stages/s9-screenplay.ts | a cue is at most this long, extensions included | characters | W-1230 | new; a name and two extensions fit; a capitals sentence of action does not |
| `SCRIPT_TITLE_MAX_ROWS` (WP-BX) | 30 | src/stages/s9-screenplay.ts | rows a title page holds at most | rows | W-1236 | new; title pages hold 5–20 rows; a page of text holds 50 |
| `SCRIPT_TITLE_MAX_PAGES` (WP-BX) | 3 | src/stages/s9-screenplay.ts | title pages are among the first this many pages with text | pages | W-1236 | new; a title page and a note or a cast page before the script |
| `SCRIPT_TITLE_CENTRE_SHARE` (WP-BY) | 0.05 | src/stages/s9-screenplay.ts | a title-page row is centred when its middle lies within this share of the page's width from the page's middle | share of page width | W-1236 | new; a tie-break after size, bold and capitals only; typed centring is off by half a character or so (under 0.01), a left-set address by 0.3 and more. Not tuned |
| `SCRIPT_CUES_PER_PAGE` (WP-BY) | 3 | src/stages/s9-screenplay.ts | cues a script with no scene headings or transitions shows for each fixed-pitch page, at least | cues per page | W-1238 | new; a script page carries 3–10 cues (the one dev script written without headings has 10); a typed report quoting a speaker now and then has one or two. Not tuned |
| `SCRIPT_DOUBLE_MAX` (WP-CA) | 2.5 | src/stages/s9-screenplay.ts | a speech's first-to-second line step is measured only when at most this many line pitches | line pitches | W-1240 | new; double spacing is 2, a blank line between elements 2–3 at single spacing; the median, not this cap, decides. Not tuned |
| `SCRIPT_DOUBLE_MIN_SPEECHES` (WP-CA) | 6 | src/stages/s9-screenplay.ts | speeches measured before their step replaces the line pitch | speeches | W-1240 | new; equal to SCRIPT_MIN_CUES; a script measures hundreds. Not tuned |
| `SCRIPT_SINGLE_SHARE` (WP-CA) | 0.25 | src/stages/s9-screenplay.ts | speeches are single-spaced when this share of the measured first-to-second line steps is within a quarter pitch of the line pitch | share of steps | W-1240 | new; double-spaced scripts measure none, single-spaced ones with action at the speech indent about half (one-line speeches measure the element gap). Not tuned |
| `SCRIPT_SPEECH_PAGE_SHARE` (WP-CA) | 0.5 | src/stages/s9-screenplay.ts | share of the text pages that carry a cue, for a one-indent script | share of pages | W-1241 | new; scripts carry cues on nearly every page (0.9 and more), a report quoting people on a few. Not tuned |
| `SCRIPT_NAME_REPEAT` (WP-CA) | 3 | src/stages/s9-screenplay.ts | a speaker recurs when named over this many speeches at least | cues | W-1241 | new; leads speak dozens of times; a glossary's or manual's capitals labels differ or are one or two words used everywhere. Not tuned |
| `SCRIPT_NAME_REPEAT_SHARE` (WP-CA) | 0.6 | src/stages/s9-screenplay.ts | share of cues naming a recurring speaker | share of cues | W-1241 | new; the dev scripts are at 0.9 and more. Not tuned |
| `SCRIPT_TURN_SHARE` (WP-CA) | 0.5 | src/stages/s9-screenplay.ts | share of cue-to-cue steps where the speaker changes | share | W-1241 | new; dialogue alternates (0.8 and more); repeated labels ("NOTE:", "NOTE:") do not. Not tuned |
| `SCRIPT_CUE_MAX_WORDS` (WP-CA) | 4 | src/stages/s9-screenplay.ts | words in a cue's name, parentheses aside | words | W-1241 | new; "ANNOUNCER V/O", "DS STEVE ARNOTT"; caps action lines run longer. Not tuned |
| `SCRIPT_SIDE_SHARE` (WP-CA) | 0.75 | src/stages/s9-screenplay.ts | share of the pieces left of the speech indent that end before it, for a side column | share of pieces | W-1243 | new; a side column is 0.9–1.0 (a few heading lines run across), scripts with action at the left 0.2 and less. Not tuned |
| `SCRIPT_SPLIT_ROW_SHARE` (WP-CA) | 0.1 | src/stages/s9-screenplay.ts | share of a page's rows split into columns (a gap of four characters) beyond which it is not laid out as one-indent script | share of rows | W-1241 | new; a page setting action beside dialogue in two columns stays as the rest of the converter reads it. Not tuned |
| (mixed-case cue, WP-BY) | 3 | src/stages/s9-screenplay.ts | a cue in mixed case is a name of at most this many words | words | W-1239 | new; a name with a title or two names ("Tom Jr", "Mary Ann Lee"); a line of speech is longer or ends in a stop |
| (cue placement, WP-BX) | 8, 2 | src/stages/s9-screenplay.ts | a cue sits at least 8 characters right of action, its dialogue at least 2 characters right of action and 2 left of the cue | characters | W-1230 | new; the convention's 20 and 10; set wide so that 1-inch and 1.5-inch layouts pass |
| (number gaps, WP-BX) | 2, 0.5 | src/stages/s9-screenplay.ts | a scene number is set off by 2 characters' gap, or by half a character when the text after it starts on the action indent | characters | W-1232 | new; scripts pad the number with spaces up to the indent, or set it flush against the indent |
| (margin marks, WP-BX) | 2.5, 1 | src/stages/s9-screenplay.ts | a row's text ends before a gap of 2.5 characters, or before a mark with fewer than 2 letters after a gap of 1 character (for the action lines' right edge) | characters | W-1232 | new; two typed spaces after a full stop are 2 characters |
| (none, WP-BW) | | src/stages/s2-characters.ts | W-156's left-to-right change adds no limit: it drops the smallest gap for a space item lying in the gap (any gap wider than zero). The space must be no wider than half its gap: pdf.js's made-up spaces fill their gap exactly, while a page's squeezed space character is a fraction of a point in a gap several times wider; half sits between the two by construction, not by a file. The two runs must share a baseline within `SUPSUB_MIN_SHIFT_EM`, the existing raised-or-lowered threshold, so no new number there either | half | W-156 | no new count |
| (none, WP-BW) | | src/stages/s13-hyphenation.ts | W-1220 adds no limit: it reuses `HYPHEN_HALF_MIN_COUNT` (2), W-52 step 5's "a word the book writes more than once", for the words after a mid-line "a- " and for how many different ones there must be | | W-1220 | no new number |
| `LINE_STREAM_MIN` (WP-BW, checks) | 6 | test/checks/checks.ts | letters a PDF line must have before it is looked for, letter by letter, in its page's dropped text (a running head cut into words differently, a letter-spaced footer) | letters | W-150 (content-lost check) | new; a shorter line ("of the") could be found by chance in a page's drops. Not tuned: dropped heads and footers run to tens of letters |
| `GLUED_MIN` (WP-BW, checks) | 10 | test/checks/checks.ts | letters a missing PDF word printed with no spaces ("TheResultsandEffects") must have before it is looked for in the EPUB's letters | letters | W-150 (content-lost check) | new; a short word is found by chance inside longer EPUB words. Ten letters is past most single words, so a hit is the spaced EPUB text |
| `SPACED_SINGLE_SHARE` (WP-BW, checks) | 0.6 | test/checks/checks.ts | share of a letter-spaced run's pieces that are single letters when two-letter pieces (kerned pairs, "C o m pa r i s o n s") are taken into it | share | content-lost check | new; most letters of a tracked word are single, with a kerned pair or two among them; a row of short words ("a to be in") has fewer singles |
| `SHADOW_TOL` (WP-CK) | 0.3 | src/constants.ts | how far (x and baseline) an identical run of two characters or more may stand from another and still be its drop shadow | × local size | W-1253 | new; shadows are set a tenth to a quarter of an em off (`OVERPRINT_TOL` is 0.1), while a word repeated in the next table column or after a space is at least its own width away, more than an em for two characters. A single character never uses it (leader dots, spaced figures) |
| `OVERLAP_SHIFT_EM` (WP-CK) | 1 | src/stages/s2-characters.ts | how far a run's repeated first words may start from where those words stand in the run before it (guessed in proportion to the letters) | × size | W-1254 | new; the guess is off by the difference in letter widths, a fraction of an em over a few words; a word repeated further along the line is several ems away |
| (none, WP-CK) | | src/stages/s16-tables.ts | W-1250's two-line label: the upper line within 2 sizes of the lower one, the reach of a line's own pitch (a label's two lines are set at a line pitch or less); W-1252's heads: at most 3 leading rows and 60% of the rows below labelled, the share `0.6` the stage already uses for a rule that spans the table; W-1249's per-figure width falls back to half the size, the test fixtures' and a typical figure's advance, only when the page has no lone figure to measure | sizes, rows, share | W-1250, W-1252, W-1249 | no number tuned to a file |
| `WALL_CAP_MS` (WP-CW, WP-GP) | 1 hour | src/constants.ts | the default of the `wallCapMs` option: wall time a conversion may run, in every runtime, whatever the page count | ms | W-94, W-1880 | a guard against input that never ends; the largest real books take minutes. It replaced the CPU budget of a second a page (`MAX_SECONDS_PER_PAGE`, `MIN_BUDGET_PAGES`, `WALL_CAP_FACTOR`), which said how fast the machine is |
| `CACHE_BYTES` (WP-CM) | 64 MiB | src/constants.ts | the default of the `cacheBytes` option: bytes a conversion keeps to avoid drawing, decoding or compressing the same thing twice | bytes | W-1256, W-1257 | new; small enough to run on a phone beside pdf.js; a caller with memory to spare may pass more (the command line passes 256 MiB); what is kept changes time, never output |
| `CACHE_PNGS_SHARE` (WP-CM) | 0.25 | src/constants.ts | share of `cacheBytes` for pixels and their PNGs kept for a second compression; drawings and pictures share the rest | share | W-1257 | new; one pool for the process, holding at most the largest share any running conversion asked for; the cap changes time, never output |
| `HANG_MIN`, `HANG_MAX` (WP-CQ) | 2, 9 | src/epub/xhtml.ts | the smallest and largest hanging indent a list gets | half ems | W-1258 | new; 1 em holds a small bullet and its gap, 4.5 em the widest six-character marker the list stage accepts ("(viii)" needs 3). The per-character widths (0.3–1 em) and the 0.45 em gap are typical text-font advances, rounded up. Not tuned to a file |
| (none, WP-CR) | | src/stages/s16-floats.ts | W-1265's head note: one line at least 0.8 pt under body size, the cut-off s16-floats already uses for small print (F3); the column rows' size against the rows already taken: more than 0.6 pt apart, the test `columnTextBeside` (W-R) uses; the column frames use the body size as their edge slack, as W-139 does | pt, × B | W-1265 | no number tuned to a file |
| `COLUMN_FLOW_ROWS` (WP-CT) | 2 | src/stages/s16-floats.ts | rows in a row, from one to the next, where two column frames each hold one piece and both run on (W-1268), that end a caption walk | rows | W-1265, W-1268 | new; two is the fewest that tells running columns from one cell that wraps; one would stop at a table row of two wrapped prose cells |
| (none, WP-CT) | | src/stages/s6-reading-order.ts | W-1269 reuses W-23's limits: COLUMN_NARROW_GUTTER_EM for the gap, COLUMN_MIN_ROWS for the rows with both sides, SIDE_BLOCK_ROWS, PROSE_WORDS, SIDE_RUN_ON_MIN and SIDE_RUN_ON_SHARE (W-520) for each side, FLUSH_TOL_EM and FLUSH_SHARE for the left edges (plus 2 em for a paragraph indent); half of a side's lines holding PROSE_WORDS words themselves; 0.25 em of slack at the gap, as `intrudes` (also how far ragged rows may narrow it under COLUMN_NARROW_GUTTER_EM, and how far a cut line's break may stand from its edges); a line pair is one pitch apart when at most two sizes; a block is a table when more than half of the fewer fresh starts share a row; W-23's STRIP_GAP_LP for the blank space that ends a block and that keeps W-320 from joining it to the next. W-1270 reuses `intrudes`' tolerance past the gutter's middle, W-211's em of clear space and SAME_SIZE_TOL over body type | em, rows, share | W-1269, W-1270 | no number tuned to a file |
| `REPEAT_BOX_SHARE` (WP-CY) | 0.01 | src/stages/s16-images.ts | how far apart two pictures' edges may be, as a share of the larger box's longest side, for them to stand at the same place (W-1284) | share | W-1284 | new; a share rather than points so it holds at any page size; a stacked copy of an image sits at the same coordinates give or take rounding, while two pictures meant to be seen apart are offset by at least a gutter, several per cent of either |
| (none, WP-CY) | | src/stages/s16-images.ts, s16-floats.ts | W-1283 adds no limit: it checks W-94's cap (`WALL_CAP_MS`) in the figure stage |
| (none, WP-DA) | | src/extract/pdfjs.ts | W-1290 and W-1291 add no limit: what pdf.js keeps after a page's pictures are read and between drawings is let go whatever its size |
| `PARTIAL_DRAW_MARGIN` (WP-DB) | 0.02 | src/extract/pdfjs.ts | how far outside a part of a page drawn an operator's recorded box may end and the operator still be drawn | share of the page's width (height) | W-1294 | new; a safety margin, not a detection limit: pdf.js already rounds each box outwards to 1/256 of the page, so a margin of 0 already gave the same pixels on a page of 1.4 million operators; 2% (a few points on a book page, more than a thick rule's mitred corner reaches past its box) only draws a few more operators. Not tuned to a file |
| (none, WP-DB) | | src/extract/cache.ts, src/extract/pdfjs.ts | W-1292 and W-1293 add no limit: which answers are copied depends on whether the caller writes into them, and the 32-bit widening on the machine's byte order |
| `SIDE_HEAD_SHORT` (WP-DN) | 0.6 | src/stages/s6-reading-order.ts | a line of a side-by-side head block is no wider than this share of its column (a column's text lines are full) | share of the column's width | W-1298 | new; a name, a university or a mail address is well under half a column, a line of prose nearly all of it. Not tuned to a file |
| `SIDE_HEAD_GAP` (WP-DN) | 2 | src/stages/s6-reading-order.ts | the blank under each head block, at least | the block's largest size | W-1298 | new; an author block is set apart from the abstract and text by several lines, a heading from its text by under one |
| `SIDE_HEAD_MAX_LINES` (WP-DN) | 8 | src/stages/s6-reading-order.ts | the most lines a head block holds | lines | W-1298 | new; W-128's author block run (8 paragraphs) |
| `BAR_END_EM` (WP-DN) | 0.5 | src/stages/s3-lines.ts | how far a fraction bar's ends may lie from its terms' ends | the terms' size | W-1301 | new; TeX's bar is the wider term's width plus a small side bearing (about 0.1 em); half an em keeps a rule under a whole line out |
| `TERM_GAP_EM` (WP-DO) | 0.5 | src/stages/s3-lines.ts | how far a stacked fraction term's foot (numerator) or top (denominator) may lie from its bar | the term's size | W-1303 | new; TeX sets the terms a few tenths of their size off the bar; half an em keeps the next line's text out |
| `STACKED_MAX_CHARS` (WP-DO) | 40 | src/stages/s3-lines.ts | the most characters in a fraction read from terms over and under a line | characters | W-1303 | new; a fraction in running text, not a display (W-92 pictures those) |
| `AUTHOR_MAX_BLOCKS` (WP-DO) | 3 | src/stages/s15-footnotes.ts | the most paragraphs of names after a title page's heading taken as author lines | paragraphs | W-1304 | new; an author line runs to one to three printed lines |
| `SCRIPT_REACH_EM` (WP-DO) | 0.5 | src/stages/s3-lines.ts | how far a stacked fraction term's own script may hang past the terms' band | the terms' size | W-1303 | new; a subscript drops about a third of its base's size, a superscript rises about as much |
| `NAME_HEAD_CHARS` (WP-DQ) | 300 | src/stages/s18-links.ts | characters of a block's start searched for a link's names | characters | W-1330 | new; an entry's authors and year sit in its first two or three lines |
| `NAME_BELOW_LP` (WP-DQ) | 3 | src/stages/s18-links.ts | how far below a destination's y a block it names may start | LP | W-1330 | new; a destination sits on or a line above its head or entry |
| `LINE_START_CONTEXT` (WP-DQ) | 6 | src/stages/s18-links.ts | a link with fewer characters before it on its line takes the line above as context | characters | W-1331 | new; W-103's shortest context |
| `RUN_IN_WORDS` (WP-DQ) | 4 | src/stages/s9-paragraphs.ts | the most bold words in a run-in head opening a line | words | W-1335 | new; "Proposition 4.2 (Bounds)." |
| `COLUMN_START_TOL` (WP-DQ) | 2 | src/stages/s16-floats.ts | blocks whose left edges are this close (points) share a column start | pt | W-1336, W-1868 | new; rounding of one column's left edge |
| `FIGURE_PAIR_GAP_EM` (WP-DQ) | 5 | src/stages/s16-floats.ts | two figure panels side by side this close may be one figure | × B | W-1337 | new; wider than a column gutter with a panel's margin on each side, narrower than a column |
| `ROTATED_LABEL_REACH_EM` (WP-DQ) | 2 | src/stages/s16-floats.ts | sideways text or small shapes this close beside a figure are its labels | × B | W-1337 | new; an axis title or row label sits an em or so from its plot |
| `PANEL_LABEL_LINES` (WP-DQ) | 2 | src/stages/s16-floats.ts | the most lines of a panel label between a figure and its caption | lines | W-1337 | new; "(a) Evolution of the effective ridge" wraps at most once |
| `RIGHT_LONE_SHARE` (WP-DQ) | 2/3 | src/stages/s9-paragraphs.ts | a lone line wider than this share of the measure is not set right | share | W-1339 | new; a date, signature or attribution set right is short |
| `SCRIPT_TOUCH_EM` (WP-DR) | 0.15 | src/stages/s3-lines.ts | how far a small run may start from a larger run's end and be its script, not a big operator's limit (or a fraction term) | the larger run's size | W-1341, W-1342, W-2302 | new; TeX sets a script right at its base's end (kerned, a few hundredths of an em) |
| `RAISED_FRACTION_EM` (WP-DR) | 0.15 | src/stages/s3-lines.ts | how far a fraction's bar may lie off its host's maths axis and still be a fraction on the line | the host's size | W-1342 | new; TeX puts a text fraction's bar on the axis (within a few hundredths); a superscript's fraction sits about 0.3 em over it |
| `ROOT_BAR_EM` (WP-DR) | 0.3 | src/stages/s3-lines.ts | how far a radical's overbar may start from the "√"'s end, and lie over its top | the sign's size | W-1344 | new; TeX starts the rule at the sign's right edge, its top level with the sign's |
| `PIECE_GAP_EM` (WP-DR) | 0.15 | src/stages/s3-lines.ts | how far under the end of a bar's piece the next piece may start | the piece's size | W-1345 | new; across seven maths papers TeX's pieces lay −0.04 to 0.07 em apart, while the norm bars opening two rows of a display one under the other lay 0.26 em apart and more |
| `HANG_BOX_EM` (WP-DR) | 1.5 | src/stages/s16-floats.ts | the least height of a lone glyph taken for a big sign by its box | the run's size | W-1352 | new; TeX's display integrals and sums stand 2.2 em and more, text-style ones 1.4 em, accents and letters under 1.2 em |
| `NEST_GAP_EM` (WP-DR) | 0.3 | src/stages/s3-scripts.ts | how far a script's own script may start from that script's end | the script's size | W-1346 | new; a script follows its base with no space; a third of an em keeps a separate term out |
| `STACK_ROW_EM` (WP-DY) | 0.8 | src/stages/s3-scripts.ts | how far apart two baselines of a term's own-size runs are to be two stacked rows | the term's size | W-1459 | new; runs of one row share a baseline within a few hundredths of an em, while TeX stacks a binomial's rows more than an em apart in a line and further in a display |
| `HANG_AXIS_MAX_EM` (changed in WP-DR) | 1.6 | src/stages/s3-lines.ts | most distance of the row's axis under a hanging sign's top | the sign's size | W-1348 | was 1.4; TeX's \Bigg is 3 em tall, centred on the axis |
| `BAR_REACH_EM` (WP-DR) | 0.5 | src/stages/s16-floats.ts | how far over or under a display group's box a fraction bar may lie and become part of it | body size | W-1349 | new; TeX sets a display fraction's numerator about 0.4 em over its bar |
| `UNDER_LIMIT_EM` (WP-DR) | 2 | src/stages/s3-lines.ts | how far under a hanging sign's top a limit set under it may start | the sign's size | W-1352 | new; a display ∑ is about 1.4 em tall and its limit follows a few tenths of an em under it |
| (none, WP-DR) | | src/stages/s16-floats.ts | W-1351 reuses the line pitch (`m.linePitch`) and `EQUATION_JOIN_LP`; W-1350, W-1353 and W-1354 add no limit | | | |
| `STROKE_INK`, `STROKE_PAPER` (WP-DR) | 128, 192 | src/stages/s16-floats.ts | grey levels (0-255) of ink and of paper around a one-pixel stroke in an equation picture | grey level | W-1355 | new; midway, and a quarter from white (anti-aliased edges are lighter than ink) |
| (none, WP-DR) | | src/stages/s2-characters.ts, src/stages/s3-lines.ts | W-1356 widens font names; W-1357 adds no limit | | | |
| `PARAGRAPH_END_GAP_EM` (WP-DR) | 0.3 | src/stages/s16-floats.ts | the most room between a paragraph's last line and the full prose line over it, for W-1358 | × B | W-1358 | new; lines of a paragraph lie about 0.2 em apart, while TeX's display skip is about 1 em |
| `OPEN_RELATION_END` (WP-DR) | — | src/stages/s9-paragraphs.ts | the signs a line may end on and run on (= < > ≤ ≥ ≈ ≠ ≡ + − ×) | — | W-1359 | none, a closed set of signs |
| `TALL_INK_EM` (WP-DS) | 0.2 | src/stages/s9-paragraphs.ts | how far one line's ink must reach past the other's plain letters for the step between them to count as opened by tall ink | × smaller line size | W-1384 | new; a fraction's or a sum's limits reach 0.4 em or more past the letters, while letters of one font differ by under 0.1 em |
| `NUDGE_EM` (WP-DS) | 0.25 | src/stages/s9-paragraphs.ts | how much further in than a left of its segment a wrapped line may start and go on | × line size | W-1383 | new; TeX's null-delimiter space is 1.2 pt (0.12 em at 10 pt), a paragraph indent an em or more |
| (none, WP-DS) | | src/stages/s3-lines.ts, src/stages/s16-floats.ts | W-1380 reuses W-1344's measures (the inner rule within 1.5 em under the radical's) and `SUPSUB_SIZE_RATIO`; W-1385 reuses `SUPSUB_SIZE_RATIO`; W-1386 and W-1388 reuse B and W-92's 0.3 em baseline tolerance; W-1381, W-1387, W-1389 and W-1390 add no limit | | | |
| `AXIS_TITLE_MAX_SHARE` (WP-DU) | 0.5 | src/stages/s16-floats.ts | the widest word in a row of outlined shapes under or over a figure that may be its axis titles | × figure width | W-1411 | new; an axis title spans a panel's axis at most, while a caption line drawn as outlines has words across most of the figure only when the figure is narrow; reuses W-1337's 2 B shape size and reach |
| (none, WP-DU) | | src/stages/s3-lines.ts, src/stages/s16-floats.ts, src/stages/s18-links.ts | W-1410 adds no limit; W-1411's turned box uses the run's own height and baseline; W-1412 uses closed word lists | | | |
| (none, WP-DK) | | src/stages/s5-furniture.ts | W-1360: a note mark of 1 to 3 digits (a superscript note number in a book runs to the hundreds, never further) and a note text of at least 2 words that opens with a letter (a bare folio row with a one-word title is W-18's folio line, which W-1360 leaves alone); the mark must be cited as a superscript on the same page, so no count is tuned |
| (none, WP-GL) | | src/stages/s5-furniture.ts | W-1840 reuses `HEAD_WRAP_GAP`, `SAME_SIZE_TOL` and `COLUMN_MIN_ROWS`, and takes a note's number to four digits (a thesis numbers its notes to the end); W-1842 reuses `HEAD_WRAP_GAP` and `SAME_SIZE_TOL`; W-1845 takes a line to be full when the number under it would end within its own type size of the column's edge; W-1843 compares two counts of pages | | | |
| (none, WP-GL, second part) | | src/stages/s8-footnote-zones.ts, src/stages/s12-joins.ts, src/stages/s15-footnotes.ts | W-2176 takes a line to be full by W-34's test, and text of more than one line to be running text; W-2177 reuses W-71's tolerance; W-2178 takes the line pitch of a note to be 0.5 to 1.5 × its size and a line to be full within 2 em of the edge; W-2179 takes a number to be a mark under 0.8 × the size of the word beside it (raised numbers are 0.6 to 0.7) and to be beside its text within 3 em | | | |
| `RISING_NUMBERS_MIN` (WP-GP) | 0.9 | src/stages/s16-contents.ts | page numbers that are no smaller than the one before, for the numbers put back to count as kept | share | W-1882 | contents and lists of figures rise all the way; a second list on the page can start again |
| `NUMBER_COLUMN_MIN` (WP-GP) | 3 | src/stages/s5-furniture.ts | numbers under one another that are a column of a list | pieces | W-1883 | two can fall under each other by chance |
| `NUMBER_STEP_MAX_EM` (WP-GP) | 6 | src/stages/s5-furniture.ts | from a number of a list to the next above or below | × size | W-1883 | list rows stand within a few lines; a page number stands far from the numbers in the text |
| `SAME_ROW_EM` (WP-GP; the value of WP-G's rule, named) | 0.3 | src/stages/s5-furniture.ts | how far apart baselines on one row are, and the edges of one column of numbers | × the line's size | W-22, W-1883 | as `ROW_BASELINE_TOL` in S17 |
| `MATHS_STATEMENTS_MIN` (WP-DW) | 3 | src/constants.ts | paragraphs opening with a numbered statement's label (with one proof) that make a book one of statements and proofs, whose gaps are never scene breaks | count | W-1449 | new; one theorem or lemma can be quoted in any book, three numbered ones and a proof are a paper's or a textbook's way of setting its argument |
| `FLOAT_SENTENCE_MAX_BLOCKS` (WP-DW) | 3 | src/stages/s16-floats.ts | blocks a float steps over to reach the end of the sentence it interrupted | blocks | W-1456 | new; a sentence runs on through a display or two and a "where …" line; further on the float would leave its page's text |
| `CAPTION_RUN_ON_STEP` (WP-DW) | 2 | src/stages/s16-floats.ts | how far below a caption line that stops mid-sentence its lower-case run-on line may be | × caption size | W-1457 | new; the usual reach is 1.6 × size, a fraction or subscript in a line adds up to half a size, and the run-on needs mid-sentence plus a lower-case start at the same left |
| (none, WP-DW) | | src/stages/s9-paragraphs.ts, s10-block-types.ts, s14-headings.ts, s15-footnotes.ts, s16-floats.ts, s16-references.ts, s18-links.ts | W-1440 reuses `CAPTION_MAX_GAP_LP` and W-300's label form; W-1446 reuses `HEADING_MAX_WORDS`, `HEADING_MAX_LINES` and `HEADING_SIZE_RATIO`; W-1447 goes one level past `NAV_MAX_DEPTH` for numbered entries only; W-1452 takes half the lines; W-1441, W-1442, W-1443, W-1444, W-1445, W-1448, W-1450, W-1451, W-1453, W-1454 and W-1455 add no limit (closed word and sign lists) | | | |
| `SET_OFF_LP` (WP-DV) | 1.35 | src/stages/s16-floats.ts | the least room between a set-off maths row and the text line over it (and under it) | × the column's own line pitch | W-1420 | new; display skips add at least half a line to the pitch, so a set-off row sits 1.5 pitches or more from its neighbours, while a line of a paragraph sits one pitch away; the pitch is the column's median, so a page's tighter or looser setting moves it |
| `SET_OFF_MATH_SHARE` (WP-DV) | 0.5 | src/stages/s16-floats.ts | the least share of a set-off row's characters in maths fonts or signs | share | W-1420 | new; above W-92's 0.3, since the row need not be inset |
| `FLUSH_NUMBER_GAP_EM` (WP-HC) | 2 | src/stages/s16-floats.ts | the least room between a numbered row set flush with its column and its number | × body size | W-2280 | new; a justified line of prose leaves no such gap |
| `SET_OFF_MIN_CHARS` (WP-DV) | 8 | src/stages/s16-floats.ts | the fewest characters of a set-off row | characters | W-1420 | new; shorter rows are W-92's lone signs and numbers |
| `STANDARD_COLUMN_EM` (WP-DV) | 26 | src/stages/s16-floats.ts | the standard EPUB's text column | em of body text | W-1420 | derived: the 6-inch screen's 52 characters per line (the fit pass's measure) at half an em each; measured on KOReader shots, a picture 20.8 em wide spans 571 of the 727 px column, so about 26.5 em |
| `SET_OFF_LEGIBLE_SCALE` (WP-DV) | 0.7 | src/stages/s16-floats.ts | the least scale on the standard column of a picture holding rows that are displays only by W-1420; below it those rows stay text | × body size | W-1420 | new; a picture wider than 37 em; below this a picture's letters read as small print next to the body text |
| `NEIGHBOUR_REACH_EM` (WP-DV) | 0.3 | src/stages/s16-floats.ts | how far past its line box and runs' ink a neighbour's ink may reach | × its size | W-1422 | new; a script's or a big sign's foot past the font box |
| `HANG_PAD_EM` (WP-DV) | 1.2 | src/stages/s16-floats.ts | the room drawn under an equation holding a hanging big sign | × B | W-1422 | new; a big bracket or radical hangs about an em under its own box |
| `PROOF_MARK_SQUARE`, `PROOF_MARK_MIN`, `PROOF_MARK_MAX`, `PROOF_MARK_CLEAR` (WP-DV) | 0.2, 0.3, 1.0, 2 | src/stages/s2-characters.ts | a drawn square's sides' difference (× side), its side (× text size) and the clear room after it on its baseline (em) | | W-1423 | new; amsthm's box is about 0.65 em a side; a check box has words after it |
| `PROOF_MARK_LINE` (WP-DX) | 0.7 | src/stages/s2-characters.ts | how far from a proof mark's baseline (em) a run still belongs to its line, for the line's end | | W-1423 | new; a script or a fraction's numerator and denominator sit within about 0.5 em, the next line is 1.2 em away |
| `SLASH_FRACTION_GAP` (WP-DV) | 0.3 | src/stages/s3-lines.ts | the most gap between a slash fraction's runs | × line size | W-1426 | new; the terms touch the slash in \nicefrac and xfrac |
| `NULL_DELIMITER_EM` (WP-DV) | 0.15 | src/stages/s3-lines.ts | the most gap before a fraction in a script that runs on | × line size | W-1427 | new; TeX's null delimiter space is 1.2 pt, 0.12 em at 10 pt |
| (none, WP-DV) | | src/stages/s16-floats.ts, src/stages/s9-paragraphs.ts, src/stages/s2-characters.ts | W-1421 reuses B and two line pitches; W-1420's lead-in word reuses W-92's prose-word test; W-1424 and W-1425 use closed lists of fonts and names | | | |
| `MATH_SCRIPT_GAP_EM` (WP-DZ) | 0.25 | src/stages/s11-inline-styles.ts | gap below which a script stays against a maths letter | × base letter size | W-1470 | a quarter-em space, the ordinary word gap in the synthetic lines, measured at the base size |
| `FUNCTION_PAREN_GAP_EM` | 1/3 | src/stages/s11-inline-styles.ts | maximum exclusive gap for an inline function's parentheses | × parenthesis font size | W-2581 | ordinary third-em word space |
| `MATH_STACK_WIDTH_EM` (WP-EG) | 3 | src/stages/s3-lines.ts | farthest end of a script rendered in one unbreakable stack | em from the base run's right edge | W-1530 | short indices can share a box on narrow readers. Longer indices keep ordinary script markup so they can wrap. |
| `MIN_WIDE_PAIRS` (WP-EJ) | 2 | src/extract/tracked.ts | least number of wide glyph pairs on a page using pair positioning for most text | operations | W-1550 | require independent repetition to distinguish occasional tracking from paired typesetting |
| `PAIR_WORD_EM` (WP-EJ) | 0.1 | src/extract/tracked.ts | minimum character spacing across a separately positioned pair at an extracted word break | × font size | W-1550 | twice the tracking threshold. The observed narrow word gaps start at 0.117 em. |
| `PROSE_COLUMNS` (WP-EP) | 3 | src/stages/s6-reading-order.ts | adjacent columns needed to recover prose split into strips | columns | W-1610 | two similar gutters corroborate the column width |
| `PROSE_COLUMN_ROWS` (WP-EP) | 6 | src/stages/s6-reading-order.ts | minimum depth of each source column | rows | W-1610 | twice COLUMN_MIN_ROWS to exclude short labels and captions |
| `SCENE_MIN_SHARE` (WP-EU) | 1/3 | src/stages/parallel-text.ts | minimum extent of a facing illustration along each page axis | fraction of width and height | W-1620 | distinguish a scene occupying most of one side of the spread from an ornament |
| `PAIRED_GUTTER_EM` (WP-EX) | COLUMN_GAP_EM / 3 | src/stages/s16-tables.ts | minimum whitespace between aligned values beneath independent labels | body em | W-1650 | at least TABLE_MIN_ROWS pairs corroborate a narrow gutter |
| `PANEL_CENTRE_EM` (WP-EZ) | 2 | src/stages/s16-floats.ts | centre tolerance for panels over a shared caption | body em | W-1671 | allow space for a short legend |
| `FIGURE_MIN_EM` | 4 | src/stages/s16-floats.ts | a picture between two rules is at least this tall to be a captioned figure | body em | W-1761 | a mark or an icon beside text is one to three lines tall; the same height the photo-over-caption test uses; also a repeated image with its own caption (W-1833) |
| `BAND_CAPTION_MIN_WORDS` | 4 | src/stages/s16-floats.ts | a caption in a table's band opens with this many bold words | words | W-1765 | the caption word, its number and a title of two words; a cell "Table 7" is a cell |
| `UNDERLINE_EM` | 0.3 | src/stages/s16-floats.ts | a rule this near under a line's baseline, inside the line and ending where it ends, underlines words | em | W-1762 | underlines are drawn 0.1 em under the baseline; a table's rule clears the descenders |
| `CUT_LINE_SHARE` | 0.8 | src/stages/s10-block-types.ts | the lines of a paragraph the page cuts, save its last, reach this share of the widest | share | W-1776 | a justified or ragged paragraph fills its lines; labels one under another do not |
| `BAND_PAD_LINES` | 1.5 | src/stages/s16-floats.ts | a caption's band is at most its lines and this much taller | lines | W-1765 | padding over and under one line |
| `BAND_LEADING` | 1.2 | src/stages/s16-floats.ts | a line of a band, for its height | × line size | W-1765 | ordinary leading |
| `TAB_MAX_HEIGHT_EM` | 3 | src/stages/s6-boxes.ts | a frame's title tab is at most this tall | em | W-1767 | one line with its padding |
| `CARD_ROOM_LINES` | 2 | src/stages/s6-reading-order.ts | the blank a card leaves in the text beside it, at least | lines | W-1767 | more than a paragraph's gap |
| `FOOT_GAP_LINES` | 2 | src/stages/s6-reading-order.ts | the blank over a page's foot line, at least | lines of its size | W-1768 | more than a paragraph's gap |
| `MARK_TOUCH_EM` | 0.15 | src/stages/s3-lines.ts | a raised mark starts this near its word's end, and is raised by more | × word size | W-1769 | less than a word space (about 0.25) |
| `MARK_RISE_EM` | 0.6 | src/stages/s3-lines.ts | a raised mark's baseline is less than this over its word's | × word size | W-1769 | under the height of a capital (about 0.7) |
| `STACK_PITCH_EM` | 1.8 | src/stages/s14-headings.ts | lines of one stack start at most this far below one another | × line size | W-1770 | open leading; a section's space is wider |
| `FLUSH_TITLE_SHARE` | 0.5 | src/stages/s14-headings.ts | a title with no number, set flush on two lines or more, fills this share of the measure | share | W-1771 | labels one under another are short; a title that turned filled its line |
| `FOLIO_PLACE_MIN` | 4 | src/stages/s5-furniture.ts | folios before one is judged by the others' place | folios | W-1773 | fewer show no habit |
| `FOLIO_PLACE_LINES` | 3 | src/stages/s5-furniture.ts | folios this near in height stand level | × its size | W-1773 | a drifting foot moves by a line or two |
| `CREDIT_STEP_EM` | 1.7 | src/stages/s16-photo-credits.ts | a turned line goes on with the credit beside it | × its size | W-1775 | open leading |
| `CREDIT_REACH_EM` | 2 | src/stages/s16-photo-credits.ts | a credit stands beside a picture | × its size | W-1775 | a line's room between them |
| `NOTE_REACH_EM` | 3 | src/stages/s16-sideways.ts | a line this near a sideways table is one of its notes | × its size | W-1850 | a blank line or two under a table |
| `TABLE_MIN_LINES` | 4 | src/stages/s16-sideways.ts | lines under a table caption with no rules found | lines | W-1850 | fewer are no table |
| `PAD_PT` | 3 | src/stages/s16-sideways.ts | padding of a turned picture | pt | W-1850 | keeps the outer rules in it |
| `CREDIT_SMALL` | 0.85 | src/stages/s16-photo-credits.ts | a credit known by its shape is at most this large | × B | W-1852 | credits are set in small type; sideways prose is not |
| `CREDIT_PAGE_EDGE` | 0.06 | src/stages/s16-photo-credits.ts | …or stands in this outer share of the page | page width | W-1852 | inside a page's margin |
| `CREDIT_PICTURE_EM` | 10 | src/stages/s16-photo-credits.ts | a picture it stands at, at least, both ways | × its size | W-1852 | less is an icon or a logo |
| `CREDIT_REPEATS` | 3 | src/stages/s16-photo-credits.ts | a line on this many pages is a running line | pages | W-1852 | as furniture repeats |
| `WORD_GAP_EM` (WP-HF; WP-GM's value, named) | 0.1 | src/stages/s16-photo-credits.ts | a gap in a turned line that parts two words | × its size | W-1775 | wider than kerning |
| `SPACED_WORD_GAP_EM` (WP-HF) | 0.25 | src/stages/s16-photo-credits.ts | …and in a letter-spaced line | × its size | W-2029 | tracking is under it, a word's space and its tracking over it |
| `SPACED_MIN_GAPS`, `SPACED_PIECE_LETTERS` (WP-HF) | 4, 3 | src/stages/s16-photo-credits.ts | letter gaps a letter-spaced line has at least, and letters to a piece at most | gaps, letters | W-2029 | a line drawn word by word has longer pieces |
| `FULL_LINE_EM` (WP-HF) | 2 | src/stages/s16-sideways.ts | a paragraph's last line this near its column's edge fills it | × its size | W-2025 | ragged lines end within a short word of the edge |
| `TURNED_SPACE_EM` | 0.15 | src/stages/s19-ledger.ts | a gap between runs of a turned line that is a space | × its size | W-1853 | under a word space (about 0.25) |
| `CELL_RULE_COVER` | 0.9 | src/stages/s16-diagrams.ts | a cell's rules run along this share of its text's sides | share | W-1778 | pieces of a rule meet within a hair; a rule under part of a line is no cell's |
| `HEAD_MAX_ROWS` | 3 | src/stages/s16-tables.ts | rows of names under a group's label | rows | W-1779 | the most header rows a ruled table is given (W-130) |
| `PHOTO_MIN_EM` | 2 | src/stages/s16-photo-tables.ts | a photo in a table's cell is at least this large both ways | × B | W-1781 | less is an icon (as W-1160) |
| `FULL_RULE_SHARE` | 0.9 | src/stages/s16-table-pictures.ts | a rule that closes a table runs across this much of its region | share | W-1830 | a table's outer rules run its full width; a rule over a group of columns, or between a figure's panels, does not |
| `TABLE_RULE_SHARE` | 0.5 | src/stages/s16-table-pictures.ts | a rule of the table runs across this much of it | share | W-1831, W-1832 | less is an underline or a stroke of a drawing |
| `TABLE_RULES` | 2 | src/stages/s16-table-pictures.ts | rules a table with no caption has at least | rules | W-1830 | one alone can part a figure from the text |
| `NOTE_WORDS` | 3 | src/stages/s16-table-pictures.ts | words in a line of a table's notes | words | W-1830 | less is a label of the figure below |
| `CELL_SHARE` | 0.8 | src/stages/s16-table-pictures.ts | a picture lies this much in its column, or on another picture | share of its width | W-1831 | room for a picture that touches its cell's edge |
| `MARK_MIN_EM` | 0.5 | src/stages/s16-table-pictures.ts | a mark alone in a cell is at least this large both ways | × B | W-1831 | a tick is about a letter tall; less is a speck |
| `LABEL_SHARE` | 0.5 | src/stages/s16-table-pictures.ts | words on a picture that make it a drawing with labels | share of words | W-1832 | most of them |
| `OWN_EDGES_ACROSS` | 1/3 | src/stages/s6-reading-order.ts | at most this share of a page's lines run across its own gutters | share of lines | W-1766 | a title over two columns: up to a quarter; full-width text with examples: half or so |
| `WORD_GAP_EM` | 0.6 | src/stages/s16-tables.ts | pieces of one label stand less than this apart | × type size | W-1763 | wider than a justified word space, under a column's gap |
| `AXIS_LABEL_EM` (WP-EZ) | 3 | src/stages/s16-floats.ts | margin for tick labels | body em | W-1672 | retain small numeric ticks outside the axis |
| `TICK_ROWS` (WP-EZ) | 3 | src/stages/s16-floats.ts | minimum scale marks | ticks | W-1672 | two intervals distinguish an axis from a pair of labels |
| `INSET_IMAGE_SHARE` (WP-EZ) | 0.8 | src/stages/s16-floats.ts | minimum inset extent per axis | fraction | W-1674 | a narrow border leaves most of its area to the graphic |
| `MIN_PANELS` (WP-FA) | 3 | src/stages/s16-posters.ts | minimum number of parallel panels | panels | W-1680 | require repeated gutters |
| `MIN_RULES` (WP-FA) | 4 | src/stages/s16-posters.ts | minimum number of levels with matching horizontal rules | levels | W-1680 | distinguish panels with an interior section from ordinary headings |
| `MIN_MARKS` (WP-FA) | 3 | src/stages/s16-posters.ts | minimum number of like marks near labels | marks | W-1682 | corroborate map symbols beyond a pair |
| `MIN_FIELDS` (WP-FB) | 4 | src/stages/s9-reference.ts | least controls on a mixed blank form | controls | W-1690 | require multiple choices and text fields to establish the form |
| `MAX_LABEL_DISTANCE` (WP-FB) | 2 | src/stages/s9-reference.ts | maximum gap or continuation indent for adjacent labels | local em | W-1690 | avoid attaching a distant label to a field |
| `WRAP_PITCH` (WP-FB) | 1.4 | src/stages/s9-reference.ts | maximum baseline gap on a wrapped label | local em | W-1690 | allow ordinary leading within a label |
| `COLUMN_GAP` (WP-FB) | 1 | src/stages/s9-reference.ts | minimum persistent gutter | local em | W-1690 | distinguish a gutter from word spacing |
| `RULE_SHARE` (WP-FB) | 0.5 | src/stages/s9-reference.ts | shortest band divider or card banner | page width | W-1690, W-1691 | distinguish a spanning heading from a small icon |
| `MIN_PAIRS` (WP-FB) | 4 | src/stages/s9-reference.ts | minimum complete keyboard pairs in each banner | pairs | W-1691 | require consistent rows across successive cards |
| Margin strip (WP-FC) | 10% | src/stages/s16-images.ts | farthest masthead or footer from the page edge | page height | W-1701 | confine moves to marginal graphics |
| Label spacing (WP-FC) | 2 | src/stages/s16-images.ts | minimum distance between label centres | label height | W-1702 | leave room for separate illustrations |
| Field width (WP-FC) | 50% | src/stages/s14-cards.ts | minimum write-in box length | card width | W-1703 | exclude narrow checkboxes |
| MARK_LEVELS (WP-GF) | 3 | html-to-epub/src/footnotes.ts | boxes round a link's target that may name it a note | boxes | W-1800 | new |
| BESIDE_WORDS (WP-GF) | 5 | html-to-epub/src/footnotes.ts | fewest words beside a list's notes that are text of their own | words | W-1801 | new |
| RECORD_LINKS_CHARS (WP-GF) | 120 | html-to-epub/src/footnotes.ts | longest row of links to a reference's records | characters | W-1801 | new |
| PICTURE_LINK_CHARS (WP-GF) | 60 | html-to-epub/src/index.ts | longest text beside a figure's picture in its box | characters | W-1814 | new |
| ROW_KEPT (WP-GF) | 3 | html-to-epub/src/index.ts | kept blocks of a row that show it is the text's | blocks | W-1808 | new |
| OPENING_PARAGRAPHS (WP-GF) | 3 | html-to-epub/src/index.ts | fewest paragraphs of a first part put back | paragraphs | W-1809 | new |
| SPOKEN_HEADINGS (WP-GF) | 3 | html-to-epub/src/index.ts | fewest headings of a rank that are sentences in an interview | headings | W-1813 | new |
| FOLD_PROSE (WP-GF) | 100 | html-to-epub/src/preclean.ts | characters of a paragraph that make a folded box text | characters | W-1807 | new |
| SECTION_PROSE (WP-GF) | 40 | html-to-epub/src/preclean.ts | characters of a paragraph that make a box named like furniture a section | characters | W-1803 | new |
| FIGURE_TEXT_CHARS (WP-GF) | 300 | html-to-epub/src/sanitize.ts | longest text set with a figure's caption; longer follows the figure | characters | W-1806 | new |
| FIGURE_TEXT_WORDS (WP-GF) | 5 | html-to-epub/src/sanitize.ts | fewest words in a line of a figure's text | words | W-1806 | new |
| `MATH_RULE_MAX_PT` (WP-GA) | 1.5 | src/extract/math-glyphs.ts | the thickest path taken as a fraction bar, radical top or overline | pt (absolute) | W-1730 | TeX's rules are 0.4 pt at 10 pt; a rule is read before the glyphs near it, so it cannot be a multiple of theirs. A PDF magnified more than about 3.5× loses its fraction bars (its formulas keep the runs' text) |
| `FORMULA_SPACE_EM` (WP-GA) | 0.15 | src/math/equation-text.ts | a gap between two parts of a formula written as a space | × the glyphs' size | W-1730 | TeX's thin space is 1/6 em; a medium space round a binary operator is wider |
| `FORMULA_PAD_EM` (WP-GA) | 0.1 | src/math/inline-formulas.ts | how far past a fraction's runs its glyphs may reach and still be read | × the fraction's size | W-1731 | room for rounding between the runs' boxes and the glyphs' |
| (inline, W-1730) | 0.05–1.5 | src/math/equation-layout.ts | the reader's position tolerances: script size and height, line gaps, accent and limit reach, digit and arrow joins | × the glyphs' size (em) | W-1730 | from the draft prototype measured on TeX equations; not yet named constants, not measured on non-TeX layouts; a reading outside them doubts and changes nothing |
| `INLINE_SCRIPT_FLOOR` (WP-GA) | 0.75 | src/math/equation-layout.ts | an inline formula's glyph set on a base this many times the line's size or smaller may carry a script as big as itself | × line size | W-1731 | a script is 0.7 of its base (7 on 10, 5 on 7): above 0.75 the base is at the line's size, where a same-size "script" is an accent or arrow |
| `INK_MIN_EM` (WP-GD) | 0.005 | src/extract/math-fonts.ts | a contour smaller than this both ways is no ink | em | W-1793 | below a hairline at any size; some fonts open each glyph with an empty two-point contour |
| `MAX_PATH_NUMBERS` (WP-GD) | 2048 | src/extract/math-fonts.ts | an outline longer than this is not read | path numbers | W-1793 | a sign has tens of points; bounds the work on ornate glyphs |
| `BAR_MAX_EM`, `BAR_MIN_RATIO` (WP-GD) | 0.12, 2.5 | src/extract/math-fonts.ts | a bar is at most this thick and this many times longer than thick | em, ratio | W-1793 | TeX's rules are 0.04 em; a bold rule stays under 0.1, a letter "l" or "I" is far thicker for its length only in sans faces, which the rule does not read (it reads only missing or known-wrong text) |
| `BAR_MAX_POINTS` (WP-GD) | 8 | src/extract/math-fonts.ts | a bar has at most this many corners | points | W-1793 | four corners, two more per rounded end |
| `RAISED_MIN_EM` (WP-GD) | 0.08 | src/extract/math-fonts.ts | a dot or a cross's centre sits at least this far above the baseline | em | W-1793 | tells "·" from "." and "+" from a dagger's foot; maths axis is near 0.25 em |
| `BRACKET_DEPTH_EM`, `BRACKET_MIN_EM` (WP-GD) | 0.1, 0.75 | src/extract/math-fonts.ts | a delimiter reaches at least this far below the baseline and is this tall | em | W-1793 | TeX's text-size delimiters reach 0.25 em down and are 1 em tall; letters with descenders are wide or have more contours |
| `PAREN_MAX_POINTS` (WP-GD) | 16 | src/extract/math-fonts.ts | a parenthesis has at most this many points | points | W-1793 | measured 11 to 16 in TeX's text and extension fonts; a brace has more |
| `CROSS_MAX_POINTS` (WP-GD) | 20 | src/extract/math-fonts.ts | a one-contour plus has at most this many points | points | W-1793 | 12 corners, plus rounded ends (13 to 16 measured) |
| `PRIME_MIN_EM`, `PRIME_MAX_EM` (WP-GD) | 0.35, 0.7 | src/extract/math-fonts.ts | a prime's height | em | W-1793 | TeX's prime is 0.5 em tall; an accent is lower, a slash taller |
| `STEM_MIN_EM` (WP-GD) | 0.5 | src/extract/math-fonts.ts | the least height of an upright bar read as "\|" | em | W-1793 | TeX's bar is 1 em tall; a comma or semicolon tail, a thin upright shape too, is about 0.3 em |
| `DOT_MAX_EM` (WP-GD) | 0.16 | src/extract/math-fonts.ts | a dot is at most this big both ways | em | W-1793 | TeX's centred dot is 0.1 em |
| `SAME_SPAN` (WP-GD) | 0.08 | src/extract/math-fonts.ts | two bars of "=" start and end within this | em | W-1793 | they are the same bar drawn twice |
| `SQUARE_SHARE` (WP-GJ) | 0.85 | src/extract/math-fonts.ts | the share of every contour's outline that runs level or upright in a glyph drawn in level and upright strokes (a floor, a bracket), its rounded stroke ends the rest | share | W-1863 | a floor with rounded ends runs about 90% level or upright; a Greek letter's bowls and slants (µ, β) much less |
| `SQUARE_SLOPE` (WP-GJ) | 0.02 | src/extract/math-fonts.ts | the most an edge leans (across over along) and still runs level or upright, in a floor's outline | ratio | W-1863 | a floor's strokes are set exactly level and upright; a curve flattened into short edges leans more along most of them |
| `SQUARE_EM` (WP-GD) | 0.012 | src/extract/math-fonts.ts | a straight bar's corners lie within this of its box | em | W-1793 | a slanted stroke (prime, slash) has corners off its box |
| `OMS_MIN_AGREE` (WP-GD) | 2 | src/extract/math-fonts.ts | outline-read signs at their layout codes before a font is read by the layout | signs | W-1794 | one agreement can be chance; any disagreement stops it |
| `MATHS_MIN_SIGNS` (WP-GD) | 2 | src/extract/math-fonts.ts | different maths signs a font's misread glyphs must read before the font is read at all | signs | W-1787 | a lone bar is a hyphen in a text face; two kinds of sign are maths |
| `PICTURE_PAD_EM` (WP-GD) | 0.08 | src/stages/s3-inline-pictures.ts | padding left and right of an inline picture's runs | × the line's size | W-1782 | italic overhang and antialiased edges |
| `PICTURE_EDGE_EM` (WP-GD) | 0.02 | src/stages/s3-inline-pictures.ts | padding above and below an inline picture's runs | × the line's size | W-1782 | the runs' boxes hold ascenders and descenders already; more takes in a table rule just below |
| `PICTURE_MAX_CHARS` (WP-GD) | 24 | src/stages/s3-inline-pictures.ts | the longest stretch drawn as one inline picture | characters | W-1782 | a formula longer than this wraps badly as a picture; its unread glyph becomes U+FFFD |
| `LINE_APART_EM` (WP-GJ) | 0.9 | src/stages/s3-inline-pictures.ts | how far another run's baseline is from an inline picture's for it to be on another line | × the line's size | W-1861 | under a line pitch (about 1.2 em) and over a script's shift |
| `ASCENT_EM`, `DESCENT_EM` (WP-GJ) | 0.8, 0.25 | src/stages/s3-inline-pictures.ts | how far the text of the lines over and under an inline picture reaches from their baselines, painted out of it | × that line's size | W-1861 | a Latin face's ascenders and descenders; a picture's own glyphs a line pitch away keep the rest |
| `OVERHANG_EM` (WP-GJ) | 0.15 | src/stages/s3-inline-pictures.ts | how far another line's end letters may reach past its run's sides, painted out of an inline picture | × that line's size | W-1861 | the hook of a roman "f" or an italic letter's overhang |
| `TALL_BOX_EM` (WP-GJ) | 2 | src/stages/s3-inline-pictures.ts | an inline picture's box taller than this is a masked font's, not its glyphs' | × the line's size | W-1861 | a line's tallest inline signs (a bracket, a sum, a script over a script) stay under 2 em; a masked font's box is about 4 |
| `SIGN_UP_EM`, `SIGN_DOWN_EM` (WP-GJ) | 1.2, 0.5 | src/stages/s3-inline-pictures.ts | the reach over and under its baseline such a box is held to | × the line's size | W-1861 | a bracket, an accent over a capital and a superscript's top stay under 1.2 em; a subscript's or a descender's foot under 0.5 |
| `INK_EDGE_EM` (WP-GJ) | 0.05 | src/stages/s16-inline-pictures.ts | paper kept over and under an inline picture's ink | × the line's size | W-1861 | a pixel or two at 48 pixels an em |
| `RULE_PAST_EM` (WP-GJ) | 0.3 | src/stages/s16-inline-pictures.ts | how far past both sides of an inline picture a level line of ink runs to be a rule of the page | em | W-1861 | a sign's stroke ends within its own advance; a table rule runs on across the cell |
| `RULE_MAX_EM` (WP-GJ) | 0.15 | src/stages/s16-inline-pictures.ts | the thickest such rule | em | W-1861 | table rules are under 0.1 em; a cell's tint covers the whole line |
| `INLINE_STROKE_PX` (WP-GJ) | 3 | src/stages/s16-inline-pictures.ts | the fewest pixels a level stroke of an inline picture is drawn thick | pixels | W-1861 | a reader shows a 48-pixels-an-em picture at about 16 to 20 pixels an em, a third of its size; picking rows, it meets a stroke three pixels thick |
| `INLINE_PICTURES_PER_PAGE` (WP-GD) | 30 | src/stages/s3-inline-pictures.ts | inline pictures one page may gain | pictures | W-1783 | a dense page of TeX maths has a few dozen unread signs at most; more means the font is unreadable and pictures would swamp the text |
| `INLINE_PICTURE_PX_PER_EM` (WP-GD) | 48 | src/stages/s16-inline-pictures.ts | an inline picture's resolution | pixels per em | W-1782 | sharp on a 300 dpi screen at 1.5 em; small files |
| `PAPER_FILL` (WP-GD) | #f0f0f0 to #ffffff | src/extract/pdfjs.ts | a text fill a reader cannot tell from white paper | colour | W-1784 | anything lighter than 94% grey vanishes on white |
| W-1785 ratios (WP-GD) | 0.4–0.85, 0.08–0.6, 8 | src/extract/pdfjs.ts (`splitScriptHeads`) | a script draw's size against the next draw's, its baseline shift in that em, and its longest text | ratio, em, characters | W-1785 | the same bounds as W-1710: a script is 0.5 to 0.8 of its base and sits 0.1 to 0.5 em off the line |
| `LOWERED_RATIO`, `LOWERED_SHIFT`, `LOWERED_MAX_DIGITS` | 0.4–0.85, 0.08–0.6, 8 | src/extract/pdfjs.ts | the eligible size, baseline shift and maximum digit count | ratio, em, digits | W-2610 | uses the script limits in W-1710 and W-1785 |
| `LOWERED_CONTEXT` | 16 | src/extract/pdfjs.ts | decoded context matched on each side | characters | W-2610 | several words' worth of nearby text |
| `LOWERED_JOIN`, `LOWERED_SAME`, `LOWERED_SPACE` | 0.12, 0.01, 1 | src/extract/pdfjs.ts | the contact tolerance, same-baseline and size tolerance, and largest advance across a word space | em | W-2610 | a small part of the body em allows glyph kerning and slight baseline variation, with the word-space bound from W-1740 |
| stacked row guard | 3:1 bar aspect ratio, 1 em baseline distance | src/extract/pdfjs.ts | a thin rule within the item's vertical band with centered terms close above and below | ratio, em | W-2610 | same shape criterion as W-1301, with the vertical search confined to the neighboring row |
| `DASH_REACH` (WP-GD) | 0.3 | src/extract/pdfjs.ts | how far a dash may start from, and sit off the baseline of, the item after it | × that item's size | W-1786 | a script is raised or lowered 0.3 em or more, so a dash within it shares the item's line |
| `DASH_SAME` (WP-GD) | 0.05 | src/extract/pdfjs.ts | a dash larger than the item after it by more than this keeps its own size | share of the size | W-1786 | rounding of the size from the matrix |
| `INLINE_PICTURE_RENDER_PX` (WP-GD) | 4,000,000 | src/stages/s16-inline-pictures.ts | the most pixels of one shared render a page's inline pictures are cut from | pixels | W-1782 | about a third of a page at 48 px per em of 10 pt text: one render for most pages, bounded memory |
| `PAPER_SHIFT_EM` (WP-GD) | 0.5 | src/extract/pdfjs.ts | how far above or below a white item an inked run may start and still count as part of it | × the item's size | W-1784 | a script's offset is 0.2 to 0.4 em; the next line is a full em or more away |
| `PLUS_MINUS_MAX_POINTS` (WP-GD) | 24 | src/extract/math-fonts.ts | the most corners of a "±" drawn as one contour | corners | W-1788 | twelve for the bars and stem, more where the bars' ends are rounded |
| `RING_ROUND` (WP-GD) | 1.15 | src/extract/math-fonts.ts | a ring's width over its height, either way, at most | ratio | W-1788 | a circle is 1; a "0" or an oval letter is far from it |
| `RING_CENTRE_EM` (WP-GD) | 0.03 | src/extract/math-fonts.ts | how far apart a ring's two outlines' centres may be | em | W-1788 | one ring drawn with an even stroke |
| `RING_RAISED_EM` (WP-GD) | 0.03 | src/extract/math-fonts.ts | the least height of a ring's foot above the baseline | em | W-1788 | a letter "o" overshoots the baseline; the ring operator sits about 0.05 em above it |
| `RING_MAX_EM` (WP-GD) | 0.55 | src/extract/math-fonts.ts | the widest a ring may be | em | W-1788 | TeX's ring operator is 0.4 em; a capital "O" is 0.7 em or more |
| `RING_AXIS_EM` (WP-GD) | 0.15–0.4 | src/extract/math-fonts.ts | the heights a ring's centre must lie between | em | W-1788 | the maths axis is 0.25 em; a degree sign's centre is above 0.5 em |
| `NEGATION_BASELINE_EM` (WP-GE) | 0.25 | src/extract/negation.ts | how far apart a negation slash's baseline and its relation's may be | × the slash's size | W-1790 | TeX centres the slash on the relation's baseline; a script sits 0.3 em or more off |
| `NEGATION_SIZE_RATIO` (WP-GE) | 1.4 | src/extract/negation.ts | how much larger or smaller than the slash its relation may be | ratio | W-1790 | \not is set at the relation's size; a script's slash is 0.7 of the text's |
| `NEGATION_LEAD_EM` (WP-GE) | 0.1 | src/extract/negation.ts | how far before the relation's item a slash of no width may start | × the relation's size | W-1790 | \not's box starts at the relation's left edge, rounding aside |
| `MAX_READINGS` (WP-GB) | 4 | src/extract/font-tables.ts | texts kept for one glyph while a font's tables are read backwards; only a single one is ever used | texts per glyph | W-1740 | a guard on work, not a decision |
| `MAX_DEPTH` (WP-GB) | 6 | src/extract/font-tables.ts | how many substitutions in a row are followed (a form of a form of a letter) | steps | W-1740 | the shaping features of an Indic font stack about five deep |
| `MAX_ENTRIES` (WP-GB) | 400 000 | src/extract/font-tables.ts | table entries read before a font counts as unreadable | entries | W-1740 | a guard against a damaged or hostile font |
| `MIN_SIGN_FORMS` (WP-GB) | 2 | src/extract/font-tables.ts | forms that must show the same sign before a glyph with no character is read as it | forms | W-1741 | one form alone is only as good as its map |
| `MAX_MAPPED` (WP-GB) | 65 536 | src/extract/actual-text.ts | codes of a ToUnicode map that are read | codes | W-1740 | all a two-byte code can be |
| `MAX_RESOURCES` (WP-GB) | 2000 | src/extract/actual-text.ts | fonts and forms looked at for one page's fonts | objects | W-1740 | a guard against resources that name each other |
| `PIECE_GAP` (WP-GB) | 0.1 em | src/extract/pdfjs.ts | the gap at which two pieces of an Indic or Thai word still touch | em (relative) | W-1740 | well under the narrowest word space, about 0.2 em |
| `SPACE_GAP` (WP-GB) | 1 em | src/extract/pdfjs.ts | how far after a white glyph the next glyph of a line may stand | em (relative) | W-1740 | a justified word space is under it; a column gutter is more |
| `LEGACY_PAGE_ODD_MIN_FRACTION` (WP-GB) | 0.2 | constants.ts | share of odd Latin words that makes a repaired page a legacy font's | share of Latin words (relative) | W-1740, W-121 | pages of a legacy font have 0.35 to 0.5, English pages up to about 0.1 |
| `SHORT_TITLE_SHARE` | 0.5 | src/stages/s14-headings.ts | each of two titles one over the other, right to left, fills less than this share of the measure | share | W-1746 | a title that wrapped filled its line |
| `TOUCH_EM` (WP-GB) | 0.02 em | src/script/unjoined.ts | the gap at which two Arabic letters still touch | em (relative) | W-1745 | rounding only; a word space is about ten times wider |
| `SAME_OUTLINE` (WP-GB) | 0.03 | src/extract/font-outlines.ts | mean distance of two contours that are one shape | of their size (relative) | W-1743 | the same contour in two glyphs differs by up to 0.028, other shapes by 0.044 or more |
| `LIKE_OUTLINE` (WP-GB) | 0.05 | src/extract/font-outlines.ts | the same for the one vowel over a hamza or shadda, where only a vowel can stand | of their size (relative) | W-1743 | a damma redrawn at two thirds differs by 0.039 |
| `SAME_SIZE`, `SAME_SCALE` (WP-GB) | 1.6, 1.15 | src/extract/font-outlines.ts | how much smaller a mark can be drawn in a glyph that holds several, and how much more one way than the other | ratio | W-1743 | fonts draw such marks at two thirds |
| `SAMPLES` (WP-GB) | 48 | src/extract/font-outlines.ts | points an outline is compared at | points | W-1743 | enough for a letter; the time grows with its square |
| `MAX_GLYPHS` (WP-GB) | 2000 | src/extract/font-outlines.ts | glyphs of a font whose outlines are read | glyphs | W-1743 | a guard; the subsets concerned have under a hundred |
| `MASK_MIN_CODES` (WP-GJ) | 3 | src/extract/math-fonts.ts | how many codes of one font share a letter before it may be a mask | codes | W-1861 | a letter and one alternate or small capital are two; a mask covers a formula's glyphs; a sign outline must prove it anyway |
| `PM_PLUS_WIDE` (WP-GJ) | 1.7 | src/extract/math-fonts.ts | how much wider than tall the plus of a two-part "±" may be | × its height | W-1793 | symbol fonts draw the plus of "±" with a stem shorter than its bar; a lone plus keeps the square test |
| `ANGLE_MIN_EM` (WP-GJ) | 0.3 | src/extract/math-fonts.ts | how wide and tall a chevron read as "<" or ">" is at least | em | W-1862 | a relation is about half an em; a comma or an accent's wedge is far smaller |
| `ANGLE_MAX_POINTS` (WP-GJ) | 8 | src/extract/math-fonts.ts | corners of a chevron at most | corners | W-1862 | a stroke bent once has six or seven; letters of straight strokes have more, or a stem |
| `PRIME_FOOT_EM` (WP-GJ) | 0.025 | src/extract/math-fonts.ts | how far a prime at a digit's code stands clear of the baseline at least | em | W-1862 | digits stand on the baseline (round ones overshoot below it); a prime starts above it |
| `DESCENDER_EM` (WP-GJ) | 0.1 | src/extract/math-fonts.ts | how far under the baseline a letter's ink reaches to descend | em | W-1863 | descenders reach about 0.2 em; round letters overshoot by under 0.02 |
| `LETTER_SPAN_EM` (WP-GJ) | 1.1 | src/extract/math-fonts.ts | the most a letter's outline spans from foot to top, past which a font is a maths extension font and no Greek letters are read | em | W-1863 | letters with descender and ascender span about 0.9 em; big radicals and delimiters 1.2 em and more |
| `ASCENDER_EM` (WP-GJ) | 0.6 | src/extract/math-fonts.ts | how high a letter's ink reaches to rise above the x-height, so that a Greek letter read at a Latin code must rise (β, δ, λ) or stay low (γ, ρ, μ) as its outline does | em | W-1863 | x-heights run about 0.45 to 0.55 em, ascenders 0.68 em and more |
| `LETTER_RISE` (WP-GJ) | 1.5 | src/extract/math-fonts.ts | how many times its depth under the baseline a descending lower-case Greek letter rises above it at least; a witness rising less is no letter and its font keeps its text | ratio | W-1863 | the Greek letters read run 2.0 to 3.4 (μ, ρ, γ, χ about 2.1; β about 3.4); a dot or disc centred on the baseline is 1.0 |
| `FEET_DEPTH` (WP-GJ) | 0.7 | src/extract/math-fonts.ts | the share of the way down a descender where a glyph's strokes are counted, to tell "χ" (two feet) from the other descending Greek letters (one tail) | share | W-1863 | at half depth a looped "γ" or a serif can still show two strokes; near the foot only "χ" does |
| `FEET_GAP_EM` (WP-GJ) | 0.05 | src/extract/math-fonts.ts | the least room between two strokes at that depth for them to count as two feet | em | W-1863 | "χ"'s feet stand about 0.2 em apart; a tail's edges do not part |
| `WORD_MIN_LETTERS` (WP-GJ) | 3 | src/extract/math-fonts.ts | letters in a row in one text operation that show a font writes words | letters | W-1862, W-1863 | a sign font draws one or two glyphs at a time ("µ" before a unit, "±" between numbers) |
| `WORD_RUN_LETTERS` (WP-GJ) | 5 | src/extract/pdfjs.ts | letters in a row in the text layer, across items and fonts, that make a word, each of whose fonts draws words | letters | W-1869 | units set in a sign font are four letters or fewer ("µmol", "µg") |
| `WORD_JOIN_EM` (WP-GJ) | 0.15 | src/extract/pdfjs.ts | the most room between two text items on one baseline that joins them in one word | em | W-1869 | a word space is about 0.25 em; kerned letters of one word touch |
| `NOTE_RAISE_MIN_EM` (WP-GN) | 0.2 | src/stages/s3-lines.ts | how far a note list's baseline is raised at least | × the row's size | W-1860 | a note mark is raised a third of an em or more; a run on the row's baseline needs no rule |
| `NOTE_TOUCH_EM` (WP-GN) | 0.3 | src/stages/s3-lines.ts | how far a note list may start from the end of the run it follows | × that run's size | W-1860 | a mark touches its word; a word space is about 0.25 em, and a list set further off is not a mark |
| `maxImages` (WP-GU; html-to-epub) | 300 | ../html-to-epub/src/index.ts | pictures fetched for one web page, formulas apart | pictures | W-1923 | was 100; memory grows by about a tenth for 300 pictures, and the bytes limit still holds |
| `ALWAYS_TRIED` (WP-GU; html-to-epub) | 100 | ../html-to-epub/src/images/process.ts | pictures tried whatever room is left in the book | pictures | W-1923 | the old `maxImages`, so no page keeps fewer than before |
| `FULL_SHARE` (WP-GU; html-to-epub) | 0.95 | ../html-to-epub/src/images/process.ts | share of `maxImageBytes` at which a book is as good as full | share | W-1923 | the last twentieth is 1 MB, about the size of one large picture |
| `FACT_PICTURE_BESIDE` (after WP-GU; html-to-epub) | 50 | ../html-to-epub/src/kept-parts.ts | longer side of a picture that goes with a wider one beside it out of a fact box | CSS pixels | W-1871 | half of `FACT_PICTURE`; icons in a line are 20 to 30 |
| `imageTimeMs` (WP-GW; html-to-epub) | 180000 | ../html-to-epub/src/index.ts | time for all pictures of a book together | ms | W-1943 | a page of 298 pictures on a site that allows 200 a minute takes 80 to 110 s; an ordinary page takes seconds |
| `FIRST_WAIT`, `LONGEST_WAIT` (WP-GW; html-to-epub) | 2000, 32000 | ../html-to-epub/src/images/fetching.ts | wait after a refusal that names none, doubled each time, and its most | ms | W-1940 | 2 + 4 + 8 + 16 + 32 is just over a minute, the usual window of such a limit |
| `LONGEST_ASKED_WAIT` (WP-GW; html-to-epub) | 60000 | ../html-to-epub/src/images/fetching.ts | longest wait a site can ask for | ms | W-1940 | a site may ask for an hour; a reader is waiting |
| `PATIENCE` (WP-GW; html-to-epub) | 90000 | ../html-to-epub/src/images/fetching.ts | waiting for one site with no good answer between | ms | W-1940 | room for the five growing waits, or one asked wait of a minute |
| `SLOW_GAP`, `LEAST_GAP` (WP-GW; html-to-epub) | 1000, 100 | ../html-to-epub/src/images/fetching.ts | time between two requests to a site that refused, halved by each good answer, and where it ends | ms | W-1940 | back to full speed after four good answers |
| `SILENT` (WP-GW; html-to-epub) | 4 | ../html-to-epub/src/images/fetching.ts | tries in a row without an answer, past which a picture is tried once | tries | W-1942 | two pictures with their retries |
| `DECK_LETTERS` (WP-GX; html-to-epub) | 20 | ../html-to-epub/src/index.ts | shortest line under the headline that is looked at, and shortest description it is compared with | letters | W-1950 | a section name or a date is shorter |
| `DECK_KEY` (WP-GX; html-to-epub) | 40 | ../html-to-epub/src/index.ts | letters of a line and of the page's description that must be the same | letters | W-1950 | about seven words; descriptions are cut short at the end, not at the start |
| `DECK_WORDS` (WP-GX; html-to-epub) | 6 | ../html-to-epub/src/index.ts | fewest words of a line known only by its box's name | words | W-1950 | shorter ones are section names and labels |
| `SECTION_LOST` (WP-GX; html-to-epub) | 100 | ../html-to-epub/src/index.ts | prose that the row's other sections must hold and the book lack | words | W-1951 | a real section, not a note |
| `SECTION_LINE` (WP-GX; html-to-epub) | 8 | ../html-to-epub/src/index.ts | shortest line that counts as prose there | words | W-1951 | menu entries and labels are shorter |
| `SECTION_KEPT` (WP-GX; html-to-epub) | 0.5 | ../html-to-epub/src/index.ts | part of the article that must come from the row, and part of a section's prose that makes it kept | share | W-1951 | more than half: the row is the article |
| `DATE_LINE` (WP-GY; html-to-epub) | 80 | ../html-to-epub/src/kept-parts.ts | longest line that is a story's day or hour | characters | W-1960 | a day, an hour and "updated" with both again |
| `BUTTON_PICTURE` (WP-GY; html-to-epub) | 100 | ../html-to-epub/src/kept-parts.ts | narrowest declared width of a picture in a button that is no icon | px | W-1961 | the width under which other pictures count as icons |
| `BOX_CAPTION` (WP-GY; html-to-epub) | 300 | ../html-to-epub/src/kept-parts.ts | longest line under a picture that is its caption | characters | W-1961, W-1962 | about three printed lines; a paragraph is longer |
| `LEGACY_CHARS_MAX_FRACTION` (WP-GS) | 0.2 | constants.ts | share of characters in unread legacy fonts that makes a book or page unreadable | share of characters (relative) | W-1911, W-121 | books typed in one have nearly all their text in it; a heading or a letterhead stays below |
| `NO_WIDTH` (WP-GS) | 60 | src/script/legacy-hindi.ts | the widest a sign drawn over or under its letter is | thousandths of an em (relative) | W-1910, W-1911 | such signs have 0 to 18, the narrowest letters about 180 |
| `MIN_SIGN_KEYS`, `MIN_LETTER_KEYS` (WP-GS) | 2, 3 | src/script/legacy-hindi.ts | keys of signs and of letters a page must draw for its font to be told by width | keys | W-1910 | a line of text has more; with fewer the font's name decides |
| `SIGNS_MIN`, `SIGNS_MIN_TEXT` (WP-GS) | 3, 40 | src/script/legacy-hindi.ts | different signs (or control codes, which rule a font out), and characters, before a font is judged | characters | W-1911 | a guard against a handful of glyphs |
| `SIGNS_MIN_SHARE`, `SIGNS_MAX_SHARE` (WP-GS) | 0.05, 0.5 | src/script/legacy-hindi.ts | share of a legacy font's characters that take no width | share of characters (relative) | W-1911 | 0.06 to 0.23 in the legacy fonts seen, 0 in Latin fonts; over half is a font whose widths are missing |
| `TYPED_RULE` (WP-GS) | 20 | src/stages/s5-furniture.ts | repeats of one sign that make a typed rule | characters | W-1913 | a scene break has three to about ten |
| `CASELESS_MAX_MIXED` (WP-GS) | 0.05 | src/stages/s2-smallcaps.ts | letters in the rarer case of their letter, over a font's different case-flipping words | share of letters (relative) | W-664 | up to 0.01 in fonts without case, 0.1 and more in names and formulas |
| `PROSE_CHARS` (WP-GZ; html-to-epub) | 80 | ../html-to-epub/src/text-boxes.ts | shortest paragraph that counts as the page's prose | characters | W-1980 | about one printed line; labels and captions are shorter |
| `PROSE_PARAGRAPHS` (WP-GZ; html-to-epub) | 3 | ../html-to-epub/src/text-boxes.ts | fewest such paragraphs in a box that is the text's column | paragraphs | W-1980 | a sidebar's note has one or two |
| `PROSE_SHARE` (WP-GZ; html-to-epub) | 0.6 | ../html-to-epub/src/text-boxes.ts | share of the page's prose that box holds | share | W-1980 | more than half, so only one column can be it |
| `QUOTE_LEVELS` (WP-GZ; html-to-epub) | 4 | ../html-to-epub/src/text-boxes.ts | levels above a quote where the text round it is looked for | levels | W-1981 | the quote's own frame, then the post |
| `QUOTE_TEXT_CHARS` (WP-GZ; html-to-epub) | 300 | ../html-to-epub/src/text-boxes.ts | unlinked text round a quote | characters | W-1981 | two or three sentences |
| `PROSE_CHARS` (WP-HB; html-to-epub) | 80 | ../html-to-epub/src/other-stories.ts | shortest paragraph that counts as the page's prose | characters | W-2000 | as in W-1980; a dek on a card has fewer |
| `BODY_SHARE` (WP-HB; html-to-epub) | 0.7 | ../html-to-epub/src/other-stories.ts | share of the page's prose in the text's box | share | W-2000 | most of it, with room for a teaser or two |
| `BODY_WORDS` (WP-HB; html-to-epub) | 100 | ../html-to-epub/src/other-stories.ts | fewest words of the text's box, and that must stay when boxes go | words | W-2000 | below it the page is no article to clean |
| `BODY_LEAD` (WP-HB; html-to-epub) | 1.5 | ../html-to-epub/src/other-stories.ts | prose of an `article` box over the next box's | ratio | W-2000 | clearly the larger |
| `CARD_WORDS` (WP-HB; html-to-epub) | 60 | ../html-to-epub/src/other-stories.ts | longest card | words | W-2000 | title, a line of dek, name, date; a round-up's item has more |
| `TITLE_WORDS` (WP-HB; html-to-epub) | 3 | ../html-to-epub/src/other-stories.ts | shortest story title | words | W-2000 | topics and buttons have one or two |
| `LABEL_WORDS` (WP-HB; html-to-epub) | 8 | ../html-to-epub/src/other-stories.ts | words of a card box outside its cards | words | W-2000 | a label and "show more" |
| `CARDS_SHARE` (WP-HB; html-to-epub) | 0.6 | ../html-to-epub/src/other-stories.ts | most words of the cards over the text's | share | W-2000 | more is an index page, whose cards are its matter |
| `LINKED_SHARE` (WP-HB; html-to-epub) | 0.85 | ../html-to-epub/src/other-stories.ts | share of a card box inside the text that is links | share | W-2000 | leaves room for dates |
| `SIGN_UP_WORDS` (WP-HB; html-to-epub) | 70 | ../html-to-epub/src/other-stories.ts | longest sign-up box | words | W-2001 | a heading, two sentences and the small print |
| `OWN_CONTEXT` (WP-GV) | 12 | src/stages/s18-links.ts | characters before a link that place it on their own, off its line's text | characters | W-1930 | the length W-103 already tried third; shorter ones ("doi.org/", "et al., ") repeat on a page |
| `ADDRESS_MIN_CHARS` (WP-GV) | 6 | src/stages/s18-addresses.ts | shortest text under a link that counts as its address | characters | W-1933 | the shortest hosts ("doi.org") are longer; the match must hold a "/", or start the address and have a dot inside, as well |
| (none, WP-GV) | | src/stages/s18-links.ts | W-1932 takes the nearest line within one line pitch, and the item with the link's own number within two; W-1930 lets a short context reach two lines of the link's own length | × line pitch (relative) | W-1930, W-1932 | |
| `LEAD_IN_WORDS` (WP-HG; html-to-epub) | 8 | ../html-to-epub/src/preclean.ts | fewest words of the short sentence that opens a section | words | W-2031 | a whole sentence; labels and buttons have fewer |
| `SVG_BOLD_WEIGHT` (SVG label widths, html-to-epub) | 550 | ../html-to-epub/src/node.ts | lowest numeric weight set in the bold face | CSS font weight | W-2571 | midpoint between the bundled regular (400) and bold (700) faces |
| `LEAD_WIDTH` (WP-HL2; html-to-epub) | 400 | ../html-to-epub/src/index.ts | narrowest picture shown as the lead (the number was there before without a name) | pixels | W-2070 | below it a lead is a thumbnail or a logo |
| `CREDIT_CHARS` (WP-HG; html-to-epub) | 60 | ../html-to-epub/src/sanitize.ts | longest text a caption adds to the picture's description | characters | W-2034 | a name and an agency |
| `PROOF_LETTERS` (WP-HA) | 200 | src/stages/book-details.ts | letters on the first pages from which their silence is proof against a title or a name | letters | W-1990, W-1991 | about three lines; a cover's few words prove nothing |
| `MAX_TITLE_LINES`, `MAX_TITLE_CHARS` (WP-HA) | 8, 300 | src/stages/book-details.ts | longest printed title that is put together | lines, characters | W-1990 | long paper titles take five or six lines in a narrow column; a longer run is large-set text |
| title pitch (WP-HA, inline) | 1.6, 1.25 | src/stages/book-details.ts `wholeTitle` | how far the next line of a title may be: the first, and each later one | × the title's size, × the last pitch | W-1990 | set lines are 1.0 to 1.4 apart; a subtitle or second title is set further off |
| `MAX_NAME_WORDS` (WP-HA) | 8 | src/stages/book-details.ts | longest name of a person in the author field | words | W-1991 | longer ones are sentences |
| `DOI_LINE_CHARS` (WP-HA) | 80 | src/stages/book-details.ts | other text on a line that prints the document's own DOI | characters | W-1992 | a journal's name, volume and pages; a sentence is longer |
| `DOI_CITATION_CHARS` (R153) | 1024 | src/stages/book-details.ts | maximum search span for a labelled citation or publication history | characters | W-1992 | allow a full citation while bounding the search |
| `DOI_CITATION_ROWS` (R165) | 32 | src/stages/book-details.ts | maximum nearby rows examined in each direction for a wrapped resolver URL | rows | W-1992 | allow for interleaved columns without scanning the page per URL |
| `NEXT_TITLE_RATIO` (WP-HA) | 1.4 | src/stages/book-details.ts | least size of a title found after larger text was passed over | × B | W-1990 | below it stand section heads and series lists |
| `SURE_TITLE_RATIO` (WP-HA) | 1.5 | src/stages/book-details.ts | from this size on, lines of one title may differ in weight | × B | W-1990 | nothing but a title is set so large on a first page |
| side gap (WP-HA, inline) | 0.75 | src/stages/book-details.ts `wholeTitle` | from this gap on, two pieces of one row are two titles | × the title's size | W-1990 | a wide word space is half the size |
| `SHOWN_LINE_SHARE` (WP-HN) | 0.5 | src/extract/pdfjs.ts | the share of a line's width inside its clip that makes it a line the page shows | share | W-2060 | more of it shows than is hidden; hanging marks show all but a hundredth |
| `PROSE_MIN_LINES` (WP-HN) | 3 | src/stages/s16-sideways.ts | lines that make turned text a paragraph | lines | W-2061 | running heads, stamps and credits have one or two |
| `PROSE_PITCH_EM` (WP-HN) | 2 | src/stages/s16-sideways.ts | the largest step between a paragraph's lines | × its size | W-2061 | double-spaced type |
| `PROSE_MIN_SIZE` (WP-HN) | 0.85 | src/stages/s16-sideways.ts | smaller turned text is no paragraph | × B | W-2061 | notes, credits and licence lines are smaller |
| `PROSE_FILL` (WP-HN) | 0.7 | src/stages/s16-sideways.ts | the part of the widest line that each line but the last fills | share | W-2061 | ragged text fills more; labels and cells do not |
| `SENTENCE_LETTERS` (WP-HN) | 120 | src/stages/s16-sideways.ts | letters before a full stop that only running text has | letters | W-2061, W-2062 | about 20 words; labels, titles and credits measured in the open sets have at most 72, passages 170 and more |
| `LETTERS_PER_SIGN` (WP-HN) | 3 | src/stages/s16-sideways.ts | letters that a Han, kana or Hangul sign counts for | letters | W-2061, W-2062 | a word is about two signs there, and five or six letters here |
| `ROW_STEP_EM` (WP-HO) | 4 | src/stages/s6-listings.ts | farthest a listing's next row may be, in type sizes | em | W-2066 | a program's line pitch is about 1.2, so a blank line or two fit; farther rows are another listing |
| `GRID_TOL` (WP-HO) | 0.12 | src/stages/s6-listings.ts | how far off the character grid a piece after a gap may start | characters | W-2066 | the grid is the type's own, so a listing's pieces miss it only by rounding; a column's start falls anywhere |
| `WIDTH_MIN_CHARS` (WP-HO) | 6 | src/stages/s6-listings.ts | shortest run the character width is measured on | characters | W-2066 | the width error of a shorter run, spread over a line, would shift the grid |
| `CODE_ALIGNED_MAX_CHARS` (WP-HO) | 40 | src/stages/s6-listings.ts | longest row of a listing whose columns are kept in line | characters | W-2066, W-2068 | a 480-pixel screen shows about 43 characters of code |
| `CODE_COLUMN_GAP` (WP-HO) | 2 | src/stages/s6-listings.ts | blank space left between the columns of a listing | characters | W-2066, W-2068 | the least that shows a column; one space is a word space |
| `COVER_PAGE_SHARE` (WP-HN) | 0.9 | src/extract/pdfjs.ts | the share of the page an opaque rectangle covers to begin it anew | share | W-2062 | bands and boxes that hide text by accident are far smaller |
| `COVER_HEIGHT_EM` (WP-HN) | 0.7 | src/extract/covered.ts | how far above the baseline a shape must reach to hide a line | × its size | W-2062 | the height of capitals |
| `COVER_TOL` (WP-HN) | 0.5 | src/extract/covered.ts | what a shape may fall short of the text by | pt | W-2062 | rounding |
| `BAND_FOOT_EM` (WP-HR) | 0.6 | src/extract/pdfjs.ts | how far over the baseline a band of clip ends that shows only the tops of letters | em | W-2368 | new; capitals and figures are about 0.65 to 0.7 em high |
| `PART_COUNT_SHARE` (WP-HR) | 0.2 | src/stages/s5-furniture.ts | how much of the page, at its bottom, may hold the page count of a bound-in document | share of the page's height | W-2373 | new; such a page stands inside the book's own margins, so its foot is above the outer tenth |
| `PART_COUNT_PAGES` (WP-HR) | 3 | src/stages/s5-furniture.ts | pages in a sequence of such counts | pages | W-2373 | new; two could agree by chance |
| `SAME_LINE` (WP-HR) | 0.05 | src/extract/pdfjs.ts | how far a run's baseline may be from that of a part of it | pt | W-2368 | new; rounding only |
| `SAME_START` (WP-HN) | 1 | src/extract/covered.ts | runs this near a point start there | pt | W-2062 | rounding, as W-133 |
| `LEAD_SPACE_EM` (WP-HN) | 0.3 | src/extract/covered.ts | how far after its run's start a piece that opens with a space begins | × its size | W-2062 | the width of a word space |
| `LETTER_SHAPE_EM` (WP-HN) | 2 | src/extract/covered.ts | taller shapes are no letters of the text | × its size | W-2062 | letters and marks stay below it |
| `LETTER_SHAPE_SHARE` (WP-HN) | 0.3 | src/extract/covered.ts | the part of the text's width that shapes fill when they may be its letters | share | W-2062 | letters fill most of a line; an ornament does not |
| `LABEL_RAISE_EM` (WP-HN) | 0.9 | src/stages/s3-lines.ts | how far a label is raised over the title under it, at least | × the title's size | W-2063 | superscripts are raised by about half that |
| `FEW_LINES` (WP-HU) | 5 | src/stages/s16-tables.ts | lines, in fewer of which wrapped text leaves the rows open | lines | W-2100 | three or four full lines can be one row's text by chance |
| `LIMIT_REACH_EM` (WP-HU) | 0.8 | src/stages/s16-tables.ts | a formula's limits stand this close to its line | × type size | W-2100 | less than a line's leading |
| `TIGHT_STEP` (WP-HU) | 1.08 | src/stages/s16-tables.ts | steps inside a cell are the least one, up to this ratio | ratio | W-2100 | rounding of baselines |
| `LOOSE_STEP` (WP-HU) | 1.18 | src/stages/s16-tables.ts | a step between rows is this many times the least one | ratio | W-2100, W-2101 | leading varies by under a tenth inside a cell; a row's extra space is a fifth or more |
| `SAME_PITCH` (WP-HU) | 0.97 | src/stages/s16-tables.ts | a line this far down, or more, is as far as a row | × the rows' distance | W-2101 | rounding of baselines |
| `OPEN_STEP_EM` (WP-HU) | 1.5 | src/stages/s16-tables.ts | lines this far apart are not one cell's text | × type size | W-2101 | table text is set at 1.0 to 1.3 |
| `WORD_SPACE_EM` (WP-HU) | 0.25 | src/stages/s16-tables.ts | a space between words | × type size | W-2100, W-2102, W-2103 | the usual word space |
| `PANEL_COLUMNS` (WP-HU) | 3 | src/stages/s16-tables.ts | columns that make one side a table | columns | W-2103 | two columns are a list or a label and its value |
| `PANEL_ROWS` (WP-HU) | 4 | src/stages/s16-tables.ts | full rows of each side whose rows are out of step | rows | W-2103 | fewer agree by chance |
| `PANEL_FULL_ROWS` (WP-HU) | 0.33 | src/stages/s16-tables.ts | of a side's lines, those that are full | share | W-2103 | titles and notes stand between the groups of rows |
| `PANEL_LEAST_ROWS` (WP-HU) | 2 | src/stages/s16-tables.ts | full rows of each side under the same headings | rows | W-2103 | the headings and one row of values |
| `PANEL_OWN_ROWS` (WP-HU) | 0.2 | src/stages/s16-tables.ts | of a side's full rows, those beside no full row of the other | share | W-2103 | rows of one table are never out of step but for a few; the labels or headings must agree too |
| `PANEL_LABELS` (WP-HU) | 3 | src/stages/s16-tables.ts | labels that both sides use | labels | W-2103 | fewer agree by chance |
| `PANEL_REACH` (WP-HU) | 0.25 | src/stages/s16-tables.ts | a piece stands in a column with this much of its width | share | W-2103 | less only touches its edge |
| `MEASURED_DIGITS` (WP-HU) | 3 | src/stages/s16-tables.ts | a figure of this many digits (zeros at the ends aside) was measured | digits | W-2104 | the steps of a scale have one or two |
| `CELL_EM` (WP-HP) | 0.02 | src/extract/word-glyphs.ts | side of a square of the grid outlines are compared on | × em (relative) | W-2075 | a thin stroke is 2 cells wide, a stem 4 |
| `STROKE_ROW` (WP-HP) | 11 | src/extract/word-glyphs.ts | row over the baseline where each letter of a ligature is one stroke | cells (0.22 em) | W-2075 | under the bar of "f" and "t", over the feet and the curve of "t" |
| `STEM_ROW`, `TALL_ROW` (WP-HP) | 26, 32 | src/extract/word-glyphs.ts | rows where a tall letter has a stem and a small one has none | cells (0.52, 0.64 em) | W-2075 | over the small letters' height, under the hook of "f" |
| `STEM_SHARE` (WP-HP) | 0.8 | src/extract/word-glyphs.ts | share of a tall letter's stem that must be there | share | W-2075 | |
| `JOINED_MIN` (WP-HP) | 0.87 | src/extract/word-glyphs.ts | how like its letter each part of a ligature must be | share | W-2075 | true ones measured 0.88 to 0.99; capitals reach the same, so the uses must agree too |
| `MAX_LIGATURE_CODES` (WP-HP) | 8 | src/extract/word-glyphs.ts | most codes on a page of a font of ligatures alone | codes | W-2075 | |
| `HYPHEN_MAX_EM`, `HYPHEN_MIN_FOOT_EM` (WP-HP) | 0.45, 0.12 | src/extract/word-glyphs.ts | longest bar that is a hyphen, lowest place of its foot | × em (relative) | W-2076 | an en dash is about 0.5 em; hyphens are 0.25 to 0.35 em |
| `SAME_SHAPES_MIN` (WP-HP) | 6 | src/extract/word-glyphs.ts | glyphs two fonts of a face must draw the same for one to read the other | glyphs | W-2078 | |
| `BACK_MIN_EM`, `BACK_MAX_EM` (WP-HP) | 0.15, 1 | src/extract/accents.ts | how far before its letter's end an accent starts | × em (relative) | W-2077 | about 0.4 em over a small letter, 0.55 over a capital; kerning is under 0.1 |
| `RAISED_MAX_EM`, `LOWERED_MAX_EM` (WP-HP) | 0.45, 0.1 | src/extract/accents.ts | how far an accent is raised or lowered from its letter's baseline | × em (relative) | W-2077 | raised about 0.2 em over a capital; the next line is 1 em off |
| `WORD_GAP_EM` (WP-HP) | 0.16 | src/extract/accents.ts | gap after an accented letter that is a word space | × em (relative) | W-2077 | a word space is 0.25 em, 0.2 when set tight |
| `DIVIDER_MIN_EM` (WP-HU) | 12 | src/stages/s16-floats.ts | the least height of a rule that parts a page's tables | × body size | W-2108 | taller than one table's few rows |
| `DIVIDER_PROSE` (WP-HU) | 0.1 | src/stages/s16-floats.ts | of the lines beside it, those of running text, at most | share | W-2108 | a note or two may stand among the tables |
| `SUM_CORNER` (WP-HC) | 0.1 | src/extract/math-fonts.ts | how close to each corner of its box a summation sign's outline has a point | share of width and height | W-2119 | its two bars end at the box's corners, serifs only a little inside them |
| `SUM_MIDDLE` (WP-HC) | 0.3 to 0.7 | src/extract/math-fonts.ts | where in its box the corner where a summation sign's diagonals meet lies | share of width and height | W-2119 | the diagonals meet about halfway down, a little left of the middle |
| `SUM_REACH` (WP-HC) | 0.35 | src/extract/math-fonts.ts | how far above and below that corner its neighbours along the outline lie at least | share of height | W-2119 | the diagonals run half the height each; a bar's corners lie beside each other |
| `SUM_FOOT_EM` (WP-HC) | 0.1 | src/extract/math-fonts.ts | how far under the baseline a summation sign reaches at least | em | W-2119 | a large operator hangs well below the baseline; a capital sigma stands on it, and overshoot is a few hundredths |
| `UNEVEN_SHARE` (WP-HX) | 0.25 | src/extract/scan-layer.ts | neighbouring words of different sizes that show sizes are per word | share | W-2127 | in print sizes change within a line at a few words; in such layers at half of them |
| `PAGE_SIZE_TOL` (WP-HX) | 0.4 | src/extract/scan-layer.ts | how far a line's size may be from the page's to be the same | share | W-2127 | letters without ascenders are about a third lower than those with them |
| `WORD_SPACE_EM` (WP-HX) | 0.15 to 1 | src/extract/scan-layer.ts | the gap between two words of a line that is a word space | share of the size | W-2127 | letters of a word nearly touch; columns stand more than an em apart |
| (none, WP-HK) | | src/stages/s6-reading-order.ts | W-2042 the gutter's middle, a line half as wide as its column; W-2043 `intrudes`' tolerance, W-2044 0.25 em as W-1270 | | W-2042 to W-2044 | the half is that of a full line against a label |
| `COLUMN_SHARED` (WP-HU) | 0.5 | src/stages/s16-table-continued.ts | of the narrower of two columns, the part that stands in the other, at least | share | W-2155 | words of different length fill a column differently |
| `MIN_GAPS` (WP-HX) | 4 | src/extract/letter-gaps.ts | gaps between letters needed to know a line's letter gap | gaps | W-2125 | the lower quartile of fewer than four is their smallest gap, one kerned pair |
| `PLAIN_LINE_SLACK_EM` (WP-HX) | 0.05 | src/extract/letter-gaps.ts | how far a gap may exceed the letter gap on a line that draws no space | em | W-2125 | kerning moves a pair by a few hundredths; the narrowest word space seen beside tracking is about 0.2 more |
| `SAME_PLACE_EM` (WP-HX) | 0.02 | src/extract/letter-gaps.ts | how far apart two baselines, or an item's start and its glyph, may be | em | W-2125 | rounding only |
| `LETTER_GAP_MAX_EM` (WP-HX) | 0.5 | src/extract/letter-gaps.ts | the widest letter gap of tracked text | em | W-2125 | a letter's own width: letters further apart stand in columns (days of a calendar, chords) |
| `WORD_GAP_EM` (WP-HX) | 0.18 | src/extract/letter-gaps.ts | from here a gap between single letters may be a word space | em | W-2125 | word spaces are 0.2 to 0.35 |
| `SCRIPT_SIZE` (WP-HX) | 0.85 | src/extract/letter-gaps.ts | an index or exponent is smaller than this share of the letter before it | ratio | W-2125 | scripts are set at about 0.7; small capitals at 0.8 stand on the baseline, which the rule asks first |
| `CHAIN_MIN` (WP-HX) | 4 | src/stages/s14-chapter-series.ts | titles in a row before their numbers tell the chapters | titles | W-2129 | three numbered lines are found in many texts |
| `CHAIN_GAP` (WP-HX) | 2 | src/stages/s14-chapter-series.ts | numbers in a row that such a chain may lack | numbers | W-2129 | a misprint, a title that was not read |
| `APART_MIN_CHARS` (WP-HX) | 200 | src/stages/s14-chapter-series.ts | text between two such titles at least | characters | W-2129 | a contents list has none |
| `CHAPTER_MIN_CHARS` (WP-HX) | 1500 | src/stages/s14-chapter-series.ts | text of the middle one of the chapters | characters | W-2129 | most of a page; items of a list are shorter |
| `INNER_MIN` (WP-HX) | 2 | src/stages/s14-series-levels.ts | titles in a row inside one chapter before they are its sections | titles | W-2191 | one numbered title may be a name's initial |
| `TEXT_MIN_WORDS` (WP-HX) | 12 | src/stages/s14-missed-heads.ts | words of the paragraph under a line before the line may be its heading | words | W-2270, W-2271 | a line of print; captions, bylines and rows of a list are shorter |
| `ENTRY_MIN_WORDS` (WP-HX) | 5 | src/stages/s14-missed-heads.ts | the same for the first entry under "References" | words | W-2270 | an author, a year and a short title |
| `LARGER` (WP-HX) | 1.04 | src/stages/s14-missed-heads.ts | a heading this much larger than a line stands over it | ratio | W-2270, W-2271 | half a point at 12 pt; rounding is less |
| `LABEL_MAX_WORDS` (WP-HX) | 3 | src/stages/s14-speaker-labels.ts | words in a speaker's label | words | W-2272 | a title and two names |
| `RETURNING` (WP-HX) | 2 | src/stages/s14-speaker-labels.ts | speakers whose labels come back after another's | speakers | W-2272 | a talk has two people at least |
| `SMALL` (WP-HX) | 0.95 | src/stages/s14-lone-numbers.ts | a number smaller than this heads no text | × body size | W-2273 | half a point at 10 pt; line numbers and axis labels are at 0.5 to 0.9 |
| `SERIES_GAP` (WP-HX) | 2 | src/stages/s14-lone-numbers.ts | how near in number another heading makes a series | numbers | W-2273 | the heading between two may have been missed |
| `SAME_HEIGHT` (WP-HX) | 3 | src/stages/s14-lone-numbers.ts | how far the height of a page number moves from page to page | pt | W-2273 | rounding, and pages trimmed a little apart |
| `NAME_MAX_WORDS` (WP-HX) | 5 | src/stages/s14-signatures.ts | words in the name of who signs | words | W-2274 | a title and a full name |
| `TEXT_SIZE` (WP-HX) | 1.1 | src/stages/s14-signatures.ts | larger words are set as a title | × body size | W-2274 | under HEADING_SIZE_RATIO; a signature has the letter's size |
| `QUOTED_SHARE` (WP-HX) | 1/3 | src/stages/s14-signatures.ts | with more of its headings in quotation marks, a book titles its parts so | share | W-2274 | novels with letters have a few in many chapters |
| `SENTENCE_MIN_WORDS` (WP-HX) | 8 | src/stages/s14-outline-text.ts | words that make a line with a stop a sentence, not a title | words | W-2276 | titles that end in a stop have a few words |
| `TYPE_MIN_SENTENCES` (WP-HX) | 3 | src/stages/s14-outline-text.ts | sentences that show a type to be the text's own | headings | W-2276 | one or two may be slips of the writer |
| `TEXT_SIZE` (WP-HX) | 1.03 | src/stages/s14-outline-text.ts | larger type is not the text's own | × body size | W-2276 | rounding of sizes |
| `EMPHASIS_MIN_WORDS` (WP-HX) | 8 | src/stages/s14-headings.ts | a bold opening as long as a sentence | words | W-2277 | as `SENTENCE_MIN_WORDS` |
| `EMPHASIS_MIN_PLACES` (WP-HX) | 3 | src/stages/s14-headings.ts | paragraphs with bold words within a sentence that show how the text stresses | paragraphs | W-2277 | one or two are a term or a slip |
| `STRESS_MIN_WORDS` (WP-HX) | 3 | src/stages/s14-stress.ts | bold words in a row that are stressed, not a term | words | W-2277 | terms and names have one or two |
| `CAPITAL_MIN_HEADS` (WP-HX) | 3 | src/stages/s14-missed-heads.ts | headings in one style of capitals that a line set like them joins | headings | W-2278 | two may be a title and its part |
| `LONG_TITLE_MAX_WORDS` (WP-HX) | 60 | src/stages/s14-long-titles.ts | the longest title an outline entry can make a heading of | words | W-2279 | the longest titles of papers have 30 to 40; an abstract has over 100 |
| `STEP_TOL` (WP-HX) | 0.1 | src/stages/s14-lead-sentences.ts | how far the step from a bold line onto the next may differ from the paragraph's own | share | W-2330 | rounding; a paragraph gap is a quarter of a line or more |
| `ASIDE_TITLE_SIZE` (WP-HX) | 1.4 | src/stages/s10-block-types.ts | bold lines this large are a title, not a sidebar | × body size | W-2333 | sidebars are set at 0.8 to 1.2; chapter titles from 1.4 |
| `MOVED_MIN_GAPS` (WP-HX) | 3 | src/extract/tracked.ts | gaps that show an operation to be spaced by its pen moves | gaps | W-2332 | one or two are kerns |
| `EDGE_PITCH` (WP-HV) | 1.7 | src/stages/s16-figure-edges.ts | a paragraph's lines are at most this far apart, baseline to baseline | × size | W-2112 | FLOW_PITCH (W-1161) and a tenth, for text set with wide leading |
| `EDGE_PITCH_TOL` (WP-HV) | 0.12 | src/stages/s16-figure-edges.ts | how much wider the step into the figure may be than the paragraph's own | × size | W-2112 | rounding and a superscript move a baseline by less; a paragraph gap is more |
| `EDGE_PITCH_ALONE` (WP-HV) | 1.4 | src/stages/s16-figure-edges.ts | the step allowed when no third line shows the paragraph's own | × size | W-2112 | text is set with 1.1 to 1.4 × its size |
| `EDGE_INDENT_EM` (WP-HV) | 3 | src/stages/s16-figure-edges.ts | widest indent between a first line and the next | × size | W-2112 | a list's hanging indent; a label's start falls anywhere |
| `EDGE_HEAD_STEP` (WP-HV) | 2.6 | src/stages/s16-figure-edges.ts | farthest a head stands over its paragraph's first line | × size | W-2112 | a line and a paragraph gap |
| `EDGE_MARK_EM` (WP-HV) | 1.5 | src/stages/s16-figure-edges.ts | largest side of a bullet, a tick box or a legend's key | × size | W-2112 | a tick box is a line high |
| `EDGE_ROW_PIECES` (WP-HV) | 5 | src/stages/s16-figure-edges.ts | a paragraph with a line in a row of this many pieces is a table's cell | count | W-2112 | a page of text has four columns at most |
| (shares; WP-HV) | 0.1, 0.35, 0.7 | src/stages/s16-figure-edges.ts | capitals reach 0.7 × the size over the baseline; the picture ends 0.1 above them, 0.35 when one has an accent | × size | W-2112 | the type's own shape |
| (shares; WP-HV) | 0.25, 0.35, 0.5, 0.8, 0.9 | src/stages/s16-figure-edges.ts | a drawing's edge may reach 0.35 × the size into a line, or 0.5 when it covers a quarter of its width; a rule parts two lines when it covers 0.9 of their shared width; pieces of a tint are in line when one is 0.8 as wide as the other | shares | W-2112 | the capitals stay clear of the drawing's edge |
| `CELL_GAP` (WP-HU) | 0.6 | src/stages/s16-table-continued.ts | between the cells of a row left outside the table, at least | × type size | W-2158 | a word space is a third of the size, a wide one half |
| `ROW_REACH` (WP-HU) | 1.35 | src/stages/s16-table-continued.ts | how far over a table's first row a row left outside it stands, at most | × the distance of its first two rows | W-2158 | rows of one table stand evenly |
| `HANG_EM` (WP-HU) | 0.4 to 3 | src/stages/s16-tables.ts | how far a cell's later lines are set in from its first | × type size | W-2157 | less is rounding; a hanging indent is one or two ems |
| `SAME_HANG_EM` (WP-HU) | 0.25 | src/stages/s16-tables.ts | lines set in this near each other are set in by the same step | × type size | W-2157 | a word space |
| `MEET` (WP-IF) | 2 | src/stages/s16-side-names.ts | how far a stroke may stand from the end of the one it meets | pt | W-2212 | borders overlap or stop short by their own thickness |
| `BORDER_PIECES` (WP-IF) | 3 | src/stages/s16-tables.ts | pieces of a border that show the columns | pieces | W-2210 | two may be one rule broken once |
| `SIGN_GAP_EM` (WP-IF) | 0.25 | src/stages/s16-tables.ts | a sign and the figure it belongs to, at most this far apart | em | W-2213 | less than a word space |
| `LABEL_ROWS` (WP-IF) | 3 | src/stages/s16-tables.ts | bands, or steps between rows, that show how far a table's rows are apart, at least | rows | W-2214 | two may be chance |
| `MOST_HEADS` (WP-IF) | 6 | src/stages/s16-tables.ts | rows of headings with no name in the first column, at most | rows | W-2216 | more rows without a name are data |
| `ROW_BANDS` (WP-IF) | 2 | src/stages/s16-tables.ts | bands with one row of values that show the lines part the rows, at least | rows | W-2216 | one may be chance |
| `POEM_MIN_PAIRS` (WP-HX) | 6 | src/stages/s9-paragraphs.ts | sentences that run on from line to line before a poem is told by them | lines | W-2128 | two stanzas of four lines; fewer lines say too little |
| `POEM_PAIRS_SHARE` (WP-HX) | 0.3 | src/stages/s9-paragraphs.ts | share of the lines that such sentences run on from, at least | share | W-2128 | a contents list and its notes 0.14, poems 0.45 to 0.9 |
| `POEM_MIN_MARKS` (WP-HX) | 8 | src/stages/s9-paragraphs.ts | phrase marks they must hold | marks | W-2128 | shares of fewer marks are chance (captions, credits) |
| `POEM_MIN_ROOM` (WP-HX) | 0.45 | src/stages/s9-paragraphs.ts | share of those lines with room for the next word | share | W-2128 | justified prose is near 0; poems in long metres 0.45 to 1 |
| `POEM_MIN_ENDS` (WP-HX) | 0.5 | src/stages/s9-paragraphs.ts | share of the marks that stand at a line's end | share | W-2128 | ragged captions reach 0.42 to 0.58 with little room; poems in the open sets are at 0.55 to 1 |
| `POEM_MIN_SCORE` (WP-HX) | 1.2 | src/stages/s9-paragraphs.ts | both shares together | share | W-2128 | ragged captions and lists reach 1.08, the single poems found 1.26 to 1.9 |
| `POEM_ENDS_ALONE` (WP-HX) | 0.8 | src/stages/s9-paragraphs.ts | share of the marks at line ends from which no room is asked | share | W-2128 | short metres of even lines (the Kalevala is at 1) |
| `POEM_ENDS_MARKS` (WP-HX) | 20 | src/stages/s9-paragraphs.ts | marks from which `POEM_ENDS_ALONE` counts | marks | W-2128 | a caption of nine lines can end each line with a comma by chance |
| `POEM_MAX_FIT` (WP-HX) | 0.7 | src/stages/s9-paragraphs.ts | share of the line ends one right edge explains, at most | share | W-2128 | a paragraph's are nearly all explained by its edge; poems are at 0.25 to 0.6 |
| `EDGE_TOL_EM` (WP-HX) | 0.15 | src/stages/s9-paragraphs.ts | how far a line may stop off the edge that explains it | em | W-2128 | less than a word space |
| `POEM_BOOK_MIN_PAGES` (WP-HX) | 8 | src/stages/s9-paragraphs.ts | poem pages in a book with many poems | pages | W-2128 | magazines and reports have at most 2 pages that look like it |
| `POEM_BOOK_SHARE` (WP-HX) | 0.1 | src/stages/s9-paragraphs.ts | share of the pages that are poem pages in it | share | W-2128 | a quarter or more of the pages in books of verse; manuals and reports have none |
| `POEM_BOOK_MIN_PAIRS` (WP-HX) | 3 | src/stages/s9-paragraphs.ts | as `POEM_MIN_PAIRS`, in such a book | lines | W-2128 | one stanza |
| `POEM_BOOK_MIN_SCORE` (WP-HX) | 0.7 | src/stages/s9-paragraphs.ts | as `POEM_MIN_SCORE`, in such a book | share | W-2128 | its justified prose is at 0 to 0.3, its poems at 0.7 to 2 |
| `POEM_WIDTH_RATIO` (WP-HX) | 1.5 | src/stages/s9-paragraphs.ts | how much wider one segment of a poem may be than another | ratio | W-2128 | prose around a poem is set to the full measure |
| `TITLE_RATIO` (WP-IC) | 1.5 | src/stages/s6-beside-title.ts | how much larger a title is than the small print beside it, at least | × size of the print | W-2165 | captions are set at 7 to 9 pt, section titles at 14 and up |
| `TITLE_GAP_EM` (WP-IC) | 2 | src/stages/s6-beside-title.ts | the blank between a title and the print beside it, at least | × title size | W-2165 | wider than any space inside a title |
| `BLOCK_STEP` (WP-IC) | 1.6 | src/stages/s6-beside-title.ts | from one line of the print, or of the title, to the next, at most | × line size | W-2165 | as W-114 follows a caption's lines |
| `BLOCK_FLUSH_EM` (WP-IC) | 0.5 | src/stages/s6-beside-title.ts | how far apart the print's lines start | × line size | W-2165 | one left edge |
| `BLOCK_SIZE_TOL_PT` (WP-IC) | 0.6 | src/stages/s6-beside-title.ts | the print's lines are of one size within this | pt | W-2165 | as a caption's lines (W-114) |
| `BLOCK_MIN_WORDS` (WP-IC) | 3 | src/stages/s6-beside-title.ts | words of the print's line on the title's row | words | W-2165 | fewer is a tag or a number that belongs to the title |
| `MIN_SAMPLE_LETTERS` (WP-HY) | 200 | src/stages/s16-language.ts | fewest letters of paragraphs that tell a book's language | letters | W-2134 | about 40 words |
| `VOTE_LETTERS` (WP-HY) | 1000 | src/stages/s16-language.ts | text judged as one piece in a book of two languages | letters | W-2134 | a paragraph or two |
| `LETTERS_PER_HAN` (WP-HY) | 2 | src/stages/s16-language.ts | letters of an alphabet counted as one Chinese character | ratio | W-2134 | a Chinese word has about 2 characters, a Latin one 5 letters |
| `URDU_MIN_LETTERS`, `PERSIAN_MIN_LETTERS` (WP-HY) | 0.02, 0.005 | src/stages/s16-language.ts | share of letters only Urdu, or only Persian, has | share of the Arabic letters | W-2134 | measured: Urdu 0.08 to 0.10, Persian 0.008 to 0.035, Arabic at most 0.0005 |
| `FINNISH_MIN_STOPWORDS`, `FINNISH_MIN_UMLAUTS`, `FINNISH_MAX_FOREIGN` (WP-HY) | 0.05, 0.1, 0.01 | src/stages/s16-language.ts | small words, words with ä or ö, and words with letters Finnish lacks | share of words | W-2134 | about one Finnish word in four has ä or ö |
| `NON_JOINER_TOUCH_EM` (WP-HY) | 0.1 | src/extract/pdfjs.ts | how far apart the two letters around a non-joiner may stand | em (relative) | W-2132 | less than half a word space |
| `UNJOINED_SPACE_MIN_EM` (WP-HY) | 0.12 | src/stages/s2-characters.ts | the narrowest gap that parts two Arabic words after a letter that would join | em (relative) | W-2130 | joined letters touch; the narrowest word spaces printed are near 0.15 |
| `JOINED_SPACE_MAX_EM` (WP-HY) | 1 | src/stages/s2-characters.ts | the widest gap that is a word space between joined letters drawn alone | em (relative) | W-2131 | a justified line's widest word space; pulled letters stand further apart |
| `STRIKE_LOW_EM`, `STRIKE_HIGH_EM` (WP-IB) | 0.15, 0.42 | src/stages/s3-struck.ts | height of a strike's middle over the baseline | × type size (relative) | W-2164 | measured 0.21 to 0.26, half the height of small letters; the middle of capitals is 0.35 |
| `STRIKE_THICK_EM` (WP-IB) | 0.12 | src/stages/s3-struck.ts | the thickest strike | × type size (relative) | W-2164 | word processors draw 0.05 to 0.07 |
| `STRIKE_OVERHANG_EM` (WP-IB) | 0.35 | src/stages/s3-struck.ts | how far a strike's ends may lie from the ends of words | × type size (relative) | W-2164 | true ones measured 0 to 0.1, and a struck space is 0.25; lines of tables and trees pass by 2 or more |
| `STRIKE_JOIN_EM` (WP-IB) | 0.15 | src/stages/s3-struck.ts | gap between pieces of one strike | × type size (relative) | W-2164 | pieces touch; less than a word space |
| `STRIKE_LEVEL_EM` (WP-IB) | 0.02 | src/stages/s3-struck.ts | how far a stroke may slope | × type size (relative) | W-2164 | true ones are level; the curves of small drawings measured 0.03 to 0.12 |
| `STRIKE_LENGTH_RATIO` (WP-IB) | 1.6 | src/stages/s3-struck.ts | a strike's length to its words' | ratio | W-2164 | word widths are reckoned from the run's mean letter |
| `SCRIPT_LOW_EM`, `SCRIPT_HIGH_EM` (WP-IB) | -0.35, 0.7 | src/stages/s3-struck.ts | a strike over the baseline of a raised or lowered letter in the word | × its type size (relative) | W-2164 | a term under a fraction's bar is 0.8 and more under it |
| `HIDING_HEIGHT` (WP-IB) | 30 pt | src/stages/s3-struck.ts | the least height of a ground that hides a rule | points | W-2164 | taller than two lines of text, so a highlight laid over a strike does not count |
| `REACH_MIN_EM` (WP-IE) | 0.05 | src/extract/narrow-letters.ts | how far a letter's body is drawn past its advance width, at least | × em (relative) | W-2200 | sound fonts reach 0.04 at most, in italics; broken ones 0.1 to 0.3 |
| `BODY_LOW_EM`, `BODY_HIGH_EM` (WP-IE) | 0, 0.42 | src/extract/narrow-letters.ts | the rows judged as a letter's body | × em (relative) | W-2200 | the small letters' height, without accents |
| `TOP_HIGH_EM` (WP-IE) | 0.75 | src/extract/narrow-letters.ts | the same for a letter with an arm or a caron on its right | × em (relative) | W-2200 | |
| `CAPITAL_HIGH_EM` (WP-IE) | 0.68 | src/extract/narrow-letters.ts | the same for where a capital ends | × em (relative) | W-2200 | the top serifs are a capital's widest part |
| `NEXT_MAX_EM`, `NEXT_BACK_EM` (WP-IE) | 0.1, 0.1 | src/extract/narrow-letters.ts | how far from the drawn end the word's next letter starts | × em (relative) | W-2200 | a word space is 0.2 em or more |
| `LEVEL_EM` (WP-IE) | 0.05 | src/extract/narrow-letters.ts | how far the next letter's baseline may differ | × em (relative) | W-2200 | |
| `RING_GAP_MIN_EM`, `RING_GAP_MAX_EM` (WP-IB) | 0.45, 4 | src/stages/s2-glyphs.ts | space between a ring drawn as "o" and its text | × type size (relative) | W-2160 | a word space is 0.25, 0.4 when stretched; a list's tab is 0.9 to 2 |
| `RING_TAB_EM` (WP-IB) | 1 | src/stages/s2-glyphs.ts | the same when both are in one font | × type size (relative) | W-2160 | justified text seldom stretches a space so far, and never at the same place on two rows |
| `CAPTION_HANG_EM` (WP-IC) | 0.5 | src/stages/s16-floats.ts | how far a hanging caption's lines start from the words after its label | × caption size | W-2166 | one left edge |
| `CAPTION_COLUMN_LEVEL_EM` (WP-IC) | 0.25 | src/stages/s16-floats.ts | how far off a caption's baselines the lines of its next column are | × caption size | W-2168 | the baselines W-24 takes for shared |
| `CAPTION_COLUMN_WIDTH_TOL` (WP-IC) | 0.05 | src/stages/s16-floats.ts | how much the widths of a caption's columns differ | share | W-2168 | justified columns of one width |
| `CAPTION_COLUMN_BLANK` (WP-IC) | 1.2 | src/stages/s16-floats.ts | the next line past a caption's column is farther than this | × caption's line step | W-2168 | more than the caption's own leading |
| `GROUND_TOUCH_PT` | 1 | src/stages/s16-floats.ts | fills this close are painted edge to edge | pt | W-1890 | rounding of coordinates; a gap between two boxes is several points |
| `POSTER_NUMBER_EM` | 2 | src/stages/s16-floats.ts | a number this large on a ground makes it an infographic | × B | W-1890 | headings with a number are seldom twice the body's size; a poster's counts are |
| `SIDE_PANEL_MIN_LINES` | 8 | src/stages/s16-floats.ts | lines a side panel has at least | lines | W-1892 | twice SIDE_TEXT_MIN_LINES, as each line proves less |
| `SIDE_PANEL_LINE_WORDS` | 2 | src/stages/s16-floats.ts | words a panel's line holds on average | words | W-1892 | one is a label or a number |
| `SIDE_PICTURE_EM` | 3 | src/stages/s16-floats.ts | the least length of a picture in a side panel, a line tall | em | W-1892 | bullets, dashes and underlines are smaller |
| `SIDE_PANEL_SHARE` | 0.7 | src/stages/s16-floats.ts | the share of a panel's lines its frame holds, and that start or end level | share | W-1892 | a heading or indented first lines may differ; scattered labels do not line up |
| `PARAGRAPH_STEP` | 1.25 | src/stages/s16-floats.ts | the longest step between two lines of one paragraph | × line pitch | W-1890, W-1892 | leading varies by a few percent; the space between paragraphs is half a line or more, or none |
| `DRAWING_MIN_PATHS` | 3 | src/stages/s16-floats.ts | strokes and fills over a legend that make a drawing | paths | W-1890 | one or two are the rules of a page head or a frame; the plots seen have dozens |
| (none, WP-GQ) | | src/stages/s8-footnote-zones.ts, src/stages/s10-block-types.ts | W-1895 reuses `SAME_SIZE_TOL`; W-1896 adds no limit | | | |
| `MAX_LABELS` | 2000 | src/stages/s16-float-alt.ts | characters of the alt text made of a picture's own words | characters | W-1894 | new; about 300 words, more than a full-page infographic holds, and less than a page of running text, which would be no label |
| (none, WP-GQ) | | src/stages/s16-label-words.ts | W-1894 reuses `COLUMN_GAP_EM` and `SAME_SIZE_TOL` | | | |
| (none, WP-GQ) | | src/stages/s12-joins.ts | W-1898 and W-1899 add no limit | | | |
| `NAMED_ROWS_MIN` | 6 | src/stages/s16-floats.ts | rows of a name and its numbers that make a display a table | rows | W-1897 | new; a system of equations has none, a table that grew into a display has a dozen or more |
| `PANELS_MIN` (WP-HV) | 3 | src/stages/s16-lettered-panels.ts | fewest lettered panels that part a figure, in two rows or more | count | W-2115 | (a) and (b) alone are also a list's or a sentence's |
| `PANEL_LABEL_GAP` (WP-HV) | 2.5 | src/stages/s16-lettered-panels.ts | farthest a label stands under its picture | × label size | W-2115 | two blank lines |
| `PANEL_LABEL_PITCH` (WP-HV) | 1.6 | src/stages/s16-lettered-panels.ts | farthest apart the lines of one label are, baseline to baseline | × size | W-2115 | text is set with 1.1 to 1.4 × its size |
| `PANEL_LABEL_WIDER` (WP-HV) | 1.5 | src/stages/s16-lettered-panels.ts | a label's next line is at most this much wider than its first | × width | W-2115 | a wider line is the figure's caption |
| `PANEL_INK_GAP` (WP-HV) | 2.5 | src/stages/s16-lettered-panels.ts | farthest apart the parts of one drawn panel are | × label size | W-2115 | as PANEL_LABEL_GAP |
| `DISPLAY_INSET_EM` (WP-HC) | 2 | src/stages/s9-paragraphs.ts | how far in from each side of its column a centred formula stands to end its segment | × the line's size | W-2138 | a paragraph's first-line indent is one to one and a half ems |
| `PANEL_TEXT_WORDS` (WP-HV) | 6 | src/stages/s16-lettered-panels.ts | words that make a line at the text's size the page's text, not a panel's | count | W-2115 | an axis title has fewer |
| `PANEL_WORDS_MIN` (WP-HV) | 5 | src/stages/s16-lettered-panels.ts | fewest words and marks in a panel whose drawing was not read | count | W-2115 | the ticks of one axis |
| (shares; WP-HV) | 0.5, 2, 4 | src/stages/s16-lettered-panels.ts | a panel is at least 4 × the label's size wide and 2 × high, and shares half the narrower's width with its label | × size, share | W-2115 | an inline picture or a bullet is smaller |
| `FINER` (WP-IE) | 2 | src/extract/accent-marks.ts | how many times finer the grid is that marks are judged on | count | W-2202 | a mark is 0.05 to 0.3 em |
| `COVERED_MIN` (WP-IE) | 0.95 | src/extract/accent-marks.ts | share of the bare letter's ink that the glyph has | share | W-2202 |  |
| `AMONG_MAX` (WP-IE) | 0.06 | src/extract/accent-marks.ts | most ink inside the letter that isn't its own, unless a stroke crosses it | share | W-2202 | of the letter's ink |
| `MARK_MIN`, `MARK_PAST_MIN` (WP-IE) | 24, 3 | src/extract/accent-marks.ts | least ink of a mark (fine cells), and how far it reaches past the letter (cells) | count | W-2202 | a dot is about 80 cells |
| `MARK_HEIGHT_MAX`, `MARK_WIDTH_MAX` (WP-IE) | 0.3, 0.5 | src/extract/accent-marks.ts | largest mark | × em (relative) | W-2202 |  |
| `LETTER_MIN_EM` (WP-IE) | 0.35 | src/extract/accent-marks.ts | lowest outline that may be an accented letter | × em (relative) | W-2202 | small letters are 0.4 or more, without a mark |
| `OWN_LETTERS_MIN` (WP-IE) | 8 | src/extract/accent-marks.ts | bare letters under which a font is judged by its face's other parts too | count | W-2202 |  |
| `READ_MIN` (WP-IE) | 0.5 | src/extract/accent-marks.ts | share of a font's nameless letters that must be read for any to be named | share | W-2202 | else they are signs, or letters of another script |
| `TURNED_FOOT` (WP-IE) | 0.1 | src/extract/accent-marks.ts | how far under the baseline a turned sign reaches at least | × em (relative) | W-2202 |  |
| shapes of the marks (WP-IE) | shares of the mark's own box | src/extract/accent-marks.ts | what tells one mark from another (`markAbove`, `markBelow`, `isDot`, `struck`) | share | W-2202 | set on some 300 faces, in which no right letter changes |
| `OVER_EM` (WP-IE) | 0.05 | src/extract/accents.ts | how far an accent's middle may stand beyond the letter drawn under it | × em (relative) | W-2203 | |
| `LAST_LETTER` (WP-IE) | 1.5 | src/stages/s2-characters.ts | how wide a run's last letter may be | × the run's mean letter | W-2203 | |
| `PROSE_LINE_MIN` (WP-GR) | 40 | src/stages/s9-paragraphs.ts | the shortest line that is prose when it stands alone in its paragraph | characters | W-1900 | the narrowest measure typographers set text to; labels, cells and glosses are shorter |
| `ITEM_HANG_MAX_EM` (WP-GR) | 5 | src/stages/s9-paragraphs.ts | how far a second line may start from the first | em | W-1900, W-1902, W-1903 | indents and hangs are one to four em; a cell or a formula stands further off |
| `counts` (WP-GR) | 3 | src/stages/s15-footnotes.ts | the numbers a note column must count one by one to follow a column with a gap between | count | W-1904 | two numbers in a row happen by chance in a chart or a listing |
| `NEXT_STEP_EM` (WP-GR) | 1.6 | src/stages/s12-joins.ts | how far apart two lines of neighbouring blocks may be and be one line step apart | em | W-1901 | text is set at 1.1 to 1.5 em |
| `EQUATION_ABOVE_GAP_LP` (WP-IG) | 2 | src/stages/s12-joins.ts | the widest blank between a display and the text under it in the same column | × line pitch | W-2298 | displays are set off by about one line; an ornament in a page's head stood 2.9 above the text |
| column width share (inline, WP-GR) | 0.5 | src/stages/s15-footnotes.ts | the narrowest column of a note zone against the widest | ratio | W-1904 | columns are set at one width; the half allows for ragged and short lines and keeps out a column of numbers |
| LINE_STEP_TOL, SAME_LEFT_TOL, SAME_SIZE_TOL, FIT_SLACK_EM (reused, WP-GR) | as set | src/constants.ts | the step, left, size and room of the two lines joined across a cut region, a list item's wrap or a page | as set | W-1900, W-1901, W-1902 | reused; the tests S9 and S12 already make between two lines |
| `NEAR` / `FAR` (WP-IG) | 12 / 60 | src/extract/glyph-decision.ts | how near a glyph's picture is to a character's reference to be that character; past the second it is like none | picture distance | W-2295 | one letter drawn in two text fonts lies between them |
| `CLEARLY` / `APART` (WP-IG) | 4 / 1.6 | src/extract/glyph-decision.ts | how many times farther a glyph's own character must lie than another's before its text is called wrong; and to tell two characters apart at all | ratio | W-2295; the second W-2301 too | lower: false alarms among letters drawn alike |
| `FLOOR` (WP-IG) | 1 | src/extract/glyph-decision.ts | the least distance used in those ratios | picture distance | W-2295 | two pixels' worth |
| `LOOSELY` / `LOOSELY_APART` (WP-IG) | 40 / 2 | src/extract/glyph-decision.ts | how near a glyph's picture is to a letter the glyph is named to be that letter, and how many times farther its text's must lie; the same for a sign in a font of signs and every unlike character | picture distance, ratio | W-2296, W-2292; the second W-2291 too | looser than `NEAR`, as the font's name is a second witness; "Δ" lies 3 to 37 away, the digits 139 and more |
| `NAMED` (WP-IG) | 120 | src/extract/glyph-decision.ts | how near a glyph's picture is to the sign that is its own name in the font | picture distance | W-2291 | right ones lie 1 to 98 away; two signs that stand side by side in a font's order 139 and more, so a name one place off is refused |
| `BAR_WIDE` (WP-IG) | 2.5 | src/extract/glyph-decision.ts | how many times as wide as high a minus is | ratio | W-2291 | a picture is stretched to its box, so any small mark looks like a bar; the ratio of W-1793's bars |
| `TIGHT_EM` / `APART_EM` (WP-IG) | 0.15 / 1 | src/extract/minus-signs.ts | the widest gap that is no space; the gap past which two glyphs are in different cells | em | W-2291 | a thin space is a sixth of an em |
| `WORD_SPACE` (WP-IG) | 1.5 | src/extract/minus-signs.ts | how many times farther a minus stands from the word before it than from its number, to be the number's sign | ratio | W-2291 | an operator stands midway |
| `SCRIPT` / `SCRIPT_GAP_EM` (WP-IG) | 0.85 / 0.3 | src/extract/minus-signs.ts | the size of a script's minus against its base; the widest gap between them | ratio, em | W-2291 | scripts are set at 0.6 to 0.8; a word space is wider |
| `LEVEL_EM` (WP-IG) | 0.05 | src/extract/minus-signs.ts | how far apart in height two glyphs of one line may stand | em | W-2291 | rounding of positions |
| `NUMBER_EDGE_EM` (WP-IG) | 0.5 | src/stages/s16-floats.ts | how far a line of a column and an equation number may differ at the column's edge | em | W-2297 | both are set flush to one edge; a justified line ends within a point of it |
| `REPORT_MAX` (WP-IG) | 200 | src/extract/glyph-decision.ts | most entries in each list of the glyph report | count | W-2295 | keeps the report small |
| `TAIL` / `TALL` (WP-IG) | −0.1 / 0.58 | src/extract/masked-maths.ts | where a letter reaches below the line, and is as tall as a capital or a digit | em (relative) | W-2290 | an x is near 0.45 high, a capital near 0.65 |
| `REACH` / `PAST` (WP-IG) | 8 / 5 | src/extract/masked-maths.ts | how far apart two known glyphs' numbers may lie for the letters between them to be counted; and past the last known one | glyph numbers | W-2290 | a shape must still agree |
| `LOOKED_AT` (WP-IG) | 90 | src/extract/masked-maths.ts | the farthest reference that is looked at | picture distance | W-2290 | past every limit below |
| `NEAR` / `APART` (WP-IG) | 30 / 1.6 | src/extract/masked-maths.ts | a glyph in a font of masked letters is the nearest character this near, no other this many times as near | picture distance, ratio | W-2290 | wider than W-2295's: the text is known to be wrong |
| `NEARLY` / `FAR_APART` (WP-IG) | 40 / 2 | src/extract/masked-maths.ts | the same for one farther off, with no other as near | picture distance, ratio | W-2290 | |
| `NAMED` / `NAMED_APART` / `NAMED_FAR_APART` (WP-IG) | 50 / 1.2 / 1.5 | src/extract/masked-maths.ts | the same where the text names that letter too; the last for one drawn much like it | picture distance, ratio | W-2290 | two witnesses |
| (shares; WP-IG) | 0.8, 0.1, 0.2 | src/stages/s16-floats.ts | a line of a paragraph lies at least so far from the next, at most a line pitch and so much, and its ends are level with that line's within the last | body size (relative) | W-2290 | a display is set in or set off |
| `PARTED_PITCHES` (WP-IG) | 1.8 | src/stages/s16-floats.ts | prose between two displays: they are at least so far apart (a fraction in a row of prose has its rows 1.1 to 1.4 apart, displays with prose between them 2.2 or more), and it is more than half a line pitch from both, within two type sizes of its column's left edge (as W-1420 and W-92 measure); a running foot half its size clear of the ink | line pitch, body size (relative) | W-92 | |
| SAME_SIZE_TOL (reused, WP-IG) | 0.05 | src/stages/s6-reading-order.ts | W-23: two lines of one size starting within that size of each other, a size or more apart, are two rows | share of the size | W-23 | reused; the distances are the type size itself |
| `KNOWN_SHARE` (WP-IG) | 0.25 | src/extract/glyph-decision.ts | the least share of a font's glyphs that are drawn like a known character for it to be a font of signs | share | W-2292 | an Indian script's font under Latin codes has 0.05 to 0.13, a bar code's 0.13, fonts of signs from 0.29 |
| `NAMES_MIN` (WP-IG) | 3 | src/extract/glyph-decision.ts | the glyphs of a file whose shapes proved their names right against their texts, before joined letters with no reference are read by their names | count | W-2294 | one or two could be a slip of the names |
| `MINUS_SHARE` (WP-IG) | 0.8 | src/extract/symbol-fonts.ts | the most of its advance a minus sign or a "×" covers | share | W-2292 | the signs of a face share one advance; measured 0.65 to 0.79, dashes from 0.87 |
| `DASH_SHARE` / `LONG_BAR` / `FULL_SHARE` (WP-IG) | 0.85 / 0.6 / 0.98 | src/extract/symbol-fonts.ts | the least of its advance a dash covers, if it is longer than the second; and if it is not, which is also the least a disc covers that is no bullet | share, em, share | W-2292 | a text face's minus is about 0.5 em long and covers 0.9: it is left alone |
| `HYPHEN_WIDTH` / `EM_DASH_WIDTH` (WP-IG) | 0.4 / 0.8 | src/extract/symbol-fonts.ts | a shorter bar is a hyphen, a longer one an em dash | em | W-2292 | |
| `BULLET_WIDTH` / `ON_LINE` (WP-IG) | 0.2 / 0.06 | src/extract/symbol-fonts.ts | a wider dot is a bullet; a dot no higher over the line is a full stop | em | W-2292 | |
| `UNDER_LINE` (WP-IG) | 0.25 | src/extract/symbol-fonts.ts | the least share of a dot under the line for it to be no full stop | share | W-2292 | full stops have 0 to 0.1 under it, the dots of a drawing or a music font, set round the line, 0.5 |
| `NEAR` / `LOOSELY` / `FAR` (WP-IG) | 12 / 40 / 60 | src/extract/inked-spaces.ts | how near a glyph called a space is drawn to a character to be that one by its shape alone; where its place among the font's digits or letters says the same; where the font is numbered as ASCII is | picture distance | W-2306 | the limits of W-2295; right ones lie 0 to 55 away |
| `APART` / `FLOOR` (WP-IG) | 1.6 / 1 | src/extract/inked-spaces.ts | how many times farther another character must lie for the shape to be one character's, and the least distance used | ratio, picture distance | W-2306 | as in W-2295 |
| `IN_ORDER` / `ASCII_ORDER` (WP-IG) | 3 / 5 | src/extract/inked-spaces.ts | the certain glyphs that show the order of a font's digits or letters; that show it is numbered as ASCII | count | W-2306 | none may disagree |
| `ON_LINE` / `HYPHEN` (WP-IG) | 0.03 / 0.4 | src/extract/inked-spaces.ts | how far from the line a full stop may start; the widest hyphen | em | W-2306 | |
| `ONE_PHRASE` (WP-IG) | 2 | src/extract/pdfjs.ts | glyphs called spaces this near each other are read whole or not at all | em | W-2306 | wider than a word space of a justified line |
| `WORD_GAP` (WP-IG) | 0.18 | src/extract/pdfjs.ts | a wider gap next to a letter called a space parts two words | em | W-2306 | a word space is 0.22 or more |
| `SAME_PLACE` (WP-IG) | 0.25 | src/extract/pdfjs.ts | a letter this near a like one is the same letter drawn twice | em | W-2306 | |
| `SAME_PLACE_EM` / `SIZE_SHARE` (WP-IG) | 0.03 / 0.15 | src/extract/signs-in-gaps.ts | how far apart the baselines, and how different the sizes, of a run and a sign in its gap may be | em, share | W-2308 | the same line and size but for rounding; an index is smaller and lower |
| `OVER_EM` (WP-IG) | 0.05 | src/extract/signs-in-gaps.ts | how far a sign may reach over the letters beside its gap | em | W-2308 | side bearings |
| `FREE_SHARE` (WP-IG) | 0.8 | src/extract/signs-in-gaps.ts | the least gap, as a share of the sign's width | share | W-2308 | a sign drawn over a letter has no gap; also how much of the sign must stand in it |
| `BLANK_EM` (WP-IG) | 0.25 | src/extract/wide-blanks.ts | the width given to a space wider than the page that ends its line | em | W-2394 | a plain space |
| `BAR_THICK_EM` / `BAR_OFF_EM` / `BAR_BESIDE_EM` (WP-IG) | 0.1 / 1.2 / 15 | src/extract/signs-in-gaps.ts | a fraction's bar: how thick it is at most, how far over or under a run, how far beside one level with it | em | W-2308 | a bar is a thin rule within a line's height of its fraction's halves; a displayed formula is seldom longer than a short line |
| `COPY_RISE_EM` (WP-IG) | 0.6 | src/extract/pdfjs.ts | how far off its cluster's baseline a copy of its text may be drawn | em | W-2307 | a mark is moved at most 0.3; signs taken for copies stood 1 or more away |
| `GROUP_RULE_THICK` (mixed rule weights) | 2 × RULE_THICK | src/stages/s16-tables.ts | widest heavier column divider supported by row joints | pt | W-130 | double-weight table line |
| `GROUP_RULE_COVER` (mixed rule weights) | 0.9 | src/stages/s16-tables.ts | least height share of a heavier column divider | share | W-130 | nearly continuous, allowing gaps at row joints |
| `RULE_MIN_LENGTH_EM` (Last column) | 3 | src/stages/s16-floats.ts | shortest standalone horizontal rule | body em | W-1854 | existing length cutoff, now also the upper bound on a missing rule end |
| `TAIL_JOIN_PT` (Last column) | 1 | src/stages/s16-floats.ts | tolerance at rule joins and the edges of the missing column | pt | W-1854 | per-cell rules can meet a point apart from rounding |
| `TAIL_MIN_EM` (Last column) | 1 | src/stages/s16-floats.ts | minimum column width and spacing between rules | body em | W-1854 | room for one character |
| `TAIL_MIN_LINES` (Last column) | 4 | src/stages/s16-floats.ts | fewest lines in a missing column | lines | W-1854 | one heading and three values to confirm row alignment |
| `TAIL_ROW_EM` (Last column) | 0.4 | src/stages/s16-floats.ts | maximum offset between a value and its row | body em | W-1854 | allow small baseline shifts while staying below half a line |
| `HAN_PITCH_BIN_PT` (Chinese columns and headings) | 0.5 | src/stages/s9-paragraphs.ts | spacing tolerance for numbered headings | pt | W-36 | one pitch bin in S7 |
| `TABLE_PREFIX_LINES` (Chinese columns and headings) | 2 | src/stages/s16-floats.ts | maximum lines above the table | lines | W-140 | one title and an optional unit line |
| `COLUMN_SIZE_TOL_PT` (Chinese columns and headings) | 1 | src/stages/s16-floats.ts | body type size tolerance | pt | W-140 | allow rounding but exclude smaller notes |
| `COLUMN_END_TOL_EM` (Chinese columns and headings) | 2 | src/stages/s16-floats.ts | maximum distance from the column end | body em | W-140 | allow two full-width characters |
| `TOTAL_MIN_COLUMNS` (Chinese columns and headings) | 2 | src/stages/s16-tables.ts | minimum span for a total label | columns | W-130 | a single cell needs no merge |
| `TOTAL_MIN_CHARS` (Chinese columns and headings) | 2 | src/stages/s16-tables.ts | minimum length of spaced label | characters | W-130 | at least two distinct characters to join |
| `ALGORITHM_FRAME_RULES` (Framed algorithms) | 3 | src/stages/s16-floats.ts | rules per frame | rules | W-2560 | top edge, title separator and bottom edge |
| `ALGORITHM_MIN_FRAMES` (Framed algorithms) | 2 | src/stages/s16-floats.ts | fewest repeated frames | frames | W-2560 | a single frame has no neighbour to steal its steps |
| `ALGORITHM_TITLE_LINES` (Framed algorithms) | 1 | src/stages/s16-floats.ts | number of title lines | lines | W-2560 | one unambiguous title in the first gap |
| `ALGORITHM_TITLE_MAX_LP` (Framed algorithms) | 2 | src/stages/s16-floats.ts | tallest title gap | line pitches | W-2560 | one title with space above and below |
| `ALGORITHM_TITLE_INSET_EM` (Framed algorithms) | 1 | src/stages/s16-floats.ts | largest title offset from the left rule end | body em | W-2560 | allow one character of padding |
| `ALGORITHM_BODY_MIN_LP` (Framed algorithms) | 2 | src/stages/s16-floats.ts | shortest gap for steps | line pitches | W-2560 | room for two rows |
| `ALGORITHM_BODY_MIN_LINES` (Framed algorithms) | 2 | src/stages/s16-floats.ts | fewest lines of steps | lines | W-2560 | reject a divider or lone label |
| `FRACTION_ROW_GLYPHS` (Unread inline fractions) | 2 | src/extract/unread-fractions.ts | minimum outlined glyphs in each unread row | count | W-2306 | require more than a solitary dot or sign |
| `FRACTION_REACH_EM` (Unread inline fractions) | 1 | src/extract/unread-fractions.ts | maximum reach above and below a fraction bar | body em | W-2306 | both rows must fit within the ordinary two-em inline picture height |
| `NOTE_TARGET_EM` (Table note links) | 0.5 | src/stages/s18-links.ts | destination tolerance from the first note marker in each axis | note em | W-103 | allow rounded coordinates and stay clear of the next line |

| Limit | Value | File | Meaning | Rule | Origin |
|---|---|---|---|---|---|
| LOWERED_WORD_GAP | >0.102 to 0.6 font em | extract/pdfjs.ts | In-flow horizontal gap between consecutive glyphs after character spacing and scaling | W-2610 | pdf.js in-flow spacing bounds |

### W-2612 Stacked plots

| Measurement | Bound | Reason |
|---|---|---|
| Existing figures and frames | One or two figures, exactly two qualifying frames at least half a page wide | Avoid replacing other floats or a panel grid |
| Vertical scale | Rotated text within six body em, three numeric tick labels within one em of the left edge and one point of overhang | Leave room for the axis title and its numbers |
| Caption | Within three em beside or six em below, at least two pieces | Separate a nearby caption from another column |
| Caption continuity | Same-row gap up to two em, subsequent steps between 0.5 and 1.6 caption em, left alignment within half an em and size difference under 0.5 point | Follow a hanging label and wrapped lines |
| Axis labels | Four em below the frame, stopping one em before the next plot, at most four words per lower line | Keep short ticks and avoid taking prose |
| Legend | Two horizontal keys wider than one em, under one point tall, each less than one em from its label | Distinguish keyed labels from body text |
