/* 研究架构图：依「研究变数」（variables.py）画出自变数、依变数、中介、调节、控制变数的关系。
   取代原本的论文心智图（研究脉络面板）。AI 会列出每一条箭头（links）；没有箭头的旧资料，依角色补上常见的箭头。
   排法照统计笔记的图：没有箭头指向的放最左，往右一层一层排；被直接效果跨过去的中介抬到上面（三角形），
   调节变数的箭头指向它调节的那条路径，控制变数列在右下角的虚线框。
   PR.framework.svg(items, lang, variables) 回传 SVG 字串；PR.framework.mount(panel) 接到研究脉络面板。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const NS = "http://www.w3.org/2000/svg";
  // 外观：细线、圆角、淡底色，像期刊里的架构图
  const INK = "#22272e", LINE = "#4a5058", MUTED = "#6b7280", FONT = 14, LH = 19, PAD = 28;
  const FILL = { iv: "#ffffff", dv: "#ffffff", med: "#eef3f9", mod: "#fbf4e8" };
  let lang = (() => { try { return localStorage.getItem("pr-fw-lang") || "zh"; } catch (e) { return "zh"; } })();

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const cjk = (ch) => /[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]/.test(ch);
  const textWidth = (s, size = FONT) => [...String(s)].reduce((n, ch) => n + (cjk(ch) ? size : size * 0.57), 0);

  // 依宽度断行：中文逐字、英文按词
  function wrap(text, width, size = FONT) {
    const lines = [];
    let cur = "";
    const tokens = String(text).match(/[\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]|[^\s\u2e80-\u9fff\uf900-\ufaff\uff00-\uffef]+|\s+/g) || [];
    for (const t of tokens) {
      if (/^\s+$/.test(t)) { if (cur) cur += " "; continue; }
      const next = cur + t;
      if (textWidth(next.trim(), size) > width && cur.trim()) { lines.push(cur.trim()); cur = t; } else cur = next;
    }
    if (cur.trim()) lines.push(cur.trim());
    return lines.length ? lines : [""];
  }

  const name = (v) => (lang === "en" ? (v.en || v.zh) : (v.zh || v.en)) || "";

  // 框的宽度跟着字：最窄 128、最宽 196，太长就换行
  function makeBox(v) {
    const raw = name(v);
    const w = Math.max(128, Math.min(196, textWidth(raw) + 36));
    const lines = wrap(raw, w - 28);
    const h = Math.max(46, lines.length * LH + 24);
    return { v, x: 0, y: 0, w, h, lines, fill: FILL[v.role] || "#fff" };
  }
  const cx = (b) => b.x + b.w / 2, cy = (b) => b.y + b.h / 2;

  function drawBox(b) {
    const top = cy(b) - (b.lines.length * LH) / 2 + LH * 0.73;
    return '<rect x="' + b.x.toFixed(1) + '" y="' + b.y.toFixed(1) + '" width="' + b.w.toFixed(1) + '" height="' + b.h.toFixed(1) +
      '" rx="10" fill="' + b.fill + '" stroke="' + INK + '" stroke-width="1.4"/>' +
      '<text text-anchor="middle" font-size="' + FONT + '" font-weight="600" fill="' + INK + '">' +
      b.lines.map((l, i) => '<tspan x="' + cx(b).toFixed(1) + '" y="' + (top + i * LH).toFixed(1) + '">' + esc(l) + "</tspan>").join("") + "</text>";
  }

  // 框边上朝向 (tx, ty) 的点
  function edge(b, tx, ty) {
    const dx = tx - cx(b), dy = ty - cy(b);
    if (!dx && !dy) return [cx(b), cy(b)];
    const s = Math.min(dx ? (b.w / 2) / Math.abs(dx) : Infinity, dy ? (b.h / 2) / Math.abs(dy) : Infinity);
    return [cx(b) + dx * s, cy(b) + dy * s];
  }
  const line = (x1, y1, x2, y2) => '<path d="M' + x1.toFixed(1) + " " + y1.toFixed(1) + "L" + x2.toFixed(1) + " " + y2.toFixed(1) +
    '" fill="none" stroke="' + LINE + '" stroke-width="1.35" marker-end="url(#fw-arrow)"/>';
  // 假设编号：白底小圆角标签，压在线上，不会和线搅在一起
  function tag(x, y, text) {
    if (!text) return "";
    const w = textWidth(text, 11.5) + 12;
    return '<rect x="' + (x - w / 2).toFixed(1) + '" y="' + (y - 9).toFixed(1) + '" width="' + w.toFixed(1) + '" height="18" rx="9" fill="#fff" stroke="#cfd4da"/>' +
      '<text x="' + x.toFixed(1) + '" y="' + (y + 4).toFixed(1) + '" text-anchor="middle" font-size="11.5" font-weight="600" fill="' + LINE + '">' + esc(text) + "</text>";
  }

  // 旧资料没有箭头：依角色补上常见的架构
  function guessLinks(items) {
    const idx = (r) => items.map((v, i) => (v.role === r ? i : -1)).filter((i) => i >= 0);
    const ivs = idx("iv"), dvs = idx("dv"), meds = idx("med"), mods = idx("mod");
    const links = [];
    if (meds.length) {
      ivs.forEach((a) => meds.forEach((m) => links.push({ kind: "effect", from: a, to: m, hyp: items[a].hyp })));
      meds.forEach((m) => dvs.forEach((b) => links.push({ kind: "effect", from: m, to: b, hyp: items[m].hyp })));
      ivs.forEach((a) => dvs.forEach((b) => links.push({ kind: "effect", from: a, to: b })));
    } else ivs.forEach((a) => dvs.forEach((b) => links.push({ kind: "effect", from: a, to: b, hyp: items[a].hyp })));
    mods.forEach((w) => {
      const p = items[w].path || "";
      const on = p === "med-dv" && meds.length && dvs.length ? [meds[0], dvs[0]] : p === "iv-med" && meds.length && ivs.length ? [ivs[0], meds[0]] : [ivs[0], dvs[0]];
      if (on[0] != null && on[1] != null) links.push({ kind: "moderate", from: w, on, hyp: items[w].hyp });
    });
    return links;
  }

  function svg(items, l, extra) {
    if (l) lang = l;
    let links = extra && Array.isArray(extra.links) ? extra.links : [];
    if (!links.some((x) => x.kind === "effect")) links = guessLinks(items);
    // 箭头没写假设编号时，用变数自己记的编号（依变数的 H1a、H1b 优先，再来是自变数的 H1）
    const effects = links.filter((x) => x.kind === "effect" && items[x.from] && items[x.to])
      .map((x) => (x.hyp ? x : { ...x, hyp: (items[x.to].role === "dv" && items[x.to].hyp) || (items[x.from].role === "iv" && items[x.from].hyp) || "" }));
    const mods = links.filter((x) => x.kind === "moderate" && items[x.from]).map((x) => (x.hyp ? x : { ...x, hyp: items[x.from].hyp || "" }));
    const modIdx = new Set(mods.map((x) => x.from));
    const ctrls = items.filter((v) => v.role === "ctrl");
    const nodes = new Set();
    effects.forEach((x) => { nodes.add(x.from); nodes.add(x.to); });
    items.forEach((v, i) => { if (["iv", "med", "dv"].includes(v.role) && !modIdx.has(i)) nodes.add(i); });
    if (!nodes.size) return "";
    const label = (extra && extra.structure_label) || "";

    // 层级：最长路径（有环就不再往右推）
    const level = new Map([...nodes].map((n) => [n, 0]));
    for (let k = 0; k < nodes.size; k++) {
      let moved = false;
      for (const x of effects) {
        const next = level.get(x.from) + 1;
        if (next > level.get(x.to) && next < nodes.size) { level.set(x.to, next); moved = true; }
      }
      if (!moved) break;
    }
    let maxL = Math.max(...level.values());
    nodes.forEach((n) => { if (items[n].role === "dv" && !effects.some((x) => x.from === n || x.to === n)) level.set(n, Math.max(maxL, 1)); });
    maxL = Math.max(...level.values(), 1);
    const cols = Array.from({ length: maxL + 1 }, () => []);
    nodes.forEach((n) => cols[level.get(n)].push(n));
    const skipped = new Set();
    effects.forEach((x) => { for (let c = level.get(x.from) + 1; c < level.get(x.to); c++) skipped.add(c); });

    // 同一个自变数指向同一栏好几个依变数（而且它们没有别的来源）：框成一组，只画一条箭头指向这组，
    // 调节变数也指向这一条，就不会好几条线交叉
    const bySrc = new Map();
    effects.forEach((e) => {
      if (items[e.to].role !== "dv" || effects.some((x) => x.to === e.to && x.from !== e.from)) return;
      const k = e.from + "@" + level.get(e.to);
      if (!bySrc.has(k)) bySrc.set(k, []);
      bySrc.get(k).push(e);
    });
    const groups = [...bySrc.values()].filter((list) => list.length >= 2);
    const groupOf = new Map();
    groups.forEach((list, gi) => list.forEach((e) => groupOf.set(e.from + ">" + e.to, gi)));
    const keyOf = (on) => { const k = on[0] + ">" + on[1]; return groupOf.has(k) ? "g" + groupOf.get(k) : k; };
    const B = new Map();
    nodes.forEach((n) => B.set(n, makeBox(items[n])));
    // 每一栏的宽度取最宽的框；栏和栏之间留 96 给箭头和标签
    const colW = cols.map((list) => Math.max(128, ...list.map((n) => B.get(n).w)));
    const GAP = 96;
    let x = PAD;
    const colX = colW.map((w) => { const left = x; x += w + GAP; return left; });
    let GW = Math.max(720, x - GAP + PAD);
    const stretch = (GW - PAD * 2 - colW.reduce((a, b) => a + b, 0)) / Math.max(1, maxL);  // 图比 720 窄时把栏距拉开
    colX.forEach((_, c) => { colX[c] = PAD + colW.slice(0, c).reduce((a, b) => a + b, 0) + stretch * c; });
    cols.forEach((list, c) => list.forEach((n) => { const b = B.get(n); b.x = colX[c] + (colW[c] - b.w) / 2; }));

    const colH = (list) => list.reduce((h, n) => h + B.get(n).h, 0) + Math.max(0, list.length - 1) * 28;
    const modBoxOf = (m) => makeBox(items[m.from]);
    const pathLevelsUp = (m) => m.on && m.on.some((n) => skipped.has(level.get(n)));
    const modsTop = mods.filter((m) => pathLevelsUp(m));
    const modsBot = mods.filter((m) => !modsTop.includes(m) && m.on);
    let y = PAD + (label ? 30 : 0);
    const topRowY = y;
    const topH = modsTop.length ? Math.max(...modsTop.map((m) => modBoxOf(m).h)) : 0;
    y += topH ? topH + 52 : 0;
    const upperY = y;
    const upperH = Math.max(0, ...cols.map((list, c) => (skipped.has(c) ? colH(list) : 0)));
    y += upperH ? upperH + 64 : 0;
    const mainH = Math.max(46, ...cols.map((list, c) => (skipped.has(c) ? 0 : colH(list))));
    const mainY = y + mainH / 2;
    cols.forEach((list, c) => {
      let yy = skipped.has(c) ? upperY + (upperH - colH(list)) : mainY - colH(list) / 2;
      list.forEach((n) => { const b = B.get(n); b.y = yy; yy += b.h + 28; });
    });
    y += mainH;
    const botRowY = y + (groups.length ? 66 : 52);  // 依变数框成一组时，组框比框多出一圈

    const lines = [], tags = [];
    const paths = new Map();
    const into = new Map();
    let groupSvg = "";
    groups.forEach((list) => {
      const bs = list.map((e) => B.get(e.to)), a = B.get(list[0].from);
      const gx0 = Math.min(...bs.map((b) => b.x)) - 14, gy0 = Math.min(...bs.map((b) => b.y)) - 14;
      const gx1 = Math.max(...bs.map((b) => b.x + b.w)) + 14, gy1 = Math.max(...bs.map((b) => b.y + b.h)) + 14;
      groupSvg += '<rect x="' + gx0.toFixed(1) + '" y="' + gy0.toFixed(1) + '" width="' + (gx1 - gx0).toFixed(1) + '" height="' + (gy1 - gy0).toFixed(1) +
        '" rx="14" fill="#f6f7f9" stroke="#c5cad1" stroke-width="1.1" stroke-dasharray="4 4"/>';
      const x1 = a.x + a.w, y1 = cy(a), x2 = gx0, y2 = Math.max(gy0 + 12, Math.min(gy1 - 12, y1));
      lines.push(line(x1, y1, x2, y2));
      list.forEach((e) => paths.set(e.from + ">" + e.to, [x1, y1, x2, y2]));
      const hyps = [...new Set(list.map((e) => e.hyp).filter(Boolean))];
      const moderated = mods.some((m) => m.on && groupOf.get(m.on[0] + ">" + m.on[1]) === groupOf.get(list[0].from + ">" + list[0].to));
      if (hyps.length === 1) { const t = moderated ? 0.24 : 0.5; tags.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, hyps[0]]); }
      else list.forEach((e, i) => { if (e.hyp) tags.push([bs[i].x + 12 + textWidth(e.hyp, 11.5) / 2, bs[i].y, e.hyp]); });  // 各自的编号标在框的左上角
    });
    for (const e of effects) {
      if (groupOf.has(e.from + ">" + e.to)) continue;
      const a = B.get(e.from), b = B.get(e.to);
      let x1, y1, x2, y2;
      if (b.x >= a.x + a.w - 1) {
        // 往右：从右边出发；目标在同一排就进左边（同一个框收到多条时错开），在上／下排就进框边
        x1 = a.x + a.w; y1 = cy(a);
        const k = into.get(b) || 0; into.set(b, k + 1);
        if (Math.abs(cy(b) - cy(a)) < b.h / 2 + 4) { x2 = b.x; y2 = cy(b) + ((k % 5) - 2) * 6; }
        else [x2, y2] = edge(b, x1, y1);
      } else { [x1, y1] = edge(a, cx(b), cy(b)); [x2, y2] = edge(b, cx(a), cy(a)); }
      lines.push(line(x1, y1, x2, y2));
      paths.set(e.from + ">" + e.to, [x1, y1, x2, y2]);
      // 这条路径有被调节的话，中间要留给调节箭头：编号移到靠起点那一段
      const moderated = mods.some((m) => m.on && m.on[0] === e.from && m.on[1] === e.to);
      const t = moderated ? 0.24 : 0.5;
      if (e.hyp) tags.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, e.hyp]);
    }
    // 同一条路径有好几个调节变数：箭头落点沿线错开
    const seenOn = new Map();
    const pointOn = (m) => {
      const p = paths.get(m.on[0] + ">" + m.on[1]);
      if (!p) return null;
      const same = mods.filter((z) => z.on && keyOf(z.on) === keyOf(m.on));
      const k = seenOn.get(keyOf(m.on)) || 0; seenOn.set(keyOf(m.on), k + 1);
      const t = 0.5 + (k - (same.length - 1) / 2) * 0.2;
      return [p[0] + (p[2] - p[0]) * t, p[1] + (p[3] - p[1]) * t];
    };

    // 调节变数：放在被调节那条箭头中点的正上方／正下方，箭头指到线上
    const MB = new Map();
    const placeRow = (list, rowY, above) => {
      const used = [];
      for (const m of list) {
        const target = pointOn(m);
        if (!target) continue;
        const b = modBoxOf(m);
        b.y = above ? rowY : rowY;
        let bx = Math.max(PAD, Math.min(GW - PAD - b.w, target[0] - b.w / 2));
        while (used.some(([ux, uw]) => bx < ux + uw + 18 && bx + b.w + 18 > ux)) bx += 24;
        if (bx + b.w > GW - PAD) GW = bx + b.w + PAD;
        b.x = bx; used.push([bx, b.w]);
        MB.set(m.from, { b, target });
        const sx = Math.max(b.x + 14, Math.min(b.x + b.w - 14, target[0]));
        const sy = above ? b.y + b.h : b.y;
        lines.push(line(sx, sy, target[0], target[1] + (above ? -2 : 2)));
        if (m.hyp) tags.push([sx + (target[0] - sx) * 0.38, sy + (target[1] - sy) * 0.38, m.hyp]);  // 靠调节框这头，中段留给被调节的调节
      }
    };
    placeRow(modsTop, topRowY, true);
    placeRow(modsBot, botRowY, false);
    // 被调节的调节：W 放在 Z 旁边，箭头指向 Z 那条调节箭头的中点
    for (const m of mods.filter((z) => z.on_mod != null)) {
      const z = MB.get(m.on_mod);
      if (!z) continue;
      const b = makeBox(items[m.from]);
      b.y = z.b.y;
      b.x = z.b.x + z.b.w + 56;
      if (b.x + b.w > GW - PAD) GW = b.x + b.w + PAD;
      MB.set(m.from, { b, target: null });
      const zs = [Math.max(z.b.x + 14, Math.min(z.b.x + z.b.w - 14, z.target[0])), z.b.y < z.target[1] ? z.b.y + z.b.h : z.b.y];
      const mx = zs[0] + (z.target[0] - zs[0]) * 0.64, my = zs[1] + (z.target[1] - zs[1]) * 0.64;  // 落在 Z 箭头靠线那段，避开 Z 的编号
      const [x1, y1] = edge(b, mx, my);
      lines.push(line(x1, y1, mx, my));
      if (m.hyp) tags.push([(x1 + mx) / 2, (y1 + my) / 2, m.hyp]);
    }
    const botBoxes = [...MB.values()].map((o) => o.b).filter((b) => b.y >= botRowY - 1);
    let height = (botBoxes.length ? botRowY + Math.max(...botBoxes.map((b) => b.h)) : y) + PAD;

    // 控制变数：右下角的虚线框
    let ctrlSvg = "";
    if (ctrls.length) {
      const title = lang === "en" ? "Control variables" : PR.t("控制变数");
      const rows = [];
      ctrls.forEach((v) => wrap(name(v), 200, 13).forEach((t, i) => rows.push((i ? "  " : "• ") + t)));
      const w = Math.max(170, Math.min(240, Math.max(textWidth(title, 13), ...rows.map((r) => textWidth(r, 13))) + 32));
      const h = 34 + rows.length * 19 + 10;
      const lastCol = colX[maxL] + colW[maxL];
      const cxr = Math.min(GW - PAD, lastCol) - w;
      const top = height - PAD + 24;
      ctrlSvg = '<rect x="' + cxr.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h + '" rx="10" fill="#fafafa" stroke="#9aa0a6" stroke-width="1.2" stroke-dasharray="5 4"/>' +
        '<text x="' + (cxr + 16).toFixed(1) + '" y="' + (top + 23).toFixed(1) + '" font-size="13" font-weight="700" fill="' + INK + '">' + esc(title) + "</text>" +
        rows.map((t, i) => '<text x="' + (cxr + 16).toFixed(1) + '" y="' + (top + 44 + i * 19).toFixed(1) + '" font-size="13" fill="' + LINE + '">' + esc(t) + "</text>").join("");
      height = top + h + PAD;
    }
    const head = label ? '<text x="' + PAD + '" y="' + (PAD + 4) + '" font-size="12" fill="' + MUTED + '" letter-spacing=".3">' + esc((lang === "en" ? "Structure · " : PR.t("结构 · ")) + label) + "</text>" : "";
    const boxes = [...B.values(), ...[...MB.values()].map((o) => o.b)].map(drawBox).join("");
    return '<svg xmlns="' + NS + '" viewBox="0 0 ' + Math.ceil(GW) + " " + Math.ceil(height) + '" width="' + Math.ceil(GW) + '" height="' + Math.ceil(height) +
      '" font-family="Noto Sans TC, PingFang TC, Microsoft JhengHei, Segoe UI, Helvetica, Arial, sans-serif">' +
      '<defs><marker id="fw-arrow" viewBox="0 0 10 10" refX="9.2" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0.8L10 5L0 9.2L2.6 5z" fill="' + LINE + '"/></marker></defs>' +
      '<rect width="100%" height="100%" fill="#fff"/>' + head + groupSvg + lines.join("") + boxes + tags.map((t) => tag(...t)).join("") + ctrlSvg + "</svg>";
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
