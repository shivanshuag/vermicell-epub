// Shared layout for the language books (zh-typeset, hi-typeset, ar-typeset). body.json comes
// from bench/pdf/langs/gen-texts.py. A5 pages, a title page, then the book: each h1 starts a new
// page with no running head; other pages carry a running head (book title on even pages, the
// current chapter title on odd pages) and a page number in the footer.

// Digits in another script: digits("१२३४५६७८९०"...) maps 0-9.
#let in-digits(n, zero) = {
  let ds = zero.clusters()
  str(n).clusters().map(c => ds.at(int(c))).join()
}
#let deva(n) = in-digits(n, "०१२३४५६७८९")
#let arab(n) = in-digits(n, "٠١٢٣٤٥٦٧٨٩")

#let segs(s) = {
  for x in s {
    if "t" in x { x.t } else if "fn" in x {
      footnote({
        for (k, p) in x.paras.enumerate() {
          if k > 0 { parbreak() }
          segs(p)
        }
      })
    }
  }
}

// num-fmt: page number (int) -> string, for the footer.
#let book(data, font: (), size: 10.5pt, lang: "en", region: none, dir: ltr, indent: 2em,
  leading: 0.8em, num-fmt: n => str(n), title-page: none, h1-label: b => b.num, justify: true) = {
  set document(title: data.title, author: data.author)
  set text(font: font, size: size, lang: lang, region: region, dir: dir)
  set par(justify: justify, leading: leading, spacing: leading, first-line-indent: (amount: indent, all: true))
  set footnote.entry(separator: line(length: 30%, stroke: 0.5pt), gap: 0.5em)
  show footnote.entry: set text(size: size * 0.82)

  let chapter-on-page() = {
    let here-page = here().page()
    query(heading.where(level: 1)).any(h => h.location().page() == here-page)
  }
  let current-chapter() = {
    let hs = query(heading.where(level: 1).before(here()))
    if hs.len() > 0 { hs.last().body } else { none }
  }

  set page(paper: "a5", margin: (x: 18mm, top: 20mm, bottom: 20mm),
    header: context {
      if counter(page).get().first() <= 1 or chapter-on-page() { return }
      let n = counter(page).get().first()
      set text(size: size * 0.82)
      if calc.even(n) { align(center, data.title) } else { align(center, current-chapter()) }
      v(-0.4em)
      line(length: 100%, stroke: 0.4pt)
    },
    footer: context {
      let n = counter(page).get().first()
      if n <= 1 { return }
      align(center, text(size: size * 0.85, num-fmt(n)))
    })

  show heading.where(level: 1): it => {
    pagebreak(weak: true)
    v(18mm)
    align(center, block({
      if it.supplement != none and it.supplement != [] {
        text(size: size * 1.05, it.supplement)
        linebreak()
        v(0.5em)
      }
      text(size: size * 1.7, weight: "bold", it.body)
    }))
    v(10mm)
  }
  show heading.where(level: 2): it => block(width: 100%, above: 1.6em, below: 1em, sticky: true,
    align(center, text(size: size * 1.05, weight: "bold", it.body)))

  // Title page (page 1, no head or number).
  page(header: none, footer: none, align(center + horizon, {
    text(size: size * 2.2, weight: "bold", data.title)
    v(1.5em)
    text(size: size * 1.3, data.author)
    if title-page != none { v(6em); text(size: size * 0.8, title-page) }
  }))

  for b in data.blocks {
    if b.type == "h1" {
      heading(level: 1, supplement: [#h1-label(b)], b.text)
    } else if b.type == "h2" {
      heading(level: 2, outlined: false, b.text)
    } else if b.type == "p" {
      par(segs(b.segs))
    }
  }
}
