/* 研究架構圖：依「研究变数」（variables.py）画出自变数 → 依变数、中介、调节、控制变数的关系。
   取代原本的论文心智图（研究脉络面板）。画法参考论文常见的架构图：
   自变数在左、依变数在右，中介夹在中间（X → M → Y），调节变数的箭头指向它调节的那条路径，控制变数列在右下角的框里。
   PR.framework.svg(items, lang) 回传 SVG 字串；PR.framework.mount(panel) 接到研究脉络面板。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const NS = "http://www.w3.org/2000/svg";
  const W = 760, BOX = 168, PAD = 10, LINE = 19, FONT = 14;
  let lang = (() => { try { return localStorage.getItem("pr-fw-lang") || "zh"; } catch (e) { return "zh"; } })();

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const cjk = (ch) => /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch);
  const textWidth = (s) => [...s].reduce((n, ch) => n + (cjk(ch) ? FONT : FONT * 0.56), 0);

  // 依框宽断行：中文逐字、英文按词
  function wrap(text, width) {
    const lines = [];
    let cur = "";
    const tokens = String(text).match(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]+|\s+/g) || [];
    for (const t of tokens) {
      if (/^\s+$/.test(t)) { if (cur) cur += " "; continue; }
      const next = cur + t;
      if (textWidth(next.trim()) > width && cur.trim()) { lines.push(cur.trim()); cur = t; } else cur = next;
    }
    if (cur.trim()) lines.push(cur.trim());
    return lines.length ? lines : [""];
  }

  const label_ = (v) => (lang === "en" ? (v.en || v.zh) : (v.zh || v.en)) || "";

  function box(v, x, y, opt = {}) {
    const lines = wrap(label_(v), BOX - PAD * 2);
    const h = Math.max(48, lines.length * LINE + PAD * 2);
    return { v, x, y, w: BOX, h, lines, fill: opt.fill || "#fff", bold: !!opt.bold };
  }
  const cx = (b) => b.x + b.w / 2, cy = (b) => b.y + b.h / 2;

  function drawBox(b) {
    const top = b.y + b.h / 2 - (b.lines.length * LINE) / 2 + LINE * 0.72;
    return '<rect x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" rx="8" fill="' + b.fill + '" stroke="#222" stroke-width="2"/>' +
      '<text text-anchor="middle" font-size="' + FONT + '"' + (b.bold ? ' font-weight="700"' : ' font-weight="600"') + ">" +
      b.lines.map((l, i) => '<tspan x="' + cx(b) + '" y="' + (top + i * LINE) + '">' + esc(l) + "</tspan>").join("") + "</text>";
  }

  // 框边上朝向 (tx, ty) 的点：箭头从框边出发、停在框边
  function edge(b, tx, ty) {
    const dx = tx - cx(b), dy = ty - cy(b);
    if (!dx && !dy) return [cx(b), cy(b)];
    const sx = dx ? (b.w / 2) / Math.abs(dx) : Infinity, sy = dy ? (b.h / 2) / Math.abs(dy) : Infinity;
    const s = Math.min(sx, sy);
    return [cx(b) + dx * s, cy(b) + dy * s];
  }
  const arrow = (x1, y1, x2, y2, dashed) => '<line x1="' + x1.toFixed(1) + '" y1="' + y1.toFixed(1) + '" x2="' + x2.toFixed(1) + '" y2="' + y2.toFixed(1) +
    '" stroke="#222" stroke-width="2"' + (dashed ? ' stroke-dasharray="6 5"' : "") + ' marker-end="url(#fw-arrow)"/>';
  const hyp = (x, y, text) => text ? '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" font-size="13" text-anchor="middle" fill="#333">' + esc(text) + "</text>" : "";

  function svg(items, l, extra) {
    if (l) lang = l;
    const links = extra && Array.isArray(extra.links) ? extra.links : [];
    if (links.some((x) => x.kind === "effect")) {
      const out = graphSvg(items, links, extra.structure_label || "");
      if (out) return out;
    }
    const by = (r) => items.filter((v) => v.role === r);
    const ivs = by("iv"), dvs = by("dv"), meds = by("med"), mods = by("mod"), ctrls = by("ctrl");
    if (!ivs.length && !dvs.length) return "";
    const parts = [];
    const xL = 30, xR = W - 30 - BOX, xM = (W - BOX) / 2;
    // 调节变数分两组：调节中介路径的放上面，调节主效果的放下面（没说就放主效果）
    const modTop = meds.length ? mods.filter((m) => /med/.test(m.path || "")) : mods.filter((_, i) => i % 2 === 0);
    const modBottom = mods.filter((m) => !modTop.includes(m));
    // 排法照统计笔记的图：中介放在 X、Y 上方中间（三角形，X → M → Y，直接效果 c′ 是底下那条），
    // 调节变数的箭头指向它调节的路径；调节中介路径的放最上面，调节主效果的放下面。
    let y = 24;
    const topBoxes = modTop.map((m) => box(m, 0, y, { fill: "#eef3f8" }));
    y += topBoxes.length ? Math.max(...topBoxes.map((b) => b.h)) + 54 : 0;
    const medBoxes = meds.map((m) => box(m, 0, y, { fill: "#eef3f8" }));
    medBoxes.forEach((b, i) => { b.x = xM + (i - (medBoxes.length - 1) / 2) * (BOX + 24); });
    y += medBoxes.length ? Math.max(...medBoxes.map((b) => b.h)) + 64 : 0;
    const ivBoxes = ivs.map((v) => box(v, xL, 0, { fill: "#e6e6e6", bold: true }));
    const dvBoxes = dvs.map((v) => box(v, xR, 0, { fill: "#e6e6e6", bold: true }));
    const stack = (bs) => { let yy = 0; bs.forEach((b) => { b.y = yy; yy += b.h + 26; }); return bs.length ? yy - 26 : 0; };
    const hL = stack(ivBoxes), hR = stack(dvBoxes), mainH = Math.max(hL, hR, 48);
    ivBoxes.forEach((b) => { b.y += y + (mainH - hL) / 2; });
    dvBoxes.forEach((b) => { b.y += y + (mainH - hR) / 2; });
    const mainY = y + mainH / 2;
    y += mainH + 56;
    const botBoxes = modBottom.map((m) => box(m, 0, y, { fill: "#eef3f8" }));
    const botH = botBoxes.length ? Math.max(...botBoxes.map((b) => b.h)) : 0;
    y += botH;

    const paths = {};
    const right = (b) => [b.x + b.w, cy(b)], left = (b) => [b.x, cy(b)];
    const one = ivBoxes.length === 1 && dvBoxes.length === 1 && medBoxes.length === 1;
    // 直接效果（有中介时是 c′）：自变数右边 → 依变数左边
    ivBoxes.forEach((a, ai) => dvBoxes.forEach((b) => {
      const [x1, y1] = right(a), x2 = b.x, y2 = cy(b) + (ai - (ivBoxes.length - 1) / 2) * 9;  // 多条箭头别挤在同一点
      parts.push(arrow(x1, y1, x2, y2));
      paths["iv-dv"] = paths["iv-dv"] || [(x1 + x2) / 2, (y1 + y2) / 2];
      if (dvBoxes.length === 1 && (a.v.hyp || one)) parts.push(hyp(medBoxes.length ? (x1 + x2) / 2 : x1 + 44, y1 + (medBoxes.length ? 18 : -8), a.v.hyp && !medBoxes.length ? a.v.hyp : one ? "c′" : ""));
    }));
    // 中介：X → M（a）、M → Y（b）
    for (const m of medBoxes) {
      for (const [ai, a] of ivBoxes.entries()) {
        const [x1, y1] = right(a), x2 = m.x + 14 + ai * 12, y2 = m.y + m.h;
        parts.push(arrow(x1, y1, x2, y2));
        paths["iv-med"] = paths["iv-med"] || [(x1 + x2) / 2, (y1 + y2) / 2];
        if (one) parts.push(hyp((x1 + x2) / 2 - 12, (y1 + y2) / 2 - 6, a.v.hyp || "a"));
      }
      for (const b of dvBoxes) {
        const x1 = m.x + m.w - 14, y1 = m.y + m.h, [x2, y2] = left(b);
        parts.push(arrow(x1, y1, x2, y2));
        paths["med-dv"] = paths["med-dv"] || [(x1 + x2) / 2, (y1 + y2) / 2];
        if (one || m.v.hyp) parts.push(hyp(x1 + (x2 - x1) * 0.3 - 16, y1 + (y2 - y1) * 0.3 + 14, m.v.hyp || "b"));  // 靠近中介这头，别和调节箭头撞在一起
      }
    }
    // 调节：框放在它调节的路径中点的正上方／正下方，箭头指向那条路径
    const placeMods = (bs, above) => {
      const groups = {};
      bs.forEach((b) => { const k = /med-dv/.test(b.v.path || "") && paths["med-dv"] ? "med-dv" : /iv-med|med/.test(b.v.path || "") && paths["iv-med"] ? "iv-med" : "iv-dv"; (groups[k] = groups[k] || []).push(b); });
      for (const [k, list] of Object.entries(groups)) {
        const [px, py] = paths[k] || [W / 2, mainY];
        list.forEach((b, i) => {
          b.x = Math.max(8, Math.min(W - 8 - b.w, px - b.w / 2 + (i - (list.length - 1) / 2) * (b.w + 20)));
          const [x1, y1] = edge(b, px, py);
          parts.push(arrow(x1, y1, px + (i - (list.length - 1) / 2) * 14, py + (above ? -3 : 3)));
          if (b.v.hyp) parts.push(hyp(px + 34, (above ? (y1 + py) / 2 : (y1 + py) / 2) + 4, b.v.hyp));
        });
      }
    };
    placeMods(topBoxes, true);
    placeMods(botBoxes, false);
    // 控制变数：右下角的框，逐条列出
    let ctrlSvg = "", height = y + 20;
    if (ctrls.length) {
      const title = lang === "en" ? "Control Variables:" : PR.t("控制变数：");
      const lines = [];
      ctrls.forEach((v) => wrap(label_(v), 210).forEach((t, i) => lines.push((i ? "   " : "• ") + t)));
      const w = 250, h = 28 + lines.length * 20 + 12;
      const x = W - 30 - w, top = Math.max(y - botH + 10, mainY + 70);
      ctrlSvg = '<rect x="' + x + '" y="' + top + '" width="' + w + '" height="' + h + '" rx="8" fill="#fff" stroke="#222" stroke-width="2"/>' +
        '<text x="' + (x + 14) + '" y="' + (top + 22) + '" font-size="14" font-weight="700">' + esc(title) + "</text>" +
        lines.map((t, i) => '<text x="' + (x + 14) + '" y="' + (top + 44 + i * 20) + '" font-size="13">' + esc(t) + "</text>").join("");
      height = Math.max(height, top + h + 20);
      // 下方调节框别压到控制变数框
      botBoxes.forEach((b) => { if (b.x + b.w > x - 10 && b.y + b.h > top) b.x = Math.max(8, x - 10 - b.w); });
    }
    const boxes = [...topBoxes, ...medBoxes, ...ivBoxes, ...dvBoxes, ...botBoxes].map(drawBox).join("");
    return '<svg xmlns="' + NS + '" viewBox="0 0 ' + W + " " + Math.ceil(height) + '" width="' + W + '" height="' + Math.ceil(height) + '" font-family="Noto Sans TC, PingFang TC, Microsoft JhengHei, Helvetica, Arial, sans-serif" fill="#111">' +
      '<defs><marker id="fw-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#222"/></marker></defs>' +
      '<rect width="100%" height="100%" fill="#fff"/>' + parts.join("") + boxes + ctrlSvg + "</svg>";
  }


  /* ---------- 依 AI 列出的箭头（links）排版：能画串联中介、SEM、三向交互作用 ---------- */
  // 没有箭头指向的放最左边，往右一层一层排到依变数；被直接效果跨过去的中间那几层抬到上面（统计笔记的三角形排法）。
  function graphSvg(items, links, label) {
    const effects = links.filter((l) => l.kind === "effect" && items[l.from] && items[l.to]);
    const mods = links.filter((l) => l.kind === "moderate" && items[l.from]);
    const modIdx = new Set(mods.map((l) => l.from));
    const ctrls = items.filter((v) => v.role === "ctrl");
    // 图上的节点：有效果箭头的，加上没接到箭头的自变数／中介／依变数
    const nodes = new Set();
    effects.forEach((l) => { nodes.add(l.from); nodes.add(l.to); });
    items.forEach((v, i) => { if (["iv", "med", "dv"].includes(v.role) && !modIdx.has(i)) nodes.add(i); });
    if (!nodes.size) return "";
    // 层级：最长路径（有环就忽略回头的箭头）
    const level = new Map([...nodes].map((n) => [n, 0]));
    for (let k = 0; k < nodes.size; k++) {
      let moved = false;
      for (const l of effects) {
        const next = level.get(l.from) + 1;
        if (next > level.get(l.to) && next < nodes.size) { level.set(l.to, next); moved = true; }
      }
      if (!moved) break;
    }
    // 没箭头的依变数放最后一层
    let maxL = Math.max(...level.values());
    nodes.forEach((n) => { if (items[n].role === "dv" && !effects.some((l) => l.from === n || l.to === n)) level.set(n, Math.max(maxL, 1)); });
    maxL = Math.max(...level.values(), 1);
    const cols = Array.from({ length: maxL + 1 }, () => []);
    nodes.forEach((n) => cols[level.get(n)].push(n));
    // 中间层有没有被跨过去：有的话抬到上面一排
    const skipped = new Set();
    effects.forEach((l) => { for (let c = level.get(l.from) + 1; c < level.get(l.to); c++) skipped.add(c); });
    const GW = Math.max(W, 60 + BOX + maxL * (BOX + 64));  // 层数多时把图拉宽，框才不会挤在一起
    const colX = (c) => maxL ? 30 + (GW - 60 - BOX) * c / maxL : (GW - BOX) / 2;
    const B = new Map();
    const fill = (v) => (v.role === "iv" || v.role === "dv") ? "#e6e6e6" : "#eef3f8";
    cols.forEach((list, c) => list.forEach((n) => B.set(n, box(items[n], colX(c), 0, { fill: fill(items[n]), bold: items[n].role !== "med" }))));
    const colH = (list) => list.reduce((h, n) => h + B.get(n).h, 0) + Math.max(0, list.length - 1) * 26;
    const modsOnTop = mods.filter((l) => l.on && [l.on[0], l.on[1]].some((n) => skipped.has(level.get(n)) || (level.get(n) > 0 && level.get(n) < maxL && skipped.size)));
    const modsBottom = mods.filter((l) => !modsOnTop.includes(l));
    let y = 24 + (label ? 26 : 0);
    const topRowY = y;
    const topMax = modsOnTop.length ? Math.max(...modsOnTop.map((l) => box(items[l.from], 0, 0).h)) : 0;
    y += modsOnTop.length ? topMax + 54 : 0;
    const upperY = y;
    const upperH = Math.max(0, ...cols.map((list, c) => skipped.has(c) ? colH(list) : 0));
    y += upperH ? upperH + 60 : 0;
    const mainH = Math.max(48, ...cols.map((list, c) => skipped.has(c) ? 0 : colH(list)));
    const mainY = y + mainH / 2;
    cols.forEach((list, c) => {
      let yy = skipped.has(c) ? upperY + (upperH - colH(list)) : mainY - colH(list) / 2;
      list.forEach((n) => { const b = B.get(n); b.y = yy; yy += b.h + 26; });
    });
    y += mainH + 56;
    const botRowY = y;
    const parts = [];
    const paths = new Map();  // "from>to" → 箭头中点（调节箭头指向这里）
    const into = new Map();   // 同一个框收到几条箭头：错开终点
    const anchor = (a, b) => {
      // 往右的箭头从右边出、进左边；其他情况走框边
      if (b.x >= a.x + a.w - 1) {
        const k = (into.get(b) || 0); into.set(b, k + 1);
        const sy = cy(a), ty = b.y + b.h / 2 + ((k % 5) - 2) * 7;
        if (b.y + b.h < cy(a) - 4) return [a.x + a.w, sy, ...edge(b, a.x + a.w, sy)];
        if (b.y > cy(a) + 4) return [a.x + a.w, sy, ...edge(b, a.x + a.w, sy)];
        return [a.x + a.w, sy, b.x, ty];
      }
      return [...edge(a, cx(b), cy(b)), ...edge(b, cx(a), cy(a))];
    };
    for (const l of effects) {
      const a = B.get(l.from), b = B.get(l.to);
      const [x1, y1, x2, y2] = anchor(a, b);
      parts.push(arrow(x1, y1, x2, y2));
      paths.set(l.from + ">" + l.to, [(x1 + x2) / 2, (y1 + y2) / 2]);
      if (l.hyp) parts.push(hyp(x1 + (x2 - x1) * 0.35 + (y2 < y1 ? -14 : 0), y1 + (y2 - y1) * 0.35 - 7, l.hyp));
    }
    // 调节：框放在被调节那条箭头中点的上方或下方
    const modBoxes = new Map();
    const placeRow = (list, rowY, above) => {
      const used = [];
      for (const l of list) {
        const target = l.on ? paths.get(l.on[0] + ">" + l.on[1]) : null;
        const [px, py] = target || [GW / 2, mainY];
        const b = box(items[l.from], 0, rowY, { fill: "#eef3f8" });
        let x = Math.max(8, Math.min(GW - 8 - b.w, px - b.w / 2));
        while (used.some((u) => x < u + b.w + 16 && x + b.w + 16 > u)) x = Math.min(GW - 8 - b.w, x + b.w + 20);
        used.push(x); b.x = x;
        modBoxes.set(l.from, b);
        if (target) {
          const [x1, y1] = edge(b, px, py);
          parts.push(arrow(x1, y1, px, py + (above ? -3 : 3)));
          if (l.hyp) parts.push(hyp((x1 + px) / 2 - 18, (y1 + py) / 2 + 4, l.hyp));
        }
      }
    };
    placeRow(modsOnTop.filter((l) => l.on), topRowY, true);
    placeRow(modsBottom.filter((l) => l.on), botRowY, false);
    // 被调节的调节：W 的箭头指向 Z 那条调节箭头的中点；W 放在 Z 旁边
    for (const l of mods.filter((m) => m.on_mod != null)) {
      const z = modBoxes.get(l.on_mod);
      if (!z) continue;
      const zl = mods.find((m) => m.from === l.on_mod && m.on);
      const target = zl && paths.get(zl.on[0] + ">" + zl.on[1]);
      const b = box(items[l.from], Math.min(GW - 8 - BOX, z.x + z.w + 40), z.y, { fill: "#eef3f8" });
      if (b.x < z.x + z.w + 10) b.x = Math.max(8, z.x - BOX - 40);
      modBoxes.set(l.from, b);
      if (target) {
        const zEdge = edge(z, target[0], target[1]);
        const mx = (zEdge[0] + target[0]) / 2, my = (zEdge[1] + target[1]) / 2;
        const [x1, y1] = edge(b, mx, my);
        parts.push(arrow(x1, y1, mx, my));
        if (l.hyp) parts.push(hyp((x1 + mx) / 2, (y1 + my) / 2 - 6, l.hyp));
      }
    }
    // 调节变数被 AI 列出来、却没接到箭头：挂在第一条效果箭头上
    const loose = items.map((v, i) => i).filter((i) => items[i].role === "mod" && !modBoxes.has(i));
    if (loose.length && effects.length) placeRow(loose.map((i) => ({ from: i, on: [effects[0].from, effects[0].to] })), botRowY, false);
    const botH = Math.max(0, ...[...modBoxes.values()].filter((b) => b.y >= botRowY).map((b) => b.h));
    let height = botRowY + botH + 20;
    let ctrlSvg = "";
    if (ctrls.length) {
      const title = lang === "en" ? "Control Variables:" : PR.t("控制变数：");
      const lines = [];
      ctrls.forEach((v) => wrap(label_(v), 210).forEach((t, i) => lines.push((i ? "   " : "• ") + t)));
      const w = 250, h = 28 + lines.length * 20 + 12, x = GW - 30 - w, top = botRowY + (botH ? botH + 24 : 0);  // 放在下方调节框的下面，不互相压到
      ctrlSvg = '<rect x="' + x + '" y="' + top + '" width="' + w + '" height="' + h + '" rx="8" fill="#fff" stroke="#222" stroke-width="2"/>' +
        '<text x="' + (x + 14) + '" y="' + (top + 22) + '" font-size="14" font-weight="700">' + esc(title) + "</text>" +
        lines.map((t, i) => '<text x="' + (x + 14) + '" y="' + (top + 44 + i * 20) + '" font-size="13">' + esc(t) + "</text>").join("");
      height = Math.max(height, top + h + 20);
    }
    const head = label ? '<text x="24" y="30" font-size="13" fill="#555">' + esc((lang === "en" ? "Structure: " : PR.t("结构：")) + label) + "</text>" : "";
    const boxes = [...B.values(), ...modBoxes.values()].map(drawBox).join("");
    return '<svg xmlns="' + NS + '" viewBox="0 0 ' + GW + " " + Math.ceil(height) + '" width="' + GW + '" height="' + Math.ceil(height) + '" font-family="Noto Sans TC, PingFang TC, Microsoft JhengHei, Helvetica, Arial, sans-serif" fill="#111">' +
      '<defs><marker id="fw-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" fill="#222"/></marker></defs>' +
      '<rect width="100%" height="100%" fill="#fff"/>' + head + parts.join("") + boxes + ctrlSvg + "</svg>";
  }

  /* ---------- 研究脉络面板里的区块 ---------- */
  const items = () => ((S.paper && S.paper.variables) || {}).items || [];

  function paint(panel) {
    const view = panel.querySelector("#rp-framework");
    if (!view) return;
    const list = items();
    const out = list.length ? svg(list, null, (S.paper && S.paper.variables) || {}) : "";
    view.innerHTML = out || '<div class="rp-map-empty"><p>' + PR.esc(PR.t("还没画架构图")) + "</p><span>" +
      PR.esc(S.paper && S.paper.variables ? PR.t("AI 没有在这篇找到自变数、依变数这类研究变数（可能不是实证研究）。") : PR.t("按下面的按钮，AI 会先找出研究变数，再画成架构图。")) + "</span></div>";
    const gen = panel.querySelector("#rp-fw-generate");
    if (gen) gen.textContent = list.length ? PR.t("重新找变数并重画") : PR.t("画出架构图");
    const dl = panel.querySelector("#rp-fw-download");
    if (dl) dl.hidden = !out;
    panel.querySelectorAll("[data-fw-lang]").forEach((b) => b.classList.toggle("on", b.dataset.fwLang === lang));
  }

  async function generate(panel) {
    const gen = panel.querySelector("#rp-fw-generate");
    if (gen) { gen.disabled = true; gen.textContent = PR.t("正在找研究变数…"); }
    try {
      const r = await PR.api("/api/p/" + PR.pid + "/variables", { method: "POST", body: {} });
      S.paper.variables = r.variables;
      if (PR.paintVariables) PR.paintVariables();
    } catch (e) {
      PR.toast(PR.t("没找成：{msg}", { msg: PR.esc(PR.errorText ? PR.errorText(e) : e.message) }));
    }
    if (gen) gen.disabled = false;
    paint(panel);
  }

  async function download() {
    const out = svg(items(), null, (S.paper && S.paper.variables) || {});
    if (!out) return;
    const name = ((S.paper && S.paper.meta && (S.paper.meta.short_zh || S.paper.meta.title_en)) || "framework").replace(/[\\/:*?"<>|]/g, "").slice(0, 60) + PR.t("-架构图.svg");
    const desk = window.easyreadDesktop;
    if (desk && desk.saveFile) {
      const b64 = btoa(unescape(encodeURIComponent(out)));
      const r = await desk.saveFile({ filename: name, contentBase64: b64, filters: [{ name: "SVG", extensions: ["svg"] }] });
      if (r && !r.canceled) PR.toast(PR.t("已存好架构图"));
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([out], { type: "image/svg+xml" }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  function mount(panel) {
    paint(panel);
    const gen = panel.querySelector("#rp-fw-generate");
    if (gen) gen.onclick = () => generate(panel);
    const dl = panel.querySelector("#rp-fw-download");
    if (dl) dl.onclick = download;
    panel.querySelectorAll("[data-fw-lang]").forEach((b) => { b.onclick = () => { lang = b.dataset.fwLang; try { localStorage.setItem("pr-fw-lang", lang); } catch (e) { /* 只在这次有效 */ } paint(panel); }; });
  }

  PR.framework = { svg, mount, wrap };
})(window.PR);
