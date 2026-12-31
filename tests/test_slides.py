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

    def test_table_uses_original_crop_and_missing_visuals_added(self):
        with tempfile.TemporaryDirectory() as d:
            ws = _ws(d)
            from PIL import Image
            (ws.root / "figures").mkdir()
            Image.new("RGB", (400, 200), "white").save(ws.root / "figures" / "crop-t1.webp")
            paper = ws.load("paper")
            paper["blocks"][1]["orig_src"] = "figures/crop-t1.webp"
            (ws.root / "paper.json").write_text(json.dumps(paper), encoding="utf-8")
            no_table = {"slides": [s for s in SPEC["slides"] if s["kind"] != "table"]}
            with mock.patch.object(slides.engines, "run", return_value=json.dumps(no_table)):
                spec = slides.generate(ws, {"engine": "codex"})
            self.assertEqual(spec["slides"][-1].get("table"), "t1")  # AI 漏掉的表补上
            self.assertEqual(slides.table_images(ws), {"t1": "figures/crop-t1.webp"})
            from pptx import Presentation
            import io
            prs = Presentation(io.BytesIO(slides.export(ws)[1]))
            pics = [sh for sh in prs.slides[-1].shapes if sh.shape_type == 13]
            self.assertEqual(len(pics), 1)  # 表格页放的是原文截图
            self.assertFalse(any(sh.has_table for sh in prs.slides[-1].shapes))

    def test_revise_theme_only(self):
        with tempfile.TemporaryDirectory() as d:
            ws = _ws(d)
            slides.save(ws, json.loads(json.dumps(SPEC)))
            with mock.patch.object(slides.engines, "run", return_value='{"theme": "sand"}'):
                spec = slides.revise(ws, {"engine": "codex"}, "整份換成米色系", None)
            self.assertEqual(spec["theme"], "sand")
            self.assertEqual(len(spec["slides"]), 3)
            slides.export(ws)  # 换色调后照样能汇出

    def test_dragged_positions_are_exported(self):
        with tempfile.TemporaryDirectory() as d:
            ws = _ws(d)
            plain = json.loads(json.dumps(SPEC))
            slides.save(ws, plain)
            from pptx import Presentation
            import io
            before = Presentation(io.BytesIO(slides.export(ws)[1])).slides[1]
            moved = json.loads(json.dumps(SPEC))
            moved["slides"][1]["pos"] = {"title": [100, 0], "card.0": [0, 50]}
            slides.save(ws, moved)
            after = Presentation(io.BytesIO(slides.export(ws)[1])).slides[1]
            title = lambda sl: next(sh for sh in sl.shapes if sh.has_text_frame and sh.text_frame.text == "背景")
            self.assertEqual(title(after).left - title(before).left, slides.px(100))
            card = lambda sl: next(sh for sh in sl.shapes if sh.has_text_frame and "缺口" in sh.text_frame.text)
            self.assertEqual(card(after).top - card(before).top, slides.px(50))

    def test_save_rejects_bad_data(self):
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(ValueError):
                slides.save(_ws(d), {"slides": "x"})


if __name__ == "__main__":
    unittest.main()
