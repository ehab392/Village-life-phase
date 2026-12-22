/* ===========================================================================
   tap_client.js — التفاعل بالنقر على الأشياء في العالم (يحلّ محل أزرار الشاشة)
   - نقرة على حيوان/دلو/حافظة/دلو كبير/كيس لحم قريب ← الفعل المناسب حسب «الأداة في اليد» (hand_client.js).
   - ضغط مطوّل (0.65 ث) على حافظة/دلو/دلو كبير ← رفعه إلى الحقيبة.
   - الاقتراب فقط يُظهر سطر تلميح غير تفاعلي يشرح ما ستفعله النقرة. كل شرط يتحقق منه الخادم أيضاً.
   =========================================================================== */
(function () {
  "use strict";
  const PG = window.PG_Store, L = window.PG_STORE_LAYOUT; if (!PG || !L) return;
  const OB = L.animalCfg.objects, RANGE_A = 3.8, RANGE_M = 3.6, RANGE_O = OB.interactRange + 0.4, PX = 40, LONG_MS = 650, TAP_MS = 350, TAP_PX = 10;
  const BIRDS = ["hen", "rooster", "chick"];
  const NAME = { cow: "البقرة", bull: "الثور", goat_doe: "الماعز", goat_buck: "التيس", ewe: "النعجة", ram: "الكبش", hen: "الدجاجة", rooster: "الديك", chick: "الكتكوت" };
  const send = (o) => { lastSend = performance.now(); if (PG.conn) PG.conn.send(o); };
  const toast = (m, bad) => (PG.toast ? PG.toast(m, bad) : 0);
  const carry = () => (PG.data && PG.data.carry) || { water: 0, milk: 0 };
  const hand = () => (PG.hand ? PG.hand() : null);
  let lastSend = 0;
  const api = (PG.tap = {});

  // ---------- المرشَّحون (حيوانات / أجسام موضوعة / أكياس لحم) ----------
  function candidates() {
    const out = [];
    if (PG._animals) for (const [id, o] of PG._animals) if (o.wrap) out.push({ kind: "animal", id, o, root: o.wrap, h: 0.8 * (o.wrap.scale.x || 1) });
    if (PG.farmObjects) for (const [id, ob] of PG.farmObjects) if (ob.grp && ob.data) out.push({ kind: "obj", id, data: ob.data, root: ob.grp, h: 0.5 });
    if (PG.meatObjs) for (const m of PG.meatObjs()) if (m.grp) out.push({ kind: "meat", id: m.id, root: m.grp, h: 0.25, qty: m.qty, item: m.item });
    return out;
  }
  const NEAR = 7;                                                 // لا يُلتقط إلا ما هو قريب من اللاعب فعلاً (يقلل اللمسات الخاطئة)
  // المسافة الأفقية بين اللاعب والمرشَّح (حيوان/لحم: إحداثيات محلية للمتجر، جسم موضوع: إحداثيات العالم)
  function dist(t) {
    if (!PG.pos) return Infinity;
    if (t.kind === "obj") return Math.hypot(PG.pos.x - t.data.x, PG.pos.z - t.data.z);
    const me = PG.localOf(PG.pos.x, PG.pos.z), p = t.root.position; return Math.hypot(p.x - me.lx, p.z - me.lz);
  }
  const canvas = () => PG.canvas || (PG.canvas = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0]);
  // اختيار ما تحت الإصبع: أولاً بالشعاع على المجسمات، ثم الأقرب على الشاشة (المجسمات المتحركة قد يخطئها الشعاع)
  api.pick = function (cx, cy) {
    const T = PG.T, cam = PG.camera, cv = canvas(); if (!T || !cam || !cv) return null;
    const r = cv.getBoundingClientRect(), ndc = { x: ((cx - r.left) / r.width) * 2 - 1, y: -((cy - r.top) / r.height) * 2 + 1 };
    const list = candidates().filter((c) => dist(c) <= NEAR);
    let best = null;
    try {
      const ray = new T.Raycaster(); ray.setFromCamera(ndc, cam);
      for (const c of list) { if (c.root.updateMatrixWorld) c.root.updateMatrixWorld(true); const hit = ray.intersectObject(c.root, true)[0]; if (hit && (!best || hit.distance < best.d)) best = { c, d: hit.distance }; }
    } catch (e) { /* يتابع بالإسقاط */ }
    if (best) return Object.assign(best.c, { precise: true });
    let bp = PX;
    for (const c of list) {
      const v = new T.Vector3(); if (c.root.getWorldPosition) c.root.getWorldPosition(v); else v.copy(c.root.position); v.y += c.h;
      v.project(cam); if (v.z > 1) continue;
      const d = Math.hypot((v.x * 0.5 + 0.5) * r.width + r.left - cx, (-v.y * 0.5 + 0.5) * r.height + r.top - cy);
      if (d < bp) { bp = d; best = { c }; }
    }
    return best ? Object.assign(best.c, { precise: false }) : null;
  };

  // ---------- خطة الفعل: النص الذي يُعرض كتلميح + ما يحدث عند النقر ----------
  const say = (text, bad = true) => ({ text, run: () => toast(text, bad), warn: true });
  const go = (text, msg) => ({ text, run: () => send(msg) });
  function notMilkable(m) { return m.canMilk === false ? "هذه صغيرة ولا تُحلب" : m.sex === "m" ? "الذكور لا تُحلب" : "لا يُحلب هذا الحيوان"; }
  function planAnimal(t) {
    if (PG.hand?.() === "pistol") return { text: "", run: () => window.PG_Shoot(t.o.meta.id) };
    const m = t.o.meta, nm = NAME[m.type] || "الحيوان", held = PG.data && PG.data.pickup && PG.data.pickup.held, bird = BIRDS.includes(m.type), h = hand();
    if (held === t.id) return go(bird ? `المس ${nm} لتضعها` : `المس ${nm} لفكّ الحبل`, { t: "store.release" });
    if (dist(t) > RANGE_A) return say("اقترب من الحيوان أكثر");
    if (held) return say("أفلت ما تمسكه أولاً");
    if (h === "milk_bucket_small") return m.canMilk ? { text: `المس ${nm} لتحلبها`, run: () => PG.milk && PG.milk.toggle(t.id) } : say(notMilkable(m));
    if (h === "butcher_knife") return { text: `المس ${nm} لتجهيزها بالسكين`, run: () => confirmButcher(t.id, nm) };
    if (h === "shears") return planShear(t, m, nm);
    return go(bird ? `المس ${nm} لتحملها` : `المس ${nm} لربطها بالحبل`, { t: "store.grab", animal: t.id });
  }
  // المرحلة 7: المقص في اليد — للخراف البالغة التي نما صوفها فقط (الخادم يتحقق أيضاً)
  function planShear(t, m, nm) {
    if (m.type !== "ewe" && m.type !== "ram") return say("المقص للخراف فقط");
    const why = PG.shear && PG.shear.why(t.o); if (why) return say(why);
    return { text: `المس ${nm} لقصّ الصوف`, run: () => PG.shear && PG.shear.start(t.id) };
  }
  function planObject(t, long) {
    const b = t.data, c = carry(), h = hand() === "milk_bucket_small";
    if (dist(t) > RANGE_O) return say("اقترب من الجسم أكثر");
    const pickup = () => go(long ? "" : "المس لترفعه إلى الحقيبة", { t: "store.objPickup", obj: b.id });
    if (long) return b.type === "feed" ? say("الحيوانات تأكل منه تلقائياً") : pickup();
    switch (b.type) {
      case "water_tank":
        if (h) return c.milk > 0.05 ? say("في دلوك حليب: أفرغه في الدلو الكبير أولاً") : go("المس الحافظة لتملأ دلوك", { t: "store.fillBucket", obj: b.id });
        return b.level < b.cap - 0.05 ? go("المس الحافظة لتعبئتها", { t: "store.fill", obj: b.id }) : say("الحافظة ممتلئة — اضغط مطوّلاً لرفعها", false);
      case "water_bucket":
        if (h && c.water > 0.05) return go("المس الدلو لتصبّ فيه الماء", { t: "store.pour", obj: b.id });
        if (h && c.milk > 0.05) return say("حليب دلوك يُفرَّغ في الدلو الكبير لا في دلو الماء");
        return go("المس الدلو لترفعه", { t: "store.objPickup", obj: b.id });
      case "milk_can":
        if (h && c.milk > 0.05) return go("المس الدلو الكبير لتفرّغ حليب دلوك فيه", { t: "store.pourMilk", obj: b.id });
        if (b.level >= 1) return go("المس الدلو الكبير لتأخذ الحليب إلى حقيبتك", { t: "store.takeMilk", obj: b.id });
        if (b.level < 0.05) return go("المس الدلو الكبير لترفعه", { t: "store.objPickup", obj: b.id });
        return say("فيه أقل من لتر — أضف حليباً ثم خذه");
      default: return say("الحيوانات تأكل منه تلقائياً", false);
    }
  }
  function planMeat(t) {
    const wool = t.item === "wool";
    return dist(t) > RANGE_M ? say(wool ? "اقترب من الصوف أكثر" : "اقترب من اللحم أكثر") : go(`المس لتجمع ${wool ? "الصوف" : "اللحم"} (${t.qty})`, { t: "store.collectMeat", meat: t.id });
  }
  api.plan = (t, long) => (t.kind === "animal" ? planAnimal(t) : t.kind === "obj" ? planObject(t, long) : planMeat(t));
  api.act = (t, long) => { const p = api.plan(t, long); if (p && p.run) p.run(); return p; };

  // ---------- تأكيد التجهيز (يظهر فقط بعد نقر الحيوان والسكين في اليد) ----------
  let dlg = null;
  function confirmButcher(id, name) {
    if (dlg) return;
    dlg = document.createElement("div"); dlg.id = "pg-confirm"; dlg.setAttribute("dir", "rtl");
    dlg.style.cssText = "position:fixed;left:50%;top:38%;transform:translateX(-50%);z-index:9200;background:#1b1f24;color:#fff;border-radius:14px;padding:16px 20px;font:15px Tahoma,Arial,sans-serif;text-align:center;box-shadow:0 6px 24px #000a";
    const mk = (txt, bg, fn) => { const b = document.createElement("button"); b.textContent = txt; b.style.cssText = `margin:10px 6px 0;padding:10px 20px;border:0;border-radius:10px;color:#fff;font:bold 14px Tahoma,Arial;background:${bg}`; b.addEventListener("click", () => { close(); fn && fn(); }); return b; };
    const close = () => { if (dlg) dlg.remove(); dlg = null; };
    dlg.append(document.createTextNode(`🔪 تجهيز ${name}؟ ستُزال من العالم وتتحول إلى لحم.`), document.createElement("br"), mk("تجهيز", "#a33", () => send({ t: "store.butcher", animal: id })), mk("إلغاء", "#555"));
    document.body.append(dlg);
  }

  // ---------- التقاط النقر والضغط المطوّل ----------
  const isUi = (el) => !!(el && el.closest && el.closest("button, a, input, select, textarea, label, #pgst, #pg-hand, #pg-confirm, [role=button]"));
  // مناطق عصا الحركة وأزرار اللعبة: لا تُحسب لمستها نقرة على العالم
  const inDeadZone = (x, y) => { const W = innerWidth, H = innerHeight; return (x < 190 && y > H - 210) || (x > W - 190 && y > H - 250) || y < 90; };
  const blocked = () => !!(dlg || document.querySelector("#modal:not([hidden]), #confirm") || (PG.isOpen && PG.isOpen()) || (PG._placing && PG._placing.on));
  let down = null, lp = 0;
  window.addEventListener("pointerdown", (e) => {
    clearTimeout(lp); down = null; if (isUi(e.target) || blocked() || inDeadZone(e.clientX, e.clientY)) return;
    const d = (down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: false, done: false });
    lp = setTimeout(() => { if (down !== d || d.moved) return; const t = api.pick(d.x, d.y); if (t && t.kind === "obj") { d.done = true; api.act(t, true); } }, LONG_MS);
  }, true);
  window.addEventListener("pointermove", (e) => { if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > TAP_PX) { down.moved = true; clearTimeout(lp); } }, true);
  window.addEventListener("pointerup", (e) => {
    clearTimeout(lp); const d = down; down = null;
    if (!d || d.done || d.moved || performance.now() - d.t > TAP_MS || isUi(e.target) || blocked()) return;     // سحب الكاميرا أو ضغط مطوّل ليس نقرة
    const t = api.pick(e.clientX, e.clientY); if (!t) return;
    const p = api.plan(t, false); if (p && p.warn && !t.precise) return;       // لمسة تقريبية لا تُنتج تحذيراً مزعجاً
    if (p && p.run) p.run();
  }, true);
  window.addEventListener("pointercancel", () => { clearTimeout(lp); down = null; }, true);

  // نتائج الخادم لما أرسلناه من النقر: تُعرض رسالة النجاح والفشل
  const prev = PG.onResult;
  PG.onResult = function (l) {
    if (prev) prev(l);
    if (!l || !l.message || performance.now() - lastSend > 3000 || (PG.milk && PG.milk.active)) return;
    toast(l.message, !l.ok);
  };

  // ---------- سطر التلميح (غير تفاعلي): ماذا تفعل النقرة على أقرب شيء ----------
  const hint = document.createElement("div"); hint.id = "pg-hint";
  hint.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(8px + env(safe-area-inset-bottom,0px));z-index:59;display:none;direction:rtl;font:13px Tahoma,Arial,sans-serif;color:#fff;background:#14181caa;border-radius:14px;padding:5px 14px;pointer-events:none;text-align:center;max-width:86vw";
  document.body.append(hint);
  setInterval(() => {
    try {
      if (!PG.pos || !PG.data || blocked() || (PG.milk && PG.milk.active)) { hint.style.display = "none"; return; }
      let best = null, bd = 3.3;
      for (const c of candidates()) { const d = dist(c); if (d < bd) { bd = d; best = c; } }
      const p = best && api.plan(best, false);
      if (!p || !p.text) { hint.style.display = "none"; return; }
      hint.textContent = (p.warn ? "ⓘ " : "👆 ") + p.text; hint.style.display = "none";
    } catch (e) { hint.style.display = "none"; }
  }, 250);
  api.hint = hint; api.candidates = candidates;
})();
