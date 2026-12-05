#!/usr/bin/env python3
"""body.json for the synthetic three-column paper "tricol-tidepools" of the papers corpus.

The running text is public domain: the opening sentences of successive paragraphs of David
Hume's Enquiry Concerning Human Understanding (1777; Project Gutenberg #9662), taken from the
hume book's body.json (build-corpus.sh). The title, headings, captions, footnotes and
references are invented for this corpus and dedicated to the public domain under CC0 1.0, so the
paper does not read as a whole. The point is layout: a full-width title block and abstract,
three columns, numbered sections (1, 1.1, A, A.1), unnumbered Acknowledgments and References,
footnotes, a full-width figure and a one-column table.

  python3 -I gen-tricol.py <out/body.json> <hume/body.json>
"""
import json, random, re, sys

R = random.Random(20261119)
HUME = sys.argv[2]


def flat(segs):
    return "".join(x.get("t", x.get("i", "")) for x in segs if "fn" not in x)


# Hume's paragraphs in order, without their printed paragraph numbers, split into sentences.
SOURCE = []
for blk in json.load(open(HUME))["blocks"]:
    if blk["type"] == "p":
        text = re.sub(r"^\d+\.\s+", "", re.sub(r"\s+", " ", flat(blk["segs"])).strip())
        SOURCE.append(re.split(r"(?<=[.?!])\s+(?=[A-Z])", text))


def take(n_min, n_max):
    """The first few sentences of the next source paragraph."""
    sents = SOURCE.pop(0)
    return sents[: R.randint(max(2, n_min), max(3, n_max))]


fn_count = 0


def p(n_min=3, n_max=5, note=None):
    """A paragraph; with `note`, a footnote marker after its second sentence."""
    global fn_count
    sents = take(n_min, n_max)
    if note is None or len(sents) < 3:
        return {"type": "p", "segs": [{"t": " ".join(sents)}]}
    fn_count += 1
    return {"type": "p", "segs": [{"t": " ".join(sents[:2])}, {"fn": fn_count, "paras": [[{"t": note}]]},
                                  {"t": " " + " ".join(sents[2:])}]}


blocks = []
H = lambda level, num, text: blocks.append({"type": f"h{level}", "num": num, "text": text})

H(1, "1", "Introduction")
blocks += [p(5, 8), p(4, 7, "The shore is private land; access was granted by its owners for the duration of the study."), p(5, 8)]
H(1, "2", "Methods")
blocks += [p(4, 6)]
H(2, "2.1", "Study Site")
blocks += [p(5, 8), p(4, 7)]
H(2, "2.2", "Counting Protocol")
blocks += [p(5, 8, "Quadrats were 50 cm square and placed by a random number table, never by eye."), p(4, 7)]
blocks.append({"type": "table"})
blocks += [p(4, 6)]
H(2, "2.3", "Statistical Analysis")
blocks += [p(5, 8), p(4, 7)]
H(1, "3", "Results")
blocks += [p(4, 6)]
blocks.append({"type": "figure"})
H(2, "3.1", "Seasonal Change")
blocks += [p(5, 8), p(5, 8, "Two storms in the third winter removed most of the loose boulders from the lower shore."), p(4, 7)]
H(2, "3.2", "Differences Between Observers")
blocks += [p(5, 8), p(4, 7), p(5, 8)]
H(2, "3.3", "Rare Species")
blocks += [p(5, 8), p(4, 7)]
H(2, "3.4", "Spatial Pattern")
blocks += [p(5, 8), p(5, 8)]
H(1, "4", "Discussion")
blocks += [p(5, 8), p(5, 8)]
H(2, "4.1", "Limitations")
blocks += [p(4, 7, "A fourth observer joined in the final year and was trained on the same reference photographs."), p(4, 7)]
H(2, "4.2", "Future Work")
blocks += [p(5, 8), p(5, 8), p(4, 7)]
H(1, "5", "Conclusion")
blocks += [p(5, 8), p(4, 6)]
H(1, "", "Acknowledgments")
blocks += [p(2, 3)]
H(1, "", "References")
AUTH = ["Abernethy, M.", "Brodie, K.", "Calloway, J.", "Dunmore, S.", "Ellery, P.", "Fairweather, R.",
        "Gilchrist, A.", "Hollis, T.", "Inchbald, L.", "Jessop, W.", "Kirkland, E.", "Lorimer, D."]
TOPIC = ["Counting periwinkles on exposed shores", "Winter storms and the upper shore",
         "A field guide to tide-pool algae", "Observer error in intertidal surveys",
         "Temperature in small rock pools", "Mussel beds after a decade of change",
         "Photographic quadrats for volunteers", "Grazing and the colour of coralline crusts",
         "Juvenile crabs and the spring tides", "Kelp shading on sheltered shores",
         "Repeat surveys and their statistics", "Barnacle turnover on boulder fields"]
refs = []
for k in range(12):
    year = 1961 + 4 * k
    refs.append(f"{AUTH[k]} and {AUTH[(k + 5) % 12]} ({year}). {TOPIC[k]}. Journal of Shore Studies {k + 3}, {11 * k + 1}–{11 * k + 9}.")
blocks.append({"type": "refs", "items": refs})
H(1, "A", "Supplementary Detail")
blocks += [p(4, 6)]
H(2, "A.1", "Calibration Photographs")
blocks += [p(5, 8), p(4, 6)]

abstract = " ".join(take(8, 8))
body = {
    "title": "Counting Tide-Pool Life in Three Columns: A Synthetic Field Study",
    "authors": ["Ada Penhallow-Rowe", "Bram Tregarthen", "Cora Nankivell"],
    "affiliation": "Institute for Imaginary Shores",
    "abstract": abstract,
    "figure": "Monthly counts of periwinkles on the northern and southern shelves over four years. The bars are the mean count per quadrat.",
    "table": "Quadrats counted per season and shelf.",
    "blocks": blocks,
}
json.dump(body, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
