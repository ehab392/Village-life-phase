(() => {
  const PG = window.PG_Store, L = window.PG_STORE_LAYOUT; if (!PG || !L) return;
  const NAMES = { beef: "بقر", goat: "ماعز", sheep: "خروف", chicken: "دجاج", knife: "سكين", gun: "سلاح" };
  const ui = document.createElement("div");
  ui.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);top:calc(56px + env(safe-area-inset-top,0px));z-index:61;direction:rtl;text-align:center;font:bold 14px Tahoma;color:#fff;text-shadow:0 0 3px #000;width:min(340px,92vw)";
  document.body.append(ui);
  const meshes = new Map(); let tpl, sig = "";
  const send = (o) => PG.conn && PG.conn.send({ t: "store.box", rid: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), ...o });
  const c = () => Math.round(Math.cos(L.root.yaw)), s = () => Math.round(Math.sin(L.root.yaw));
  const world = (p) => ({ x: L.root.x + p.x * c() + p.z * s(), z: L.root.z - p.x * s() + p.z * c() });
  function build() {
    const T = PG.T, g = new T.Group(), model = tpl.clone(true), box = new T.Box3().setFromObject(model), size = box.getSize(new T.Vector3());
    const k = 0.8 / Math.max(size.x, size.y, size.z); model.scale.multiplyScalar(k); model.position.y -= box.min.y * k;
    const meat = new T.Group(); g.add(model, meat);
    for (let i = 0; i < 12; i++) { const m = new T.Mesh(new T.BoxGeometry(0.13, 0.07, 0.1), new T.MeshLambertMaterial({ color: 0xa8362f })); m.position.set((i % 4 - 1.5) * 0.15, size.y * k * 0.7, (Math.floor(i / 4) - 1) * 0.12); meat.add(m); }
    return { g, lid: model.getObjectByName("Lid"), meat, closed: null };
  }
  function draw(boxes) {
    for (const [id, m] of meshes) if (!boxes.some((b) => b.id === id)) { m.g.parent?.remove(m.g); meshes.delete(id); }
    for (const b of boxes) {
      if (b.type !== "meat_cooler" || !tpl) continue;
      let m = meshes.get(b.id); if (!m) meshes.set(b.id, (m = build()));
      const self = window.PG_Char?.self, parent = b.carried ? self?.root : PG.worldGroup; if (!parent) continue;
      if (m.g.parent !== parent) parent.add(m.g);
      if (b.carried) m.g.position.set(0, 0.85, 0.5);
      else { const p = world(b); m.g.position.set(p.x, PG.heightFn ? PG.heightFn(p.x, p.z) : 0, p.z); }
      if (m.lid) { m.closed ??= m.lid.rotation.x; m.lid.rotation.x = m.closed - (b.open ? 1.8 : 0); }
      m.meat.children.forEach((x, i) => (x.visible = b.open && i < b.items.length));
    }
  }
  function panel(data) {
    const boxes = data.boxes || [], p = PG.pos, d = (o) => { const w = world(o); return Math.hypot(w.x - p.x, w.z - p.z); };
    const b = boxes.find((x) => x.carried) || boxes.find((x) => d(x) <= 3);
    const fresh = !boxes.some((x) => x.carried) && PG.inv.meat_cooler > 0;
    const drop = (data.meat || []).find((x) => /^meat_/.test(x.item) && d(x) <= 3);
    const key = JSON.stringify([b, fresh, drop?.id]); if (key === sig) return; sig = key;
    ui.replaceChildren();
    const add = (text, o) => { const e = document.createElement("button"); e.textContent = text; e.style.cssText = "min-height:40px;margin:3px;padding:6px 10px;border-radius:8px"; e.onclick = () => send(o); ui.append(e); };
    if (fresh) add("احمل الحافظة الجديدة", { act: "take", item: "meat_cooler" });
    if (!b) return;
    const types = {}; for (const it of b.items) { const [, kind, q] = it.item.split("_"); const n = NAMES[kind] + " (" + NAMES[q] + ")"; types[n] = (types[n] || 0) + 1; }
    const info = document.createElement("div");
    info.textContent = `اللحوم: ${b.items.length} / 12 — المتبقي ${12 - b.items.length} ${Object.entries(types).map(([n, v]) => `| ${n}: ${v}`).join(" ")}`;
    ui.append(info);
    const id = b.id;
    add(b.carried ? "إفلات" : "حمل", { act: b.carried ? "drop" : "lift", box: id });
    add(b.open ? "إغلاق الحافظة" : "فتح الحافظة", { act: b.open ? "close" : "open", box: id });
    if (b.open && drop) add("ضع قطعة لحم", { act: "put", box: id, id: drop.id });
    if (b.open && b.items.length) { add("أخرج قطعة", { act: "out", box: id }); add("تفريغ", { act: "empty", box: id }); }
  }
  // اللمس: إسقاط موقع العنصر على الشاشة واختيار الأقرب للإصبع
  let down;
  addEventListener("pointerdown", (e) => (down = e.target.tagName === "CANVAS" ? { x: e.clientX, y: e.clientY, id: e.pointerId, t: e.timeStamp } : null), true);
  addEventListener("pointerup", (e) => {
    const data = PG.data?.pickup, cam = PG.camera;
    if (!down || down.id !== e.pointerId || e.timeStamp - down.t > 400 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12 || !data || !cam || !PG.T) return;
    const r = e.target.getBoundingClientRect(), box = (data.boxes || []).find((b) => b.carried);
    const list = box ? (data.meat || []).filter((m) => /^meat_/.test(m.item)) : data.tools || [];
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
    else PG.conn.send({ t: "store.grabTool", id: hit.id });
  }, true);
  const dropBtn = document.createElement("button");
  dropBtn.textContent = "إفلات ما في يدي";
  dropBtn.style.cssText = "position:fixed;right:130px;bottom:calc(140px + env(safe-area-inset-bottom,0px));z-index:61;display:none;font:bold 14px Tahoma;padding:10px 14px;border-radius:10px";
  dropBtn.onclick = () => PG.conn && PG.conn.send({ t: "store.dropTool" });
  document.body.append(dropBtn);
  const ground = new Map();
  function drawTools(list) {
    for (const [id, g] of ground) if (!list.some((t) => t.id === id)) { g.parent?.remove(g); ground.delete(id); }
    for (const t of list) {
      const def = window.PG_HOLD?.[t.item];
      if (ground.has(t.id) || !def || !PG.worldGroup || !PG._instantiate) continue;
      const g = new PG.T.Group(), w = world(t);
      g.position.set(w.x, (PG.heightFn ? PG.heightFn(w.x, w.z) : 0) + 0.08, w.z); PG.worldGroup.add(g); ground.set(t.id, g);
      PG._instantiate("store_assets/" + def.model, PG.T).then((res) => {
        const m = res.scene.clone(true), s = new PG.T.Box3().setFromObject(m).getSize(new PG.T.Vector3());
        m.scale.multiplyScalar((def.size || 0.5) / Math.max(s.x, s.y, s.z)); g.add(m); g.rotation.z = Math.PI / 2;
      }).catch((e) => console.warn(e));
    }
  }
  let loading;
  setInterval(() => {
    const data = PG.data?.pickup; if (!data || !PG.pos || !PG.T) return;
    if (!tpl && !loading && PG._instantiate && data.boxes?.length) loading = PG._instantiate("store_assets/tools/ranch_cooler_closed.glb", PG.T).then((r) => (tpl = r.scene)).catch((e) => console.warn(e));
    draw(data.boxes || []); panel(data); drawTools(data.tools || []);
    dropBtn.style.display = PG.hand?.() ? "block" : "none";
  }, 250);
})();
