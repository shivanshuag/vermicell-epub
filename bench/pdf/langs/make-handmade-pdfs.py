#!/usr/bin/env python3
"""Two PDFs written object by object (no PDF library), each reproducing a real-world encoding that
text extractors get wrong:

  zh-gb1-cmap  Simplified Chinese set in the non-embedded Adobe standard font STSong-Light with the
               predefined CMap UniGB-UCS2-H (Adobe-GB1) and no ToUnicode map, which is what
               ReportLab, iText and old Acrobat/Word-to-PDF tools write for "Asian font packs".
               Unicode is only recoverable through the Adobe-GB1 CMaps (pdf.js: cMapUrl).

  hi-legacy    Hindi set in a "Kruti Dev 010"-style legacy font: every glyph has an ASCII/Latin-1
               code, the text in the content stream is Kruti-Dev typing ("cM+s ?kj dh csVh"), the
               ToUnicode map honestly maps glyphs to those ASCII letters, and the i-matra comes
               before its consonant (visual order). It looks like Hindi and extracts as Latin
               gibberish. The glyphs are Noto Serif Devanagari's (OFL, embedded unmodified as a
               CIDFontType2 with a CIDToGIDMap; the PDF font is named "KrutiDev010Synthetic").

Text comes from body.json made by gen-texts.py (the same public-domain stories as zh-typeset and
hi-typeset). A5 pages, a title page, a running head and a page number on every other page.

  python3 -I bench/pdf/langs/make-handmade-pdfs.py <build-dir> <fonts-dir> <out-dir>
"""
import json, os, re, struct, sys, zlib

PAGE_W, PAGE_H = 419.53, 595.28  # A5
MARGIN_X, TOP, BOTTOM = 51, 62, 62


class Pdf:
    def __init__(self):
        self.objs = []

    def add(self, body):
        self.objs.append(body)
        return len(self.objs)

    def reserve(self):
        self.objs.append(None)
        return len(self.objs)

    def set(self, n, body):
        self.objs[n - 1] = body

    def stream(self, data, extra="", compress=True):
        if compress:
            data = zlib.compress(data, 9)
            extra += " /Filter /FlateDecode"
        return self.add(b"<< /Length %d%s >>\nstream\n" % (len(data), extra.encode()) + data + b"\nendstream")

    def write(self, path, root, info):
        out = bytearray(b"%PDF-1.6\n%\xe2\xe3\xcf\xd3\n")
        offs = []
        for i, o in enumerate(self.objs):
            offs.append(len(out))
            body = o if isinstance(o, bytes) else o.encode("latin-1")
            out += b"%d 0 obj\n" % (i + 1) + body + b"\nendobj\n"
        x = len(out)
        out += b"xref\n0 %d\n0000000000 65535 f \n" % (len(self.objs) + 1)
        for o in offs:
            out += b"%010d 00000 n \n" % o
        out += b"trailer\n<< /Size %d /Root %d 0 R /Info %d 0 R >>\nstartxref\n%d\n%%%%EOF\n" % (
            len(self.objs) + 1, root, info, x)
        with open(path, "wb") as f:
            f.write(out)


def pdf_text_string(s):
    """A PDF text string (UTF-16BE with BOM) for /Info and outlines."""
    return "<FEFF" + s.encode("utf-16-be").hex().upper() + ">"


# ---------------------------------------------------------------------------------------------
# Layout: blocks -> pages of lines. A line is a list of (code-hex, advance) "glyphs"; the font
# module turns text into those.

