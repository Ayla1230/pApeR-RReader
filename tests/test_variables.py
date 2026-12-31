"""研究变数：模型给的角色、名称整理成固定格式；提示词带上整篇原文。"""
import unittest

from easyread import variables


class VariablesTest(unittest.TestCase):
    def test_roles_names_and_terms_are_normalized(self):
        raw = {"variables": [
            {"role": "Independent variable", "en": "Perceived behavioral control", "zh": "知覺行為控制", "abbr": "PBC", "terms": ["behavioral control", "PBC", "x"]},
            {"role": "mediator", "en": "Attitude", "zh": "態度"},
            {"role": "outcome", "en": "Adoption intention", "zh": "採用意願", "terms": ["intention to adopt"]},
            {"role": "weird", "en": "Something"},
            {"role": "iv", "en": "", "zh": ""},
            {"role": "iv", "en": "Perceived behavioral control", "zh": "知覺行為控制"},
        ]}
        out = variables.normalize(raw)
        self.assertEqual([v["role"] for v in out], ["iv", "med", "dv"])
        self.assertEqual(out[0]["terms"], ["Perceived behavioral control", "知覺行為控制", "PBC", "behavioral control"])  # 去重、丢掉太短的
        self.assertEqual(variables.normalize("not a list"), [])

    def test_prompt_contains_paper_text_and_roles(self):
        paper = {"meta": {"title_en": "Organic farming adoption"}, "blocks": [
            {"type": "heading", "en": "Hypotheses"}, {"type": "para", "en": "PBC positively affects intention.‖ Attitude mediates it."}]}
        text = variables.prompt(paper, "zh-TW")
        self.assertIn("PBC positively affects intention. Attitude mediates it.", text)
        for role in ("iv：", "dv：", "med：", "mod：", "ctrl："):
            self.assertIn(role, text)


class FrameworkLinksTest(unittest.TestCase):
    def test_links_resolve_names_and_drop_unknown(self):
        from easyread import variables as v
        items = v.normalize({"variables": [{"role": "iv", "en": "Political ties", "zh": "政治連結"},
                                           {"role": "dv", "en": "IJV innovation", "zh": "創新"},
                                           {"role": "mod", "en": "Downstream dependence", "zh": "下游依賴"},
                                           {"role": "mod", "en": "Market competition", "zh": "市場競爭"}]})
        links = v.normalize_links({"links": [
            {"from": "Political ties", "to": "IJV innovation", "hyp": "H1"},
            {"from": "downstream dependence", "kind": "moderate", "on": {"from": "政治連結", "to": "IJV Innovation"}},
            {"from": "Market competition", "kind": "moderate", "on_mod": "Downstream dependence"},
            {"from": "Unknown", "to": "IJV innovation"},
        ]}, items)
        self.assertEqual(links[0], {"kind": "effect", "from": 0, "to": 1, "hyp": "H1"})
        self.assertEqual(links[1], {"kind": "moderate", "from": 2, "on": [0, 1]})
        self.assertEqual(links[2], {"kind": "moderate", "from": 3, "on_mod": 2})
        self.assertEqual(len(links), 3)
