"""论文简报：请模型把整篇论文整理成报告用的投影片大纲（JSON），再排成 PowerPoint（.pptx）。

版式照 Ayla 课堂报告用的那套：浅灰底、左侧淡蓝直条写章节编号与页码、金褐色小标、衬线粗体标题、
淡蓝／米色圆角卡片、底部写资料出处页码；每页附讲稿（备忘稿）。原文的图（截图）和表（重排成表格）照放。
"""
from __future__ import annotations

import base64
import copy
import io
import re
import threading

from . import engines, langs
from .i18n import tr

_lock = threading.Lock()
_busy: set[str] = set()
MAX_CHARS = 60000

# 配色（照报告简报的 deck.css）
BG, SIDE, GOLD, INK, BLUE, MUTED, CARD, WARM, PLAIN, RULE, FOOT, GOLDL, CREAM = (
    "F6F7F5", "DCE5EC", "96662C", "1F2D38", "5E7C93", "4A5A67", "EBF0F3", "F1E8D8", "FDFDFB", "D6DEE4", "7A8893", "C99A55", "FBF3E4")
SANS, SERIF = "Microsoft JhengHei", "Georgia"  # i18n-ok: 字体名称


def _clean(s) -> str:
    s = str(s or "").replace("‖", "")
    s = re.sub(r"\*\*|__|`", "", s)
    s = re.sub(r"\$([^$]{1,80})\$", r"\1", s)
    return s.strip()


def _source(paper: dict) -> tuple[str, list[dict], list[dict]]:
    """送给模型的原文：标上页码；图和表列出 id 让模型引用。"""
    parts, figs, tabs, page = [], [], [], None
    for b in paper.get("blocks", []):
        if b.get("page") and b.get("page") != page:
            page = b["page"]
            parts.append(f"〔第 {page} 頁〕")  # i18n-ok: 给模型的原文标记
        t = b.get("type")
        if t == "heading":
            parts.append("\n## " + _clean(b.get("en") or b.get("zh")))
        elif t in ("para", "list"):
            text = b.get("en") or b.get("zh") or " ".join(i.get("en") or i.get("zh") or "" for i in b.get("items") or [])
            parts.append(_clean(text))
        elif t == "math":
            parts.append(_clean(b.get("tex") or b.get("en") or ""))
        elif t == "figure" and b.get("src"):
            figs.append(b)
            parts.append(f"[FIGURE id={b.get('id')}] " + _clean(b.get("caption_en") or b.get("caption_zh")))
        elif t == "table" and (b.get("head") or b.get("rows")):
            tabs.append(b)
            parts.append(f"[TABLE id={b.get('id')}] " + _clean(b.get("caption_en") or b.get("caption_zh")))
    return "\n".join(p for p in parts if p)[:MAX_CHARS], figs, tabs


