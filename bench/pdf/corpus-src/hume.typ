// David Hume, An Enquiry Concerning Human Understanding, Sections I–V
// (1777 edition, ed. Selby-Bigge 1902; Project Gutenberg #9662, public domain).
// Non-fiction with real footnotes: superscript note markers in the text, notes set small
// below a rule at the page foot (one runs over several paragraphs and may break across
// pages). Justified and hyphenated, numbered paragraphs, Sections with Parts as a second
// heading level. PDF bookmarks but no printed contents; page numbers centred in the
// footer; no running heads.
#import "lib.typ": *
#let data = json("body.json")

#set document(title: data.title, author: data.author)
#set text(font: "New Computer Modern", size: 10.5pt, lang: "en", hyphenate: true)
#set par(justify: true, leading: 0.55em, spacing: 0.55em, first-line-indent: 1.2em)
#set page(width: 6in, height: 9in, margin: (x: 0.85in, top: 0.9in, bottom: 1in))
#set footnote.entry(separator: line(length: 30%, stroke: 0.5pt), gap: 0.5em, indent: 1em)
#show footnote.entry: set text(size: 8.5pt)

#show heading.where(level: 1): it => {
  set text(weight: "regular")
  block(width: 100%, above: 2.8em, below: 1.6em, sticky: true, align(center, {
    text(size: 10pt, tracking: 0.12em)[SECTION #it.supplement]
    linebreak()
    v(0.4em)
    text(size: 12.5pt, smallcaps(it.body))
  }))
}
#show heading.where(level: 2): it => {
  set text(weight: "regular")
  block(width: 100%, above: 1.8em, below: 1em, sticky: true,
    align(center, text(size: 10pt, tracking: 0.12em, upper(it.body))))
}

#page(numbering: none, align(center + horizon, {
  text(size: 20pt)[An Enquiry Concerning \ Human Understanding]
  v(1.2em)
  text(size: 12pt, tracking: 0.1em, upper[David Hume])
  v(0.8em)
  text(size: 10pt, style: "italic")[Sections I–V]
  v(6em)
  text(size: 8.5pt)[Reprinted from the posthumous edition of 1777, edited by L. A. Selby-Bigge, 1902. \
    Text from Project Gutenberg eBook \#9662, public domain. \
    Typeset with Typst for a converter test corpus.]
}))

#set page(numbering: "1", footer: context align(center, text(size: 9pt, counter(page).display())))
#counter(page).update(1)

#for (k, b) in data.blocks.enumerate() {
  let prev = if k > 0 { data.blocks.at(k - 1).type } else { "h1" }
  if b.type == "h1" {
    heading(level: 1, supplement: [#b.num], b.text)
  } else if b.type == "h2" {
    heading(level: 2, b.text)
  } else if b.type == "p" {
    if prev in ("h1", "h2") { par(first-line-indent: 0pt, segs(b.segs)) }
    else { par(segs(b.segs)) }
  }
}
