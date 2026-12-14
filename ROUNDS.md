# Improvement rounds

The converters were built in rounds by AI coding agents (see [METHOD.md](METHOD.md)). Code
comments and the rule notes in
[packages/pdf-to-epub/docs/rules.md](packages/pdf-to-epub/docs/rules.md) name the round that
added or changed something (`changed in WP-AQ`, `new in paper round`); this log says what each
round was. It is built from the development history's merge and commit subjects, in date order.

Some round ids were used twice, by rounds that ran at different times; those have one line each,
and the rule ids tell them apart. Rule ids (`W-…`) are listed where the round added rules;
"changes" names rules it changed. Rounds that only touched the product's site and apps are left
out.

## The first build (2026-11-19 to 2026-11-21)

| round | date | what it did |
| --- | --- | --- |
| first build | 2026-11-19 | the PDF and web-article converters, written from the rules document (W-01 to W-113), with the first book, paper and language test corpora |
| paper round | 2026-11-19 | papers: float regions for figures, tables and equations, reference lists, spacing accents, a book-wide column grid, numbered headings set as lists (W-114 to W-118) |
| language round | 2026-11-19 | other scripts: ActualText, bundled CMaps and standard fonts, right-to-left books, the broken-text-layer give-up (W-119 to W-122) |
| news round, article round | 2026-11-19 | the first web-article rounds in `html-to-epub` |
| X4 round | 2026-11-19 | checked on a small 4-inch e-ink screen: maths letters, float alt text, stamp tokens, title and byline, trailing scripts (W-123 to W-127); a fourth pass added the title block, licence boxes and text tables (W-128 to W-130) |
| review round | 2026-11-19 | fixes from a by-eye review: crops, tables, title blocks |
| check round | 2026-11-20 | checks that need no answer key, and the regression guards that run them; many rules changed to pass them |
| fix round | 2026-11-20 | fixes from those checks (start mark, navigation, page list, links), hints for narrow-screen rewriting (W-131) |
| narrow (epub-narrow) | 2026-11-20 | `epub-narrow`, a rewrite of an EPUB for tall, narrow screens |
| round A | 2026-11-21 | the first round on the large open dev set: fewer wrong give-ups, labels, the time budget; a closed held-out set set aside |
| speed round, pale-picture round | 2026-11-21 | output-identical speed-ups; a picture kept as the page shows it, clipped to its clip (W-132, W-133) |
| WP-L (limits audit) | 2026-11-21 | an overfitting audit of every numeric limit in three phases: list, measure margins and sensitivity, replace exact-looking numbers with derived ones (`docs/limits.md`) |
| WP-F (crops) | 2026-11-21 | a crop that is the page's text is no picture (W-134); contents entries land on their headings |
| WP-G | 2026-11-21 | joins, clipped text, turned pages, a heading-face cue (W-133b) |

## Named rounds (2026-11-22 onward)

