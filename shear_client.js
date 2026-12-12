/* ===========================================================================
   shear_client.js — قص الصوف (العميل، المرحلة 7). لا أزرار: المقص في اليد (hand_client.js) + نقر خروف بالغ (tap_client.js).
   - الخادم هو من يقرّر (بالغ، نما الصوف، المقص في اليد، القرب)؛ العميل يتحقق مسبقاً فقط ليعرض رسالة مناسبة بلا إرسال.
   - أثناء القص: تُشغَّل حركة Shear_Reaction الموجودة في مجسم الخروف، وتتخذ الشخصية وضعية القرفصاء (نفس حركة الحلب)، ويتقلص الصوف تدريجياً (store_client.js).
   - بعد النجاح يظهر كيس الصوف على الأرض فيُجمع بالنقر (نفس آلية أكياس اللحم) ثم يُخزَّن ويُباع.
   =========================================================================== */
(function () {
  "use strict";
  const PG = window.PG_Store, L = window.PG_STORE_LAYOUT; if (!PG || !L || !L.animalCfg || !L.animalCfg.shear) return;
  const SH = L.animalCfg.shear, KEEP = 3.8, SESSION_MS = 2300;
  const send = (o) => { last = performance.now(); if (PG.conn) PG.conn.send(o); };
  const toast = (m, bad) => (PG.toast ? PG.toast(m, bad) : 0);
  const animalOf = (id) => PG._animals && PG._animals.get(id);
  const handOk = () => PG.hand && PG.hand() === "shears";
  let busy = null, last = 0;                                       // busy = { id, until }

  const adult = (o, now) => !!o.meta && (o.meta.stage === "adult" || (o.meta.mat > 0 && o.meta.age + (now - o.recv) >= o.meta.mat));
  // سبب عدم إمكان القص (نص) أو null
  function why(o) {
    const now = performance.now(), m = o.meta;
    if (!m || (m.type !== "ewe" && m.type !== "ram")) return "المقص للخراف فقط";
    if (!adult(o, now)) return "هذا الخروف صغير ولا يُقَصّ";
    const w = PG.woolLive ? PG.woolLive(o, now) : 1;
    if (w < SH.readyAt) return `صوفه لم ينمُ بعد (${Math.round(w * 100).toLocaleString("ar-EG")}٪) — انتظر حتى ينمو`;
    return null;
  }
  function faceYaw(o) {
    if (!o || !o.wrap || !PG.pos) return null;
    const me = PG.localOf(PG.pos.x, PG.pos.z);
    return Math.atan2(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz) + L.root.yaw;
  }
  const pose = (yaw) => { const av = window.PG_Char && window.PG_Char.self; if (av) av.milkYaw = yaw; };
  function start(id) {
    const o = animalOf(id), now = performance.now(); if (busy || !o || !o.wrap) return;
    if (!handOk()) return toast("أمسك مقص الصوف في يدك أولاً (من الحقيبة: إمساك)", true);
    const r = why(o); if (r) return toast(r, true);
    busy = { id, until: now + SESSION_MS }; o.shearing = true;
    if (o.shearAct && PG.fade) PG.fade(o, o.shearAct);
    const yaw = faceYaw(o); pose(yaw); send({ t: "store.shear", animal: id, yaw });
  }
  function stop() {
    if (!busy) return; const o = animalOf(busy.id);
    if (o) { o.shearing = false; o.until = 0; if (PG.animate) PG.animate(o, false); }
    busy = null; pose(null);
  }
  // نتائج الخادم: الرفض يوقف الحركة ويعرض السبب، والنجاح يعرض ما حصلت عليه (يظهر الصوف على الأرض مع تحديث الخادم)
  const prev = PG.onResult;
  PG.onResult = function (l) {
    if (prev) prev(l);
    if (!busy && performance.now() - last > 2500) return;
    if (!l || !l.message) return;
    if (!l.ok) { toast(l.message, true); stop(); } else if (/^قصصت/.test(l.message)) toast(l.message);
  };
  setInterval(() => {
    try {
      if (!busy) return; const o = animalOf(busy.id);
      if (performance.now() > busy.until || !o || !o.wrap || !PG.pos || !handOk() || (PG.isOpen && PG.isOpen())) return stop();
      const me = PG.localOf(PG.pos.x, PG.pos.z); if (Math.hypot(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz) > KEEP + 1) stop();
    } catch (e) { console.warn("[shear] tick", e); }
  }, 150);
  PG.shear = { start, stop, why, get active() { return busy; } };
})();
