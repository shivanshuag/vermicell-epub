#!/usr/bin/env python3
"""Turn a Project Gutenberg plain-text book into body.json, the structured content the
Typst templates in this directory typeset. Text is kept exactly as the source has it
(apart from the transforms below), so truth can be derived from the same JSON.

  python3 -I gen-body.py <alice|dickinson|hume|frankenstein> <pg.txt> <out/body.json>

Transforms: _italic_ -> italic segments; " -- " (Dickinson) -> " — "; [n] footnote
references (Hume) -> footnote segments. Block kinds: h1, h2, p (segs), quote (segs),
verse (stanzas -> lines, each line {indent, segs}), break (scene break).
"""
import json, re, sys

def segs(text):
    """'a _b_ c' -> [{"t":"a "},{"i":"b"},{"t":" c"}]. Footnote refs are handled by the caller."""
    out = []
    for i, part in enumerate(re.split(r"_", text)):
        if part:
            out.append({"i": part} if i % 2 else {"t": part})
    return out

SMALL = {"a", "an", "and", "as", "at", "but", "by", "for", "in", "of", "on", "or", "the", "to", "with", "et"}

def titlecase(s):
    words = s.lower().split()
    return " ".join(w if (k and w in SMALL) else w[:1].upper() + w[1:] for k, w in enumerate(words))

def blocks_of(lines):
    """Split into blank-line separated blocks, each a list of raw lines."""
    blocks, cur = [], []
    for ln in lines:
        if ln.strip():
            cur.append(ln.rstrip())
        elif cur:
            blocks.append(cur); cur = []
    if cur: blocks.append(cur)
    return blocks

def join(lines):
    return re.sub(r"\s+", " ", " ".join(l.strip() for l in lines)).strip()

def alice(src):
    lines = src.split("\n")
    start = next(i for i, l in enumerate(lines) if l == "CHAPTER I.")
    end = next(i for i, l in enumerate(lines) if l.startswith("*** END OF"))
    out, verse = [], None
    bl = blocks_of(lines[start:end])
    i = 0
    while i < len(bl):
        b = bl[i]
        if len(b) == 2 and re.fullmatch(r"CHAPTER [IVXL]+\.", b[0]):
            out.append({"type": "h1", "num": b[0].split()[1].rstrip("."), "text": b[1].strip()})
            verse = None
            i += 1
            continue
        if b[0].startswith("[later editions"):  # PG editorial insertions
            i += 1
            continue
        if all(re.fullmatch(r"[ *]+", l) for l in b):
            if not (out and out[-1]["type"] == "break"):
                out.append({"type": "break"})
            verse = None
            i += 1
            continue
        indents = [len(l) - len(l.lstrip()) for l in b]
        short = max(len(l.strip()) for l in b) < 60
        mixed = len(set(indents)) > 1
        # Wrapped prose continues in lower case; verse lines start with a capital or quote.
        if sum(l.strip()[0].islower() for l in b[1:]) * 3 > len(b):
            short = mixed = False
        if len(b) >= 2 and (short or (mixed and not all(x > 0 for x in indents))):
            stanza = [{"indent": 1 if ind >= 8 else (1 if ind > min(indents) else 0),
                       "segs": segs(l.strip())} for l, ind in zip(b, indents)]
            if verse is None:
                verse = {"type": "verse", "stanzas": []}
                out.append(verse)
            verse["stanzas"].append(stanza)
            i += 1
            continue
        verse = None
        if all(x > 0 for x in indents):
            out.append({"type": "quote", "segs": segs(join(b))})
        else:
            out.append({"type": "p", "segs": segs(join(b))})
        i += 1
    # Drop cap on the first paragraph of every chapter.
    for j, blk in enumerate(out):
        if blk["type"] == "h1" and j + 1 < len(out) and out[j + 1]["type"] == "p":
            out[j + 1]["dropcap"] = True
    return {"title": "Alice’s Adventures in Wonderland", "author": "Lewis Carroll", "blocks": out}

def dickinson(src):
    lines = src.split("\n")
    start = lines.index("I. LIFE.")
    end = lines.index("III. NATURE.")
    out = []
    bl = []
    for b in blocks_of(lines[start:end]):
        # The source glues "XII." to the end of the previous poem.
        if len(b) > 1 and re.fullmatch(r"[IVXL]+\.", b[-1]):
            bl += [b[:-1], b[-1:]]
        else:
            bl.append(b)
    i = 0
    poem = None
    dash = lambda s: s.replace(" -- ", " — ").replace("--", "—")
    while i < len(bl):
        b = bl[i]
        if len(b) == 1 and re.fullmatch(r"[IVX]+\. [A-Z ]+\.", b[0]):
            out.append({"type": "h1", "text": b[0].split(". ", 1)[1].rstrip(".").title()})
            poem = None
            i += 1
            continue
        if len(b) == 1 and re.fullmatch(r"[IVXL]+\.", b[0]):
            num = b[0].rstrip(".")
            title = None
            if i + 1 < len(bl) and len(bl[i + 1]) == 1 and re.fullmatch(r"[A-Z][A-Z ,.'!?-]+\.?", bl[i + 1][0]) \
                    and not re.fullmatch(r"[IVXL]+\.", bl[i + 1][0]):
                title = titlecase(bl[i + 1][0].rstrip("."))
                i += 1
            out.append({"type": "h2", "num": num, "text": title})
            poem = {"type": "verse", "stanzas": []}
            out.append(poem)
            i += 1
            continue
        if b[0].startswith("[") and b[-1].endswith("]"):
            out.insert(len(out) - 1, {"type": "note", "segs": segs(dash(join(b)))})
            i += 1
            continue
        stanza = [{"indent": 1 if l.startswith(" ") else 0, "segs": segs(dash(l.strip()))} for l in b]
        poem["stanzas"].append(stanza)
        i += 1
    return {"title": "Poems: Life and Love", "author": "Emily Dickinson", "blocks": out}

