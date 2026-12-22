/* ===========================================================================
   hand_client.js — «الأداة في اليد» (العميل)
   - تُمسَك الأدوات من الحقيبة (زر «إمساك» في بطاقة العنصر) فتظهر في يد اللاعب، وشارة صغيرة أسفل الشاشة تُفلتها بلمسة.
   - الحالة محفوظة على الخادم (farm.hand) والخادم هو من يشترطها: الحلب وتعبئة/تفريغ الماء والحليب بالدلو الصغير، والتجهيز بالسكين.
   - لا يوجد في المشروع ربط بعظام يد الشخصية، فيُعرض مجسم الأداة بجانب اللاعب عند اليد اليمنى تقريباً (للاعب نفسه فقط).
   =========================================================================== */
(function () {
  "use strict";
  const PG = window.PG_Store; if (!PG) return;
  const A = "store_assets/";
  const HOLD = window.PG_HOLD = {
    axe: { name: "الفأس", icon: "🪓", model: "tools/axe.glb", size: 0.8 },
    milk_bucket_small: { name: "الدلو الصغير", icon: "🪣", model: "tools/bucket.glb", size: 0.36 },
    pistol: { name: "المسدس", icon: "🔫", model: "weapons/Pistol_Prop.glb", size: 0.3 },
    butcher_knife: { name: "سكين التجهيز", icon: "🔪", model: "tools/knife.glb", size: 0.42 },
    shears: { name: "مقص الصوف", icon: "✂️", model: "tools/scissors.glb", size: 0.34 },
  };
  const send = (o) => PG.conn && PG.conn.send(o);
  const hand = () => (PG.data && PG.data.carry && PG.data.carry.hand) || null;
  PG.HOLD = HOLD; PG.hand = hand;
  PG.toast = PG.toast || function (msg, bad) {
    let e = document.getElementById("pgfm-toast");
    if (!e) { e = document.createElement("div"); e.id = "pgfm-toast"; e.style.cssText = "position:fixed;left:50%;top:16%;transform:translateX(-50%);color:#fff;padding:10px 18px;border-radius:8px;z-index:9100;font:15px Tahoma,Arial;direction:rtl;pointer-events:none;max-width:88vw;text-align:center"; document.body.append(e); }
    e.style.background = bad ? "#8e1c1ccc" : "#000b"; e.textContent = msg; e.style.display = "block"; clearTimeout(e._t); e._t = setTimeout(() => (e.style.display = "none"), 2600);
  };

  // ---------- شارة «في يدك» (لمسة واحدة لإفلات الأداة) ----------
  const css = document.createElement("style");
  css.textContent = `#pg-hand{position:fixed;left:50%;transform:translateX(-50%);bottom:calc(44px + env(safe-area-inset-bottom,0px));z-index:60;display:none;direction:rtl;font:bold 13px Tahoma,Arial,sans-serif;color:#fff;background:#14181ccc;border-radius:16px;padding:6px 14px;touch-action:manipulation;user-select:none;-webkit-user-select:none;cursor:pointer}
  #pgfm-toast{top:auto !important;bottom:calc(112px + env(safe-area-inset-bottom,0px)) !important}`;
  document.head.append(css);
  const chip = document.createElement("div"); chip.id = "pg-hand"; chip.setAttribute("role", "button"); document.body.append(chip);
  chip.addEventListener("click", () => send({ t: "store.hold", item: null }));

  // ---------- زر «إمساك» في بطاقة العنصر بالحقيبة ----------
  const prevTip = PG.invTip;
  PG.invTip = function (id, tipEl, closeInv) {
    if (prevTip) prevTip(id, tipEl, closeInv);
    const H = HOLD[id]; if (!H || !tipEl) return;
    const holding = hand() === id, b = document.createElement("button");
    b.className = "pgfm-use"; b.style.background = holding ? "#555" : "#3a7bd5";
    b.textContent = holding ? "✋ إفلات من اليد" : "✋ إمساك في اليد";
    b.addEventListener("click", () => { send({ t: "store.hold", item: holding ? null : id }); if (closeInv) closeInv(); });
    tipEl.append(b);
  };

  // ---------- مجسم الأداة بجانب اللاعب ----------
  const tpls = new Map(); let model = null, modelId = null, dir = { x: 0, z: 1 }, prev = null;
  async function loadModel(id) {
    const T = PG.T; if (!T || !PG._instantiate) return null;
    if (!tpls.has(id)) tpls.set(id, PG._instantiate(A + HOLD[id].model, T).then((r) => r.scene));
    try {
      const scene = (await tpls.get(id)).clone(true), g = new T.Group(); g.add(scene);
      try { if (T.Box3) { const bb = new T.Box3().setFromObject(scene), sz = new T.Vector3(); bb.getSize(sz); const m = Math.max(sz.x, sz.y, sz.z); if (m > 1e-4) g.scale.setScalar(HOLD[id].size / m); } } catch {}
      return g;
    } catch (e) { console.warn("[hand] model failed", id, e); tpls.delete(id); return null; }
  }
  let loading = null;
  function frame() {
    const id = hand() === "axe" ? null : hand(), T = PG.T, root = PG.worldGroup;   // الفأس تُربط بعظمة اليد
    if (!id || !T || !root || !PG.pos || (PG.isOpen && PG.isOpen())) { if (model) model.visible = false; return; }
    if (modelId !== id && loading !== id) {
      loading = id;
      loadModel(id).then((g) => { if (loading === id) { if (model && model.parent) model.parent.remove(model); model = g; modelId = id; loading = null; } });
    }
    if (!model || modelId !== id) { if (model) model.visible = false; return; }
    const p = PG.pos;
    if (prev) { const dx = p.x - prev.x, dz = p.z - prev.z, d = Math.hypot(dx, dz); if (d > 0.02) { dir = { x: dx / d, z: dz / d }; prev = { x: p.x, z: p.z }; } } else prev = { x: p.x, z: p.z };
    if (model.parent !== root) root.add(model);
    model.visible = true;
    model.position.set(p.x + dir.x * 0.38 + dir.z * 0.3, (p.y || 0) + 0.95, p.z + dir.z * 0.38 - dir.x * 0.3);
    model.rotation.y = Math.atan2(dir.x, dir.z);
  }
  setInterval(() => {
    const id = hand(); chip.style.display = id && !(PG.isOpen && PG.isOpen()) ? "block" : "none";
    if (id) chip.textContent = `${HOLD[id].icon} في يدك: ${HOLD[id].name} — المس للإفلات`;
  }, 200);
  (function loop() { requestAnimationFrame(loop); try { frame(); } catch (e) { console.warn("[hand] frame", e); } })();
  PG.heldTool = { chip, get model() { return model; } };
})();
