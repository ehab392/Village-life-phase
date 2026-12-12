/* ===========================================================================
   milk_client.js — جلسة الحلب (العميل). لا أزرار: يبدأ الحلب بالنقر على البقرة/الماعز والدلو الصغير في اليد (tap_client.js)
   ويستمر تلقائياً (طلب كل ~0.45 ث، والخادم يقرّر الكمية والشروط) حتى: امتلاء الدلو أو فراغ الضرع، أو نقر الحيوان ثانية، أو الابتعاد، أو إفلات الدلو.
   يعرض مجسم الدلو الصغير تحت الحيوان مع سطح حليب يرتفع، ويشغّل حركة الحلب الموجودة في مجسمي البقرة والماعز، وسطر حالة غير تفاعلي.
   =========================================================================== */
(function () {
  "use strict";
  const PG = window.PG_Store, L = window.PG_STORE_LAYOUT; if (!PG || !L || !L.animalCfg || !L.animalCfg.milk) return;
  const MK = L.animalCfg.milk, A = "store_assets/", REPEAT_MS = 450, KEEP = 3.8;
  const send = (o) => PG.conn && PG.conn.send(o);
  const toast = (m, bad) => (PG.toast ? PG.toast(m, bad) : 0);
  const fmt1 = (n) => (Math.round(n * 10) / 10).toLocaleString("ar-EG");
  const NAME = { cow: "البقرة", goat_doe: "الماعز" };
  const REAR = { cow: -0.6, goat_doe: -0.27 };                      // موضع الضرع خلف مركز المجسم (قبل الحجم)

  const line = document.createElement("div"); line.id = "pgml";
  line.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(78px + env(safe-area-inset-bottom,0px));z-index:60;display:none;direction:rtl;font:13px Tahoma,Arial,sans-serif;color:#fff;background:#14181ccc;border-radius:14px;padding:6px 14px;pointer-events:none;text-align:center";
  document.body.append(line);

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

  // وضعية اللاعب: اتجاه الحيوان في العالم (إحداثيات المتجر المحلية + دوران المتجر)
  function faceYaw(o) {
    if (!o || !o.wrap || !PG.pos) return null;
    const me = PG.localOf(PG.pos.x, PG.pos.z);
    return Math.atan2(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz) + L.root.yaw;
  }
  const pose = (yaw) => { const av = window.PG_Char && window.PG_Char.self; if (av) av.milkYaw = yaw; };

  // ---------- الجلسة ----------
  let milking = null, timer = 0, lastSend = 0;                    // milking = { id }
  const animalOf = (id) => PG._animals && PG._animals.get(id);
  const handOk = () => PG.hand && PG.hand() === "milk_bucket_small";
  function setAnim(o, on) {
    if (!o) return; o.milking = on;
    if (on) { if (o.milkAct && PG.fade) PG.fade(o, o.milkAct); }
    else { o.until = 0; if (PG.animate) PG.animate(o, false); }
  }
  async function start(id) {
    if (milking) return;
    if (!handOk()) return toast("أمسك الدلو الصغير في يدك أولاً (من الحقيبة: إمساك)", true);
    milking = { id }; const o = animalOf(id); setAnim(o, true);
    await ensureBucket(); if (milking) { placeBucket(o); paintFill(); }
    tick(); timer = setInterval(tick, REPEAT_MS);
  }
  function tick() { if (!milking) return; lastSend = performance.now(); const yaw = faceYaw(animalOf(milking.id)); pose(yaw); send({ t: "store.milk", animal: milking.id, yaw }); }
  function stop() { if (!milking) return; clearInterval(timer); timer = 0; setAnim(animalOf(milking.id), false); milking = null; pose(null); line.style.display = "none"; hideBucket(); }
  const toggle = (id) => (milking && milking.id === id ? stop() : start(id));

  // نتائج الخادم: الخطأ يوقف الحلب ويُعرض؛ ونجاح النهاية (الدلو ممتلئ/الضرع فارغ) يوقفه أيضاً
  const prev = PG.onResult;
  PG.onResult = function (l) {
    if (prev) prev(l);
    if (!milking && performance.now() - lastSend > 2500) return;
    if (!l.ok) { toast(l.message, true); stop(); } else if (l.message && /^(انتهى|الدلو ممتلئ)/.test(l.message)) { toast(l.message); stop(); }
  };

  function refresh() {
    if (!milking) return;
    const o = animalOf(milking.id), open = PG.isOpen && PG.isOpen();
    if (!PG.pos || !PG.data || !o || !o.wrap || open || !handOk() || !o.meta.canMilk) return stop();
    const me = PG.localOf(PG.pos.x, PG.pos.z);
    if (Math.hypot(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz) > KEEP) return stop();
    const m = o.meta, c = PG.data.carry || { milk: 0 };
    line.textContent = `🥛 ${NAME[m.type] || "الحيوان"}: الضرع ${fmt1(m.milk || 0)}/${fmt1(m.milkCap || 0)} · دلوك ${fmt1(c.milk || 0)}/${fmt1(MK.bucketCapacity)} لتر — المس الحيوان للإيقاف`;
    line.style.display = "block"; placeBucket(o); paintFill();
  }
  setInterval(() => { try { refresh(); } catch (e) { console.warn("[milk] refresh", e); } }, 200);
  PG.milk = { start, stop, toggle, get active() { return milking; }, line };
})();
