/* ===========================================================================
   milk_client.js — المرحلة 6 (العميل): زر الحلب (ضغط مطوّل) + مجسم الدلو الصغير تحت الحيوان أثناء الحلب + حركة الحلب للحيوان
   - يظهر قرب بقرة/ماعز أنثى بالغة فقط (meta.canMilk من الخادم): لا يظهر للذكور ولا للصغار ولا للخراف والدجاج.
   - أثناء الضغط يُرسَل store.milk كل ~0.45 ث، والخادم يقرّر الكمية والشروط؛ هنا عرض فقط (الضرع والدلو من بيانات الخادم).
   - الدلو الكبير (تفريغ الحليب وأخذه للحقيبة) في farm_client.js مع بقية الكائنات الموضوعة.
   يعتمد على store_client.js و farm_client.js. إن فشل تحميل أي مجسم يبقى الحلب يعمل بلا مجسم.
   =========================================================================== */
(function () {
  "use strict";
  const PG = window.PG_Store, L = window.PG_STORE_LAYOUT; if (!PG || !L || !L.animalCfg || !L.animalCfg.milk) return;
  const MK = L.animalCfg.milk, A = "store_assets/", REPEAT_MS = 450, RANGE = 2.6, KEEP = 3.6;
  const send = (o) => PG.conn && PG.conn.send(o);
  const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString("ar-EG");
  const NAME = { cow: "بقرة", goat_doe: "ماعز" };
  const REAR = { cow: -0.6, goat_doe: -0.27 };                      // موضع الضرع خلف مركز المجسم (قبل الحجم)
  function toast(msg, bad) {
    let e = document.getElementById("pgfm-toast");
    if (!e) { e = document.createElement("div"); e.id = "pgfm-toast"; e.style.cssText = "position:fixed;left:50%;top:16%;transform:translateX(-50%);color:#fff;padding:10px 18px;border-radius:8px;z-index:9100;font:15px Tahoma,Arial;direction:rtl;pointer-events:none;max-width:88vw;text-align:center"; document.body.append(e); }
    e.style.background = bad ? "#8e1c1ccc" : "#000b"; e.textContent = msg; e.style.display = "block"; clearTimeout(e._t); e._t = setTimeout(() => (e.style.display = "none"), 2600);
  }

  // ---------- اللوحة والزر ----------
  const css = document.createElement("style");
  css.textContent = `#pgml{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(322px + env(safe-area-inset-bottom,0px));z-index:60;display:none;direction:rtl;font-family:Tahoma,Arial,sans-serif;color:#fff;background:#14181cdd;border-radius:12px;padding:8px 12px;text-align:center;box-shadow:0 4px 14px #0008;min-width:200px}
  #pgml .l{font-size:12.5px;color:#f3e9c8;margin-bottom:6px}#pgml .bar{height:8px;background:#333;border-radius:4px;overflow:hidden;margin:2px 0 6px}#pgml .bar i{display:block;height:100%;background:#e8e1cf;width:0}
  #pgml button{background:#3a7bd5;color:#fff;border:0;border-radius:18px;padding:9px 16px;font:bold 14px Tahoma,Arial;touch-action:none;user-select:none;-webkit-user-select:none;width:100%}
  #pgml button.off{background:#555}#pgml button.on{background:#2e9d57}
  @media (orientation:landscape) and (max-height:500px){#pgml{left:auto;right:12px;transform:none;bottom:calc(64px + env(safe-area-inset-bottom,0px))}}`;
  document.head.append(css);
  const panel = document.createElement("div"); panel.id = "pgml";
  const line = document.createElement("div"); line.className = "l";
  const bar = document.createElement("div"); bar.className = "bar"; const fill = document.createElement("i"); bar.append(fill);
  const btn = document.createElement("button"); btn.dir = "rtl";
  panel.append(line, bar, btn); document.body.append(panel);

  // ---------- المجسم: الدلو الصغير تحت الحيوان مع سطح الحليب ----------
  let tpl = null, bucket = null, surface = null, hideTimer = 0;
  async function ensureBucket() {
    if (!PG.T || !PG.root || !PG._instantiate) return null;
    if (bucket) return bucket;
    try {
      if (!tpl) tpl = PG._instantiate(A + "tools/bucket.glb", PG.T).then((r) => r.scene);
      const scene = (await tpl).clone(true), T = PG.T, g = new T.Group(); g.add(scene);
      surface = new T.Mesh(new T.CylinderGeometry(0.145, 0.15, 0.02, 20), new T.MeshLambertMaterial({ color: 0xf7f2e4 })); surface.visible = false; g.add(surface);
      bucket = g; return g;
    } catch (e) { console.warn("[milk] bucket model failed", e); tpl = null; return null; }
  }
  function placeBucket(o) {
    if (!bucket || !o || !o.wrap) return;
    const sc = o.wrap.scale.x || 1, rear = (REAR[o.meta.type] ?? -0.4) * sc, yaw = o.wrap.rotation.y, x = o.x + Math.sin(yaw) * rear, z = o.z + Math.cos(yaw) * rear;
    if (bucket.parent !== PG.root) PG.root.add(bucket);
    bucket.position.set(x, PG.groundY(x, z), z); bucket.rotation.y = yaw; bucket.visible = true;
  }
  function paintFill() {
    if (!surface) return; const c = (PG.data && PG.data.carry) || { milk: 0 }, f = Math.max(0, Math.min(1, c.milk / MK.bucketCapacity));
    surface.visible = f > 0.02; surface.position.y = 0.04 + f * 0.34;
  }
  function hideBucket(delay = 900) { clearTimeout(hideTimer); hideTimer = setTimeout(() => { if (!milking && bucket) bucket.visible = false; }, delay); }

  // ---------- الحلب (ضغط مطوّل) ----------
  let milking = null, timer = 0, target = null, lastSend = 0;     // milking = { id }
  const animalOf = (id) => PG._animals && PG._animals.get(id);
  const hasBucket = () => ((PG.inv && PG.inv.milk_bucket_small) || 0) > 0;
  function setAnim(o, on) {
    if (!o) return; o.milking = on;
    if (on) { if (o.milkAct && PG.fade) PG.fade(o, o.milkAct); }
    else { o.until = 0; if (PG.animate) PG.animate(o, false); }
  }
  async function start(id) {
    if (milking) return;
    if (!hasBucket()) return toast("تحتاج الدلو الصغير: اشتره من المتجر", true);
    milking = { id }; const o = animalOf(id); setAnim(o, true);
    await ensureBucket(); if (milking) { placeBucket(o); paintFill(); }
    tick(); timer = setInterval(tick, REPEAT_MS);
  }
  function tick() { if (!milking) return; lastSend = performance.now(); send({ t: "store.milk", animal: milking.id }); }
  function stop() {
    if (!milking) return; clearInterval(timer); timer = 0; setAnim(animalOf(milking.id), false); milking = null; hideBucket();
  }
  btn.addEventListener("pointerdown", (e) => { e.preventDefault(); try { btn.setPointerCapture(e.pointerId); } catch {} if (target) start(target.id); });
  for (const ev of ["pointerup", "pointercancel", "lostpointercapture"]) btn.addEventListener(ev, stop);
  btn.addEventListener("contextmenu", (e) => e.preventDefault());

  // نتائج الخادم: الخطأ يوقف الحلب ويُعرض؛ ونجاح النهاية (الدلو ممتلئ/الضرع فارغ) يوقفه أيضاً
  const prev = PG.onResult;
  PG.onResult = function (l) {
    if (prev) prev(l);
    if (!milking && performance.now() - lastSend > 2500) return;
    if (!l.ok) { toast(l.message, true); stop(); } else if (l.message && /^(انتهى|الدلو ممتلئ)/.test(l.message)) { toast(l.message); stop(); }
  };

  // ---------- اختيار الحيوان الأقرب وتحديث اللوحة ----------
  function refresh() {
    target = null;
    const open = PG.isOpen && PG.isOpen(), an = PG._animals;
    if (!an || !PG.pos || !PG.data || !PG.data.pickup || open || (PG._placing && PG._placing.on) || PG.data.pickup.held) { panel.style.display = "none"; if (milking) stop(); return; }
    const me = PG.localOf(PG.pos.x, PG.pos.z);
    if (milking) { const o = animalOf(milking.id); if (!o || !o.wrap || Math.hypot(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz) > KEEP || !o.meta.canMilk) stop(); else target = { id: milking.id, o }; }
    if (!target) {
      let best = RANGE; for (const [id, o] of an) { if (!o.wrap || !o.meta.canMilk) continue; const d = Math.hypot(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz); if (d < best) { best = d; target = { id, o }; } }
    }
    if (!target) { panel.style.display = "none"; return; }
    const m = target.o.meta, c = PG.data.carry || { milk: 0, milkType: null }, cap = m.milkCap || 1, frac = Math.max(0, Math.min(1, (m.milk || 0) / cap)), ready = (m.milk || 0) >= (m.milkMin || 0.1);
    line.textContent = `🥛 ${NAME[m.type] || "الحيوان"} — الضرع ${fmt1(m.milk || 0)}/${fmt1(cap)} لتر` + (hasBucket() ? ` · دلوك ${fmt1(c.milk || 0)}/${fmt1(MK.bucketCapacity)}` : "");
    fill.style.width = Math.round(frac * 100) + "%";
    btn.className = milking ? "on" : !hasBucket() || !ready ? "off" : "";
    btn.textContent = milking ? "🥛 جارٍ الحلب… (اتركه للإيقاف)" : !hasBucket() ? "🥛 حلب — يلزم الدلو الصغير" : !ready ? (m.milkRest > 0 ? "الضرع يستريح… انتظر قليلاً" : "لا حليب كافٍ الآن") : "🥛 حلب (اضغط مطوّلاً)";
    panel.style.display = "block";
    if (milking) { placeBucket(target.o); paintFill(); }
  }
  setInterval(() => { try { refresh(); } catch (e) { console.warn("[milk] refresh", e); } }, 200);
  PG.milk = { start, stop, get active() { return milking; }, get target() { return target; }, panel, btn };
})();
