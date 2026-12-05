// Shared rendering for the test books. body.json comes from gen-body.py.

// Inline segments: {t: text} | {i: italic} | {fn: n, paras: [[segs]]}.
#let segs(s) = {
  for x in s {
    if "t" in x { x.t } else if "i" in x { emph(x.i) } else if "fn" in x {
      footnote({
        for (k, p) in x.paras.enumerate() {
          if k > 0 { parbreak() }
          segs(p)
        }
      })
    }
  }
}

// Words of a paragraph as content, for the drop cap measuring. Italic runs stay italic.
#let words(s) = {
  let out = ()
  let glue = false // previous segment ended mid-word
  for x in s {
    let raw = if "t" in x { x.t } else { x.i }
    let style = if "t" in x { w => w } else { w => emph(w) }
    let parts = raw.split(" ")
    for (k, w) in parts.enumerate() {
      if w == "" { glue = false; continue }
      if k == 0 and glue and out.len() > 0 {
        out.at(-1) = out.at(-1) + style(w)
      } else {
        out.push(style(w))
      }
      glue = true
    }
    glue = not raw.ends-with(" ")
  }
  out
}

// A three-line drop cap: the first letter set large, the first words of the paragraph
// beside it (as many as fill three lines), and the rest of the paragraph flowing on at
// full width below.
#let dropcap(s, lines: 3) = layout(size => {
  let ws = words(s)
  let first = ws.at(0)
  // Split the first word into its first letter (the cap) and the rest.
  let txt = if type(first) == str { first } else { first.text }
  let cl = txt.clusters()
  // An opening quote travels with the letter.
  let n = if cl.at(0) in ("“", "‘", "\"", "'") { 2 } else { 1 }
  let letter = cl.slice(0, n).join()
  let rest-first = cl.slice(n).join()
  let pitch = par.leading + 1em
  let cap = text(size: 4.75em, top-edge: "cap-height", bottom-edge: "baseline", letter)
  let capw = measure(cap).width + 0.25em
  let w = size.width - capw
  let body(k) = (rest-first, ..ws.slice(1, k)).join(" ")
  let target = measure(block(width: w, par(justify: true)[x \ x \ x])).height + 0.1pt
  let lo = 1
  let hi = ws.len()
  while lo < hi {
    let mid = calc.ceil((lo + hi) / 2)
    let h = measure(block(width: w, par(justify: true, body(mid)))).height
    if h <= target { lo = mid } else { hi = mid - 1 }
  }
  let k = lo
  grid(
    columns: (capw, w),
    box(cap, baseline: 0pt),
    par(justify: true, body(k) + if k < ws.len() { linebreak(justify: true) }),
  )
  if k < ws.len() {
    par(first-line-indent: 0pt, ws.slice(k).join(" "))
  }
})

#let verse(stanzas) = {
  block(inset: (left: 2.2em), breakable: true, {
    for (k, st) in stanzas.enumerate() {
      if k > 0 { v(0.6em) }
      for (j, ln) in st.enumerate() {
        par(first-line-indent: 0pt, hanging-indent: 1.5em, justify: false,
          h(ln.indent * 1.5em) + segs(ln.segs))
      }
    }
  })
}
