/* 论文简报编辑器：AI 把整篇整理成报告用的投影片，在阅读器里直接看、直接改字，也可以叫 AI 改某一页或整份，最后汇出 PowerPoint。
   版式和汇出的 .pptx 一致（slides.py）：浅灰底、左侧淡蓝直条、金褐小标、衬线标题、淡蓝／米色卡片。
   任何翻译引擎都能用（Claude Code、Codex、Antigravity、API 金钥）。大纲存在论文资料夹的 slides.json。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  let spec = null, cur = 0, dlg = null, saveTimer = 0, busy = false, tables = {};  // tables：表 id → 原文表格截图

  // 色调（和 slides.py 的 THEMES 一样，全部浅色底）：bg、bar、acc、ink、muted、tint、card、rule、foot、line
  const THEMES = {
    teal: ["青灰", "#F7F7F4", "#3F5B6E", "#3E6670", "#22313C", "#6B7780", "#E3EBE9", "#FFFFFF", "#D5DDE2", "#8A949B", "#CFD8DC"],  // i18n-ok: 名称在下面用 PR.t 翻译
    navy: ["藏青", "#F6F7F9", "#1F3A5F", "#2E5A88", "#1C2733", "#5F6B7A", "#E2EAF3", "#FFFFFF", "#D3DCE6", "#8792A0", "#CDD6E0"],  // i18n-ok: 名称在下面用 PR.t 翻译
    sand: ["米褐", "#FAF7F1", "#7A5C3E", "#9A6B3F", "#2E2721", "#7A6E62", "#F1E7D8", "#FFFFFF", "#E3D8C8", "#9A8F84", "#DDD2C2"],  // i18n-ok: 名称在下面用 PR.t 翻译
    sage: ["鼠尾草绿", "#F6F8F4", "#4D6B4F", "#5E7F5A", "#222B22", "#687363", "#E4ECDF", "#FFFFFF", "#D4DDCE", "#8B9585", "#CBD5C5"],  // i18n-ok: 名称在下面用 PR.t 翻译
    plum: ["灰紫", "#F8F6F8", "#5B4466", "#7A5A86", "#2A2230", "#706878", "#ECE4F0", "#FFFFFF", "#DDD3E2", "#958C9B", "#D6CCDC"],  // i18n-ok: 名称在下面用 PR.t 翻译
    mono: ["黑白灰", "#FAFAFA", "#333333", "#555555", "#1A1A1A", "#6E6E6E", "#EDEDED", "#FFFFFF", "#D9D9D9", "#8F8F8F", "#D0D0D0"],  // i18n-ok: 名称在下面用 PR.t 翻译
  };
  function applyTheme() {
    const t = THEMES[(spec && spec.theme) || "teal"] || THEMES.teal;
    ["bg", "bar", "acc", "ink", "muted", "tint", "card", "rule", "foot", "line"].forEach((k, i) => dlg.style.setProperty("--sd-" + k, t[i + 1]));
    const sel = dlg.querySelector(".sd-theme");
    if (sel) sel.value = (spec && spec.theme) || "teal";
  }
  const esc = (s) => PR.esc(String(s == null ? "" : s));
  const blocks = () => Object.fromEntries(((S.paper && S.paper.blocks) || []).map((b) => [b.id, b]));
  /* 可以拖动的区块：小标、标题、副标、页尾、整块内容（body）、每张卡片（card.N）；位移存在 slide.pos，汇出时照着移 */
  let MS = null;  // 正在画的那一页
  const mv = (key) => {
    const o = (MS && MS.pos && MS.pos[key]) || null;
    return ' data-move="' + key + '"' + (o ? ' style="transform:translate(' + o[0] + "px," + o[1] + 'px)"' : "");
  };
  const MOVABLE = ["eyebrow", "title", "sub", "foot"];
  const ed = (f, text, cls, tag) => "<" + (tag || "p") + ' class="' + (cls || "") + '" data-f="' + f + '"' +
    (MS && !["cover", "thanks"].includes(MS.kind) && MOVABLE.includes(f) ? mv(f) : "") + ' contenteditable="true" spellcheck="false">' + esc(text) + "</" + (tag || "p") + ">";

  function cardsHtml(list, base, opts) {
    list = (list || []).filter((c) => c && typeof c === "object");
    if (!list.length) return "";
    const n = list.length, cols = (opts && opts.cols) || (n <= 3 ? n : n === 4 ? 2 : 3);
    return '<div class="sd-cards" style="grid-template-columns:repeat(' + cols + ',1fr)">' + list.map((c, i) =>
      '<div class="sd-card' + (c.warm ? " warm" : "") + '"' + mv("card." + i) + ">" + (opts && opts.numbered ? '<p class="sd-num">' + String(i + 1).padStart(2, "0") + "</p>" : "") +
      ed(base + "." + i + ".head", c.head, "sd-ct") + ed(base + "." + i + ".text", c.text, "sd-tx") + "</div>").join("") + "</div>";
  }

  function tableHtml(b) {
    const cell = (c) => esc(String(c == null ? "" : c).replace(/‖|\*\*/g, ""));
    return '<table class="sd-table"><thead>' + (b.head || []).map((r) => "<tr>" + r.map((c) => "<th>" + cell(c) + "</th>").join("") + "</tr>").join("") +
      "</thead><tbody>" + (b.rows || []).slice(0, 14).map((r) => "<tr>" + r.map((c) => "<td>" + cell(c) + "</td>").join("") + "</tr>").join("") + "</tbody></table>";
  }

  /* 一张投影片的 HTML（1920×1080，外面再缩放） */
  function slideHtml(s, i) {
    const k = s.kind || "cards", B = blocks();
    MS = s;
    if (k === "cover") {
      return '<div class="sd-slide cover"><i class="sd-bar"></i><div class="sd-art"><i class="a1"></i><i class="a2"></i><i class="a3"></i><i class="road"></i></div>' +
        '<div class="sd-cover-text"' + mv("body") + '><i class="sd-rule"></i>' + ed("title", s.title, "sd-cover-title") + ed("sub", s.sub, "sd-cover-sub") + ed("authors", s.authors, "sd-cover-auth") +
        ed("presenter", s.presenter != null ? s.presenter : PR.t("报告人："), "sd-cover-me") + "</div></div>";
    }
    if (k === "thanks") return '<div class="sd-slide cover thanks"><i class="sd-bar"></i><div class="sd-art"><i class="a1"></i><i class="a2"></i><i class="a3"></i><i class="road"></i></div><div class="sd-cover-text"' + mv("body") + '><i class="sd-rule"></i>' + ed("title", s.title || PR.t("谢谢聆听"), "sd-thanks") + ed("sub", s.sub, "sd-cover-sub") + "</div></div>";
    let body = "";
    if (k === "outline") body = cardsHtml(s.cards || (spec.sections || []).map((t) => ({ head: t, text: "" })), "cards", { numbered: true });
    else if (k === "flow") {
      const st = (s.steps || s.cards || []).filter((c) => c && typeof c === "object");
      body = '<div class="sd-flow">' + st.map((c, j) => (j ? '<i class="sd-arrow"></i>' : "") + '<div class="sd-card' + (j === st.length - 1 ? " warm" : "") + '"' + mv("card." + j) + '><p class="sd-num">' + (j + 1) + "</p>" +
        ed("steps." + j + ".head", c.head, "sd-ct") + ed("steps." + j + ".text", c.text, "sd-tx") + "</div>").join("") + "</div>";
    } else if (k === "list") {
      const rows = (s.items || s.cards || []).filter((c) => c && typeof c === "object");
      const base = s.items ? "items" : "cards";
      body = '<div class="sd-list">' + rows.map((c, j) => '<div class="sd-li"><b>' + String(j + 1).padStart(2, "0") + "</b>" + ed(base + "." + j + ".head", c.head, "sd-li-h") + ed(base + "." + j + ".text", c.text, "sd-li-t") + "</div>").join("") + "</div>";
    } else if (k === "key") body = (s.statement != null ? '<div class="sd-key">' + ed("statement", s.statement, "") + "</div>" : "") + cardsHtml(s.cards, "cards");
    else if (k === "figure" && B[s.figure] && B[s.figure].src) {
      const b = B[s.figure];
      body = '<div class="sd-split"><figure class="sd-fig"><img src="' + PR.imageUrl(b.src) + '" alt=""><figcaption>' + esc(b.caption_zh || b.caption_en || "") + "</figcaption></figure>" + cardsHtml(s.cards, "cards", { cols: 1 }) + "</div>";
    } else if (k === "framework" && PR.framework) {
      const vars = (S.paper && S.paper.variables) || {};
      const svg = (vars.items || []).length ? PR.framework.svg(vars.items, null, vars) : "";
      body = '<div class="sd-split"><div class="sd-fig">' + (svg || '<p class="sd-empty">' + esc(PR.t("先在「研究脉络」画出研究架构图，这里就会放进去。")) + "</p>") + "</div>" + cardsHtml(s.cards, "cards", { cols: 1 }) + "</div>";
    } else if (k === "table" && B[s.table]) {
      const b = B[s.table];
      body = (tables[b.id] ? '<figure class="sd-fig sd-tbl-img"><img src="' + PR.imageUrl(tables[b.id]) + '" alt=""></figure>' : tableHtml(b)) + '<p class="sd-cap">' + esc(b.caption_zh || b.caption_en || "") + "</p>" + (s.callout != null ? '<div class="sd-callout">' + ed("callout", s.callout, "") + "</div>" : "");
    } else if (k === "refs") body = '<div class="sd-refs">' + (s.bullets || []).map((t, j) => ed("bullets." + j, t, "")).join("") + "</div>";
    else body = cardsHtml(s.cards || (s.bullets || []).map((t) => ({ head: "", text: t })), "cards");
    return '<div class="sd-slide"><i class="sd-bar"></i><i class="sd-footline"></i><p class="sd-pg">' + (i + 1) + "</p>" +
      '<div class="sd-main">' + ed("eyebrow", s.eyebrow, "sd-eyebrow") + ed("title", s.title, "sd-h2", "h2") + (s.sub != null ? ed("sub", s.sub, "sd-sub") : "") +
      '<div class="sd-body"' + mv("body") + ">" + body + "</div></div>" + (s.foot ? ed("foot", s.foot, "sd-foot") : '<p class="sd-foot"' + mv("foot") + ">" + esc(spec.cite || "") + "</p>") + "</div>";
  }

  function setPath(obj, path, value) {
    const keys = path.split(".");
    let o = obj;
    keys.slice(0, -1).forEach((k, j) => { if (o[k] == null) o[k] = /^\d+$/.test(keys[j + 1]) ? [] : {}; o = o[k]; });
    o[keys[keys.length - 1]] = value;
  }

  function scaleFit(frame) {
    const slide = frame.querySelector(".sd-slide");
    if (slide) slide.style.transform = "scale(" + frame.clientWidth / 1920 + ")";
  }

  function render() {
    if (!dlg) return;
    const list = dlg.querySelector(".sd-thumbs"), stage = dlg.querySelector(".sd-stage");
    if (!spec || !(spec.slides || []).length) {
      list.innerHTML = "";
      stage.innerHTML = '<div class="sd-start"><p>' + esc(PR.t("AI 会读整篇论文，整理成报告用的投影片（背景、假设、方法、结果、图表都会放），之后可以直接改字，或叫 AI 改。")) +
        '</p><button class="btn accent" data-sd="generate">' + esc(PR.t("生成简报")) + "</button></div>";
      dlg.querySelector(".sd-side-panel").hidden = true;
      return;
    }
    cur = Math.max(0, Math.min(cur, spec.slides.length - 1));
    applyTheme();
    renderThumbs();
    stage.innerHTML = '<div class="sd-frame big">' + slideHtml(spec.slides[cur], cur) + "</div>";
    scaleFit(stage.querySelector(".sd-frame"));
    const side = dlg.querySelector(".sd-side-panel");
    side.hidden = false;
    side.querySelector(".sd-notes").value = spec.slides[cur].speaker || "";
    side.querySelector(".sd-count").textContent = PR.t("第 {n} / {total} 页", { n: cur + 1, total: spec.slides.length });
  }

  /* 只重画左边的缩图（改字时不能重画中间那张，不然正在编辑的框会被换掉、点不进去） */
  function renderThumbs() {
    const list = dlg.querySelector(".sd-thumbs"), top = list.scrollTop;
    list.innerHTML = spec.slides.map((s, i) => '<button class="sd-thumb' + (i === cur ? " on" : "") + '" data-i="' + i + '"><span class="sd-frame">' + slideHtml(s, i) + "</span><em>" + (i + 1) + "</em></button>").join("");
    list.querySelectorAll(".sd-frame").forEach((f) => { f.querySelectorAll("[contenteditable]").forEach((e) => e.removeAttribute("contenteditable")); scaleFit(f); });
    list.scrollTop = top;
  }

  function queueSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      try { await PR.api("/api/p/" + PR.pid + "/slides", { method: "POST", body: { op: "save", spec } }); }
      catch (e) { PR.toast(PR.t("简报没存成：{msg}", { msg: esc(e.message) })); }
    }, 700);
  }

  async function call(body, label) {
    if (busy) return;
    busy = true;
    dlg.classList.add("busy");
    dlg.querySelector(".sd-status").textContent = label;
    try {
      const r = await PR.api("/api/p/" + PR.pid + "/slides", { method: "POST", body });
      if (r.spec) { spec = r.spec; render(); }
      return r;
    } catch (e) {
      PR.toast(PR.t("没做成：{msg}", { msg: esc(PR.errorText ? PR.errorText(e) : e.message) }));
    } finally {
      busy = false;
      dlg.classList.remove("busy");
      dlg.querySelector(".sd-status").textContent = "";
    }
  }

  /* 研究架构图转成 PNG 给 PowerPoint 用 */
  function frameworkPng() {
    const vars = (S.paper && S.paper.variables) || {};
    if (!PR.framework || !(vars.items || []).length) return Promise.resolve(null);
    const svg = PR.framework.svg(vars.items, null, vars);
    if (!svg) return Promise.resolve(null);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement("canvas"), k = 2.5;
        c.width = img.width * k; c.height = img.height * k;
        const g = c.getContext("2d"); g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        resolve(c.toDataURL("image/png"));
      };
      img.onerror = () => resolve(null);
      img.src = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(svg)));
    });
  }

  async function exportPptx() {
    const png = await frameworkPng();
    const r = await call({ op: "export", framework_png: png }, PR.t("正在排成 PowerPoint…"));
    if (!r || !r.base64) return;
    const desk = window.easyreadDesktop;
    if (desk && desk.saveFile) {
      const res = await desk.saveFile({ filename: r.filename, contentBase64: r.base64, filters: [{ name: "PowerPoint", extensions: ["pptx"] }] });
      if (res && !res.canceled) PR.toast(PR.t("已存好简报"));
      return;
    }
    const bin = Uint8Array.from(atob(r.base64), (c) => c.charCodeAt(0));
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([bin], { type: "application/vnd.openxmlformats-officedocument.presentationml.presentation" }));
    a.download = r.filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  }

  function build() {
    dlg = document.createElement("div");
    dlg.className = "dialog-backdrop";
    dlg.id = "slidesDlg";
    dlg.innerHTML = '<div class="dialog sd-dialog"><div class="sd-top"><h2>' + esc(PR.t("论文简报")) + '</h2><span class="sd-status"></span><span class="grow"></span>' +
      '<button class="btn line sm" data-sd="regenerate">' + esc(PR.t("整份重新生成")) + '</button><button class="btn accent sm" data-sd="export">' + esc(PR.t("汇出 PowerPoint")) + '</button>' +
      '<button class="btn line sm" data-sd="close">' + esc(PR.t("关闭")) + "</button></div>" +
      '<div class="sd-wrap"><div class="sd-thumbs"></div><div class="sd-center"><div class="sd-stage"></div></div>' +
      '<aside class="sd-side-panel"><div class="sd-row"><b class="sd-count"></b><span class="grow"></span>' +
      '<button class="btn icon line sm" data-sd="up" title="' + esc(PR.t("往前移")) + '">↑</button><button class="btn icon line sm" data-sd="down" title="' + esc(PR.t("往后移")) + '">↓</button>' +
      '<button class="btn icon line sm" data-sd="reset" title="' + esc(PR.t("还原这页的位置")) + '">⟲</button><button class="btn icon line sm" data-sd="dup" title="' + esc(PR.t("复制这页")) + '">⧉</button><button class="btn icon line sm" data-sd="del" title="' + esc(PR.t("删除这页")) + '">✕</button></div>' +
      '<label class="sd-label">' + esc(PR.t("色调")) + '</label><select class="input sd-theme">' +
      Object.entries(THEMES).map(([k, t]) => '<option value="' + k + '">' + esc(PR.t(t[0])) + "</option>").join("") + "</select>" +
      '<label class="sd-label">' + esc(PR.t("请 AI 修改")) + '</label><textarea class="input sd-ask" rows="4" placeholder="' + esc(PR.t("例如：这页字太多，拆成两页；把结果改成表格；加上样本数")) + '"></textarea>' +
      '<div class="sd-row"><button class="btn accent sm" data-sd="revise-one">' + esc(PR.t("改这一页")) + '</button><button class="btn line sm" data-sd="revise-all">' + esc(PR.t("改整份")) + "</button></div>" +
      '<label class="sd-label">' + esc(PR.t("讲稿")) + '</label><textarea class="input sd-notes" rows="8"></textarea>' +
      '<p class="hint">' + esc(PR.t("投影片上的字可以直接点进去改，会自动存。汇出的 PowerPoint 每页都附讲稿（备忘稿）。")) + "</p></aside></div></div>";
    document.body.append(dlg);
    dlg.addEventListener("click", (e) => {
      if (e.target === dlg) return close();
      const t = e.target.closest("[data-i]");
      if (t) { cur = +t.dataset.i; render(); return; }
      const b = e.target.closest("[data-sd]");
      if (!b) return;
      const act = b.dataset.sd, ask = dlg.querySelector(".sd-ask");
      if (act === "close") close();
      else if (act === "generate" || act === "regenerate") {
        if (act === "regenerate" && !confirm(PR.t("整份重新生成会取代目前的简报（包括你改过的字），确定吗？"))) return;
        call({ op: "generate", framework: !!((S.paper && S.paper.variables) || {}).items }, PR.t("AI 正在读整篇论文、排投影片…（约一两分钟）"));
      } else if (act === "export") exportPptx();
      else if (act === "revise-one" || act === "revise-all") {
        if (!ask.value.trim()) return ask.focus();
        call({ op: "revise", instruction: ask.value, index: act === "revise-one" ? cur : null }, act === "revise-one" ? PR.t("AI 正在改这一页…") : PR.t("AI 正在改整份…"))
          .then((r) => { if (r) ask.value = ""; });
      } else if (spec && spec.slides.length) {
        const sl = spec.slides;
        if (act === "up" && cur > 0) { [sl[cur - 1], sl[cur]] = [sl[cur], sl[cur - 1]]; cur--; }
        else if (act === "down" && cur < sl.length - 1) { [sl[cur + 1], sl[cur]] = [sl[cur], sl[cur + 1]]; cur++; }
        else if (act === "reset") delete sl[cur].pos;
        else if (act === "dup") { sl.splice(cur + 1, 0, JSON.parse(JSON.stringify(sl[cur]))); cur++; }
        else if (act === "del" && sl.length > 1 && confirm(PR.t("删除这一页？"))) sl.splice(cur, 1);
        else return;
        render(); queueSave();
      }
    });
    // 拖动：滑鼠移到区块上，左上角出现把手「⠿」，按住把手拖到想要的位置；「还原位置」清掉这页的位移
    const grip = document.createElement("button");
    grip.className = "sd-grip"; grip.textContent = "⠿"; grip.title = PR.t("按住拖动位置"); grip.hidden = true;
    dlg.querySelector(".sd-center").append(grip);
    let hover = null, drag = null;
    const center = dlg.querySelector(".sd-center");
    center.addEventListener("mouseover", (e) => {
      if (drag) return;
      const el = e.target.closest(".sd-stage [data-move]");
      if (!el || el === hover) return;
      hover = el;
      const r = el.getBoundingClientRect(), c = center.getBoundingClientRect();
      grip.style.left = (r.left - c.left + center.scrollLeft - 22) + "px";
      grip.style.top = (r.top - c.top + center.scrollTop - 4) + "px";
      grip.hidden = false;
    });
    grip.addEventListener("mousedown", (e) => {
      if (!hover || !spec) return;
      e.preventDefault();
      const key = hover.dataset.move, pos = (spec.slides[cur].pos || {})[key] || [0, 0];
      const scale = dlg.querySelector(".sd-stage .sd-frame").clientWidth / 1920;
      drag = { el: hover, key, x: e.clientX, y: e.clientY, ox: pos[0], oy: pos[1], scale, gx: parseFloat(grip.style.left), gy: parseFloat(grip.style.top) };
    });
    window.addEventListener("mousemove", (e) => {
      if (!drag) return;
      const dx = Math.round(drag.ox + (e.clientX - drag.x) / drag.scale), dy = Math.round(drag.oy + (e.clientY - drag.y) / drag.scale);
      drag.el.style.transform = "translate(" + dx + "px," + dy + "px)";
      drag.now = [dx, dy];
      grip.style.left = drag.gx + (e.clientX - drag.x) + "px"; grip.style.top = drag.gy + (e.clientY - drag.y) + "px";
    });
    window.addEventListener("mouseup", () => {
      if (!drag) return;
      if (drag.now) {
        const sl = spec.slides[cur];
        sl.pos = sl.pos || {};
        if (drag.now[0] || drag.now[1]) sl.pos[drag.key] = drag.now; else delete sl.pos[drag.key];
        queueSave(); renderThumbs();
      }
      drag = null; hover = null; grip.hidden = true;
    });
    dlg.addEventListener("change", (e) => {
      if (!spec || !e.target.classList.contains("sd-theme")) return;
      spec.theme = e.target.value; applyTheme(); queueSave();
    });
    dlg.addEventListener("input", (e) => {
      if (!spec) return;
      if (e.target.classList.contains("sd-notes")) { spec.slides[cur].speaker = e.target.value; return queueSave(); }
      const f = e.target.closest("[data-f]");
      if (f && f.closest(".sd-stage")) { setPath(spec.slides[cur], f.dataset.f, f.innerText.replace(/\n+$/, "")); queueSave(); }
    });
    dlg.addEventListener("focusout", (e) => { if (e.target.closest && e.target.closest(".sd-stage [data-f]")) renderThumbs(); });  // 离开编辑时只更新缩图
    window.addEventListener("resize", () => dlg.classList.contains("open") && render());
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && dlg.classList.contains("open")) close(); });
  }

  async function open() {
    if (!dlg) build();
    dlg.classList.add("open");
    render();
    try { const r = await PR.api("/api/p/" + PR.pid + "/slides", { method: "POST", body: { op: "get" } }); spec = r.spec; tables = r.tables || {}; } catch (e) { /* 还没有简报 */ }
    render();
  }
  function close() { dlg.classList.remove("open"); }

  PR.slides = { open, slideHtml };
})(window.PR);