def prompt(paper: dict, target: str, text: str, has_framework: bool) -> str:
    name = langs.prompt_name(target)
    meta = paper.get("meta") or {}
    return (  # i18n-ok: 给模型的提示词
        f"下面是一篇學術論文的原文（題目：{meta.get('title_en') or meta.get('title_zh') or ''}）。請幫研究生做一份課堂報告用的投影片，"  # i18n-ok
        f"內容用{name}寫，專有名詞第一次出現附英文。要求：內容完整（研究背景、缺口、研究問題、理論與假設、研究方法與樣本、變數衡量、主要結果、結論、貢獻、限制），"  # i18n-ok
        "文字以中文為主、資訊量足夠但每張卡片不要超過 60 字；每張投影片都要有講稿（speaker，口語、100–200 字）；"  # i18n-ok
        "foot 寫這頁內容的出處頁碼，例如「資料：作者 (年份), pp. 3–4。」（原文裡〔第 N 頁〕標的是頁碼）；不要編造原文沒有的數字。\n"  # i18n-ok
        "共 14–22 張，分 4–6 個部分（section 從 1 開始編號；封面、大綱、參考文獻、致謝的 section 是 0）。每張投影片選一種 kind：\n"  # i18n-ok
        "- cover：封面，title 放原文題目，sub 放中文題目，authors 放「作者 (年份). 期刊, 卷, 頁.」\n"  # i18n-ok
        "- outline：大綱，cards 每個部分一張（head 部分名稱，text 一句說明）\n"  # i18n-ok
        "- cards：2–6 張重點卡片（head、text；最重要的一張 warm: true）\n"  # i18n-ok
        "- flow：研究流程或因果鏈，steps 3–6 步（head、text），會畫成由左到右的箭頭\n"  # i18n-ok
        "- key：一句核心主張 statement，再加 2–4 張 cards 補充\n"  # i18n-ok
        "- figure：放原文的圖，figure 填 [FIGURE id=…] 的 id，cards 2–3 張解讀\n"  # i18n-ok
        "- table：放原文的表，table 填 [TABLE id=…] 的 id，callout 一句話點出該看哪個數字\n"  # i18n-ok
        + ("- framework：放研究架構圖（程式會畫），cards 2–4 張說明假設\n" if has_framework else "")  # i18n-ok
        + "- refs：參考文獻，bullets 列這份報告提到的主要文獻（照原文參考文獻寫，不要編造）\n"  # i18n-ok
        "- thanks：致謝頁\n"  # i18n-ok
        "原文的每張重要圖表都要放（figure／table），研究架構與假設一定要有一頁。\n"  # i18n-ok
        "每張投影片的欄位：kind、section、eyebrow（「第一部分｜English keyword」這種小標）、title（標題，20 字內）、sub（副標，一句話，可省略）、"  # i18n-ok
        "cards、steps、bullets、statement、figure、table、callout、foot、speaker。\n"  # i18n-ok
        '只輸出一個 JSON 物件，不要任何別的文字：{"sections": ["背景與研究問題", "…"], "slides": [{"kind": "cover", "section": 0, "title": "…", "sub": "…", "authors": "…", "speaker": "…"}, '  # i18n-ok
        '{"kind": "cards", "section": 1, "eyebrow": "第一部分｜Background", "title": "…", "sub": "…", "cards": [{"head": "…", "text": "…"}, {"head": "…", "text": "…", "warm": true}], "foot": "資料：…", "speaker": "…"}]}\n\n'  # i18n-ok
        "===== 論文原文 =====\n" + text  # i18n-ok
    )


# ---------- 排版 ----------
def _rgb(h):
    from pptx.dml.color import RGBColor
    return RGBColor.from_string(h)


def _box(slide, x, y, w, h, fill=None, line=None, radius=None):
    from pptx.enum.shapes import MSO_SHAPE
    from pptx.util import Emu
    shape = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE if radius else MSO_SHAPE.RECTANGLE, Emu(x), Emu(y), Emu(w), Emu(h))
    if radius:
        shape.adjustments[0] = radius
    if fill:
        shape.fill.solid()
        shape.fill.fore_color.rgb = _rgb(fill)
    else:
        shape.fill.background()
    if line:
        shape.line.color.rgb = _rgb(line)
        shape.line.width = 9525
    else:
        shape.line.fill.background()
    _plain(shape)
    return shape


def _plain(shape):
    """拿掉预设样式（阴影、外框）：颜色都由上面直接指定。"""
    from pptx.oxml.ns import qn
    st = shape._element.find(qn("p:style"))
    if st is not None:
        shape._element.remove(st)


def _text(slide, x, y, w, h, runs, size=15, color=INK, bold=False, serif=False, align="l", anchor="t", spacing=1.25):
    """runs：字串，或 [(字串, {size, color, bold, serif}), …]；"\\n" 分段。"""
    from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
    from pptx.util import Emu, Pt
    tb = slide.shapes.add_textbox(Emu(x), Emu(y), Emu(w), Emu(h))
    tf = tb.text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    tf.vertical_anchor = {"t": MSO_ANCHOR.TOP, "m": MSO_ANCHOR.MIDDLE, "b": MSO_ANCHOR.BOTTOM}[anchor]
    if isinstance(runs, str):
        runs = [(runs, {})]
    first = True
    for chunk, style in runs:
        for k, line in enumerate(str(chunk).split("\n")):
            if k > 0 or first:
                p = tf.paragraphs[0] if first else tf.add_paragraph()
                first = False
                p.alignment = {"l": PP_ALIGN.LEFT, "c": PP_ALIGN.CENTER, "r": PP_ALIGN.RIGHT}[align]
                p.line_spacing = spacing
            r = p.add_run()
            r.text = line
            f = r.font
            f.size = Pt(style.get("size", size))
            f.bold = style.get("bold", bold)
            f.color.rgb = _rgb(style.get("color", color))
            face = SERIF if style.get("serif", serif) else SANS
            f.name = face
            rpr = r._r.get_or_add_rPr()
            for tag in ("a:ea", "a:cs"):
                el = rpr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}" + tag.split(":")[1])
                if el is None:
                    from pptx.oxml.ns import qn
                    el = rpr.makeelement(qn(tag), {})
                    rpr.append(el)
                el.set("typeface", SANS)
    return tb


