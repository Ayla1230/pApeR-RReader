"""行间公式的原页框：落在前后两段之间那几行；连续两个公式按编号切开。"""
import tempfile
import unittest
from pathlib import Path

from easyread import pdfwork
from easyread.store import write_json_atomic


def line(text, x, y, width=0.8):
    adv = width / max(len(text), 1)
    return [[c, round(x + i * adv, 4), y, round(x + (i + 0.9) * adv, 4), y + 0.014] for i, c in enumerate(text)]


class MathLayoutTest(unittest.TestCase):
    def test_formulas_between_paragraphs(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "extract").mkdir()
            p1 = "We estimate the following hybrid specification for the cost of debt of each firm."
            p2 = "where the within component captures deviations from the firm mean over the period."
            chars = (line(p1, 0.1, 0.20) + line("yit = b0 + b1 xit + ui + eit (1)", 0.25, 0.26, 0.5)
                     + line("xbar i = mean of x over t (2)", 0.25, 0.30, 0.5) + line(p2, 0.1, 0.36))
            write_json_atomic(root / "extract/page-003.chars.json", chars)
            write_json_atomic(root / "paper.json", {"blocks": [
                {"id": "p3-1", "page": 3, "type": "para", "en": p1},
                {"id": "eq1", "page": 3, "type": "math", "tex": "y_{it} = \\\\beta_0", "tag": "1"},
                {"id": "eq2", "page": 3, "type": "math", "tex": "\\\\bar{x}_i", "tag": "2"},
                {"id": "p3-2", "page": 3, "type": "para", "en": p2, "cont": True}]})
            lay = pdfwork.locate(root)
            self.assertEqual(lay["eq1"]["src"], "math")
            self.assertAlmostEqual(lay["eq1"]["box"][1], 0.256, places=2)
            self.assertLess(lay["eq1"]["box"][3], 0.29)
            self.assertGreater(lay["eq2"]["box"][1], 0.28)
            self.assertLess(lay["eq2"]["box"][3], 0.33)


if __name__ == "__main__":
    unittest.main()
