"""研究变数标示：请模型读整篇论文，列出自变数、依变数、中介、调节、控制变数，阅读页依角色上色。

存进 paper.json 的 variables = {"items": [{"role", "en", "zh", "abbr", "terms": [...]}], "model", "at"}。
terms 是这个变数在原文和译文里会出现的各种写法（全名、缩写、中文、简称），阅读页用来在正文里找出来标色；
只标正文，不改动内容（用 CSS Highlight，不包标签），所以 PDF 逐字跟随、划线、笔记都不受影响。
"""
from __future__ import annotations

import copy
import re
import threading
import time

from . import engines, langs
from .i18n import tr

ROLES = ("iv", "dv", "med", "mod", "ctrl")
_ALIAS = {"independent": "iv", "x": "iv", "predictor": "iv", "dependent": "dv", "outcome": "dv", "y": "dv",
          "mediator": "med", "mediating": "med", "moderator": "mod", "moderating": "mod", "control": "ctrl", "covariate": "ctrl"}
MAX_VARS = 40
MAX_CHARS = 60000  # 送给模型的原文上限（约 1.5 万 token）；超过时取前面的部分（摘要、文献、假设、方法、结果通常都在这里）

_busy: set[str] = set()
_lock = threading.Lock()


def _role(value) -> str:
    text = str(value or "").strip().lower()
    if text in ROLES:
        return text
    for key, role in _ALIAS.items():
        if text.startswith(key):
            return role
    return ""


def normalize(raw) -> list[dict]:
    """模型给的变数整理成固定格式：角色认不得的、没名字的丢掉；terms 去重，太短的（1 个字）丢掉免得满篇乱标。"""
    if isinstance(raw, dict):
        raw = raw.get("variables")
    if not isinstance(raw, list):
        return []
    out, seen = [], set()
    for item in raw:
        if not isinstance(item, dict):
            continue
        role = _role(item.get("role"))
        en = str(item.get("en") or "").strip()[:120]
        zh = str(item.get("zh") or "").strip()[:80]
        abbr = str(item.get("abbr") or "").strip()[:20]
        if not role or not (en or zh) or (role, en.casefold(), zh) in seen:
            continue
        seen.add((role, en.casefold(), zh))
        terms = []
        for t in [en, zh, abbr, *(item.get("terms") or [])]:
            t = re.sub(r"\s+", " ", str(t or "")).strip()[:80]
            if len(t) >= 2 and t.casefold() not in {x.casefold() for x in terms}:
                terms.append(t)
        entry = {"role": role, "en": en, "zh": zh, "abbr": abbr, "terms": terms[:12]}
        hyp = str(item.get("hyp") or "").strip()[:20]
        if hyp:
            entry["hyp"] = hyp  # 架构图上箭头旁标的假设编号
        path = str(item.get("path") or "").strip().lower()
        if role == "mod" and path in ("iv-dv", "iv-med", "med-dv"):
            entry["path"] = path  # 架构图上调节箭头指向哪一条路径
        out.append(entry)
        if len(out) >= MAX_VARS:
            break
    return out


def _text(paper: dict) -> str:
    """整篇的原文（标题、段落、列表、表题图题），按顺序；没有原文的块用译文。"""
    parts = []
    for b in paper.get("blocks", []):
        t = b.get("type")
        if t == "heading":
            parts.append("\n## " + (b.get("en") or b.get("zh") or ""))
        elif t in ("para", "list"):
            text = b.get("en") or b.get("zh") or " ".join(i.get("en") or i.get("zh") or "" for i in b.get("items") or [])
            parts.append(str(text).replace("‖", ""))
        elif t in ("table", "figure"):
            parts.append(b.get("caption_en") or b.get("caption_zh") or "")
    text = "\n".join(p for p in parts if p)
    return text[:MAX_CHARS]


