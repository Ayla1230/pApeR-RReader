import unittest

from easyread import pdfwork


class TableCaptionSideTest(unittest.TestCase):
    def test_table_with_caption_above_extends_down(self):
        # 第 5 页：上面一段正文，接着表 1 的题注，表格本身（没有正文块）在题注下面
        layout = {
            "p1": {"page": 5, "box": [0.18, 0.39, 0.9, 0.5], "src": "text"},
            "t1": {"page": 5, "box": [0.3, 0.53, 0.75, 0.545], "src": "caption-only"},
        }
        blocks = [{"id": "p1", "type": "para"}, {"id": "t1", "type": "table", "head": ["Study"], "rows": [["A"]]}]
        pdfwork._extend_captioned(blocks, layout)
        box = layout["t1"]["box"]
        self.assertGreaterEqual(box[1], 0.5)   # 不往上吃进正文
        self.assertGreater(box[3], 0.85)       # 往下包住表格

    def test_figure_default_unchanged_and_explicit_wins(self):
        self.assertEqual(pdfwork._caption_pos({"type": "figure"}, [0, .5, 1, .52], []), "below")
        self.assertEqual(pdfwork._caption_pos({"type": "table", "caption_pos": "below"}, [0, .5, 1, .52], []), "below")
        # 表格在题注上面（题注下面紧接着正文）
        self.assertEqual(pdfwork._caption_pos({"type": "table"}, [0, .5, 1, .52], [[0, .1, 1, .2], [0, .53, 1, .7]]), "below")


if __name__ == "__main__":
    unittest.main()