def layout(blocks, shape, size, lead, head_size, title, author, number):
    """Returns pages: list of list of drawing ops (x, y, size, glyphs). shape(text) -> [(hex, adv1000)]."""
    width = PAGE_W - 2 * MARGIN_X
    pages = []

    def new_page():
        pages.append([])
        return PAGE_H - TOP

    def wrap(glyphs, sz, indent):
        lines, cur, w, first = [], [], indent, True
        words = []  # break opportunities: after spaces, or anywhere for CJK
        for g in glyphs:
            cur.append(g)
            w += g[1] * sz / 1000
            if w > width:
                # break at the last break opportunity
                k = max((i for i, h in enumerate(cur[:-1]) if h[2]), default=len(cur) - 2)
                lines.append((cur[: k + 1], indent if first else 0))
                first = False
                cur = cur[k + 1:]
                while cur and cur[0][3]:  # drop leading spaces
                    cur = cur[1:]
                w = sum(h[1] for h in cur) * sz / 1000
        if cur:
            lines.append((cur, indent if first else 0))
        return lines

    # title page
    y = new_page()
    pages[-1].append((None, "title", title, author))
    y = new_page()
    opening = True
    for b in blocks:
        if b["type"] == "h1":
            if not opening:
                y = new_page()
            y -= 60
            if b.get("num"):
                g = shape(b["num"])
                wd = sum(h[1] for h in g) * head_size * 0.7 / 1000
                pages[-1].append(((PAGE_W - wd) / 2, y, head_size * 0.7, g))
                y -= head_size * 1.6
            g = shape(b["text"])
            wd = sum(h[1] for h in g) * head_size / 1000
            pages[-1].append(((PAGE_W - wd) / 2, y, head_size, g))
            pages[-1].append(("opening",))
            y -= head_size * 2.5
            opening = False
            continue
        if b["type"] == "h2":
            g = shape(b["text"])
            if y - lead * 3 < BOTTOM:
                y = new_page()
            y -= lead * 0.6
            wd = sum(h[1] for h in g) * size / 1000
            pages[-1].append(((PAGE_W - wd) / 2, y, size, g))
            y -= lead * 1.6
            continue
        text = "".join(s.get("t", "") for s in b["segs"])
        for glyphs, ind in wrap(shape(text), size, 2 * size):
            if y < BOTTOM:
                y = new_page()
            pages[-1].append((MARGIN_X + ind, y, size, glyphs))
            y -= lead
    return pages


def write_book(path, pages, font_res, shape, size, title, author, lang, number):
    pdf = Pdf()
    font = font_res(pdf)
    pages_id = pdf.reserve()
    kids = []
    for n, ops in enumerate(pages, start=1):
        c = []
        opening = any(o[0] == "opening" for o in ops)
        for o in ops:
            if o[0] == "opening":
                continue
            if o[0] is None:  # title page
                for txt, sz, yy in ((o[2], 24, PAGE_H * 0.62), (o[3], 14, PAGE_H * 0.52)):
                    g = shape(txt)
                    wd = sum(h[1] for h in g) * sz / 1000
                    c.append(text_op((PAGE_W - wd) / 2, yy, sz, g))
                continue
            x, y, sz, g = o
            c.append(text_op(x, y, sz, g))
        if n > 1:
            g = shape(number(n))
            wd = sum(h[1] for h in g) * 9 / 1000
            c.append(text_op((PAGE_W - wd) / 2, 36, 9, g))
            if not opening:
                g = shape(title)
                wd = sum(h[1] for h in g) * 8 / 1000
                c.append(text_op((PAGE_W - wd) / 2, PAGE_H - 38, 8, g))
                c.append("0.4 w %.2f %.2f m %.2f %.2f l S" % (MARGIN_X, PAGE_H - 44, PAGE_W - MARGIN_X, PAGE_H - 44))
        cs = pdf.stream("\n".join(c).encode("latin-1"))
        kids.append(pdf.add("<< /Type /Page /Parent %d 0 R /MediaBox [0 0 %.2f %.2f] /Contents %d 0 R "
                            "/Resources << /Font << /F1 %d 0 R >> >> >>" % (pages_id, PAGE_W, PAGE_H, cs, font)))
    pdf.set(pages_id, "<< /Type /Pages /Kids [%s] /Count %d >>" % (" ".join("%d 0 R" % k for k in kids), len(kids)))
    root = pdf.add("<< /Type /Catalog /Pages %d 0 R /Lang (%s) >>" % (pages_id, lang))
    info = pdf.add("<< /Title %s /Author %s /Producer (make-handmade-pdfs.py) >>" % (
        pdf_text_string(title), pdf_text_string(author)))
    pdf.write(path, root, info)
    return len(kids)


def text_op(x, y, sz, glyphs):
    return "BT /F1 %.2f Tf %.2f %.2f Td <%s> Tj ET" % (sz, x, y, "".join(g[0] for g in glyphs))


