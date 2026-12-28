"use strict";
/* graphics_settings.js — in-game graphics menu (Low / Medium / High / Auto), persisted in localStorage.
   It drives the real renderer through the small hook `PG_GFX.bind({get,set,def,names})` placed in index.html:
   every tier (pe[] in index.html) changes: pixel ratio, view/fog distance, terrain radius, shadow quality
   (off / 1024 map / 2048 map), tree density, tree draw distance, tree LOD distances and village-house LOD distances.
   "Auto" = pick a tier from the device, let the existing FPS governor lower/raise it. A manual choice freezes it. */
(function () {
  const KEY = "pg_gfx_v1";
  const state = { choice: "auto", ctl: null, tier: 0, fps: 0, btn: null, panel: null };
  try { const v = localStorage.getItem(KEY); if (v === "auto" || v === "0" || v === "1" || v === "2") state.choice = v; } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, state.choice); } catch (e) {} };
  /** best starting tier for the device when the player chose "auto" */
  function guess(def) {
    const mem = navigator.deviceMemory || 0, cores = navigator.hardwareConcurrency || 0;
    if (def >= 2) return 2;                              // desktop / large screen default
    if (mem >= 6 && cores >= 8) return 1;                // strong phone: medium, the governor may raise it
    return 0;
  }
  const api = {
    get manual() { return state.choice !== "auto"; },
    get choice() { return state.choice; },
    initial(def) { return state.choice === "auto" ? guess(def) : +state.choice; },
    applied(v) { const changed = window.PG_TIER !== v; state.tier = v; window.PG_TIER = v; if (changed) window.dispatchEvent(new CustomEvent("pg-tier", { detail: v })); refresh(); },
    bind(ctl) {
      // NOTE: bind() runs while the renderer is still initialising (some of its `let` variables are not created yet),
      // so it must not write to them. The start tier comes from initial() and the governor already starts with the
      // High ceiling, so nothing needs to be applied here.
      state.ctl = ctl; state.tier = ctl.get();
      mount(); refresh();
    },
    set(choice) {
      state.choice = String(choice); save();
      if (!state.ctl) return;
      if (state.choice === "auto") state.ctl.set(guess(state.ctl.def), 2); else state.ctl.set(+state.choice, +state.choice);
      refresh();
    },
  };
  window.PG_GFX = api;

  const OPTS = [
    ["auto", "تلقائي", "يختار المستوى المناسب لجهازك ويخفضه أو يرفعه حسب الأداء"],
    ["0", "منخفضة", "مسافة رؤية أقصر · بلا ظلال · أشجار أقل · تبسيط مبكر للتفاصيل · دقة رسم أخف"],
    ["1", "متوسطة", "مسافة رؤية متوسطة · ظلال متوسطة · كثافة أشجار متوسطة · تفاصيل متوازنة"],
    ["2", "عالية", "مسافة رؤية أكبر · ظلال أفضل · كل الأشجار · تفاصيل أعلى ودقة أعلى"],
  ];
  api.OPTS = OPTS;                       // تُعرض الآن داخل قائمة الإعدادات (PG_Settings) — لا نظام رسوميات ثانٍ
  api.status = () => { const names = (state.ctl && state.ctl.names) || [], cur = names[state.tier] || ""; return state.choice === "auto" ? `الوضع التلقائي · المستوى الحالي: ${cur}` : `مستوى ثابت: ${cur}`; };
  const css = `
  #pg-gfx-btn{position:absolute;z-index:6;left:max(var(--edge,10px),env(safe-area-inset-left));top:calc(max(var(--edge,10px),env(safe-area-inset-top)) + 50px);width:42px;height:42px;border-radius:50%;pointer-events:auto}
  #pg-gfx-btn svg{width:48%;height:48%}
  #pg-gfx-panel{position:fixed;inset:0;z-index:9002;background:rgba(0,0,0,.62);display:grid;place-items:center;padding:12px;direction:rtl}
  #pg-gfx-panel[hidden]{display:none}
  #pg-gfx-box{width:min(420px,100%);max-height:92vh;overflow:auto;background:#17211a;border:1.5px solid rgba(224,176,74,.8);border-radius:16px;padding:14px;color:#fff;font:14px/1.45 system-ui,sans-serif}
  #pg-gfx-box h3{margin:0 0 4px;font-size:18px}
  #pg-gfx-box .st{opacity:.8;font-size:12.5px;margin-bottom:10px}
  .pg-gfx-opt{display:block;width:100%;text-align:right;margin:0 0 8px;padding:10px 12px;border-radius:12px;border:1.5px solid rgba(255,255,255,.18);background:rgba(255,255,255,.06);color:#fff;font:inherit;cursor:pointer}
  .pg-gfx-opt b{display:block;font-size:15px}
  .pg-gfx-opt small{opacity:.75;font-size:12px}
  .pg-gfx-opt.on{border-color:#e0b04a;background:rgba(224,176,74,.18)}
  #pg-gfx-close{width:100%;margin-top:4px;padding:10px;border-radius:12px;border:0;background:#e0b04a;color:#1b1405;font:inherit;font-weight:700;cursor:pointer}`;
  function mount() {
    if (state.btn) return;
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    const b = document.createElement("button"); b.id = "pg-gfx-btn"; b.className = "gbtn"; b.type = "button"; b.setAttribute("aria-label", "الرسوميات"); b.title = "الرسوميات";
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.9 1.9M16.6 16.6l1.9 1.9M18.5 5.5l-1.9 1.9M7.4 16.6l-1.9 1.9"/></svg>';
    const touch = document.getElementById("touch-ui") || document.body; touch.appendChild(b);
    const p = document.createElement("div"); p.id = "pg-gfx-panel"; p.hidden = true;
    p.innerHTML = '<div id="pg-gfx-box"><h3>جودة الرسوميات</h3><div class="st" id="pg-gfx-st"></div><div id="pg-gfx-list"></div><button id="pg-gfx-close" type="button">إغلاق</button></div>';
    document.body.appendChild(p);
    const list = p.querySelector("#pg-gfx-list");
    for (const [k, t, d] of OPTS) {
      const o = document.createElement("button"); o.type = "button"; o.className = "pg-gfx-opt"; o.dataset.k = k;
      o.innerHTML = `<b>${t}</b><small>${d}</small>`; o.addEventListener("click", () => api.set(k)); list.appendChild(o);
    }
    const open = () => { p.hidden = false; refresh(); }, close = () => { p.hidden = true; };
    b.addEventListener("click", open); p.querySelector("#pg-gfx-close").addEventListener("click", close);
    p.addEventListener("click", (e) => { if (e.target === p) close(); });
    window.addEventListener("keydown", (e) => { if (e.code === "KeyG" && !e.repeat && !/INPUT|TEXTAREA/.test((document.activeElement || {}).tagName || "")) { if (window.PG_Settings && window.PG_Settings.open) { window.PG_Settings.isOpen ? window.PG_Settings.close() : window.PG_Settings.open("gfx"); return; } p.hidden ? open() : close(); } });
    state.btn = b; state.panel = p;
    const hud = document.getElementById("hud");     // only show the button while the game HUD is visible
    const vis = () => { b.style.display = hud && hud.hidden ? "none" : ""; };
    if (hud) { new MutationObserver(vis).observe(hud, { attributes: true, attributeFilter: ["hidden"] }); } vis();
  }
  function refresh() {
    if (!state.panel) return;
    for (const o of state.panel.querySelectorAll(".pg-gfx-opt")) o.classList.toggle("on", o.dataset.k === state.choice);
    const names = (state.ctl && state.ctl.names) || [];
    const cur = names[state.tier] || "";
    state.panel.querySelector("#pg-gfx-st").textContent = state.choice === "auto" ? `الوضع التلقائي · المستوى الحالي: ${cur}` : `مستوى ثابت: ${cur}`;
  }
})();
