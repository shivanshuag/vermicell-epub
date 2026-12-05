// A "scan" with no text layer: pages 3-12 of frankenstein-typst.pdf rendered to 150 ppi images
// (build-corpus.sh does that with `typst compile --format png`), each set on an A5 page and
// turned 0.4 degrees, as a page laid slightly askew on a scanner would be.
#set document(title: "Frankenstein (scanned pages)", author: "Mary Wollstonecraft Shelley")
#set page(paper: "a5", margin: 0pt)

#for k in range(3, 13) {
  let n = str(k)
  let name = "p" + "0" * (3 - n.len()) + n + ".png"
  page(align(center + horizon, rotate(0.4deg, image(name, width: 100%))))
}