# ---------------------------------------------------------------------------------------------
# zh-gb1-cmap

def zh_shape(text):
    out = []
    for ch in text:
        cp = ord(ch)
        if cp > 0xFFFF:
            continue
        half = cp < 0x7F
        out.append(("%04X" % cp, 500 if half else 1000, True, ch == " "))
    return out


def zh_font(pdf):
    desc = pdf.add("<< /Type /FontDescriptor /FontName /STSong-Light /Flags 6 /FontBBox [-25 -254 1000 880] "
                   "/ItalicAngle 0 /Ascent 880 /Descent -120 /CapHeight 880 /StemV 93 >>")
    cid = pdf.add("<< /Type /Font /Subtype /CIDFontType0 /BaseFont /STSong-Light "
                  "/CIDSystemInfo << /Registry (Adobe) /Ordering (GB1) /Supplement 2 >> "
                  "/FontDescriptor %d 0 R /DW 1000 /W [1 95 500] >>" % desc)
    return pdf.add("<< /Type /Font /Subtype /Type0 /BaseFont /STSong-Light-UniGB-UCS2-H "
                   "/Encoding /UniGB-UCS2-H /DescendantFonts [%d 0 R] >>" % cid)


def make_zh(build, out):
    data = json.load(open(os.path.join(build, "zh-typeset", "body.json"), encoding="utf-8"))
    # The first two stories; the editorial footnotes are dropped (plain text only).
    blocks, h1 = [], 0
    for b in data["blocks"]:
        if b["type"] == "h1":
            h1 += 1
            if h1 > 2:
                break
        blocks.append(b)
    title = "呐喊（选）"
    pages = layout(blocks, zh_shape, 10.5, 18, 20, title, "鲁迅", None)
    fw = lambda n: "".join(chr(0xFF10 + int(d)) for d in str(n))  # full-width digits
    n = write_book(out, pages, zh_font, zh_shape, 10.5, title, "鲁迅", "zh-CN", fw)
    return n, blocks


# ---------------------------------------------------------------------------------------------
# hi-legacy: a Kruti-Dev-010-style encoding over Noto Serif Devanagari glyphs

def read_font(path):
    f = open(path, "rb").read()
    n = struct.unpack(">H", f[4:6])[0]
    t = {}
    for i in range(n):
        tag, _, off, ln = struct.unpack(">4sIII", f[12 + 16 * i: 28 + 16 * i])
        t[tag.decode()] = (off, ln)
    upem = struct.unpack(">H", f[t["head"][0] + 18: t["head"][0] + 20])[0]
    nhm = struct.unpack(">H", f[t["hhea"][0] + 34: t["hhea"][0] + 36])[0]
    ho = t["hmtx"][0]
    adv = [struct.unpack(">H", f[ho + 4 * i: ho + 4 * i + 2])[0] for i in range(nhm)]
    # post v2 glyph names
    off, ln = t["post"]
    ng = struct.unpack(">H", f[off + 32: off + 34])[0]
    idx = struct.unpack(">%dH" % ng, f[off + 34: off + 34 + 2 * ng])
    p, names = off + 34 + 2 * ng, []
    while p < off + ln:
        l = f[p]
        names.append(f[p + 1: p + 1 + l].decode())
        p += 1 + l
    gname = {(names[i - 258] if i >= 258 else "#%d" % i): g for g, i in enumerate(idx)}
    # cmap format 4 (3,1)
    co = t["cmap"][0]
    nt = struct.unpack(">H", f[co + 2: co + 4])[0]
    cmap = {}
    for i in range(nt):
        pid, eid, so = struct.unpack(">HHI", f[co + 4 + 8 * i: co + 12 + 8 * i])
        s = co + so
        if pid == 3 and eid == 1 and struct.unpack(">H", f[s: s + 2])[0] == 4:
            segx2 = struct.unpack(">H", f[s + 6: s + 8])[0]
            seg = segx2 // 2
            ends = struct.unpack(">%dH" % seg, f[s + 14: s + 14 + segx2])
            starts = struct.unpack(">%dH" % seg, f[s + 16 + segx2: s + 16 + 2 * segx2])
            deltas = struct.unpack(">%dh" % seg, f[s + 16 + 2 * segx2: s + 16 + 3 * segx2])
            ro = s + 16 + 3 * segx2
            ranges = struct.unpack(">%dH" % seg, f[ro: ro + segx2])
            for k in range(seg):
                for c in range(starts[k], ends[k] + 1):
                    if c == 0xFFFF:
                        continue
                    if ranges[k] == 0:
                        g = (c + deltas[k]) & 0xFFFF
                    else:
                        a = ro + 2 * k + ranges[k] + 2 * (c - starts[k])
                        g = struct.unpack(">H", f[a: a + 2])[0]
                        if g:
                            g = (g + deltas[k]) & 0xFFFF
                    if g:
                        cmap[c] = g
    return f, upem, adv, gname, cmap


