import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from easyread import slides
from easyread.store import Workspace


def _ws(d):
    root = Path(d) / "p1"
    root.mkdir()
    paper = {"meta": {"title_en": "A Paper", "target": "zh-CN"}, "blocks": [
        {"id": "p1", "type": "para", "en": "Text.", "page": 1},
        {"id": "t1", "type": "table", "page": 2, "caption_zh": "表 1", "head": [["A", "B"]], "rows": [["1", "2"]]}]}
    (root / "paper.json").write_text(json.dumps(paper), encoding="utf-8")
    return Workspace(root)


SPEC = {"sections": ["背景"], "slides": [
    {"kind": "cover", "section": 0, "title": "A Paper", "sub": "一篇论文", "speaker": "开场"},
    {"kind": "cards", "section": 1, "title": "背景", "cards": [{"head": "缺口", "text": "没人研究过"}]},
    {"kind": "table", "section": 1, "title": "表", "table": "t1", "callout": "看这里"}]}


class SlidesTest(unittest.TestCase):
    def test_generate_revise_one_and_export(self):
        with tempfile.TemporaryDirectory() as d:
            ws = _ws(d)
            with mock.patch.object(slides.engines, "run", return_value=json.dumps(SPEC)):
                spec = slides.generate(ws, {"engine": "codex"})
            self.assertEqual(len(spec["slides"]), 3)
            new = {"slides": [{"kind": "cards", "section": 1, "title": "背景一"}, {"kind": "cards", "section": 1, "title": "背景二"}]}
            with mock.patch.object(slides.engines, "run", return_value=json.dumps(new)) as run:
                spec = slides.revise(ws, {"engine": "codex"}, "拆成两页", 1)
            self.assertIn("拆成两页", run.call_args[0][1])
            self.assertEqual([s["title"] for s in spec["slides"]], ["A Paper", "背景一", "背景二", "表"])
            name, data = slides.export(ws)
            self.assertTrue(name.endswith(".pptx"))
            from pptx import Presentation
            import io
            prs = Presentation(io.BytesIO(data))
            self.assertEqual(len(prs.slides), 4)
            self.assertIn(prs.slides[0].notes_slide.notes_text_frame.text, ("开场", "開場"))

    def test_save_rejects_bad_data(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                slides.save(_ws(d), {"slides": "x"})


if __name__ == "__main__":
    unittest.main()
