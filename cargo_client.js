(() => {
  const PG = window.PG_Store; if (!PG) return;
  const b = document.createElement("button"); let vid, act;
  b.dataset.move = "cargo"; b.textContent = "الحيوانات";
  b.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(20px + env(safe-area-inset-bottom,0px));z-index:61;display:none;font:bold 15px Tahoma;direction:rtl;padding:12px 16px;border-radius:10px";
  b.onclick = () => PG.conn && PG.conn.send({ t: "store.cargo", act, vid });
  document.body.append(b);
  const shown = new Map(), LEN = { cow: 1.3, bull: 1.4, hen: 0.35, rooster: 0.4, chick: 0.2 };
  // الحيوانات تظهر في صندوق السيارة (خلف المقصورة)
  function draw() {
    const d = PG.data?.pickup, V = window.PG_Veh; if (!d || !V?.ents || !PG.T || !PG._instantiate) return;
    for (const e of V.ents.values()) {
      const list = d.cargo?.[e.id] || [], key = list.join(), old = shown.get(e.id);
      if (old?.key === key && old.root === e.root) continue;
      old?.g.parent?.remove(old.g);
      const g = new PG.T.Group(), { hw, hl, height } = e.sp.dims; e.root.add(g); shown.set(e.id, { key, g, root: e.root });
      list.forEach((type, i) => PG._instantiate("store_assets/animals/" + PG.adultFile(type) + ".glb", PG.T).then((res) => {
        const m = res.scene, v = new PG.T.Box3().setFromObject(m).getSize(new PG.T.Vector3());
        m.scale.multiplyScalar((LEN[type] ?? 0.85) / Math.max(v.x, v.y, v.z));
        m.position.set((i % 2 ? 1 : -1) * hw * 0.35, height * 0.4, -hl * 0.45 - Math.floor(i / 2) * 0.45); g.add(m);
      }).catch((err) => console.warn(err)));
    }
  }
  setInterval(() => {
    draw();
    const V = window.PG_Veh, d = PG.data?.pickup; let show = false;
    if (V?.ents && d && PG.pos && !V.driving) {
      let best = 5.5;
      for (const e of V.ents.values()) {
        const n = Math.hypot(e.root.position.x - PG.pos.x, e.root.position.z - PG.pos.z), count = d.cargo?.[e.id]?.length || 0;
        if (n < best && (d.held || count)) { best = n; vid = e.id; act = d.held ? "load" : "unload"; b.textContent = d.held ? "حمّل الحيوان" : `أنزل حيواناً (${count})`; show = true; }
      }
    }
    b.style.display = show ? "block" : "none";
  }, 300);
})();
