(() => {
  const PG = window.PG_Store, L = window.PG_STORE_LAYOUT; if (!PG || !L) return;
  const shown = new Map(); let spots = [], down;
  const world = (x, z) => { const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw)); return { x: L.root.x + x * c + z * s, z: L.root.z - x * s + z * c }; };
  function crate(icon, text) {
    const T = PG.T, g = new T.Group(), box = new T.Mesh(new T.BoxGeometry(0.55, 0.4, 0.55), new T.MeshLambertMaterial({ color: 0x9a6a38 }));
    box.position.y = 0.2;
    const c = document.createElement("canvas"); c.width = 256; c.height = 128;
    const x = c.getContext("2d"); x.textAlign = "center"; x.fillStyle = "#000b"; x.fillRect(0, 0, 256, 128);
    x.fillStyle = "#fff"; x.font = "56px sans-serif"; x.fillText(icon, 128, 62); x.font = "26px Tahoma"; x.fillText(text, 128, 108);
    const label = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(c) }));
    label.scale.set(0.9, 0.45, 1); label.position.y = 0.95; g.add(box, label); return g;
  }
  setInterval(() => {
    const items = PG.data?.pickup?.items; if (!items || !PG.T || !PG.worldGroup) return;
    const keys = new Set();
    spots = items.slice(0, 36).map((it, i) => {
      const at = world(i < 18 ? 7.9 : 13.3, 11 - (i % 18) * 1.1), key = it.id + ":" + it.remaining + ":" + i; keys.add(key);
      const y = PG.heightFn ? PG.heightFn(at.x, at.z) : 0;
      if (!shown.has(key)) {
        const m = PG.metaOf?.(it.id) ?? { icon: "📦", name: it.id }, g = crate(m.icon, `${m.name} ×${it.remaining}`);
        g.position.set(at.x, y + 0.05, at.z); PG.worldGroup.add(g); shown.set(key, g);
      }
      return { it, x: at.x, y: y + 0.4, z: at.z };
    });
    for (const [key, g] of shown) if (!keys.has(key)) { PG.worldGroup.remove(g); shown.delete(key); }
  }, 300);
  addEventListener("pointerdown", (e) => (down = e.target.tagName === "CANVAS" ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null), true);
  addEventListener("pointerup", (e) => {
    if (!down || down.id !== e.pointerId || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12 || !PG.camera || !PG.conn) return;
    const r = e.target.getBoundingClientRect(); let hit, best = 60;
    for (const s of spots) {
      if (Math.hypot(s.x - PG.pos.x, s.z - PG.pos.z) > 4) continue;
      const v = new PG.T.Vector3(s.x, s.y, s.z).project(PG.camera);
      const d = Math.hypot(r.left + (v.x + 1) * r.width / 2 - e.clientX, r.top + (1 - v.y) * r.height / 2 - e.clientY);
      if (v.z < 1 && d < best) { best = d; hit = s.it; }
    }
    if (!hit) return;
    const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    if (["water_tank", "milk_bucket_large", "feed_bag"].includes(hit.id)) { // معدة كبيرة: صندوق واحد في اليدين
      if (PG.data.pickup.boxes?.some((b) => b.carried)) return;
      PG.conn.send({ t: "store.claim", item: hit.id, qty: 1 }); PG.conn.send({ t: "store.box", act: "crate", item: hit.id, rid: rid() });
      return;
    }
    PG.conn.send({ t: "store.claim", item: hit.id, qty: hit.remaining });
    if (["meat_cooler", "egg_basket", "jerrycan"].includes(hit.id)) PG.conn.send({ t: "store.box", act: "unpack", item: hit.id, rid: rid() });
    else if (window.PG_HOLD?.[hit.id]) PG.conn.send({ t: "store.dropTool", item: hit.id });
  }, true);
})();
