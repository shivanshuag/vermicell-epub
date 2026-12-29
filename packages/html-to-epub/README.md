# html-to-epub

Turns a saved web article (its HTML and its address) into a clean EPUB 3. The same code runs in
the browser (DOMParser) and in Node (linkedom) and gives byte-identical books. The converter does
no networking itself: images come through a `fetchImage` function the caller passes in.

```ts
import { convertHtml } from "@vermicell/html-to-epub";
import { nodeImageFetcher, nodeSvgRenderer } from "@vermicell/html-to-epub/node"; // Node only

const r = await convertHtml({ html, url, fetchImage: nodeImageFetcher(), renderSvg: nodeSvgRenderer() });
if (r.gaveUp) console.log(r.gaveUp.code, r.gaveUp.message); // no-article | too-short | mostly-links | paywalled | blocked | bad-input
else writeFileSync("article.epub", r.epub);
console.log(r.report); // metadata (+ where each field came from), words, reading time, images, notes, timings
```

Options: `metadata` (override any field), `now` (a fixed clock for `dcterms:modified`; the
output is otherwise deterministic), `limits` (images: 300, 20 MB in total, 1600 px longest side,
4 fetches at a time, 180 s for all of them), `pages` (the later pages of a multi-page article, `[{ html, url }]`,
merged into one book), `renderSvg` (draws SVG pictures as PNG; see "Charts, maps and SVG").
The second argument can swap the EPUB writer (`EpubWriter`).

## What it does

