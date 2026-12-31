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

    def test_full_width_table_in_two_column_paper(self):
        # 双栏页：两栏都有正文，表 1 题注在左栏开头，表格横跨两栏、右栏这段没有正文
        layout = {
            "l1": {"page": 5, "box": [0.06, 0.10, 0.50, 0.20], "src": "text"},
            "l2": {"page": 5, "box": [0.06, 0.22, 0.50, 0.38], "src": "text"},
            "r1": {"page": 5, "box": [0.52, 0.10, 0.95, 0.25], "src": "text"},
            "r2": {"page": 5, "box": [0.52, 0.27, 0.95, 0.37], "src": "text"},
            "t1": {"page": 5, "box": [0.06, 0.40, 0.25, 0.415], "src": "caption-only"},
        }
        blocks = [{"id": k, "type": "para"} for k in ("l1", "l2", "r1", "r2")] + [{"id": "t1", "type": "table", "rows": [["a"]]}]
        pdfwork._extend_captioned(blocks, layout)
        box = layout["t1"]["box"]
        self.assertLessEqual(box[0], 0.06)
        self.assertGreaterEqual(box[2], 0.95)
        self.assertGreaterEqual(box[1], 0.38)

    def test_column_table_stays_in_its_column(self):
        layout = {
            "l1": {"page": 5, "box": [0.06, 0.10, 0.50, 0.38], "src": "text"},
            "l2": {"page": 5, "box": [0.06, 0.80, 0.50, 0.90], "src": "text"},
            "r1": {"page": 5, "box": [0.52, 0.10, 0.95, 0.50], "src": "text"},
            "r2": {"page": 5, "box": [0.52, 0.52, 0.95, 0.90], "src": "text"},
            "t1": {"page": 5, "box": [0.06, 0.40, 0.25, 0.415], "src": "caption-only"},
        }
        blocks = [{"id": k, "type": "para"} for k in ("l1", "l2", "r1", "r2")] + [{"id": "t1", "type": "table", "rows": [["a"]]}]
        pdfwork._extend_captioned(blocks, layout)
        self.assertLessEqual(layout["t1"]["box"][2], 0.5)

    def test_figure_default_unchanged_and_explicit_wins(self):
        self.assertEqual(pdfwork._caption_pos({"type": "figure"}, [0, .5, 1, .52], []), "below")
        self.assertEqual(pdfwork._caption_pos({"type": "table", "caption_pos": "below"}, [0, .5, 1, .52], []), "below")
        # 表格在题注上面（题注下面紧接着正文）
        self.assertEqual(pdfwork._caption_pos({"type": "table"}, [0, .5, 1, .52], [[0, .1, 1, .2], [0, .53, 1, .7]]), "below")


if __name__ == "__main__":
    unittest.main()
