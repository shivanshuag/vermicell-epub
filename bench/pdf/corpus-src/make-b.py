#!/usr/bin/env python3
"""Corpus (b): a two-column, footnote-heavy, hyphenated "journal reprint" of Pride and
Prejudice chapters I-VI, typeset as PostScript for Ghostscript (gs -sDEVICE=pdfwrite).

  python3 -I make-b.py pp.txt b.ps && gs -q -sDEVICE=pdfwrite -o b-two-column.pdf b.ps

Letter pages, two 10pt Times columns, line-end hyphenation, first-line indents with no
blank lines between paragraphs, a running header with the page number, and numbered
footnotes (8pt, below a rule) on most pages. Everything a reflow engine finds hard.
"""
import re, sys, unicodedata

W, H = 612, 792
ML, MR, MT, MB, GUT = 54, 54, 72, 60, 22
COLW = (W - ML - MR - GUT) / 2
SIZE, LEAD, FN_SIZE, FN_LEAD = 10.0, 12.2, 8.0, 9.6
TIMES = [250,333,408,500,500,833,778,180,333,333,500,564,250,333,250,278,500,500,500,500,500,500,500,500,500,500,
         278,278,564,564,564,444,921,722,667,667,722,611,556,722,722,333,389,722,611,889,722,722,556,722,667,556,
         611,722,722,944,722,722,611,333,278,333,469,500,333,444,500,444,500,444,333,500,500,278,278,500,278,778,
         500,500,500,500,333,389,278,500,500,722,500,500,444,480,200,480,541]
TR = {"‘": "'", "’": "'", "“": '"', "”": '"', "—": "--", "–": "-", "…": "...", " ": " ", "_": ""}
NOTES = [
    "The phrase was a commonplace of Regency conversation; compare the opening of Mansfield Park.",
    "Netherfield Park is fictional, though readers have tried to place it near Hertford.",
    "Four or five thousand a year: a very large income, roughly the top fraction of a percent.",
    "Assemblies were public balls held by subscription, usually in the rooms of an inn.",
    "Michaelmas, 29 September, was one of the quarter days on which rents and leases fell due.",
    "Sir William Lucas had been knighted on presenting an address to the King while mayor.",
    "The entail meant the estate passed to the nearest male heir, Mr Collins, not to the daughters.",
]

def asc(s):
    for k, v in TR.items(): s = s.replace(k, v)
    return unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()

def width(s, size): return sum(TIMES[ord(c) - 32] if 32 <= ord(c) <= 126 else 500 for c in s) * size / 1000

def ps(s): return s.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")

def hyphen_split(word, room, size):
    """Split a word to fit `room`, keeping >=3 letters each side. Returns (head-, tail) or None."""
    core = re.match(r"^[A-Za-z]+", word)
    if not core or len(core.group()) < 7: return None
    for i in range(len(core.group()) - 3, 2, -1):
        if width(word[:i] + "-", size) <= room and word[i - 1] in "aeiouy" and word[i] not in "aeiouy":
            return word[:i] + "-", word[i:]
    return None

def wrap(words, w, size, indent):
    lines, cur, first = [], "", True
    queue = list(words)
    while queue:
        wd = queue.pop(0)
        lim = w - (indent if first else 0)
        cand = (cur + " " + wd) if cur else wd
        if width(cand, size) <= lim:
            cur = cand; continue
        sp = hyphen_split(wd, lim - width(cur + " ", size), size) if cur else None
        if sp:
            lines.append((cur + " " + sp[0], first)); queue.insert(0, sp[1])
        else:
            lines.append((cur, first)); queue.insert(0, wd)
        cur, first = "", False
    if cur: lines.append((cur, first))
    return lines

def main(src, out):
    text = open(src, encoding="utf-8").read()
    start = text.index("Chapter I.\n", text.index("Heading to Chapter I.") + 30)
    end = text.index("CHAPTER VII.", start)
    body = asc(text[start:end])
    blocks = [re.sub(r"\s+", " ", b).strip() for b in re.split(r"\n\s*\n", body) if b.strip()]
    items, note_no = [], 0
    for i, b in enumerate(blocks):
        if re.fullmatch(r"(?i)chapter [IVX]+\.", b):
            items.append(("h", b.upper())); continue
        notes = []
        if i % 3 == 1 and note_no < 60:
            words = b.split(" ")
            pos = min(len(words) - 1, 6 + (i % 5))
            note_no += 1
            words[pos] = words[pos] + f"^{note_no}"
            b = " ".join(words); notes.append((note_no, NOTES[note_no % len(NOTES)]))
        items.append(("p", b, notes))

    o = ["%!PS-Adobe-3.0", "/F {/Times-Roman findfont exch scalefont setfont} def",
         "/B {/Times-Bold findfont exch scalefont setfont} def",
         "[ /Title (Pride and Prejudice: Chapters I-VI, an annotated reprint) /Author (Jane Austen) /DOCINFO pdfmark"]
    page, col, y, pending_notes = 1, 0, H - MT, []
    def fn_height(n): return (sum(len(wrap(t.split(), COLW, FN_SIZE, 0)) for _, t in n) * FN_LEAD + 10) if n else 0
    def flush_page():
        nonlocal page, col, y, pending_notes
        # footnotes across the bottom, two columns of notes
        yy = MB + 96 - 10
        if pending_notes:
            o.append(f"0.4 setlinewidth {ML} {yy + 4} moveto {ML + 120} {yy + 4} lineto stroke")
            yy -= FN_LEAD
            for n, t in pending_notes:
                for j, (ln, _) in enumerate(wrap(t.split(), W - ML - MR - 12, FN_SIZE, 0)):
                    if j == 0:
                        o.append(f"{FN_SIZE * 0.7} F {ML} {yy + 3} moveto ({n}) show")
                    o.append(f"{FN_SIZE} F {ML + 10} {yy} moveto ({ps(ln)}) show"); yy -= FN_LEAD
        o.append(f"8 F {ML} {H - 40} moveto (PRIDE AND PREJUDICE -- AN ANNOTATED READING) show")
        o.append(f"8 F {W - MR - width(str(page), 8)} {H - 40} moveto ({page}) show")
        o.append("showpage"); page += 1; col, y, pending_notes = 0, H - MT, []
    def bottom(): return MB + 96  # fixed footnote band, so earlier columns never collide
    def advance(h):
        nonlocal col, y
        if y - h < bottom():
            if col == 0: col, y = 1, H - MT
            else: flush_page()
    def colx(): return ML + col * (COLW + GUT)
    for it in items:
        if it[0] == "h":
            advance(LEAD * 3); y -= LEAD * 1.2
            o.append(f"11 B {colx() + (COLW - width(it[1], 11)) / 2} {y} moveto ({it[1]}) show"); y -= LEAD * 1.3
            continue
        _, b, notes = it
        if notes and len(pending_notes) < 8: pending_notes.extend(notes)
        elif notes: b = re.sub(r"\^\d+", "", b)
        for ln, first in wrap(b.split(), COLW, SIZE, 12):
            advance(LEAD); y -= LEAD
            x = colx() + (12 if first else 0)
            # superscript note markers ^N
            parts = re.split(r"(\^\d+)", ln)
            o.append(f"{x} {y} moveto")
            for p in parts:
                if p.startswith("^"):
                    o.append(f"0 3.5 rmoveto {SIZE * 0.65} F ({p[1:]}) show 0 -3.5 rmoveto")
                elif p:
                    o.append(f"{SIZE} F ({ps(p)}) show")
    flush_page()
    open(out, "w").write("\n".join(o) + "\n%%EOF\n")

main(sys.argv[1], sys.argv[2])
