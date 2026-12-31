/* 研究架构图：依「研究变数」（variables.py）画出自变数、依变数、中介、调节、控制变数的关系。
   取代原本的论文心智图（研究脉络面板）。AI 会列出每一条箭头（links）；没有箭头的旧资料，依角色补上常见的箭头。
   排法照统计笔记的图：没有箭头指向的放最左，往右一层一层排；被直接效果跨过去的中介抬到上面（三角形），
   调节变数的箭头指向它调节的那条路径，控制变数列在右下角的虚线框。
   PR.framework.svg(items, lang, variables) 回传 SVG 字串；PR.framework.mount(panel) 接到研究脉络面板。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const NS = "http://www.w3.org/2000/svg";
  // 外观照管理学期刊的研究架构图：白底黑线、直角方框、衬线字，假设编号直接写在箭头旁边
  const INK = "#111111", LINE = "#111111", MUTED = "#6b7280", FONT = 15, LH = 20, PAD = 28;
  const FILL = {};
  const SERIF = "Times New Roman, Noto Serif TC, Source Han Serif TC, PMingLiU, Songti TC, Noto Serif SC, serif";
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
      '" fill="#fff" stroke="' + INK + '" stroke-width="1.2"/>' +
      '<text text-anchor="middle" font-size="' + FONT + '" fill="' + INK + '">' +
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
    '" fill="none" stroke="' + LINE + '" stroke-width="1.2" marker-end="url(#fw-arrow)"/>';
  // 假设编号：斜体小字写在箭头旁边（横的写在线上方，直的写在线右边），白色描边让它压在线上也看得清楚
  function tag(x, y, text, upright) {
    if (!text) return "";
    const at = upright ? 'x="' + (x + 7).toFixed(1) + '" y="' + (y + 5).toFixed(1) + '" text-anchor="start"' : 'x="' + x.toFixed(1) + '" y="' + (y - 7).toFixed(1) + '" text-anchor="middle"';
    return "<text " + at + ' font-size="14" font-style="italic" fill="' + INK + '" stroke="#fff" stroke-width="4" stroke-linejoin="round" paint-order="stroke">' + esc(text) + "</text>";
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
    // 同一条路径上有几个调节变数，栏距要够把它们并排放在那条线上方
    const need = new Map();
    mods.filter((m) => m.on && level.has(m.on[0]) && level.has(m.on[1])).forEach((m) => {
      const k = keyOf(m.on), o = need.get(k) || { w: 0, n: 0, span: Math.max(1, level.get(m.on[1]) - level.get(m.on[0])) };
      o.w += makeBox(items[m.from]).w; o.n += 1; need.set(k, o);
    });
    const GAP = Math.max(96, ...[...need.values()].map((o) => (o.w + 28 * (o.n - 1) + 80) / o.span));
    let x = PAD;
    const colX = colW.map((w) => { const left = x; x += w + GAP; return left; });
    let GW = Math.max(720, x - GAP + PAD);
    const stretch = (GW - PAD * 2 - colW.reduce((a, b) => a + b, 0)) / Math.max(1, maxL);  // 图比 720 窄时把栏距拉开
    colX.forEach((_, c) => { colX[c] = PAD + colW.slice(0, c).reduce((a, b) => a + b, 0) + stretch * c; });
    cols.forEach((list, c) => list.forEach((n) => { const b = B.get(n); b.x = colX[c] + (colW[c] - b.w) / 2; }));

    const colH = (list) => list.reduce((h, n) => h + B.get(n).h, 0) + Math.max(0, list.length - 1) * 28;
    const modBoxOf = (m) => makeBox(items[m.from]);
    const pathLevelsUp = (m) => m.on && m.on.some((n) => skipped.has(level.get(n)));
    // 调节变数照惯例放在上面往下指；只有上面已经有一排中介、被调节的又是下面那条主线时才放下面
    const hasUpper = cols.some((list, c) => skipped.has(c) && list.length);
    const modsTop = mods.filter((m) => m.on && (pathLevelsUp(m) || !hasUpper));
    const modsBot = mods.filter((m) => !modsTop.includes(m) && m.on);
    let y = PAD;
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
        '" fill="none" stroke="#555" stroke-width="1" stroke-dasharray="5 4"/>';
      const x1 = a.x + a.w, y1 = cy(a), x2 = gx0, y2 = Math.max(gy0 + 12, Math.min(gy1 - 12, y1));
      lines.push(line(x1, y1, x2, y2));
      list.forEach((e) => paths.set(e.from + ">" + e.to, [x1, y1, x2, y2]));
      const hyps = [...new Set(list.map((e) => e.hyp).filter(Boolean))];
      const moderated = mods.some((m) => m.on && groupOf.get(m.on[0] + ">" + m.on[1]) === groupOf.get(list[0].from + ">" + list[0].to));
      if (hyps.length === 1) { const t = moderated ? 0.24 : 0.5; tags.push([x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, hyps[0]]); }
      else list.forEach((e, i) => { if (e.hyp) tags.push([bs[i].x - 12 - textWidth(e.hyp, 14) / 2, cy(bs[i]) + 12, e.hyp]); });  // 各自的编号标在框左边
    });
    for (const e of effects) {
      if (groupOf.has(e.from + ">" + e.to)) continue;
      const a = B.get(e.from), b = B.get(e.to);
      let x1, y1, x2, y2;
      if (b.x >= a.x + a.w - 1) {
        // 往右：从右边出发；目标在同一排就进左边（同一个框收到多条时错开），在上／下排就进框边
        x1 = a.x + a.w; y1 = cy(a);
        const k = into.get(b) || 0; into.set(b, k + 1);
        // 同一排进到同一个框的箭头有几条就上下错开几条；只有一条时对准框的正中间（不会歪一边）
        const same = effects.filter((o) => o.to === e.to && !groupOf.has(o.from + ">" + o.to) && B.get(o.from) && B.get(o.from).x + B.get(o.from).w <= b.x + 1 &&
          Math.abs(cy(b) - cy(B.get(o.from))) < b.h / 2 + 4).length;
        if (Math.abs(cy(b) - cy(a)) < b.h / 2 + 4) { x2 = b.x; y2 = cy(b) + (Math.min(k, 4) - (Math.min(same, 5) - 1) / 2) * 8; }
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
    // 同一条路径的调节变数并排、置中在那条线的上方（或下方），箭头垂直指到线上
    const used = [];
    const placeRow = (list, rowY, above) => {
      const byKey = new Map();
      list.forEach((m) => { const k = keyOf(m.on); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(m); });
      for (const group of byKey.values()) {
        const p = paths.get(group[0].on[0] + ">" + group[0].on[1]);
        if (!p) continue;
        const [x1, y1, x2, y2] = p, lo = Math.min(x1, x2), hi = Math.max(x1, x2);
        const bs = group.map((m) => { const bx = modBoxOf(m); bx.y = rowY; return bx; });
        const total = bs.reduce((t, bx) => t + bx.w, 0) + 28 * (bs.length - 1);
        let x = Math.max(PAD, (lo + hi) / 2 - total / 2);
        while (used.some(([ux, uw, uy]) => uy === rowY && x < ux + uw + 28 && x + total + 28 > ux)) x += 24;
        used.push([x, total, rowY]);
        group.forEach((m, i) => {
          const bx = bs[i];
          bx.x = x; x += bx.w + 28;
          if (bx.x + bx.w > GW - PAD) GW = bx.x + bx.w + PAD;
          let tx = Math.max(lo + 14, Math.min(hi - 14, cx(bx)));
          const ty = hi - lo < 1 ? pointOn(m)[1] : y1 + (y2 - y1) * ((tx - x1) / (x2 - x1 || 1));
          if (hi - lo < 1) tx = pointOn(m)[0];
          MB.set(m.from, { b: bx, target: [tx, ty] });
          const sx = Math.max(bx.x + 14, Math.min(bx.x + bx.w - 14, tx)), sy = above ? bx.y + bx.h : bx.y;
          lines.push(line(sx, sy, tx, ty + (above ? -2 : 2)));
          if (m.hyp) tags.push([sx + (tx - sx) * 0.45, sy + (ty - sy) * 0.45, m.hyp, true]);  // 写在调节箭头右边
        });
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
      if (m.hyp) tags.push([(x1 + mx) / 2, (y1 + my) / 2, m.hyp]);  // 横向的箭头，写在上方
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
      // 放在依变数正下方，虚线箭头指向依变数（下面没有调节变数挡着时）
      const dvs = [...B.entries()].filter(([n]) => items[n].role === "dv").map(([, b]) => b).sort((p, q) => (q.x - p.x) || (q.y + q.h - p.y - p.h));
      const dv = dvs[0];
      let cxr = Math.min(GW - PAD, lastCol) - w;
      if (dv) cxr = Math.max(PAD, Math.min(GW - PAD - w, cx(dv) - w / 2));
      const top = height - PAD + 24;
      if (dv && !botBoxes.length) {
        const gBottom = groups.length && groups.some((list) => list.some((e2) => B.get(e2.to) === dv)) ? Math.max(...dvs.filter((b) => b.x === dv.x).map((b) => b.y + b.h)) + 14 : dv.y + dv.h;
        ctrlSvg += '<path d="M' + (cxr + w / 2).toFixed(1) + " " + top.toFixed(1) + "L" + (cxr + w / 2).toFixed(1) + " " + (gBottom + 2).toFixed(1) +
          '" fill="none" stroke="#555" stroke-width="1" stroke-dasharray="5 4" marker-end="url(#fw-arrow)"/>';
      }
      ctrlSvg += '<rect x="' + cxr.toFixed(1) + '" y="' + top.toFixed(1) + '" width="' + w.toFixed(1) + '" height="' + h + '" fill="#fff" stroke="#555" stroke-width="1" stroke-dasharray="5 4"/>' +
        '<text x="' + (cxr + 16).toFixed(1) + '" y="' + (top + 23).toFixed(1) + '" font-size="13" font-weight="700" fill="' + INK + '">' + esc(title) + "</text>" +
        rows.map((t, i) => '<text x="' + (cxr + 16).toFixed(1) + '" y="' + (top + 44 + i * 19).toFixed(1) + '" font-size="13" fill="' + LINE + '">' + esc(t) + "</text>").join("");
      height = top + h + PAD;
    }
    const head = "";  // 结构名称改写在面板的图下方（期刊的图里不会有这行）
    const boxes = [...B.values(), ...[...MB.values()].map((o) => o.b)].map(drawBox).join("");
    return '<svg xmlns="' + NS + '" viewBox="0 0 ' + Math.ceil(GW) + " " + Math.ceil(height) + '" width="' + Math.ceil(GW) + '" height="' + Math.ceil(height) +
      '" font-family="' + SERIF + '">' +
      '<defs><marker id="fw-arrow" viewBox="0 0 10 10" refX="9.2" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 1L10 5L0 9z" fill="' + LINE + '"/></marker></defs>' +
      '<rect width="100%" height="100%" fill="#fff"/>' + head + groupSvg + lines.join("") + boxes + tags.map((t) => tag(...t)).join("") + ctrlSvg + "</svg>";
  }

  /* ---------- 研究脉络面板里的区块 ---------- */
  const items = () => ((S.paper && S.paper.variables) || {}).items || [];

  function paint(panel) {
    const view = panel.querySelector("#rp-framework");
    if (!view) return;
    const list = items();
    const vars = (S.paper && S.paper.variables) || {};
    const out = list.length ? svg(list, null, vars) : "";
    const note = out && vars.structure_label ? '<p class="rp-fw-note">' + PR.esc(PR.t("结构：{name}", { name: vars.structure_label })) + "</p>" : "";
    view.innerHTML = out ? out + note : '<div class="rp-map-empty"><p>' + PR.esc(PR.t("还没画架构图")) + "</p><span>" +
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