def u(cp):
    return "uni%04X" % cp


# Kruti Dev 010 key -> glyph (a glyph name in Noto Serif Devanagari, or a character).
KD = {
    "d": "क", "x": "ग", "p": "च", "N": "छ", "t": "ज", ">": "झ", "¥": "ञ", "V": "ट", "B": "ठ", "M": "ड",
    "<": "ढ", "r": "त", "n": "द", "u": "न", "i": "प", "Q": "फ", "c": "ब", "e": "म", ";": "य", "j": "र",
    "y": "ल", "o": "व", "l": "स", "g": "ह", "³": "ङ",
    # stroke-less halves: full = half + "k"
    "[": "ख्", "?": "घ्", ".": "ण्", "F": "थ्", "/": "ध्", "H": "भ्", "'": "श्", '"': "ष्",
    # half forms
    "D": "क्", "X": "ग्", "P": "च्", "T": "ज्", "R": "त्", "U": "न्", "I": "प्", "C": "ब्", "E": "म्",
    "¸": "य्", "Y": "ल्", "O": "व्", "L": "स्", "¶": "फ्",
    # conjuncts
    "{": "क्ष्", "K": "ज्ञ", "=": "त्र", "J": "श्र",
    # vowels and signs
    "v": "अ", "b": "इ", "m": "उ", "Å": "ऊ", ",": "ए", "_": "ऋ",
    "k": "ा", "f": "ि", "h": "ी", "q": "ु", "w": "ू", "`": "ृ", "s": "े", "S": "ै", "a": "ं", "¡": "ँ",
    "%": "ः", "~": "्", "+": "़", "Z": "र्", "z": "्र", "A": "।",
    # punctuation (Kruti Dev moves these off their ASCII keys)
    "]": ",", "&": "-", "\\": "?", "!": "!", "^": "‘", "*": "’", "Þ": "“", "ß": "”", "(": "(", ")": ")",
    " ": " ", ":": ":",
}
for d in "0123456789":
    KD[d] = d
FULL = {v: k for k, v in KD.items() if len(v) == 1 and "क" <= v <= "ह"}
STROKELESS = {"ख": "[", "घ": "?", "ण": ".", "थ": "F", "ध": "/", "भ": "H", "श": "'", "ष": '"'}
HALF = {v[0]: k for k, v in KD.items() if len(v) == 2 and v[1] == "्" and v[0] not in STROKELESS}
HALF.update(STROKELESS)
MATRA = {"ा": "k", "ी": "h", "ु": "q", "ू": "w", "ृ": "`", "े": "s", "ै": "S", "ो": "ks", "ौ": "kS",
         "ॉ": "kW"}
VOWEL = {"अ": "v", "आ": "vk", "इ": "b", "ई": "bZ", "उ": "m", "ऊ": "Å", "ए": ",", "ऐ": ",s", "ओ": "vks",
         "औ": "vkS", "ऋ": "_", "ऑ": "vkW"}
MODS = {"ं": "a", "ँ": "¡", "ः": "%"}
PUNCT = {"।": "A", "॥": "AA", ",": "]", "-": "&", "—": "&&", "?": "\\", "!": "!", "‘": "^", "’": "*",
         "“": "Þ", "”": "ß", "(": "(", ")": ")", " ": " ", ":": ":", "'": "*", '"': "ß", ";": ":",
         ".": "A"}
DEV_DIGITS = "०१२३४५६७८९"


def is_cons(ch):
    return "क" <= ch <= "ह" or "क़" <= ch <= "य़"


