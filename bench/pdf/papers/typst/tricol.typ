// "tricol-tidepools": a synthetic three-column paper for the papers corpus (CC0 text from
// gen-tricol.py). Full-width title block and abstract, three columns, numbered sections,
// footnotes, a full-width figure floated to the top of a page and a one-column table.
#import "lib.typ": *
#let data = json("body.json")

#set document(title: data.title, author: data.authors)
#set text(font: "New Computer Modern", size: 9pt, lang: "en", hyphenate: true)
#set par(justify: true, leading: 0.5em, spacing: 0.5em, first-line-indent: 1em)
#set page(paper: "us-letter", margin: (x: 0.6in, top: 0.7in, bottom: 0.8in), columns: 3,
  numbering: "1", footer: context align(center, text(size: 8pt, counter(page).display())))
#set columns(gutter: 12pt)
#set footnote.entry(separator: line(length: 30%, stroke: 0.4pt), gap: 0.4em, indent: 0.8em)
#show footnote.entry: set text(size: 7.5pt)
#show heading.where(level: 1): it => block(above: 1.2em, below: 0.6em, sticky: true,
  text(size: 10.5pt, weight: "bold", it.body))
#show heading.where(level: 2): it => block(above: 1em, below: 0.5em, sticky: true,
  text(size: 9.5pt, weight: "bold", it.body))

#place(top + center, scope: "parent", float: true, clearance: 14pt, {
  align(center, {
    text(size: 17pt, weight: "bold", data.title)
    v(0.6em)
    text(size: 10.5pt, data.authors.join(", "))
    v(0.2em)
    text(size: 9pt, style: "italic", data.affiliation)
  })
  v(0.8em)
  pad(x: 0.9in, {
    align(center, text(size: 9.5pt, weight: "bold")[Abstract])
    v(0.2em)
    par(first-line-indent: 0pt, text(size: 8.5pt, data.abstract))
  })
})

#let fig = figure(
  supplement: [Figure],
  {
    let months = 48
    let w = 6.6in
    let h = 1.3in
    box(width: w, height: h, {
      place(line(start: (0pt, h), end: (w, h), stroke: 0.6pt))
      place(line(start: (0pt, 0pt), end: (0pt, h), stroke: 0.6pt))
      for m in range(months) {
        let v = 0.3 + 0.25 * calc.sin(m * 0.52) + 0.2 * calc.sin(m * 0.13)
        place(dx: m * w / months + 2pt, dy: h - v * h, rect(width: w / months - 4pt, height: v * h, fill: luma(120)))
      }
      for y in range(4) {
        place(dx: (y * 12 + 5) * w / months, dy: h + 3pt, text(size: 7pt)[Year #(y + 1)])
      }
    })
    v(10pt)
  },
  caption: data.figure,
)
#show figure.caption: it => align(left, text(size: 8.5pt)[#it.supplement #context it.counter.display(it.numbering): #it.body])

#for b in data.blocks {
  if b.type == "h1" {
    if b.num == "" { heading(level: 1, numbering: none, b.text) }
    else { heading(level: 1, numbering: none, [#b.num #h(0.3em)#b.text]) }
  } else if b.type == "h2" {
    heading(level: 2, numbering: none, [#b.num #h(0.3em)#b.text])
  } else if b.type == "p" {
    par(segs(b.segs))
  } else if b.type == "figure" {
    place(top, scope: "parent", float: true, clearance: 12pt, fig)
  } else if b.type == "table" {
    figure(
      supplement: [Table],
      table(columns: 3, stroke: none, align: (left, right, right),
        table.hline(stroke: 0.6pt),
        [*Season*], [*North*], [*South*],
        table.hline(stroke: 0.4pt),
        [Spring], [128], [117],
        [Summer], [142], [131],
        [Autumn], [119], [104],
        [Winter], [86], [79],
        table.hline(stroke: 0.6pt)),
      caption: data.table,
    )
  } else if b.type == "refs" {
    set par(first-line-indent: 0pt, hanging-indent: 1.2em)
    set text(size: 8pt)
    for (k, r) in b.items.enumerate() { par[[#(k + 1)] #r] }
  }
}
