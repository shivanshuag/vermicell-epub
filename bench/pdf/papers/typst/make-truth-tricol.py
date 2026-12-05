#!/usr/bin/env python3
"""Truth for the synthetic three-column paper tricol-tidepools, derived from the body.json it was
typeset from plus the PDF's own text layer, the way bench/pdf/make-truth-typst.py does it for the
Typst books (its helpers are reused). Writes bench/pdf/papers/truth/tricol-tidepools.json.

  python3 -I bench/pdf/papers/typst/make-truth-tricol.py
"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", ".."))
import importlib.util
spec = importlib.util.spec_from_file_location("mtt", os.path.join(HERE, "..", "..", "make-truth-typst.py"))
mtt = importlib.util.module_from_spec(spec); spec.loader.exec_module(mtt)

ID = "tricol-tidepools"
data = json.load(open(os.path.join(mtt.CACHE, "build", ID, "body.json")))
pdf = os.path.join(mtt.CACHE, "papers", "corpus", f"{ID}.pdf")
pages = mtt.pdf_pages(pdf)
blocks = data["blocks"]
paras = [mtt.plain(b["segs"]) for b in blocks if b["type"] == "p"]

chapters = [{"title": "Abstract", "level": 1, "label": None}]
for b in blocks:
    if b["type"] in ("h1", "h2"):
        chapters.append({"title": b["text"], "level": int(b["type"][1]), "label": b["num"] or None})
notes = [" ".join(mtt.plain(p) for p in s["paras"]) for b in blocks for s in b.get("segs", []) if "fn" in s]
refs = next(b["items"] for b in blocks if b["type"] == "refs")

truth = {
    "id": ID,
    "title": data["title"],
    "source": "bench/pdf/papers/typst/ (gen-tricol.py + tricol.typ, typeset with Typst 0.14.2)",
    "licence": "public domain (running text: Hume, Enquiry, 1777, Project Gutenberg #9662); title, headings, captions, notes and references CC0 1.0",
    "style": "synthetic Typst paper, three columns, full-width title block and abstract",
    "method": "derived by bench/pdf/papers/typst/make-truth-tricol.py from the body.json the PDF was typeset from, with hyphenation and page breaks taken from the PDF text layer (pdftotext)",
    "conventions": "chapters: level 1 = section, 2 = subsection; 'label' is the number as printed; paragraph start/end are the first/last ~12 words",
    "notes": "Footnotes sit at the foot of the column that cites them. A full-width figure floats to the top of a page; a one-column table sits inside a column.",
    "titleBlock": {"title": data["title"], "authors": data["authors"]},
    "abstract": mtt.sample(data["abstract"]),
    "chapters": chapters,
    "labelStyle": "'1 Introduction', '2.1 Study Site'; appendix 'A Supplementary Detail', 'A.1 …'",
    "figures": {"count": 1, "captions": [data["figure"][:60]]},
    "tables": {"count": 1, "captions": [data["table"][:60]]},
    "footnotes": {"count": len(notes), "thanks": 0, "samples": notes[:2]},
    "references": {"count": len(refs), "starts": [r[:40] for r in refs[:3]]},
    "displayEquations": {"count": 0, "samples": []},
    "theorems": 0,
    "runningHeads": {"present": False, "texts": [], "pageNumbers": "arabic, footer centre"},
    "arxivStamp": None,
    "paragraphs": mtt.para_samples(blocks, pages, 10),
    "hyphens": mtt.hyphen_samples(pages, paras, 10),
    "columns": 3,
}
out = os.path.join(HERE, "..", "truth", f"{ID}.json")
json.dump(truth, open(out, "w"), ensure_ascii=False, indent=2)
print("wrote", os.path.relpath(out), len(chapters), "chapters,", len(truth["paragraphs"]), "paragraphs,", len(truth["hyphens"]), "hyphens")
