"""论文简报：请模型把整篇论文整理成报告用的投影片大纲（JSON），再排成 PowerPoint（.pptx）。

版式参考同学（鄭芳旻）的课堂报告：白底、顶端一条石板蓝细条、小型大写的章节小标、Times 粗体标题（中文微软正黑体），
白底细框或淡青绿底、左边一道深青色线的卡片，编号条列一行白一行淡青绿；底部细线，左边写出处、右边页码。全部浅色，不用深色底。每页附讲稿（备忘稿）。原文的图（截图）和表（重排成表格）照放。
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
# 色调（全部浅色底）：bg 底色、bar 顶端细条、acc 重点色、ink 字、muted 副标、tint 淡底、card 卡片、rule 框线、foot 页尾字、line 页尾线
THEMES = {
    "teal": ("F7F7F4", "3F5B6E", "3E6670", "22313C", "6B7780", "E3EBE9", "FFFFFF", "D5DDE2", "8A949B", "CFD8DC"),   # 青灰（预设，参考鄭芳旻）
    "navy": ("F6F7F9", "1F3A5F", "2E5A88", "1C2733", "5F6B7A", "E2EAF3", "FFFFFF", "D3DCE6", "8792A0", "CDD6E0"),   # 藏青
    "sand": ("FAF7F1", "7A5C3E", "9A6B3F", "2E2721", "7A6E62", "F1E7D8", "FFFFFF", "E3D8C8", "9A8F84", "DDD2C2"),   # 米褐
    "sage": ("F6F8F4", "4D6B4F", "5E7F5A", "222B22", "687363", "E4ECDF", "FFFFFF", "D4DDCE", "8B9585", "CBD5C5"),   # 鼠尾草绿
    "plum": ("F8F6F8", "5B4466", "7A5A86", "2A2230", "706878", "ECE4F0", "FFFFFF", "DDD3E2", "958C9B", "D6CCDC"),   # 灰紫
    "mono": ("FAFAFA", "333333", "555555", "1A1A1A", "6E6E6E", "EDEDED", "FFFFFF", "D9D9D9", "8F8F8F", "D0D0D0"),   # 黑白灰
}
BG, BAR, ACC, INK, MUTED, TINT, CARD, RULE, FOOT, LINE = THEMES["teal"]
SANS, SERIF = "Microsoft JhengHei", "Times New Roman"  # i18n-ok: 字体名称（中文微软正黑体、英文 Times）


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
        "- list：編號條列 3–7 項（items：head 短標、text 一句說明），適合文獻、樣本、變數衡量、研究限制\n"  # i18n-ok
        "- key：一句核心主張 statement，再加 2–4 張 cards 補充\n"  # i18n-ok
        "- figure：放原文的圖，figure 填 [FIGURE id=…] 的 id，cards 2–3 張解讀\n"  # i18n-ok
        "- table：放原文的表，table 填 [TABLE id=…] 的 id，callout 一句話點出該看哪個數字\n"  # i18n-ok
        + ("- framework：放研究架構圖（程式會畫），cards 2–4 張說明假設\n" if has_framework else "")  # i18n-ok
        + "- refs：參考文獻，bullets 列這份報告提到的主要文獻（照原文參考文獻寫，不要編造）\n"  # i18n-ok
        "- thanks：致謝頁\n"  # i18n-ok
        "原文的每張圖和表都要各放一頁（figure／table，程式會放原文的截圖，不要自己重打表格內容），研究架構與假設一定要有一頁。\n"  # i18n-ok
        "每張投影片的欄位：kind、section、eyebrow（「第一部分｜English keyword」這種小標）、title（標題，20 字內）、sub（副標，一句話，可省略）、"  # i18n-ok
        "cards、steps、bullets、statement、figure、table、callout、foot、speaker。\n"  # i18n-ok
        '只輸出一個 JSON 物件，不要任何別的文字（cite 是每頁底部的出處，寫「作者 (年份). 題目. 期刊.」）：{"cite": "…", "sections": ["背景與研究問題", "…"], "slides": [{"kind": "cover", "section": 0, "title": "…", "sub": "…", "authors": "…", "speaker": "…"}, '  # i18n-ok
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
            f.name = SERIF  # 英文一律 Times New Roman，中文用微软正黑体（下面的 ea）
            rpr = r._r.get_or_add_rPr()
            for tag in ("a:ea", "a:cs"):
                el = rpr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}" + tag.split(":")[1])
                if el is None:
                    from pptx.oxml.ns import qn
                    el = rpr.makeelement(qn(tag), {})
                    rpr.append(el)
                el.set("typeface", SANS)
    return tb


def _mix(color: str, amount: float) -> str:
    """颜色和白色混合（amount 是原色的比例），封面抽象图跟着色调变。"""
    c = [int(color[i:i + 2], 16) for i in (0, 2, 4)]
    return "".join(f"{round(v * amount + 255 * (1 - amount)):02X}" for v in c)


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
    def __init__(self, paper: dict, spec: dict, root, framework_png: bytes | None, tables: dict | None = None):
        from pptx import Presentation
        from pptx.util import Emu
        self.paper, self.spec, self.root, self.fw = paper, spec, root, framework_png
        self.prs = Presentation()
        self.prs.slide_width, self.prs.slide_height = Emu(px(1920)), Emu(px(1080))
        self.blank = self.prs.slide_layouts[6]
        self.blocks = {b.get("id"): b for b in paper.get("blocks", [])}
        self.n = 0
        self.tables = tables or {}  # 表 id → 原文表格截图（相对路径）
        self.cite = _clean(spec.get("cite"))  # 每页底部的出处（AI 给的「作者 (年份). 题目.」）

    def _base(self, s: dict, cover=False):
        slide = self.prs.slides.add_slide(self.blank)
        self.n += 1
        _box(slide, 0, 0, px(1920), px(1080), BG if not cover else "FFFFFF")
        _box(slide, 0, 0, px(1920), px(14), BAR)  # 顶端细条
        if not cover:
            _box(slide, px(120), px(1006), px(1680), px(2), LINE)
            _text(slide, px(1660), px(1022), px(140), px(36), str(self.n), size=12, color=FOOT, align="r")
        if s.get("speaker"):
            slide.notes_slide.notes_text_frame.text = _clean(s["speaker"])
        self.slide, self.pos, self.body_start = slide, (s.get("pos") if isinstance(s.get("pos"), dict) else {}), None
        return slide

    def _shift(self, shapes, key):
        """使用者在编辑器里拖过的区块：照存下来的位移（1920×1080 设计稿的像素）移动这些图形。"""
        o = self.pos.get(key)
        if not (isinstance(o, list) and len(o) == 2):
            return
        try:
            dx, dy = px(float(o[0])), px(float(o[1]))
        except (TypeError, ValueError):
            return
        for sh in shapes:
            sh.left, sh.top = sh.left + dx, sh.top + dy

    def _head(self, slide, s) -> int:
        """小标、标题、副标；回传内容区的起点 y（px）。"""
        y = 70
        eb = _clean(s.get("eyebrow"))
        if eb:
            self._shift([_text(slide, px(120), px(y), px(1680), px(40), eb.upper() if eb.isascii() else eb, size=12, color=BAR, bold=True)], "eyebrow")
            y += 50
        self._shift([_text(slide, px(120), px(y), px(1680), px(80), _clean(s.get("title")), size=28, color=INK, bold=True)], "title")
        y += 80
        if s.get("sub"):
            self._shift([_text(slide, px(120), px(y), px(1680), px(50), _clean(s["sub"]), size=15, color=MUTED)], "sub")
            y += 54
        foot = _clean(s.get("foot")) or self.cite
        if foot:
            self._shift([_text(slide, px(120), px(1022), px(1500), px(36), foot, size=10, color=FOOT)], "foot")
        self.body_start = len(slide.shapes)  # 之后画的都是内容区（body），可以整块拖动
        return y + 30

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
            n0 = len(slide.shapes)
            cx, cy = x + (i % cols) * (cw + gap), y + (i // cols) * (ch + gap)
            # 卡片：左边一道深青色线；重点卡片淡青绿底，其他白底细框
            _box(slide, px(cx), px(cy), px(cw), px(ch), TINT if c.get("warm") else CARD, line=None if c.get("warm") else RULE)
            _box(slide, px(cx), px(cy), px(8), px(ch), ACC)
            runs = []
            if numbered:
                runs.append((f"{i + 1:02d}\n", {"size": 22, "bold": True, "color": ACC}))
            runs.append((heads[i] + ("\n" if bodies[i] else ""), {"size": 18, "bold": True, "color": ACC}))
            if bodies[i]:
                runs.append((bodies[i], {"size": body, "color": INK}))
            _text(slide, px(cx + 44), px(cy + 24), px(cw - 80), px(ch - 48), runs, anchor="m", spacing=1.3)
            self._shift(list(slide.shapes)[n0:], f"card.{i}")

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
        _box(slide, px(x), px(y), px(w), px(h), CARD, line=RULE)
        slide.shapes.add_picture(buf, Emu(px(x + (w - dw) / 2)), Emu(px(y + (h - dh) / 2)), Emu(px(dw)), Emu(px(dh)))

    # ---- 各种投影片 ----
    def _art(self, slide, x0):
        """封面右边的浅色抽象图：几块高低不同的淡青灰色块和一道弯路（不用深色底）。"""
        from pptx.enum.shapes import MSO_SHAPE
        from pptx.util import Emu
        _box(slide, px(x0), px(14), px(1920 - x0), px(1066), _mix(TINT, 0.45))
        for x, top, w, color in ((x0 + 60, 260, 170, TINT), (x0 + 250, 120, 220, _mix(ACC, 0.22)), (x0 + 480, 330, 200, _mix(ACC, 0.34))):
            _box(slide, px(x), px(top), px(w), px(1080 - top), color)
        o = slide.shapes.add_shape(MSO_SHAPE.ARC, Emu(px(x0 - 140)), Emu(px(560)), Emu(px(900)), Emu(px(900)))
        o.line.color.rgb = _rgb("FFFFFF"); o.line.width = Emu(px(26)); _plain(o)
        _box(slide, px(x0), px(14), px(6), px(1066), "FFFFFF")

    def cover(self, s):
        slide = self._base(s, cover=True)
        meta = self.paper.get("meta") or {}
        self._art(slide, 1260)
        self.body_start = len(slide.shapes)  # 封面的字整块可以拖
        title = _clean(s.get("title") or meta.get("title_en"))
        # 题目、中文题目、出处、报告人放在同一个文字框里往下排，题目再长也不会叠在一起
        _text(slide, px(120), px(150), px(1060), px(820), [
            (title + "\n", {"size": 34 if _units(title) < 70 else 28, "bold": True, "color": BAR}),
            (_clean(s.get("sub") or meta.get("title_zh")) + "\n\n", {"size": 20, "bold": True, "color": ACC}),
            (_clean(s.get("authors")) + "\n\n", {"size": 14, "color": MUTED}),
            (_clean(s.get("presenter")) or tr("报告人："), {"size": 16, "color": INK})], spacing=1.3)
        _box(slide, px(120), px(120), px(90), px(4), ACC)

    def outline(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        cards = s.get("cards") or [{"head": t, "text": ""} for t in self.spec.get("sections") or []]
        self._cards(slide, cards, 120, y, 1680, 980 - y, numbered=True)

    def cards(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        self._cards(slide, s.get("cards") or [{"head": "", "text": t} for t in s.get("bullets") or []], 120, y, 1680, 980 - y)

    def key(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        st = _clean(s.get("statement"))
        if st:  # 核心主张：淡青绿底、左边深青色线（参考稿是深色条，这里改浅色）
            _box(slide, px(120), px(y), px(1680), px(130), TINT)
            _box(slide, px(120), px(y), px(10), px(130), ACC)
            _text(slide, px(170), px(y + 16), px(1590), px(98), st, size=_fit([st], px(1590), px(98), 20, 14), color=INK, bold=True, anchor="m")
            y += 160
        self._cards(slide, s.get("cards") or [], 120, y, 1680, 980 - y)

    def list(self, s):
        """编号条列：一行白、一行淡青绿；左边编号和小标，右边说明。"""
        slide = self._base(s)
        y = self._head(slide, s)
        rows = [c for c in s.get("items") or s.get("cards") or [] if isinstance(c, dict)][:7]
        if not rows:
            return
        h = min(110, (980 - y) / len(rows))
        texts = [_clean(c.get("text")) for c in rows]
        size = _fit(texts, px(1130), px(h - 20) * len(rows), 16, 11) if texts else 15
        top = y + (980 - y - h * len(rows)) / 2
        for i, c in enumerate(rows):
            ry = top + i * h
            _box(slide, px(120), px(ry), px(1680), px(h - 8), TINT if i % 2 else CARD)
            _text(slide, px(150), px(ry), px(70), px(h - 8), f"{i + 1:02d}", size=16, color=ACC, bold=True, anchor="m")
            _text(slide, px(240), px(ry), px(380), px(h - 8), _clean(c.get("head")), size=16, color=INK, bold=True, anchor="m")
            _text(slide, px(640), px(ry), px(1130), px(h - 8), texts[i], size=size, color=INK, anchor="m")

    def flow(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        steps = [c for c in s.get("steps") or s.get("cards") or [] if isinstance(c, dict)][:6]
        if not steps:
            return
        n, arrow = len(steps), 56
        cw = (1680 - arrow * (n - 1)) / n
        texts = [_clean(c.get("text")) for c in steps]
        body = _fit(texts, px(cw - 48), px(min(520, 980 - y) - 170), 17, 11)
        lines = max(max(1, -(-_units(t) * body // max(1, (cw - 48) / 2))) for t in texts)
        h = min(520, 980 - y, max(240, lines * body * 1.35 * 2 + 190))  # 高度跟着字
        top = y + (980 - y - h) / 2
        from pptx.enum.shapes import MSO_SHAPE
        from pptx.util import Emu
        for i, c in enumerate(steps):
            n0 = len(slide.shapes)
            x = 120 + i * (cw + arrow)
            _box(slide, px(x), px(top), px(cw), px(h), TINT if i == n - 1 else CARD, line=None if i == n - 1 else RULE)
            _box(slide, px(x), px(top), px(cw), px(6), ACC)
            _text(slide, px(x + 24), px(top + 24), px(cw - 48), px(h - 48),
                  [(f"{i + 1}\n", {"size": 22, "bold": True, "color": ACC}), (_clean(c.get("head")) + "\n", {"size": 18, "bold": True, "color": ACC}),
                   (_clean(c.get("text")), {"size": body})], anchor="m")
            self._shift(list(slide.shapes)[n0:], f"card.{i}")
            if i < n - 1:
                a = slide.shapes.add_shape(MSO_SHAPE.RIGHT_ARROW, Emu(px(x + cw + 10)), Emu(px(top + h / 2 - 16)), Emu(px(arrow - 20)), Emu(px(32)))
                a.fill.solid(); a.fill.fore_color.rgb = _rgb("9FB3BA"); a.line.fill.background(); _plain(a)

    def figure(self, s):
        b = self.blocks.get(s.get("figure"))
        path = self.root / b["src"] if b and b.get("src") else None
        if not path or not path.is_file():
            return self.cards(s)
        slide = self._base(s)
        y = self._head(slide, s)
        cards = [c for c in s.get("cards") or [] if isinstance(c, dict)]
        w = 1680 if not cards else 1060
        self._image(slide, path.read_bytes(), 120, y, w, 980 - y - 50)
        cap = _clean(b.get("caption_zh") or b.get("caption_en"))
        _text(slide, px(120), px(980 - 42), px(w), px(40), cap, size=12, color=MUTED, align="c")
        if cards:
            self._cards(slide, cards, 1210, y, 590, 980 - y, cols=1)

    def framework(self, s):
        if not self.fw:
            return self.cards(s)
        slide = self._base(s)
        y = self._head(slide, s)
        cards = [c for c in s.get("cards") or [] if isinstance(c, dict)]
        w = 1680 if not cards else 1110
        self._image(slide, self.fw, 120, y, w, 980 - y)
        if cards:
            self._cards(slide, cards, 1260, y, 540, 980 - y, cols=1)

    def table(self, s):
        b = self.blocks.get(s.get("table"))
        if not b:
            return self.cards(s)
        slide = self._base(s)
        y = self._head(slide, s)
        img = self.tables.get(b.get("id"))
        if img and (self.root / img).is_file():
            # 一律放原文表格的截图（重排的表格容易超出版面、漏栏），旁边或下面放一句重点
            callout = _clean(s.get("callout"))
            h = 980 - y - (110 if callout else 0) - 46
            self._image(slide, (self.root / img).read_bytes(), 120, y, 1680, h)
            cap = _clean(b.get("caption_zh") or b.get("caption_en"))
            _text(slide, px(120), px(y + h + 8), px(1680), px(36), cap, size=12, color=MUTED, align="c")
            if callout:
                ty = y + h + 50
                _box(slide, px(120), px(ty), px(1680), px(80), TINT)
                _box(slide, px(120), px(ty), px(8), px(80), ACC)
                _text(slide, px(160), px(ty + 8), px(1600), px(64), callout, size=16, color=INK, bold=True, anchor="m")
            return
        head = [[_clean(c) for c in r] for r in (b.get("head") or [])]
        rows = [[_clean(c) for c in r] for r in (b.get("rows") or [])]
        allr = head + rows
        if not allr:
            return
        callout = _clean(s.get("callout"))
        avail = 980 - y - (110 if callout else 0) - 40
        maxr = max(4, int(avail // 40))
        more = len(allr) > maxr
        allr = allr[:maxr]
        cols = max(len(r) for r in allr)
        from pptx.util import Emu, Pt
        rh = min(66, avail / len(allr))
        size = max(9, min(16, int(rh * 0.36)))
        shape = slide.shapes.add_table(len(allr), cols, Emu(px(120)), Emu(px(y)), Emu(px(1680)), Emu(px(rh * len(allr))))
        t = shape.table
        tbl_pr = shape._element.graphic.graphicData.tbl.tblPr
        tbl_pr.set("bandRow", "0"); tbl_pr.set("firstRow", "0")
        style = tbl_pr.find("{http://schemas.openxmlformats.org/drawingml/2006/main}tableStyleId")
        if style is not None:
            style.text = "{5940675A-B579-460E-94D1-54222C63F5DA}"  # 无样式、有细格线
        widths = [max(_units(r[c]) if c < len(r) else 0 for r in allr) + 2 for c in range(cols)]
        total = sum(widths)
        for c in range(cols):
            t.columns[c].width = Emu(px(1680 * widths[c] / total))
        for r, row in enumerate(allr):
            t.rows[r].height = Emu(px(rh))
            for c in range(cols):
                cell = t.cell(r, c)
                cell.text = row[c] if c < len(row) else ""
                cell.margin_left = cell.margin_right = Emu(px(12))
                cell.margin_top = cell.margin_bottom = Emu(px(4))
                cell.fill.solid()
                cell.fill.fore_color.rgb = _rgb(TINT if r < len(head) else (CARD if r % 2 else BG))
                for p in cell.text_frame.paragraphs:
                    for run in p.runs:
                        run.font.size = Pt(size)
                        run.font.name = SANS
                        run.font.bold = r < len(head)
                        run.font.color.rgb = _rgb(INK)
        cap = _clean(b.get("caption_zh") or b.get("caption_en")) + (tr("（列数较多，只列前 {n} 列，完整表格见原文）", n=maxr) if more else "")
        ty = y + rh * len(allr) + 12
        _text(slide, px(120), px(ty), px(1680), px(36), cap, size=12, color=MUTED)
        if callout:
            _box(slide, px(120), px(ty + 50), px(1680), px(80), TINT)
            _box(slide, px(120), px(ty + 50), px(8), px(80), ACC)
            _text(slide, px(160), px(ty + 58), px(1600), px(64), callout, size=16, color=INK, bold=True, anchor="m")

    def refs(self, s):
        slide = self._base(s)
        y = self._head(slide, s)
        items = [_clean(x) for x in s.get("bullets") or []][:14]
        size = _fit(items, px(1680), px(980 - y), 14, 10, spacing=1.45)
        _text(slide, px(120), px(y), px(1680), px(980 - y), "\n".join(items), size=size, color=INK, spacing=1.45)

    def thanks(self, s):
        slide = self._base(s, cover=True)
        self._art(slide, 1260)
        self.body_start = len(slide.shapes)  # 封面的字整块可以拖
        _box(slide, px(120), px(380), px(90), px(4), ACC)
        _text(slide, px(120), px(410), px(1060), px(140), _clean(s.get("title")) or tr("谢谢聆听"), size=40, color=BAR, bold=True)
        if s.get("sub"):
            _text(slide, px(120), px(560), px(1060), px(80), _clean(s["sub"]), size=18, color=MUTED)

    def build(self) -> bytes:
        for s in self.spec.get("slides") or []:
            if not isinstance(s, dict):
                continue
            getattr(self, str(s.get("kind") or "cards"), self.cards)(s)
            if self.body_start is not None:
                self._shift(list(self.slide.shapes)[self.body_start:], "body")
        buf = io.BytesIO()
        self.prs.save(buf)
        return buf.getvalue()


def build(paper: dict, spec: dict, root, framework_png: bytes | None = None, tables: dict | None = None) -> bytes:
    """照 spec["theme"] 的色调排版（排版时暂时换掉上面的颜色常数，用锁避免两篇同时汇出互相干扰）。"""
    global BG, BAR, ACC, INK, MUTED, TINT, CARD, RULE, FOOT, LINE
    with _theme_lock:
        BG, BAR, ACC, INK, MUTED, TINT, CARD, RULE, FOOT, LINE = THEMES.get(str(spec.get("theme") or "teal"), THEMES["teal"])
        try:
            return Deck(paper, spec, root, framework_png, tables).build()
        finally:
            BG, BAR, ACC, INK, MUTED, TINT, CARD, RULE, FOOT, LINE = THEMES["teal"]


_theme_lock = threading.Lock()


def table_images(ws, paper: dict | None = None) -> dict:
    """每张表的原文截图（相对路径）：已有 orig_src 就用；没有就照原页上的位置现截一张。截不到的表不列。"""
    from . import figures
    paper = paper if paper is not None else (ws.load("paper") or {})
    layout = ws.load("layout") or {}
    out = {}
    for b in paper.get("blocks", []):
        if b.get("type") != "table":
            continue
        rel = b.get("orig_src")
        if rel and (ws.root / rel).is_file():
            out[b["id"]] = rel
            continue
        loc = layout.get(b.get("id")) or {}
        box, page = figures.figure_box(loc.get("box")), loc.get("page")
        if not box or not isinstance(page, int) or loc.get("src") not in ("graphic", "caption", "manual"):
            continue
        try:
            box = figures._display_box(box, loc, layout, page) or box
            out[b["id"]] = figures.crop(ws.root, page, box)
        except Exception:  # noqa: BLE001
            continue  # 原页截不到（PDF 不在）：简报改用重排的表格
    return out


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


def ensure_visuals(spec: dict, paper: dict) -> dict:
    """原文的每张图、每张表都要有一页：AI 漏掉的，照原文顺序补在参考文献／致谢之前。"""
    slides = spec.get("slides") or []
    used = {sl.get("figure") for sl in slides} | {sl.get("table") for sl in slides}
    missing = []
    for b in paper.get("blocks", []):
        kind = b.get("type")
        if b.get("id") in used or kind not in ("figure", "table"):
            continue
        if kind == "figure" and not b.get("src") or kind == "table" and not (b.get("head") or b.get("rows")):
            continue
        cap = _clean(b.get("caption_zh") or b.get("caption_en"))
        title = re.sub(r"^\S*\s*[0-9A-Za-z.]+[：:．.]\s*", "", cap)[:30] or cap[:30]  # i18n-ok: 比对图表编号
        missing.append({"kind": kind, kind: b["id"], "section": 0, "eyebrow": cap.split("：")[0][:20] if "：" in cap else "",  # i18n-ok: 比对题注
                        "title": title, "foot": f"資料：原文第 {b.get('page')} 頁。" if b.get("page") else ""})  # i18n-ok: 简报内容（会转简体／繁体）
    if missing:
        end = next((i for i, sl in enumerate(slides) if sl.get("kind") in ("refs", "thanks")), len(slides))
        slides[end:end] = missing
        spec["slides"] = slides
    return spec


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
        spec = {"cite": raw.get("cite") or "", "sections": raw.get("sections") or [], "slides": [x for x in raw["slides"] if isinstance(x, dict)]}
        return save(ws, ensure_visuals(spec, paper))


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
            "kind 可用 cover、outline、cards、list（items）、flow、key、figure、table、framework、refs、thanks；figure／table 填原文 [FIGURE id=…]／[TABLE id=…] 的 id）。"  # i18n-ok
            "不要編造原文沒有的數字；沒被要求改的內容保持不變。\n"  # i18n-ok
            f"色調可以選：teal（青灰）、navy（藏青）、sand（米褐）、sage（綠）、plum（灰紫）、mono（黑白灰），全部是淺色底，不能用深色底；目前是 {spec.get('theme') or 'teal'}。"  # i18n-ok
            "如果要求只是改色調，只輸出 {\"theme\": \"選好的色調\"}，不用輸出投影片；"  # i18n-ok
            "如果要求改排版，可以換每頁的 kind（例如字多的 cards 改成 list、流程改成 flow）、拆頁或合併頁，也可以同時給 theme。\n"  # i18n-ok
            + (f"目前這一頁（第 {int(index) + 1} 頁）：\n{current}\n\n修改要求：{instruction}\n\n"  # i18n-ok
               "只輸出一個 JSON 物件：{\"slides\": [改好的這一頁]}；如果要求是把這頁拆成幾頁，就放幾頁。\n\n" if one else  # i18n-ok
               f"目前整份簡報：\n{current}\n\n修改要求：{instruction}\n\n只輸出一個 JSON 物件：{{\"sections\": […], \"slides\": [整份改好的投影片]}}。\n\n")  # i18n-ok
            + "===== 論文原文 =====\n" + text  # i18n-ok
        )
        raw = _ask(ws, cfg, ask, cancel, meter)
        new = raw.get("slides") if isinstance(raw, dict) else None
        theme = str(raw.get("theme") or "") if isinstance(raw, dict) else ""
        spec = load(ws) or spec  # 等 AI 的时候使用者可能又改了别页
        if theme in THEMES:
            spec["theme"] = theme
        if not isinstance(new, list) or not new:
            if theme in THEMES:
                return save(ws, spec)  # 只换色调
            raise ValueError(tr("AI 没有给出修改后的投影片，请再试一次"))
        if one:
            spec["slides"][int(index):int(index) + 1] = [x for x in new if isinstance(x, dict)]
        else:
            spec = {"cite": raw.get("cite") or spec.get("cite") or "", "theme": spec.get("theme") or "teal",
                    "sections": raw.get("sections") or spec.get("sections") or [], "slides": new}
        return save(ws, spec)


def export(ws, framework_png: bytes | None = None) -> tuple[str, bytes]:
    paper = ws.load("paper") or {}
    spec = load(ws)
    if not spec:
        raise ValueError(tr("还没有简报，请先生成"))
    meta = paper.get("meta") or {}
    name = re.sub(r'[\\/:*?"<>|]', "", meta.get("short_zh") or meta.get("title_en") or "paper")[:60]
    return name + tr("-简报.pptx"), build(paper, spec, ws.root, framework_png, table_images(ws, paper))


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
