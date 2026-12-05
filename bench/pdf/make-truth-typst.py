#!/usr/bin/env python3
"""Ground truth for the Typst-made books (alice, dickinson, hume, frankenstein), derived
from the same body.json the PDF was typeset from, plus the PDF's own text layer (read with
pdf.js by pdf-text.mjs) to find where Typst actually hyphenated lines and which paragraphs
cross page breaks. Writes bench/pdf/truth/<id>.json. Run after build-corpus.sh:

  python3 -I bench/pdf/make-truth-typst.py [alice|dickinson|hume|frankenstein ...]
"""
import json, os, re, subprocess, sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
CACHE = os.path.join(ROOT, "bench/.cache/pdf")
_TEXT = {}
SHY = "­"

def plain(segs):
    return "".join(s.get("t", s.get("i", "")) for s in segs if "fn" not in s)

def words(s):
    return s.split()

def sample(text, n=12):
    w = words(text)
    return {"start": " ".join(w[:n]), "end": " ".join(w[-n:]), "words": len(w)}

def pdf_text(pdf):
    if pdf not in _TEXT:
        out = subprocess.run(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "pdf-text.mjs"), pdf],
                             capture_output=True, check=True).stdout.decode("utf-8")
        _TEXT[pdf] = json.loads(out)
    return _TEXT[pdf]

def pdf_pages(pdf):
    return pdf_text(pdf)["pages"]

def norm(s):
    return re.sub(r"\s+", " ", s).strip()

def find_page(pages_flat, needle):
    """Page index (0-based) where `needle` (a run of words) starts, searching joined page text."""
    for i, t in enumerate(pages_flat):
        if needle in t:
            return i
    return None

def hyphen_samples(pages, paras, limit):
    """Lines ending with a soft hyphen: the broken word, its joined form, and the paragraph."""
    full = " ".join(paras)
    found = []
    for pi, lines in enumerate(pages):
        lines = [l for l in lines if l.strip()]
        for li, l in enumerate(lines[:-1]):
            if l.endswith(SHY) or l.endswith("-"):
                head = l.rstrip(SHY + "-").split()[-1]
                tail = lines[li + 1].split()[0]
                core_h = re.sub(r"^[^\w’']+", "", head)
                core_t = re.sub(r"[^\w’']+$", "", tail)
                joined, kept = core_h + core_t, core_h + "-" + core_t
                if re.search(r"(?<!\w)" + re.escape(kept) + r"(?!\w)", full):
                    form, kind = kept, "keep"
                elif re.search(r"(?<!\w)" + re.escape(joined) + r"(?!\w)", full):
                    form, kind = joined, "join"
                else:
                    continue  # e.g. inside a footnote or heading; skip rather than guess
                found.append({"page": pi + 1, "lineEnd": l.split()[-1], "nextLineStart": tail,
                              "correct": form, "kind": kind,
                              "hyphenChar": "U+00AD" if l.endswith(SHY) else "U+002D"})
    if len(found) <= limit:
        return found
    step = len(found) / limit
    return [found[int(k * step)] for k in range(limit)]