NUKTA_BASE = {"क़": "क", "ख़": "ख", "ग़": "ग", "ज़": "ज", "ड़": "ड", "ढ़": "ढ", "फ़": "फ", "य़": "य"}


def kruti(text):
    """Unicode Hindi -> Kruti-Dev-style ASCII (visual order), best effort."""
    s = "".join(NUKTA_BASE.get(c, c) + ("़" if c in NUKTA_BASE else "") for c in text)
    out, i, n = [], 0, len(s)
    unmapped = 0
    while i < n:
        ch = s[i]
        if is_cons(ch):
            cs = []  # consonants of the cluster, each (char, nukta)
            reph = False
            if ch == "र" and i + 2 < n and s[i + 1] == "्" and is_cons(s[i + 2]):
                reph, i = True, i + 2
            while True:
                c = s[i]
                i += 1
                nk = i < n and s[i] == "़"
                if nk:
                    i += 1
                cs.append((c, nk))
                if i + 1 < n and s[i] == "्" and is_cons(s[i + 1]):
                    i += 1
                    continue
                break
            halant = i < n and s[i] == "्"
            if halant:
                i += 1
            m = s[i] if i < n and s[i] in MATRA or (i < n and s[i] == "ि") else ""
            if m:
                i += 1
            mods = ""
            while i < n and s[i] in MODS:
                mods += MODS[s[i]]
                i += 1
            body = ""
            k = 0
            while k < len(cs):
                c, nk = cs[k]
                last = k == len(cs) - 1
                nxt = cs[k + 1][0] if not last else None
                if c == "क" and nxt == "ष":
                    body += "{" + ("k" if k + 1 == len(cs) - 1 else "")
                    k += 2
                    continue
                if c == "ज" and nxt == "ञ" and k + 1 == len(cs) - 1:
                    body += "K"
                    k += 2
                    continue
                if c == "त" and nxt == "र" and k + 1 == len(cs) - 1:
                    body += "="
                    k += 2
                    continue
                if c == "श" and nxt == "र" and k + 1 == len(cs) - 1:
                    body += "J"
                    k += 2
                    continue
                if nxt == "र" and k + 1 == len(cs) - 1 and c in FULL:
                    body += FULL[c] + ("+" if nk else "") + "z"
                    k += 2
                    continue
                if last:
                    body += (STROKELESS[c] + "k") if c in STROKELESS else FULL.get(c, "")
                    body += "+" if nk else ""
                    if halant:
                        body += "~"
                else:
                    if c in HALF:
                        body += HALF[c]
                    else:
                        body += FULL.get(c, "") + ("+" if nk else "") + "~"
                k += 1
            out.append(("f" if m == "ि" else "") + body + (MATRA.get(m, "")) + ("Z" if reph else "") + mods)
            continue
        if ch in VOWEL:
            i += 1
            mods = ""
            while i < n and s[i] in MODS:
                mods += MODS[s[i]]
                i += 1
            out.append(VOWEL[ch] + mods)
            continue
        if ch in DEV_DIGITS:
            out.append(str(DEV_DIGITS.index(ch)))
            i += 1
            continue
        if ch in PUNCT:
            out.append(PUNCT[ch])
            i += 1
            continue
        if ch.isdigit():
            out.append(ch)
        else:
            unmapped += 1
        i += 1
    return "".join(out)


