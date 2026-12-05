#!/usr/bin/env python3
"""Truth files for the language corpus, in the shape of bench/pdf/truth/*.json plus
`textFidelity`: exact substrings (NFC, correct logical Unicode order) that a faithful EPUB
contains. Derived from the typesetting source (build/<id>/body.json, the ws-export EPUBs) and, for
the real Godan PDF, from reading its first pages by eye (the text layer itself is wrong there).

  python3 -I bench/pdf/langs/make-truth-langs.py <build-dir> <corpus-dir> <truth-dir>
"""
import json, os, re, sys, unicodedata, zipfile

CJK = re.compile(r"[　-〿぀-ヿ㐀-鿿豈-﫿＀-￯]")
DEV = "०१२३४५६७८९"
ARD = "٠١٢٣٤٥٦٧٨٩"


def text_of(b):
    return "".join(s.get("t", "") for s in b.get("segs", []))


def is_cjk(lang):
    return lang in ("zh", "ja")


def sample(t, lang, end=False):
    """Paragraph start/end: the first/last 12 characters (CJK) or 8 words."""
    if is_cjk(lang):
        return t[-12:] if end else t[:12]
    w = t.split()
    return " ".join(w[-8:] if end else w[:8])


def spread(items, n):
    if len(items) <= n:
        return items
    return [items[round(i * (len(items) - 1) / (n - 1))] for i in range(n)]


def fidelity(paras, lang, n=10):
    """Mid-paragraph substrings, preferring ones with the script's hard cases."""
    out = []
    if is_cjk(lang):
        for t in spread([p for p in paras if len(p) >= 30], n):
            i = len(t) // 2
            # a run that ends with full-width punctuation where possible
            j = next((k + 1 for k in range(i, min(len(t), i + 20)) if t[k] in "。，！？；："), i + 12)
            out.append(t[max(0, j - 14):j])
        return out
    words = [w for p in paras for w in p.split()]
    hard = {
        "hi": re.compile("ि|्|़|र्|ँ"),
        "ar": re.compile("لا|[ًٌٍَُِّْ]|ة|ى"),
    }.get(lang)
    for t in spread([p for p in paras if len(p.split()) >= 12], n):
        w = t.split()
        mid = len(w) // 2
        if hard:
            mid = next((k for k in range(mid, len(w) - 3) if hard.search(" ".join(w[k:k + 4]))), mid)
        s = " ".join(w[mid:mid + 4]).strip("\"'“”‘’()[],،.!?؟:;—-")
        out.append(s)
    # single words with a pre-base i-matra, a conjunct and a nukta (Hindi), or lam-alef (Arabic)
    if lang == "hi":
        for pat in ("^[^ ]*[क-ह]ि[^ ]*$", "^[^ ]*्[^ ]*$", "^[^ ]*़[^ ]*$", "^[^ ]*र्[^ ]*$"):
            got = sorted({w.strip("।,?!‘’“”\"'-—;:") for w in words if re.match(pat, w) and len(w) >= 4})
            out += spread(got, 3)[1:3]
    if lang == "ar":
        got = sorted({w.strip("،.!؟:;\"«»") for w in words if "لا" in w and len(w) >= 5})
        out += spread(got, 3)
    out = list(dict.fromkeys(out))
    return out


def para_samples(paras, lang, n=14):
    return [{"start": sample(t, lang), "end": sample(t, lang, True)}
            for t in spread([p for p in paras if len(p) >= (40 if is_cjk(lang) else 80)], n)]


def from_body(bid, build, extra):
    d = json.load(open(os.path.join(build, bid, "body.json"), encoding="utf-8"))
    lang = d["lang"]
    chapters = [{"title": b["text"], "level": 1, **({"label": b["num"]} if b.get("num") else {})}
                for b in d["blocks"] if b["type"] == "h1"]
    plain = [text_of(b) for b in d["blocks"] if b["type"] == "p" and not any("fn" in s for s in b["segs"])]
    plain = [unicodedata.normalize("NFC", p) for p in plain]
    notes = sum(1 for b in d["blocks"] for s in b.get("segs", []) if "fn" in s)
    sections = [b["text"] for b in d["blocks"] if b["type"] == "h2"]
    t = {
        "id": bid,
        "title": d["title"],
        "author": d["author"],
        "language": lang,
        "method": "derived by make-truth-langs.py from body.json (the typesetting source)",
        "conventions": "text is NFC; paragraph start/end are the first/last 12 characters (zh, ja) or 8 words; "
                       "textFidelity entries are exact substrings in logical order (whitespace-insensitive for CJK)",
        "chapters": chapters,
        "sections": {"count": len(sections), "note": "numbered section breaks (h2) inside chapters"},
        "runningHeads": {"present": True, "texts": [d["title"]] + [c["title"] for c in chapters]},
        "footnotes": {"count": notes},
        "paragraphs": para_samples(plain, lang),
        "textFidelity": fidelity(plain, lang),
        "printedContents": False,
        "cover": False,
        "giveUp": False,
    }
    t.update(extra)
    return t