def hume(src):
    src = src.replace("\r", "")
    lines = src.split("\n")
    start = lines.index("SECTION I.")
    end = lines.index("SECTION VI.")
    out, notes = [], {}
    bl = blocks_of(lines[start:end])
    # First pass: collect footnote bodies (indented blocks starting with [n], continued
    # by following indented blocks).
    body, cur = [], None
    for b in bl:
        if b[0].startswith("    "):
            m = re.match(r"\s*\[(\d+)\]\s*(.*)", b[0])
            if m:
                cur = m.group(1)
                notes[cur] = [segs(join([m.group(2)] + b[1:]))]
            else:
                notes[cur].append(segs(join(b)))
            continue
        cur = None
        body.append(b)
    i = 0
    while i < len(body):
        b = body[i]
        if len(b) == 1 and re.fullmatch(r"SECTION [IVX]+\.", b[0]):
            title = body[i + 1][0].rstrip(".")
            out.append({"type": "h1", "num": b[0].split()[1].rstrip("."), "text": title.capitalize()})
            i += 2
            continue
        if len(b) == 1 and re.fullmatch(r"PART [IVX]+\.", b[0]):
            out.append({"type": "h2", "text": "Part " + b[0].split()[1].rstrip(".")})
            i += 1
            continue
        text = join(b)
        s = []
        for k, part in enumerate(re.split(r"\[(\d+)\]", text)):
            if k % 2:
                s.append({"fn": part, "paras": notes[part]})
            elif part:
                s.extend(segs(part))
        out.append({"type": "p", "segs": s})
        i += 1
    return {"title": "An Enquiry Concerning Human Understanding: Sections I–V",
            "author": "David Hume", "blocks": out}

def frankenstein(src):
    """Letters 1-4 and Chapters 1-24 of PG #84 (files/84/84-0.txt). Extra block kinds: addr
    (a letter's address or date line), sig (a signature), attr (a verse attribution)."""
    src = src.replace("\r", "")
    lines = src.split("\n")
    start = lines.index("Letter 1")
    end = next(i for i, l in enumerate(lines) if l.startswith("*** END OF"))
    out, verse, opening = [], None, 0
    for b in blocks_of(lines[start:end]):
        if len(b) == 1 and re.fullmatch(r"(Letter|Chapter) \d+", b[0]):
            out.append({"type": "h1", "text": b[0]})
            verse, opening = None, 3
            continue
        if len(b) == 1 and re.fullmatch(r"Walton, _in continuation\._", b[0]):
            out.append({"type": "h2", "text": "Walton, in continuation."})
            verse, opening = None, 2
            continue
        indents = [len(l) - len(l.lstrip()) for l in b]
        if all(x > 0 for x in indents):
            text = join(b)
            if text.startswith("[") and text.endswith("]"):
                out.append({"type": "attr", "segs": segs(text)})
                verse = None
            elif len(b) == 1:
                out.append({"type": "sig", "segs": segs(text)})
                verse = None
            else:
                low = min(indents)
                stanza = [{"indent": 1 if ind - low >= 2 else 0, "segs": segs(l.strip())}
                          for l, ind in zip(b, indents)]
                if verse is None:
                    verse = {"type": "verse", "stanzas": []}
                    out.append(verse)
                verse["stanzas"].append(stanza)
            continue
        verse = None
        # A closing ("Your affectionate brother,") with the signature indented below it.
        if len(b) > 1 and indents[-1] > 0 and not any(indents[:-1]):
            out.append({"type": "p", "segs": segs(join(b[:-1]))})
            out.append({"type": "sig", "segs": segs(b[-1].strip())})
            continue
        text = join(b)
        # A letter's address and date: short single lines right after its heading.
        if opening and len(b) == 1 and len(text) < 60 and (text.startswith("_") or "17—" in text):
            out.append({"type": "addr", "segs": segs(text)})
            continue
        opening = 0
        out.append({"type": "p", "segs": segs(text)})
    return {"title": "Frankenstein; or, The Modern Prometheus",
            "author": "Mary Wollstonecraft Shelley", "blocks": out}

if __name__ == "__main__":
    book, path, dest = sys.argv[1:4]
    raw = open(path, "rb").read()
    try:
        src = raw.decode("utf-8")
    except UnicodeDecodeError:
        src = raw.decode("latin-1")
    src = src.lstrip("﻿")
    data = {"alice": alice, "dickinson": dickinson, "hume": hume,
            "frankenstein": frankenstein}[book](src)
    with open(dest, "w") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
