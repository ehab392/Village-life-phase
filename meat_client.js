// المرحلة 5: زر التجهيز بالسكين وزر جمع اللحم
(function () {
  const PG = window.PG_Store; if (!PG) return;
  const make = (bottom, color) => { const b = document.createElement("button"); b.dir = "rtl"; b.style.cssText = `position:fixed;left:50%;transform:translateX(-50%);bottom:calc(${bottom}px + env(safe-area-inset-bottom,0px));z-index:60;padding:7px 14px;border:0;border-radius:18px;background:${color};color:#fff;font:bold 13px sans-serif;display:none;touch-action:none;user-select:none`; document.body.appendChild(b); return b; };
  const cut = make(232, "#8b2f2f"), take = make(274, "#8a5a22");
  let animal = null, drop = null, timer = 0;
  const cancel = () => { clearTimeout(timer); timer = 0; };
  cut.addEventListener("pointerdown", (e) => { e.preventDefault(); if (!animal) return; const id = animal; cut.textContent = "استمر بالضغط…"; timer = setTimeout(() => { timer = 0; PG.conn && PG.conn.send({ t: "store.butcher", animal: id }); }, 1500); });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) cut.addEventListener(ev, cancel);
  take.addEventListener("click", () => drop && PG.conn && PG.conn.send({ t: "store.collectMeat", meat: drop }));
  setInterval(() => {
    animal = drop = null; let label = "";
    if (PG.pos && PG.data && PG.root) {
      const me = PG.localOf(PG.pos.x, PG.pos.z);
      if (PG.inv && PG.inv.butcher_knife > 0 && !PG.data.pickup.held && PG._animals) { let best = 2.6; for (const [id, o] of PG._animals) { if (!o.wrap) continue; const d = Math.hypot(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz); if (d < best) { best = d; animal = id; } } }
      for (const m of PG.data.pickup.meat || []) if (Math.hypot(m.x - me.lx, m.z - me.lz) < 3) { drop = m.id; label = `🥩 اجمع اللحم (${m.qty})`; break; }
    }
    cut.style.display = animal ? "block" : "none"; take.style.display = drop ? "block" : "none";
    if (!timer) cut.textContent = "🔪 تجهيز (ضغط مطوّل)";
    if (drop) take.textContent = label;
  }, 200);
})();