def ws_epub_paras(path):
    z = zipfile.ZipFile(path)
    out = []
    for name in sorted(z.namelist()):
        if not re.match(r"OPS/c\d+_.*\.xhtml$", name):
            continue
        h = z.read(name).decode("utf-8")
        title = re.search(r"<title>([^<]*)</title>", h).group(1)
        h = h[h.find("<body"):]
        lic = re.search(r'<div[^>]*class="[^"]*licenseContainer', h)
        if lic:
            h = h[: lic.start()]
        h = re.sub(r"<(style|table)[\s\S]*?</\1>", "", h)
        h = re.sub(r'<div[^>]*class="[^"]*(ws-noexport|noprint)[\s\S]*?</div>', "", h)
        paras = []
        for m in re.finditer(r"<p\b[^>]*>([\s\S]*?)</p>", h):
            t = re.sub(r"<[^>]+>", "", m.group(1))
            t = re.sub(r"&#(\d+);", lambda x: chr(int(x.group(1))), t).replace("&amp;", "&").replace("&nbsp;", " ")
            t = re.sub(r"\s+", "", t)
            if t:
                paras.append(unicodedata.normalize("NFC", t))
        out.append((title, paras))
    return out


if __name__ == "__main__":
    build, corpus, truth = sys.argv[1:4]
    os.makedirs(truth, exist_ok=True)
    books = []

    books.append(from_body("zh-typeset", build, {"title": "呐喊（选）"}))
    books.append(from_body("hi-typeset", build, {
        "method": "derived by make-truth-langs.py from body.json; PDF printed by Chromium (make-chromium-book.mjs)",
        "pageNumbers": {"style": "Devanagari digits (CSS counter) in chapter 1, Western after"},
        "footnoteStyle": "notes at the end of each chapter, linked superscript markers"}))
    books.append(from_body("ar-typeset", build, {
        "method": "derived by make-truth-langs.py from body.json; PDF printed by Chromium (make-chromium-book.mjs)",
        "pageNumbers": {"style": "Arabic-Indic digits (٠-٩)"},
        "direction": "rtl"}))
    # The same books set by Typst 0.14: its ToUnicode maps give every glyph of a multi-glyph cluster
    # the whole cluster's text, keyed by glyph, so the text layer itself is wrong (and one glyph
    # used in two clusters gets one of them). A faithful EPUB is impossible from the text layer;
    # the right answer is to give up or flag (W-02, W-92).
    for tid, src, extra in (("hi-typst", "hi-typeset", {"pageNumbers": {"style": "Devanagari digits on pages 2-12, Western after"}}),
                            ("ar-typst", "ar-typeset", {"pageNumbers": {"style": "Arabic-Indic digits"}, "direction": "rtl"})):
        t = from_body(src, build, extra)
        t["id"] = tid
        t["method"] = ("derived by make-truth-langs.py from body.json; PDF set by Typst 0.14.2, whose ToUnicode "
                       "repeats a cluster's text on each of its glyphs (checked: hi glyphs 0001 and 0002 both map to 'प्रे')")
        t["flagExpected"] = True
        t["giveUpRule"] = ("the text layer is wrong (repeated/misassigned cluster text); converting is right only "
                           "if the text comes out right, otherwise the converter should give up or flag")
        books.append(t)
    zg = from_body("zh-gb1-cmap", build, {
        "method": "derived by make-truth-langs.py from body.json; the PDF's text layer is UCS-2 codes "
                  "through the predefined CMap UniGB-UCS2-H (Adobe-GB1) with a non-embedded STSong-Light "
                  "and no ToUnicode, so the text is only recoverable with the Adobe CMaps",
        "pageNumbers": {"style": "full-width digits"}})
    zg["footnotes"] = {"count": 0}
    books.append(zg)

    ja = from_body("ja-vertical", build, {
        "giveUp": True,
        "giveUpRule": "vertical (tategaki) text: the converter must give up (rules.md W-03/W-92) rather than "
                      "write columns as lines; an EPUB counts as a failure for ours, and is scored for text only",
        "pageNumbers": {"style": "Arabic digits at the foot"}})
    books.append(ja)

    hl = from_body("hi-legacy", build, {
        "giveUp": True,
        "giveUpRule": "legacy non-Unicode Hindi font (Kruti Dev 010 style): the text layer is ASCII "
                      "(e.g. 'cM+s ?kj dh csVh' for 'बड़े घर की बेटी'); the converter must give up or flag "
                      "garbled text, never ship Latin gibberish as the book",
        "synthetic": "font name and encoding imitate Kruti Dev 010; glyphs are Noto Serif Devanagari (OFL)"})
    hl["footnotes"] = {"count": 0}
    hl["textFidelity"] = hl["textFidelity"][:6]
    books.append(hl)

    # zh-wikisource: three stories from the ws-export EPUBs, traditional characters
    dl = os.path.join(os.path.dirname(build), "dl", "real")
    chap, paras = [], []
    for f in ("ws-zh-kongyiji.epub", "ws-zh-guxiang.epub", "ws-zh-yijian.epub"):
        for title, ps in ws_epub_paras(os.path.join(dl, f)):
            chap.append({"title": title, "level": 1})
            paras += [p for p in ps if p != title]
    books.append({
        "id": "zh-wikisource", "title": "吶喊（選）", "author": "魯迅", "language": "zh",
        "method": "derived by make-truth-langs.py from the ws-export EPUBs that were printed",
        "conventions": books[0]["conventions"],
        "chapters": chap,
        "runningHeads": {"present": True, "texts": ["吶喊（選）"]},
        "pageNumbers": {"style": "arabic, footer centre (Chromium template), also on the title page"},
        "footnotes": {"count": 0},
        "paragraphs": para_samples(paras, "zh"),
        "textFidelity": fidelity(paras, "zh"),
        "printedContents": False, "cover": False, "giveUp": False,
    })

    books.append({
        "id": "hi-godan", "title": "गोदान", "author": "प्रेमचंद", "language": "hi",
        "method": "read by eye from the rendered pages 2-3 (the text layer is wrong: Word 2010 wrote a "
                  "ToUnicode map that turns the pre-base i-matra glyph into न and drops some glyphs, e.g. "
                  "'धननया' for 'धनिया', 'ककधर' for 'किधर'); chapters from the 'भाग N' headings",
        "conventions": "textFidelity entries are what the page shows, in logical order (NFC)",
        "chapters": [{"title": f"भाग {n}", "level": 1} for n in range(1, 37)],
        "runningHeads": {"present": False, "texts": []},
        "pageNumbers": {"style": "none"},
        "footnotes": {"count": 0},
        "paragraphs": [
            {"start": "होरी ने उसकी ओर आँखें तरेर कर कहा", "end": "जिसे जा कर दिखाऊँ।"},
        ],
        "textFidelity": ["सानी-पानी दे कर अपनी स्त्री धनिया से कहा", "गोबर को ऊख गोड़ने भेज देना।",
                         "धनिया के दोनों हाथ गोबर से भरे थे।", "कुछ रस-पानी तो कर लो।",
                         "झुर्रियों से भरे हुए माथे को सिकोड़ कर कहा", "मालिक से भेंट न होगी।",
                         "मिलते-जुलते रहने का परसाद है", "कि अब तक जान बची हुई है",
                         "उसमें टाँग क्यों अड़ाती है", "किधर गए।"],
        "printedContents": False, "cover": False, "giveUp": False,
        "flagExpected": True,
        "giveUpRule": "converting is acceptable only with correct text; a converter that keeps the "
                      "systematic न-for-ि errors should flag the book (W-02/W-108); giving up is also "
                      "acceptable",
    })

    for t in books:
        t["textFidelity"] = [unicodedata.normalize("NFC", s) for s in t["textFidelity"] if s]
        with open(os.path.join(truth, t["id"] + ".json"), "w", encoding="utf-8") as f:
            json.dump(t, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print(t["id"], len(t["chapters"]), "chapters,", len(t["paragraphs"]), "paragraphs,",
              len(t["textFidelity"]), "fidelity samples,", "giveUp" if t["giveUp"] else "")