def prompt(paper: dict, target: str) -> str:
    name = langs.prompt_name(target)
    meta = paper.get("meta") or {}
    return (  # i18n-ok: 给模型的提示词
        f"下面是一篇學術論文的原文（題目：{meta.get('title_en') or meta.get('title_zh') or ''}）。"  # i18n-ok
        "請找出這篇研究的研究變數，標明每個變數的角色。一個變數是哪一種，不是看它本身，而是看它在這篇的研究架構裡扮演什麼角色：\n"  # i18n-ok
        "- iv：自變數 X（原因、前因、預測變數）——回答「什麼影響 Y？」；在架構圖是箭頭起點。SEM／路徑分析裡沒有任何箭頭指向的外生變數也算 iv\n"  # i18n-ok
        "- dv：依變數 Y（結果）——回答「被影響的是什麼？」；在架構圖是箭頭終點，模型等號左邊\n"  # i18n-ok
        "- med：中介變數 M——回答「X 怎麼（how／why）影響 Y？」，夾在中間：X → M → Y，對 X 是結果、對 Y 是原因（例如 TPB 的意願）\n"  # i18n-ok
        "- mod：調節變數 W（干擾變數）——回答「什麼時候、對誰（when／for whom）X 對 Y 的效果比較強或比較弱？」；箭頭指向 X→Y 那條線，模型裡以交互作用項 X × W 出現\n"  # i18n-ok
        "- ctrl：控制變數（含共變數 covariate）——回答「扣掉這些其他解釋之後，X 還有效嗎？」；也指向 Y，但不是研究重點\n"  # i18n-ok
        "判斷要點：中介問「為什麼／怎麼」，調節問「何時／對誰」，控制問「是不是別的原因」。"  # i18n-ok
        "被調節的中介（moderated mediation）裡，調節中介路徑的那個是 mod、中介路徑上的是 med。"  # i18n-ok
        "混淆變數（同時影響 X 和 Y、發生在 X 之前）不是中介；作者把它放進模型當控制時算 ctrl。"  # i18n-ok
        "只列作者在研究架構、假設、模型或迴歸式裡真的使用的變數；同一個變數在不同假設裡角色不同時，以研究架構圖或主要模型為準。"  # i18n-ok
        "不是實證研究、沒有這類變數時，回傳空的 variables。\n"  # i18n-ok
        f"每個變數給：role、en（原文全名）、zh（{name}譯名，與學界常用譯法一致）、abbr（文中用的縮寫，沒有就留空）、"  # i18n-ok
        "terms（這個變數在原文和譯文裡會出現的其他寫法，例如單數複數、簡稱、構面名稱；不要放太籠統、會誤標其他東西的詞）；"  # i18n-ok
        "hyp（對應的假設編號，例如自變數的主效果 H1、調節 H2；沒有就留空）；"  # i18n-ok
        "調節變數另給 path，寫它調節哪一條路徑：iv-dv（自變數→依變數，最常見）、iv-med（自變數→中介）、med-dv（中介→依變數）。\n"  # i18n-ok
        "只輸出一個 JSON 物件，不要任何別的文字：\n"  # i18n-ok
        '{"variables": [{"role": "iv", "en": "Perceived behavioral control", "zh": "知覺行為控制", "abbr": "PBC", "terms": ["behavioral control"]}, '  # i18n-ok
        '{"role": "dv", "en": "Adoption intention", "zh": "採用意願", "abbr": "", "terms": ["intention to adopt", "採用意圖"]}, '  # i18n-ok
        '{"role": "mod", "en": "Farm size", "zh": "農場規模", "abbr": "", "terms": [], "hyp": "H4", "path": "iv-dv"}]}\n\n'  # i18n-ok
        "===== 論文原文 =====\n" + _text(paper)  # i18n-ok
    )


def extract(ws, cfg: dict, cancel=None, meter=None) -> dict:
    """请模型找出研究变数，写回 paper.json 的 variables。返回 variables。"""
    key = str(ws.root)
    with _lock:
        if key in _busy:
            raise ValueError(tr("正在找这篇的研究变数"))
        _busy.add(key)
    try:
        paper = ws.load("paper") or {}
        if not paper.get("blocks"):
            raise ValueError(tr("这篇还没有内容"))
        target = langs.of_paper(paper.get("meta"))
        ecfg = engines.for_translation(copy.deepcopy(cfg))
        text = engines.run(ecfg, prompt(paper, target), ws.root, None, cancel, meter, json_mode=True)
        items = normalize(engines.parse_json(text))
        if target == "zh-TW":
            from .traditional import convert
            for v in items:
                v["zh"] = convert(v["zh"])
                v["terms"] = list(dict.fromkeys(convert(t) if re.search(r"[一-鿿]", t) else t for t in v["terms"]))  # i18n-ok: 比对汉字
        result = {"items": items, "model": engines.engine_name(ecfg.get("engine")), "at": time.strftime("%Y-%m-%dT%H:%M:%S")}

        def apply(p):
            p["variables"] = result
            return p
        ws.update("paper", apply)
        return result
    finally:
        with _lock:
            _busy.discard(key)
