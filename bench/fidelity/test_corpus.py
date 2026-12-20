import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from corpus import _output, _truth
from epub import score_structure


class CorpusTest(unittest.TestCase):
    def test_refusal_is_explicit(self):
        with TemporaryDirectory() as tmp:
            folder = Path(tmp)
            report = folder / "x.report.json"
            with self.assertRaises(FileNotFoundError):
                _output(folder, "x")
            report.write_text("{}")
            with self.assertRaises(FileNotFoundError):
                _output(folder, "x")
            report.write_text(json.dumps({"gaveUp": {"code": "scanned"}}))
            self.assertEqual(_output(folder, "x"), (None, {}))
            epub = folder / "x.epub"
            epub.touch()
            with self.assertRaises(ValueError):
                _output(folder, "x")
            report.write_text(json.dumps({
                "dropped": {"words": 6, "drops": 3, "rules": {"a": {"words": 6, "drops": 3}}}
            }))
            self.assertEqual(_output(folder, "x"), (
                str(epub.resolve()), {"words": 6, "drops": 3, "a_words": 6, "a_drops": 3}
            ))

    def test_answer_key(self):
        key = _truth({
            "chapters": [{"title": "One", "label": "I"}, {"title": "Aside", "optional": True},
                         {"title": "II", "label": "II."}],
            "paragraphs": [{"start": "The opening", "end": "the end."}],
        })
        self.assertEqual(key["headings"], ["I One", "II"])
        score = score_structure({"text": "The opening and the end."}, key)
        self.assertEqual(score["passages_ordered"], 2)
        self.assertEqual(_truth({"giveUp": True, "chapters": [{"title": "X"}]}), {})


if __name__ == "__main__":
    unittest.main()
