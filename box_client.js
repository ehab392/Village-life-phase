(() => {
  const PG = window.PG_Store, L = window.PG_STORE_LAYOUT; if (!PG || !L) return;
  const NAMES = { beef: "بقر", goat: "ماعز", sheep: "خروف", chicken: "دجاج", knife: "سكين", gun: "سلاح" };
  const ui = document.createElement("div");
  ui.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);top:calc(56px + env(safe-area-inset-top,0px));z-index:61;direction:rtl;text-align:center;font:bold 14px Tahoma;color:#fff;text-shadow:0 0 3px #000;width:min(340px,92vw)";
  document.body.append(ui);
  const meshes = new Map(), tpls = {}, busy = {}; let sig = "";
  const FILES = { meat_cooler: "tools/ranch_cooler_closed", egg_basket: "tools/farm_basket", jerrycan: "tools/jerrycan_20L", egg: "animals/egg" };
  const BIG = { water_tank: { model: "farm/water_tank.glb", size: 1.2, up: true }, milk_bucket_large: { model: "tools/milk_can.glb", size: 0.7, up: true }, feed_bag: { model: "farm/feed_sack.glb", size: 0.7, up: true } };
  const SIZE = { meat_cooler: 0.8, egg_basket: 0.55, jerrycan: 0.5 };
  const need = (n) => { if (!busy[n] && PG._instantiate) busy[n] = PG._instantiate("store_assets/" + FILES[n] + ".glb", PG.T).then((r) => (tpls[n] = r.scene)).catch((e) => console.warn(e)); };
  const send = (o) => PG.conn && PG.conn.send({ t: "store.box", rid: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), ...o });
  const c = () => Math.round(Math.cos(L.root.yaw)), s = () => Math.round(Math.sin(L.root.yaw));
  const world = (p) => ({ x: L.root.x + p.x * c() + p.z * s(), z: L.root.z - p.x * s() + p.z * c() });
  const fit = (src, len) => {
    const T = PG.T, m = src.clone(true), bb = new T.Box3().setFromObject(m), v = bb.getSize(new T.Vector3()), k = len / Math.max(v.x, v.y, v.z);
    m.scale.multiplyScalar(k); m.position.y -= bb.min.y * k; return { m, h: v.y * k };
  };
  function build(type) {
    const T = PG.T, g = new T.Group(), { m, h } = fit(tpls[type], SIZE[type]), inside = new T.Group(); g.add(m, inside);
    return { g, lid: m.getObjectByName("Lid"), inside, h, closed: null };
  }
  function crateBox() {
    const T = PG.T, g = new T.Group(), inside = new T.Group(), m = new T.Mesh(new T.BoxGeometry(0.55, 0.4, 0.55), new T.MeshLambertMaterial({ color: 0x9a6a38 }));
    m.position.y = 0.2; g.add(m, inside); return { g, inside, h: 0.4, closed: null };
  }
  function fill(x, b) {
    if (b.type === "crate") return;
    const T = PG.T, egg = b.type === "egg_basket";
    if (egg && !tpls.egg) return need("egg");
    const n = b.type === "jerrycan" ? 0 : b.items.length;
    while (x.inside.children.length > n) x.inside.remove(x.inside.children.at(-1));
    for (let i = x.inside.children.length; i < n; i++) {
      let o;
      if (egg) { o = fit(tpls.egg, 0.065).m; o.position.x = (i % 5 - 2) * 0.065; o.position.z = (Math.floor(i / 5) % 4 - 1.5) * 0.06; o.position.y += x.h * 0.18 + Math.floor(i / 20) * 0.055; }
      else { o = new T.Mesh(new T.BoxGeometry(0.13, 0.07, 0.1), new T.MeshLambertMaterial({ color: 0xa8362f })); o.position.set((i % 4 - 1.5) * 0.15, x.h * 0.7, (Math.floor(i / 4) - 1) * 0.12); }
      x.inside.add(o);
    }
    x.inside.visible = egg || !!b.open;
  }
  function draw(boxes) {
    for (const [id, x] of meshes) if (!boxes.some((b) => b.id === id)) { x.g.parent?.remove(x.g); meshes.delete(id); }
    for (const b of boxes) {
      if (b.type !== "crate" && !tpls[b.type]) { need(b.type); continue; }
      let x = meshes.get(b.id); if (!x) meshes.set(b.id, (x = b.type === "crate" ? crateBox() : build(b.type)));
      const self = window.PG_Char?.self, parent = b.carried ? self?.root : PG.worldGroup; if (!parent) continue;
      if (x.g.parent !== parent) parent.add(x.g);
      if (b.carried) x.g.rotation.set(0, 0, 0);
      if (b.carried) x.g.position.set(b.type === "jerrycan" ? 0.35 : 0, b.type === "jerrycan" ? 0.35 : 0.85, b.type === "jerrycan" ? 0 : 0.45);
      else { const p = world(b); x.g.rotation.set(b.tilt || 0, b.yaw || 0, 0, "YXZ"); x.g.position.set(p.x, (Math.max(PG.heightFn ? PG.heightFn(p.x, p.z) : 0, 0) + Math.max(0.14, window.PG_Extras?.roadLift?.(p.x, p.z, true) || 0)) + (b.h || 0), p.z); }
      if (x.lid) { x.closed ??= x.lid.rotation.x; x.lid.rotation.x = x.closed - (b.open ? 1.8 : 0); }
      fill(x, b);
    }
  }
  function panel(data) {
    const boxes = data.boxes || [], p = PG.pos, d = (o) => { const w = world(o); return Math.hypot(w.x - p.x, w.z - p.z); };
    const b = boxes.find((x) => x.carried) || boxes.find((x) => d(x) <= 3);
    const TITLE = { meat_cooler: "الحافظة", egg_basket: "السلة", jerrycan: "الجركل" };
    const fresh = boxes.some((x) => x.carried) ? [] : Object.keys(TITLE).filter((t) => PG.inv[t] > 0);
    let car, near = 5.5;
    for (const e of window.PG_Veh?.ents?.values() ?? []) { const n = Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z); if (n < near) { near = n; car = e.id; } }
    const drop = (data.meat || []).find((x) => /^meat_/.test(x.item) && d(x) <= 3);
    const key = JSON.stringify([b, fresh, drop?.id, car]); if (key === sig) return; sig = key;
    ui.replaceChildren();
    const add = (text, o) => { const e = document.createElement("button"); e.textContent = text; e.style.cssText = "min-height:40px;margin:3px;padding:6px 10px;border-radius:8px"; e.onclick = () => send(o); ui.append(e); };
    
    if (!b) return;
    const types = {}; for (const it of b.items) { const [, kind, q] = it.item.split("_"); const n = NAMES[kind] + " (" + NAMES[q] + ")"; types[n] = (types[n] || 0) + 1; }
    const info = document.createElement("div");
    info.textContent = `اللحوم: ${b.items.length} / 12 — المتبقي ${12 - b.items.length} ${Object.entries(types).map(([n, v]) => `| ${n}: ${v}`).join(" ")}`;
    ui.append(info);
    const id = b.id;
    if (b.type === "crate") {
      info.textContent = "صندوق: " + (PG.metaOf?.(b.item)?.name ?? b.item);
      if (b.carried) add("إفلات", { act: "drop", box: id });
      add("فتح", { act: "open", box: id });
      return;
    }
    if (b.type !== "meat_cooler") {
      if (b.carried) add("إفلات", { act: "drop", box: id });
      if (b.type === "egg_basket") {
        info.textContent = `البيض: ${b.items.length} / 40 — المتبقي ${40 - b.items.length}` + (b.carried ? " | المس بيضة لإضافتها" : "");
        if (b.items.length) { add("أخرج بيضة", { act: "out", box: id }); add("تفريغ", { act: "empty", box: id }); }
      } else {
        info.textContent = `الجركل: ${b.liters || 0} لتر` + (b.liters ? (b.fuel === "diesel" ? " ديزل" : " بنزين") : "");
        if (b.carried) { add("عبّئ بنزين", { act: "fill", box: id, fuel: "gasoline" }); add("عبّئ ديزل", { act: "fill", box: id, fuel: "diesel" }); if (car) add("صبّ 5 لتر في السيارة", { act: "pour", box: id, vid: car }); }
      }
      return;
    }
    if (b.carried) add("إفلات", { act: "drop", box: id });
    add(b.open ? "إغلاق الحافظة" : "فتح الحافظة", { act: b.open ? "close" : "open", box: id });
    if (b.open && drop) add("ضع قطعة لحم", { act: "put", box: id, id: drop.id });
    if (b.open && b.items.length) { add("أخرج قطعة", { act: "out", box: id }); add("تفريغ", { act: "empty", box: id }); }
  }
  // اللمس: إسقاط موقع العنصر على الشاشة واختيار الأقرب للإصبع
  let down, others = { boxes: [], tools: [] };
  const prevNet = PG.onNet;
  PG.onNet = (m) => (m.t === "ground" ? void (others = m) : prevNet?.(m));
  addEventListener("pointerdown", (e) => (down = e.target.tagName === "CANVAS" ? { x: e.clientX, y: e.clientY, id: e.pointerId, t: e.timeStamp } : null), true);
  addEventListener("pointerup", (e) => {
    const data = PG.data?.pickup, cam = PG.camera;
    if (!down || down.id !== e.pointerId || e.timeStamp - down.t > 400 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12 || !data || !cam || !PG.T) return;
    const r = e.target.getBoundingClientRect(), box = (data.boxes || []).find((b) => b.carried);
    const list = !box ? [...(data.tools || []), ...(data.boxes || [])] : box.type === "egg_basket" ? data.eggs || [] : box.type === "meat_cooler" ? (data.meat || []).filter((m) => /^meat_/.test(m.item)) : [];
    let hit, best = 60;
    for (const o of list) {
      const w = world(o);
      if (Math.hypot(w.x - PG.pos.x, w.z - PG.pos.z) > 3.5) continue;
      const v = new PG.T.Vector3(w.x, (PG.heightFn ? PG.heightFn(w.x, w.z) : 0) + 0.2, w.z).project(cam);
      const px = Math.hypot(r.left + (v.x + 1) * r.width / 2 - e.clientX, r.top + (1 - v.y) * r.height / 2 - e.clientY);
      if (v.z < 1 && px < best) { best = px; hit = o; }
    }
    if (!hit) return;
    if (box) send({ act: "put", box: box.id, id: hit.id });
    else if (hit.type) send({ act: "lift", box: hit.id });
    else PG.conn.send({ t: "store.grabTool", id: hit.id });
  }, true);
  const dropBtn = document.createElement("button");
  dropBtn.textContent = "إفلات ما في يدي"; dropBtn.dataset.move = "drop";
  dropBtn.style.cssText = "position:fixed;right:130px;bottom:calc(140px + env(safe-area-inset-bottom,0px));z-index:61;display:none;font:bold 14px Tahoma;padding:10px 14px;border-radius:10px";
  dropBtn.onclick = () => window.PG_BuildHands ? window.PG_BuildHands.drop() : PG.conn && PG.conn.send({ t: "store.dropTool" });
  document.body.append(dropBtn);
  const ground = new Map();
  function drawTools(list) {
    for (const [id, g] of ground) if (!list.some((t) => t.id === id)) { g.parent?.remove(g); ground.delete(id); }
    for (const t of list) {
      const def = BIG[t.item] || window.PG_HOLD?.[t.item];
      if (ground.has(t.id) || !def || !PG.worldGroup || !PG._instantiate) continue;
      const g = new PG.T.Group(), w = world(t);
      g.position.set(w.x, (Math.max(PG.heightFn ? PG.heightFn(w.x, w.z) : 0, 0) + Math.max(0.14, window.PG_Extras?.roadLift?.(w.x, w.z, true) || 0)) + 0.04 + (t.h || 0), w.z); g.rotation.set(t.tilt || 0, t.yaw || 0, 0, "YXZ"); PG.worldGroup.add(g); ground.set(t.id, g);
      PG._instantiate("store_assets/" + def.model, PG.T).then((res) => {
        const m = res.scene.clone(true), s = new PG.T.Box3().setFromObject(m).getSize(new PG.T.Vector3());
        m.scale.multiplyScalar((def.size || 0.5) / Math.max(s.x, s.y, s.z));
        const lay = new PG.T.Group(); lay.add(m); lay.rotation.z = def.up ? 0 : Math.PI / 2;
        const bb = new PG.T.Box3().setFromObject(lay), mid = bb.getCenter(new PG.T.Vector3());
        lay.position.set(-mid.x, -bb.min.y, -mid.z); g.add(lay);
      }).catch((e) => console.warn(e));
    }
  }
  setInterval(() => {
    const data = PG.data?.pickup; if (!data || !PG.pos || !PG.T) return;
    draw([...(data.boxes || []), ...others.boxes]); panel(data); drawTools([...(data.tools || []), ...others.tools]);
    dropBtn.style.display = PG.hand?.() || window.PG_BuildHands ? "block" : "none";
  }, 250);
})();