def _units(s: str) -> float:
    return sum(1 if ord(c) > 0x2e80 else 0.55 for c in str(s))


def _fit(texts, w_emu, h_emu, big=17, small=11, spacing=1.35):
    """估计字级：每段文字在宽 w、高 h 的框里放得下的最大字级（点）。"""
    w_pt, h_pt = w_emu / 12700, h_emu / 12700
    for size in range(big, small - 1, -1):
        lines = sum(max(1, -(-_units(t) * size // max(1, w_pt))) for t in texts)
        if lines * size * spacing <= h_pt:
            return size
    return small


IN = 914400
PX = 13.333 * IN / 1920  # 以 1920×1080 的设计稿换算


def px(v):
    return int(v * PX)


class Deck:
    def __init__(self, paper: dict, spec: dict, root, framework_png: bytes | None):
        from pptx import Presentation
        from pptx.util import Emu
        self.paper, self.spec, self.root, self.fw = paper, spec, root, framework_png
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = Emu(px(1920)), Emu(px(1080))
        self.blank = self.prs.slide_layouts[6]
        self.blocks = {b.get("id"): b for b in paper.get("blocks", [])}
        self.n = 0

    def _base(self, s: dict, cover=False):
        slide = self.prs.slides.add_slide(self.blank)
        self.n += 1
        _box(slide, 0, 0, px(1920), px(1080), BG)
        if not cover:
            _box(slide, 0, 0, px(96), px(1080), SIDE)
            _text(slide, 0, px(84), px(96), px(60), f"{int(s.get('section') or 0):02d}", size=20, color=GOLD, bold=True, serif=True, align="c")
            _text(slide, 0, px(990), px(96), px(40), str(self.n), size=12, color=BLUE, align="c")
        if s.get("speaker"):
            slide.notes_slide.notes_text_frame.text = _clean(s["speaker"])
        return slide

    def _head(self, slide, s) -> int:
        """小标、标题、副标；回传内容区的起点 y（px）。"""
        y = 88
        if s.get("eyebrow"):
            _text(slide, px(200), px(y), px(1590), px(40), _clean(s["eyebrow"]), size=13, color=GOLD, bold=True)
            y += 46
        _text(slide, px(200), px(y), px(1590), px(80), _clean(s.get("title")), size=28, color=INK, bold=True, serif=True)
        y += 82
        if s.get("sub"):
            _text(slide, px(200), px(y), px(1590), px(50), _clean(s["sub"]), size=16, color=BLUE)
            y += 56
        if s.get("foot"):
            _text(slide, px(200), px(1000), px(1592), px(40), _clean(s["foot"]), size=12, color=FOOT)
        return y + 24

    def _cards(self, slide, cards, x, y, w, h, cols=None, numbered=False):
        cards = [c for c in cards if isinstance(c, dict)][:6]
        if not cards:
            return
        n = len(cards)
        cols = cols or (n if n <= 3 else (2 if n == 4 else 3))
        rows = -(-n // cols)
        gap = 28
        cw, ch = (w - gap * (cols - 1)) / cols, (h - gap * (rows - 1)) / rows
        heads = [_clean(c.get("head")) for c in cards]
        bodies = [_clean(c.get("text")) for c in cards]
        extra = 110 + (60 if numbered else 0)
        body = _fit(bodies, px(cw - 72), px(ch - extra), big=17, small=11)
        # 卡片高度跟着字（不留一大片空白），整组在可用的区域里垂直置中
        lines = max(max(1, -(-_units(t) * body // max(1, (cw - 72) / 2))) if t else 0 for t in bodies)
        need = max(150, lines * body * 1.35 * 2 + extra)
        if need < ch:
            y += (h - (need * rows + gap * (rows - 1))) / 2
            ch = need
        for i, c in enumerate(cards):
            cx, cy = x + (i % cols) * (cw + gap), y + (i // cols) * (ch + gap)
            _box(slide, px(cx), px(cy), px(cw), px(ch), WARM if c.get("warm") else CARD, radius=0.06)
            runs = []
            if numbered:
                runs.append((f"{i + 1:02d}\n", {"size": 24, "bold": True, "color": GOLD, "serif": True}))
            runs.append((heads[i] + ("\n" if bodies[i] else ""), {"size": 17, "bold": True, "color": "2C4356"}))
            if bodies[i]:
                runs.append((bodies[i], {"size": body, "color": INK}))
            _text(slide, px(cx + 36), px(cy + 24), px(cw - 72), px(ch - 48), runs, anchor="m", spacing=1.3)

    def _image(self, slide, src: bytes, x, y, w, h):
        from PIL import Image
        from pptx.util import Emu
        im = Image.open(io.BytesIO(src))
        iw, ih = im.size
        scale = min(w / iw, h / ih)
        dw, dh = iw * scale, ih * scale
        buf = io.BytesIO()
        im.convert("RGB").save(buf, "PNG")
        buf.seek(0)
        _box(slide, px(x), px(y), px(w), px(h), PLAIN, line=RULE, radius=0.03)
        slide.shapes.add_picture(buf, Emu(px(x + (w - dw) / 2)), Emu(px(y + (h - dh) / 2)), Emu(px(dw)), Emu(px(dh)))

    # ---- 各种投影片 ----
    def cover(self, s):
        slide = self._base(s, cover=True)
        meta = self.paper.get("meta") or {}
        # 右边的抽象图：圆、三道拱、金线（浅色，不用深色底）
        from pptx.enum.shapes import MSO_SHAPE
        from pptx.util import Emu
        def oval(x, y, w, h, color):
            o = slide.shapes.add_shape(MSO_SHAPE.OVAL, Emu(px(x)), Emu(px(y)), Emu(px(w)), Emu(px(h)))
            o.fill.solid(); o.fill.fore_color.rgb = _rgb(color); o.line.fill.background(); _plain(o)
        oval(1350, 160, 560, 560, "ECF0F3")
        for x, top, w, color in ((1380, 470, 180, SIDE), (1550, 400, 200, "C9D6E0"), (1740, 480, 170, SIDE)):
            _box(slide, px(x), px(top), px(w), px(760 - top), color, radius=0.5)
            _box(slide, px(x), px(top + w / 2), px(w), px(760 - top - w / 2), color)
        _box(slide, px(1300), px(760), px(620), px(26), "9DB2C2", radius=0.3)
        _box(slide, px(1330), px(786), px(560), px(294), "E2E9EE")
        _box(slide, px(128), px(178), px(80), px(6), GOLDL)
        title = _clean(s.get("title") or meta.get("title_en"))
        # 题目、中文题目、出处、报告人放在同一个文字框里往下排，题目再长也不会叠在一起
        _text(slide, px(128), px(210), px(1120), px(760), [
            (title + "\n", {"size": 32 if _units(title) < 80 else 26, "bold": True, "serif": True, "color": INK}),
            (_clean(s.get("sub") or meta.get("title_zh")) + "\n", {"size": 20, "bold": True, "serif": True, "color": GOLD}),
            (_clean(s.get("authors")) + "\n\n", {"size": 14, "color": MUTED}),
            (tr("报告人："), {"size": 17, "bold": True, "color": INK})], spacing=1.3)

    def outline(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        cards = s.get("cards") or [{"head": t, "text": ""} for t in self.spec.get("sections") or []]
        self._cards(slide, cards, 200, y, 1592, 960 - y, numbered=True)

    def cards(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        self._cards(slide, s.get("cards") or [{"head": "", "text": t} for t in s.get("bullets") or []], 200, y, 1592, 960 - y)

    def key(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        st = _clean(s.get("statement"))
        if st:
            _box(slide, px(200), px(y), px(1592), px(150), SIDE, radius=0.08)
            _text(slide, px(240), px(y + 20), px(1512), px(110), st, size=_fit([st], px(1512), px(110), 20, 14), color=INK, bold=True, anchor="m")
            y += 180
        self._cards(slide, s.get("cards") or [], 200, y, 1592, 960 - y)

    def flow(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        steps = [c for c in s.get("steps") or s.get("cards") or [] if isinstance(c, dict)][:6]
        if not steps:
            return
        n, arrow = len(steps), 56
        cw = (1592 - arrow * (n - 1)) / n
        texts = [_clean(c.get("text")) for c in steps]
        body = _fit(texts, px(cw - 48), px(min(520, 960 - y) - 170), 17, 11)
        lines = max(max(1, -(-_units(t) * body // max(1, (cw - 48) / 2))) for t in texts)
        h = min(520, 960 - y, max(240, lines * body * 1.35 * 2 + 190))  # 高度跟着字
        top = y + (960 - y - h) / 2
        from pptx.enum.shapes import MSO_SHAPE
        from pptx.util import Emu
        for i, c in enumerate(steps):
            x = 200 + i * (cw + arrow)
            _box(slide, px(x), px(top), px(cw), px(h), WARM if i == n - 1 else CARD, radius=0.06)
            _text(slide, px(x + 24), px(top + 24), px(cw - 48), px(h - 48),
                  [(f"{i + 1}\n", {"size": 24, "bold": True, "color": GOLD, "serif": True}), (_clean(c.get("head")) + "\n", {"size": 17, "bold": True, "color": "2C4356"}),
                   (_clean(c.get("text")), {"size": body})], anchor="m")
            if i < n - 1:
                a = slide.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, Emu(px(x + cw + 10)), Emu(px(top + h / 2 - 16)), Emu(px(arrow - 20)), Emu(px(32)))
                a.fill.solid(); a.fill.fore_color.rgb = _rgb("9DB2C2"); a.line.fill.background(); _plain(a)

    def figure(self, s):
        b = self.blocks.get(s.get("figure"))
        path = self.root / b["src"] if b and b.get("src") else None
        if not path or not path.is_file():
            return self.cards(s)
        slide = self._base(s)
        y = self._head(slide, s)
        cards = [c for c in s.get("cards") or [] if isinstance(c, dict)]
        w = 1592 if not cards else 1000
        self._image(slide, path.read_bytes(), 200, y, w, 960 - y - 50)
        cap = _clean(b.get("caption_zh") or b.get("caption_en"))
        _text(slide, px(200), px(960 - 42), px(w), px(40), cap, size=12, color=MUTED, align="c")
        if cards:
            self._cards(slide, cards, 1228, y, 564, 960 - y, cols=1)

    def framework(self, s):
        if not self.fw:
            return self.cards(s)
        slide = self._base(s)
        y = self._head(slide, s)
        cards = [c for c in s.get("cards") or [] if isinstance(c, dict)]
        w = 1592 if not cards else 1060
        self._image(slide, self.fw, 200, y, w, 960 - y)
        if cards:
            self._cards(slide, cards, 1288, y, 504, 960 - y, cols=1)

    def table(self, s):
        b = self.blocks.get(s.get("table"))
        if not b:
            return self.cards(s)
        slide = self._base(s)
        y = self._head(slide, s)
        head = [[_clean(c) for c in r] for r in (b.get("head") or [])]
        rows = [[_clean(c) for c in r] for r in (b.get("rows") or [])]
        allr = head + rows
        if not allr:
            return
        callout = _clean(s.get("callout"))
        avail = 960 - y - (110 if callout else 0) - 40
        maxr = max(4, int(avail // 40))
        more = len(allr) > maxr
        allr = allr[:maxr]
        cols = max(len(r) for r in allr)
        from pptx.util import Emu, Pt
        rh = min(66, avail / len(allr))
        size = max(9, min(16, int(rh * 0.36)))
        shape = slide.shapes.add_table(len(allr), cols, Emu(px(200)), Emu(px(y)), Emu(px(1592)), Emu(px(rh * len(allr))))
        t = shape.table
        tbl_pr = shape._element.graphic.graphicData.tbl.tblPr
        tbl_pr.set("bandRow", "0"); tbl_pr.set("firstRow", "0")
        style = tbl_pr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}tableStyleId")
        if style is not None:
            style.text = "{5940675A-B579-460E-94D1-54222C63F5DA}"  # 无样式、有细格线
        widths = [max(_units(r[c]) if c < len(r) else 0 for r in allr) + 2 for c in range(cols)]
        total = sum(widths)
        for c in range(cols):
            t.columns[c].width = Emu(px(1592 * widths[c] / total))
        for r, row in enumerate(allr):
            t.rows[r].height = Emu(px(rh))
            for c in range(cols):
                cell = t.cell(r, c)
                cell.text = row[c] if c < len(row) else ""
                cell.margin_left = cell.margin_right = Emu(px(12))
                cell.margin_top = cell.margin_bottom = Emu(px(4))
                cell.fill.solid()
                cell.fill.fore_color.rgb = _rgb(SIDE if r < len(head) else (PLAIN if r % 2 else BG))
                for p in cell.text_frame.paragraphs:
                    for run in p.runs:
                        run.font.size = Pt(size)
                        run.font.name = SANS
                        run.font.bold = r < len(head)
                        run.font.color.rgb = _rgb(INK)
        cap = _clean(b.get("caption_zh") or b.get("caption_en")) + (tr("（列数较多，只列前 {n} 列，完整表格见原文）", n=maxr) if more else "")
        ty = y + rh * len(allr) + 12
        _text(slide, px(200), px(ty), px(1592), px(36), cap, size=12, color=MUTED)
        if callout:
            _box(slide, px(200), px(ty + 50), px(1592), px(80), CREAM, line=GOLDL, radius=0.1)
            _text(slide, px(232), px(ty + 58), px(1530), px(64), callout, size=15, color=GOLD, bold=True, anchor="m")

    def refs(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        items = [_clean(x) for x in s.get("bullets") or []][:14]
        size = _fit(items, px(1592), px(960 - y), 14, 10, spacing=1.45)
        _text(slide, px(200), px(y), px(1592), px(960 - y), "\n".join(items), size=size, color="2C4356", spacing=1.45)

    def thanks(self, s):
        slide = self._base(s, cover=True)
        _box(slide, px(128), px(420), px(80), px(6), GOLDL)
        _text(slide, px(128), px(450), px(1600), px(140), _clean(s.get("title")) or tr("谢谢聆听"), size=40, color=INK, bold=True, serif=True)
        if s.get("sub"):
            _text(slide, px(128), px(600), px(1600), px(80), _clean(s["sub"]), size=18, color=BLUE)

    def build(self) -> bytes:
        for s in self.spec.get("slides") or []:
            if not isinstance(s, dict):
                continue
            getattr(self, str(s.get("kind") or "cards"), self.cards)(s)
        buf = io.BytesIO()
        self.prs.save(buf)
        return buf.getvalue()


def build(paper: dict, spec: dict, root, framework_png: bytes | None = None) -> bytes:
    return Deck(paper, spec, root, framework_png).build()


def _spec_path(ws):
    return ws.root / "slides.json"


def load(ws) -> dict | None:
    from .store import read_json
    return read_json(_spec_path(ws), None)


def save(ws, spec: dict) -> dict:
    """存使用者在阅读器里改过的简报（整份大纲）。"""
    from .store import write_json_atomic
    if not isinstance(spec, dict) or not isinstance(spec.get("slides"), list):
        raise ValueError(tr("简报内容不正确"))
    spec["slides"] = [x for x in spec["slides"] if isinstance(x, dict)][:60]
    write_json_atomic(_spec_path(ws), spec)
    return spec


class _Busy:
    def __init__(self, ws):
        self.key = str(ws.root)

    def __enter__(self):
        with _lock:
            if self.key in _busy:
                raise ValueError(tr("这篇的简报正在做"))
            _busy.add(self.key)

    def __exit__(self, *exc):
        with _lock:
            _busy.discard(self.key)


def _ask(ws, cfg, text_prompt, cancel=None, meter=None):
    paper = ws.load("paper") or {}
    target = langs.of_paper(paper.get("meta"))
    ecfg = engines.for_translation(copy.deepcopy(cfg))
    raw = engines.parse_json(engines.run(ecfg, text_prompt, ws.root, None, cancel, meter, json_mode=True))
    if target == "zh-TW" and raw is not None:
        from .traditional import convert
        raw = _convert(raw, convert)
    return raw


def generate(ws, cfg: dict, has_framework: bool = True, cancel=None, meter=None) -> dict:
    """请模型把整篇排成简报大纲，存进 slides.json。"""
    with _Busy(ws):
        paper = ws.load("paper") or {}
        if not paper.get("blocks"):
            raise ValueError(tr("这篇还没有内容"))
        text, _, _ = _source(paper)
        raw = _ask(ws, cfg, prompt(paper, langs.of_paper(paper.get("meta")), text, has_framework), cancel, meter)
        if not isinstance(raw, dict) or not raw.get("slides"):
            raise ValueError(tr("AI 没有给出简报大纲，请再试一次"))
        return save(ws, {"sections": raw.get("sections") or [], "slides": raw["slides"]})


def revise(ws, cfg: dict, instruction: str, index: int | None = None, cancel=None, meter=None) -> dict:
    """照使用者的话改简报：index 给了就只改那一页，没给就改整份。"""
    instruction = str(instruction or "").strip()[:2000]
    if not instruction:
        raise ValueError(tr("请写下要怎么改"))
    with _Busy(ws):
        paper = ws.load("paper") or {}
        spec = load(ws)
        if not spec:
            raise ValueError(tr("还没有简报，请先生成"))
        text, _, _ = _source(paper)
        name = langs.prompt_name(langs.of_paper(paper.get("meta")))
        one = index is not None and 0 <= int(index) < len(spec["slides"])
        import json as _json
        current = _json.dumps(spec["slides"][int(index)] if one else spec, ensure_ascii=False)
        ask = (  # i18n-ok: 给模型的提示词
            f"你在幫研究生修改課堂報告投影片，內容用{name}。投影片的 JSON 格式和原本一樣（kind、section、eyebrow、title、sub、cards、steps、bullets、statement、figure、table、callout、foot、speaker；"  # i18n-ok
            "kind 可用 cover、outline、cards、flow、key、figure、table、framework、refs、thanks；figure／table 填原文 [FIGURE id=…]／[TABLE id=…] 的 id）。"  # i18n-ok
            "不要編造原文沒有的數字；沒被要求改的內容保持不變。\n"  # i18n-ok
            + (f"目前這一頁（第 {int(index) + 1} 頁）：\n{current}\n\n修改要求：{instruction}\n\n"  # i18n-ok
               "只輸出一個 JSON 物件：{\"slides\": [改好的這一頁]}；如果要求是把這頁拆成幾頁，就放幾頁。\n\n" if one else  # i18n-ok
               f"目前整份簡報：\n{current}\n\n修改要求：{instruction}\n\n只輸出一個 JSON 物件：{{\"sections\": […], \"slides\": [整份改好的投影片]}}。\n\n")  # i18n-ok
            + "===== 論文原文 =====\n" + text  # i18n-ok
        )
        raw = _ask(ws, cfg, ask, cancel, meter)
        new = raw.get("slides") if isinstance(raw, dict) else None
        if not isinstance(new, list) or not new:
            raise ValueError(tr("AI 没有给出修改后的投影片，请再试一次"))
        spec = load(ws) or spec  # 等 AI 的时候使用者可能又改了别页
        if one:
            spec["slides"][int(index):int(index) + 1] = [x for x in new if isinstance(x, dict)]
        else:
            spec = {"sections": raw.get("sections") or spec.get("sections") or [], "slides": new}
        return save(ws, spec)


def export(ws, framework_png: bytes | None = None) -> tuple[str, bytes]:
    paper = ws.load("paper") or {}
    spec = load(ws)
    if not spec:
        raise ValueError(tr("还没有简报，请先生成"))
    meta = paper.get("meta") or {}
    name = re.sub(r'[\\/:*?"<>|]', "", meta.get("short_zh") or meta.get("title_en") or "paper")[:60]
    return name + tr("-简报.pptx"), build(paper, spec, ws.root, framework_png)


def _convert(obj, convert):
    if isinstance(obj, str):
        return convert(obj)
    if isinstance(obj, list):
        return [_convert(x, convert) for x in obj]
    if isinstance(obj, dict):
        return {k: (v if k in ("kind", "figure", "table") else _convert(v, convert)) for k, v in obj.items()}
    return obj


def decode_png(data: str | None) -> bytes | None:
    if not data:
        return None
    try:
        return base64.b64decode(str(data).split(",", 1)[-1])
    except Exception:  # noqa: BLE001
        return None
