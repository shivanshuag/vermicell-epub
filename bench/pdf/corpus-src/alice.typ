// Alice's Adventures in Wonderland (Lewis Carroll, 1865; Project Gutenberg #11, public domain).
// A trade-paperback novel: a cover, Roman-numbered front matter, a printed contents page,
// PDF bookmarks, chapters opening on odd pages with a drop cap, and running heads with the
// book title on left pages and the chapter title on right pages (none on chapter openings).
#import "lib.typ": *
#let data = json("body.json")
#let book = data.title

#set document(title: book, author: data.author)
#set text(font: "Libertinus Serif", size: 11pt, lang: "en", hyphenate: true)
#set par(justify: true, leading: 0.58em, spacing: 0.58em, first-line-indent: (amount: 1.3em, all: true))
#set block(spacing: 0.58em)
#set page(width: 5.5in, height: 8.5in,
  margin: (inside: 0.85in, outside: 0.65in, top: 0.85in, bottom: 0.8in))

#show heading.where(level: 1): it => {
  set align(center)
  set par(first-line-indent: 0pt, justify: false)
  v(1.2in)
  text(size: 10pt, tracking: 0.12em, upper[Chapter #context counter(heading).display("I")])
  v(0.6em)
  text(size: 17pt, style: "italic", it.body)
  v(2.2em)
}

// ---- Cover: one full page, no number ----
#page(margin: 0pt, numbering: none, fill: rgb("#2f4858"))[
  #set align(center + horizon)
  #set text(fill: rgb("#f6e7c8"))
  #block(width: 80%, {
    text(size: 30pt, style: "italic", [Alice’s Adventures \ in Wonderland])
    v(1.2em)
    line(length: 40%, stroke: 0.8pt + rgb("#f6e7c8"))
    v(1.2em)
    text(size: 15pt, tracking: 0.1em, upper[Lewis Carroll])
  })
]

// ---- Front matter: i, ii, … in the footer ----
#set page(numbering: "i", footer: context align(center, text(size: 9pt, counter(page).display("i"))))
#counter(page).update(1)

// i: half title
#align(center + horizon, text(size: 16pt, style: "italic", book))
#pagebreak()
// ii: blank
#pagebreak()
// iii: title page
#align(center + horizon, {
  text(size: 24pt, [Alice’s Adventures \ in Wonderland])
  v(2em)
  text(size: 12pt, tracking: 0.1em, upper[Lewis Carroll])
  v(6em)
  text(size: 10pt, style: "italic")[A test edition, typeset for a converter test corpus]
})
#pagebreak()
// iv: imprint
#align(bottom, text(size: 8.5pt)[
  #set par(first-line-indent: 0pt, justify: false)
  Text from Project Gutenberg eBook \#11, a public-domain work. This edition was
  typeset with Typst for testing PDF-to-EPUB conversion and has no other purpose.
])
#pagebreak()
// v: contents
#[
  #set par(first-line-indent: 0pt)
  #align(center, text(size: 14pt, tracking: 0.1em, upper[Contents]))
  #v(1.5em)
  #outline(title: none, depth: 1)
]

// ---- Main matter: arabic numbers, running heads ----
#set page(numbering: "1", footer: none, header: context {
  let p = here().page()
  let opens = query(heading.where(level: 1)).filter(h => h.location().page() == p)
  if opens.len() > 0 { return }
  let n = counter(page).get().first()
  set text(size: 9pt)
  if calc.even(n) {
    grid(columns: (1fr, auto, 1fr), align(left, str(n)), smallcaps(book), [])
  } else {
    let prev = query(heading.where(level: 1).before(here()))
    let title = if prev.len() > 0 { prev.last().body } else { [] }
    grid(columns: (1fr, auto, 1fr), [], smallcaps(title), align(right, str(n)))
  }
})
#pagebreak(to: "odd", weak: true)
#counter(page).update(1)
#set heading(numbering: "I")

#for (k, b) in data.blocks.enumerate() {
  let prev = if k > 0 { data.blocks.at(k - 1).type } else { "h1" }
  if b.type == "h1" {
    if k > 0 { pagebreak(to: "odd") }
    heading(level: 1, b.text)
  } else if b.type == "p" {
    if b.at("dropcap", default: false) { dropcap(b.segs) }
    else if prev in ("h1", "break") { par(first-line-indent: 0pt, segs(b.segs)) }
    else { par(segs(b.segs)) }
  } else if b.type == "quote" {
    block(inset: (left: 2em, right: 2em), above: 0.9em, below: 0.9em,
      par(first-line-indent: 0pt, segs(b.segs)))
  } else if b.type == "verse" {
    block(above: 0.9em, below: 0.9em, verse(b.stanzas))
  } else if b.type == "break" {
    align(center, block(above: 1em, below: 1em, [\*#h(1.5em)\*#h(1.5em)\*]))
  }
}
