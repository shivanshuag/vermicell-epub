"""Print a paired manifest from two complete public PDF scoreboard work directories.

Run from a checkout with the original bench/.cache/pdf inputs. Both work
directories must have been built using the same corpus inputs and answer keys.
"""

import argparse
import json
from pathlib import Path

_ROOT = Path(__file__).resolve().parents[2]
# Keep repeated conversions of the same PDF separate in group summaries.
_SUITES = (
    ("books", "", "ours"),
    ("papers", "papers", "ours"),
    ("papers-forced", "papers", "ours-forced"),
    ("languages-default", "langs", "ours-default"),
    ("languages-cmaps", "langs", "ours-cmaps"),
)


def _load(path):
    return json.loads(path.read_text(encoding="utf-8"))


def _truth(key):
    """Probe printed chapter labels and paragraph edges, not rewritten headings.

    The chapter keys do not enumerate every possible valid heading. Exact
    matches are intentionally sensitive to prefixes, punctuation and case.
    """
    if key.get("giveUp"):
        return {}
    result = {}
    titles = []
    for chapter in key.get("chapters", []):
        if chapter.get("optional"):
            continue
        title = chapter["title"]
        label = chapter.get("label")
        if label and label.rstrip(".").casefold() != title.rstrip(".").casefold():
            title = f"{label} {title}"
        titles.append(title)
    if titles:
        result.update(headings=titles, nav=titles)
    passages = [
        p[part] for p in key.get("paragraphs", []) for part in ("start", "end")
        if p.get(part, "").strip()
    ]
    if passages:
        result["passages"] = passages
    return result


def _output(folder, name):
    report = _load(folder / f"{name}.report.json")
    epub = folder / f"{name}.epub"
    refusal = report.get("gaveUp")
    if refusal:
        if not isinstance(refusal, dict) or not refusal.get("code") or epub.exists():
            raise ValueError(f"Ambiguous refusal or stale output for {epub}")
    elif not epub.is_file():
        raise FileNotFoundError(epub)
    dropped = report.get("dropped")
    ledger = {}
    if dropped is not None:
        ledger = {"drops": dropped["drops"], "words": dropped["words"]}
        for rule, counts in dropped["rules"].items():
            ledger[f"{rule}_drops"] = counts["drops"]
            ledger[f"{rule}_words"] = counts["words"]
    return None if refusal else str(epub.resolve()), ledger


def manifest(before, after, root=_ROOT):
    for group, directory, converter in _SUITES:
        suite = root / "bench/pdf" / directory
        catalog = _load(suite / "corpus.json")
        for entry in catalog["papers" if directory == "papers" else "books"]:
            name = entry["id"]
            path = root / "bench/.cache/pdf" / directory / "corpus" / f"{name}.pdf"
            if not path.is_file():
                raise FileNotFoundError(path)
            row = {
                "id": f"{group}/{name}",
                "group": group,
                "reference": str(path.resolve()),
                "truth": _truth(_load(suite / "truth" / f"{name}.json")),
            }
            for side, work in [("before", before), ("after", after)]:
                row[side], row[f"ledger_{side}"] = _output(work / directory / converter, name)
            yield row


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before", type=Path)
    parser.add_argument("after", type=Path)
    args = parser.parse_args()
    # Validate all reports before printing any rows.
    for item in list(manifest(args.before, args.after)):
        print(json.dumps(item, ensure_ascii=False))
