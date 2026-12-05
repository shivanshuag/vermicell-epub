#!/usr/bin/env python3
"""Turns the downloaded sources (Wikisource parse JSON, Aozora Bunko XHTML) into body.json files
for the Typst books and the hand-written PDFs. Run by build-langs.sh:

  python3 -I bench/pdf/langs/gen-texts.py <dl-dir> <build-dir>

body.json: {title, author, lang, blocks: [{type: h1, num, text} | {type: h2, text}
| {type: p, segs: [{t} | {fn: n, paras: [[{t}]]}]}]}. The footnotes are editorial notes written
for this test corpus (marked in corpus.json); everything else is the public-domain source text.
"""
import html, json, os, re, sys
from html.parser import HTMLParser

SKIP_CLASSES = ("ws-noexport", "noprint", "mw-editsection", "reference", "ws-pagenum", "pagenum",
                "headertemplate", "wst-header", "mw-references-wrap", "metadata", "sisitem",
                "licenseContainer", "licensetpl")
SKIP_TAGS = {"style", "script", "table", "sup", "rt", "rp"}
SPLIT_BR = False  # <br> inside <p> ends a paragraph (no source needs it; kept as a switch)
VOID = {"br", "img", "hr", "meta", "link", "input", "wbr", "col", "area", "base", "source"}