1. **Clean-up before extraction.** Lazy images get their real source (`data-src`, `srcset`,
   `<picture>`, `<noscript>`; a `<picture>` whose only sources are WebP gives them rather than
   leave the placeholder); `<font>` is unwrapped. Share bars, newsletter boxes, related
   lists, cookie banners, comments, tag lists and similar are removed by class and by text.
   Footnotes are found (MediaWiki `cite_note`, `footnote-anchor` links, `role=doc-noteref`, hand-written
   `[n]` notes, and a lone numbered link whose whole text is a superscript). Videos, tweets and other embeds become links (not a frame of an ad, a tracker or a widget: a sponsor or follow button; nor a frame the page shows by its own snapshot picture right after it, its noscript copy: the picture stays alone, so its box does not read as a card of links). A box set among the text's
   paragraphs (an `<aside>`: an essay's sidebar, a "how we did it" note, a fact box, a docs
   note) is the author's prose and is kept, set off as a box, though Readability deletes every
   aside and "sidebar" is a boilerplate class: its container has two or more prose paragraphs
   of its own (or, when the container is a headed section of an essay, among the paragraphs of
   the sections beside it), it holds 20 or more words of prose (in loose text with line breaks
   when it has no paragraphs) with few links, no form or frame, no other boilerplate class
   word, no pitch in its prose (subscribe, sign up, donate; a "login" in its table or code
   sample does not count), is not a card for another
   page (a linked headline) and does not repeat the page's text (a pull quote: half or more of
   its four-word runs stand elsewhere on the page). An aside is weighed against the page's
   text outside its asides and against the asides right beside it, not against asides
   further off: two margin notes worded alike beside two charts ("The chart starts in 2020 …
   back to 1999", "… back to 2010") are both kept, while two versions of one note set side by
   side (one shown as the reader's browser allows) and the same aside twice (one for each
   screen size) still count as copies. A box folded shut by the page's script
   (`aria-hidden` on its text) is shown open. The page's own sidebars sit beside the article,
   not among its paragraphs, and still go. A heading, list or short paragraph marked
   "paywall" like the prose paragraphs next to it is the article sent whole, not a pitch, and
   stays. An id made from a box's own heading (`import-related-attributes` under "3.2.
   Import-related attributes"), or from a heading's or defined term's own words, names its
   topic, so neither the boilerplate rules nor Readability read it as a "related" box (or a
   term whose id says "author" as the byline); a heading that is itself a pitch ("Sign up for
   our newsletter") still names its box's kind. When five or more siblings share a class and
   each wraps a heading or paragraph (a listicle, a gallery of slides, a docs page's option
   sections), each is replaced by its blocks, a definition list whole (terms and all), and
   text set loose between them (sentences and bold labels between `<br>`s) becomes paragraphs
   too; a run that is only links ("Buy", "Read more") or only elements with no words of its
   own (a "Link copied" toast) is left out. A heading whose whole text is a button (a tab's
   or a fold-out panel's name: "Ingredients", a question over its answer) keeps that text; of
   a row of such tab headings only the first stays, naming the panel shown first. A recipe's
   ingredients and steps are kept from Readability: lists named for ingredients by their
   class, id or itemprop (or an item's, or a wrapper's a few levels up), and on a page that
   declares a schema.org Recipe lists named for its steps inside a box named for a recipe,
   are spared Readability's clean-up of short, linked lines; the recipe card round them (when
   it holds under half the page's paragraph words), or else the ingredients panel, has its
   class names and ids set aside until Readability is done, so its name, summary, servings
   and times are not read as a header or meta line; and a card or panel Readability left out
   (a tabbed ingredients panel beside the method) is put back where it stood, before what
   followed it (the method's heading), when no prose paragraph between was dropped. A list
   item among such repeated items stays a list item, its blocks inside it, so a numbered
   step keeps its label and its text together (not a card whose heading links elsewhere). The article's own header is kept though its
   class reads as the site's ("masthead", or `role=banner`): it holds an h1 whose words are
   the page's title and a paragraph of prose (the standfirst), and is not mostly links; inside
   it "masthead" names the header's layout, and its share buttons and ratings still go one by
   one. A body sent as one "paywall" box per paragraph (sibling boxes of the same marks, each
   holding a paragraph or a figure with no pitch or frame, one of them prose) stays. An
   article body split in two or more boxes of one class in different wrappers (before an ad
   and after it), each holding two or more prose paragraphs, together three fifths of the
   page's, with no prose, picture, heading, quote or caption between them outside them, is
   joined into the first box so Readability takes it whole; boxes whose wrappers are all
   built alike (a stream of cards) are left to Readability, which reads them together. A caption built from caption-like boxes (a slide's
   description and its credit in two divs) keeps a space between them. An item of such
   repeated items whose text is loose lines in an inner box with no blocks of its own (a live
   blog's entry: a time, then its text between `<br>`s, 40 or more letters) is read into
   paragraphs, not left out as a card's widget; a picture set straight in an item outside a
   link (a formula, a step's photo) keeps its line. A div or section with a "sidebar" class
   word set among the paragraphs (a magazine's timeline box) is weighed like an aside above; a
   box is a card list, and stays out, only when half or more of its headings are links (a
   timeline linking a name now and then is text). An `<object>` showing a picture (an image
   type, or an image file named by its data: an SVG of a formula) becomes that picture with
   its fallback text as its alt, not an "Embedded content" link; a formula's TeX fallback
   (`\[…\]`, `\(…\)`, commands or braced scripts, or a "math"/"latex" class) is read as its
   TeX, as wiki formulas are. An icon set in a line of text (declared width and height 32 or
   less, outside a figure, in a list item, definition, cell or paragraph with words; not an
   emoji or a formula) is dropped before extraction, as the book drops it anyway: Readability
   counted a list of holidays each led by a flag as a gallery and dropped it. A number badge
   set right against its label (`<span>6</span><span>Light sensor</span>`, a picture's
   numbered legend) gets a space after it. A live code editor (CodeMirror's `.cm-content`, one
   div per line) becomes one `<pre><code>` of its lines in place of the editor, which
   Readability had dropped for its "scroller" box or read as one-line paragraphs.
   Readability takes a heading for furniture when its class names a "header" (an anchor
   heading's `header-anchor-post`, a docs page's `markdown-heading`) or a "scroll" (a scroll
   margin); such a heading with text keeps its class out of the way during extraction, and a
   div holding only a heading and its anchor link, icon or button is replaced by the heading.
   A heading alone in its own component box, followed by a box of the same tag and class that
   holds prose (a body built of one box per run of paragraphs and per subheading), moves into
   that box before its first block, as Readability never weighs a box of only a heading. A
   generated heading id that carries an entity's name (`h-4-nbsp-…-nbsp`) is matched to the
   heading's text without it, so the heading is not judged by its id's words. A section
   folded until found (`hidden="until-found"`, opened by the browser's find) is shown, unless
   it sits in a table (an infobox's long field, extra rows), is only a table (a calendar) or is
   half or more links (a folded list of links). Paywall
   boxes after the free body (two or more boxes of the same marks, one with a prose paragraph,
   or following two or more free boxes of prose) stay with the body; an ad box among them still
   goes. A caption written inside a `<picture>` element stays when the picture becomes its
   image. A caption in a repeated item (a slide's or a video's) is read as a paragraph, and a
   picture's frame in such an item (an image slot beside a caption slot, a step's photo above
   its text), holding no words, gives its pictures as figures rather than nothing, unless the
   picture is inside a link to another page (the frame's own, or one around a whole card
   with its title) or is marked as an avatar, logo, icon, author or
   profile picture, or the item is a card (its first words are a link to another page: a
   teaser, a job advert).
   A data table whose class names its header cells (`plainrowheaders`, `sticky-header`; two
   or more rows of two or more cells, no table inside, under half links) keeps its class out
   of the way too, but a heading that only titles a box of cards (the rest of its box all
   links) does not: the box goes heading and all. A frame of up to 12 pictures whose only text
   is one caption (a wiki's multiple-image box) becomes one figure of them all under that
   caption. A box holding a heading (an article header with its headline, standfirst and the
   lead picture) is not replaced by the figure: the figure takes the place of the picture's
   own branch when that holds only pictures and captions, and the caption's branch, holding
   only the caption and its credit (the caption three fifths of it), goes into the figure. Two
   copies of one picture (the same alt; a phone and a desktop size, a hidden placeholder)
   count as one, the largest. A line in a box whose class names a bio ("minibios") is not put
   back as a standfirst or a paragraph Readability left out. A "Find this an interesting
   read? Share it" line is a pitch and goes.
   Section headings that the clean-up or Readability took for furniture stay too. A link
   target left open (`<a id="x">` with no `</a>`, before a heading) no longer holds the rest
   of its section: an anchor with no address that holds a block gives its contents back to
   its parent. A heading id of words joined by underscores (a wiki's `Parada_extra`) counts
   as made from the heading's own words, as one joined by hyphens does; a heading whose id is
   a word of its own choosing ("sharing" over "Share by communicating", "commentary") keeps it
   when it is a few words (12 at most, not a pitch) followed at once by a paragraph of prose.
   A box holding only a heading whose class reads as furniture only by "header" (a fold's
   header box over its body) keeps its class out of the way when paragraphs follow it. A
   heading alone in a box between the text's boxes (a separator with a rule), with a paragraph
   of prose in a box before it, moves into the next box with text that opens with a paragraph
   of prose, holds two paragraphs or more (Readability reads a box of one paragraph as that
   paragraph) and no heading of its own, whatever that box's kind; a heading wrapper whose
   other children are boxes left empty (a row of tabs whose buttons went; no picture) is
   replaced by the heading. An aside labelled or classed as a note ("Note", "Tip") is kept with
   6 words or more, beside one prose paragraph, or none when it sits in a list item (a step);
   a margin note in loose text of 15 words or more may be up to half links when 6 of its words
   are its own (a sentence crediting its source).
   In a list of repeated items flattened into text, an item holding code reads a box of loose
   text deeper inside its boxes too (a sandbox's console line under its panes).
   A heading whose id reads as furniture ("sidebar-nav") also stays when a list of prose
   items follows it (two or more, half of them 5 words or more outside links: a reading
   list). Among the boxes of text the clean-up took for furniture (a side column), a box of
   one picture and a short caption (60 words at most, under 0.3 links) beside the text is kept
   as a figure, its other lines its caption; a box of just a heading and an optional line of
   25 words or fewer, set straight before a kept box of the same class, is that box's title
   and goes into it. A short heading (6 words or fewer) that opens the box a standfirst or a
   closing box comes from ("In short" over a summary) is put back with it, out of the contents,
   when the text has no heading of those words.
   A small table that sets a picture in one row and its caption in another (a wiki's annotated
   diagram: up to 3 rows of one cell, no header cell, one picture, the other cells' words 600
   characters at most) becomes a figure, the other cells its caption. A time stamp run into the
   words after it with no space (`<span><time>2 hours ago</time></span><span>Title</span>`,
   set apart by CSS only) is followed by " · " when it opens its line, else by a space. The
   class names inside a `<pre>` are set aside until Readability is done: it drops an element
   whose class reads unlikely ("comment") unless it sits in a table or a `<code>`, so a syntax
   colourer's comment spans in a bare `<pre>` went with the code's comments.
   A link or inline word whose class says it opens a pop-up ("modal", "popup": a glossary
   term that opens its definition) is kept when it sits in a line of text with other words
   and its class has no other boilerplate word. A box whose class says only that its picture
   opens larger when clicked (a lightbox: "image-popup", "modal") and that holds a picture and no
   words is kept, picture and all; its class is set aside until Readability is done. A field whose class says only that its label
   is hidden (`field--label-hidden`) is not hidden, and a component box named `cmp-text`,
   `cmp-title` or `cmp-image` (a page built of components) is not a consent box ("cmp"). A
   box of text is weighed for repeating the page (a pull quote) against the page's shown text,
   without its scripts, so a page that also carries its whole text as data in a script keeps
   its note and callout boxes. Whether a page declares a schema.org Recipe is read before the
   clean-up drops the script that declares it. A heading in a box of its own inside a heading
   component (a "title" box beside a box of buttons) is unwrapped like a heading set straight
   in it.
   A label set in a box of its own just before a heading, the two alone in their box, joins
   the heading as its opening words ("Section 1 of 4:" before "Preparing"): a div or span of
   loose text, no links or blocks, 6 words at most, ending in a colon or dash and holding a
   number. A heading in a box whose class reads as furniture only by a layout word ("header",
   "scroll") beside its buttons and links ("Download PDF", a share icon), with no other text
   but the heading's number set before it ("9", which joins the heading), steps out before
   the box when a paragraph or list follows the box; Readability then drops the box with its
   buttons, not the heading. A numbered heading whose id spells its number its own way
   ("six-scroll-driven-…" on "6. Scroll-driven …") is known by the words after the number,
   two or more, so a furniture word in them ("scroll") no longer drops it. A note box in the
   text that holds a live code sample is weighed like any other: a textarea beside a `<pre>`
   in its box (the sample's editor) and a frame with no address (its preview, filled by the
   page's script) are no form or frame. A link's label for screen readers set in an element
   of its own inside the link ("(opens in new tab)", "external link", "link is external") is
   removed when the link has words of its own: drawn as text it ran into them. A figure's
   block style ("is-style-sidebar": drawn beside the text) is its look, not a sidebar box.
   A preview card for a picture file (a link to a `.gif`, `.jpg`, `.png`, `.webp` or `.avif`
   holding an empty box that shows the picture as its inline-style background, beside the
   picture's title and the host's name) becomes a figure of that picture, its first line of
   text the alt text; other boxes' backgrounds (a header's photo, a pattern, an avatar) stay
   unread as decoration. After extraction, a banner for an offer is removed: a link holding
   only pictures, not a captioned figure, whose address names a campaign or a discount or
   promotion code (`utm_campaign=`, `discountCode=`, `promo_code=`). A bare `coupon=` is not
   one: a roundup of deals links its pictures with the readers' coupon.
   A labelled picture's list of parts (a run of three or more sibling boxes of one class,
   each naming a part, often by a link, and describing it in a sentence of three or more
   words, with no form, button or heading; links under 0.3 of the run's text and under half
   of each box's) is prose (W-1315), and stays, with each box's inner description, which Readability
   cleans first and read as a linked line. A helpline box among the paragraphs (a heading
   over a list of two or more items, each with a phone number of 6 or more digits outside its
   links) is kept though its names are links (up to 0.7 of its text), and its list is not
   cleaned as links (W-1312). A credit line that says where the story comes from ("This story is
   produced by X in collaboration with Y", "originally published by", "republished from") is
   weighed as a note: its partners' names are links, and they may hold up to half its text
   (W-1313).
   A frame of figures under a title line of its own (a wiki's multiple-image box: a title
   over a row of two or more captioned pictures, within 3 boxes above a figure made from a
   caption, with no heading, paragraph, list or table and no other picture), whose title is
   150 characters or fewer, becomes one figure of the figures with the title as its caption:
   Readability dropped the title as links and the figures went back after the next heading
   (W-1314).
   Pictures that promote rather than show go, by their markup alone (W-1310, W-1311). Marked on the page as
   saved, before Readability takes its boxes apart: a badge laid over another picture (no alt
   text, its own class naming it a badge, sticker, ribbon or endorsement, another picture in
   its figure or box), and an uncaptioned picture within 4 boxes of one named for a promotion
   (promo, sponsor, podcast, newsletter, subscribe, sign-up, jobs, careers, also inside a
   camel-case name), each box on the way holding 300 characters or fewer. After extraction: a
   heading that is only a picture (a section's logo) becomes its alt text, or goes with none; a
   picture-only link to the site's own sign-up page (its path ends in `/subscribe`,
   `/newsletter`, `/signup` or `/join`); and related-story cards' pictures, two or more within 3
   boxes of each other, each in a link to another page of the same site whose words (or those
   of a link beside it to the same page) are a headline of three or more words, in an item of
   60 words or fewer. Their headlines stay. The page's lead picture and captioned figures are
   left alone, a badge apart; a badge's figure left with only a caption that repeats another
   figure's or only credits a picture ("(Image credit: X)", "Photo: X", "© X", 80 characters
   or fewer) goes with it.
   Promotions known by what is around them go too (W-1322 to W-1327): after a line that only
   says "Sponsored", "A message from our sponsor" or "Brought to you by", the uncaptioned
   pictures in the next two blocks, and any picture-only link to an address the message links
   to; a picture whose alt text is an appeal ("Support us", "Donate") with its copies, and one
   with no alt text beside a short line linking to the site's sign-up page; a picture with no
   alt text whose file name says it is a logo; a
   picture in a link to a section of the same site (one to three short words ending in a
   slash) beside a short label, its alt text put in its place, or alone with no alt text or
   caption; a linked picture
   whose alt text ends with "AD" or "advertisement"; and a picture-only link to a social
   network's profile or channel.
   Text that only looks like furniture is kept: a section whose class repeats its own heading
   ("Related Work"), a table in a pop-up that the text opens, a captioned figure set in a button,
   and a folded box with a heading and prose (W-1803 to W-1807), and a section of the page's
   contents that holds only a figure or a list of files (W-1821). So is a closed panel of
   prose that a button of the page opens, a transcript for one, under the button's words
   (W-1870); a wiki article's fact box, as a table of two columns with its pictures before it
   (W-1871) and " · " between the values of a row with more cells (W-2056); and the unit of a time written once for the eye and once for screen readers
   (W-1873). Such a line stays whole, and so does a sign between two numbers near the top (W-2030). An item whose card repeats its numbered, linked heading keeps one heading with the
   number and the link (W-1872). A second article that the page loaded under this one, by its
   own title and address, goes, and the report names it (W-1874). So do the next stories of a
   page saved after it scrolled on into them, known by structure: boxes of one kind, each with
   its own main heading and its writer or day, of which just the first says the page's own
   title (W-1960). Wide pictures set between
   the boxes of a body that they split move into it with the later boxes, in page order (W-1921). A short link to a heading,
   figure, table, theorem or equation is a link to that part, not to a note (W-1800).
2. **Extraction** with Mozilla Readability. Afterwards a standfirst right under the headline
   and a hero figure above the text, which Readability leaves out, are put back (with no such
   figure, the picture nearest the headline, a figure or a plain picture in a box, after it
   or else before it, with no section heading and no paragraph of over 100 characters between
   them, not in a link, a banner, a sidebar or an author's box, and not a copy of a picture
   the text keeps at another size, nor a mark: a drawing file, a picture declared under 100 px
   a side, one named as an icon, logo, avatar or sprite, or a counter with no file name; it
   is the lead, so it is dropped, not linked, when it cannot be fetched or is under 400 px
   wide, and then the page's lead image stands in for it; when it is the page's lead image
   itself, that is put first as before, with its caption, also one set right after its
   figure or link, W-1953). A hero that is one slide of a
   carousel (three or more boxes side by side of one tag and class, each one picture with no
   heading or linked words) comes back with the carousel's other slides that the text does
   not show, in page order. A picture is known by its source: a resizing proxy that names
   the original in a query parameter (`?url=https%3A…`) serves one picture in many crops,
   so a crop the text keeps is not added again, and the page's lead image in another crop
   is found on the page (its caption with it) when it is the only picture of that source;
   a picture the text does not show is then put first. As is a
   picture with its caption that sat between two kept paragraphs (Readability drops a
   wrapper whose class names "media", or never takes in one beside the paragraphs'), and lines
   that repeat the title block ("5 min read", the author's name, a bare date) are dropped,
   as are label-only lines ("Image Article") and brackets left empty by the clean-up
   ("Tardigrades (),", once the pronunciation is gone). Readability drops the first heading
   whose words are mostly the title's; here only one that is the title both ways goes, so a
   section heading such as "Try X" under the title "X does Y" stays, and one that is not the
   title word for word stays once a paragraph of over 100 characters comes before it (the
   text has begun: the heading opens a section). The body's first line goes when it is the
   title word for word (case, punctuation and a closing full stop aside) and a heading, bold
   as a whole, or a box whose class names a title (W-1321); a paragraph that only starts with
   the title's words stays. A caption line said twice in a row (a figure's caption and the same
   caption paragraph after it, or two equal picture credits) is said once (W-1320). A figure of two or more
   figures, each a picture with its own caption (a recipe's step photos), is set as those
   figures, then the outer caption; read as one figure it kept only the first caption. A
   figure's own caption wins over the caption of a figure nested in it (a before-and-after
   slider repeats its pictures in a screen-reader figure captioned "Before and after
   images"), which was taken first and lost the figure's caption.
   Readability's clean-up drops a box with no weighty class name when a fifth of its text is
   links; a note or callout of a few sentences that link as they go (a docs page's "Note", a
   recipe's "Serving suggestions") gets the leeway a weighty box gets, links up to half its
   text, when it holds 15 or more words outside its links in sentences, asks nothing of the
   reader, is no card for another page (a linked heading, a "related", "teaser", "promo" or
   "card" class) and holds no form or frame, and an element up to three levels above it has
   two or more prose paragraphs of its own; a box whose class names it a note ("info", "tip",
   "warning", "callout" and the like) needs only 6 such words (a docs page's one-sentence
   "Internally, X uses Y" note). Readability's clean-up also drops any box whose class or id
   has a word it weighs as furniture; for "scroll" and "media", words of layout (a scrolling
   story's steps, a photo story's slides), the box is weighed without them when it holds 25 or
   more words outside its links in sentences, links under a third of its text, no pitch, card,
   form or frame, and the text's paragraphs stand around it (past wrappers holding only the
   box, such as the scrolling story's figure). A paragraph of prose (15 or more words, under
   30% links) that Readability left out among kept ones, in the same kind of container (tag
   and first class of its parent and grandparent, read before extraction) as the kept
   paragraph before it or after it, goes back after the kept paragraph before it (a body cut
   into many small boxes, of which Readability keeps the larger); not a pitch, not in a link,
   figure, aside, nav, header, footer, form, button or details, not hidden, and not repeating
   the article (a pull quote). A note box whose class names it a note (also a docs page's
   "version added/changed" and "deprecated" boxes) is kept without a full stop. A caption box
   (a class with a "caption" part, or one wrapping such a box that holds three fifths of its
   text) is spared the clean-up when it holds 1 to 600 characters of words, links under 30%
   of its text, no pitch, heading, form, frame, button or nav; a caption beside its pictures
   (the class part may be "thumbcaption" or "imagecaption", and a box up to three levels up
   holds a picture and little other text) may be up to 80% links, as its links name what is
   shown. A box is a caption by its place too: inside a figure's `<figcaption>` (a panorama's
   description box), or the only text of a box up to three levels up that holds a picture
   outside it (a gallery item's text under its picture; not in the site's header, nav or
   footer, and not beside a logo); and a box holding one figure, a
   picture with its caption, whose only text is that caption (a wiki's panorama frame) may be
   up to 80% links. A summary set as a term's description
   under the headline (Date, Source, Summary; 20 or more words) is put back as the standfirst;
   a standfirst under 60 characters is put back when it is a sentence (6 words or more, ending
   in a full stop, question or exclamation mark: a one-line dek). A standfirst set as an h2
   straight after the headline (an "alternative headline") is put back the same way, as a
   paragraph, when it is such a sentence. Any other line of 20 or more letters under the
   headline (a box, a small heading, no full stop) is put back when the page's description or
   second headline opens with the same words, or when its box is named a standfirst and it has
   6 or more words, with the heading of its box ("Abstract"); never a motto, a line of facts, a
   pitch or a line of links (W-1950). When half or more of the text comes from a row of headed
   boxes of one kind and the row's other boxes hold 100 or more words of prose that it lacks,
   the whole row is taken (W-1951). A list of points written as prose (30 or more words,
   under 30% links; not in another list, a recipe, nav, header, footer, aside, form or table)
   that stood between two paragraphs Readability kept, and that it left out, goes back between
   them when none of its items is in the article already and the two paragraphs (or the parts
   Readability split them into at double line breaks) are still next to each other, or the
   last and first of two boxes one after the other. A summary of the story in points between
   the headline and the text (often folded in a `details` box), which Readability leaves out,
   goes back at the top as a list: the items of one list, one paragraph to an item and every
   item, two or more of 6 or more words each, 30 or more in all, under 30% links, not in the
   page's navigation, footer, a sidebar, a form or a figure. A picture between the text's
   boxes is weighed against the text's paragraphs only, not a sidebar's set between them (a
   newsletter box's line before a full-width picture); a closing picture after the last kept
   paragraph, in the same kind of box as that paragraph (read before extraction), goes back
   after it, while a teaser for the next story, in a box of its own kind, stays out. A closing box of prose after the body (a
   newsletter's last box: a div or section beside the body's box under the same parent, two
   or more prose paragraphs that make three fifths of its words) goes back after the last kept
   paragraph, with its own heading. The last kept paragraph is found by its text alone only
   when no other paragraph of the page reads the same (two embeds' "Video (youtube.com)" lines). A note cited only from another note (a wiki's "[a]" inside
   a reference) is kept and linked like any other note.
   The clean-up after extraction keeps a space set alone in a span (`<span>&nbsp;</span>`
   between a number and its unit) as text, where an empty span is dropped. Readability's
   clean-up of short boxes leaves alone a box that is mostly code (its `<pre>` blocks hold 40
   or more characters and half its text: a live sandbox's panes, whose class says
   "overflow-hidden") and a box of the text kept before extraction that is under half links;
   nor a box of one embedded frame (a chart, a video: one embed, not a social post or page
   plugin, at most one heading, no list or form, and some text beside the embed's link, 300
   characters or fewer and no pitch: its heading, title, caption and source), nor the frame's
   own box inside it, the heading out of the contents (a frame alone in its box is left to
   Readability); nor a table of linked names
   each described (every row names its subject by a link and holds a cell of 3 or more words
   with no link; links under half its text), or a box holding only such a table.
   Empty brackets left by the clean-up go only when no word follows them at once: "a []T" is
   a type.
   Headings, lists and lines that Readability left out between kept blocks go back to their
   places (W-1808), without a second copy of paragraphs that had stayed loose (W-2032), and so does the first part of an article in two parts (W-1809).
3. **Metadata** from JSON-LD (with `@id` references), OpenGraph, `<meta>` tags and the page:
   title, authors, site, published date, language, description, canonical URL, lead image.
   The report says which source gave each field. Each field takes the first source in that
   order, except:
   - **published date**: a visible dateline (`#publishDate`, `.published`, `time[pubdate]`,
     `itemprop=datePublished`), then JSON-LD `datePublished`, then `article:published_time`,
     then other `<meta>` dates, then the first `<time datetime>`. JSON-LD comes before
     OpenGraph because some blog platforms put a later republish date in OpenGraph.
   - **wikis** (MediaWiki generator) without a dateline use the last edit (`dateModified`),
     not the page's creation date.
   - **authors**: the site's own name and generic bylines ("Contributors to Wikimedia
     projects", "Staff", "admin") are dropped; so are a label before the name ("Author:"), dates
     and hours, and a role or department on a later line (W-1985). A name that starts with "Von",
     "Por" or "By" keeps the word when the page's data gives it (W-2003).
   - **title**, when no source has one (W-1302): a short line, bold as a whole, that is the
     page's first text on its own (2 to 12 words, at most 90 characters, one sentence; not a
     byline, a date, a label ending in a colon, an advertisement or a cookie notice); else the
     site's name; else the host without "www.". Only then "Untitled article".
4. **Sanitising** to an allow-list that always gives valid XHTML: headings, paragraphs,
   lists, quotes, code, data tables (layout tables are flattened, a caption kept as a caption
   line after the cells when the page sets it at the bottom, else before; cladograms dropped),
   figures with captions (a photo credit kept apart as `<span class="credit">`; with no
   element named as the caption, the figure's own text beside its pictures), sub/sup.
   Unknown elements are read as inline text, except a custom element (a web component: a
   tag name with a hyphen) holding headings, paragraphs or lists, which is a container, and
   so is a span, label or link with no address that holds a heading or another block of text
   (a recipe card's title heading inside a span). A bold or italic tag is a container only
   round a heading, list, table, code or quote: the paragraphs Readability makes from blank
   lines inside bold text are still one run. A heading set straight in a list (an ingredients
   list's "For the crust") closes the list and opens it again after it, and stays out of the
   contents, unless it is wholly a link (a list of cards for other pages); so do headings in a fold's `<summary>`, set as headings,
   not one run of text, its kicker over its heading ("Deep dive" over a question) a bold line.
   A heading of three words or fewer set straight over a heading of a higher rank (a kicker) is
   a bold line, not an empty section. A heading left last in the text with nothing under it
   that is a sentence (4 or more words, ending in a full stop, question or exclamation mark: a
   closing line set large) is a bold line rather than dropped as an empty section, when its rank
   is no higher than the last section's heading (one above it is the site's tagline).
   A heading followed by boxes (divs) that each open with a heading of its own rank (an "Examples
   of …" heading over "Example 1 of 5", "Example 2 of 5") heads that group: the boxes'
   headings are set one rank lower, so the group's heading is not dropped as an empty
   section; a heading that links to another page (a numbered card's title over its card) is
   not a group's, nor is a box opening with the heading's own title or one labelled by its
   heading (`aria-labelledby`: a section of its own, a peer).
   In a list item, a box after a line of text starts a new line ("8g", then a box "low"),
   and a label set straight before its value (a `<label>`, or a class name ending in
   "label": "kcal" then "354") is followed by a space, as the page sets them apart with CSS
   only. A heading at the head of each item of a list that only numbers it ("Step 1",
   "Step 2": the items' headings differ only by their numbers, with at most one other word)
   is the item's bold label, kept out of the contents; a heading that names the item stays.
   A card for another page among the text (a live post's "read more" story: a heading that is
   wholly one link to another page, then one short paragraph of 40 words or fewer and nothing
   else in its box) is a bold line, not a heading in the contents; a heading alone in its
   wrapper (a wiki's linked section title) stays a heading.
   A photo credit a figure prints beside its caption rather than in it (a credit line over
   the picture, its class naming a credit, source or copyright) joins the caption as its
   credit.
   A **tree drawn with nested tables** (a family tree of species: each fork a table whose
   rows are a short label cell beside a body cell spanning two rows, then a row of one cell
   for the branch's name below its bar; a body holds a name, pictures, or one more fork) is
   set as nested lists, one item per branch with its names joined by " · ", so the names
   and the pictures beside them read in order on a narrow screen instead of being dropped
   as a layout grid. A table of any other shape (a layout of two columns, a calendar) is
   left as it was.
   A **gallery of thumbnails** (a list of two or more items, each one picture and a caption
   of 12 words or fewer, no headings, paragraphs or buttons, outside the page's navigation
   and footer) whose links mostly lead to a larger picture (a picture file, a page in a
   folder named for pictures, or a page named like the thumbnail's file) and never to
   another site becomes a figure per item, the caption under it, kept where it sat (under
   its own section heading when it has one; after the lead picture when it follows the
   headline). It is never taken as the lead picture. A list of cards linking to other
   articles is left as it was. A picture's own page also counts when its name spells the
   picture's description ("…/brass-kettle-handle/" for "Brass Kettle Handle") and the
   picture was placed by its blogging platform as an attachment (an `attachment-…` class; a
   story's card thumbnail also carries `wp-post-image`, and is not one). A short heading
   that opens the gallery's box (a slideshow's title) comes back with it, as a minor heading
   outside the contents, found past boxes of no words between them (a slider's arrows) and
   inside a header box whose only words are that heading. A **slider of thumbnails that
   open in a lightbox** counts as such a gallery too: each item's one picture inside a button
   of no words that says it opens a dialog (`aria-haspopup`, or an attribute naming a modal,
   lightbox, dialog or gallery), no link in the item; a row of icon buttons stays out. The
   gallery's list is written without list marks. A
   picture that is itself the button that enlarges it stays wherever it stands, a figure or a
   row of cells with captions (W-1961), and a plain box of one picture and its caption, among
   the paragraphs, is a figure (W-1962). A picture's own address is never replaced by that of a
   blurred preview named in another attribute (W-1963). A picture linked to its own full file, with
   the file's name and size in the link, is a figure without them (W-1983).
   A **box that is the text** stays whatever its name or form: the column that holds 60% of the
   page's prose though named "sidebar", a wiki portal's framed notes (W-1980), a quote written as
   `<aside><blockquote>` (W-1981), and a form round the whole page (W-1982).
   A figure that shows one picture twice shows it once (W-2002). A formula set as a picture in
   a caption stands only in the caption (W-2033). A line right under a picture that is its description word
   for word, with a credit at most, is its caption (W-2034).
   A **numbered list lettered or in roman numerals** by its `type` or its own
   `list-style-type` (lower-alpha, upper-roman, …) keeps those marks through a class the
   stylesheet sets, so a text that answers "A) 70–100" matches the list above it.
   A **wide table** (more than 5 columns, with a header row) is unreadable on an e-reader at
   any size, so it becomes one block per row: the row's name in bold (the first column, with
   a short number like "I" joined to the next), then a "Column: value" line per cell, keeping
   images, links and note marks (each note mark and id appears once; repeated header markup is
   plain text). A row that is one cell across the table stays a block; narrow tables, tables
   without a header row and header-only tables stay tables. Notes become EPUB pop-up footnotes (`noteref` →
   `footnote`), under the notes list's own heading when it has a short one (2 words or fewer,
   30 characters at most, with at most 4 letters beside it outside links and headings: a
   wiki's "脚注" or "Quellen"), else "Notes". When the notes come from two or more lists each
   under a short title of its own (a wiki's "Notes" and "Sources", the last heading inside the
   list's box before its first note, or one straight before the box), each list keeps its
   title, in the page's order: under the notes' heading as subheadings, or as the headings
   themselves when one of them is that heading (W-1316). Avatars, empty sections and empty figures go.
   Formulas (MathML, TeX, pictures drawn from TeX) become a line of text that keeps its
   grouping: `x<sup>a+b</sup>`, "(a + b)/c", "√(x + 1)", a matrix as "[1, 0; 0, 1]", cases as
   "{0 if x < 1; 1 if x ≥ 1}" (W-1822). One that a line would say wrongly keeps the page's
   picture of it, else its TeX (W-1816, W-1817). A name of several letters stays slanted where
   the page slants it (W-1824). `$$ … $$` inside a paragraph stands on its own line (W-1823). A
   paragraph that goes on after a display formula is not indented (W-1818), and a list of descriptions
   with no term is an indented block (W-1819).
5. **Images.** From a `srcset` or `<picture>`, the smallest candidate at least 1600 px wide
   (the size pictures are scaled to), else the widest, fetched through `fetchImage`; when that
   fetch fails or the file is over the fetcher's size cap (a full-size original of several
   MB), each smaller candidate in turn, widest first, before the picture is given up.
   JPEG, PNG and GIF are kept, SVG is cleaned and drawn as PNG (see below), WebP is decoded and stored as JPEG (PNG with transparency);
   at most 300 are taken from a page (`limits.maxImages`), as many as fit in 20 MB, and a page
   of more large pictures than that is not fetched to its end (W-1923);
   all are downscaled to 1600 px and re-encoded when over 1 MB (a GIF over 1600 px or 1 MB
   keeps its first frame, as PNG or JPEG); a PNG over 600 KB, as saved or as made, is stored as
   JPEG when that is under half its size (a photo saved as PNG; see-through pixels go on white,
   as the page is); a picture with no answer or a server
   error is tried once more after a wait, one the site does not have is not, and a site that says
   it is busy is given time and then asked slowly (see "Fetching pictures");
   a thumbnail under 100 px is kept only inside a figure or a table cell, and only when both
   sides are at least 40 px (avatars and icons go; a portrait in a list of office holders
   stays), or inside a tree's lists when its longer side is at least 40 px; duplicates
   are stored once; tracking pixels, spacers and tiny icons are dropped; alt text is kept.
   **Thumbnails get their larger copy**: a picture that comes out under 300 px wide (a
   gallery's thumbnail, a figure that opens larger when clicked) is unreadable on a 480 px
   screen. When the page offers a larger copy, it replaces the thumbnail: the picture file the
   thumbnail links to (round it, or the one link beside it in its item); a data attribute
   naming the large or original file (`data-large-file`, `data-orig-file`, `data-zoom-src`, …);
   the address without the size a resizing service or a blog's upload folder put in it
   (`photo-200x133.jpg`, `?resize=206,206`, `?w=250`); or, with the `fetchPage` option, the
   picture's own page on the article's site (an encyclopedia's image page, a wiki's file
   page, an attachment page), whose picture of the same file name, `og:image` or main picture
   is tried (two at most). The larger copy must be at least 1.5 times as wide and the same
   picture: both shrunk to a grid of 16 grey levels across, they correlate at least 0.9 and
   differ by at most 24 levels on average (0.6 and 32 when the two files share a name, as
   `1090t.jpg` and `1090.jpg`: a thumbnail drawn without the labels), compared whole, as the
   larger picture's centre cut to the thumbnail's shape, as the whole picture squeezed into the
   thumbnail's box (shapes within a factor of 1.5) or fitted inside it on a margin. A
   different picture never replaces a thumbnail, and neither does a picture the book has
   already (a gallery strip under the figures it repeats keeps its thumbnails). Picture pages are fetched only on the
   article's own host, at most 8 a book; a page that fails or shows no larger copy costs
   nothing else.
6. **Cover**: the lead image (unless it is a site-wide logo or share card), else a large
   picture from the text, else a generated title card (PNG, Roboto, drawn with opentype.js).
7. **EPUB 3**: one article document with a title block (title, byline, site, date, reading
   time, source link), nav with headings and landmarks, minimal CSS, `dc:source`, `dc:date`,
   publisher = site. A small writer zipped with fflate. 0 EPUBCheck 5.4 messages on the
   test pages.
   **Pictures fit the screen**: every picture is at most the text's width (`max-width: 100%`,
   `height: auto`) and at most 60% of the screen's height, and no width, height, float or
   style from the page reaches the EPUB. A paragraph that opens with a picture is marked
   (`p.picture` when it holds pictures only, laid out like a figure: no indent, centred;
   `p.picture-first` when words follow, no indent): readers indent a paragraph's first line
   (KOReader by 1.2em), so a picture as wide as the text that opened a paragraph started
   after the indent and ran off the screen's right edge, cut off. Other paragraphs are left
   exactly as they were.

### WebP, AVIF and SVG

WebP (lossy, with alpha; an animation's first frame) is decoded with the pure
TypeScript `@stacksjs/ts-webp` (MIT, no WebAssembly, the same in the browser and Node),
lossless WebP with a small decoder of our own (`src/images/webp-lossless.ts`, W-1920), and
stored as JPEG, or PNG when it has transparency, since older Kobo/Kindle readers cannot show
WebP. AVIF has no pure TypeScript decoder: it is decoded by the `decodeImage` option, the
browser's own decoder by default (an image bitmap drawn on an offscreen canvas) and
`nodeImageDecoder()` (@napi-rs/canvas) in Node, then stored as JPEG, or PNG when it has
transparency. With no decoder the image is **dropped and replaced by a link** to the original,
and the report says so (`"avif (not converted)"`). The `srcset` and `<picture>` choice prefers
JPEG/PNG sources, `nodeImageFetcher` does not list WebP or AVIF in its `Accept` header, and
known CDN addresses that name a format (`.jpg.webp`, Cloudinary `f_webp`/`f_avif`, imgix
`fm=webp`) are rewritten to ask for JPEG, except a signed address (Cloudinary `/s--…--/`, imgix
`s=` with a 32-digit hash): its server refuses any change to it, so it is fetched as written.

### Charts, maps and SVG

SVG pictures go into the book as PNG. Readers draw SVG unevenly: some refuse a book that holds
any, small firmwares may not draw it at all, and each sets SVG text and CSS its own way. So a
book has no `image/svg+xml` items, no `svg` manifest property and no `<svg>` in its pages, and
every reader shows the same picture. `src/svg.ts` cleans each SVG first (the rules below), then
`src/images/rasterize.ts` draws it:

- at twice its own size, the longest side at most `limits.maxImageSide` (1600 px), on white
  with no transparency; then stored like any other picture (PNG, or JPEG when that is less
  than half the size of a large PNG of an opaque picture);
- an SVG that only wraps one embedded picture (nothing else drawn, the picture filling it,
  no crop, transform or effect) gives back that picture, undrawn; a map with labels over its
  base picture is drawn;
- the drawing is done by `options.renderSvg(markup, width, height)`, which gets the cleaned
  SVG with its root sized `width` × `height` and returns RGBA pixels. In a browser the default
  is the browser's own renderer (`browserSvgRenderer`: an `<img>` of the SVG, or an image
  bitmap in a worker, drawn on a canvas). In Node there is no default: pass one, such as
  `nodeSvgRenderer()` from `@vermicell/html-to-epub/node`, which draws with `@napi-rs/canvas`
  (Skia; an optional dependency, see NOTICE for the licences in its binaries) and sets the
  SVG's text in the bundled Arimo (SIL OFL 1.1, `fonts/`) whenever Arimo holds every letter
  it draws (Latin, Greek, Cyrillic, Hebrew), so text draws the same on any machine, even one
  with no fonts. Other text (CJK) is left to the machine's fonts. Node registers the regular
  and bold faces under separate names. With a shared name, some versions of Skia used bold
  for both and a label could cover the words beside it. Group weights carry down to the
  labels unless the label supplies its own weight. Skia's SVG module reads
  little CSS (a unitless `stroke-width: 2` in a style sheet is ignored) and draws no markers,
  so before drawing, `plainSvg` (`src/images/flatten.ts`) writes the SVG's own style sheet and
  style attributes as presentation attributes in cascade order (specificity, then order; the
  style attribute last; `:hover` and the like and `@media` blocks skipped) and draws each
  marker (arrowheads, dots) as a group of plain shapes at the vertices it marks: the ends of a
  line, polyline, polygon or path and its middle vertices, turned along the line (`orient`
  auto, auto-start-reverse or an angle), scaled by the stroke width unless
  `markerUnits="userSpaceOnUse"`, and by its viewBox.
- With no renderer (or `renderSvg: null`), or when it fails or draws nothing, the SVG is kept
  as SVG, as before, and `report.warnings` says how many and why.

The cleaning rules:

- **An SVG drawn in the page** is a chart when it is not decorative (not inside a link,
  button, nav, header, footer or label, not under `aria-hidden`, not a formula renderer's), at
  least 100 by 50 px, has three or more shapes or a picture, and is named (`role="img"`,
  `aria-label`, `aria-labelledby`, a title), sits in a figure, or is at least 200 by 100 px.
  It is written out as an SVG document: the page's own stylesheet rules that paint it (fill,
  stroke, fonts, opacity, CSS variables, `currentColor`) are copied onto its parts as
  attributes; a halo drawn under the letters with `paint-order: stroke` is left out; parts
  the stylesheet hides go; scripts, `foreignObject`, animation, event handlers and outside
  references go; `<use>` targets defined elsewhere in the page come along; pictures it links
  are fetched and put inside it as data URLs. Its label becomes the picture's alt text. A chart
  alone in a box (no figure, no line of text around it) becomes a figure, and a box holding a
  chart and no more than a source line or a "data" link is not taken for a box of links.
- **An SVG file** (`<img src="….svg">`, or an SVG data URL) is fetched and cleaned the same
  way (no DOCTYPE, no scripts, its pictures put inside); one under 48 px or with no size is
  dropped as an icon. SVGs are never the cover, drawn or not (a chart is no cover).
- **A chart drawn with positioned boxes** (an element with `role="img"` and a description of
  three or more words, holding five or more parts with text, and no paragraph of prose) gives
  its description as a paragraph; its axis labels and ticks go.
- **Around a chart picture** in a figure, a key of labels set apart by CSS only gets " · "
  between them; when the figure holds two or more pictures, each picture's own label (a map's
  region) is set over it; a data table, list or paragraph of prose in the figure follows it;
  a caption made of a heading and lines is set as a bold title and lines. A view switch in
  the figure (a group of two or more radio buttons or check boxes of three words or fewer
  each: "Scale: Linear · Log") becomes the setting the picture shows, its legend and its
  checked option ("Scale: Linear"), or goes when it names none; an option carrying more (a
  size and a score beside a name) is data and stays. A key of toggle buttons
  (`aria-pressed`) becomes one line of the series shown, the pressed ones.

## Gives up when

- there is no article (`no-article`), or fewer than 50 words (`too-short`), which includes a
  thread that is only the submitted link, with no comments yet;
- most of the text is links (`mostly-links`, an index or archive page; only `<a href>` counts,
  not named anchors like `<a id=x>`, which an unclosed one can stretch over the page), except on a wiki
  (MediaWiki generator), whose list articles (years, centuries, "list of …") are read as
  articles;
- the page is only a subscriber teaser (`paywalled`): under 400 words, marked not free
  (`isAccessibleForFree: false`) or with a "subscribe to continue" prompt in the text (several
  languages), and with evidence that the text is cut off: that prompt in the text read; the
  text ending in "…"; a part marked not free (`hasPart` … `cssSelector`) missing from the page
  or holding less than the text read; structured data (`wordCount`, `articleBody`) giving a
  much longer article (over 1.5 times plus 50 words); or, under 50 words, a prompt anywhere on
  the page. A paywall flag alone is not enough: metered sites flag every article and send the
  whole text. A box classed only `paywall`/`piano` that holds two or more prose paragraphs is
  the article (hidden by a script), not boilerplate;
- the page is a bot check, an "Access Denied" page or an ad-blocker wall ("turn off your ad
  blocker", in several languages) of under 150 words (`blocked`);
- the input is not HTML or the URL is not http(s) (`bad-input`).

A multi-page article (a "Next page" or `rel=next` link to `/article/2` or `?page=2` on the same
site, with numbered links beside it) lists its later pages in `report.nextPages`, in order. This
package does not fetch pages: the caller fetches them and passes them as `pages`; each is
cleaned like the first (Readability, boilerplate, a heading repeating the title, "Page 5 of 6"
and "Next Page" lines) and appended, so the book is the whole article (`report.pages`). When
the next page is not given, the book ends with a note and a link to it, and the report carries
a warning.

### Short pages and odd markup

- Every parsed page gets the browser's shape, one `<html>` holding `<head>` then `<body>` with
  all content in the body: a page without `<body>`, `<head>` or `<html>`, a fragment, text or
  elements outside the root, content inside `<head>` (from the first element a browser would
  end the head at), a second `<body>`, a nested `<html>`, or a frameset's `<noframes>` text
  (linkedom keeps such content outside the body, where Readability crashed on it). Readability
  errors become "no article", and any other unforeseen error a `no-article` give-up with the
  error in the message and a report warning: no page shape crashes the converter
  (`test/fuzz.test.ts` cuts real pages into such shapes).
- A page from a streaming server renderer (React's) sends a placeholder ("Loading…") first and
  the article later, in a hidden container that an inline script moves into place
  (`$RC("B:1","S:1")`, `$RR(…)`, `$RS("S:2","P:2")`, or the `data-rci`/`data-rri`/`data-rsi`
  template form). No script runs, so right after parsing those instructions are carried out as
  the page's script would, in document order (nested segments included): the placeholder is
  replaced by the content and the emptied containers removed. Hidden elements no instruction
  names are left to the clean-up, and an instruction whose pieces are missing does nothing.
- Search-highlight marks (Sphinx `span.highlighted`, mark.js) are dropped and their words kept.
- When Readability's first pass finds a short article, it retries with looser rules and keeps
  the longest attempt, which on a short link post can be the footer. When the result is under
  150 words and does not contain the page's description (`og:description`, `description`), the
  first pass is used instead if it does.
- A heading's permalink (`¶`, `#`, `§`, 🔗) is removed, and a heading's text inside a link with a
  contents-like class (Sphinx `toc-backref`) is kept. A link to the heading itself (or to its
  own id) that opens the heading with five words or fewer, the heading's words after it, is
  removed too: a label for screen readers ("Link to this heading" beside an icon) that the
  page's style sheet hides.
- Emoji in headings and the title are left out ("🚀 Getting started" is "Getting started" in
  the text, the contents, the title page and the book's metadata): e-ink readers' fonts have
  none and draw a box for each, large in a heading. A pictograph drawn as a colour emoji goes
  with its skin-tone, variation and joined parts and flags; keycaps keep their digit, and
  symbols drawn as text (©, ™, ★, →) stay. Words always stay, and a heading or title that is
  only emoji is kept as it is.
- Emoji in the body (`src/emoji.ts`): the ones outside the Basic Multilingual Plane (faces,
  hands, objects, coloured circles, flags) are in no e-reader text font and come out as "?" or a
  box, so they are written as text. One that decorates is dropped: it opens or closes its block
  or line ("🔵 Terms.", "Stay gold. 💛"), sits by a sentence's end ("thinking?? 😂 Anyway",
  "this 😅."), or is one of a run ("🙏😎💥"). One standing for a word between words becomes its
  short name in brackets ("Cabernet 🔴 – too tannic" is "Cabernet [red circle] – too tannic",
  "a balloon (🎈)" is "a balloon (balloon)"); so does one alone in a block (a table cell's
  "🟢") and every one in code, which must not lose characters. Names are Unicode's CLDR short
  names (from `unicode-emoji-json`, MIT), without skin tone; a joined emoji not listed takes its
  first part's name, an unlisted flag its two letters. Symbols inside the plane (✅, ❌, ⚠️, ❤️,
  ✨, →, keycaps) stay: text fonts draw them. A picture's alt text shown in its place is treated
  the same way. A text treatment rather than an embedded emoji font: it reads on every reader
  (some ignore a book's fonts), keeps meaning a one-colour font would lose (🔴 and 🟢 alike),
  and costs no bytes.
- A link with nothing to show but a space is dropped and the space kept, so the words on
  either side stay apart ("is<a> </a><strong>Jane</strong>" read "isJane").
- A list of links that the text introduces (the paragraph before ends with a colon) is kept,
  not removed as a link menu.
- Outside links have a bare `%` and white space encoded, so the address is valid in the EPUB.
- Nothing inside `<pre>` is taken for boilerplate: a highlighted `print` or a `<span> </span>`
  holding a space is part of the program.

## Discussion threads

A link aggregator's item page or a forum topic is read as a thread (`src/thread.ts`,
`report.thread`): the submitted link first (a link to another site whose text is the page's
title), the opening post, then an "N comments" heading and every comment in page order. Each
post has a small "author · time" line; replies are indented by their depth (up to 8 levels,
with a left rule; deeper ones say "Level N"). Vote arrows, reply links and the site's chrome are
left out, because only the posts' bodies are kept.

The thread is found from the structure, not per site. A post's body is an element whose class
or microdata names it (`commtext`, `toptext`, `cooked`, `comment-body`, `post-content`,
`itemprop=text`, …); its post is the largest element around it holding no other body. The
author comes from `itemprop=author`, an author-like class or a link to a user page; the time
from `<time>`, `datePublished`, a `title` holding a date, or `data-time`. The depth comes from
an `indent`, `data-depth` or `aria-level` attribute or a `depth-N` class, else from how the
posts nest (a post and the list of its replies). Most posts must name an author.

It is taken when the page says it is a discussion (JSON-LD or microdata `QAPage` or
`DiscussionForumPosting`) and has replies, or when the page would otherwise give up
(`too-short`, `mostly-links`, `no-article`) and the markup names comments or replies (or has a
reply box). An article with a comment section stays an article, and its comments are dropped.

## News pages

Beyond Readability, the clean-up removes: ad labels and "story continues below" lines (English,
Hindi, Arabic, Chinese and European languages), link menus, inline "Related:" and all-caps
links, live-blog key-event menus and "23h ago" stamps, the author's bio at the end, a byline
and date list repeated above the first paragraph, and a closing "Why trust us?" box. It also
removes what stands round the text by its structure: boxes of cards about other pages of the site (W-2000), short
boxes round an e-mail field (W-2001), and words of controls that close the page (W-2004). Links
that the author set among the paragraphs stay, "Related" or not (W-2055). Each is listed in `report.removed`. Pictures that
Readability leaves out go back to their place: in a box named for a hidden label (W-2045), with a caption that the
text also says or that opens the picture (W-2046), or alone between two paragraphs (W-2047). A
caption hidden from screen readers or set in the figure's footer is kept (W-2048), and a lead picture that the
text has at another size is shown once (W-2049). The lead is the page's large copy, not a gallery's
thumbnail (W-2070), with the caption beside it (W-2071). A slideshow of one picture shows it once (W-2072), the label
of a list of links is no caption (W-2073), and the "Video Ad Feedback" button goes (W-2074). A picture
whose caption sits outside a `<figure>` is made into one (with the caption, also when the
box around both has a class naming a caption); a list of five or more product
cards is flattened into headings, pictures and paragraphs. Pictures are at most 60% of the
screen high (45% right after the title block, so the lead picture shares page 1 with it).

## Fetching pictures

`fetchImage(url, { signal })` gives a picture's bytes. What it does when there is none decides what
comes next (W-1940 to W-1943), the same in Node and in a browser:

| it | the converter |
| --- | --- |
| throws with `status` 429 or 503 | waits (`retryAfterMs`, up to a minute, else 2 s and growing), then asks that site slowly; other sites go on |
| throws with no `status`, or 408, or 500 and up | tries once more after 2 s |
| throws with any other `status` | leaves the picture out |
| throws "too large" | tries the page's smaller copies |
| gives null | tries once more at once: nothing is known |

So a fetcher should throw, not give null. `pictureFailure(response)` makes the error from a
`Response`:

```ts
const fetchImage = async (url, { signal } = {}) => {
  const res = await fetch(url, { signal });
  if (!res.ok) throw pictureFailure(res);
  return new Uint8Array(await res.arrayBuffer());
};
```

All pictures of a book have `limits.imageTimeMs` together (180 s). When it is up, `signal` ends what is
still out, the pictures that came stay and the rest are links. `report.imagesNotFetched` counts them
(`busy`, `timeLimit`, `gone`, `failed`), and `report.warnings` says it in words. A time for each single
request is the fetcher's own business.

## Node helpers (`html-to-epub/node`)

`fetchPage(url)` (10 s, 5 MB, charset detection), `nodePageFetcher()` (the `fetchPage`
option: a page's HTML or null), `nodeImageFetcher()` (10 s and 8 MB per
image; throws a `FetchError` with the status and Retry-After), `cachedFetcher(dir, inner)`, `nodeSvgRenderer()` and `nodeImageDecoder()` (both on the
optional @napi-rs/canvas). There is no SSRF protection: a server that fetches
user-given URLs must check addresses itself.

```
node packages/html-to-epub/scripts/convert.mts <url | page.html> [--out book.epub] [--url URL] [--no-images] [--image-cache DIR]
```

## Checks

- `pnpm --filter html-to-epub typecheck`, `npx vitest run --project html-to-epub`
  (EPUBCheck runs when Java and `bench/.cache/epubcheck/` are present).
- `node packages/html-to-epub/scripts/check-licences.mts`: every production dependency
  (and the embedded Roboto font data) must be MIT, Apache-2.0, BSD or ISC.

Dependencies: `@mozilla/readability` (Apache-2.0), `linkedom` (ISC, Node only), `fflate`
(MIT), `jpeg-js` (BSD-3-Clause), `opentype.js` (MIT); Roboto glyph data from
`roboto-fontface` (Apache-2.0, see `src/cover/NOTICE`).

The test corpus, answer keys and scorer are in `bench/articles/`.
