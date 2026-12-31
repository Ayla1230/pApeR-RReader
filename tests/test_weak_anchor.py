"""段落开头被公式切得很短（Here, $y_{it}$ …）时，不能撞到表格里的同样字词、一路框到真正的段落。"""
import tempfile
import unittest
from pathlib import Path

from easyread import pdfwork
from easyread.store import write_json_atomic


def chars(text, x, y, width=0.80, per_line=80):
    advance = width / per_line
    return [[c, round(x + i % per_line * advance, 4), round(y + i // per_line * 0.02, 4),
             round(x + (i % per_line + 0.9) * advance, 4), round(y + i // per_line * 0.02 + 0.014, 4)] for i, c in enumerate(text)]


class WeakAnchorTest(unittest.TestCase):
    def test_short_math_cut_head_does_not_land_in_table(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root / "extract").mkdir()
            table = ("TABLE 2 Descriptive statistics. Variable N Mean Median Min Max Standard deviation "
                     "WACC cost of debt 3322 2.538 2.247 0 7.334 Overall 1.310 Between 0.464 Within 1.239 "
                     "where here grESG 3322 0.007 Overall 0.769 Between 0.652 Within 0.416 ")
            para = ("Here, yit is the time-varying dependent variable, xit the set of time-varying predictors, "
                    "beta the corresponding coefficients, ui the unit-specific unobserved heterogeneity, and eit the "
                    "idiosyncratic error term. The FE model relies solely on within-unit variability, while the RE model "
                    "exploits both within- and between-unit variability (Wooldridge 2010).")
            write_json_atomic(root / "extract/page-006.chars.json", chars(table, 0.1, 0.1) + chars(para, 0.1, 0.6))
            en = ("Here, $y_{it}$ is the time-varying dependent variable, $x_{it}$ the set of time-varying predictors, "
                  "$\\beta$ the corresponding coefficients, $u_i$ the unit-specific unobserved heterogeneity, and $e_{it}$ the "
                  "idiosyncratic error term. The FE model relies solely on within-unit variability, while the RE model "
                  "exploits both within- and between-unit variability (Wooldridge 2010).")
            write_json_atomic(root / "paper.json", {"blocks": [{"id": "p6-1", "page": 6, "type": "para", "en": en}]})
            box = pdfwork.locate(root)["p6-1"]["box"]
            self.assertGreaterEqual(box[1], 0.59)  # 框在段落（y 0.6 起），不在上面的表格


if __name__ == "__main__":
    unittest.main()
