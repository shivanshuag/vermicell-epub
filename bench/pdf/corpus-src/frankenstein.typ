// Mary Shelley, Frankenstein; or, The Modern Prometheus (1831 text; Project Gutenberg #84,
// public domain). A plain A5 novel: ragged right and unhyphenated, a title page, a printed
// contents page, PDF bookmarks, each Letter and Chapter on a new page, running heads with
// the book and section title (none on opening pages), page numbers in the footer, and three
// verse quotations with attributions.
#import "lib.typ": *
#let data = json("body.json")

#set document(title: data.title, author: data.author)
#set text(font: "Libertinus Serif", size: 10.5pt, lang: "en", hyphenate: false)
#set par(justify: false, leading: 0.6em, spacing: 0.6em, first-line-indent: 1.2em)
#set page(paper: "a5", margin: (x: 0.7in, top: 0.85in, bottom: 0.8in))

#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  set par(first-line-indent: 0pt)
  block(width: 100%, above: 0pt, below: 1.6em, {
    v(0.6in)
    align(center, text(size: 15pt, tracking: 0.06em, upper(it.body)))
  })
}
#show heading.where(level: 2): it => {
  set par(first-line-indent: 0pt)
  block(width: 100%, above: 1.8em, below: 1em, sticky: true,
    align(center, text(size: 11pt, style: "italic", it.body)))
}

// ---- Title page, no number ----
#page(numbering: none, align(center + horizon, {
  text(size: 22pt)[Frankenstein]
  v(0.4em)
  text(size: 13pt, style: "italic")[or, The Modern Prometheus]
  v(2em)
  text(size: 11pt, tracking: 0.1em, upper[Mary Wollstonecraft Shelley])
  v(8em)
  text(size: 8.5pt)[Text from Project Gutenberg eBook \#84, public domain. \
    Typeset with Typst for a converter test corpus.]
}))

// ---- Contents ----
#page(numbering: none, {
  align(center, text(size: 13pt, tracking: 0.06em, upper[Contents]))
  v(1em)
  outline(title: none, depth: 2, indent: 1.5em)
})

// Running head: the book on the left, the current section on the right; none on a page
// where a Letter or Chapter opens.
#let head = context {
  let here-page = here().page()
  let opens = query(heading.where(level: 1)).any(h => h.location().page() == here-page)
  if opens { return }
  let before = query(heading.where(level: 1).before(here()))
  if before.len() == 0 { return }
  set text(size: 8.5pt, style: "italic")
  grid(columns: (1fr, 1fr), align(left)[Frankenstein], align(right, before.last().body))
}

#set page(numbering: "1", header: head,
  footer: context align(center, text(size: 9pt, counter(page).display())))
#counter(page).update(1)

#for b in data.blocks {
  if b.type == "h1" {
    heading(level: 1, b.text)
  } else if b.type == "h2" {
    heading(level: 2, b.text)
  } else if b.type == "addr" or b.type == "sig" {
    block(width: 100%, above: 0.6em, below: 0.9em, align(right, segs(b.segs)))
  } else if b.type == "attr" {
    block(width: 100%, above: 0.5em, below: 1em, align(right, text(size: 9.5pt, segs(b.segs))))
  } else if b.type == "verse" {
    block(above: 1em, below: 0.6em, text(size: 10pt, verse(b.stanzas)))
  } else if b.type == "p" {
    par(segs(b.segs))
  }
}