def para_samples(blocks, pages, limit, extra_filter=None):
    """Evenly spaced long paragraphs, plus every paragraph that crosses a page break."""
    flat = [norm(" ".join(l.replace(SHY, "") for l in p)) for p in pages]
    paras = [(k, plain(b["segs"])) for k, b in enumerate(blocks) if b["type"] == "p"]
    long = [(k, t) for k, t in paras if len(words(t)) >= 30]
    crossing = []
    for k, t in long:
        w = words(t)
        a = find_page(flat, " ".join(w[:6]))
        z = find_page(flat, " ".join(w[-6:]))
        if a is not None and z is not None and z > a:
            crossing.append((k, t, a + 1, z + 1))
    out = []
    picked = set()
    step = max(1, len(long) // (limit - 3))
    for k, t in long[::step][: limit - 3]:
        out.append({**sample(t), "why": "spread"}); picked.add(k)
    for k, t, a, z in crossing:
        if len(out) >= limit:
            break
        if k in picked:
            continue
        out.append({**sample(t), "why": f"crosses page break {a}->{z}"}); picked.add(k)
    return out

def verse_samples(blocks, limit):
    out = []
    for b in blocks:
        if b["type"] == "verse":
            for st in b["stanzas"]:
                lines = [plain(l["segs"]) for l in st]
                if len(lines) >= 2:
                    v = {"lines": lines}
                    if any(l.get("indent") for l in st):
                        v["indent"] = [l.get("indent", 0) for l in st]  # extra indent steps per line
                    out.append(v)
    if len(out) <= limit:
        return out
    step = len(out) / limit
    return [out[int(k * step)] for k in range(limit)]

def outline_pages(pdf):
    return [(p, t) for p, t in pdf_text(pdf)["outline"]]

def book_alice():
    data = json.load(open(os.path.join(CACHE, "build", "alice", "body.json")))
    pdf = os.path.join(CACHE, "corpus", "alice.pdf")
    pages = pdf_pages(pdf)
    blocks = data["blocks"]
    paras = [plain(b["segs"]) for b in blocks if b["type"] in ("p", "quote")]
    chapters = [{"title": b["text"], "level": 1, "label": f"Chapter {b['num']}"} for b in blocks if b["type"] == "h1"]
    drop = [sample(plain(blocks[k + 1]["segs"]), 8) for k, b in enumerate(blocks) if b["type"] == "h1"]
    return {
        "chapters": chapters,
        "frontMatter": ["cover", "half title", "blank page", "title page", "imprint", "contents"],
        "runningHeads": {
            "present": True,
            "texts": [data["title"]] + [c["title"] for c in chapters],
            "rule": "even pages: page number (left) + book title; odd pages: chapter title + page number (right); none on chapter-opening pages",
        },
        "pageNumbers": {"style": "roman front matter (i-vi, footer centre), arabic main matter from 1 (in the running head)",
                        "pageLabels": True},
        "footnotes": {"count": 0},
        "dropCaps": {"count": len(drop), "note": "the first letter is a separate large glyph; the first word must be rejoined (e.g. 'Alice', not 'A lice'); the opening paragraph is split into a 3-line block beside the cap plus a full-width remainder that must be rejoined into one paragraph",
                     "firstParagraphs": drop},
        "paragraphs": para_samples(blocks, pages, 10),
        "hyphens": hyphen_samples(pages, paras, 10),
        "verse": verse_samples(blocks, 8),
        "sceneBreaks": sum(1 for b in blocks if b["type"] == "break"),
        "bookmarks": [{"page": p, "title": t} for p, t in outline_pages(pdf)],
        "printedContents": True,
        "cover": True,
        "giveUp": False,
    }

def book_dickinson():
    data = json.load(open(os.path.join(CACHE, "build", "dickinson", "body.json")))
    pdf = os.path.join(CACHE, "corpus", "dickinson.pdf")
    blocks = data["blocks"]
    chapters = []
    for b in blocks:
        if b["type"] == "h1":
            chapters.append({"title": b["text"], "level": 1})
        elif b["type"] == "h2":
            chapters.append({"title": b["text"] or b["num"] + ".", "level": 2, "label": b["num"] + "."})
    return {
        "chapters": chapters,
        "chaptersNote": "Two books (level 1); each poem is a level-2 heading: its title, or its Roman number when it has none",
        "runningHeads": {"present": False, "texts": []},
        "pageNumbers": {"style": "arabic from 1 on every page (the title page is 1), footer centre",
                        "pageLabels": True},
        "footnotes": {"count": 0},
        "paragraphs": [],
        "notes": [plain(b["segs"]) for b in blocks if b["type"] == "note"],
        "hyphens": [],
        "verse": verse_samples(blocks, 10),
        "verseRule": "every source line stays a separate line; stanzas stay separate; no two verse lines may be joined into one paragraph line",
        "bookmarks": [],
        "printedContents": False,
        "cover": False,
        "giveUp": False,
    }

def book_hume():
    data = json.load(open(os.path.join(CACHE, "build", "hume", "body.json")))
    pdf = os.path.join(CACHE, "corpus", "hume.pdf")
    pages = pdf_pages(pdf)
    blocks = data["blocks"]
    paras = [plain(b["segs"]) for b in blocks if b["type"] == "p"]
    chapters = []
    for b in blocks:
        if b["type"] == "h1":
            chapters.append({"title": b["text"], "level": 1, "label": f"Section {b['num']}"})
        elif b["type"] == "h2":
            chapters.append({"title": b["text"], "level": 2})
    notes = []
    for b in blocks:
        for s in b.get("segs", []):
            if "fn" in s:
                text = " ".join(plain(p) for p in s["paras"])
                notes.append({"number": int(s["fn"]), "paragraphs": len(s["paras"]),
                              **sample(text, 8)})
    return {
        "chapters": chapters,
        "runningHeads": {"present": False, "texts": []},
        "pageNumbers": {"style": "title page unnumbered, then arabic from 1, footer centre", "pageLabels": True},
        "footnotes": {"count": len(notes), "markers": "superscript arabic numerals, continuous 1-8",
                      "note": "note 1 has three paragraphs and runs from one page onto the next", "notes": notes},
        "paragraphs": para_samples(blocks, pages, 10),
        "hyphens": hyphen_samples(pages, paras, 10),
        "verse": [],
        "bookmarks": [{"page": p, "title": t} for p, t in outline_pages(pdf)],
        "printedContents": False,
        "cover": False,
        "giveUp": False,
    }

def book_frankenstein():
    data = json.load(open(os.path.join(CACHE, "build", "frankenstein", "body.json")))
    pdf = os.path.join(CACHE, "corpus", "frankenstein-typst.pdf")
    pages = pdf_pages(pdf)
    blocks = data["blocks"]
    chapters = [{"title": b["text"], "level": 1 if b["type"] == "h1" else 2}
                for b in blocks if b["type"] in ("h1", "h2")]
    return {
        "chapters": chapters,
        "chaptersNote": "Letters 1-4 and Chapters 1-24; 'Walton, in continuation.' is a level-2 heading inside Chapter 24",
        "frontMatter": ["title page", "contents"],
        "runningHeads": {
            "present": True,
            "texts": ["Frankenstein"] + [c["title"] for c in chapters if c["level"] == 1],
            "rule": "'Frankenstein' left and the current Letter or Chapter right, on every page but the title, contents and opening pages",
        },
        "pageNumbers": {"style": "title and contents unnumbered, then arabic from 1, footer centre", "pageLabels": True},
        "footnotes": {"count": 0},
        "paragraphs": para_samples(blocks, pages, 10),
        "hyphens": [],
        "hyphensNote": "set ragged right without hyphenation: no line-end hyphens to rejoin",
        "verse": verse_samples(blocks, 8),
        "bookmarks": [{"page": p, "title": t} for p, t in outline_pages(pdf)],
        "printedContents": True,
        "cover": False,
        "giveUp": False,
    }

if __name__ == "__main__":
    meta = {b["id"]: b for b in json.load(open(os.path.join(ROOT, "bench/pdf/corpus.json")))["books"]}
    books = {"alice": book_alice, "dickinson": book_dickinson, "hume": book_hume,
             "frankenstein": book_frankenstein}
    built = [b for b in books if os.path.exists(os.path.join(CACHE, "build", b, "body.json"))]
    for book in sys.argv[1:] or built:
        t = books[book]()
        # The Typst Frankenstein is its own corpus document, beside the original edition.
        bid = "frankenstein-typst" if book == "frankenstein" else book
        out = {"id": bid, "title": meta[bid]["title"], "author": meta[bid]["author"],
               "method": "derived by make-truth-typst.py from body.json (the typesetting source) and the PDF text layer",
               "conventions": "page = 1-based physical PDF page index; text is exact (curly quotes, dashes as in the source); paragraph start/end are the first/last 12 words",
               **t}
        with open(os.path.join(ROOT, "bench/pdf/truth", f"{bid}.json"), "w") as f:
            json.dump(out, f, ensure_ascii=False, indent=1)
            f.write("\n")
        print(bid, len(t["chapters"]), "chapters,", len(t["paragraphs"]), "paragraphs,",
              len(t["hyphens"]), "hyphens,", len(t["verse"]), "verse,", t["footnotes"]["count"], "notes")