| round | date | what it did |
| --- | --- | --- |
| WP-E | 2026-11-22 | equation crops, inset alignment, tables in columns, captions, text loss |
| WP-T | 2026-11-22 | every table fits a 6-inch screen or is written as row blocks, in both converters (W-135) |
| WP-S | 2026-11-22 | paper headings and contents entries that land off a heading |
| WP-Q | 2026-11-22 | the maths give-up counts only maths outside sentences; displays take in stray limits (changes W-92) |
| WP-A, WP-A2 | 2026-11-22 | web: fixes from the saved pages of the open dev set (pages without a body, short link posts, ad-blocker walls, heading permalinks, code spacing); no page shape crashes the converter; a paywall give-up needs evidence of a cut |
| WP-H | 2026-11-22 | contents entries, sentence spaces, years read as note markers |
| WP-P | 2026-11-22 | the fixed 250-document sample check; two output-identical speed fixes |
| WP-B | 2026-11-22 | text tints, framed asides, caption pieces; the checker reads rotated text |
| WP-M | 2026-11-22 | maths: hanging signs and brackets, brace pieces, unmapped and negated signs; the replaced-glyph check |
| WP-F | 2026-11-22 | styles snap to whole words, monospace needs equal widths; the word-order and style-mid-word checks |
| WP-H2 | 2026-11-22 | narrow side columns at their own pitch read as a column, numbered run-in heads (W-138; changes W-24, W-54) |
| WP-G round 2 | 2026-11-23 | wrong give-ups (cover words, list labels, joins that keep order), watermark words in rows |
| WP-T2 | 2026-11-23 | tables found by their geometry, tables take in the rest of their rows (W-139, W-140) |
| WP-A3 | 2026-11-23 | web: a retry of article extraction without class names, layout-modifier classes, repeated blocks, closing site chrome; the judge counts short pages read whole |
| WP-A4 | 2026-11-23 | web: site chrome (stretched-link cards, call-to-action boxes, post meta lines, affiliate notes, other posts' cards); commenters are not authors |
| WP-C | 2026-11-23 | column order: narrow flush gutters, floats beside text, glosses at their own pitch (changes W-23, W-24, W-25, W-114) |
| WP-R | 2026-11-23 | folio lines on lone pages, side-by-side captions, flush gutters (changes W-18, W-23, W-114, W-139) |
| WP-O, WP-O2 | 2026-11-23 | word-order regressions: tables are no columns, ruled tables no longer cut into pieces (changes W-23, W-24, W-114) |
| WP-H3 | 2026-11-23 | headings and contents: styled run-in heads, ornament section heads (W-141; changes W-54, W-118) |
| WP-F2 | 2026-11-23 | diagnosis on the second open dev set: ragged narrow gutters, hidden bookmarks, outline targets (changes W-23, W-54) |
| WP-L | 2026-11-23 | the multilingual dev set, and script checks in the judge |
| WP-L2 | 2026-11-23 | script profiles, right-to-left glyph units, block language and direction (W-142 to W-146) |
| WP-T3 | 2026-11-23 | index pages read down each column; tables ruled round their header; running columns are no table (changes W-67, W-139, W-140) |
| WP-F3 | 2026-11-23 | display headings over backdrops, display titles and their labels; the judge skips text the PDF marks as Artifact (changes W-38, W-44, W-114) |
| WP-K | 2026-11-23 | the drop ledger and the `content-lost` check; title pages, boxed text and slide titles kept (W-150, W-151) |
| WP-L3 | 2026-11-24 | right-to-left table cells, spaces at number seams, doubled Indic vowel signs, broken-layer give-ups for more scripts (W-155 to W-157) |
| WP-V | 2026-11-24 | vector charts whose labels are tagged Artifact are kept with their labels (W-152) |
| WP-J | 2026-11-24 | vertical CJK pages read column by column; bookmarks the PDF maker left are no contents (W-158, W-159) |
| WP-M | 2026-11-24 | side boxes, pull quotes and card grids read on their own; right-to-left column order from the script (W-170, W-171) |
| WP-K2 | 2026-11-24 | Artifact-marked sentences kept, margin line numbers dropped, links in table cells (W-160; changes W-05) |
| WP-P | 2026-11-24 | wide maths accents join their letter; the maths give-up needs stray maths across the book (W-180, W-181) |
| WP-R | 2026-11-24 | body-size Artifact lines kept, prose pictured whole gives up, watermarks only at watermark size (W-190 to W-192; changes W-159) |
| WP-C | 2026-11-24 | one-page edge lines kept, small consecutive bold names are not headings (W-200, W-201) |
| WP-D | 2026-11-24 | display lines cut a picture cluster, entry numbers stay in their column, loose scripts rejoin their line, text sums reach their limits (W-210 to W-213) |
| WP-E2 | 2026-11-24 | a note label printed over its note's first word is read first (W-220) |
| WP-F | 2026-11-24 | contents entries claim their nearest heading (W-230) |
| WP-G2 | 2026-11-24 | tables of wrapped cells without rules, found by how their rows start (W-240) |
| WP-I | 2026-11-24 | an older edition's page markers dropped through the ledger, side captions tied to their picture, captions end at a paragraph (W-260 to W-262) |
| WP-H | 2026-11-24 | text tables count as kept text, no links inside contents links, scrambled books give up sooner (W-250, W-251) |
| WP-K3, WP-K4 | 2026-11-24 | transparency groups clip to their box, hidden hyphen pieces logged right, hidden copies kept only at the same point (W-280 to W-282) |
| WP-J | 2026-11-24 | stacked limits join their sign's row; Type 3 sums and radicals read as maths (W-270) |
| WP-F4 | 2026-11-24 | a centred numbered head ends a list; bracketed markers named by the outline are headings (W-290, W-291) |
| WP-L | 2026-11-24 | panel captions leave the picture, hidden-copy drops explain only kept words, row mates join their display (W-300 to W-302) |
| WP-Z (proof set) | 2026-11-25 | a closed proof set from publishers in no other set, and a runner that prints aggregates only |
| WP-M | 2026-11-25 | one-off Artifact lines are content, sequenced folio rows excused (W-310, W-311); closed-set runners print class names only |
| WP-Y (wide set) | 2026-11-25 | the wide set: an open dev set of press books, magazines, reports, papers, manuals and theses from 55 publishers in no other set |
| WP-P | 2026-11-25 | label headings take their title block, an inserted scan between text pages is a picture (W-340, W-341) |
| WP-O | 2026-11-25 | columns re-split inside a column, clean gutters measured at true width (W-320, W-321) |
| WP-R2 | 2026-11-25 | cut pieces keep their size, pull quotes as boxes, flush-right paragraphs, page gutters over grid gutters (W-380 to W-385) |
| WP-Q2 | 2026-11-25 | contents blocks rebuilt alone on mixed pages, charts with data lines are figures, small contents words are not titles (W-360 to W-362) |
| WP-S2 | 2026-11-25 | leader-dot indexes and poorly linked contents kept, repeated body prose is no watermark, footnotes on the folio row are no titles (W-400 to W-403) |
| WP-T | 2026-11-26 | close justified columns, split titles span, blocks keep their own gutters, set-in insets read apart (W-421 to W-424) |
| WP-U | 2026-11-26 | link-layer outlines dropped, figures don't swallow heads, bookmark labels and matching, split first letters rejoined (W-440 to W-447); the judge sees invisible OCR layers |
| WP-V | 2026-11-26 | broken or scrambled pages kept as page pictures instead of giving up on the book (W-450; changes W-84, W-92, W-121) |
| WP-X | 2026-11-26 | unmatched contents runs stay text, maths letters aren't drop caps, close-column gaps need words both sides (W-480 to W-482) |
| WP-W2 | 2026-11-26 | justified prose isn't verse, outline matching, asides rejoin only in the body font (W-460 to W-467) |
| WP-Y | 2026-11-26 | heading levels follow the contents, contents pages hold no sections, bookmarks spelt another way (W-500 to W-502) |
| WP-Z | 2026-11-26 | side boxes beside a column read as their own column; rows crossing the gutters ordered alone (W-520, W-521) |
| WP-AB | 2026-11-27 | columns inside columns, side boxes judged one by one, run-on measured by rows (W-560) |
| WP-AA | 2026-11-27 | contents links land on headings that start with the bookmark's words, label-less titles, magazine page numbers (W-540 to W-542) |
| WP-AC | 2026-11-27 | JPEG 2000 and JBIG2 pictures decode again, photos kept as JPEG (W-580, W-581); the judge flags blank pictures and broken text layers |
| WP-AE | 2026-11-27 | list items, terms and numbered lines stay apart again (W-620 to W-624) |
| WP-AD | 2026-11-27 | ruled grids become text tables, box-and-arrow charts stay one figure, sentence rows aren't headers (W-600 to W-602) |
| WP-AF | 2026-11-27 | sentences run on past pull quotes, captions and figure pages (W-640 to W-642) |
| WP-AG | 2026-11-27 | press books read like ebooks: chapter labels set the level, caseless small caps, notes past 999, spread bookmarks (W-660 to W-668) |
| WP-AH | 2026-11-27 | vector charts clip to their clip, body-size text panels stay text beside figures (W-680, W-681) |
| WP-AJ | 2026-11-28 | multilingual give-ups: blank ActualText, glyph-order TrueType fonts, page numbers outside vertical columns (W-720 to W-724) |
| WP-AI | 2026-11-28 | books: notes hyphenate like body text, chapter labels take their titles, no figure entries in the contents, ornaments become breaks (W-700 to W-708) |
| WP-AK | 2026-11-28 | magazines: lines without a stop run on into lower-case lines, pull quote credits, no repeated cover photo (W-740 to W-745) |
| WP-AM | 2026-11-28 | reading order: rival gutters give way, side-box gutters found, sentences run on across roomy line ends (W-780 to W-783) |
| WP-AL | 2026-11-29 | books: letter-spaced headings, contents nesting, far chapter titles, bylines and title-page lines (W-760 to W-771) |
| WP-AN | 2026-11-29 | reading order: notes are not verse, numbered entries split, bold lead-ins and dash items stay in place (W-800 to W-810) |
| WP-AO | 2026-11-29 | wrong pictures: bands never join figures, no strip crops, running text inside figures stays text (W-820 to W-823) |
| WP-AP | 2026-11-29 | books: credit lines kept apart, index turnovers joined, hand-broken section heads, contents turnovers (W-840 to W-850) |
| WP-AR | 2026-11-30 | books: lost initial letters restored, drop caps joined, spaced headings rebuilt, number heads take titles (W-880 to W-887) |
| final set | 2026-11-30 | a closed final set from publishers in no other set, to be run once, at the end, for aggregates only |
| WP-AS | 2026-11-30 | band text longer than a heading stays text, kept bold looks limited to short paragraphs (W-900, W-901) |
| WP-AT | 2026-11-30 | an overfitting audit of W-600 onward, by how widely each rule reaches (75 broad, 7 broad by estimate, 15 narrow, 4 single); two rules lose their exact numbers (changes W-666, W-770) |
| WP-AQ | 2026-11-30 | pictures: whole charts with axes and labels, captions in other languages, Note and Source lines as text, page borders out of figures (W-860 to W-875) |
| WP-AU | 2026-11-30 | books: sentences run on across page tops and hanging margins, colon-split headings joined, ragged headings (W-920 to W-924) |
| WP-AV | 2026-12-01 | regressions from the previous batch of merges: small captions, tiled cell blocks, number rows, verse-set captions (W-940 to W-943) |
| WP-AX | 2026-12-02 | pictures: label-line captions take their title, chart legends come whole, framed one-column tables stay text (W-980 to W-984) |
| WP-AW | 2026-12-02 | paragraphs: sentences run on into a capital across breaks, ragged prose is not verse, poems and item lists keep their lines (W-960 to W-966) |
| WP-AY | 2026-12-02 | a legend taken into a chart still counts for the column grid (W-1000) |
| WP-BA | 2026-12-03 | table heads and text kept out of pictures: frames, per-cell rules, wrapped heads, banners above tables (W-1040 to W-1048) |
| WP-BB | 2026-12-03 | books: every chapter's reference list, entries cut apart and rejoined, author lines as bylines (W-1060 to W-1064) |
| WP-BC | 2026-12-03 | manuals: a lone monospace command line is code, symbol-font bullets are bullets (W-1080, W-1081) |
| WP-BE | 2026-12-03 | other languages: CJK joins without spaces, Thai phrase spaces, contents and notes titles in the book's language, other leader dots (W-1120 to W-1124) |
| WP-BD | 2026-12-04 | magazines: display titles' last letters kept, side page numbers are furniture, soft-hyphen words rejoined (W-1100 to W-1103) |
| WP-BF | 2026-12-04 | printed contents pages: titles over several rows, chapter labels, subtitles and authors, printed levels (W-1140 to W-1147) |
| WP-BI | 2026-12-05 | lines joined that should stay apart: verse and addresses, inset entries, numbered heads over a turn, reference entries (changes W-38, W-47, W-115, W-1103, W-1142) |
| WP-BH | 2026-12-05 | text kept out of pictures: picture bands split, column text around drawings, labelled pictures kept (W-1160 to W-1165) |
| OSS-B | 2026-12-05 | docs, comments and tests cleaned for publication |
| OSS-A | 2026-12-05 | publishable packages (command lines, builds, licence metadata, bundled pdf.js data) and the public measuring kit |
| OSS-C | 2026-12-05 | this method page, this log, the agent map and the public contributing notes |
| OSS-D | 2026-12-05 | fixes from a review of the public tree: package licence notes, made-up people in tests, plain words for internal milestones, per-package notices, site scripts removed from the saved pages |
| OSS-E | 2026-12-05 | fixes from a second review: dev-set file names and real organisations out of rules and tests, the end-to-end test on the bench corpus, one worker setup in the docs, the first public changelogs, an honest user agent |
| document round | 2026-12-07 | `convertDocument` in `html-to-epub` for whole documents (word processor files, Markdown); very large pictures left out before decoding |
| WP-BM | 2026-12-08 | maths papers: accents raised over tall letters kept on their letter, page numbers close under the text found (changes W-11, W-12, W-18) |
| WP-BL | 2026-12-08 | glyphs a subset font puts at free control codes (figures, ligatures, alternates) read from their glyph names, in the converter and in the checks (W-1180) |
| WP-BK | 2026-12-08 | wrong give-ups in other scripts: digits and dot leaders out of the garbled-text letter share, Thai marks mapped twice and glyph pieces mapped to U+FFFD (changes W-92, W-157, W-450) |
| WP-BO | 2026-12-08 | maths in running text: capital indices no longer small caps, accents over letters with no precomposed form, no space after stacked scripts, a small line whose indices outnumber their symbols (changes W-08, W-12, W-109, W-116) |
| WP-BP | 2026-12-08 | glyphs sent to U+FFFD or passed on as their own codes (old-style figures, positional Arabic forms, lam-alef, alternates, figures at the codes of a tab or soft hyphen) read from their glyph names, glyph by glyph, in the converter and the checks (W-1181; changes W-760, W-881, W-924, W-1180) |
| WP-BR | 2026-12-09 | web: boxes set among the article's paragraphs (an essay's sidebars, a note on method, a fact box, a docs note) kept and set off as boxes, unfolded when folded shut; the page's sidebars, pitches, cards for other pages and pull quotes still go |
| WP-BQ | 2026-12-09 | a line-end hyphen set in another style than the word it breaks (an italic title or an emphasised word with an upright hyphen) is read with its word, so the word joins instead of keeping a hyphen and a space (W-1200; changes W-50, W-53) |
| WP-BT | 2026-12-09 | footnotes set close under the text, with no gap or rule, found by their size and by markers the text raises as references; a book whose notes outweigh its text gets its notes; a note running over a page joins its first part though that part seemed to end a sentence (W-1210; changes W-33, W-74) |
| WP-BS | 2026-12-09 | web: pictures set among the article's paragraphs keep their place and their captions (a figure Readability left out between two kept paragraphs goes back; a caption inside a box whose class also names a caption is read; a figure's own text is its caption when no element is named as one); sections wrapped in custom elements keep their headings, paragraphs and lists; a section heading sharing the title's words stays; a lone superscript note link makes a note |
| WP-BU | 2026-12-09 | web: pages from a streaming server renderer (React's `$RC`/`$RR`/`$RS` instructions and their template form) have their late content moved into place before clean-up, as the page's script would; before, the hidden containers holding the article were dropped and only the placeholder was left |
| WP-BV | 2026-12-10 | web: less text lost: loose text (sentences and bold labels between line breaks) and definition lists' terms (a docs page's option names) in repeated list, gallery and section items kept when the items are flattened; sidebars set between an essay's sections, written as loose text, or with "login" in a table or code sample kept; headings and lists marked "paywall" like the paragraphs around them kept; a section or term whose id is made from its own words no longer dropped for a furniture word in it ("related") by the clean-up or by Readability, nor taken for the byline ("author") |
| WP-BX | 2026-12-10 | typed screenplays laid out as scripts: found by their fixed-pitch face and their own measured indents (action, dialogue, parenthetical, cue) with cues and scene headings; scene headings become headings in the contents, action and dialogue reflow, cues bold, parentheticals italic, transitions set right; scene numbers, timecodes, margin notes, "(MORE)", "CONTINUED" and the cue repeated after a page break go to the drop ledger, and a speech broken by the page joins up; dual dialogue reads left then right; the title page gives the title (W-1230 to W-1236) |
| WP-BY | 2026-12-10 | screenplays, polish: the title from the title page's most prominent line (not its draft, date, credit or address lines), with the episode line; PDF titles and running heads cut short of draft words and file names; the title page set as text, its draft and contact lines small, and page 1 no longer drawn as the cover; omitted scenes out of the contents; scripts with no scene headings found by their cues; mixed-case cues (W-1236 changed, W-1237 to W-1239) |
| WP-CA | 2026-12-10 | screenplays at one speech indent: sitcom, post-production and other scripts in a proportional face, or with cues and speeches at one x, are found by recurring speakers taking turns over cues stacked on or set before their speeches, with scene headings (bold INT/EXT lines too); double-spaced speeches read as one paragraph; a side column of timecodes and music cues goes to the margin or to small notes; revision marks leave the text (W-1240 to W-1243) |
| WP-BW | 2026-12-10 | words in a tightly justified line, whose space characters are drawn a fraction of a point wide, no longer run together ("Historikerund"), while a raised note reference, a comma after an italic title and a compound with a space glyph after its hyphen stay as they were; a line-end hyphen after a word the book also writes mid-line as "x- word" keeps its hyphen and a space ("wh- pelas", not "whpelas"); the missing-text check measures pages cut from a spread from their own corner and finds running heads cut into words differently, words a text layer prints glued together, and letter-spaced words with kerned pairs (W-1220; changes W-156, W-150 checks) |
| WP-BZ | 2026-12-10 | web: recipe pages keep their ingredients and steps: lists named for ingredients (and, on a page declaring a recipe, for its steps) are spared Readability's clean-up of short linked lines; a recipe card's class names and ids are set aside during extraction so its name, summary, servings and times stay; a tabbed ingredients panel left beside the method is put back before the method's heading; a heading whose text is a button keeps it (the first of a row of tabs); a figure of captioned figures (step photos) keeps every caption |
| WP-CB | 2026-12-11 | web: text that went missing or ran together: a note or callout of a few linked sentences among the text is spared Readability's clean-up of linky boxes; the article's own header keeps its standfirst though its class names a masthead; a list item of repeated items stays one item, and headings that only number the items ("Step 1") become bold labels out of the contents; a body sent as one "paywall" box per paragraph stays, and a body split in two boxes around an ad is joined; a label and its value, a box after a line in a list item, and a caption and its credit in two boxes no longer run into one word; a photo credit printed beside a caption joins it |
| WP-CD | 2026-12-11 | web: more text kept: a live blog's entries written as loose lines in an inner box, a scrolling story's text boxes and a photo story's slides (layout words "scroll" and "media" in a box's class no longer sink its prose), a magazine's timeline box classed as a sidebar, paragraphs Readability left out of a body cut into many small boxes, one-sentence note boxes of a docs page, and a list of prose items each led by a flag icon; formulas set as SVG objects read as their TeX instead of "Embedded content" links; a legend's number badge keeps a space before its label; a live code editor's lines become one code block |
| WP-CC | 2026-12-11 | magazine pages with a pull quote or a box set into a column read their columns whole again: the blank between the box and the short column lines beside it is no longer taken for a gutter of the page, which had made the page fall back to an ordering that wove the two columns line by line (and kept it as a picture of the page); a column that stays clear of that blank above and below the box is still a column of its own (W-1244; changes W-170) |
| WP-CE | 2026-12-11 | web: headings and boxes kept: a heading whose class names a "header" or a "scroll" (an anchor heading, a docs page's markdown heading) keeps its class out of Readability's way, a div holding only a heading and its anchor link is replaced by the heading, and a subheading alone in its own component box moves into the next box of prose; a generated heading id carrying an entity's name ("nbsp") no longer hides the heading; a section folded until found is shown (not a fold in or of a table, or of links); paywall boxes after the free body stay; a docs page's "version changed" and other note boxes are kept without a full stop; caption boxes beside pictures, a caption inside a picture element and captions of repeated items (a slide's, a video's) stay; a card for another page set in a live post is a bold line, not an entry in the contents |
| WP-CF | 2026-12-11 | tables whose columns are ruled all the way down but whose rows are parted only by space or by a rule every few rows (an interview transcript of speakers and speeches, a plan in parallel columns of steps) are read as tables, a row per turn, instead of as page text woven across the columns, which had made the page stay a picture of the page (W-1245; changes W-601) |
| WP-CG | 2026-12-11 | web: more text kept: a note cited only from another note (a wiki's "[a]" inside a reference) is kept and linked; a closing box of prose after the body (a newsletter's last box) goes back with its heading; a data table whose class names its header cells is kept; a space set alone in a span (between a number and its unit) stays; a caption beside its pictures may be mostly links, and a frame of several pictures with one caption becomes one figure; a summary set as a description under the headline is the standfirst; an article header holding the lead picture keeps its standfirst, the picture takes its largest copy and its caption its credit; a heading that only titles a box of cards goes with the box; an author's bio line in the header is no longer taken for the standfirst or put back as prose; a "find this an interesting read? share it" line is a pitch |
| WP-CI | 2026-12-13 | web: charts and maps kept: an SVG drawn in the page that is a picture (named, in a figure, or large; not an icon, a control or a formula) is kept as an SVG file with the page's paint styles copied in, its linked pictures put inside it and map-label halos left out; SVG picture files are kept and cleaned instead of dropped; a chart drawn with positioned boxes gives its description, not its axis labels; around a chart, a key of labels is spaced, each map in a figure of several gets its label over it, the figure's data table follows it, and a chart alone in a box or beside a "data" link is no longer dropped |
| WP-CH | 2026-12-11 | characters that came out as boxes: the codes of Symbol, Wingdings, Wingdings 3 and Zapf Dingbats read as their charts say (Greek letters, maths signs, arrows, ticks, circled numbers), a bullet code in an unnamed symbol font is a bullet, and a glyph pdf.js could not name reads from its glyph name (an editor's dot under a letter); the pieces of tall braces, brackets and integrals from TeX fonts read as the whole sign once instead of a column of bars, and a line of pieces alone no longer becomes a section break; a chapter head set larger after a pointer ornament ("► Introduction") is a heading, not a one-item list (W-1246, W-1247; changes W-1081, W-1181, W-118) |
| WP-CJ | 2026-12-13 | web: section headings kept, in place, and in the contents only when they head a section: a link target left open no longer swallows its section, headings whose id or wrapper reads as furniture stay when prose follows, a heading alone in a separator box moves into the next box, a phrasing tag holding a heading is a container, a group's heading inside a list splits the list, a fold's headings are headings, a short kicker over a heading and a closing line set as a heading are bold lines; also a sandbox's code, a note in a list's step, a margin note crediting its source, and a type in brackets are kept |
| WP-CK | 2026-12-13 | words drawn twice: a drop shadow's copy of a line a fifth of an em off, and the old pieces of a line left under it after an edit (its start from the same left edge, its end to the same right edge, or its last words again at the start of the next piece), go to the drop ledger instead of printing twice; statistics tables with no rules between rows: each estimate keeps its standard error in brackets under it in its row, a row's figures set as one piece are split into their columns, a head over several columns no longer hides their gaps and becomes a spanning head cell, a row label of two lines (a small fraction) stays one label, a head over pairs of columns over their own numbers makes two header rows, and heads over an empty first column are the header (W-1248 to W-1254; changes W-06, W-130) |
| WP-CL | 2026-12-14 | web: more text and headings kept: a group's heading over boxes of items that each open with a heading of its rank ("Examples of …" over "Example 1 of 5") heads them instead of going as an empty section; a summary box's own short heading ("In short") is put back with it; a reading list under a heading whose id reads as furniture stays; in a side column, a picture with a short caption beside the text is kept as a figure and a title box goes with the box it titles; a sandbox's console line deep in an item holding code is kept; a notes list keeps its own short heading (a wiki's "Quellen" or "出典") instead of "Notes"; around a chart, a view switch of radio buttons becomes the setting shown ("Scale: Linear") and a key of toggle buttons the series shown |
| WP-CN | 2026-12-14 | web: text kept around pictures, frames and code: a caption box inside a figure's caption or alone beside its picture (a gallery item's text) is spared as a caption; a picture set in a small table with its caption row becomes a figure; a layout table's caption is kept as a caption line, after the cells when the page sets it at the bottom; a box of one embedded frame (a chart, a video) keeps its heading, title and source, the heading out of the contents; a small table of linked names, each described, is kept; a one-sentence standfirst under 60 characters is put back; a section heading like the title stays once the text has begun; a time stamp run into the words after it is set apart; class names inside a `<pre>` are set aside until extraction is done, so a code sample's comment spans stay; a sponsor or follow button's frame is not kept as an embed. |
| WP-CO | 2026-12-14 | spaces kept in table cells: a cell holding figures set apart by a space ("4, 5") kept the space only when the gap guessed for it was wide enough, so tightly set lists of figures ran together ("4,5"); the words a cell's text was split into at its spaces now keep them (W-1255; changes W-130) |
| WP-CM | 2026-12-14 | time: the slowest books spend it in pdf.js (drawing regions, decoding pictures), so the work that was repeated is done once: the second pass that keeps pages read out of order as pictures reuses the first pass's drawings and decoded pictures, a region asked for twice at one scale is drawn once, equal pixels are compressed to PNG once, a picture is scaled down once for its PNG and its JPEG, and the colour histogram visits only the bins it used; what is kept is bounded by a new `cacheBytes` option (64 MiB by default, small enough for a phone; the command line passes 256 MiB), and when it is full the answers that took longest to make for their size are kept; the books are the same, byte for byte, and the slowest ones take 15–25% less CPU at the default for under about 110 MB more peak memory; a book whose time budget stops that second pass now says so in its report (W-1256, W-1257; changes W-94) |
