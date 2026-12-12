/* ===========================================================================
   farm_client.js — المرحلة 3 (العميل): حافظة الماء وأكياس العلف وأشرطة الجوع والعطش
   - زر «استخدام» في الحقيبة للعلف والحافظة ← وضع تحديد المكان (مجسم شفاف أمامك) ← تأكيد ← يظهر المجسم الحقيقي في العالم
   - حافظات وكومات علف حقيقية (مجسماتك) تتناقص كمياتها مع استهلاك الحيوانات، وشريط كمية فوق كل منها
   - قرب الحافظة: تعبئة / رفع
   - شريطا الجوع والعطش فوق الحيوان القريب
   يعتمد على store_client.js (window.PG_Store). كل شيء اختياري: إن فشل تحميل أي مجسم يبقى باقي اللعبة يعمل.
   =========================================================================== */
(function () {
  "use strict";
  const L = window.PG_STORE_LAYOUT, PG = window.PG_Store;
  if (!L || !PG) return;
  const OB = L.animalCfg.objects, NEEDS = L.animalCfg.needs, A = "store_assets/";
  const YC = Math.round(Math.cos(L.root.yaw)), YS = Math.round(Math.sin(L.root.yaw));
  const worldOf = (lx, lz) => ({ x: L.root.x + lx * YC + lz * YS, z: L.root.z - lx * YS + lz * YC });
  const MODEL = { water_tank: A + OB.water_tank.model, water_bucket: A + OB.water_bucket.model, feed: A + OB.feed.model, milk_can: A + OB.milk_can.model }, SCALE = { water_tank: OB.water_tank.scale, water_bucket: OB.water_bucket.scale, feed: OB.feed.scale, milk_can: OB.milk_can.scale };
  const TYPE_OF_ITEM = { water_tank: "water_tank", milk_bucket_small: "water_bucket", milk_bucket_large: "milk_can", feed_bag: "feed" };
  const carry = () => (PG.data && PG.data.carry) || { water: 0, cap: OB.water_bucket.capacity, milk: 0, milkType: null }, invCount = (id) => (PG.inv && PG.inv[id]) || 0;
  const fmt = (n) => new Intl.NumberFormat("ar-EG").format(Math.round(n));
  const send = (o) => PG.conn && PG.conn.send(o);
  const rid = () => "r" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const h = (tag, props, ...kids) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props || {})) { if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v); } for (const c of kids.flat()) if (c != null) e.append(c.nodeType ? c : document.createTextNode(c)); return e; };
  function toast(msg, bad) {
    let e = document.getElementById("pgfm-toast");
    if (!e) { e = h("div", { id: "pgfm-toast" }); e.style.cssText = "position:fixed;left:50%;top:16%;transform:translateX(-50%);color:#fff;padding:10px 18px;border-radius:8px;z-index:9100;font:15px Tahoma,Arial;direction:rtl;pointer-events:none;max-width:88vw;text-align:center"; document.body.append(e); }
    e.style.background = bad ? "#8e1c1ccc" : "#000b"; e.textContent = msg; e.style.display = "block"; clearTimeout(e._t); e._t = setTimeout(() => (e.style.display = "none"), 2600);
  }

  // ---------- المجسمات (تُحمَّل مرة وتُنسخ) ----------
  const tpl = new Map();
  async function template(type) {
    if (!tpl.has(type)) tpl.set(type, PG._instantiate(MODEL[type], PG.T).then((r) => r.scene));
    return tpl.get(type);
  }
  function ghostOf(scene) {
    const g = scene.clone(true);
    g.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.62; o.material.depthWrite = false; } });
    return g;
  }

  // ---------- شريط الكمية (Sprite) ----------
  function barTexture(T, canvas, parts) {
    const c = canvas, x = c.getContext("2d"); x.clearRect(0, 0, c.width, c.height);
    x.fillStyle = "rgba(0,0,0,.62)"; x.fillRect(0, 0, c.width, c.height);
    parts.forEach((p, i) => {
      const y = 8 + i * 40;
      x.font = "26px sans-serif"; x.textBaseline = "middle"; x.fillStyle = "#fff"; x.fillText(p.icon, 8, y + 14);
      x.fillStyle = "#333"; x.fillRect(46, y + 4, 150, 20); x.fillStyle = p.color; x.fillRect(46, y + 4, 150 * Math.max(0, Math.min(1, p.frac)), 20);
      if (p.text) { x.font = "bold 17px Tahoma, Arial"; x.fillStyle = p.textColor || "#fff"; x.fillText(p.text, 204, y + 14); }
    });
    return canvas;
  }
  function makeSprite(T, w, h_, sw, sh) {
    const canvas = document.createElement("canvas"); canvas.width = w; canvas.height = h_;
    const tex = new T.CanvasTexture(canvas), sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
    sp.scale.set(sw, sh, 1); sp.renderOrder = 999; sp.userData = { canvas, tex, key: "" }; return sp;
  }
  function paint(sp, key, parts) { if (sp.userData.key === key) return; sp.userData.key = key; barTexture(PG.T, sp.userData.canvas, parts); sp.userData.tex.needsUpdate = true; }
  const lvlColor = (f) => (f < 0.2 ? "#e53935" : f < 0.45 ? "#fbc02d" : "#43a047");

  // ---------- الكائنات الموضوعة في العالم ----------
  const objs = new Map();                      // id -> { grp, sprite, data }
  const planeY = (b) => (b.where === "pickup" ? L.rootY + 0.06 : PG.heightFn ? PG.heightFn(b.x, b.z) : L.rootY);
  PG.farmObjects = objs;
  async function syncObjects(list) {
    PG.farmObjs = list;
    if (!PG.T || !PG.worldGroup) return;
    const want = new Set(list.map((b) => b.id));
    for (const [id, o] of objs) if (!want.has(id)) { PG.worldGroup.remove(o.grp); objs.delete(id); }
    for (const b of list) {
      const old = objs.get(b.id);
      if (old) { old.data = b; continue; }
      const rec = { grp: null, sprite: null, data: b, pending: true }; objs.set(b.id, rec);
      try {
        const m = (await template(b.type)).clone(true), grp = new PG.T.Group(); grp.add(m);
        grp.position.set(b.x, planeY(b), b.z); grp.rotation.y = b.yaw || 0; grp.scale.setScalar(SCALE[b.type]);
        const sp = makeSprite(PG.T, 300, 56 + 0, 1.5, 0.28); sp.position.y = b.type === "water_tank" ? 0.95 : b.type === "water_bucket" ? 0.85 : b.type === "milk_can" ? 1.0 : 1.15; grp.add(sp);
        if (objs.get(b.id) !== rec) continue;                 // أُزيل أثناء التحميل
        PG.worldGroup.add(grp); rec.grp = grp; rec.sprite = sp; rec.pending = false;
      } catch (e) { console.warn("[farm] model failed", b.type, e); objs.delete(b.id); }
    }
  }
  function updateObjectVisuals() {
    const p = PG.pos; if (!p) return;
    for (const o of objs.values()) {
      if (!o.grp) continue; const b = o.data, d = Math.hypot(p.x - b.x, p.z - b.z), f = b.cap ? b.level / b.cap : 0;
      o.grp.visible = d < 140;
      if (b.type === "feed") o.grp.scale.setScalar(SCALE.feed * (0.45 + 0.55 * f));      // الكيس يصغر كلما أُكل منه
      o.sprite.visible = d < 12;
      if (o.sprite.visible) { const key = b.type + Math.round(b.level * 2); const isW = b.type !== "feed", isM = b.type === "milk_can"; paint(o.sprite, key + (b.milkType || ""), [{ icon: isM ? "🥛" : isW ? "💧" : "🌾", frac: f, color: isM ? "#e8e1cf" : lvlColor(f), text: `${Math.round(b.level)}/${b.cap}` + (isW ? " ل" : " كجم") }]); }
    }
  }

  // ---------- أشرطة الجوع والعطش فوق الحيوانات ----------
  const HEIGHT = { cow: 2.15, bull: 2.3, sheep: 1.45, goat: 1.5, chicken: 0.85 }, SPECIES = { cow: "cow", bull: "cow", goat_doe: "goat", goat_buck: "goat", ewe: "sheep", ram: "sheep", hen: "chicken", rooster: "chicken", chick: "chicken" };
  const bars = new Map();                      // animal id -> sprite
  function updateAnimalBars() {
    const p = PG.pos, an = PG._animals; if (!p || !an || !PG.root || !PG.T) return;
    const cand = [];
    for (const [id, o] of an) { if (!o.wrap || o.meta.hunger === undefined) continue; const w = worldOf(o.x, o.z), d = Math.hypot(p.x - w.x, p.z - w.z); if (d < 11) cand.push({ id, o, d }); }
    cand.sort((a, b) => a.d - b.d); const show = new Set(cand.slice(0, 10).map((c) => c.id));
    for (const [id, sp] of bars) if (!show.has(id) || !an.has(id)) { PG.root.remove(sp); bars.delete(id); }
    for (const { id, o } of cand.slice(0, 10)) {
      let sp = bars.get(id); if (!sp) { sp = makeSprite(PG.T, 300, 96, 1.25, 0.4); PG.root.add(sp); bars.set(id, sp); }
      const m = o.meta, sc = o.wrap.scale.x || 1;
      sp.position.set(o.x, 0.06 + (HEIGHT[SPECIES[m.type]] || 1.5) * sc + 0.25, o.z);
      const hu = m.hunger, th = m.thirst, hungry = hu < NEEDS.minHunger, thirsty = th < NEEDS.minThirst, sick = m.health < NEEDS.minHealth;
      paint(sp, [hu, th, m.health].join(","), [
        { icon: "🌾", frac: hu / 100, color: lvlColor(hu / 100), text: hungry ? "جائع" : "", textColor: "#ff8a80" },
        { icon: "💧", frac: th / 100, color: hu >= 0 ? (th / 100 < 0.2 ? "#e53935" : th / 100 < 0.45 ? "#fbc02d" : "#29b6f6") : "#29b6f6", text: thirsty ? "عطشان" : sick ? "ضعيف" : "", textColor: "#ff8a80" },
      ]);
    }
  }
  PG._bars = bars;

  // ---------- وضع تحديد المكان ----------
  const P = { on: false, item: null, type: null, ghost: null, dist: 2.6, yaw: 0, panel: null, x: 0, z: 0, busy: false };
  const penRect = (() => { const Pn = L.animalPen, i = OB.penInset, a = worldOf(Pn.x0 + i, Pn.z0 + i), b = worldOf(Pn.x1 - i, Pn.z1 - i); return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z) }; })();
  const inPen = (x, z) => x >= penRect.x0 && x <= penRect.x1 && z >= penRect.z0 && z <= penRect.z1;
  async function startPlacement(item) {
    if (P.on || !PG.T || !PG.worldGroup) return;
    const type = TYPE_OF_ITEM[item]; if (!type) return;
    try { const g = ghostOf(await template(type)); P.ghost = new PG.T.Group(); P.ghost.add(g); P.ghost.scale.setScalar(SCALE[type]); PG.worldGroup.add(P.ghost); }
    catch (e) { toast("تعذّر تحميل مجسم المعاينة", true); return; }
    Object.assign(P, { on: true, item, type, dist: 2.6, yaw: 0, busy: false }); showPanel(); updateGhost();
  }
  function endPlacement() { if (P.ghost && PG.worldGroup) PG.worldGroup.remove(P.ghost); P.ghost = null; P.on = false; if (P.panel) P.panel.style.display = "none"; }
  PG.startPlacement = startPlacement; PG.cancelPlacement = endPlacement; PG._placing = P;
  function forward() {
    const cam = PG.camera; let dx = 0, dz = 1;
    if (cam && cam.getWorldDirection && PG.T) { const v = new PG.T.Vector3(); cam.getWorldDirection(v); const l = Math.hypot(v.x, v.z); if (l > 1e-3) { dx = v.x / l; dz = v.z / l; } }
    return { dx, dz };
  }
  function updateGhost() {
    if (!P.on || !PG.pos) return;
    const f = forward(); P.x = PG.pos.x + f.dx * P.dist; P.z = PG.pos.z + f.dz * P.dist;
    const y = inPen(P.x, P.z) ? L.rootY + 0.06 : PG.heightFn ? PG.heightFn(P.x, P.z) : PG.pos.y;
    P.ghost.position.set(P.x, y, P.z); P.ghost.rotation.y = P.yaw;
    if (P.hint) P.hint.textContent = inPen(P.x, P.z) ? "✓ داخل حظيرة الاستلام" : "ضعه داخل حظيرة الاستلام أو داخل أرضك";
  }
  function confirmPlacement() { if (!P.on || P.busy) return; P.busy = true; send({ t: "store.place", rid: rid(), item: P.item, x: +P.x.toFixed(2), z: +P.z.toFixed(2), yaw: +P.yaw.toFixed(3) }); setTimeout(() => (P.busy = false), 600); }
  const CSS = `
  #pgfm-place,#pgfm-near{position:fixed;left:50%;transform:translateX(-50%);z-index:8000;display:none;direction:rtl;font-family:Tahoma,Arial,sans-serif;color:#fff;background:#14181cdd;border-radius:12px;padding:10px 12px;box-shadow:0 4px 14px #0008;text-align:center}
  #pgfm-place{bottom:96px}#pgfm-near{bottom:168px}
  #pgfm-place .row,#pgfm-near .row{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:8px}
  #pgfm-place button,#pgfm-near button,.pgfm-use{background:#4caf50;color:#fff;border:0;border-radius:8px;padding:11px 16px;font:700 15px Tahoma,Arial;cursor:pointer;min-width:54px}
  #pgfm-place button.s,#pgfm-near button.s{background:#454a50}#pgfm-place button.x{background:#c62828}
  .pgfm-use{margin-top:8px;width:100%}
  @media (max-height:500px){#pgfm-place,#pgfm-near{padding:6px 8px;font-size:12px;max-width:min(520px,62vw)}#pgfm-place{bottom:8px}#pgfm-near{bottom:52px}#pgfm-place button,#pgfm-near button{padding:6px 10px;font-size:12px;min-width:0;margin:2px}#pgfm-place div:last-child{display:none}#pgfm-place div{font-size:11px!important;margin-top:2px!important}}`;
  function ensureCss() { if (!document.getElementById("pgfm-css")) document.head.append(h("style", { id: "pgfm-css" }, CSS)); }
  function showPanel() {
    ensureCss();
    if (!P.panel) {
      P.hint = h("div", { style: "font-size:13px;color:#cfe8cf" }, ""); P.title = h("b", {}, "");
      P.panel = h("div", { id: "pgfm-place" }, P.title, P.hint, h("div", { class: "row" },
        h("button", { onclick: confirmPlacement }, "✔ وضع هنا"), h("button", { class: "s", onclick: () => { P.yaw += Math.PI / 4; updateGhost(); } }, "⟳ تدوير"),
        h("button", { class: "s", onclick: () => { P.dist = Math.min(7, P.dist + 0.5); updateGhost(); } }, "أبعد ＋"), h("button", { class: "s", onclick: () => { P.dist = Math.max(1.2, P.dist - 0.5); updateGhost(); } }, "أقرب －"),
        h("button", { class: "x", onclick: endPlacement }, "✖ إلغاء")), h("div", { style: "font-size:12px;color:#aab;margin-top:6px" }, "تحرّك وانظر إلى المكان المطلوب — Enter للتأكيد · R للتدوير · Esc للإلغاء"));
      document.body.append(P.panel);
    }
    P.title.textContent = P.type === "water_tank" ? "💧 ضع حافظة الماء" : P.type === "water_bucket" ? "🪣 ضع الدلو" : P.type === "milk_can" ? "🥛 ضع الدلو الكبير" : "🌾 ضع كيس العلف"; P.panel.style.display = "block";
  }
  window.addEventListener("keydown", (e) => {
    if (!P.on) return;
    if (e.key === "Enter") { confirmPlacement(); } else if (e.key === "Escape") { endPlacement(); } else if (e.key === "r" || e.key === "R") { P.yaw += Math.PI / 4; updateGhost(); } else return;
    e.stopImmediatePropagation(); e.preventDefault();
  }, true);

  // ---------- زر «استخدام» في الحقيبة ----------
  PG.invTip = function (id, tipEl, closeInv) {
    if (!TYPE_OF_ITEM[id] || !tipEl) return; ensureCss();
    const kind = TYPE_OF_ITEM[id], c = carry();
    const note = kind === "milk_can" ? "ضعه قرب حيواناتك ثم أفرغ فيه حليب دلوك الصغير بعد الحلب؛ ومنه تأخذ الحليب للحقيبة لبيعه." : kind === "water_tank" ? "ضعها في حظيرة الاستلام أو أرضك، ثم املأ دلوك منها." : kind === "water_bucket" ? `ملء الدلو من الحافظة ثم وضعه على الأرض لتشرب منه الحيوانات. الماء في دلوك الآن: ${Math.round(c.water)}/${c.cap} لتر.` : "انثره في مكان تأكل منه الحيوانات تلقائياً (يتناقص مع استهلاكها).";
    tipEl.append(h("div", { class: "muted", style: "margin-top:6px" }, note),
      h("button", { class: "pgfm-use", onclick: () => { closeInv(); startPlacement(id); } }, kind === "water_tank" ? "استخدام — وضع الحافظة" : kind === "water_bucket" ? "استخدام — وضع الدلو" : kind === "milk_can" ? "استخدام — وضع الدلو الكبير" : "استخدام — وضع العلف"));
  };

  // ---------- لوحة القرب من الحافظة/العلف: تعبئة ورفع ----------
  let nearPanel = null, nearKey = "";
  function nearest() {
    const p = PG.pos; if (!p) return null; let best = null, bd = OB_RANGE;
    for (const o of objs.values()) { const b = o.data, d = Math.hypot(p.x - b.x, p.z - b.z); if (d < bd) { bd = d; best = b; } }
    return best;
  }
  const OB_RANGE = OB.interactRange;
  function updateNearPanel() {
    const b = P.on || (PG.isOpen && PG.isOpen()) ? null : nearest();
    if (!b) { if (nearPanel) nearPanel.style.display = "none"; nearKey = ""; return; }
    ensureCss(); if (!nearPanel) { nearPanel = h("div", { id: "pgfm-near" }); document.body.append(nearPanel); }
    const c = carry(), key = [b.id, Math.round(b.level * 2), Math.round(c.water * 2), invCount("milk_bucket_small"), Math.round(c.milk * 2), b.milkType || ""].join(":"); if (key === nearKey && nearPanel.style.display === "block") return; nearKey = key;
    nearPanel.textContent = "";
    const hasBucket = invCount("milk_bucket_small") > 0, carryLine = hasBucket ? h("div", { style: "font-size:12.5px;color:#b9e6b0;margin-top:4px" }, `🪣 ماء دلوك: ${fmt(c.water)} / ${fmt(c.cap)} لتر`) : null;
    if (b.type === "water_tank") {
      const full = b.level >= b.cap - 0.05;
      nearPanel.append(h("b", {}, `💧 حافظة الماء: ${fmt(b.level)} / ${fmt(b.cap)} لتر`), carryLine, h("div", { class: "row" },
        h("button", { onclick: () => send({ t: "store.fill", obj: b.id }), disabled: full ? "disabled" : null }, full ? "ممتلئة" : "💧 تعبئة الحافظة"),
        hasBucket ? h("button", { onclick: () => send({ t: "store.fillBucket", obj: b.id }), disabled: c.water >= c.cap - 0.05 || b.level < 0.05 ? "disabled" : null }, "🪣 ملء الدلو") : null,
        h("button", { class: "s", onclick: () => send({ t: "store.objPickup", obj: b.id }) }, "رفع الحافظة")));
      if (!hasBucket) nearPanel.append(h("div", { style: "font-size:12px;color:#b9bcc2;margin-top:4px" }, "اشترِ دلواً من المتجر لتنقل الماء إلى الحيوانات"));
    } else if (b.type === "water_bucket") {
      const full = b.level >= b.cap - 0.05;
      nearPanel.append(h("b", {}, `🪣 دلو الشرب: ${fmt(b.level)} / ${fmt(b.cap)} لتر`), carryLine, h("div", { class: "row" },
        hasBucket ? h("button", { onclick: () => send({ t: "store.pour", obj: b.id }), disabled: full || c.water < 0.05 ? "disabled" : null }, full ? "ممتلئ" : "💧 صبّ الماء") : null, h("button", { class: "s", onclick: () => send({ t: "store.objPickup", obj: b.id }) }, "رفع الدلو")));
      if (!hasBucket) nearPanel.append(h("div", { style: "font-size:12px;color:#b9bcc2;margin-top:4px" }, "لصب الماء تحتاج دلواً آخر في حقيبتك"));
    } else if (b.type === "milk_can") {
      const kindAr = b.milkType === "goat" ? "ماعز" : b.milkType === "cow" ? "بقر" : "فارغ", haveMilk = c.milk > 0.05;
      nearPanel.append(h("b", {}, `🥛 الدلو الكبير: ${fmt(b.level)} / ${fmt(b.cap)} لتر (${kindAr})`), hasBucket ? h("div", { style: "font-size:12.5px;color:#f3e9c8;margin-top:4px" }, `🪣 حليب دلوك: ${(Math.round(c.milk * 10) / 10)} لتر`) : null, h("div", { class: "row" },
        haveMilk ? h("button", { onclick: () => send({ t: "store.pourMilk", obj: b.id }), disabled: b.level >= b.cap - 0.05 ? "disabled" : null }, "🥛 تفريغ دلوي هنا") : null,
        b.level >= 1 ? h("button", { onclick: () => send({ t: "store.takeMilk", obj: b.id }) }, "📦 أخذ الحليب للحقيبة") : null,
        b.level >= 10 ? h("button", { class: "s", onclick: () => send({ t: "store.takeMilk", obj: b.id, qty: 10 }) }, "أخذ ١٠ لتر") : null,
        b.level < 0.05 ? h("button", { class: "s", onclick: () => send({ t: "store.objPickup", obj: b.id }) }, "رفع الدلو") : null));
      if (b.level >= 0.5) nearPanel.append(h("div", { style: "font-size:12px;color:#b9bcc2;margin-top:4px" }, "بعد أخذه للحقيبة ضعه في منطقة البيع ثم بعه من الجهاز اللوحي"));
    } else nearPanel.append(h("b", {}, `🌾 علف: ${fmt(b.level)} / ${fmt(b.cap)} كجم`), h("div", { style: "font-size:12px;color:#b9bcc2;margin-top:4px" }, "تأكل منه الحيوانات تلقائياً"));
    nearPanel.style.display = "block";
  }

  // ---------- ربط رسائل الخادم ----------
  const prevResult = PG.onResult;
  PG.onResult = function (l) {
    if (prevResult) prevResult(l);
    if (P.on) { if (l.ok && /^وضعت/.test(l.message || "")) { endPlacement(); toast(l.message); } else if (!l.ok) toast(l.message, true); return; }
    if (l && /^(عبّأت|رفعت|ملأت|صببت|أفرغت|أخذت)/.test(l.message || "")) toast(l.message); else if (l && !l.ok && /(الحافظة|اقترب|الحقيبة|دلو)/.test(l.message || "")) toast(l.message, true);
  };
  PG.onFarm = function (l) { syncObjects(l.objects || []); };
  if (PG.data && PG.data.objects) syncObjects(PG.data.objects);

  let last = 0;
  (function loop(now) {
    requestAnimationFrame(loop);
    if (!PG.pos) return;
    if (P.on) updateGhost();
    if (now - last < 120) return; last = now;                       // الواجهة والأشرطة لا تحتاج 60 إطاراً/ثانية
    try { updateObjectVisuals(); updateAnimalBars(); updateNearPanel(); } catch (e) { console.warn("[farm] update", e); }
  })(0);
})();
