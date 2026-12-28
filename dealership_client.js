/* ===========================================================================
   dealership_client.js — معرض السيارات ونظام المركبات (العميل)
   - يحمّل المعرض ثلاثي الأبعاد عند الاقتراب فقط (تحميل كسول) ويخفي الأجزاء الثقيلة عند البعد
   - الموظف: زر تفاعل قرب الموظف -> نقل اللاعب إلى صالة العرض -> واجهة المرآب (شراء/استلام/إعادة/بيع)
   - المركبات: كل المركبات تأتي من الخادم (ملكية وموقع)، تُرسم بنسخ من مجسم واحد لكل نوع (يُحمَّل عند الحاجة) مع LOD بالمسافة
   - القيادة: فيزياء قوس (دراجة) على العميل، الخادم يتحقق من السرعة والموضع والملكية والسائق الوحيد
   - لا يغيّر أي منظومة قائمة: يلتف فقط على PG_Store (attach / hook / onNet / onState / height / camBlocked) ويضيف PG_Veh.pre/post/cam
   كل شيء اختياري: إن فشل تحميل أي مجسم تبقى اللعبة تعمل.
   =========================================================================== */
(function () {
  "use strict";
  const C = window.PG_DEAL_CFG, S = window.PG_Store;
  if (!C || !S) return;
  const SITE = C.site, YAW = SITE.root.yaw, YC = Math.round(Math.cos(YAW)), YS = Math.round(Math.sin(YAW));
  const V = (window.PG_Veh = { cfg: C, cat: [], net: new Map(), money: 0, garage: false, driving: null, conn: null, pending: false, eng: { on: false, fuel: 0, tank: 0 }, pumps: [], netHooks: [], resHooks: [], hudProviders: [], frameHooks: [], vehTag: null });
  const SPEC = new Map(C.vehicles.map((v) => [v.id, v]));
  const worldOf = (lx, lz) => ({ x: SITE.root.x + lx * YC + lz * YS, z: SITE.root.z - lx * YS + lz * YC });
  const localOf = (x, z) => { const dx = x - SITE.root.x, dz = z - SITE.root.z; return { lx: dx * YC - dz * YS, lz: dx * YS + dz * YC }; };
  const fmt = (n) => new Intl.NumberFormat("ar-EG").format(Math.round(n));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const angDiff = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
  let TH = null, group = null, heightFn = null;
  const gy = (x, z) => (heightFn ? heightFn(x, z) : SITE.groundY);
  const gv = (x, z) => gy(x, z) + (window.PG_Extras && window.PG_Extras.roadLift ? window.PG_Extras.roadLift(x, z) : 0);   // سطح الأسفلت المرسوم: العجلات تلامسه لا الأرض تحته (عرض فقط)
  const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
  const toast = (m) => { try { (window.PG_Store.toast || window.PG_toast || (() => {}))(m); } catch (e) {} };

  // ---------- تسوية الأرض تحت المعرض (نفس صيغة الخادم padHeightFn) ----------
  const PD = (() => { const p = SITE.pad, a = worldOf(p.x0, p.z0), b = worldOf(p.x1, p.z1); return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), blend: p.blend, H: SITE.groundY }; })();
  const prevHeight = S.height;
  S.height = function (x, z, h) {
    if (prevHeight) h = prevHeight(x, z, h);
    const dx = Math.max(PD.x0 - x, 0, x - PD.x1), dz = Math.max(PD.z0 - z, 0, z - PD.z1), d = Math.hypot(dx, dz);
    if (d >= PD.blend) return h;
    const t = d / PD.blend, k = t * t * (3 - 2 * t);
    return h + (PD.H - h) * (1 - k);
  };
  for (const c of C.derived.colliders) S.colliders.push(c);
  const prevCam = S.camBlocked;
  S.camBlocked = function (x, y, z) {      // الكاميرا لا تخترق سقف الصالة
    if (V.inside && V.inside(x, y, z)) return true;
    if (prevCam && prevCam(x, y, z)) return true;
    const l = localOf(x, z), Z = SITE.zone;
    return l.lx > Z.x0 - 0.3 && l.lx < Z.x1 + 0.3 && l.lz > Z.z0 - 0.3 && l.lz < Z.z1 + 0.3 && y - SITE.groundY > 3.3;
  };

  /* ===================== المعرض (تحميل كسول) ===================== */
  let siteRoot = null, siteState = "idle", heavy = [], slideDoors = [];
  const HIDE = new Set(["Collision", "LOD_Variants", "Lights", "Triggers", "Interaction_Points", "NPC_Spawns", "Parking_Positions", "Vehicle_Spawns", "Vehicle_Showcase", "Showroom_Garage"]);
  // أرضية النموذج مصمّمة لأرض مسطحة بامتداد ±70م، أما لعبتك فأرضها متموجة. نقصّ أسطح الأرض إلى المستطيل المسوّى فقط،
  // ونحذف سطح العشب (العشب من تضاريس اللعبة)، ونرفع الجذر 7سم مع إزاحة عمق فلا تغطي التضاريس الأرضيات (داخل المعرض وخارجه).
  const GROUND_NODES = new Set(["Site_Ground", "Site_Markings", "Foundation_Floors", "Garage_Pickup_Area", "Rug_Lounge", "Rug_Reception", "WashPad_1", "WashPad_2"]);
  const OFFSET_MATS = new Set(["paving", "asphalt", "concrete_floor", "concrete", "tile_floor", "wood_floor", "paint_white", "paint_yellow"]);
  function clipGeometry(geo, R) {
    const P = geo.attributes.position.array, N = geo.attributes.normal && geo.attributes.normal.array, U = geo.attributes.uv && geo.attributes.uv.array, I = geo.index && geo.index.array;
    const n = I ? I.length : P.length / 3, V = (k) => { const i = I ? I[k] : k; return [P[3 * i], P[3 * i + 1], P[3 * i + 2], N ? N[3 * i] : 0, N ? N[3 * i + 1] : 1, N ? N[3 * i + 2] : 0, U ? U[2 * i] : 0, U ? U[2 * i + 1] : 0]; };
    const planes = [[0, 1, -R.x0], [0, -1, R.x1], [2, 1, -R.z0], [2, -1, R.z1]], pos = [], nor = [], uv = [];
    for (let t = 0; t + 2 < n; t += 3) {
      let poly = [V(t), V(t + 1), V(t + 2)];
      for (const [a, sg, c] of planes) {
        const nw = [];
        for (let i = 0; i < poly.length; i++) {
          const p = poly[i], q = poly[(i + 1) % poly.length], dp = sg * p[a] + c, dq = sg * q[a] + c;
          if (dp >= 0) nw.push(p);
          if ((dp >= 0) !== (dq >= 0)) { const k = dp / (dp - dq); nw.push(p.map((v, j) => v + (q[j] - v) * k)); }
        }
        poly = nw; if (poly.length < 3) break;
      }
      for (let i = 1; i + 1 < poly.length; i++) for (const v of [poly[0], poly[i], poly[i + 1]]) { pos.push(v[0], v[1], v[2]); nor.push(v[3], v[4], v[5]); uv.push(v[6], v[7]); }
    }
    if (!pos.length) return null;
    const g = new TH.BufferGeometry();
    g.setAttribute("position", new TH.BufferAttribute(new Float32Array(pos), 3)); g.setAttribute("normal", new TH.BufferAttribute(new Float32Array(nor), 3)); if (U) g.setAttribute("uv", new TH.BufferAttribute(new Float32Array(uv), 2));
    return g;
  }
  function fixGround(sc) {
    const p = SITE.pad, R = { x0: p.x0 + 0.15, x1: p.x1 - 0.15, z0: p.z0 + 0.15, z1: p.z1 - 0.15 };
    const underGround = (o) => { for (let a = o.parent; a; a = a.parent) if (GROUND_NODES.has(a.name)) return a.name; return null; };
    sc.traverse((o) => {
      if (!o.isMesh) return; const g = underGround(o), nm = o.material && o.material.name; if (!g) return;
      if (nm === "grass") { o.visible = false; return; }
      if (g === "Site_Ground" || g === "Site_Markings") { try { const ng = clipGeometry(o.geometry, R); if (ng) o.geometry = ng; else o.visible = false; } catch (e) { console.warn("[veh] ground clip failed", e); o.visible = false; } }
      if (OFFSET_MATS.has(nm)) { o.material.polygonOffset = true; o.material.polygonOffsetFactor = -2; o.material.polygonOffsetUnits = -4; }
    });
  }
  async function loadSite() {
    if (siteState !== "idle") return; siteState = "loading";
    try {
      const g = await S._instantiate(C.siteModel, TH), sc = g.scene;
      try { fixGround(sc); } catch (e) { console.warn("[veh] fixGround failed", e); }
      sc.traverse((o) => { if (HIDE.has(o.name)) o.visible = false; if (o.name === "Vehicle_Slots" || o.name === "NPC_Placed") heavy.push(o); });
      sc.traverse((o) => { if (o.name === "Door_EntranceSliding_L") slideDoors.push({ o, x0: o.position.x, dx: -1.45, t: 0 }); if (o.name === "Door_EntranceSliding_R") slideDoors.push({ o, x0: o.position.x, dx: 1.45, t: 0 }); });
      siteRoot = new TH.Group(); siteRoot.add(sc);
      siteRoot.position.set(SITE.root.x, SITE.groundY + 0.07, SITE.root.z); siteRoot.rotation.y = YAW;
      group.add(siteRoot); siteState = "ready";
      /* تفاصيل الجودة العالية طبقة إضافية فوق المبنى الأصلي (بلا تصادم) */
      let hq = null, loading = false;
      window.PG_DealerHQ = async (on) => {
        window.PG_HQ = !!on;
        if (on && !hq && !loading) {
          loading = true;
          try { hq = (await S._instantiate(C.siteModel.replace("Car_Dealership_Integrated.glb", "Dealership_HQ_Overlay.glb"), TH)).scene; siteRoot.add(hq); }
          catch (e) { console.warn("[veh] HQ overlay failed", e); }
          loading = false;
        }
        if (hq) hq.visible = !!window.PG_HQ;
      };
      window.PG_DealerHQ(window.PG_HQ);
      setInterval(() => {
        if (hq && S.pos) hq.visible = !!window.PG_HQ && Math.hypot(S.pos.x - SITE.root.x, S.pos.z - SITE.root.z) < (hq.visible ? 100 : 90);
      }, 500);
    } catch (e) { console.warn("[veh] showroom load failed", e); siteState = "failed"; }
  }
  function siteFrame(dt) {
    if (!S.pos) return;
    const d = dist2(S.pos.x, S.pos.z, SITE.root.x + 14, SITE.root.z);
    if (siteState === "idle" && d < 230) loadSite();
    if (siteState !== "ready") return;
    siteRoot.visible = d < 300;
    const near = d < 75 || V.garage;
    for (const o of heavy) if (o.visible !== near) o.visible = near;
    const l = S.pos ? localOf(S.pos.x, S.pos.z) : { lx: 1e3, lz: 1e3 }, sensor = l.lx > -3.8 && l.lx < 1.8 && l.lz > 7.5 && l.lz < 12.5;
    for (const sd of slideDoors) { sd.t += ((sensor ? 1 : 0) - sd.t) * Math.min(1, 5 * dt); sd.o.position.x = sd.x0 + sd.dx * sd.t; }
  }

  /* ===================== المركبات: مجسمات ونسخ ===================== */
  const tpl = new Map();                           // type -> Promise<Group>
  function template(type) {
    if (!tpl.has(type)) tpl.set(type, S._instantiate(SPEC.get(type).model, TH).then((g) => g.scene).catch((e) => { console.warn("[veh] model failed", type, e); tpl.delete(type); return null; }));
    return tpl.get(type);
  }
  const ents = V.ents = new Map();
  // تصادم اللاعب الماشي مع هياكل المركبات (صندوق يدور مع المركبة)
  V.push = (p, r) => {
    if (V.driving) return;
    for (const e of ents.values()) {
      const at = e.root.position, c = Math.cos(e.root.rotation.y), s = Math.sin(e.root.rotation.y), dx = p.x - at.x, dz = p.z - at.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c, ox = e.sp.dims.hw + r - Math.abs(lx), oz = e.sp.dims.hl + r - Math.abs(lz);
      if (ox <= 0 || oz <= 0) continue;
      const mx = ox < oz ? (lx < 0 ? -ox : ox) : 0, mz = ox < oz ? 0 : (lz < 0 ? -oz : oz);
      p.x += mx * c + mz * s; p.z += -mx * s + mz * c;
    }
  };
  // الباب الخلفي يُفتح ويُغلق بلمسه (للعرض على جهازك)
  const REAR = [["Door_Rear_L", "y", -1.9], ["Door_Rear_R", "y", 1.9], ["Tailgate_Hinge", "x", -1.6], ["Tailgate", null, 0]];
  V.toggleRear = (e) => {
    const hinge = e.root.getObjectByName("Tailgate_Hinge");
    for (const [name, axis, angle] of REAR) {
      const n = e.root.getObjectByName(name); if (!n) continue;
      let ax = axis, a = angle;
      if (!ax) { if (hinge) continue; [ax, a] = e.sp.id === "suv" ? ["y", 1.9] : ["x", -1.6]; }
      n.userData.closed ??= n.rotation[ax];
      n.userData.open = !n.userData.open; n.rotation[ax] = n.userData.closed + (n.userData.open ? a : 0);
    }
  };
  let down;
  addEventListener("pointerdown", (ev) => (down = ev.target.tagName === "CANVAS" ? { x: ev.clientX, y: ev.clientY, id: ev.pointerId } : null), true);
  addEventListener("pointerup", (ev) => {
    const P = window.PG_Store;
    if (!down || down.id !== ev.pointerId || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 12 || V.driving || !P?.camera || !P.pos) return;
    const r = ev.target.getBoundingClientRect(); let hit, best = 90;
    for (const e of ents.values()) {
      const at = e.root.position, yaw = e.root.rotation.y, x = at.x - e.sp.dims.hl * Math.sin(yaw), z = at.z - e.sp.dims.hl * Math.cos(yaw);
      if (Math.hypot(x - P.pos.x, z - P.pos.z) > 3) continue;
      const v = new P.T.Vector3(x, at.y + e.sp.dims.height * 0.4, z).project(P.camera);
      const d = Math.hypot(r.left + (v.x + 1) * r.width / 2 - ev.clientX, r.top + (1 - v.y) * r.height / 2 - ev.clientY);
      if (v.z < 1 && d < best) { best = d; hit = e; }
    }
    if (hit) V.toggleRear(hit);
  }, true);
  V.inside = (x, y, z) => {
    if (V.driving) return false;
    for (const e of ents.values()) {
      const at = e.root.position, c = Math.cos(e.root.rotation.y), s = Math.sin(e.root.rotation.y), dx = x - at.x, dz = z - at.z;
      if (y > at.y - 0.2 && y < at.y + e.sp.dims.height && Math.abs(dx * c - dz * s) < e.sp.dims.hw && Math.abs(dx * s + dz * c) < e.sp.dims.hl) return true;
    }
    return false;
  };
  const mkBox = (sp, color) => { const g = new TH.Mesh(new TH.BoxGeometry(sp.dims.hw * 2, sp.dims.height * 0.7, sp.dims.hl * 2), new TH.MeshLambertMaterial({ color })); g.position.y = sp.dims.height * 0.38; return g; };
  const PROXY = { suv: 0x3a4a3a, pickup: 0x2e4a8a, farm_buggy: 0x2f6b3a, cargo_truck: 0xdddddd };
  function mkLights(sp) {
    const g = new TH.Group(), hw = sp.dims.hw, hl = sp.dims.hl, h = sp.dims.height;
    const mk = (c, x, y, z) => { const m = new TH.Mesh(new TH.SphereGeometry(0.13, 8, 6), new TH.MeshBasicMaterial({ color: c })); m.position.set(x, y, z); g.add(m); };
    for (const s of [-1, 1]) { mk(0xfff4c8, s * hw * 0.62, h * 0.36, hl + 0.02); mk(0xff2a1a, s * hw * 0.78, h * 0.4, -hl - 0.02); }
    const beam = new TH.Mesh(new TH.PlaneGeometry(hw * 2.4, 10), new TH.MeshBasicMaterial({ color: 0xfff0b0, transparent: true, opacity: 0.2, depthWrite: false, side: TH.DoubleSide }));
    beam.rotation.x = -Math.PI / 2; beam.position.set(0, 0.12, hl + 5.2); g.add(beam);
    g.visible = false; return g;
  }
  function ensureEnt(rec) {
    let e = ents.get(rec.id);
    if (e) return e;
    const sp = SPEC.get(rec.type); if (!sp || !TH || !group) return null;
    const root = new TH.Group(); root.rotation.order = "YXZ";
    const proxy = mkBox(sp, PROXY[rec.type] || 0x888888); root.add(proxy);
    e = { id: rec.id, type: rec.type, sp, root, proxy, model: null, loading: false, lights: mkLights(sp), wheels: null, spin: 0, steer: 0, x: rec.x, z: rec.z, yaw: rec.yaw, tx: rec.x, tz: rec.z, tyaw: rec.yaw, lastX: rec.x, lastZ: rec.z, on: false, driver: null };
    root.add(e.lights); root.visible = false; group.add(root); ents.set(rec.id, e); return e;
  }
  function bindWheels(e) {
    const w = e.sp.wheels, f = (n) => { let r = null; e.model.traverse((o) => { if (!r && o.name === n) r = o; }); return r; };
    const set = (k) => { const o = w[k] && f(w[k]); if (o) o.rotation.order = "YXZ"; return o; };
    e.wheels = { spin: [set("FL"), set("FR"), set("RL"), set("RR")].filter(Boolean), steer: [f(w.steerFL), f(w.steerFR)].filter(Boolean) };
    if (w.steerFL) for (const o of e.wheels.steer) o.rotation.order = "YXZ";
  }
  function attachModel(e) {
    if (e.model || e.loading) return; e.loading = true;
    template(e.type).then((t) => { e.loading = false; if (!t || !ents.has(e.id)) return; e.model = t.clone(true); e.model.traverse((o) => { if (o.isMesh) o.frustumCulled = true; }); e.root.add(e.model); bindWheels(e); }).catch(() => { e.loading = false; });
  }
  function wheelPts(sp, x, z, yaw) {
    const s = Math.sin(yaw), c = Math.cos(yaw), L = sp.wheelbase / 2, T = sp.track / 2, p = (ox, oz) => ({ x: x + c * ox + s * oz, z: z - s * ox + c * oz });
    return { fl: p(T, L), fr: p(-T, L), rl: p(T, -L), rr: p(-T, -L) };
  }
  function place(e, dt, me) {
    const sp = e.sp, d = e.driver === "me" ? 0 : dist2(S.pos ? S.pos.x : 0, S.pos ? S.pos.z : 0, e.x, e.z);
    if (e.driver !== "me") {           // لقطات الآخرين: استيفاء ناعم
      const k = Math.min(1, 12 * dt); e.x += (e.tx - e.x) * k; e.z += (e.tz - e.z) * k; e.yaw += angDiff(e.tyaw, e.yaw) * k;
    }
    const vis = d < 260; e.root.visible = vis; if (!vis) return;
    const full = d < 70;
    if (full) attachModel(e);
    const showModel = full && e.model; if (e.model) e.model.visible = !!showModel; e.proxy.visible = !showModel;
    const w = wheelPts(sp, e.x, e.z, e.yaw), hF = (gv(w.fl.x, w.fl.z) + gv(w.fr.x, w.fr.z)) / 2, hR = (gv(w.rl.x, w.rl.z) + gv(w.rr.x, w.rr.z)) / 2, hL = (gv(w.fl.x, w.fl.z) + gv(w.rl.x, w.rl.z)) / 2, hRt = (gv(w.fr.x, w.fr.z) + gv(w.rr.x, w.rr.z)) / 2;
    e.root.position.set(e.x, (hF + hR) / 2, e.z); e.root.rotation.set(-Math.atan2(hF - hR, sp.wheelbase), e.yaw, Math.atan2(hL - hRt, sp.track));
    // دوران العجلات حسب المسافة
    const mv = (e.x - e.lastX) * Math.sin(e.yaw) + (e.z - e.lastZ) * Math.cos(e.yaw); e.lastX = e.x; e.lastZ = e.z;
    if (e.wheels) { e.spin += mv / sp.wheelR; for (const o of e.wheels.spin) o.rotation.x = e.spin; for (const o of e.wheels.steer) o.rotation.y = -e.steer * (sp.drive.maxSteerDeg * Math.PI / 180); }
    e.lights.visible = !!e.on && (full || d < 130);
  }
  function onVehNet(list) {
    if (!TH || !group) { V.pendingList = list; return; }
    const seen = new Set();
    for (const r of list) {
      seen.add(r.id); const e = ensureEnt(r); if (!e) continue;
      if (V.driving === r.id) { e.on = !!r.lights; continue; }
      e.tx = r.x; e.tz = r.z; e.tyaw = r.yaw; e.on = !!r.lights; e.driver = r.driver && r.driver !== (V.myId || "") ? r.driver : null; e.rec = r;
      if (e.st !== r.st || (r.st === "lot" && !e.placed) || (!r.driver && dist2(e.x, e.z, r.x, r.z) > 3)) { e.x = r.x; e.z = r.z; e.yaw = r.yaw; e.lastX = r.x; e.lastZ = r.z; }
      e.st = r.st; e.placed = true; e.owner = r.owner; V.net.set(r.id, r);
    }
    for (const [id, e] of [...ents]) if (!seen.has(id)) { if (e.root.parent) e.root.parent.remove(e.root); ents.delete(id); V.net.delete(id); }
    updateHudSoon();
  }
  function onVSnap(l) {
    for (const [id, x, z, yaw, lights, , fuel, eng] of l) { const rr = V.net.get(id); if (rr && fuel !== undefined) { rr.fuel = fuel; rr.eng = eng; } if (V.driving === id) { if (fuel !== undefined) { V.eng.fuel = fuel; V.eng.on = !!eng; } continue; } const e = ents.get(id); if (!e) continue; const px = e.tx, pz = e.tz; e.tx = x; e.tz = z; e.tyaw = yaw; e.on = !!lights; e.steer = clamp(angDiff(yaw, e.yaw) * -6, -1, 1); const r = V.net.get(id); if (r) { r.x = x; r.z = z; r.yaw = yaw; } }
  }

  /* ===================== واجهة المستخدم ===================== */
  const css = document.createElement("style");
  css.textContent = `
  #pgd-hud{position:fixed;left:50%;bottom:18%;transform:translateX(-50%);z-index:60;display:none;direction:rtl;font-family:"Noto Sans Arabic","Segoe UI",Tahoma,sans-serif}
  #pgd-hud button{display:block;margin:6px auto;background:linear-gradient(#ffcf6a,#e69b24);color:#2a1a00;border:0;border-radius:14px;padding:12px 22px;font:700 17px inherit;font-family:inherit;box-shadow:0 4px 14px #0008;touch-action:manipulation}
  #pgd-ui{position:fixed;inset:0;z-index:70;display:none;direction:rtl;font-family:"Noto Sans Arabic","Segoe UI",Tahoma,sans-serif;color:#fff;pointer-events:none}
  #pgd-ui .top{position:absolute;top:0;left:0;right:0;display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:linear-gradient(#000c,#0000);pointer-events:auto}
  #pgd-ui .top b{font-size:19px} #pgd-ui .money{background:#0008;border:1px solid #ffd36a;border-radius:20px;padding:5px 14px;color:#ffd36a;font-weight:700}
  #pgd-ui .x{background:#c0392b;color:#fff;border:0;border-radius:12px;padding:8px 16px;font:700 16px inherit;font-family:inherit}
  #pgd-ui .panel{position:absolute;bottom:0;left:0;right:0;max-height:62%;overflow:auto;background:linear-gradient(#0000,#101820ee 18%);padding:22px 12px 12px;pointer-events:auto}
  #pgd-ui .row{display:flex;gap:10px;align-items:stretch;max-width:760px;margin:0 auto}
  #pgd-ui .nav{background:#223;color:#fff;border:1px solid #567;border-radius:12px;width:46px;font-size:24px;touch-action:manipulation}
  #pgd-ui .card{flex:1;background:#1a2733;border:1px solid #3d5266;border-radius:16px;padding:10px;display:flex;gap:10px;min-width:0}
  #pgd-ui .card img{width:112px;height:84px;object-fit:contain;background:#0b1118;border-radius:10px;flex:none}
  #pgd-ui .info{min-width:0;flex:1} #pgd-ui h3{margin:0 0 3px;font-size:18px} #pgd-ui .tag{display:inline-block;background:#2c4258;border-radius:8px;padding:1px 8px;font-size:12px;margin-left:6px}
  #pgd-ui p{margin:3px 0;font-size:13px;line-height:1.5;color:#cfd8e0} #pgd-ui .price{font-size:20px;font-weight:800;color:#ffd36a}
  #pgd-ui .acts{display:flex;gap:8px;margin-top:8px;flex-wrap:wrap} #pgd-ui .acts button{border:0;border-radius:12px;padding:10px 18px;font:700 16px inherit;font-family:inherit;touch-action:manipulation}
  #pgd-ui .buy{background:#27ae60;color:#fff}#pgd-ui .claim{background:#2980b9;color:#fff}#pgd-ui .sell{background:#8e5a2b;color:#fff}#pgd-ui .park{background:#555;color:#fff}
  #pgd-ui .acts button[disabled]{opacity:.45} #pgd-ui .own{color:#7fe0a0;font-weight:700} #pgd-ui .dots{text-align:center;margin-top:6px;letter-spacing:6px;color:#789}
  #pgd-ui .conf{position:absolute;inset:0;display:none;background:#000a;align-items:center;justify-content:center;pointer-events:auto}
  #pgd-ui .conf div{background:#1a2733;border:1px solid #ffd36a;border-radius:16px;padding:18px;max-width:320px;text-align:center}
  #pgd-ui .conf button{margin:8px 6px 0;padding:9px 18px;border:0;border-radius:10px;font:700 15px inherit;font-family:inherit}
  #pgd-drive{position:fixed;inset:0;z-index:55;display:none;pointer-events:none;direction:ltr;font-family:"Noto Sans Arabic","Segoe UI",Tahoma,sans-serif}
  #pgd-drive .pad{position:absolute;bottom:22px;display:flex;gap:12px;pointer-events:auto}
  @media (max-width:560px){#pgd-drive .spd{right:auto;left:50%;transform:translateX(-50%);top:50px}}
  #pgd-drive .l{left:18px}#pgd-drive .r{right:18px;flex-direction:column}
  #pgd-drive .b{width:74px;height:74px;border-radius:20px;background:#0009;border:2px solid #fff8;color:#fff;font-size:30px;touch-action:none;user-select:none;display:flex;align-items:center;justify-content:center}
  #pgd-drive .b.on{background:#e69b24;color:#000}
  #pgd-drive .side{position:absolute;left:18px;bottom:112px;display:flex;flex-direction:row;gap:12px;pointer-events:auto}
  #pgd-drive .side .b{width:60px;height:60px;font-size:22px}
  #pgd-drive .spd{position:absolute;top:50px;right:calc(50% + 8px);background:#000a;color:#ffd36a;border-radius:14px;padding:3px 12px;font:800 17px inherit;font-family:inherit;white-space:nowrap}`;
  document.head.appendChild(css);
  const el = (tag, id, html) => { const e = document.createElement(tag); if (id) e.id = id; if (html) e.innerHTML = html; document.body.appendChild(e); return e; };
  const hud = el("div", "pgd-hud", "<button id=pgd-hudbtn></button><button id=pgd-hudbtn2 style=\"display:none\"></button>");
  const ui = el("div", "pgd-ui", `<div class=top><span class=money id=pgd-money></span><b>🚗 ${C.storeName}</b><button class=x id=pgd-close>إغلاق ✕</button></div><div class=panel><div class=row><button class=nav id=pgd-next>›</button><div class=card id=pgd-card></div><button class=nav id=pgd-prev>‹</button></div><div class=dots id=pgd-dots></div></div><div class=conf id=pgd-conf><div><p id=pgd-ctext></p><button id=pgd-cyes style="background:#27ae60;color:#fff">تأكيد</button><button id=pgd-cno style="background:#555;color:#fff">إلغاء</button></div></div>`);
  const drv = el("div", "pgd-drive", `<div class=spd id=pgd-spd>0</div><div class="pad l"><div class=b id=pgd-L>◀</div><div class=b id=pgd-R>▶</div></div><div class="pad r"><div class=b id=pgd-G>▲</div><div class=b id=pgd-B>▼</div></div><div class=side><div class=b id=pgd-LT>💡</div><div class=b id=pgd-EX>🚪</div></div>`);
  if ("ontouchstart" in window) document.body.classList.add("pgd-touch");
  const $ = (id) => document.getElementById(id);
  let sel = 0, hudAct = null, confirmCb = null;
  function gameUi(show) { for (const id of ["joy", "btns"]) { const e = document.getElementById(id); if (e) e.style.visibility = show ? "" : "hidden"; } }
  const send = (o) => { try { if (V.conn) V.conn.send(o); } catch (e) {} };
  const rid = () => "veh-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
  const stateText = (c) => (!c.owned ? "" : c.st === "lot" ? "في موقف المعرض — بانتظار الاستلام" : "مستلمة — خارج المعرض");
  function renderUI() {
    const cat = V.cat; if (!cat.length) return; sel = clamp(sel, 0, cat.length - 1); const c = cat[sel];
    $("pgd-money").textContent = fmt(V.money) + " " + C.currency;
    const acts = [];
    if (!c.owned) acts.push(`<button class=buy data-a=buy ${V.pending || V.money < c.price ? "disabled" : ""}>شراء بـ ${fmt(c.price)}</button>`);
    else { if (c.st === "lot") acts.push(`<button class=claim data-a=claim ${V.pending ? "disabled" : ""}>استلام المركبة</button>`); else acts.push(`<button class=park data-a=park ${V.pending ? "disabled" : ""}>إعادتها للموقف</button>`); acts.push(`<button class=sell data-a=sell ${V.pending ? "disabled" : ""}>بيع بـ ${fmt(c.sell)}</button>`); }
    $("pgd-card").innerHTML = `<img src="${c.thumb}" alt="" onerror="this.style.visibility='hidden'"><div class=info><h3>${c.name}</h3><span class=tag>${c.kind}</span><span class=tag>⚡ ${c.maxKmh} كم/س</span><span class=tag>📦 ${fmt(c.cargoKg)} كغ</span><p>${c.desc}</p><p>الاستخدام: ${c.role}</p><p class=${c.owned ? "own" : ""}>${c.owned ? "✔ تمتلكها — " + stateText(c) : (V.money < c.price ? "رصيدك لا يكفي" : "غير مملوكة")}</p><div class=price>${fmt(c.price)} ${C.currency}</div><div class=acts>${acts.join("")}</div></div>`;
    $("pgd-dots").textContent = cat.map((_, i) => (i === sel ? "●" : "○")).join("");
  }
  function ask(text, cb) { $("pgd-ctext").textContent = text; $("pgd-conf").style.display = "flex"; confirmCb = cb; }
  $("pgd-cno").onclick = () => { $("pgd-conf").style.display = "none"; confirmCb = null; };
  $("pgd-cyes").onclick = () => { $("pgd-conf").style.display = "none"; const f = confirmCb; confirmCb = null; if (f) f(); };
  const act = (a) => {
    const c = V.cat[sel]; if (!c || V.pending) return;
    const go = (msg) => { V.pending = true; renderUI(); send(msg); clearTimeout(V.pt); V.pt = setTimeout(() => { V.pending = false; renderUI(); }, 6000); };
    if (a === "buy") ask(`شراء ${c.name} بـ ${fmt(c.price)} ${C.currency}؟`, () => go({ t: "veh.buy", type: c.id, rid: rid() }));
    else if (a === "claim") go({ t: "veh.claim", vid: c.vid });
    else if (a === "park") go({ t: "veh.park", vid: c.vid });
    else if (a === "sell") ask(`بيع ${c.name} بـ ${fmt(c.sell)} ${C.currency}؟`, () => go({ t: "veh.sell", vid: c.vid, rid: rid() }));
  };
  $("pgd-card").addEventListener("click", (e) => { const b = e.target.closest("button[data-a]"); if (b && !b.disabled) act(b.dataset.a); });
  $("pgd-next").onclick = () => { sel = (sel + 1) % Math.max(1, V.cat.length); renderUI(); };
  $("pgd-prev").onclick = () => { sel = (sel - 1 + V.cat.length) % Math.max(1, V.cat.length); renderUI(); };
  function openUI() { ui.style.display = "block"; document.body.classList.add("pgd-open"); gameUi(false); camAz = 0.7; renderUI(); }
  function closeUI(notify = true) { ui.style.display = "none"; document.body.classList.remove("pgd-open"); if (!V.driving) gameUi(true); $("pgd-conf").style.display = "none"; if (V.garage && notify) send({ t: "veh.close" }); V.garage = false; }
  $("pgd-close").onclick = () => closeUI(true);
  window.addEventListener("keydown", (e) => { if (ui.style.display === "block") { if (e.code === "Escape") closeUI(true); else if (e.code === "ArrowRight") $("pgd-prev").click(); else if (e.code === "ArrowLeft") $("pgd-next").click(); } });

  /* ===================== الأزرار قرب الموظف والمركبة ===================== */
  let hudAlt = null; let hudT = 0; const updateHudSoon = () => { hudT = 0; };
  function hudFrame(dt) {
    hudT -= dt; if (hudT > 0) return; hudT = 0.2;
    let a = null;
    if (S.pos && !V.driving && ui.style.display !== "block") {
      const dc = dist2(S.pos.x, S.pos.z, C.derived.clerk.x, C.derived.clerk.z);
      if (dc < SITE.clerkRange + 0.4) a = { label: "التحدث مع موظف المعرض (E)", run: () => send({ t: "veh.talk" }) };
      else {
        let why = null;
        for (const r of V.net.values()) {
          if (r.owner !== V.myId && r.st === "out" && SPEC.has(r.type) && dist2(S.pos.x, S.pos.z, r.x, r.z) < SPEC.get(r.type).dims.hl + 2.2) {
            if (r.locked) why = "السيارة مقفلة";
            else if (r.rider) why = "المقعد مشغول";
            else a = { label: "الركوب كراكب (E)", run: () => send({ t: "veh.ride", vid: r.id }) };
            if (a) break;
            continue;
          }
          const sp = SPEC.get(r.type); if (!sp || r.st !== "out" || dist2(S.pos.x, S.pos.z, r.x, r.z) >= sp.dims.hl + 2.2) continue;
          if (r.owner === V.myId && !r.driver) { a = { label: "ركوب " + sp.name + " (E)" + (V.vehTag ? V.vehTag(r) : ""), run: () => send({ t: "veh.enter", vid: r.id }) }; why = null; break; }
          why = "المركبة مستخدمة من لاعب آخر";
        }
        if (!a && why) a = { label: why, run: () => {}, info: true };      // تلميح فقط: يشرح لماذا لا يظهر زر الركوب
      }
    }
    let b = null;
    const riding = [...V.net.values()].find((r) => r.rider && r.rider === V.myId);
    V.riding = riding ? riding.id : null;
    if (riding) a = { label: "النزول من السيارة (E)", run: () => send({ t: "veh.unride" }) };
    else if (S.pos && !V.driving) {
      const own = [...V.net.values()].find((r) => r.owner === V.myId && r.st === "out" && dist2(S.pos.x, S.pos.z, r.x, r.z) < 5);
      if (own) b = { label: own.locked ? "فتح قفل السيارة" : "قفل السيارة", run: () => send({ t: "veh.lock", vid: own.id, on: !own.locked }) };
    }      // زر ثانوي من وحدات أخرى (مثل التزود بالوقود) يظهر مع زر الركوب بدل أن يخفيه
    if (S.pos && ui.style.display !== "block") for (const f of V.hudProviders) { try { b = f(S.pos); } catch (e) { b = null; } if (b) break; }
    const main = a || b, alt = a && b ? b : null;
    hudAct = main; hudAlt = alt; hud.style.display = main ? "block" : "none"; if (main) { const hb = $("pgd-hudbtn"); hb.textContent = main.label; hb.style.opacity = main.info ? "0.75" : ""; hb.style.filter = main.info ? "grayscale(.7)" : ""; }
    const b2 = $("pgd-hudbtn2"); b2.style.display = alt ? "block" : "none"; if (alt) b2.textContent = alt.label;
  }
  $("pgd-hudbtn").onclick = () => { if (hudAct) hudAct.run(); };
  $("pgd-hudbtn2").onclick = () => { if (hudAlt) hudAlt.run(); };
  window.addEventListener("keydown", (e) => { if (e.repeat) return; if (e.code === "KeyE") { if (V.driving) { if (hudAct && hudAct.fuel) hudAct.run(); else exitCar(); } else if (hudAct) hudAct.run(); } else if (e.code === "KeyF" && V.driving) exitCar(); else if (e.code === "KeyL" && V.driving) toggleLights(); else if (e.code === "KeyK" && V.driving) toggleEngine(); });

  /* ===================== القيادة ===================== */
  const K = { L: false, R: false, G: false, B: false, hand: false }, keys = new Set();
  const bindBtn = (id, key) => { const b = $(id), on = (v) => (e) => { e.preventDefault(); K[key] = v; b.classList.toggle("on", v); }; b.addEventListener("pointerdown", on(true)); for (const ev of ["pointerup", "pointercancel", "pointerleave"]) b.addEventListener(ev, on(false)); };
  bindBtn("pgd-L", "L"); bindBtn("pgd-R", "R"); bindBtn("pgd-G", "G"); bindBtn("pgd-B", "B");
  const exitCar = () => { if (V.driving && !V.exiting) { V.exiting = true; send({ t: "veh.exit" }); setTimeout(() => (V.exiting = false), 1500); } };
  const toggleEngine = () => send({ t: "veh.engine", on: !V.eng.on });
  const toggleLights = () => { const r = V.net.get(V.driving); if (!r) return; r.lights = !r.lights; const e = ents.get(r.id); if (e) e.on = r.lights; send({ t: "veh.lights", on: r.lights }); };
  $("pgd-EX").onclick = exitCar; $("pgd-LT").onclick = toggleLights;
  window.addEventListener("keydown", (e) => { keys.add(e.code); if (V.driving && (e.code === "Space" || e.code.startsWith("Arrow"))) e.preventDefault(); });
  window.addEventListener("keyup", (e) => keys.delete(e.code));
  window.addEventListener("blur", () => keys.clear());
  const DR = { v: 0, steer: 0, yaw: 0, x: 0, z: 0, e: null, sp: null, bump: 0 };
  function startDrive(vid, seat) {
    const r = V.net.get(vid), e = ents.get(vid); if (!r || !e) return;
    lastSeat = null; DR.first = true; V.driving = vid; DR.e = e; DR.sp = e.sp; DR.v = 0; DR.steer = 0; DR.yaw = seat.yaw; e.driver = "me";
    const s = e.sp.seat, ox = Math.cos(DR.yaw) * s.x + Math.sin(DR.yaw) * s.z, oz = -Math.sin(DR.yaw) * s.x + Math.cos(DR.yaw) * s.z;
    DR.x = seat.x - ox; DR.z = seat.z - oz; e.x = DR.x; e.z = DR.z; e.yaw = DR.yaw; e.lastX = DR.x; e.lastZ = DR.z;
    drv.style.display = "block"; gameUi(false); hud.style.display = "none";
  }
  function stopDrive() {
    if (!V.driving) return; const e = DR.e; if (e) { e.driver = null; e.steer = 0; } V.driving = null; DR.e = null; drv.style.display = "none";
    gameUi(true); drvPlayer = null;
  }
  let drvPlayer = null;
  function leaveDrive() { const had = !!V.driving; stopDrive(); const c = drvPlayerRef(); if (had && c) { c.sitting = false; c.camDist = 4.2; c.pitch = 0; } }
  const obbHit = (x, z, yaw, sp) => {
    const s = Math.sin(yaw), c = Math.cos(yaw), hw = sp.dims.hw * 0.92, hl = sp.dims.hl * 0.95, boxes = S.colliders;
    for (const [ox, oz] of [[hw, hl], [-hw, hl], [hw, -hl], [-hw, -hl], [hw, 0], [-hw, 0], [0, hl], [0, -hl]]) {
      const px = x + c * ox + s * oz, pz = z - s * ox + c * oz;
      for (let i = 0; i < boxes.length; i++) { const b = boxes[i]; if (Math.abs(px - b.x) < b.hw + 0.05 && Math.abs(pz - b.z) < b.hd + 0.05) return true; }
    }
    return false;
  };
  const circles = (sp, x, z, yaw) => [-0.55, 0, 0.55].map((k) => ({ x: x + Math.sin(yaw) * sp.dims.hl * k, z: z + Math.cos(yaw) * sp.dims.hl * k, r: sp.dims.hw * 0.95 }));
  function vehPush(sp, x, z, yaw) {
    let px = 0, pz = 0, hit = false; const mine = circles(sp, x, z, yaw);
    for (const o of ents.values()) {
      if (o === DR.e || !o.root.visible || o.st === undefined) continue; if (dist2(x, z, o.x, o.z) > sp.dims.hl + o.sp.dims.hl + 1) continue;
      for (const a of mine) for (const b of circles(o.sp, o.x, o.z, o.yaw)) { const d = Math.hypot(a.x - b.x, a.z - b.z), m = a.r + b.r; if (d < m && d > 1e-4) { px += (a.x - b.x) / d * (m - d); pz += (a.z - b.z) / d * (m - d); hit = true; } }
    }
    return { px, pz, hit };
  }
  const inputOf = (H) => {
    const th = clamp((K.G || keys.has("ArrowUp") ? 1 : 0) - (K.B || keys.has("ArrowDown") ? 1 : 0) + (H ? H.moveY : 0), -1, 1);
    const st = clamp((K.R || keys.has("ArrowRight") ? 1 : 0) - (K.L || keys.has("ArrowLeft") ? 1 : 0) + (H ? H.moveX : 0), -1, 1);
    return { th, st, hand: keys.has("Space") };
  };
  let probe = null, lastSeat = null, lookT = 0, playerRef = null; const drvPlayerRef = () => playerRef;
  function drivePre(dt, H, c) {
    if (!V.driving || !DR.e) return;
    const sp = DR.sp, d = sp.drive, inp = inputOf(H), ang = d.maxSteerDeg * Math.PI / 180, now = performance.now();
    if (!V.eng.on) inp.th = 0;      // المحرك مطفأ أو الوقود نفد: لا تسارع ولا رجوع؛ المركبة تنزلق وتتوقف بالاحتكاك (والفرامل اليدوية تعمل)
    if (lastSeat && Math.hypot(c.pos.x - lastSeat.x, c.pos.z - lastSeat.z) > 0.8) {      // الخادم صحّح موضعي: نعيد المركبة إلى هناك ونوقفها ولا نكرر الموضع المرفوض
      const o = { x: Math.cos(DR.yaw) * sp.seat.x + Math.sin(DR.yaw) * sp.seat.z, z: -Math.sin(DR.yaw) * sp.seat.x + Math.cos(DR.yaw) * sp.seat.z };
      DR.x = c.pos.x - o.x; DR.z = c.pos.z - o.z; DR.v = 0; lastSeat = null;
    }
    if (H && (Math.abs(H.lookDX) + Math.abs(H.lookDY)) > 0) lookT = now;
    // محاكاة: تسارع/فرملة/رجوع/احتكاك
    if (inp.hand) DR.v -= Math.sign(DR.v) * Math.min(Math.abs(DR.v), d.brake * 1.4 * dt);
    else if (inp.th > 0.05) { if (DR.v < -0.3) DR.v += d.brake * dt; else DR.v += d.accel * (1 - Math.max(0, DR.v) / d.maxSpeed) * inp.th * dt; }
    else if (inp.th < -0.05) { if (DR.v > 0.3) DR.v -= d.brake * -inp.th * dt; else DR.v -= d.accel * 0.7 * (1 - Math.max(0, -DR.v) / d.reverseMax) * -inp.th * dt; }
    else DR.v -= Math.sign(DR.v) * Math.min(Math.abs(DR.v), (d.drag * 1.8 + 0.4) * dt);
    DR.v = clamp(DR.v, -d.reverseMax, d.maxSpeed);
    DR.steer += (inp.st - DR.steer) * Math.min(1, 7 * dt);
    const eff = ang * DR.steer / (1 + d.turnSpeedFalloff * DR.v * DR.v * 0.25);
    DR.yaw -= (DR.v / sp.wheelbase) * Math.tan(eff) * dt;
    const px = DR.x, pz = DR.z;
    DR.x += Math.sin(DR.yaw) * DR.v * dt; DR.z += Math.cos(DR.yaw) * DR.v * dt;
    if (obbHit(DR.x, DR.z, DR.yaw, sp)) { DR.x = px; DR.z = pz; DR.v *= -0.25; }
    const vp = vehPush(sp, DR.x, DR.z, DR.yaw); if (vp.hit) { DR.x += vp.px; DR.z += vp.pz; DR.v *= 0.6; }
    const e = DR.e; e.x = DR.x; e.z = DR.z; e.yaw = DR.yaw; e.steer = DR.steer; e.tx = DR.x; e.tz = DR.z; e.tyaw = DR.yaw;
    // مجسّ الاصطدام مع الأشجار والبيوت: نقطة المصد في اتجاه الحركة تمرّ عبر تصادم اللاعب الموجود
    const dir = DR.v >= -0.2 ? 1 : -1; probe = { x: DR.x + Math.sin(DR.yaw) * sp.dims.hl * dir, z: DR.z + Math.cos(DR.yaw) * sp.dims.hl * dir };
    c.pos.x = probe.x; c.pos.z = probe.z; c.pos.y = gy(probe.x, probe.z); c.vx = c.vz = 0; c.sitting = true; c.camDist = sp.dims.hl * 2.4 + 2.5;
    if (DR.first) { c.pitch = -0.34; DR.first = false; }      // في كاميرا اللعبة الميل السالب = الكاميرا فوق المركبة تنظر للأسفل قليلاً
    if (now - lookT > 2500) c.yaw += angDiff(DR.yaw + Math.PI, c.yaw) * Math.min(1, 3 * dt);      // الكاميرا حرة بالسحب، ويعود اتجاهها فقط خلف المركبة بعد 2.5 ثانية؛ الارتفاع يبقى كما ضبطه اللاعب
    if (H) { H.moveX = 0; H.moveY = 0; H.jump = false; H.sit = false; H.view = false; H.interact = false; }
    drvPlayer = c; $("pgd-spd").textContent = Math.round(Math.abs(DR.v) * 3.6) + " كم/س";
  }
  V.pre = function (dt, H, c) { playerRef = c; V.guard(H); if (V.driving) drivePre(dt, H, c); frame(dt); };
  V.post = function (dt, c) {
    const car = V.riding && ents.get(V.riding);
    if (car) {   // الراكب: مقعد مجاور للسائق
      const st = car.sp.seat, co = Math.cos(car.yaw), si = Math.sin(car.yaw);
      c.pos.x = car.x - co * st.x + si * st.z; c.pos.z = car.z + si * st.x + co * st.z; c.pos.y = gy(c.pos.x, c.pos.z) + 0.05;
      c.state = "sit"; c.faceYaw = car.yaw;
      if (c.avatar && c.avatar.root) { c.avatar.root.position.copy(c.pos); c.avatar.root.rotation.y = car.yaw; }
      return;
    }
    if (!V.driving || !DR.e || !probe) return;
    const dx = c.pos.x - probe.x, dz = c.pos.z - probe.z;
    if (Math.hypot(dx, dz) > 0.001) { DR.x += dx; DR.z += dz; DR.v *= 0.35; }      // اصطدم المجسّ بشجرة/بيت: ندفع المركبة معه
    const sp = DR.sp, e = DR.e; e.x = DR.x; e.z = DR.z;
    const o = { x: Math.cos(DR.yaw) * sp.seat.x + Math.sin(DR.yaw) * sp.seat.z, z: -Math.sin(DR.yaw) * sp.seat.x + Math.cos(DR.yaw) * sp.seat.z };
    c.pos.x = DR.x + o.x; c.pos.z = DR.z + o.z; c.pos.y = gy(c.pos.x, c.pos.z) + 0.05; lastSeat = { x: c.pos.x, z: c.pos.z }; c.state = "sit"; c.faceYaw = DR.yaw; c.sitting = true; c.grounded = true; c.vy = 0;
    if (c.avatar && c.avatar.root) { c.avatar.root.position.copy(c.pos); c.avatar.root.rotation.y = DR.yaw; }
    const r = V.net.get(V.driving); if (r) { r.x = DR.x; r.z = DR.z; r.yaw = DR.yaw; }
  };
  /* كاميرا المرآب: تدور حول المركبة المعروضة */
  let camAz = 0.7, camPos = null, camLook = null, drag = null;
  const dispPos = {}; for (const v of C.vehicles) { const d = C.layout.vehicles[v.layoutKey].display, w = worldOf(d.x, d.z); dispPos[v.id] = { x: w.x, z: w.z, h: v.dims.height }; }
  window.addEventListener("pointerdown", (e) => { if (ui.style.display === "block" && !e.target.closest("#pgd-ui .panel,#pgd-ui .top,#pgd-ui .conf")) drag = { x: e.clientX }; });
  window.addEventListener("pointermove", (e) => { if (drag) { camAz -= (e.clientX - drag.x) * 0.008; drag.x = e.clientX; } });
  window.addEventListener("pointerup", () => (drag = null));
  V.cam = function (cam, c) {
    if (ui.style.display === "block" && V.cat.length) {
      const c0 = V.cat[sel], p = dispPos[c0.id], sp = SPEC.get(c0.id); if (!p) return;
      if (!drag) camAz += 0.0035;
      const R = sp.dims.hl * 1.5 + 2.2, ty = gy(p.x, p.z) + sp.dims.height * 0.42;
      const want = { x: p.x + Math.sin(camAz) * R, y: ty + 0.55 + sp.dims.height * 0.25, z: p.z + Math.cos(camAz) * R };
      if (!camPos) { camPos = { ...want }; camLook = { x: p.x, y: ty, z: p.z }; }
      const k = 0.12; camPos.x += (want.x - camPos.x) * k; camPos.y += (want.y - camPos.y) * k; camPos.z += (want.z - camPos.z) * k; camLook.x += (p.x - camLook.x) * k; camLook.y += (ty - camLook.y) * k; camLook.z += (p.z - camLook.z) * k;
      cam.position.set(camPos.x, camPos.y, camPos.z); cam.lookAt(camLook.x, camLook.y, camLook.z);
    } else camPos = null;
  };
  // أثناء المرآب: لا حركة ولا نظر ولا تفاعل للعبة
  V.guard = function (H) { if (ui.style.display === "block" && H) { H.moveX = 0; H.moveY = 0; H.lookDX = 0; H.lookDY = 0; H.jump = false; H.interact = false; H.sit = false; H.view = false; } };
  function frame(dt) {
    siteFrame(dt); hudFrame(dt); for (const f of V.frameHooks) { try { f(dt); } catch (e) {} }
    for (const e of ents.values()) place(e, dt);
  }

  /* ===================== الشبكة ===================== */
  V.onNet = function (l) {
    if (l.t === "veh") {
      V.cat = l.cat || []; V.garage = !!l.garage; V.pending = false; clearTimeout(V.pt);
      if (l.me) V.myId = l.me;
      if (V.driving && !l.driving) leaveDrive(); if (ui.style.display === "block") renderUI();
    } else if (l.t === "vehnet") { onVehNet(l.list || []); if (l.pumps) V.pumps = l.pumps; if (V.driving) { const r = V.net.get(V.driving); if (r && r.fuel !== undefined) { V.eng.fuel = r.fuel; V.eng.tank = r.tank; } } }
    else if (l.t === "vsnap") onVSnap(l.l || []);
    else if (l.t === "vehres") {
      V.pending = false;
      if (l.op === "talk" && l.ok) { V.garage = true; if (l.teleport && drvPlayerRef()) drvPlayerRef().yaw = l.teleport.yaw + Math.PI; openUI(); }
      else if (l.op === "enter" && l.ok) { V.eng.on = !!l.eng; V.eng.fuel = l.fuel; V.eng.tank = l.tank; startDrive(l.vid, l.seat); }
      else if (l.op === "engine" && l.ok) { V.eng.on = !!l.on; if (l.fuel !== undefined) V.eng.fuel = l.fuel; }
      else if (l.op === "exit") leaveDrive();
      else if (l.op === "claim" && l.ok) closeUI(true);
      if (ui.style.display === "block") renderUI();
    }
    for (const f of V.netHooks) { try { f(l); } catch (e) { console.warn(e); } }
  };
  const prevNet = S.onNet;
  S.onNet = function (l) { if (l && (l.t === "veh" || l.t === "vehnet" || l.t === "vsnap" || l.t === "vehres")) return V.onNet(l); return prevNet && prevNet.apply(S, arguments); };
  const prevState = S.onState;
  S.onState = function (l) { if (prevState) prevState.apply(S, arguments); if (l && Number.isFinite(l.money)) { V.money = l.money; if (ui.style.display === "block") renderUI(); } };
  const prevHook = S.hook;
  S.hook = function (conn) { const fresh = V.conn !== conn; if (prevHook) prevHook.apply(S, arguments); if (fresh) { V.conn = conn; try { conn.send({ t: "veh.sync" }); } catch (e) { V.conn = null; } } };
  const prevAttach = S.attach;
  S.attach = function (g, T, hf) { if (prevAttach) prevAttach.apply(S, arguments); TH = T; group = g; heightFn = hf || S.heightFn; V.T = T; if (V.pendingList) { const l = V.pendingList; V.pendingList = null; onVehNet(l); } };
  V.setMyId = (id) => { V.myId = id; };
  const prevResult = S.onResult; S.onResult = function (l) { if (prevResult) prevResult.apply(S, arguments); if (l && V.pending) { V.pending = false; if (ui.style.display === "block") renderUI(); } };
  V.worldOf = worldOf; V.localOf = localOf; V.send = send; V.SPEC = SPEC; V.toggleEngine = toggleEngine; V.rid = rid; V.fmt = fmt; V.clamp = clamp; V.gy = gy; V.DR = DR; V.exitCar = exitCar; V.gameUi = gameUi;
  V.getScene = () => ({ TH, group }); V.siteRootY = () => (siteRoot ? siteRoot.position.y : null);
})();
