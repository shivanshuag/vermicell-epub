// Poems by Emily Dickinson, First Series, books I (Life) and II (Love)
// (ed. Todd and Higginson, 1890; Project Gutenberg #12242, public domain).
// Verse: stanzas of short lines, some indented; a Roman number and an optional title over
// each poem; poems run on, several to a page, and stanzas split across pages.
// No PDF bookmarks and no printed contents. Page numbers centred in the footer.
#import "lib.typ": *
#let data = json("body.json")

#set document(title: data.title, author: data.author)
#set text(font: "Libertinus Serif", size: 11pt, lang: "en", hyphenate: false)
#set par(justify: false, leading: 0.6em, spacing: 0.6em)
#set page(width: 5in, height: 7.5in, margin: (x: 0.75in, top: 0.8in, bottom: 0.85in),
  numbering: "1", footer: context align(center, text(size: 9pt, counter(page).display())))
#set heading(bookmarked: false, outlined: false)

#show heading.where(level: 1): it => {
  pagebreak(weak: true)
  v(1.6in)
  align(center, text(size: 18pt, weight: "regular", tracking: 0.15em, upper(it.body)))
  v(2em)
}
#show heading.where(level: 2): it => {
  set text(weight: "regular")
  block(width: 100%, above: 2.4em, below: 1.1em, sticky: true, align(center, it.body))
}

#align(center + horizon, {
  text(size: 22pt)[Poems]
  v(1em)
  text(size: 12pt, tracking: 0.1em, upper[Emily Dickinson])
  v(1em)
  text(size: 10pt, style: "italic")[Life · Love]
  v(5em)
  text(size: 9pt)[First Series, edited by Mabel Loomis Todd and T. W. Higginson, 1890. \
    Text from Project Gutenberg eBook \#12242, public domain. \
    Typeset with Typst for a converter test corpus.]
})

#for b in data.blocks {
  if b.type == "h1" {
    heading(level: 1, b.text)
  } else if b.type == "h2" {
    heading(level: 2, {
      text(size: 10pt, b.num + ".")
      if b.text != none { linebreak(); v(0.2em); smallcaps(b.text) }
    })
  } else if b.type == "note" {
    align(center, block(width: 75%, below: 1em,
      text(size: 9pt, style: "italic", segs(b.segs))))
  } else if b.type == "verse" {
    block(inset: (left: 12%), breakable: true, verse(b.stanzas))
  }
}