class KrutiFont:
    def __init__(self, path):
        self.path = path
        self.data, self.upem, self.adv, self.gname, self.cmap = read_font(path)
        self.gid = {}
        for key, val in KD.items():
            names = []
            if len(val) == 1:
                names = [u(ord(val))]
            else:
                names = ["uni" + "".join("%04X" % ord(c) for c in val)]
                if val == "्र":
                    names = ["uni094D0930"]
                if val == "र्":
                    names = ["uni0930094D"]
            g = None
            for nm in names:
                g = self.gname.get(nm)
                if g is None and len(val) == 1:
                    g = self.cmap.get(ord(val))
            if g is None:
                raise SystemExit("no glyph for %r %r" % (key, val))
            self.gid[ord(key)] = g

    def w(self, code):
        g = self.gid.get(code, 0)
        a = self.adv[min(g, len(self.adv) - 1)]
        return round(a * 1000 / self.upem)

    def shape(self, text):
        out = []
        for ch in kruti(text):
            c = ord(ch)
            if c not in self.gid:
                continue
            out.append(("%04X" % c, self.w(c), ch == " ", ch == " "))
        return out

    def resource(self, pdf):
        ff = pdf.stream(self.data, " /Length1 %d" % len(self.data))
        desc = pdf.add("<< /Type /FontDescriptor /FontName /ABCDEF+KrutiDev010Synthetic /Flags 4 "
                       "/FontBBox [-500 -400 1500 1100] /ItalicAngle 0 /Ascent 1100 /Descent -400 "
                       "/CapHeight 700 /StemV 80 /FontFile2 %d 0 R >>" % ff)
        m = bytearray(2 * 256)
        for c, g in self.gid.items():
            struct.pack_into(">H", m, 2 * c, g)
        c2g = pdf.stream(bytes(m))
        codes = sorted(self.gid)
        w = " ".join("%d [%d]" % (c, self.w(c)) for c in codes)
        cid = pdf.add("<< /Type /Font /Subtype /CIDFontType2 /BaseFont /ABCDEF+KrutiDev010Synthetic "
                      "/CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> "
                      "/FontDescriptor %d 0 R /CIDToGIDMap %d 0 R /DW 500 /W [%s] >>" % (desc, c2g, w))
        tu = ["/CIDInit /ProcSet findresource begin 12 dict begin begincmap",
              "/CIDSystemInfo << /Registry (Adobe) /Ordering (UCS) /Supplement 0 >> def",
              "/CMapName /Adobe-Identity-UCS def /CMapType 2 def",
              "1 begincodespacerange <0000> <FFFF> endcodespacerange",
              "%d beginbfchar" % len(codes)]
        tu += ["<%04X> <%04X>" % (c, c) for c in codes]
        tu += ["endbfchar", "endcmap CMapName currentdict /CMap defineresource pop end end"]
        tus = pdf.stream("\n".join(tu).encode())
        return pdf.add("<< /Type /Font /Subtype /Type0 /BaseFont /ABCDEF+KrutiDev010Synthetic "
                       "/Encoding /Identity-H /DescendantFonts [%d 0 R] /ToUnicode %d 0 R >>" % (cid, tus))


def make_hi(build, fonts, out):
    data = json.load(open(os.path.join(build, "hi-typeset", "body.json"), encoding="utf-8"))
    blocks, h1 = [], 0
    for b in data["blocks"]:
        if b["type"] == "h1":
            h1 += 1
            if h1 > 2:
                break
        blocks.append(b)
    kf = KrutiFont(os.path.join(fonts, "NotoSerifDevanagari-Regular.ttf"))
    title = "प्रेमचंद की कहानियाँ"
    pages = layout(blocks, kf.shape, 13, 20, 22, title, "प्रेमचंद", None)
    return write_book(out, pages, kf.resource, kf.shape, 13, title, "प्रेमचंद", "hi", lambda n: str(n)), blocks, kf


if __name__ == "__main__":
    bdir, fonts, outdir = sys.argv[1:4]
    n, zb = make_zh(bdir, os.path.join(outdir, "zh-gb1-cmap.pdf"))
    os.makedirs(os.path.join(bdir, "zh-gb1-cmap"), exist_ok=True)
    json.dump({"title": "呐喊（选）", "author": "鲁迅", "lang": "zh", "blocks": zb},
              open(os.path.join(bdir, "zh-gb1-cmap", "body.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print("zh-gb1-cmap", n, "pages")
    n, hb, kf = make_hi(bdir, fonts, os.path.join(outdir, "hi-legacy.pdf"))
    os.makedirs(os.path.join(bdir, "hi-legacy"), exist_ok=True)
    json.dump({"title": "प्रेमचंद की कहानियाँ", "author": "प्रेमचंद", "lang": "hi", "blocks": hb,
               "kruti": [kruti("".join(s.get("t", "") for s in b["segs"])) for b in hb if b["type"] == "p"][:5]},
              open(os.path.join(bdir, "hi-legacy", "body.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print("hi-legacy", n, "pages")
