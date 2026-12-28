/* ===========================================================================
   fuel_client.js — محطة الوقود ووقود المركبات (العميل)
   يعتمد على dealership_client.js (PG_Veh): يضيف المحطة والمضخات (تحميل كسول)، مؤشر الوقود وزر المحرك في واجهة القيادة،
   زر «التزود بالوقود» قرب المضخة، واجهة التعبئة. كل الحسابات والتحقق على الخادم؛ هنا عرض فقط.
   =========================================================================== */
(function () {
  "use strict";
  const F = window.PG_FUEL_CFG, V = window.PG_Veh, S = window.PG_Store;
  if (!F || !V || !S) return;
  const ST = F.station, YAW = ST.root.yaw, YC = Math.round(Math.cos(YAW)), YS = Math.round(Math.sin(YAW));
  const worldOf = (lx, lz) => ({ x: ST.root.x + lx * YC + lz * YS, z: ST.root.z - lx * YS + lz * YC });
  const localOf = (x, z) => { const dx = x - ST.root.x, dz = z - ST.root.z; return { lx: dx * YC - dz * YS, lz: dx * YS + dz * YC }; };
  const fmt = (n) => new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 1 }).format(n);
  const R = F.rules, PUMPS = F.derived.pumps;
  const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

  // ---------- تسوية الأرض والتصادم (نفس صيغة الخادم) ----------
  const PD = (() => { const p = ST.pad, a = worldOf(p.x0, p.z0), b = worldOf(p.x1, p.z1); return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), blend: p.blend, H: ST.groundY }; })();
  const prevHeight = S.height;
  S.height = function (x, z, h) {
    if (prevHeight) h = prevHeight(x, z, h);
    const dx = Math.max(PD.x0 - x, 0, x - PD.x1), dz = Math.max(PD.z0 - z, 0, z - PD.z1), d = Math.hypot(dx, dz);
    if (d >= PD.blend) return h;
    const t = d / PD.blend, k = t * t * (3 - 2 * t);
    return h + (PD.H - h) * (1 - k);
  };
  for (const c of F.derived.colliders) S.colliders.push(c);
  const prevCam = S.camBlocked;
  S.camBlocked = function (x, y, z) {      // الكاميرا لا تخترق سقف المبنى
    if (prevCam && prevCam(x, y, z)) return true;
    const l = localOf(x, z); return l.lx > -6.9 && l.lx < 6.9 && l.lz > -16.1 && l.lz < -6.9 && y - ST.groundY > 3.8;
  };

  /* ---------- المحطة (تحميل كسول) ---------- */
  let state = "idle", root = null, doors = [], beacons = [];
  async function load() {
    const sc = V.getScene(), TH = sc.TH, group = sc.group; if (!TH || !group || state !== "idle") return; state = "loading";
    try {
      const g = await S._instantiate(F.stationModel, TH), st = g.scene;
      let pumpsGroup = null;
      st.traverse((o) => { if (o.name === "Pumps" && !pumpsGroup) pumpsGroup = o; if (o.name === "Door_Front_L") doors.push({ o, a: -1.6, t: 0 }); if (o.name === "Door_Front_R") doors.push({ o, a: 1.6, t: 0 });
        if (o.isMesh && o.parent && o.parent.name === "Ground" && o.material) { o.material = o.material.clone(); o.material.polygonOffset = true; o.material.polygonOffsetFactor = -2; o.material.polygonOffsetUnits = -4; } });
      if (pumpsGroup) pumpsGroup.visible = false;                 // المضخات تأتي من Gas_Pumps.glb (لا نكرّرها)
      root = new TH.Group(); root.add(st);
      try { const gp = await S._instantiate(F.pumpsModel, TH); root.add(gp.scene); } catch (e) { console.warn("[fuel] pumps model failed", e); if (pumpsGroup) pumpsGroup.visible = true; }
      root.position.set(ST.root.x, ST.groundY + 0.07, ST.root.z); root.rotation.y = YAW; group.add(root);
      for (const p of PUMPS) {                                    // مؤشر حالة صغير فوق كل مضخة: أخضر متاحة / أحمر قيد الاستخدام
        const m = new TH.Mesh(new TH.BoxGeometry(0.28, 0.28, 0.28), new TH.MeshBasicMaterial({ color: 0x33dd55 })); m.position.set(p.x, ST.groundY + 2.35, p.z); group.add(m); beacons.push({ id: p.id, m, busy: false });
      }
      std = st; setHQ(window.PG_HQ);
      state = "ready"; paintBeacons();
    } catch (e) { console.warn("[fuel] station load failed", e); state = "failed"; }
  }
  /* نسخة الجودة العالية: نفس أسماء العقد والمواقع؛ المضخات تبقى من Gas_Pumps.glb */
  let hq = null, hqLoading = null, hqWanted = false, std = null;
  async function setHQ(on) {
    hqWanted = !!on;
    if (!std) return;
    if (on && !hq) {
      if (!hqLoading) hqLoading = S._instantiate(F.stationModel.replace("Gas_Station.glb", "Gas_Station_HQ.glb"), V.getScene().TH);
      else return;
      let st;
      try { st = (await hqLoading).scene; } catch (e) { hqLoading = null; console.warn("[fuel] HQ station failed", e); return; }
      st.traverse((o) => {
        if (o.name === "Pumps") o.visible = false;
        if (o.name === "Door_Front_L") doors.push({ o, a: -1.6, t: 0 });
        if (o.name === "Door_Front_R") doors.push({ o, a: 1.6, t: 0 });
        if (o.isMesh && o.parent && o.parent.name === "Ground" && o.material) { o.material = o.material.clone(); o.material.polygonOffset = true; o.material.polygonOffsetFactor = -2; o.material.polygonOffsetUnits = -2; }
      });
      st.visible = false; hq = st; root.add(hq);
    }
    if (hq) { hq.visible = hqWanted; std.visible = !hqWanted; }
  }
  window.PG_FuelHQ = setHQ;

  function paintBeacons() {
    for (const b of beacons) { const busy = (V.pumps.find((p) => p.id === b.id) || {}).busy; if (busy !== b.busy || b.first === undefined) { b.busy = !!busy; b.first = 1; b.m.material.color.setHex ? b.m.material.color.setHex(busy ? 0xee3322 : 0x33dd55) : (b.m.material.color = busy ? 0xee3322 : 0x33dd55); } }
  }
  V.frameHooks.push(function (dt) {
    if (!S.pos) return;
    const d = dist2(S.pos.x, S.pos.z, F.derived.center.x, F.derived.center.z);
    if (state === "idle" && d < 230) load();
    if (state !== "ready") return;
    if (hq) { const near = hqWanted && d < (hq.visible ? 80 : 70); hq.visible = near; std.visible = !near; }
    root.visible = d < 300; for (const b of beacons) b.m.visible = d < 120;
    if (d < 40) { const nearDoor = dist2(S.pos.x, S.pos.z, worldOf(0, -8.1).x, worldOf(0, -8.1).z) < 4.2; for (const dr of doors) { dr.t += ((nearDoor ? 1 : 0) - dr.t) * Math.min(1, 5 * dt); dr.o.rotation.y = dr.a * dr.t; } }
  });
  V.netHooks.push((l) => { if (l.t === "vehnet" && state === "ready") paintBeacons(); });

  /* ---------- مؤشر الوقود + زر المحرك داخل واجهة القيادة ---------- */
  const css = document.createElement("style");
  css.textContent = `
  #pgf-gauge{position:fixed;top:50px;left:calc(50% + 8px);z-index:56;display:none;direction:rtl;width:196px;box-sizing:border-box;background:#000b;border:2px solid #4cd964;border-radius:12px;padding:3px 9px;color:#fff;font:700 12px "Noto Sans Arabic","Segoe UI",Tahoma,sans-serif;pointer-events:none}
  #pgf-gauge .r1{display:flex;align-items:center;gap:6px}#pgf-gauge .ic{font-size:16px}#pgf-gauge .bar{height:7px;background:#fff3;border-radius:5px;overflow:hidden;margin:3px 0}
  #pgf-gauge .bar i{display:block;height:100%;width:50%;background:#4cd964;transition:width .3s}#pgf-gauge .r2{font-size:11px;color:#ddd}
  #pgf-gauge.low{border-color:#ffcc00}#pgf-gauge.low .bar i{background:#ffcc00}#pgf-gauge.crit{border-color:#ff3b30;animation:pgfb 1s infinite}#pgf-gauge.crit .bar i{background:#ff3b30}
  #pgf-gauge .warn{display:none;margin-top:2px;font-size:11px;color:#ffd0cc}#pgf-gauge.crit .warn,#pgf-gauge.low .warn{display:block}
  @keyframes pgfb{50%{background:#5a0000cc}}
  @media (max-width:560px){#pgf-gauge{left:50%;transform:translateX(-50%);top:92px}}
  #pgf-ui{position:fixed;inset:0;z-index:72;display:none;direction:rtl;font-family:"Noto Sans Arabic","Segoe UI",Tahoma,sans-serif;color:#fff;background:#0007}
  #pgf-ui .box{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:min(92vw,420px);max-height:92vh;overflow:auto;background:#17212b;border:1px solid #3d5266;border-radius:18px;padding:14px}
  #pgf-ui h3{margin:0 0 8px;font-size:19px;color:#ffd36a}#pgf-ui .ln{display:flex;justify-content:space-between;padding:4px 0;border-bottom:1px solid #fff1;font-size:15px}
  #pgf-ui .ln b{color:#fff}#pgf-ui .tot b{color:#ffd36a;font-size:18px}#pgf-ui .acts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
  #pgf-ui button{border:0;border-radius:12px;padding:13px 8px;font:700 16px inherit;font-family:inherit;touch-action:manipulation;background:#2c4258;color:#fff}
  #pgf-ui button.sel{background:#e69b24;color:#2a1a00}#pgf-ui button[disabled]{opacity:.4}#pgf-ui .ok{background:#27ae60;grid-column:1/3}#pgf-ui .cancel{background:#555}
  #pgf-ui .msg{min-height:20px;margin-top:6px;color:#ffb3ad;font-size:14px}`;
  document.head.appendChild(css);
  const mk = (tag, id, html, parent) => { const e = document.createElement(tag); if (id) e.id = id; if (html) e.innerHTML = html; (parent || document.body).appendChild(e); return e; };
  const gauge = mk("div", "pgf-gauge", `<div class=r1><span class=ic>⛽</span><span id=pgf-t1></span></div><div class=bar><i id=pgf-bar></i></div><div class=r2 id=pgf-t2></div><div class=warn id=pgf-warn></div>`);
  const $ = (id) => document.getElementById(id);
  const side = document.querySelector("#pgd-drive .side");
  if (side) mk("div", "pgf-EN", "🔑", side).className = "b";
  const enBtn = $("pgf-EN"); if (enBtn) enBtn.onclick = () => V.toggleEngine();
  function gaugeFrame() {
    const drv = !!V.driving; gauge.style.display = drv ? "block" : "none"; if (!drv) return;
    const e = V.eng, r = V.net.get(V.driving), tank = e.tank || (r && r.tank) || 1, fuel = e.fuel, pct = Math.round(fuel / tank * 100);
    $("pgf-t1").textContent = `الوقود: ${fmt(fuel)} / ${fmt(tank)} لتر`; $("pgf-t2").textContent = `المستوى: ${pct}%` + (e.on ? "" : " — المحرك مطفأ");
    $("pgf-bar").style.width = Math.max(0, Math.min(100, pct)) + "%";
    const cls = fuel <= 0.05 ? "crit" : pct <= R.criticalPct ? "crit" : pct <= R.lowPct ? "low" : "";
    gauge.className = cls; gauge.style.borderColor = ""; $("pgf-warn").textContent = fuel <= 0.05 ? "⛔ نفد الوقود! توقف المحرك، اتجه إلى محطة الوقود" : cls === "crit" ? "⚠ الوقود على وشك النفاد!" : "⚠ الوقود منخفض";
    if (enBtn) enBtn.classList.toggle("on", !!e.on);
  }
  setInterval(gaugeFrame, 250);
  V.vehTag = (r) => (r.fuel !== undefined && r.tank ? ` — ⛽ ${Math.round(r.fuel / r.tank * 100)}%` : "");

  /* ---------- زر التزود بالوقود قرب المضخة ---------- */
  const gap = (r, x, z) => { const sp = V.SPEC.get(r.type), s = Math.sin(r.yaw), c = Math.cos(r.yaw), dx = x - r.x, dz = z - r.z, lx = dx * c - dz * s, lz = dx * s + dz * c; return Math.hypot(Math.max(Math.abs(lx) - sp.dims.hw, 0), Math.max(Math.abs(lz) - sp.dims.hl, 0)); };
  V.hudProviders.push(function (pos) {
    if (dist2(pos.x, pos.z, F.derived.center.x, F.derived.center.z) > 40 || ui.style.display === "block") return null;
    let best = null;
    for (const r of V.net.values()) {
      if (r.owner !== V.myId || r.st !== "out" || (r.driver && V.driving !== r.id) || dist2(pos.x, pos.z, r.x, r.z) > R.playerRange) continue;
      for (const p of PUMPS) { const g = gap(r, p.x, p.z); if (g <= R.pumpGap && (!best || g < best.g)) best = { r, p, g }; }
    }
    if (!best) return null;
    const busy = (V.pumps.find((p) => p.id === best.p.id) || {}).busy && !(V.pumps.find((p) => p.id === best.p.id) || {}).mine;
    if (V.driving && Math.abs(V.DR.v) > R.stopSpeed) return { label: "أوقف المركبة للتزود بالوقود", fuel: true, run() {} };
    const eng = V.driving && V.eng.on;
    return { label: busy ? `المضخة ${best.p.id} مشغولة` : eng ? "⛽ التزود بالوقود (أطفئ المحرك أولاً 🔑)" : "⛽ التزود بالوقود (E)", fuel: true, run() { if (!busy) V.send({ t: "veh.fuel.open", pump: best.p.id, vid: best.r.id }); } };
  });

  /* ---------- واجهة التعبئة ---------- */
  const ui = mk("div", "pgf-ui", `<div class=box><h3>⛽ ${F.storeName}</h3><div id=pgf-lines></div><div class=acts id=pgf-acts></div><div class=msg id=pgf-msg></div></div>`);
  let Q = null, amt = "full", pend = false, pt = 0;
  const liters = () => (Q ? (amt === "full" ? Q.space : Math.min(amt, Q.space)) : 0), cost = () => Math.max(1, Math.ceil(liters() * Q.price - 1e-9));
  function render() {
    if (!Q) return; const money = V.money, L = liters(), C = cost(), name = Q.fuelType === "diesel" ? "ديزل" : "بنزين";
    $("pgf-lines").innerHTML = `<div class=ln><span>المركبة</span><b>${Q.name}</b></div><div class=ln><span>الوقود الحالي</span><b>${fmt(Q.fuel)} لتر</b></div><div class=ln><span>سعة الخزان</span><b>${fmt(Q.tank)} لتر</b></div><div class=ln><span>الكمية المطلوبة للامتلاء</span><b>${fmt(Q.space)} لتر</b></div><div class=ln><span>سعر اللتر (${name})</span><b>${fmt(Q.price)} دينار</b></div><div class=ln><span>الكمية المختارة</span><b>${fmt(L)} لتر</b></div><div class="ln tot"><span>التكلفة الإجمالية</span><b>${fmt(C)} دينار</b></div><div class=ln><span>رصيدك الحالي</span><b>${fmt(money)} دينار</b></div>`;
    const btn = (key, label, ok) => `<button data-k="${key}" class="${amt === key ? "sel" : ""}" ${ok && !pend ? "" : "disabled"}>${label}</button>`;
    $("pgf-acts").innerHTML = btn(10, "تعبئة 10 لترات", Q.space >= 10) + btn(20, "تعبئة 20 لتراً", Q.space >= 20) + btn("full", "تعبئة الخزان بالكامل", Q.space >= 0.1) + `<button class=cancel data-k=cancel ${pend ? "disabled" : ""}>إلغاء</button><button class=ok data-k=ok ${pend || C > money || L < 0.1 ? "disabled" : ""}>تأكيد الشراء — ${fmt(C)} دينار</button>`;
    $("pgf-msg").textContent = C > money ? "رصيدك لا يكفي لهذه الكمية" : "";
  }
  function close(notify) { ui.style.display = "none"; if (Q && notify) V.send({ t: "veh.fuel.close" }); Q = null; pend = false; if (!V.driving) V.gameUi(true); }
  $("pgf-acts").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-k]"); if (!b || b.disabled || !Q) return; const k = b.dataset.k;
    if (k === "cancel") return close(true);
    if (k === "ok") { pend = true; render(); clearTimeout(pt); pt = setTimeout(() => { pend = false; render(); }, 6000); return V.send({ t: "veh.fuel.buy", pump: Q.pump, rid: V.rid(), liters: amt === "full" ? "full" : amt }); }
    amt = k === "full" ? "full" : Number(k); render();
  });
  V.netHooks.push((l) => {
    if (l.t !== "vehres") return;
    if (l.op === "fuelopen" && l.ok) { Q = l.quote; amt = Q.space >= 20 ? 20 : "full"; pend = false; ui.style.display = "block"; V.gameUi(false); render(); }
    else if (l.op === "fuelbuy") { close(false); }
  });
  const prevRes = S.onResult; S.onResult = function (l) { if (prevRes) prevRes.apply(S, arguments); if (l && pend && !l.ok) { pend = false; if (l.code === "no_session" || l.code === "far_pump" || l.code === "moving" || l.code === "engine_on" || l.code === "in_use") close(false); else render(); } };
  const prevState = S.onState; S.onState = function (l) { if (prevState) prevState.apply(S, arguments); if (Q && ui.style.display === "block") render(); };
  window.addEventListener("keydown", (e) => { if (ui.style.display === "block" && e.code === "Escape") close(true); });
  V.fuel = { close, render };
})();
