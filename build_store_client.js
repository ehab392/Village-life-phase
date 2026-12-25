/* ===========================================================================
   build_store_client.js — FARM & BUILDING SUPPLY (متجر المعدات ومواد البناء) — العميل
   - يبني المتجر في العالم: المبنى (أبواب مفتوحة) + اللافتة + الكشك + البائع الثابت + مناطق الاستلام + عرض المناشير
   - يعرض بضائع اللاعب (وبضائع غيره للقراءة فقط) بالـInstancing: نسخة واحدة من كل مجسم + LOD بالمسافة
   - المناشير مجسمات حقيقية (شفرة تدور أثناء النشر)
   - واجهة الجهاز بالعربية RTL وفق Store_Screen_Layout.png + شريط الحمل + لوحة المنشار
   - لا يغيّر أي منظومة قائمة: يلتفّ فقط على PG_Store (attach / hook / onNet / onResult / onState / registerItems / height / camBlocked / invTip)
   كل شيء اختياري: إن فشل تحميل أي مجسم تبقى اللعبة تعمل.
   =========================================================================== */
(function () {
  "use strict";
  const C = window.PG_BUILD_CFG, S = window.PG_Store;
  if (!C || !S) return;
  const B = (window.PG_Build = { cfg: C, D: { catalog: [], goods: [], carried: [], carry: { kg: 0, mode: "none", mul: 1, count: 0 }, saws: [], counts: {}, logs: 0 }, net: [], conn: null });
  const SITE = C.site, A = "build_assets/", P = C.products, BYID = new Map(P.map((p) => [p.id, p]));
  const IT = C.derived.items;                     // فهرس المنتج -> المعرّف (نفس ترتيب الخادم)
  const yaw = SITE.root.yaw, YC = Math.round(Math.cos(yaw)), YS = Math.round(Math.sin(yaw));
  const worldOf = (lx, lz) => ({ x: SITE.root.x + lx * YC + lz * YS, z: SITE.root.z - lx * YS + lz * YC });
  const localOf = (x, z) => { const dx = x - SITE.root.x, dz = z - SITE.root.z; return { lx: dx * YC - dz * YS, lz: dx * YS + dz * YC }; };
  B.worldOf = worldOf; B.localOf = localOf;
  let TH = null, root = null, groupRef = null;
  const gy = (x, z) => (S.heightFn ? S.heightFn(x, z) : SITE.groundY);
  const fmt = (n) => new Intl.NumberFormat("ar-EG").format(Math.round(n));
  const tn = (n) => new Intl.NumberFormat("ar-EG", { maximumFractionDigits: 1 }).format(n);

  // ---------- تسوية الأرض تحت المتجر (نفس رياضيات الخادم padHeight) ----------
  const PD = (() => { const p = SITE.pad, a = worldOf(p.x0, p.z0), b = worldOf(p.x1, p.z1); return { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), blend: p.blend, H: SITE.groundY }; })();
  const prevHeight = S.height;
  S.height = function (x, z, h) {
    if (prevHeight) h = prevHeight(x, z, h);
    const dx = Math.max(PD.x0 - x, 0, x - PD.x1), dz = Math.max(PD.z0 - z, 0, z - PD.z1), d = Math.hypot(dx, dz);
    if (d >= PD.blend) return h;
    const t = d / PD.blend, k = t * t * (3 - 2 * t);
    return h + (PD.H - h) * (1 - k);
  };
  // الجدران والكشك والعداد: تصادم بسيط (صناديق) كما يعرفها الخادم
  for (const c of C.derived.colliders) S.colliders.push(c);
  // الكاميرا لا تخترق سقف المتجر
  const prevCam = S.camBlocked;
  S.camBlocked = function (x, y, z) {
    if (prevCam && prevCam(x, y, z)) return true;
    const l = localOf(x, z), W = SITE.building.walls;
    return l.lx > W.x0 - 0.3 && l.lx < W.x1 + 0.3 && l.lz > W.z0 - 0.3 && l.lz < W.z1 + 0.3 && y - SITE.groundY > 6.9 && y - SITE.groundY < 9;
  };

  // ---------- تسجيل العناصر الجديدة في جداول العميل ----------
  const ICON = { lumber: "🪵", cement: "🧱", iron: "⛓️", saws: "🪚" };
  const prevReg = S.registerItems;
  S.registerItems = function (oe, Rt, Uo) {
    if (prevReg) prevReg.apply(S, arguments);
    for (const p of P) if (p.kind !== "inventory" && !oe[p.id]) oe[p.id] = { id: p.id, name: p.name, kind: p.kind === "saw" ? "tool" : "material", base: p.price, stack: p.invStack ?? 1, icon: ICON[p.category] || "📦", desc: p.desc };
  };

  /* ===================== أدوات GLB (نعيد استخدام قارئ store_client: يخزّن الملف ويشارك الخامات) ===================== */
  const tplCache = new Map();
  async function loadScene(url) {
    const [file, node] = url.split("#"), g = await S._instantiate(file, TH);
    if (!node) return g.scene;
    let found = null; g.scene.traverse((o) => { if (!found && o.name === node) found = o; });
    if (!found) throw new Error("node " + node + " in " + file);
    const grp = new TH.Group(); grp.add(found); return grp;
  }
  // قالب مجسم منتج: أجزاء (هندسة + خامة + مصفوفة مطبَّعة: مركز xz عند 0 وأدنى y عند 0)
  function getTemplate(id) {
    if (tplCache.has(id)) return tplCache.get(id);
    const p = BYID.get(id), job = (async () => {
      const scene = await loadScene(p.model), wrap = new TH.Group(); wrap.add(scene);
      if (p.lay) { const b0 = new TH.Box3().setFromObject(wrap), s0 = b0.getSize(new TH.Vector3()); if (s0.y > s0.x && s0.y > s0.z) wrap.rotation.z = Math.PI / 2; }
      wrap.updateMatrixWorld(true);
      let b = new TH.Box3().setFromObject(wrap), sz = b.getSize(new TH.Vector3());
      if (p.len) { wrap.scale.setScalar(p.len / Math.max(sz.x, sz.y, sz.z)); wrap.updateMatrixWorld(true); b = new TH.Box3().setFromObject(wrap); sz = b.getSize(new TH.Vector3()); }
      const c = b.getCenter(new TH.Vector3()); wrap.position.set(-c.x, -b.min.y, -c.z); wrap.updateMatrixWorld(true);
      const parts = []; wrap.traverse((o) => { if (o.isMesh) parts.push({ geo: o.geometry, mat: o.material, m: o.matrixWorld.clone() }); });
      return { parts, size: sz, wrap };
    })();
    tplCache.set(id, job); return job;
  }

  /* ===================== البضائع: InstancedMesh لكل جزء + صندوق LOD بعيد ===================== */
  const LOD0 = 38, LOD1 = 110, CAP = 220;
  const sets = new Map();     // product id -> { parts:[InstancedMesh], ids:[good ids per instance], box:InstancedMesh }
  let goodsDirty = true, lastRefresh = { x: 1e9, z: 1e9, t: 0 };
  let decor = [];
  const mine = () => B.D.goods.map((t) => ({ id: t[0], item: IT[t[1]], x: t[2], z: t[3], yaw: t[4], lv: t[5], own: true }));
  const others = () => { const o = []; for (const pl of B.net) for (const t of pl.goods) o.push({ id: pl.owner + ":" + t[0], item: IT[t[1]], x: t[2], z: t[3], yaw: t[4], lv: t[5], own: false }); return o; };
  async function ensureSet(id) {
    if (sets.has(id)) return sets.get(id);
    const rec = { parts: [], ids: [], box: null, ready: false, th: 0.05 }; sets.set(id, rec);
    try {
      let t = await getTemplate(id); const p = BYID.get(id); rec.th = id === "plank_single" ? t.size.y : 0.05;
      if (/^saw_/.test(id)) { const geo = new TH.BoxGeometry(0.8, 0.6, 0.8); geo.translate(0, 0.3, 0); t = { size: t.size, parts: [{ geo, mat: new TH.MeshLambertMaterial({ color: 0x9a6a38 }), m: new TH.Matrix4() }] }; }
      for (const pt of t.parts) { const im = new TH.InstancedMesh(pt.geo, pt.mat, CAP); im.frustumCulled = false; im.count = 0; im.userData.m = pt.m; root2.add(im); rec.parts.push(im); }
      const bx = (p.lod && p.lod.box) || [t.size.x, t.size.y, t.size.z];
      rec.box = new TH.InstancedMesh(new TH.BoxGeometry(1, 1, 1), new TH.MeshLambertMaterial({ color: new TH.Color((p.lod && p.lod.color) || "#999999") }), CAP); rec.box.frustumCulled = false; rec.box.count = 0; rec.box.userData.size = bx; root2.add(rec.box);
      rec.ready = true; goodsDirty = true;
    } catch (e) { console.warn("[build] model failed", id, e); }
    return rec;
  }
  const _m = () => new TH.Matrix4();
  function refreshGoods() {
    if (!TH || !S.pos) return;
    goodsDirty = false; lastRefresh = { x: S.pos.x, z: S.pos.z, t: performance.now() };
    const all = [...mine(), ...others(), ...decor], by = new Map();
    for (const g of all) { if (!BYID.has(g.item)) continue; const d = Math.hypot(g.x - S.pos.x, g.z - S.pos.z); if (d > LOD1) continue; g._d = d; (by.get(g.item) || by.set(g.item, []).get(g.item)).push(g); }
    for (const id of by.keys()) if (!sets.has(id)) ensureSet(id);
    const R = new TH.Matrix4(), M = new TH.Matrix4(), Q = new TH.Quaternion(), V = new TH.Vector3(), SC = new TH.Vector3(1, 1, 1), AX = new TH.Vector3(0, 1, 0);
    B.pickables = [];
    for (const [id, rec] of sets) {
      if (!rec.ready) continue;
      const list = (by.get(id) || []).sort((a, b) => a._d - b._d); let n0 = 0, n1 = 0; rec.ids = [];
      for (const g of list) {
        const y = (g.y !== undefined ? g.y : gy(g.x, g.z)) + (g.lv || 0) * rec.th;
        if (g._d < LOD0 && n0 < CAP) {
          Q.setFromAxisAngle(AX, g.yaw || 0); M.compose(V.set(g.x, y, g.z), Q, SC);
          for (const im of rec.parts) { R.multiplyMatrices(M, im.userData.m); im.setMatrixAt(n0, R); }
          rec.ids[n0++] = g.own ? g.id : null;
        } else if (n1 < CAP) {
          const bs = rec.box.userData.size; Q.setFromAxisAngle(AX, g.yaw || 0);
          M.compose(V.set(g.x, y + bs[1] / 2, g.z), Q, SC.set(bs[0], bs[1], bs[2])); rec.box.setMatrixAt(n1++, M); SC.set(1, 1, 1);
        }
      }
      for (const im of rec.parts) { im.count = n0; im.instanceMatrix.needsUpdate = true; if (n0) B.pickables.push(im); }
      rec.box.count = n1; rec.box.instanceMatrix.needsUpdate = true;
    }
  }

  /* ===================== المناشير (مجسمات حقيقية، الشفرة تدور أثناء النشر) ===================== */
  const sawObjs = new Map();   // key -> { grp, pivot, axis, view, own }
  async function makeSaw(key, item) {
    const p = BYID.get(item), rec = { grp: new TH.Group(), pivot: null, view: null, own: true, ready: false }; sawObjs.set(key, rec);
    try {
      const sc = await loadScene(p.model), wrap = new TH.Group(); wrap.add(sc); wrap.rotation.y = p.yawOffset || 0; wrap.updateMatrixWorld(true);
      let b = new TH.Box3().setFromObject(wrap), c = b.getCenter(new TH.Vector3()); wrap.position.set(-c.x, -b.min.y, -c.z); wrap.updateMatrixWorld(true);
      let blade = null; sc.traverse((o) => { if (!blade && o.name === p.bladeNode) blade = o; });
      if (blade && blade.parent) {                        // محور دوران حقيقي: مركز الشفرة وأرفع أبعادها
        const bb = new TH.Box3().setFromObject(blade), bs = bb.getSize(new TH.Vector3()), bc = bb.getCenter(new TH.Vector3());
        rec.travel = bs.x <= bs.z ? "z" : "x"; rec.bladeAt = bc.clone(); rec.topY = new TH.Box3().setFromObject(wrap).max.y - bs.y * 0.45;
          const par = blade.parent, piv = new TH.Group(); piv.name = "blade_pivot"; piv.position.copy(par.worldToLocal(bc.clone())); par.add(piv); piv.updateMatrixWorld(true); piv.attach(blade);
        rec.axis = bs.x <= bs.y && bs.x <= bs.z ? new TH.Vector3(1, 0, 0) : bs.y <= bs.z ? new TH.Vector3(0, 1, 0) : new TH.Vector3(0, 0, 1); rec.pivot = piv;
        // المحور بإحداثيات wrap (دوران yawOffset): نحوّله إلى محور محلي للمحور الأب
        if (p.yawOffset) rec.axis.applyAxisAngle(new TH.Vector3(0, 1, 0), -p.yawOffset);
      }
      rec.grp.add(wrap); rec.wrap = wrap; root2.add(rec.grp); rec.ready = true;
    } catch (e) { console.warn("[build] saw model failed", item, e); }
    return rec;
  }
  function syncSaws() {
    if (!TH) return;
    const want = new Map();
    for (const s of B.D.saws) want.set("me:" + s.id, { s, own: true, owner: "me" });
    for (const pl of B.net) for (const s of pl.saws) want.set(pl.owner + ":" + s.id, { s, own: false, owner: pl.name });
    for (const [k, v] of want) {
      let r = sawObjs.get(k); if (!r) r = makeSaw(k, IT[v.s.item]) && sawObjs.get(k);
      r.view = v.s; r.own = v.own; r.owner = v.owner; r.at = performance.now();
      r.grp.position.set(v.s.x, gy(v.s.x, v.s.z), v.s.z); r.grp.rotation.y = v.s.yaw || 0;
    }
    for (const [k, r] of sawObjs) if (!want.has(k)) { root2.remove(r.grp); sawObjs.delete(k); }
  }

  /* ===================== بناء المتجر في العالم ===================== */
  let root2 = null, floor = null, lamps = [];
  const mkTex = (w, h, draw) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new TH.CanvasTexture(c); return t; };
  const gltfTex = (w, h, draw) => { const t = mkTex(w, h, draw); t.flipY = false; return t; };   // خامات GLB: UV من الأعلى
  const board = (w, h, lines, bg) => {
    const tex = mkTex(1024, Math.round(1024 * h / w), (x, W, H) => {
      x.fillStyle = bg || "#143d27"; x.fillRect(0, 0, W, H); x.strokeStyle = "#f2c230"; x.lineWidth = 14; x.strokeRect(10, 10, W - 20, H - 20);
      x.textAlign = "center"; x.textBaseline = "middle"; let y = H / (lines.length + 1);
      for (const l of lines) { x.fillStyle = l.c || "#fff"; x.font = "bold " + l.s + "px Tahoma, Arial"; x.fillText(l.t, W / 2, y, W - 60); y += H / (lines.length + 1); }
    });
    const m = new TH.Mesh(new TH.PlaneGeometry(w, h), new TH.MeshBasicMaterial({ map: tex, side: TH.DoubleSide })); return m;
  };
  const flatBox = (w, h, d, col) => new TH.Mesh(new TH.BoxGeometry(w, h, d), new TH.MeshLambertMaterial({ color: new TH.Color(col) }));

  B.attach = function (group, T) {
    TH = T; groupRef = group;
    root = new T.Group(); root.position.set(SITE.root.x, SITE.groundY - SITE.plinth, SITE.root.z); root.rotation.y = yaw; group.add(root);
    floor = new T.Group(); floor.position.y = SITE.plinth; root.add(floor); B.floor = floor;
    root2 = new T.Group(); group.add(root2);          // بضائع ومناشير بإحداثيات العالم
    B.root = root;
    const L = (lx, lz) => [lx, 0, lz];
    (async () => {
      try {
        const st = await S._instantiate(A + "FarmEquipmentStore.glb", T); root.add(st.scene);
        st.scene.traverse((o) => { if (o.name === "Door_Main_Left") o.rotation.y = -1.45; if (o.name === "Door_Main_Right") o.rotation.y = 1.45; });
        const sg = board(7.5, 2.0, [{ t: SITE.sign.text, s: 118, c: "#fff" }, { t: SITE.sign.sub, s: 72, c: "#f2c230" }]); sg.position.set(0, 5.1, 7.14); root.add(sg);   // لافتة على المبنى نفسه (إحداثيات المبنى)
        B.signObj = sg;
      } catch (e) { console.warn("[build] building failed", e); }
      try {
        const k = await S._instantiate(A + "Village_Store_Kiosk.glb", T);
        k.scene.traverse((o) => { if (o.isMesh && o.material && o.material.name === "Mat_Screen") o.material = new T.MeshBasicMaterial({ map: gltfTex(512, 320, (x, W, H) => { x.fillStyle = "#0e2a1b"; x.fillRect(0, 0, W, H); x.textAlign = "center"; x.fillStyle = "#fff"; x.font = "bold 34px Tahoma"; x.fillText("FARM & BUILDING SUPPLY", W / 2, 90); x.fillStyle = "#8be28b"; x.font = "bold 64px Tahoma"; x.fillText("المس الشاشة", W / 2, 190); x.fillStyle = "#f2c230"; x.font = "40px Tahoma"; x.fillText("للشراء", W / 2, 260); }) }); });
        k.scene.position.set(...L(SITE.kiosk.lx, SITE.kiosk.lz)); k.scene.rotation.y = SITE.kiosk.yaw || 0; floor.add(k.scene);
        B.kioskObj = k.scene; B.kioskWorld = worldOf(SITE.kiosk.lx, SITE.kiosk.lz);
      } catch (e) { console.warn("[build] kiosk failed", e); }
      try {   // البائع: مجسم ثابت للزينة فقط (لا حوار ولا تفاعل ولا حركة)
        const n = await S._instantiate("store_assets/Villager_Male_Shopkeeper.glb", T); n.scene.position.set(...L(SITE.npc.lx, SITE.npc.lz)); n.scene.rotation.y = SITE.npc.yaw || 0; floor.add(n.scene); B.npc = n.scene;
      } catch (e) { console.warn("[build] seller failed", e); }
      try { buildYards(T); buildDisplays(T); buildLights(T); } catch (e) { console.warn("[build] decor failed", e); }
      syncSaws(); goodsDirty = true;
    })();
  };
  const prevAttach = S.attach;
  S.attach = function (group, T) { if (prevAttach) prevAttach.apply(S, arguments); try { B.attach(group, T); } catch (e) { console.warn("[build] attach failed", e); } };
  function buildYards(T) {
    const names = { sacks: ["BULK PICKUP", "استلام الأكياس (أسمنت / حديد)"], bundles: ["LUMBER PICKUP", "استلام حزم الأخشاب"], planks: ["LUMBER PICKUP", "استلام الألواح"], tools: ["EQUIPMENT PICKUP", "استلام المعدات"], heavy: ["HEAVY EQUIPMENT", "استلام المعدات الثقيلة"] };
    for (const [z, r] of Object.entries(C.derived.yardRects)) {
      const w = r.x1 - r.x0, d = r.z1 - r.z0, pad = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshLambertMaterial({ color: new T.Color(z === "heavy" ? "#6c6a64" : "#8a8780"), polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
      pad.rotation.x = -Math.PI / 2; pad.position.set((r.x0 + r.x1) / 2, 0.03, (r.z0 + r.z1) / 2); floor.add(pad);
      const [en, ar] = names[z] || [z, z], bd = board(Math.min(4.2, Math.max(2.4, w)), 0.95, [{ t: en, s: 84 }, { t: ar, s: 52, c: "#f2c230" }]);
      const post = flatBox(0.1, 1.5, 0.1, "#3a2c1c"); post.position.set((r.x0 + r.x1) / 2, 0.75, r.z1 + 0.15); floor.add(post);
      bd.position.set((r.x0 + r.x1) / 2, 1.7, r.z1 + 0.15); floor.add(bd);
    }
  }
  function buildDisplays(T) {
    const F = SITE.plinth;
    // رفوف داخلية قليلة: أكياس وحزم أخشاب (من نفس المجسمات، بلا مجسم إضافي)
    const lw = (lx, lz, item, y, yw) => { const w = worldOf(lx, lz); decor.push({ id: "d" + decor.length, item, x: w.x, z: w.z, yaw: yaw + (yw || 0), lv: 0, y: SITE.groundY + 0.02 + (y || 0), own: false }); };
    const sd = SITE.interiorDisplays;
    for (let i = 0; i < 3; i++) { lw(sd[0].lx - 0.7 + i * 0.7, sd[0].lz - 0.1, "cement_50", 0); lw(sd[0].lx - 0.7 + i * 0.7, sd[0].lz - 0.1, "iron_sack_50", 0.56); }
    lw(sd[1].lx - 0.0, sd[1].lz, "plank_bundle8", 0, 0); lw(sd[1].lx, sd[1].lz, "plank_bundle8", 0.25, 0);
    // منطقة المناشير المعروضة (لا تُباع منها قطعة العرض؛ الشراء من الكشك)
    const sw = SITE.sawDisplay, e = SITE.equipDisplay;
    const plat = flatBox(sw.w, 0.15, sw.d, "#77736b"); plat.position.set(sw.lx, 0.075, sw.lz); floor.add(plat);
    const sb = board(3.4, 0.9, [{ t: sw.label, s: 90 }, { t: sw.labelAr, s: 54, c: "#f2c230" }]); sb.position.set(sw.lx, 1.9, sw.lz - sw.d / 2 + 0.1); floor.add(sb);
    const sp = flatBox(0.1, 1.5, 0.1, "#3a2c1c"); sp.position.set(sw.lx, 0.9, sw.lz - sw.d / 2 + 0.05); floor.add(sp);
    B.displaySaws = (sw.saws || []).map((m) => [m.item, sw.lx + m.dx, sw.lz + 0.2]);
    for (const [id, lx, lz] of B.displaySaws) { const w = worldOf(lx, lz); makeDisplaySaw(id, w.x, SITE.groundY + 0.17, w.z); }
    const tb = flatBox(e.w, 0.1, e.d * 0.6, "#6b4a2b"); tb.position.set(e.lx, 0.9, e.lz); floor.add(tb);
    for (const lg of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const l = flatBox(0.1, 0.85, 0.1, "#4a331d"); l.position.set(e.lx + lg[0] * (e.w / 2 - 0.2), 0.45, e.lz + lg[1] * (e.d * 0.3 - 0.1)); floor.add(l); }
    ["axe", "pickaxe", "shovel"].forEach((id, i) => { const w = worldOf(e.lx - 1.6 + i * 1.6, e.lz); decor.push({ id: "d" + decor.length, item: id, x: w.x, z: w.z, yaw: yaw + 0.3, lv: 0, y: SITE.groundY + 0.02 + 0.95, own: false }); });
    const eb = board(3.0, 0.9, [{ t: e.label, s: 90 }, { t: e.labelAr, s: 54, c: "#f2c230" }]); eb.position.set(e.lx, 2.0, e.lz - e.d / 2 + 0.2); floor.add(eb);
    try { const from = floor.children.length; buildInterior(T, lw); mergeStatic(T, floor, from); } catch (err) { console.warn("[build] interior failed", err); }
    goodsDirty = true;
  }
  // ---------- التصميم الداخلي (إحداثيات المبنى المحلية: +z = الواجهة) ----------
  function buildInterior(T, lw) {
    const add = (w, h, d, col, x, y, z) => { const m = flatBox(w, h, d, col); m.position.set(x, y, z); floor.add(m); return m; };
    const solid = (name, lx, lz, w, d) => { const p = worldOf(lx, lz); window.PG_Store.colliders.push({ name, x: p.x, z: p.z, hw: d / 2, hd: w / 2 }); }; // المبنى مدار 90°
    // أرضية خرسانية ببلاطات بدل السطح الأبيض الساطع
    const cv = document.createElement("canvas"); cv.width = cv.height = 128; const g = cv.getContext("2d");
    g.fillStyle = "#77736c"; g.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 900; i++) { g.fillStyle = i % 2 ? "rgba(255,255,255,.07)" : "rgba(0,0,0,.09)"; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
    g.strokeStyle = "rgba(0,0,0,.25)"; g.lineWidth = 2; g.strokeRect(0, 0, 128, 128);
    const tex = new T.CanvasTexture(cv); tex.wrapS = tex.wrapT = T.RepeatWrapping; tex.repeat.set(9, 6.5);
    const fl = new T.Mesh(new T.PlaneGeometry(17.5, 12.6), new T.MeshLambertMaterial({ map: tex })); fl.rotation.x = -Math.PI / 2; fl.position.y = 0.025; floor.add(fl);
    for (const x of [-1.6, 1.6]) add(0.08, 0.01, 7, "#d8a31f", x, 0.035, 2.8);            // خطّا الممر من الباب
    // رفوف معدنية على الجدار الأيسر مع علب دهان وصناديق وأنابيب
    const paint = ["#b23b32", "#2f6db0", "#3f8a4a", "#d8a31f", "#e6e1d5"];
    [-1.9, 0.9, 3.7].forEach((z, u) => {
      for (const dz of [-1.2, 1.2]) for (const dx of [-0.35, 0.35]) add(0.08, 2.3, 0.08, "#c8641e", -8.35 + dx, 1.15, z + dz);
      [0.35, 1.15, 1.95].forEach((y, lv) => {
        add(0.85, 0.06, 2.5, "#4a4f55", -8.35, y, z);
        for (let i = 0; i < 4; i++) {
          const oz = z - 0.9 + i * 0.6, col = paint[(u + lv + i) % paint.length];
          if ((u + lv) % 3 === 0) { const c = new T.Mesh(new T.CylinderGeometry(0.17, 0.17, 0.34, 10), new T.MeshLambertMaterial({ color: new T.Color(col) })); c.position.set(-8.35, y + 0.2, oz); floor.add(c); }
          else if ((u + lv) % 3 === 1) add(0.55, 0.36, 0.45, i % 2 ? "#9a6a38" : "#b08450", -8.35, y + 0.21, oz);
          else add(0.6, 0.12, 0.45, "#8f969e", -8.35, y + 0.09, oz);
        }
      });
      solid("rack" + u, -8.35, z, 0.9, 2.6);
    });
    // طاولة البيع أمام البائع
    add(3.0, 0.95, 0.7, "#6b4a2b", 7.2, 0.48, 2.6); add(3.2, 0.08, 0.85, "#2f2a25", 7.2, 0.99, 2.6); add(0.45, 0.22, 0.35, "#23262b", 7.9, 1.14, 2.6); solid("counter", 7.2, 2.6, 3.2, 0.85);
    // لوحة أدوات على الجدار الخلفي
    add(3.6, 1.6, 0.08, "#a9845a", 5.6, 1.75, -6.28);
    for (let i = 0; i < 6; i++) { const x = 4.15 + i * 0.58; add(0.07, 0.75, 0.05, "#6b4a2b", x, 1.65, -6.2); add(i % 2 ? 0.34 : 0.22, i % 3 ? 0.12 : 0.24, 0.07, "#555b63", x, 2.05, -6.18); }
    // منصّتا عرض بمنتجات المتجر الحقيقية
    for (const [x, z, item] of [[-3.6, -0.4, "cement_25"], [-3.6, 2.4, "iron_sack_25"]]) {
      add(2.0, 0.16, 1.1, "#8a6236", x, 0.11, z);
      for (let i = 0; i < 3; i++) lw(x - 0.6 + i * 0.6, z, item, 0.19);
      solid("pallet" + z, x, z, 2.0, 1.1);
    }
    // مصابيح معلّقة (مضيئة دون إضافة أنوار تثقل الهاتف)
    for (const x of [-5, 0, 5]) for (const z of [-2.5, 2.5]) {
      add(0.03, 0.7, 0.03, "#222", x, 3.75, z);
      const lamp = new T.Mesh(new T.BoxGeometry(1.1, 0.1, 0.3), new T.MeshBasicMaterial({ color: 0xfff1c4 })); lamp.position.set(x, 3.38, z); floor.add(lamp);
    }
  }
  // دمج القطع الثابتة ذات اللون الواحد في مجسم واحد لكل لون (رسمة واحدة بدل العشرات)
  function mergeStatic(T, group, from) {
    const bins = new Map();
    for (const m of group.children.slice(from)) {
      if (!m.isMesh || m.isInstancedMesh || m.material.map) continue;
      const key = m.material.type + m.material.color.getHexString();
      if (!bins.has(key)) bins.set(key, []); bins.get(key).push(m);
    }
    for (const list of bins.values()) {
      if (list.length < 2) continue;
      const pos = [], nor = [];
      for (const m of list) {
        m.updateMatrix(); const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        g.applyMatrix4(m.matrix);
        for (const v of g.attributes.position.array) pos.push(v);
        for (const v of g.attributes.normal.array) nor.push(v);
        g.dispose();
      }
      const geo = new T.BufferGeometry();
      geo.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); geo.setAttribute("normal", new T.Float32BufferAttribute(nor, 3));
      group.add(new T.Mesh(geo, list[0].material));
      for (const m of list) { group.remove(m); m.geometry.dispose(); }
    }
  }
  async function makeDisplaySaw(item, x, y, z) {
    try { const r = await makeSaw("display:" + item, item); if (r && r.grp) { r.grp.position.set(x, y, z); r.grp.rotation.y = yaw; r.static = true; r.own = false; } } catch (e) { /* العرض اختياري */ }
  }
  function buildLights(T) {   // إضاءتان فقط داخل المتجر، تُطفآن عن بعد
    for (const lx of [-4.5, 4.5]) { const l = new T.PointLight(0xfff0d0, 0.9, 15); l.position.set(lx, 4.4, 0); floor.add(l); lamps.push(l); }
  }

  /* ===================== الشبكة ===================== */
  B.onNet = function (l) {
    if (l.t === "build") {
      const first = !B.loaded; B.loaded = true;
      Object.assign(B.D, l); B.recv = performance.now(); goodsDirty = true; syncSaws();
      window.PG_SPEEDMUL = l.carry && l.carry.mode !== "none" ? l.carry.mul : 1;
      if (U.open) uiRender(); updateHud(); renderSaw();
      if (first) goodsDirty = true;
    } else if (l.t === "buildnet") { B.net = l.list || []; goodsDirty = true; syncSaws(); }
  };
  const prevNet = S.onNet;
  S.onNet = function (l) { if (l && (l.t === "build" || l.t === "buildnet")) return B.onNet(l); return prevNet && prevNet.apply(S, arguments); };
  const prevHook = S.hook;
  S.hook = function (conn) { const fresh = B.conn !== conn; if (prevHook) prevHook.apply(S, arguments); if (fresh) { B.conn = conn; try { conn.send({ t: "build.sync" }); } catch (e) { B.conn = null; } } };
  const prevState = S.onState;
  S.onState = function (l) { if (prevState) prevState.apply(S, arguments); if (U.open) uiRender(); updateHud(); if (sawEl) renderSaw(); };
  let waiting = 0, lastOpAt = 0;
  const prevRes = S.onResult;
  S.onResult = function (l) {
    if (prevRes) prevRes.apply(S, arguments);
    if (waiting > 0 || performance.now() - lastOpAt < 4000) {
      waiting = Math.max(0, waiting - 1);
      if (U.inflight) { U.inflight = false; U.rid = null; if (l.ok) U.cart.clear(); U.status = l.message || ""; U.bad = !l.ok; if (l.code === "dup") { U.bad = false; U.status = "تمت معالجة هذا الطلب سابقاً — راجع مشترياتك"; } if (U.open) uiRender(); }
      else if (U.open) { U.status = l.message || ""; U.bad = !l.ok; uiRender(); }
      toast(l.message || "", !l.ok);
    }
  };
  const send = (m) => { if (!B.conn) return toast("لا يوجد اتصال", true); waiting++; lastOpAt = performance.now(); try { B.conn.send(m); } catch (e) { toast("تعذّر الإرسال", true); } };
  B.send = send;

  /* ===================== أدوات الواجهة ===================== */
  const css = document.createElement("style");
  css.textContent = `
  #pgb{position:fixed;inset:0;z-index:9050;background:rgba(0,0,0,.6);display:none;font-family:Tahoma,Arial,sans-serif;direction:rtl;color:#fff;-webkit-user-select:none;user-select:none}
  #pgb div.win{position:relative;box-sizing:border-box;width:min(1180px,calc(100% - 12px));height:min(720px,calc(100% - 12px));border:9px solid #0b0c0f;border-radius:24px;box-shadow:0 0 0 2px #7d828c,0 0 0 3px #2b2d33,0 14px 40px rgba(0,0,0,.6)}
  #pgb div.win::after{content:"";position:absolute;inset:0;z-index:5;pointer-events:none;border-radius:15px;background:linear-gradient(115deg,rgba(255,255,255,.07) 0%,rgba(255,255,255,.025) 32%,transparent 32.5%);box-shadow:inset 0 0 0 1px rgba(255,255,255,.08)}
  #pgb.on{display:flex}
  #pgb .win{margin:auto;width:min(1180px,100%);height:min(720px,100%);background:#1b1c20;display:grid;grid-template-columns:190px 1fr 280px;grid-template-rows:56px 1fr;border-radius:10px;overflow:hidden}
  #pgb .top{grid-column:1/4;display:flex;align-items:center;gap:12px;padding:0 14px;background:#17181b;border-bottom:1px solid #000}
  #pgb .ttl{font-size:21px;font-weight:700;white-space:nowrap}#pgb .ttl small{display:block;font-size:11px;color:#8ba;font-weight:400}
  #pgb .bal{flex:1;max-width:300px;margin:0 auto;text-align:center;background:#2c2d32;border-radius:8px;padding:7px;color:#f2c230;font-weight:700}
  #pgb .x{background:#c0333a;color:#fff;border:0;border-radius:8px;width:56px;height:40px;font-size:22px;cursor:pointer}
  #pgb .cats{background:#212227;padding:10px;display:flex;flex-direction:column;gap:8px;overflow:auto}
  #pgb .cat{background:#33343a;border:0;border-radius:8px;color:#fff;font:600 14px Tahoma;padding:14px 8px;cursor:pointer;min-height:48px}
  #pgb .cat.on{background:#4caf50}
  #pgb .mid{padding:12px;overflow:auto;background:#222328;display:flex;flex-direction:column;gap:10px}
  #pgb .tabs{display:flex;gap:8px}
  #pgb .tab{flex:1;max-width:150px;background:#33343a;border:0;border-radius:8px;color:#fff;font:700 15px Tahoma;padding:10px;cursor:pointer;min-height:44px}#pgb .tab.on{background:#4caf50}
  #pgb .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:10px}
  #pgb .card{background:#2e2f35;border-radius:9px;padding:10px;display:flex;flex-direction:column;gap:6px}
  #pgb .card img{width:100%;aspect-ratio:1/0.8;object-fit:contain;background:radial-gradient(circle at 50% 35%,#8b8e98,#55575f);border-radius:7px}
  #pgb .nm{font-weight:700;font-size:15px}#pgb .pr{background:#f5c518;color:#222;border-radius:6px;padding:3px 8px;font-weight:700;align-self:flex-start}
  #pgb .meta{font-size:12px;color:#aab;display:flex;justify-content:space-between}#pgb .ds{font-size:12px;color:#c7c9d0;line-height:1.5;min-height:36px}
  #pgb .qty{display:flex;align-items:center;justify-content:center;gap:10px}
  #pgb .qb{width:42px;height:42px;border-radius:8px;border:0;background:#111;color:#fff;font:700 22px Tahoma;cursor:pointer}
  #pgb .add{background:#4caf50;color:#fff;border:0;border-radius:7px;padding:11px;font:700 14px Tahoma;cursor:pointer;min-height:44px}#pgb .add[disabled]{background:#555;cursor:default}
  #pgb .cart{background:#1d1e22;padding:12px;display:flex;flex-direction:column;gap:8px;overflow:auto}
  #pgb .cart h3{margin:0 0 4px;font-size:17px}
  #pgb .ln{background:#2e2f35;border-radius:8px;padding:8px;display:grid;grid-template-columns:42px 1fr;gap:4px 8px;align-items:center}
  #pgb .ln img{width:42px;height:42px;object-fit:contain;background:#44454b;border-radius:6px;grid-row:1/3}
  #pgb .ln .qq{display:flex;align-items:center;gap:8px}
  #pgb .tot{border-top:1px solid #555;padding-top:8px;display:flex;justify-content:space-between;font-size:18px;font-weight:700}#pgb .tot b{color:#f5c518}
  #pgb .ok{background:#4caf50;color:#fff;border:0;border-radius:8px;padding:15px;font:700 17px Tahoma;cursor:pointer;min-height:52px}#pgb .ok[disabled]{background:#555}
  #pgb .st{min-height:20px;font-size:13px;text-align:center;color:#8be28b}#pgb .st.bad{color:#ff8a8a}
  #pgb .empty{color:#99a;text-align:center;padding:24px 4px;font-size:14px}
  #pgb .rcv{background:#2e2f35;border-radius:8px;padding:10px;display:flex;justify-content:space-between;font-size:14px}
  @media (max-height:520px) and (min-width:761px){#pgb .win{width:100%;height:100%;border-radius:0;grid-template-columns:150px 1fr 240px;grid-template-rows:44px 1fr}#pgb .top{padding:0 8px}#pgb .ttl{font-size:16px}#pgb .ttl small{display:none}#pgb .x{height:34px;width:48px;font-size:18px}#pgb .bal{padding:5px;font-size:13px}#pgb .cats{padding:6px;gap:5px}#pgb .cat{font-size:12px;padding:7px 4px;min-height:38px}#pgb .mid{padding:8px;gap:6px}#pgb .tab{min-height:36px;padding:6px;font-size:13px}#pgb .grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:7px}#pgb .card{padding:7px;gap:4px}#pgb .card img{aspect-ratio:1/0.55}#pgb .ds{min-height:0;font-size:11px}#pgb .qb{width:36px;height:36px}#pgb .add{padding:8px;min-height:38px}#pgb .cart{padding:8px}#pgb .ok{padding:11px;min-height:44px}}
  @media (max-width:760px){#pgb .win{grid-template-columns:1fr;grid-template-rows:56px auto 1fr auto;height:100%;border-radius:0}
   #pgb .top{grid-column:1}#pgb .cats{flex-direction:row;overflow-x:auto}#pgb .cat{white-space:nowrap;flex:0 0 auto;padding:10px 12px}
   #pgb .cart{max-height:34vh}#pgb .ttl small{display:none}#pgb .ttl{font-size:13px}#pgb .bal{font-size:12px;white-space:nowrap;padding:6px 4px;max-width:none}#pgb .x{width:44px}#pgb .grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}}
  #pgb-hud{position:fixed;right:10px;bottom:34%;z-index:8900;display:flex;flex-direction:column;gap:8px;direction:rtl;font-family:Tahoma,Arial,sans-serif;max-width:46vw}
  #pgb-hud button{background:#1f5f35;color:#fff;border:2px solid #8be28b;border-radius:10px;padding:12px 14px;font:700 14px Tahoma;min-height:46px;cursor:pointer;box-shadow:0 2px 8px #0008}
  #pgb-hud .info{background:#000b;border-radius:8px;padding:8px 10px;font-size:12px;color:#fff}
  #pgb-saw{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:9060;background:#1b1c20;color:#fff;border-radius:12px;padding:16px;width:min(340px,92vw);direction:rtl;font-family:Tahoma,Arial,sans-serif;display:none;box-shadow:0 8px 30px #000a}
  #pgb-saw button{display:block;width:100%;margin-top:8px;border:0;border-radius:8px;padding:14px;font:700 15px Tahoma;color:#fff;background:#4caf50;min-height:48px;cursor:pointer}#pgb-saw button[disabled]{background:#555}#pgb-saw .c{background:#444}
  #pgb-toast{position:fixed;left:50%;top:16%;transform:translateX(-50%);background:#000c;color:#fff;padding:10px 18px;border-radius:8px;z-index:9200;font:600 15px Tahoma;direction:rtl;display:none;max-width:90vw;text-align:center}#pgb-toast.bad{background:#8a1f26e0}`;
  document.head.appendChild(css);
  const el = (tag, props, ...kids) => { const e = document.createElement(tag); if (props) for (const [k, v] of Object.entries(props)) { if (v == null || v === false) continue; if (k === "on") for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn); else if (k === "className") e.className = v; else if (k === "text") e.textContent = v; else e.setAttribute(k, v); } for (const k of kids.flat()) if (k != null) e.append(k.nodeType ? k : document.createTextNode(k)); return e; };
  function toast(msg, bad) {
    if (!msg) return; let e = document.getElementById("pgb-toast"); if (!e) { e = el("div", { id: "pgb-toast" }); document.body.appendChild(e); }
    e.textContent = msg; e.className = bad ? "bad" : ""; e.style.display = "block"; clearTimeout(e._t); e._t = setTimeout(() => (e.style.display = "none"), 2600);
  }
  B.toast = toast;

  /* ===================== واجهة الجهاز ===================== */
  const U = { el: null, open: false, tab: "buy", cat: C.categories[0].id, cart: new Map(), qty: new Map(), status: "", bad: false, inflight: false, rid: null };
  const cat = (id) => B.D.catalog.find((c) => c.id === id);
  const ZONE_AR = { sacks: "منطقة الأكياس", bundles: "منطقة الأخشاب", planks: "منطقة الألواح", tools: "منطقة المعدات", heavy: "منطقة المعدات الثقيلة" };
  function quote(c, qty) {   // نفس تسعير الخادم: السعر يرتفع قليلاً مع كل وحدة (ضغط السوق)
    let t = 0, a = c.v || 0; for (let i = 0; i < qty; i++) { t += Math.max(1, Math.round(c.base * Math.min(1.6, Math.max(0.6, 1 + a * 0.01)))); a += 1; } return t;
  }
  const cartTotal = () => { let t = 0, kg = 0; for (const [id, q] of U.cart) { const c = cat(id); if (c) { t += quote(c, q); kg += c.weight * q; } } return { t, kg }; };
  function uiBuild() {
    if (U.el) return;
    U.el = el("div", { id: "pgb", dir: "rtl" }); document.body.appendChild(U.el);
    U.el.addEventListener("pointerdown", (e) => e.stopPropagation()); U.el.addEventListener("pointerup", (e) => e.stopPropagation());
    window.addEventListener("keydown", (e) => { if (U.open && e.key === "Escape") B.close(); });
  }
  function uiRender() {
    if (!U.el) return; const D = B.D, sy = SITE;
    const cats = el("div", { className: "cats" }, C.categories.map((c) => el("button", { className: "cat" + (U.cat === c.id && U.tab === "buy" ? " on" : ""), type: "button", on: { click: () => { U.cat = c.id; U.tab = "buy"; uiRender(); } } }, c.icon + " " + c.name)));
    const tabs = el("div", { className: "tabs" },
      el("button", { className: "tab" + (U.tab === "buy" ? " on" : ""), type: "button", on: { click: () => { U.tab = "buy"; uiRender(); } } }, "شراء"),
      el("button", { className: "tab" + (U.tab === "mine" ? " on" : ""), type: "button", on: { click: () => { U.tab = "mine"; uiRender(); } } }, "مشترياتي (" + fmt(D.counts.goods || 0) + ")"));
    const mid = el("div", { className: "mid" }, tabs);
    if (U.tab === "buy") {
      const items = D.catalog.filter((c) => c.cat === U.cat), g = el("div", { className: "grid" });
      if (!items.length) mid.append(el("div", { className: "empty" }, "لا توجد منتجات في هذا القسم"));
      for (const c of items) {
        const q = U.qty.get(c.id) || 1, out = c.stock <= 0;
        g.append(el("div", { className: "card" },
          el("img", { src: A + "thumbs/" + c.thumb + ".webp?v=45", alt: c.name, loading: "lazy" }),
          el("div", { className: "nm" }, c.name), el("div", { className: "pr" }, fmt(quote(c, 1)) + " دينار"),
          el("div", { className: "meta" }, el("span", {}, "الوزن: " + tn(c.weight) + " كجم"), el("span", {}, out ? "نفد المخزون" : "المتوفر: " + fmt(c.stock))),
          el("div", { className: "ds" }, c.desc),
          el("div", { className: "qty" },
            el("button", { className: "qb", type: "button", on: { click: () => { U.qty.set(c.id, Math.max(1, q - 1)); uiRender(); } } }, "−"), el("b", {}, fmt(q)),
            el("button", { className: "qb", type: "button", on: { click: () => { U.qty.set(c.id, Math.min(C.limits.maxLinePerOrder, q + 1)); uiRender(); } } }, "+")),
          el("button", { className: "add", type: "button", disabled: out ? "" : null, on: { click: () => { if (U.inflight) return; U.cart.set(c.id, Math.min(C.limits.maxLinePerOrder, (U.cart.get(c.id) || 0) + q)); U.qty.set(c.id, 1); U.status = ""; uiRender(); } } }, "أضف إلى السلة")));
      }
      mid.append(g);
    } else {
      const byItem = new Map(), byLoc = { yard: 0, ground: 0 };
      for (const t of D.goods) { const id = IT[t[1]]; byItem.set(id, (byItem.get(id) || 0) + 1); }
      mid.append(el("div", { className: "empty" }, "بضائعك الجاهزة موجودة فعلياً في مناطق الاستلام خارج المتجر. اقترب منها واضغط زر «التقاط». لا يستطيع غيرك أخذها."));
      for (const [id, n] of byItem) { const p = BYID.get(id); mid.append(el("div", { className: "rcv" }, el("span", {}, p.name), el("b", {}, "× " + fmt(n)))); }
      if (D.saws.length) mid.append(el("div", { className: "rcv" }, el("span", {}, "مناشير موضوعة في أرضك"), el("b", {}, "× " + fmt(D.saws.length))));
      if (!byItem.size && !D.saws.length) mid.append(el("div", { className: "empty" }, "لا توجد بضائع بعد"));
    }
    const lines = [...U.cart].filter(([id]) => cat(id)).map(([id, q]) => { const c = cat(id);
      return el("div", { className: "ln" }, el("img", { src: A + "thumbs/" + c.thumb + ".webp?v=45", alt: "" }),
        el("div", { className: "nm", style: "font-size:13px" }, c.name),
        el("div", { className: "qq" }, el("button", { className: "qb", type: "button", on: { click: () => { if (U.inflight) return; const n = q - 1; if (n <= 0) U.cart.delete(id); else U.cart.set(id, n); uiRender(); } } }, "−"), el("b", {}, fmt(q)),
          el("button", { className: "qb", type: "button", on: { click: () => { if (U.inflight) return; U.cart.set(id, Math.min(C.limits.maxLinePerOrder, q + 1)); uiRender(); } } }, "+"), el("span", { className: "pr", style: "margin-inline-start:auto" }, fmt(quote(c, q)))));
    }), tt = cartTotal(), money = S.money || 0, short = tt.t > money;
    const cart = el("div", { className: "cart" }, el("h3", {}, "سلة المشتريات"), lines.length ? lines : el("div", { className: "empty" }, "السلة فارغة"),
      el("div", { className: "tot" }, el("span", {}, "الإجمالي"), el("b", {}, fmt(tt.t) + " دينار")),
      el("div", { className: "meta" }, el("span", {}, "الوزن الكلي"), el("span", {}, tn(tt.kg) + " كجم")),
      short ? el("div", { className: "st bad" }, "رصيدك لا يكفي") : null,
      el("button", { className: "ok", type: "button", disabled: !lines.length || U.inflight ? "" : null, on: { click: checkout } }, U.inflight ? "جارٍ التنفيذ…" : "تأكيد الشراء"),
      el("div", { className: "st" + (U.bad ? " bad" : "") }, U.status || ""));
    const top = el("div", { className: "top" }, el("div", { className: "ttl" }, SITE.sign.text, el("small", {}, "متجر المعدات ومواد البناء")), el("div", { className: "bal" }, "الرصيد: " + fmt(money) + " دينار"), el("button", { className: "x", type: "button", "aria-label": "إغلاق", on: { click: () => B.close() } }, "✕"));
    U.el.replaceChildren(el("div", { className: "win" }, top, cats, mid, cart));
  }
  function checkout() {
    if (U.inflight || !U.cart.size) return;
    U.rid = U.rid || (window.crypto && crypto.randomUUID ? crypto.randomUUID() : "r" + Date.now() + Math.random().toString(36).slice(2));
    U.inflight = true; U.status = "جارٍ تنفيذ الطلب…"; U.bad = false; uiRender();
    send({ t: "build.checkout", rid: U.rid, lines: [...U.cart].map(([id, qty]) => ({ id, qty })) });
    clearTimeout(U._to); U._to = setTimeout(() => { if (U.inflight) { U.inflight = false; U.status = "لم يصل رد من الخادم. إن خُصم المبلغ ستجد بضائعك في «مشترياتي»."; U.bad = true; if (U.open) uiRender(); } }, 9000);   // rid يبقى كما هو: إعادة المحاولة آمنة (لا خصم مزدوج)
  }
  B.open = function () { uiBuild(); if (sawEl) sawEl.style.display = "none"; U.open = true; U.status = ""; U.el.classList.add("on"); try { B.conn && B.conn.send({ t: "build.sync" }); } catch (e) { /* */ } uiRender(); };
  B.close = function () { U.open = false; if (U.el) U.el.classList.remove("on"); };
  const prevOpen = S.isOpen; S.isOpen = () => U.open || (prevOpen ? prevOpen() : false);

  /* ===================== شريط الحمل والتفاعل (HUD) + لوحة المنشار ===================== */
  let hud = null, sawEl = null, selSaw = null;
  const dist2 = (x, z) => (S.pos ? Math.hypot(S.pos.x - x, S.pos.z - z) : 1e9);
  function facing() { const c = S.camera; if (!c || !TH) return { x: 0, z: 1 }; const v = new TH.Vector3(); c.getWorldDirection(v); const l = Math.hypot(v.x, v.z) || 1; return { x: v.x / l, z: v.z / l }; }
  function dropAll() {
    const f = facing(), carried = B.D.carried; if (!carried.length) return;
    carried.forEach((c, i) => { const side = (i - (carried.length - 1) / 2) * 0.55; send({ t: "build.drop", id: c.id, x: +(S.pos.x + f.x * 1.9 - f.z * side).toFixed(2), z: +(S.pos.z + f.z * 1.9 + f.x * side).toFixed(2), yaw: +Math.atan2(f.x, f.z).toFixed(3) }); });
  }
  // «وضع»: الألواح تُرصّ فوق بعضها، والآلة تُنصب جاهزة للعمل
  function placeAll() {
    const carried = B.D.carried; if (!carried.length) return;
    if (!carried.every((c) => /plank/.test(String(IT[c.item] ?? c.item)))) return dropAll();
    const f = facing(), x = +(S.pos.x + f.x * 1.6).toFixed(2), z = +(S.pos.z + f.z * 1.6).toFixed(2), yaw = +Math.atan2(f.x, f.z).toFixed(3);
    for (const c of carried) send({ t: "build.drop", id: c.id, x, z, yaw });
  }
  // «إفلات»: الآلة تسقط كصندوق، والألواح تتبعثر أمامك
  function letGo() {
    const f = facing();
    B.D.carried.forEach((c, i) => {
      const kind = String(IT[c.item] ?? c.item), side = (i % 4 - 1.5) * 0.4, far = 1.6 + Math.floor(i / 4) * 0.5;
      send({ t: "build.drop", id: c.id, box: /saw/.test(kind), x: +(S.pos.x + f.x * far - f.z * side).toFixed(2), z: +(S.pos.z + f.z * far + f.x * side).toFixed(2), yaw: +(Math.atan2(f.x, f.z) + (i % 3 - 1) * 0.35).toFixed(3) });
    });
  }
  function updateHud() {
    if (!hud) { hud = el("div", { id: "pgb-hud" }); document.body.appendChild(hud); }
    const D = B.D, items = [];      // [مفتاح ثابت، نص، دالة]
    if (S.pos && B.loaded && !U.open) {
      const kw = B.kioskWorld;
      for (const id in (!D.carried.length && window.PG_Store?.inv) || {}) if (id !== "axe" && BYID.has(id) && window.PG_Store.inv[id] > 0) items.push(["out_" + id, "📦 أخرج " + (BYID.get(id).name || id), () => send({ t: "build.takeOut", item: id, qty: 1 })]);
      const kinds = D.carried.map((c) => String(IT[c.item] ?? c.item));
      const planks = kinds.filter((k) => /plank_single/.test(k)).length;
      window.PG_BuildCarry = planks ? "planks" + planks : kinds.some((k) => /saw|plank/.test(k));
      // الزرّان الموجودان («وضع» و«إفلات ما في يدي») يتوليان البضاعة المحمولة
      window.PG_BuildHands = D.carried.length ? { place: placeAll, drop: letGo } : null;
      if (D.carried.length) {
        items.push(["info", "تحمل: " + fmt(D.carry.count) + " · " + tn(D.carry.kg) + " كجم" + (D.carry.mode === "drag" ? " (سحب — بطيء)" : ""), null]);

      }
      let best = null, bd = C.carry.pickRange;
      for (const t of D.goods) { const d = dist2(t[2], t[3]); if (d <= bd) { bd = d; best = t; } }
      if (best && !/plank|saw/.test(IT[best[1]])) { const p = BYID.get(IT[best[1]]), id = best[0]; items.push(["pick" + id, "✋ التقط: " + p.name, () => send({ t: "build.pickup", id })]); }
    }
    const sig = items.map((i) => i[0] + i[1]).join("|");
    if (sig === hud._sig) return;          // لا نعيد بناء الأزرار إلا عند تغيّر المحتوى (حتى لا تضيع النقرة)
    hud._sig = sig;
    hud.replaceChildren(...items.map(([k, t, fn]) => (fn ? el("button", { type: "button", on: { click: fn } }, t) : el("div", { className: "info" }, t))));
    hud.style.display = items.length ? "flex" : "none";
  }
  function openSaw(id) {
    selSaw = id; if (!sawEl) { sawEl = el("div", { id: "pgb-saw" }); document.body.appendChild(sawEl); sawEl.addEventListener("pointerdown", (e) => e.stopPropagation()); sawEl.addEventListener("pointerup", (e) => e.stopPropagation()); }
    renderSaw(); sawEl.style.display = "block";
  }
  function sawStatus(s) {
    const cf = C.saws[IT[s.item]], eta = s.run ? Math.max(0, s.eta - Math.round((performance.now() - (B.recv || 0)) / 1000)) : 0;
    return ["الحالة: " + (s.run ? "تعمل — الجذع القادم خلال " + fmt(eta) + " ث" : "متوقفة"), "الجذوع في الطابور: " + fmt(s.queue) + " / " + fmt(s.cap), "جذوع معك: " + fmt(B.D.logs + (window.PG_Store?.logs?.length ?? 0)),
      "السرعة: جذع كل " + fmt(cf.secPerLog) + " ث ← " + fmt(cf.planksPerLog) + " ألواح", "ألواح تنتظر مكاناً: " + fmt(s.out) + " · أنتج: " + fmt(s.made)].join("\n");
  }
  function renderSaw(tickOnly) {
    if (!sawEl || !selSaw) return; const s = B.D.saws.find((x) => x.id === selSaw);
    if (!s) { sawEl.style.display = "none"; selSaw = null; return; }
    if (tickOnly && sawEl._st) { sawEl._st.textContent = sawStatus(s); return; }
    const p = BYID.get(IT[s.item]); sawEl._st = el("div", { style: "font-size:14px;line-height:1.9;white-space:pre-line" }, sawStatus(s));
    sawEl.replaceChildren(el("h3", { style: "margin:0 0 8px" }, "🪚 " + p.name), sawEl._st,
      el("button", { type: "button", disabled: B.D.logs + (window.PG_Store?.logs?.length ?? 0) < 1 || s.queue >= s.cap ? "" : null, on: { click: () => send({ t: "build.sawFeed", saw: s.id }) } }, "ضع جذعاً في المنشار"),
      el("button", { type: "button", disabled: s.queue > 0 || B.D.carried.length ? "" : null, on: { click: () => { send({ t: "build.sawPick", saw: s.id }); sawEl.style.display = "none"; } } }, "التقاط المنشار لنقله"),
      el("button", { type: "button", className: "c", on: { click: () => { sawEl.style.display = "none"; selSaw = null; } } }, "إغلاق"),
      el("div", { style: "font-size:11px;color:#9ab;margin-top:6px" }, "الألواح الناتجة تظهر أمام المنشار. الجذوع تُحصل بقطع الأشجار بالفأس."));
  }

  /* ===================== اللمس: الكشك / بضائع / منشار ===================== */
  let tapStart = null;
  const isUi = (e) => !!(e && e.closest && e.closest("button, a, input, select, textarea, label, #pgb, #pgb-hud, #pgb-saw, #pgst, [role=button]"));
  const canvas = () => B.canvas || (B.canvas = [...document.querySelectorAll("canvas")].sort((a, b) => b.width * b.height - a.width * a.height)[0]);
  function tap(cx, cy, held) {
    if (U.open || !TH || !S.camera || !B.conn) return;
    const cv = canvas(); if (!cv) return; const r = cv.getBoundingClientRect();
    const ray = new TH.Raycaster(); ray.setFromCamera({ x: ((cx - r.left) / r.width) * 2 - 1, y: -((cy - r.top) / r.height) * 2 + 1 }, S.camera);
    if (B.kioskObj && !held) { B.kioskObj.updateMatrixWorld && B.kioskObj.updateMatrixWorld(true); if (ray.intersectObject(B.kioskObj, true).length) { const k = B.kioskWorld; return dist2(k.x, k.z) > 4.5 ? toast("اقترب من الجهاز لتستخدمه", true) : B.open(); } }
    for (const [k, so] of sawObjs) if (so.ready && !so.static) {
      so.grp.updateMatrixWorld(true); if (!ray.intersectObject(so.grp, true).length) continue;
      if (!so.own) return toast("هذا منشار يخص " + (so.owner || "لاعب آخر"), true);
      const v = so.view; if (dist2(v.x, v.z) > C.saws.feedRange + 1) return toast("اقترب من المنشار", true);
      if (held) return v.queue > 0 ? toast("انتظر حتى ينتهي القص", true) : send({ t: "build.sawPick", saw: v.id });
      if (B.D.logs + (S.logs?.length ?? 0) < 1) return toast("احمل جذعاً ثم المس المنشار — واضغط مطولاً لحمله");
      return send({ t: "build.sawFeed", saw: v.id });
    }
    const hit = (B.pickables && B.pickables.length) ? ray.intersectObjects(B.pickables, false)[0] : null;
    if (hit && hit.instanceId !== undefined) {
      const rec = [...sets.values()].find((s) => s.parts.includes(hit.object)), id = rec && rec.ids[hit.instanceId];
      const plank = /plank/.test(rec?.parts[0]?.userData.item || "") || (B.D.goods.some((t) => t[0] === id && /plank/.test(IT[t[1]])));
      if (!id) toast("هذه البضاعة ليست لك", true);
      else if (plank || !held) send({ t: "build.pickup", id });
    }
  }
  let holdT = 0;
  const drop = () => { clearTimeout(holdT); tapStart = null; };
  window.addEventListener("pointerdown", (e) => { drop(); if (isUi(e.target)) return; const st = (tapStart = { x: e.clientX, y: e.clientY, id: e.pointerId });
    holdT = setTimeout(() => { if (tapStart === st) { tapStart = null; tap(st.x, st.y, true); } }, 550); }, true);
  window.addEventListener("pointermove", (e) => { if (tapStart && e.pointerId === tapStart.id && Math.hypot(e.clientX - tapStart.x, e.clientY - tapStart.y) > 14) drop(); }, true);
  window.addEventListener("pointercancel", drop, true);
  window.addEventListener("pointerup", (e) => { const s = tapStart; if (!s || e.pointerId !== s.id) return; drop(); tap(e.clientX, e.clientY); }, true);
  // ---------- تصادم المناشير المنصوبة (يُحدَّث عند وضعها أو حملها) ----------
  setInterval(() => {
    const list = window.PG_Store?.colliders; if (!list) return;
    const live = new Map();
    for (const r of sawObjs.values()) if (r.ready && !r.static && r.view) live.set("saw:" + r.view.id, r.view);
    for (let i = list.length - 1; i >= 0; i--) if (String(list[i].name).startsWith("saw:") && !live.has(list[i].name)) list.splice(i, 1);
    for (const [name, v] of live) {
      const c = list.find((x) => x.name === name);
      if (c) { c.x = v.x; c.z = v.z; } else list.push({ name, x: v.x, z: v.z, hw: 0.5, hd: 0.5 });
    }
  }, 500);

  // ---------- الجذع على الطاولة يتحول إلى لوح أثناء القص ----------
  (function cutLoop() {
    requestAnimationFrame(cutLoop);
    if (!TH) return;
    for (const r of sawObjs.values()) {
      if (!r.ready || r.static || !r.bladeAt) continue;
      if (!r.view?.run) { if (r.cut) r.cut.visible = false; r.cutAt = 0; continue; }
      if (!r.cut) {
        const log = new TH.Mesh(new TH.CylinderGeometry(0.13, 0.13, 1, 12), new TH.MeshLambertMaterial({ color: 0x8a5a2e }));
        const plank = new TH.Mesh(new TH.BoxGeometry(0.24, 1, 0.07), new TH.MeshLambertMaterial({ color: 0xe0bd84 }));
        log.rotation.x = plank.rotation.x = Math.PI / 2;
        r.cut = new TH.Group(); r.cut.add(log, plank); r.cut.userData = { log, plank };
        r.cut.position.set(r.bladeAt.x, r.topY, r.bladeAt.z); if (r.travel === "x") r.cut.rotation.y = Math.PI / 2; r.grp.add(r.cut);
      }
      r.cutAt ||= performance.now();
      const sec = C.saws[IT[r.view.item]]?.secPerLog || 30, left = r.view.eta - (performance.now() - r.at) / 1000;   // المتبقي حسب الخادم
      const t = Math.min(0.98, Math.max(0, 1 - left / sec)), { log, plank } = r.cut.userData;
      r.cut.visible = true;
      log.scale.y = 1 - t; log.position.set(0, 0.13, -(1 - t) / 2);
      plank.scale.y = Math.max(0.02, t); plank.position.set(0, 0.04, t / 2);
    }
  })();

  // خيار في الحقيبة: إخراج بضاعة مشتراة لحملها (الحقيبة لا تحمل أوزاناً؛ الحمل الفعلي يحكمه نظام الوزن)
  const prevTip = S.invTip;
  S.invTip = function (id, tipEl, closeInv) {
    if (prevTip) prevTip.apply(S, arguments);
    const p = BYID.get(id); if (!p || p.kind === "inventory" || !tipEl) return;
    tipEl.append(el("button", { type: "button", style: "margin-top:6px;padding:10px 14px;border-radius:8px;border:0;background:#4caf50;color:#fff;font:700 14px Tahoma;min-height:44px;cursor:pointer", on: { click: () => { send({ t: "build.takeOut", item: id, qty: 1 }); if (closeInv) closeInv(); } } }, "إخراج للحمل (" + tn(p.weight) + " كجم)"));
  };

  /* ===================== الحلقة: LOD والمناشير والإضاءة ===================== */
  let last = performance.now(), hudT = 0;
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!TH || !S.pos) return;
    const far = Math.hypot(S.pos.x - SITE.root.x, S.pos.z - SITE.root.z);
    if (root) root.visible = far < 160;
    for (const l of lamps) l.visible = far < 45;
    if (goodsDirty || (Math.hypot(S.pos.x - lastRefresh.x, S.pos.z - lastRefresh.z) > 4 && now - lastRefresh.t > 400)) refreshGoods();
    for (const so of sawObjs.values()) {
      if (!so.ready) continue; so.grp.visible = Math.hypot(so.grp.position.x - S.pos.x, so.grp.position.z - S.pos.z) < 130;
      if (so.pivot && so.view && so.view.run && so.grp.visible) so.pivot.rotateOnAxis(so.axis, dt * (so.view.item === IT.indexOf("saw_pro") ? 40 : 22));
    }
    if (now - hudT > 250) { hudT = now; updateHud(); if (sawEl && sawEl.style.display === "block") renderSaw(true); }
  })(last);
  B._test = { sets, sawObjs, refreshGoods, getTemplate, decor: () => decor, U, quote, cartTotal, openSaw, dropAll, tap };
})();