class Blocks(HTMLParser):
    """Collects <p>, <h2>-<h4> and <center> text in document order, skipping header boxes."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []  # (tag, skipping)
        self.out = []  # (kind, text)
        self.buf = None
        self.kind = None

    def skipping(self):
        return any(s for _, s in self.stack)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        cls = a.get("class") or ""
        skip = tag in SKIP_TAGS or any(c in cls.split() or c in cls for c in SKIP_CLASSES) \
            or "display:none" in (a.get("style") or "").replace(" ", "")
        if tag == "br":
            if self.buf is not None and not self.skipping():
                self.buf.append("\n")
            return
        if tag in VOID:
            return
        self.stack.append((tag, skip))
        if self.skipping():
            return
        if tag in ("p", "h2", "h3", "h4", "center", "dd") and self.buf is None:
            self.buf, self.kind, self.depth = [], tag, len(self.stack)

    def handle_endtag(self, tag):
        if tag in VOID:
            return
        while self.stack:
            t, _ = self.stack.pop()
            if self.buf is not None and len(self.stack) < self.depth:
                self.flush()
            if t == tag:
                break

    def flush(self):
        text = "".join(self.buf)
        self.buf = None
        for part in text.split("\n") if self.kind == "p" and SPLIT_BR else [text.replace("\n", " ")]:
            t = re.sub(r"[ \t ]+", " ", part.replace("​", "")).strip()
            if t:
                self.out.append((self.kind, t))

    def handle_data(self, data):
        if self.buf is not None and not self.skipping():
            self.buf.append(data)


def wiki_blocks(path):
    d = json.load(open(path, encoding="utf-8"))["parse"]
    p = Blocks()
    p.feed(d["text"])
    return d, p.out


def fn(n, text):
    return {"fn": n, "paras": [[{"t": text}]]}


# ---- Chinese: Lu Xun, 呐喊 (simplified by Wikisource's own zh-hans conversion) ----

ZH_STORIES = [("zh-1.json", "狂人日记"), ("zh-2.json", "孔乙己"), ("zh-3.json", "药"),
              ("zh-4.json", "故乡"), ("zh-5.json", "一件小事")]
ZH_NUMS = "一二三四五六七八九十"
# Editorial notes written for this corpus (attached after the first occurrence of the phrase).
ZH_NOTES = {
    "迫害狂": "迫害狂：今称被害妄想症，一种精神疾病。",
    "茴香豆": "茴香豆：用茴香和盐煮的蚕豆，绍兴一带的下酒小菜。",
    "人血馒头": "人血馒头：旧时迷信，以为蘸了刑场上犯人鲜血的馒头可以治痨病。",
    "猹": "猹：作者自造的字，指一种类似獾的野兽。",
}


def zh_book(dl):
    blocks = []
    notes_left = dict(ZH_NOTES)
    n = 0
    for k, (f, title) in enumerate(ZH_STORIES):
        d, raw = wiki_blocks(os.path.join(dl, "wiki", f))
        blocks.append({"type": "h1", "num": f"第{ZH_NUMS[k]}篇", "text": title})
        for kind, t in raw:
            t = t.replace("[编辑]", "").strip()
            if kind in ("h2", "h3", "h4") or (kind == "p" and re.fullmatch(f"[{ZH_NUMS}]+", t)):
                if re.fullmatch(f"[{ZH_NUMS}]+", t):
                    blocks.append({"type": "h2", "text": t})
                continue
            if kind != "p" or t in (title,) or "本作品" in t or "姊妹计划" in t:
                continue
            if re.search(r"^(作者|←|→)|鲁迅\d{4}年", t):
                continue
            segs = [{"t": t}]
            for word in list(notes_left):
                i = t.find(word)
                if i >= 0:
                    n += 1
                    segs = [{"t": t[: i + len(word)]}, fn(n, notes_left.pop(word)), {"t": t[i + len(word):]}]
                    break
            blocks.append({"type": "p", "segs": [s for s in segs if s.get("t") != ""]})
    return {"title": "呐喊（选）", "author": "鲁迅", "lang": "zh", "blocks": blocks}


# ---- Hindi: Premchand ----

HI_STORIES = [("hi-1.json", "बड़े घर की बेटी"), ("hi-2.json", "नमक का दारोगा"), ("hi-4.json", "पूस की रात")]
DEV_DIGITS = "०१२३४५६७८९"
HI_NOTES = {
    "दारोगा": "दारोगा : पुलिस या किसी विभाग का निरीक्षक; यहाँ नमक विभाग का अफ़सर।",
    "ताल्लुकेदार": "ताल्लुकेदार : कई गाँवों की ज़मींदारी (ताल्लुका) का मालिक।",
    "कम्मल": "कम्मल : कम्बल का ग्रामीण रूप।",
}


def dev_num(n):
    return "".join(DEV_DIGITS[int(c)] for c in str(n))


def hi_book(dl):
    blocks = []
    notes_left = dict(HI_NOTES)
    n = 0
    for k, (f, title) in enumerate(HI_STORIES):
        d, raw = wiki_blocks(os.path.join(dl, "wiki", f))
        blocks.append({"type": "h1", "num": f"अध्याय {dev_num(k + 1)}", "text": title})
        key = re.sub(r"\s+", "", title)
        merged = []
        for kind, t in raw:
            # सप्तसरोज is transcribed with a <p> per scanned line group: a paragraph that does not
            # end a sentence continues in the next one.
            if merged and merged[-1][0] == "p" and kind == "p" and not re.search(r"[।?!|”’\"\-—]\s*$", merged[-1][1]) \
                    and not re.fullmatch(f"[{DEV_DIGITS}]+", t) and not re.fullmatch(f"[{DEV_DIGITS}]+", merged[-1][1]):
                merged[-1] = ("p", merged[-1][1] + " " + t)
            else:
                merged.append((kind, t))
        for kind, t in merged:
            if t in ("सप्तसरोज", "मानसरोवर") or re.fullmatch(r"[—\-o\s]+", t):
                continue
            if re.sub(r"\s+", "", t) == key or re.sub(r"\s+", "", t) == key.replace("का", "का"):
                continue
            if re.fullmatch(f"[{DEV_DIGITS}]+", t):
                if blocks[-1] != {"type": "h2", "text": t}:  # the source repeats some numbers
                    blocks.append({"type": "h2", "text": t})
                continue
            if kind not in ("p", "dd") or len(t) < 2:
                continue
            if re.sub(r"\s+", "", t) in (re.sub(r"\s+", "", title), "नमककादारोगा"):
                continue
            segs = [{"t": t}]
            for word in list(notes_left):
                i = t.find(word)
                if i >= 0 and (i + len(word) == len(t) or not "ा" <= t[i + len(word)] <= "्"):
                    n += 1
                    segs = [{"t": t[: i + len(word)]}, fn(n, notes_left.pop(word)), {"t": t[i + len(word):]}]
                    break
            blocks.append({"type": "p", "segs": [s for s in segs if s.get("t") != ""]})
    return {"title": "प्रेमचंद की तीन कहानियाँ", "author": "प्रेमचंद", "lang": "hi", "blocks": blocks}


# ---- Arabic: Gibran, الأجنحة المتكسرة (1912), first chapters ----

AR_CHAPTERS = [("ar-2.json", "الكآبة الخرساء"), ("ar-3.json", "يد القضاء"), ("ar-4.json", "في باب الهيكل"),
               ("ar-5.json", "الشعلة البيضاء")]
AR_ORD = ["الفصل الأول", "الفصل الثاني", "الفصل الثالث", "الفصل الرابع", "الفصل الخامس"]


def ar_book(dl):
    blocks = []
    for k, (f, title) in enumerate(AR_CHAPTERS):
        d, raw = wiki_blocks(os.path.join(dl, "wiki", f))
        blocks.append({"type": "h1", "num": AR_ORD[k], "text": title})
        for kind, t in raw:
            if kind != "p" or t == title or len(t) < 2:
                continue
            blocks.append({"type": "p", "segs": [{"t": t}]})
    return {"title": "الأجنحة المتكسرة", "author": "جبران خليل جبران", "lang": "ar", "blocks": blocks}


# ---- Japanese: Natsume Sōseki, 夢十夜 (Aozora Bunko), first nights ----

def ja_book(dl, nights=4):
    raw = open(os.path.join(dl, "aozora", "799_14972.html"), "rb").read().decode("shift_jis", "replace")
    main = raw[raw.find('<div class="main_text">'): raw.find('<div class="bibliographical_information">')]
    main = re.sub(r"<rp>.*?</rp>|<rt>.*?</rt>", "", main, flags=re.S)
    main = re.sub(r"</?(ruby|rb)>", "", main)
    blocks = []
    for part in re.split(r"(<h4[^>]*>.*?</h4>)", main, flags=re.S):
        m = re.search(r"<h4[^>]*>(?:<[^>]+>)*([^<]+)", part)
        if m:
            if sum(b["type"] == "h1" for b in blocks) == nights:
                break
            blocks.append({"type": "h1", "num": "", "text": m.group(1).strip()})
            continue
        if not blocks:
            continue
        for line in re.split(r"<br\s*/>", part):
            t = html.unescape(re.sub(r"<[^>]+>", "", line)).strip("\r\n ")
            if t.strip("　 "):
                blocks.append({"type": "p", "segs": [{"t": t.lstrip("　")}]})
    return {"title": "夢十夜（第一夜〜第四夜）", "author": "夏目漱石", "lang": "ja", "blocks": blocks}


if __name__ == "__main__":
    dl, build = sys.argv[1], sys.argv[2]
    for bid, f in (("zh-typeset", zh_book), ("hi-typeset", hi_book), ("ar-typeset", ar_book),
                   ("ja-vertical", ja_book)):
        b = f(dl)
        os.makedirs(os.path.join(build, bid), exist_ok=True)
        with open(os.path.join(build, bid, "body.json"), "w", encoding="utf-8") as fh:
            json.dump(b, fh, ensure_ascii=False, indent=1)
        chars = sum(len(s.get("t", "")) for x in b["blocks"] for s in x.get("segs", []))
        print(bid, len(b["blocks"]), "blocks,", chars, "chars,",
              sum(1 for x in b["blocks"] for s in x.get("segs", []) if "fn" in s), "notes")
