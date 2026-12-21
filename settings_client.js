"use strict";
/* settings_client.js — قائمة الإعدادات المتكاملة (المرحلتان 4–6). عربية RTL، تُبنى مرة واحدة وتُعاد استعمالها.
   لا تُنشئ أنظمة موازية: الإضاءة تضرب شدتي ضوء الشمس والضوء المحيط الموجودين (PG_LIGHT ← Environment.update)،
   الجودة هي PG_GFX نفسه (graphics_settings.js)، الحفظ المحلي + الحساب (appearance.prefs عبر PATCH /api/me)،
   والخروج رسالة session.leave حقيقية يرد عليها الخادم بعد الحفظ (leave.ok / leave.fail). */
(function () {
  const root = typeof window !== "undefined" ? window : globalThis;
  const KEY = "pg_prefs_v1";
  const DEF = () => ({ v: 1, ts: 0, light: { bri: 100, sun: 100, amb: 100 }, audio: { sfx: true, vol: 80 }, vib: true, layout: {} });
  const num = (v, lo, hi, d) => (typeof v === "number" && isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  function sanitize(x) {
    const o = DEF(); if (!x || typeof x !== "object") return o;
    o.ts = num(x.ts, 0, 4e12, 0);
    if (x.light) { o.light.bri = num(x.light.bri, 50, 150, 100); o.light.sun = num(x.light.sun, 50, 140, 100); o.light.amb = num(x.light.amb, 50, 150, 100); }
    if (x.audio) { o.audio.sfx = x.audio.sfx !== false; o.audio.vol = num(x.audio.vol, 0, 100, 80); }
    o.vib = x.vib !== false;
    if (x.layout && typeof x.layout === "object") for (const g of ["char_l", "char_p", "veh_l", "veh_p"]) {
      const G = x.layout[g]; if (!G || typeof G !== "object") continue; const out = {};
      for (const [id, v] of Object.entries(G)) if (/^[A-Za-z0-9_-]{1,24}$/.test(id) && v && typeof v === "object") out[id] = { x: num(v.x, 0, 1, 0.5), y: num(v.y, 0, 1, 0.5), s: num(v.s, 0.5, 1.8, 1) };
      if (Object.keys(out).length) o.layout[g] = out;
    }
    return o;
  }
  let P = DEF();
  try { P = sanitize(JSON.parse(localStorage.getItem(KEY) || "null")); } catch (e) {}
  const core = { sanitize, DEF };

  /* ---------- الإضاءة: مضاعِفات تُطبَّق على قيم الإضاءة الأصلية كل إطار، مع سقف يمنع الاحتراق ---------- */
  const MAX_SUN = 1.9, MAX_AMB = 0.95;
  const light = {
    sunI(v) { const m = (P.light.sun / 100) * (0.55 + 0.45 * P.light.bri / 100); return Math.min(MAX_SUN, v * m); },
    ambI(v) { const m = (P.light.amb / 100) * Math.pow(P.light.bri / 100, 1.3); return Math.min(MAX_AMB, v * m); },
  };
  root.PG_LIGHT = light;
  root.PG_SFX = { on: P.audio.sfx, vol: P.audio.vol / 100 };

  const S = { _core: core, get prefs() { return P; }, open: () => {}, isOpen: false };
  root.PG_Settings = S;
  if (typeof document === "undefined") return;

  /* ---------- الحفظ: محلي فوراً + الحساب (مؤجَّل) ---------- */
  let syncT = 0, dirty = false;
  const token = () => { try { return localStorage.getItem("vls_token"); } catch (e) { return null; } };
  async function api(method, url, body) {
    const t = token(); const r = await fetch(url, { method, headers: { "Content-Type": "application/json", ...(t ? { Authorization: "Bearer " + t } : {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (e) {} if (!r.ok) throw new Error((j && j.message) || "خطأ " + r.status); return j;
  }
  function persist(touch) {
    if (touch !== false) P.ts = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {}
    root.PG_SFX.on = P.audio.sfx; root.PG_SFX.vol = P.audio.vol / 100;
    dirty = true; clearTimeout(syncT); syncT = setTimeout(syncUp, 1500);
  }
  async function syncUp() {
    if (!token() || !dirty) return; dirty = false;
    try {
      const me = (await api("GET", "/api/me")).user, a = me.appearance || {};
      const appearance = { shirt: a.shirt, pants: a.pants, skin: a.skin, prefs: P }; if (a.outfit) appearance.outfit = a.outfit;
      await api("PATCH", "/api/me", { appearance });
    } catch (e) { dirty = true; }
  }
  /** عند دخول العالم: إن كان للحساب تفضيلات أحدث تُستعمل (مزامنة بين الأجهزة) */
  async function syncDown() {
    if (!token()) return;
    try {
      const me = (await api("GET", "/api/me")).user, sp = me.appearance && me.appearance.prefs;
      if (sp) { const s = sanitize(sp); if (s.ts > P.ts) { P = s; try { localStorage.setItem(KEY, JSON.stringify(P)); } catch (e) {} applyAll(); refreshUi(); } else if (P.ts > s.ts) { dirty = true; syncUp(); } }
      else if (P.ts) { dirty = true; syncUp(); }
    } catch (e) {}
  }
  S.syncDown = syncDown; S._persist = persist;

  /* ---------- مواقع الأزرار ---------- */
  const CHAR = [
    { id: "joy", sel: "#joy", label: "عصا الحركة", base: "clamp(110px,24vmin,150px)", min: 0.75, max: 1.4 },
    { id: "jump", sel: "#btn-jump", label: "قفز", base: "var(--btn)" },
    { id: "view", sel: "#btn-view", label: "المنظور", base: "var(--btn)" },
    { id: "inv", sel: "#btn-inv", label: "الحقيبة", base: "var(--btn)" },
    { id: "sit", sel: "#btn-sit", label: "جلوس", base: "var(--btn)" },
    { id: "bend", sel: "#btn-bend", label: "انحناء", base: "var(--btn)" },
    { id: "put", sel: "#btn-put", label: "وضع / فكّ", base: "var(--btn)" },
    { id: "map", sel: "#btn-map", label: "الخريطة", base: "clamp(44px,8.5vmin,54px)" },
    { id: "card", sel: "#card", label: "التفاعل (E)", nosize: true },
  ];
  const VEH = [
    { id: "L", sel: "#pgd-L", label: "يمين/يسار ◀", base: "74px" }, { id: "R", sel: "#pgd-R", label: "يمين ▶", base: "74px" },
    { id: "G", sel: "#pgd-G", label: "تسارع ▲", base: "74px" }, { id: "B", sel: "#pgd-B", label: "فرامل/رجوع ▼", base: "74px" },
    { id: "LT", sel: "#pgd-LT", label: "الإضاءة 💡", base: "60px" }, { id: "EX", sel: "#pgd-EX", label: "النزول 🚪", base: "60px" },
    { id: "EN", sel: "#pgf-EN", label: "المحرك 🔑", base: "60px" },
    { id: "GA", sel: "#pgf-gauge", label: "عدّاد الوقود ⛽", kind: "zoom", force: true, min: 0.6, max: 1.5 },
    { id: "SP", sel: "#pgd-spd", label: "عدّاد السرعة", kind: "zoom", force: true, min: 0.6, max: 1.6 },
  ];
  CHAR[0].label = "عصا الحركة"; VEH[0].label = "التوجيه يساراً ◀"; VEH[1].label = "التوجيه يميناً ▶";
  const GROUPS = { char: CHAR, veh: VEH };
  const orient = () => (root.innerWidth >= root.innerHeight ? "l" : "p");
  const $ = (id) => document.getElementById(id);

  const styleEl = document.createElement("style"); styleEl.id = "pg-layout-style"; document.head.appendChild(styleEl);
  function layoutCss() {
    let css = ""; const o = orient();
    for (const g of ["char", "veh"]) {
      const L = P.layout[g + "_" + o]; if (!L) continue;
      for (const d of GROUPS[g]) {
        const v = L[d.id]; if (!v) continue;
        if (d.kind === "zoom") { css += `${d.sel}{position:fixed!important;left:clamp(10%,${(v.x * 100).toFixed(2)}%,90%)!important;top:clamp(5%,${(v.y * 100).toFixed(2)}%,95%)!important;right:auto!important;bottom:auto!important;translate:-50% -50%!important;transform:none!important;margin:0!important;zoom:${v.s.toFixed(3)}}\n`; continue; }
        const w = d.nosize ? "" : `--pgw:calc(${d.base} * ${v.s.toFixed(3)});width:var(--pgw)!important;height:var(--pgw)!important;`;
        const half = d.nosize ? "80px" : "calc(var(--pgw) / 2)";
        css += `${d.sel}{position:fixed!important;${w}left:clamp(calc(${half} + 4px),${(v.x * 100).toFixed(2)}%,calc(100% - ${half} - 4px))!important;top:clamp(calc(${d.nosize ? "22px" : half} + 4px),${(v.y * 100).toFixed(2)}%,calc(100% - ${d.nosize ? "22px" : half} - 4px))!important;right:auto!important;bottom:auto!important;translate:-50% -50%!important;margin:0!important;grid-area:auto!important;${d.id === "card" ? "transform:none!important;" : ""}}\n`;
      }
    }
    if (P.layout["char_" + o]) css += "#btns{background:none!important;padding:0!important}\n";
    return css;
  }
  const applyLayout = () => { styleEl.textContent = layoutCss(); };
  root.addEventListener("resize", applyLayout);
  function applyAll() { applyLayout(); root.PG_SFX.on = P.audio.sfx; root.PG_SFX.vol = P.audio.vol / 100; }
  applyAll();

  /* ---------- أنماط الواجهة ---------- */
  const FONT = '"Noto Sans Arabic","IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif';
  const css = document.createElement("style");
  css.textContent = `
  #pg-gfx-btn{display:none!important}
  #pg-gear{position:fixed;z-index:6;left:max(var(--edge,10px),env(safe-area-inset-left));top:calc(max(var(--edge,10px),env(safe-area-inset-top)) + 8px);width:clamp(44px,8.5vmin,54px);height:clamp(44px,8.5vmin,54px);border-radius:50%;display:none;flex-direction:column;align-items:center;justify-content:center;gap:1px;touch-action:manipulation}
  body:has(#touch-ui:not([hidden])) #pg-gear{top:calc(max(var(--edge,10px),env(safe-area-inset-top)) + clamp(44px,8.5vmin,54px) + 14px)}
    #pg-set{position:fixed;inset:0;z-index:9100;background:rgba(0,0,0,.55);display:none;align-items:center;justify-content:center;padding:10px;direction:rtl;font:14px/1.5 ${FONT};color:#fff}
  #pg-set.on{display:flex}
  #pg-set .box{width:min(460px,100%);max-height:min(calc(100dvh - 20px),640px);overflow:auto;touch-action:pan-y;-webkit-overflow-scrolling:touch;background:#142218;border:1.5px solid rgba(224,176,74,.85);border-radius:16px;box-shadow:0 10px 40px rgba(0,0,0,.6);overscroll-behavior:contain}
  #pg-set .hd{display:flex;align-items:center;gap:8px;padding:11px 14px;background:linear-gradient(180deg,#1f4a2a,#0f2a17);border-bottom:1px solid rgba(224,176,74,.45);position:sticky;top:0;z-index:2}
  #pg-set .hd b{flex:1;font-size:17px}
  #pg-set .x{width:40px;height:40px;border-radius:50%;border:1.5px solid rgba(224,176,74,.7);background:rgba(255,255,255,.08);color:#fff;font-size:18px;cursor:pointer}
  #pg-set .sec{border-bottom:1px solid rgba(255,255,255,.08)}
  #pg-set .sh{width:100%;display:flex;align-items:center;gap:10px;padding:13px 14px;min-height:52px;background:none;border:0;color:#fff;font:inherit;font-weight:700;font-size:15px;cursor:pointer;text-align:right}
  #pg-set .sh .ic{font-size:20px;width:26px;text-align:center}
  #pg-set .sh .ch{margin-right:auto;opacity:.6;transition:transform .15s}
  #pg-set .sec.open .sh .ch{transform:rotate(90deg)}
  #pg-set .sb{display:none;padding:2px 14px 14px}
  #pg-set .sec.open .sb{display:block}
  #pg-set .row{display:flex;align-items:center;gap:10px;margin:10px 0}
  #pg-set .row label{flex:0 0 112px;font-size:13.5px}
  #pg-set .row output{flex:0 0 44px;text-align:left;direction:ltr;color:#ffe9a8;font-size:13px}
  #pg-set input[type=range]{flex:1;min-width:0;height:34px;accent-color:#e0b04a;touch-action:pan-y}
  #pg-set .btn{display:block;width:100%;min-height:46px;margin:8px 0 0;padding:10px 12px;border-radius:12px;border:1.5px solid rgba(224,176,74,.6);background:rgba(255,255,255,.07);color:#fff;font:inherit;font-weight:700;cursor:pointer;touch-action:manipulation}
  #pg-set .btn.gold{background:#e0b04a;border-color:#f4d98a;color:#1b1405}
  #pg-set .btn.red{background:#a8322a;border-color:#ff8a80}
  #pg-set .opt{display:block;width:100%;text-align:right;margin:0 0 8px;padding:10px 12px;border-radius:12px;border:1.5px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font:inherit;cursor:pointer;min-height:52px}
  #pg-set .opt b{display:block;font-size:15px}#pg-set .opt small{opacity:.75;font-size:12px}
  #pg-set .opt.on{border-color:#e0b04a;background:rgba(224,176,74,.18)}
  #pg-set .note{font-size:12.5px;opacity:.75;margin:6px 0}
  #pg-set .tg{display:flex;align-items:center;gap:10px;margin:10px 0;min-height:40px}
  #pg-set .tg input{width:22px;height:22px;accent-color:#e0b04a}
  #pg-set .st{margin:6px 0;color:#9fe0ff;font-size:13px}
  #pg-set .err{color:#ffb3ad;font-size:13px;margin:6px 0}
  #pg-exit{position:fixed;inset:0;z-index:9300;background:rgba(0,0,0,.7);display:none;align-items:center;justify-content:center;padding:14px;direction:rtl;font:15px/1.5 ${FONT};color:#fff}
  #pg-exit.on{display:flex}
  #pg-exit .box{width:min(380px,100%);background:#17211a;border:1.5px solid rgba(224,176,74,.85);border-radius:16px;padding:16px}
  #pg-exit h3{margin:0 0 10px;font-size:17px;line-height:1.5}
  #pg-exit .row2{display:flex;gap:10px;margin-top:12px}
  #pg-exit button{flex:1;min-height:48px;border-radius:12px;border:1.5px solid rgba(224,176,74,.6);background:rgba(255,255,255,.08);color:#fff;font:inherit;font-weight:700;cursor:pointer}
  #pg-exit button.red{background:#a8322a;border-color:#ff8a80}
  #pg-exit button[disabled]{opacity:.5}
  #pg-edit{position:fixed;inset:0;z-index:9200;display:none;direction:rtl;font:14px/1.4 ${FONT};color:#fff;background:rgba(10,18,12,.82);background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:40px 40px;touch-action:none;user-select:none;-webkit-user-select:none}
  #pg-edit.on{display:block}
  #pg-edit .bt{position:absolute;top:max(8px,env(safe-area-inset-top));left:max(112px,calc(50% - 170px));width:min(340px,calc(100vw - 124px));display:flex;flex-wrap:wrap;gap:6px;justify-content:center;align-items:center;background:rgba(0,0,0,.72);border:1.5px solid rgba(224,176,74,.7);border-radius:14px;padding:7px 8px;z-index:5;box-sizing:border-box}
  #pg-edit .bt.bot{top:auto;bottom:max(8px,env(safe-area-inset-bottom))}
  #pg-edit .bt .ti{flex:1 0 100%;text-align:center;line-height:1.3}#pg-edit .bt .ti b{display:block;font-size:15px}#pg-edit .bt .ti span{font-size:11.5px;opacity:.85}
  #pg-edit .bt button{min-height:42px;padding:0 10px;border-radius:11px;border:1.5px solid rgba(224,176,74,.6);background:rgba(255,255,255,.08);color:#fff;font:inherit;font-weight:700;cursor:pointer;touch-action:manipulation}
  #pg-edit .bt button.gold{background:#e0b04a;color:#1b1405;border-color:#f4d98a}
  #pg-edit .bt .sz{display:flex;align-items:center;gap:6px;font-size:13px}#pg-edit .bt .sz input{width:120px;accent-color:#e0b04a}
  #pg-edit .px{position:absolute;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;border:2px dashed rgba(244,217,138,.85);background:rgba(31,74,42,.85);color:#fff;border-radius:50%;touch-action:none;cursor:grab;font-weight:700;text-align:center;overflow:hidden;translate:-50% -50%}
  #pg-edit .px svg{width:46%;height:46%;fill:none;stroke:#fff;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
  #pg-edit .px .lb{font-size:10.5px;line-height:1.1;padding:0 2px}
  #pg-edit .px.sq{border-radius:20px}
  #pg-edit .px.sel{border-style:solid;border-color:#fff;box-shadow:0 0 0 3px rgba(224,176,74,.8)}
  #pg-edit .px.lift{opacity:.85;cursor:grabbing;box-shadow:0 0 0 4px #e0b04a,0 8px 18px rgba(0,0,0,.6)}
  #pg-edit .px.card{border-radius:14px}
  #pg-edit .msg{position:absolute;bottom:90px;left:50%;transform:translateX(-50%);background:#e0b04a;color:#1b1405;border-radius:14px;padding:6px 14px;font-weight:700;display:none}`;
  document.head.appendChild(css);
  const mk = (tag, cls, html, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; if (parent) parent.appendChild(e); return e; };

  /* ---------- زر الترس ---------- */
  const GEAR = "M19.14 12.94c.04-.3.06-.61.06-.94 0-.32-.02-.64-.07-.94l2.03-1.58a.49.49 0 0 0 .12-.61l-1.92-3.32a.49.49 0 0 0-.59-.22l-2.39.96c-.5-.38-1.03-.7-1.62-.94l-.36-2.54a.48.48 0 0 0-.48-.41h-3.84c-.24 0-.43.17-.47.41l-.36 2.54c-.59.24-1.13.57-1.62.94l-2.39-.96c-.22-.08-.47 0-.59.22L2.74 8.87c-.12.21-.08.47.12.61l2.03 1.58c-.05.3-.09.63-.09.94s.02.64.07.94l-2.03 1.58a.49.49 0 0 0-.12.61l1.92 3.32c.12.22.37.29.59.22l2.39-.96c.5.38 1.03.7 1.62.94l.36 2.54c.05.24.24.41.48.41h3.84c.24 0 .44-.17.47-.41l.36-2.54c.59-.24 1.13-.56 1.62-.94l2.39.96c.22.08.47 0 .59-.22l1.92-3.32c.12-.22.07-.47-.12-.61l-2.01-1.58zM12 15.6c-1.98 0-3.6-1.62-3.6-3.6s1.62-3.6 3.6-3.6 3.6 1.62 3.6 3.6-1.62 3.6-3.6 3.6z";
  const gear = mk("button", "gbtn", `<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:currentColor;stroke:none;width:46%;height:46%"><path d="${GEAR}"/></svg><span style="font-size:10px;line-height:1">الإعدادات</span>`, document.body);
  gear.id = "pg-gear"; gear.type = "button"; gear.setAttribute("aria-label", "الإعدادات"); gear.title = "الإعدادات";
  const hudEl = $("hud");
  const gearVis = () => { gear.style.display = hudEl && !hudEl.hidden ? "flex" : "none"; };
  if (hudEl) new MutationObserver(gearVis).observe(hudEl, { attributes: true, attributeFilter: ["hidden"] }); gearVis();

  /* ---------- اللوحة ---------- */
  let panel = null, openSec = null, outs = {};
  const stopKeys = (e) => { if (S.isOpen && !/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || "") || editing) { if (e.code === "Escape") { e.stopImmediatePropagation(); editing ? closeEditor(false) : close(); } else e.stopImmediatePropagation(); } };
  root.addEventListener("keydown", stopKeys, true); root.addEventListener("keyup", (e) => { if (S.isOpen || editing) e.stopImmediatePropagation(); }, true);
  function build() {
    panel = mk("div", "", "", document.body); panel.id = "pg-set";
    const box = mk("div", "box", "", panel);
    const hd = mk("div", "hd", '<span style="font-size:20px">⚙️</span><b>الإعدادات</b>', box);
    const x = mk("button", "x", "✕", hd); x.type = "button"; x.setAttribute("aria-label", "إغلاق الإعدادات"); x.onclick = () => close();
    let downOnBack = false; panel.addEventListener("pointerdown", (e) => { downOnBack = e.target === panel; }); panel.addEventListener("pointerup", (e) => { if (downOnBack && e.target === panel) close(); downOnBack = false; });
    const sec = (id, ic, title, fill) => { const s = mk("div", "sec", "", box); s.dataset.id = id; const h = mk("button", "sh", `<span class="ic">${ic}</span><span>${title}</span><span class="ch">◀</span>`, s); h.type = "button"; const b = mk("div", "sb", "", s); h.onclick = () => toggleSec(id); fill(b); return s; };
    const slider = (b, key, label, lo, hi, get, set) => { const r = mk("div", "row", "", b), l = mk("label", "", label, r), i = mk("input", "", "", r), o = mk("output", "", "", r); i.type = "range"; i.min = lo; i.max = hi; i.step = 1; i.value = get(); o.textContent = get() + "%"; i.oninput = () => { set(+i.value); o.textContent = i.value + "%"; persist(); }; outs[key] = { i, o, get }; };
    // 1) الإضاءة
    sec("light", "🔆", "الإضاءة", (b) => {
      slider(b, "bri", "سطوع المشهد", 50, 150, () => P.light.bri, (v) => { P.light.bri = v; });
      slider(b, "sun", "الإضاءة العامة (الشمس)", 50, 140, () => P.light.sun, (v) => { P.light.sun = v; });
      slider(b, "amb", "الإضاءة المحيطة", 50, 150, () => P.light.amb, (v) => { P.light.amb = v; });
      mk("div", "note", "التغيير فوري ولا يمسّ واجهة اللعب. للحفاظ على الألوان لا تتجاوز الإضاءة سقفاً يمنع احتراق السماء والأرض.", b);
      const r = mk("button", "btn", "إعادة ضبط الإضاءة", b); r.type = "button"; r.onclick = () => { P.light = DEF().light; persist(); refreshUi(); };
    });
    // 2) الرسوميات (نظام PG_GFX الحالي)
    sec("gfx", "🎨", "الرسوميات والجودة", (b) => {
      mk("div", "st", "", b).id = "pg-set-gst";
      const G = root.PG_GFX; const opts = (G && G.OPTS) || [];
      if (!G || !G.set) mk("div", "note", "نظام الرسوميات غير متاح الآن.", b);
      for (const [k, t, d] of opts) { const o = mk("button", "opt", `<b>${t}</b><small>${d}</small>`, b); o.type = "button"; o.dataset.k = k; o.onclick = () => { G.set(k); refreshUi(); }; }
      mk("div", "note", "التغيير يُطبَّق مباشرة دون إعادة تحميل العالم ويُحفظ لجهازك.", b);
    });
    // 3) 4) تخصيص الأزرار
    for (const [id, ic, title, g] of [["char", "🕹️", "تخصيص أزرار الشخصية", "char"], ["veh", "🚗", "تخصيص أزرار السيارة", "veh"]]) {
      sec(id, ic, title, (b) => {
        mk("div", "note", g === "char" ? "حرّك عصا الحركة وأزرار القفز والمنظور والحقيبة والجلوس والانحناء والخريطة والتفاعل وغيّر أحجامها. لوحة السيارة مستقلة عن لوحة الشخصية." : "حرّك أزرار التوجيه والتسارع والفرامل والإضاءة والمحرك والنزول، وعدّاد الوقود وعدّاد السرعة، وغيّر أحجامها. لا يتغير عمل الأزرار.", b);
        const e = mk("button", "btn gold", "فتح شاشة التخصيص", b); e.type = "button"; e.onclick = () => openEditor(g);
        const r = mk("button", "btn", "إعادة ضبط هذا القسم", b); r.type = "button"; r.onclick = () => { delete P.layout[g + "_l"]; delete P.layout[g + "_p"]; persist(); applyLayout(); toast("أُعيد الوضع الافتراضي"); };
      });
    }
    // 5) الصوت والاهتزاز
    sec("audio", "🔊", "الصوت والاهتزاز", (b) => {
      const t = mk("label", "tg", '<input type="checkbox"><span>المؤثرات الصوتية</span>', b), ti = t.querySelector("input"); ti.checked = P.audio.sfx; ti.onchange = () => { P.audio.sfx = ti.checked; persist(); }; outs.sfx = { i: ti, get: () => P.audio.sfx, chk: true };
      slider(b, "vol", "مستوى الصوت", 0, 100, () => P.audio.vol, (v) => { P.audio.vol = v; });
      const hasVib = typeof navigator.vibrate === "function";
      const v = mk("label", "tg", '<input type="checkbox"><span>الاهتزاز</span>', b), vi = v.querySelector("input"); vi.checked = P.vib && hasVib; vi.disabled = !hasVib; vi.onchange = () => { P.vib = vi.checked; persist(); if (vi.checked) S.vibrate(40); }; outs.vib = { i: vi, get: () => P.vib && hasVib, chk: true };
      mk("div", "note", hasVib ? "المؤثرات: صوت قطع الأشجار. الاهتزاز عند قطع الشجر والوصول إلى الوجهة. الدردشة الصوتية لها أزرارها الخاصة." : "الاهتزاز غير مدعوم على هذا الجهاز. المؤثرات: صوت قطع الأشجار. الدردشة الصوتية لها أزرارها الخاصة.", b);
    });
    // 6) إعادة الضبط
    sec("reset", "♻️", "إعادة ضبط الإعدادات", (b) => {
      const msg = mk("div", "note", "", b);
      const two = (label, cls, fn) => { const e = mk("button", "btn " + cls, label, b); e.type = "button"; let armed = 0; e.onclick = () => { if (!armed) { armed = 1; e.textContent = "اضغط مرة أخرى للتأكيد"; setTimeout(() => { armed = 0; e.textContent = label; }, 3500); return; } armed = 0; e.textContent = label; fn(); msg.textContent = "تمّت إعادة الضبط."; }; };
      two("إعادة ضبط إعدادات اللعبة (إضاءة · رسوميات · صوت)", "", () => { P.light = DEF().light; P.audio = DEF().audio; P.vib = true; persist(); if (root.PG_GFX) root.PG_GFX.set("auto"); refreshUi(); });
      two("إعادة ضبط كل إعدادات التحكم (الشخصية والسيارة)", "", () => { P.layout = {}; persist(); applyLayout(); });
    });
    // 7) الخروج
    sec("exit", "🚪", "الخروج من العالم", (b) => {
      mk("div", "note", "يحفظ موقعك وحالتك وممتلكاتك ومركبتك ومزرعتك ثم يعيدك إلى قائمة العوالم. العالم وبياناتك لا تُحذف.", b);
      const e = mk("button", "btn red", "الخروج من العالم", b); e.type = "button"; e.onclick = () => askExit();
    });
    refreshUi();
  }
  function toggleSec(id) { openSec = openSec === id ? null : id; for (const s of panel.querySelectorAll(".sec")) s.classList.toggle("open", s.dataset.id === openSec); }
  function refreshUi() {
    if (!panel) return;
    for (const k of ["bri", "sun", "amb", "vol"]) if (outs[k]) { outs[k].i.value = outs[k].get(); outs[k].o.textContent = outs[k].get() + "%"; }
    for (const k of ["sfx", "vib"]) if (outs[k]) outs[k].i.checked = !!outs[k].get();
    const G = root.PG_GFX;
    if (G) { for (const o of panel.querySelectorAll(".opt")) o.classList.toggle("on", o.dataset.k === G.choice); const st = $("pg-set-gst"); if (st) st.textContent = G.status ? G.status() : ""; }
  }
  function open(sec) {
    if (editing) return;
    if (!panel) build();
    if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    root.dispatchEvent(new Event("blur"));                         // يُفرغ مفاتيح الحركة المضغوطة
    S.isOpen = true; panel.classList.add("on"); refreshUi();
    if (sec) { openSec = null; toggleSec(sec); }
    if (root.PG_MapX && root.PG_MapX.hidePopup) root.PG_MapX.hidePopup();
  }
  function close() { if (!panel) return; S.isOpen = false; panel.classList.remove("on"); }
  S.open = open; S.close = close;
  gear.addEventListener("click", () => (S.isOpen ? close() : open()));

  /* ---------- تنبيه صغير ---------- */
  let tEl = null, tT = 0;
  function toast(t) { if (!tEl) { tEl = mk("div", "", "", document.body); tEl.style.cssText = `position:fixed;z-index:9400;bottom:90px;left:50%;transform:translateX(-50%);background:#e0b04a;color:#1b1405;border-radius:16px;padding:8px 16px;font:700 14px ${FONT};direction:rtl;pointer-events:none`; } tEl.textContent = t; tEl.style.display = "block"; clearTimeout(tT); tT = setTimeout(() => { tEl.style.display = "none"; }, 2600); }
  S.toast = toast;
  S.vibrate = (ms) => { try { if (P.vib && typeof navigator.vibrate === "function") navigator.vibrate(ms); } catch (e) {} };

  /* ---------- محرر مواقع الأزرار ---------- */
  let editing = null, edEl = null;
  function measureDefaults(g) {
    const list = GROUPS[g].filter((d) => document.querySelector(d.sel)), out = {};
    const tu = $("touch-ui"), dr = $("pgd-drive"), saved = [];
    const keep = (el, props) => { saved.push([el, props.map((p) => el.style[p]), props]); };
    if (g === "char" && tu) { keep(tu, ["visibility"]); tu.style.visibility = "hidden"; saved.push([tu, tu.hidden, "hidden"]); tu.hidden = false; }
    if (g === "veh" && dr) { keep(dr, ["display", "visibility"]); dr.style.display = "block"; dr.style.visibility = "hidden"; }
    const gx = $("btns"), gxv = gx ? gx.style.visibility : ""; if (gx) gx.style.visibility = "hidden";
    const cardEl = $("card"), cardWasHidden = cardEl && cardEl.hidden; if (cardEl && cardWasHidden) { cardEl.hidden = false; cardEl.style.visibility = "hidden"; if (!cardEl.firstChild) cardEl.textContent = "تفاعل"; }
    styleEl.disabled = true; const vw = root.innerWidth, vh = root.innerHeight;
    const forced = [];
    for (const d of list) if (d.force) { const el = document.querySelector(d.sel); forced.push([el, el.style.display, el.style.visibility]); el.style.display = "block"; el.style.visibility = "hidden"; }
    for (const d of list) {
      const el = document.querySelector(d.sel), r = el.getBoundingClientRect();
      const w = r.width || (d.id === "joy" ? 130 : d.nosize ? 150 : 60), h = r.height || (d.nosize ? 44 : w);
      out[d.id] = { x: r.width ? (r.left + r.width / 2) / vw : 0.5, y: r.width ? (r.top + r.height / 2) / vh : 0.85, w, h, html: el.innerHTML };
    }
    styleEl.disabled = false;
    for (const [el, dsp, vis] of forced) { el.style.display = dsp; el.style.visibility = vis; }
    for (const [el, vals, props] of saved) { if (props === "hidden") el.hidden = vals; else props.forEach((p, i) => { el.style[p] = vals[i]; }); }
    if (gx) gx.style.visibility = gxv; if (cardEl && cardWasHidden) { cardEl.hidden = true; cardEl.style.visibility = ""; if (cardEl.textContent === "تفاعل") cardEl.textContent = ""; }
    return { list, out };
  }
  function openEditor(g) {
    close();
    if (!edEl) { edEl = mk("div", "", "", document.body); edEl.id = "pg-edit"; }
    const o = orient(), vw = root.innerWidth, vh = root.innerHeight;
    const { list, out } = measureDefaults(g), cur = (P.layout[g + "_" + o]) || {};
    edEl.innerHTML = ""; edEl.classList.add("on");
    const title = g === "char" ? "تخصيص أزرار الشخصية" : "تخصيص أزرار السيارة";
    const bt = mk("div", "bt", `<div class="ti"><b>${title}</b><span>اضغط مطولاً على أي زر ثم اسحبه · اختر الزر لتغيير حجمه</span></div>`, edEl);
    const sz = mk("label", "sz", 'الحجم <input type="range" min="50" max="180" value="100" disabled><output>—</output>', bt), si = sz.querySelector("input"), so = sz.querySelector("output");
    const bs = mk("button", "gold", "حفظ التعديلات", bt), br = mk("button", "", "إعادة الوضع الافتراضي", bt), bc = mk("button", "", "إلغاء", bt), bm = mk("button", "", "⇅", bt);
    bm.title = "نقل الشريط للأعلى/للأسفل"; bm.setAttribute("aria-label", "نقل شريط الأدوات"); bm.style.minWidth = "42px"; bm.onclick = () => { bt.classList.toggle("bot"); };
    const msg = mk("div", "msg", "", edEl);
    const flash = (t) => { msg.textContent = t; msg.style.display = "block"; clearTimeout(flash.t); flash.t = setTimeout(() => { msg.style.display = "none"; }, 2200); };
    const items = [];
    for (const d of list) {
      const df = out[d.id], c = cur[d.id], it = { d, df, x: c ? c.x : df.x, y: c ? c.y : df.y, s: c ? c.s : 1, el: mk("div", "px" + (d.id === "joy" || ["jump", "view", "inv", "sit", "bend", "put", "map"].includes(d.id) ? "" : d.nosize || d.kind === "zoom" ? " card" : " sq"), "", edEl) };
      it.el.innerHTML = d.id === "joy" ? '<div class="lb">عصا الحركة</div>' : d.id === "card" || d.kind === "zoom" ? `<div class="lb">${d.label}</div>` : df.html.replace(/<span class="lb"[^>]*>.*?<\/span>/, "") + `<span class="lb">${d.label}</span>`;
      it.el.dataset.id = d.id; items.push(it);
    }
    const sizeOf = (it) => ({ w: it.df.w * it.s, h: it.df.h * it.s });
    const place = (it) => { const z = sizeOf(it); it.el.style.width = z.w + "px"; it.el.style.height = z.h + "px"; it.el.style.left = it.x * vw + "px"; it.el.style.top = it.y * vh + "px"; };
    const clampIt = (it) => { const z = sizeOf(it); it.x = Math.min(Math.max(it.x * vw, z.w / 2 + 4), vw - z.w / 2 - 4) / vw; it.y = Math.min(Math.max(it.y * vh, z.h / 2 + 4), vh - z.h / 2 - 4) / vh; };
    const gearR = gear.getBoundingClientRect(), blockers = gearR.width ? [{ x: gearR.left + gearR.width / 2, y: gearR.top + gearR.height / 2, r: gearR.width / 2 }] : [];
    const radius = (it) => { const z = sizeOf(it); return Math.min(z.w, z.h) / 2 + Math.max(0, (Math.max(z.w, z.h) - Math.min(z.w, z.h)) / 4); };
    const free = (it, x, y) => {
      const r = radius(it); for (const o2 of items) { if (o2 === it) continue; if (Math.hypot(x - o2.x * vw, y - o2.y * vh) < (r + radius(o2)) * 0.95) return false; }
      for (const b of blockers) if (Math.hypot(x - b.x, y - b.y) < r + b.r) return false;
      const bb = bt.getBoundingClientRect(), cx = Math.min(Math.max(x, bb.left), bb.right), cy = Math.min(Math.max(y, bb.top), bb.bottom);      // لا يُترك زر تحت شريط الأدوات
      if (Math.hypot(x - cx, y - cy) < r) return false;
      return true;
    };
    const settle = (it, fx, fy) => {                   // أقرب مكان خالٍ حول موضع الإفلات
      clampIt(it); const z = sizeOf(it);
      if (free(it, it.x * vw, it.y * vh)) return true;
      for (let rad = 8; rad <= 260; rad += 8) for (let k = 0; k < 20; k++) {
        const a = k / 20 * Math.PI * 2, x = Math.min(Math.max(it.x * vw + Math.cos(a) * rad, z.w / 2 + 4), vw - z.w / 2 - 4), y = Math.min(Math.max(it.y * vh + Math.sin(a) * rad, z.h / 2 + 4), vh - z.h / 2 - 4);
        if (free(it, x, y)) { it.x = x / vw; it.y = y / vh; return true; }
      }
      it.x = fx; it.y = fy; return false;
    };
    // حلّ التداخل الابتدائي للتخطيط الافتراضي (قد تتقارب الأزرار في الشاشات الصغيرة)
    const covered = () => { const bb = bt.getBoundingClientRect(); return items.filter((it) => { const x = it.x * vw, y = it.y * vh; return x > bb.left - 10 && x < bb.right + 10 && y > bb.top - 10 && y < bb.bottom + 10; }).length; };
    const c0 = covered(); if (c0) { bt.classList.add("bot"); if (covered() >= c0) bt.classList.remove("bot"); }      // لا يُترك عنصر تحت شريط الأدوات: انقله للجهة الأقل ازدحاماً (⇅ للتبديل يدوياً)
    let sel = null;
    const select = (it) => { sel = it; for (const o2 of items) o2.el.classList.toggle("sel", o2 === it); const d = it.d; si.disabled = !!d.nosize; si.min = String((d.min || 0.6) * 100); si.max = String((d.max || 1.6) * 100); si.value = String(Math.round(it.s * 100)); so.textContent = d.nosize ? "—" : Math.round(it.s * 100) + "%"; };
    si.oninput = () => { if (!sel) return; const px = sel.x, py = sel.y, ps = sel.s; sel.s = +si.value / 100; clampIt(sel); if (!settle(sel, px, py)) { sel.s = ps; sel.x = px; sel.y = py; si.value = String(Math.round(ps * 100)); flash("لا توجد مساحة كافية لهذا الحجم"); } so.textContent = Math.round(sel.s * 100) + "%"; place(sel); };
    for (const it of items) {
      clampIt(it); place(it);
      let timer = 0, dragging = false, sx = 0, sy = 0, ox = 0, oy = 0, pid = -1;
      it.el.addEventListener("pointerdown", (e) => {
        e.preventDefault(); e.stopPropagation(); select(it); pid = e.pointerId; sx = e.clientX; sy = e.clientY; ox = it.x; oy = it.y; dragging = false;
        clearTimeout(timer); timer = setTimeout(() => { dragging = true; it.el.classList.add("lift"); try { it.el.setPointerCapture(pid); } catch (er) {} if (navigator.vibrate && P.vib) S.vibrate(15); }, 230);
      });
      it.el.addEventListener("pointermove", (e) => {
        if (e.pointerId !== pid) return;
        if (!dragging) { if (Math.hypot(e.clientX - sx, e.clientY - sy) > 14) clearTimeout(timer); return; }       // قبل الضغط المطوّل لا يتحرك الزر
        it.x = ox + (e.clientX - sx) / vw; it.y = oy + (e.clientY - sy) / vh; clampIt(it); place(it);
      });
      const end = (e) => {
        if (e.pointerId !== pid) return; clearTimeout(timer); pid = -1;
        if (dragging) { dragging = false; it.el.classList.remove("lift"); if (!settle(it, ox, oy)) flash("لا توجد مساحة هنا — أُعيد الزر إلى مكانه"); place(it); }
      };
      it.el.addEventListener("pointerup", end); it.el.addEventListener("pointercancel", end);
    }
    edEl.addEventListener("pointerdown", (e) => { if (e.target === edEl) { sel = null; for (const o2 of items) o2.el.classList.remove("sel"); si.disabled = true; so.textContent = "—"; } });
    br.onclick = () => { for (const it of items) { it.x = it.df.x; it.y = it.df.y; it.s = 1; clampIt(it); place(it); } for (const it of items) settle(it, it.x, it.y), place(it); flash("أُعيد الوضع الافتراضي (اضغط حفظ لتثبيته)"); };
    bc.onclick = () => closeEditor(false);
    bs.onclick = () => {
      const L = {};
      for (const it of items) { const ch = Math.abs(it.x - it.df.x) > 0.004 || Math.abs(it.y - it.df.y) > 0.004 || Math.abs(it.s - 1) > 0.01; if (ch) L[it.d.id] = { x: +it.x.toFixed(4), y: +it.y.toFixed(4), s: +it.s.toFixed(3) }; }
      // الاحتفاظ ببقية الأزرار كما هي: عند الحفظ نثبّت مواقع كل الأزرار إن تغيّر أي منها (حتى لا يتحرك زر آخر بتغيّر حجم الشاشة)
      if (Object.keys(L).length) for (const it of items) if (!L[it.d.id]) L[it.d.id] = { x: +it.x.toFixed(4), y: +it.y.toFixed(4), s: +it.s.toFixed(3) };
      if (Object.keys(L).length) P.layout[g + "_" + o] = L; else delete P.layout[g + "_" + o];
      persist(); applyLayout(); closeEditor(true);
    };
    editing = { g, items }; S.editing = editing;
  }
  function closeEditor(saved) { if (!editing) return; const g = editing.g; editing = null; S.editing = null; if (edEl) { edEl.classList.remove("on"); edEl.innerHTML = ""; } toast(saved ? "تم حفظ مواقع الأزرار" : "أُلغي التخصيص"); open(g); }
  S.openEditor = openEditor;

  /* ---------- الخروج الآمن من العالم ---------- */
  let exitEl = null, exitBusy = false, exitTimer = 0;
  function askExit() {
    if (!exitEl) {
      exitEl = mk("div", "", "", document.body); exitEl.id = "pg-exit";
      exitEl.innerHTML = '<div class="box"><h3>هل أنت متأكد أنك تريد الخروج من هذا العالم؟</h3><div class="st" id="pg-exit-st"></div><div class="err" id="pg-exit-err"></div><div class="row2"><button type="button" id="pg-exit-stay">البقاء في العالم</button><button type="button" class="red" id="pg-exit-go">الخروج من العالم</button></div></div>';
      $("pg-exit-stay").onclick = () => { if (!exitBusy) exitEl.classList.remove("on"); };
      $("pg-exit-go").onclick = doExit;
    }
    $("pg-exit-st").textContent = ""; $("pg-exit-err").textContent = ""; $("pg-exit-go").disabled = false; $("pg-exit-go").textContent = "الخروج من العالم"; $("pg-exit-stay").disabled = false;
    exitEl.classList.add("on");
  }
  function doExit() {
    if (exitBusy) return; const conn = root.PG_Conn;
    const go = $("pg-exit-go"), stay = $("pg-exit-stay"), st = $("pg-exit-st"), er = $("pg-exit-err");
    er.textContent = "";
    if (!conn || !conn.ws || conn.ws.readyState !== 1) {                   // لا اتصال بالخادم: لعب فردي تجريبي (بلا حفظ) أو انقطع الاتصال
      if (!conn) { finishLeave(); return; }
      er.textContent = "انقطع الاتصال بالعالم؛ لا يمكن تأكيد الحفظ. حاول مجدداً بعد عودة الاتصال أو ابقَ في العالم."; go.textContent = "إعادة المحاولة"; return;
    }
    exitBusy = true; go.disabled = true; stay.disabled = true; st.textContent = "جارٍ حفظ بياناتك والخروج…";
    conn.send({ t: "session.leave" });
    clearTimeout(exitTimer); exitTimer = setTimeout(() => leaveResult({ t: "leave.fail", message: "لم يصل تأكيد الحفظ من الخادم" }), 15000);
  }
  function leaveResult(l) {
    if (!exitBusy) return; clearTimeout(exitTimer); exitBusy = false;
    const go = $("pg-exit-go"), stay = $("pg-exit-stay"), st = $("pg-exit-st"), er = $("pg-exit-err");
    if (l.t === "leave.ok") { st.textContent = "تم الحفظ. جارٍ العودة إلى قائمة العوالم…"; finishLeave(); return; }
    st.textContent = ""; er.textContent = (l.message || "تعذّر حفظ بياناتك") + " — لم يتم الخروج. يمكنك إعادة المحاولة."; go.disabled = false; stay.disabled = false; go.textContent = "إعادة المحاولة"; S.vibrate(80);
  }
  S.onLeave = leaveResult;
  function finishLeave() {
    try { if (root.PG_Voice && root.PG_Voice.stop) root.PG_Voice.stop(); } catch (e) {}
    try { const c = root.PG_Conn; if (c) { c.ended = true; c.ws && c.ws.close(1000, "leave"); } } catch (e) {}
    setTimeout(() => location.reload(), 150);                              // العودة إلى القائمة الرئيسية (قائمة العوالم) كما يفعل زر "العودة إلى القائمة"
  }
  S._askExit = askExit;

  /* ---------- مفتاح G القديم يفتح الآن قسم الرسوميات ---------- */
  root.addEventListener("keydown", (e) => { if (e.code === "KeyG" && !e.repeat && !S.isOpen && !editing && !/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName || "") && hudEl && !hudEl.hidden && !(root.PG_Veh && root.PG_Veh.driving)) { /* في graphics_settings.js */ } });
  /* مزامنة الحساب عند ظهور واجهة اللعب أول مرة */
  let synced = false; const onHud = () => { if (hudEl && !hudEl.hidden && !synced) { synced = true; syncDown(); } };
  if (hudEl) new MutationObserver(onHud).observe(hudEl, { attributes: true, attributeFilter: ["hidden"] }); onHud();
})();
