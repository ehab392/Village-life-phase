// المرحلة 8: عرض مزارع اللاعبين الآخرين (حيوانات، حافظات، بيض، لحم/صوف) والحبل المسحوب. عرض فقط.
(function () {
  const PG = window.PG_Store; if (!PG) return;
  let others = [];
  const own = { animals: [], eggs: [], meat: [], objects: [] }, drag = new Map(), ropes = new Map();
  const all = (k) => [...own[k], ...others.flatMap((f) => f[k] || [])];
  const base = { animals: PG.syncAnimals, eggs: PG.syncEggs, meat: PG.syncMeat }, onFarm = PG.onFarm;
  PG.syncAnimals = (l) => { own.animals = l; return base.animals(all("animals")); };
  PG.syncEggs = (l) => { own.eggs = l; return base.eggs(all("eggs")); };
  PG.syncMeat = (l) => { own.meat = l; return base.meat(all("meat")); };
  PG.onFarm = (l) => { own.objects = l.objects || []; onFarm({ ...l, objects: all("objects") }); };
  PG.onNet = (m) => {
    if (m.t === "drag") { for (const [id, x, z] of m.list) drag.set(id, { x, z, at: performance.now() }); return; }
    others = m.list;
    PG.syncAnimals(own.animals); PG.syncEggs(own.eggs); PG.syncMeat(own.meat); PG.onFarm({ objects: own.objects });
  };
  (function loop() {
    requestAnimationFrame(loop);
    const T = PG.T, root = PG.root, an = PG._animals; if (!T || !root || !an) return;
    for (const [id, d] of drag) {
      const o = an.get(id), held = others.some((f) => f.held === id) || performance.now() - d.at < 1000;
      let rope = ropes.get(id);
      if (!o || !o.wrap || !held || performance.now() - d.at > 1500) { if (rope) root.remove(rope); ropes.delete(id); drag.delete(id); continue; }
      const q = PG.localOf(d.x, d.z), p = o.wrap.position, dx = q.lx - p.x, dz = q.lz - p.z, gap = Math.hypot(dx, dz);
      const bird = /^(hen|rooster|chick)$/.test(o.meta.type), keep = bird ? 0.4 : 1.6;
      if (gap > keep) { const k = ((gap - keep) / gap) * 0.12; o.x = p.x + dx * k; o.z = p.z + dz * k; p.set(o.x, PG.groundY(o.x, o.z) + (bird ? 1 : 0), o.z); o.wrap.rotation.y = o.yaw = Math.atan2(dx, dz); }
      o.mode = "idle"; o.until = performance.now() + 2000;
      if (bird) continue;
      if (!rope) { rope = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 1, 5), new T.MeshBasicMaterial({ color: 0x8a6a3b })); root.add(rope); ropes.set(id, rope); }
      const a = new T.Vector3(q.lx, PG.groundY(q.lx, q.lz) + 1, q.lz), b = p.clone(); b.y += 0.8 * o.wrap.scale.y;
      const v = a.sub(b); rope.position.copy(b).addScaledVector(v, 0.5); rope.scale.y = v.length(); rope.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
    }
  })();
})();
