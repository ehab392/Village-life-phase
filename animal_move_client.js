// المرحلة 4: زر التفاعل، الحبل المرئي، تتبّع اللاعب، وحمل الطيور
(function () {
  const PG = window.PG_Store, L = window.PG_STORE_LAYOUT || null; if (!PG) return;
  const BIRDS = ["hen", "rooster", "chick"];
  const btn = document.createElement("button");
  btn.id = "pg-grab"; btn.dir = "rtl";
  btn.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);z-index:60;padding:7px 14px;border:0;border-radius:18px;background:#2f6b3a;color:#fff;font:bold 13px sans-serif;display:none;touch-action:none;user-select:none";
  document.body.appendChild(btn);
  // أسفل الشاشة بين عصا التحكم والأزرار في الوضع الأفقي، كي لا يحجب المشهد
  const css = document.createElement("style");
  css.textContent = "#pg-grab{bottom:calc(190px + env(safe-area-inset-bottom,0px))}@media (orientation:landscape) and (max-height:500px){#pg-grab{bottom:calc(10px + env(safe-area-inset-bottom,0px))}}";
  document.head.appendChild(css);
  let target = null, timer = 0, rope = null, trail = [], dir = { x: 0, z: 1 }, prev = null;
  const send = (o) => PG.conn && PG.conn.send(o);
  const cancel = () => { clearTimeout(timer); timer = 0; };
  btn.addEventListener("pointerdown", (e) => {
    e.preventDefault(); if (!target) return;
    if (target.held) return send({ t: "store.release" });
    const id = target.id; if (target.bird) return send({ t: "store.grab", animal: id });
    btn.textContent = "استمر بالضغط…"; timer = setTimeout(() => { timer = 0; send({ t: "store.grab", animal: id }); }, 600);   // ضغط مطوّل للربط
  });
  for (const ev of ["pointerup", "pointercancel", "pointerleave"]) btn.addEventListener(ev, cancel);
  let last = performance.now();
  (function loop(now) {
    requestAnimationFrame(loop);
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    const an = PG._animals, p = PG.pos, T = PG.T, root = PG.root;
    if (!an || !p || !T || !root) return;
    const me = PG.localOf(p.x, p.z), heldId = PG.data && PG.data.pickup.held, h = heldId && an.get(heldId);
    if (prev) { const dx = me.lx - prev.lx, dz = me.lz - prev.lz, d = Math.hypot(dx, dz); if (d > 0.02) { dir = { x: dx / d, z: dz / d }; prev = me; } } else prev = me;
    for (const [id, o] of an) o.ext = id === heldId;
    target = null;
    if (h && h.wrap) {
      const bird = BIRDS.includes(h.meta.type); target = { id: heldId, held: true, bird };
      const gy = PG.groundY(me.lx, me.lz);
      if (bird) { h.x = me.lx + dir.x * 0.45; h.z = me.lz + dir.z * 0.45; h.wrap.position.set(h.x, gy + 1.0, h.z); h.yaw = h.wrap.rotation.y = Math.atan2(dir.x, dir.z); }
      else {
        // يسير على أثر خطوات اللاعب نفسه، فلا يخترق جداراً أو سياجاً
        if (h.x === undefined) { h.x = h.wrap.position.x; h.z = h.wrap.position.z; }
        const tail = trail[trail.length - 1];
        if (!tail || Math.hypot(me.lx - tail.x, me.lz - tail.z) > 0.35) trail.push({ x: me.lx, z: me.lz });
        if (trail.length > 80) trail.shift();
        const gap = Math.hypot(me.lx - h.x, me.lz - h.z); let step = gap > 1.6 ? Math.min(gap - 1.6, (gap > 3 ? 9 : 4.5) * dt) : 0;
        const moving = step > 0.001;
        while (step > 0 && trail.length) { const q = trail[0], d = Math.hypot(q.x - h.x, q.z - h.z); if (d <= step) { h.x = q.x; h.z = q.z; step -= d; trail.shift(); } else { h.yaw = Math.atan2(q.x - h.x, q.z - h.z); h.x += (q.x - h.x) / d * step; h.z += (q.z - h.z) / d * step; step = 0; } }
        h.wrap.position.set(h.x, PG.groundY(h.x, h.z), h.z); h.wrap.rotation.y = h.yaw || 0;
        PG.animate(h, moving);
      }
    } else {
      trail = []; let best = 2.6;
      for (const [id, o] of an) { if (!o.wrap) continue; const d = Math.hypot(o.wrap.position.x - me.lx, o.wrap.position.z - me.lz); if (d < best) { best = d; target = { id, bird: BIRDS.includes(o.meta.type) }; } }
    }
    const roped = h && h.wrap && !target.bird;
    if (roped) {
      if (!rope) rope = new T.Mesh(new T.CylinderGeometry(0.025, 0.025, 1, 5), new T.MeshBasicMaterial({ color: 0x8a6a3b }));
      if (rope.parent !== root) root.add(rope);
      const a = new T.Vector3(me.lx, PG.groundY(me.lx, me.lz) + 1.0, me.lz), b = h.wrap.position.clone(); b.y += 0.8 * h.wrap.scale.y;
      const v = a.clone().sub(b); rope.position.copy(b).addScaledVector(v, 0.5); rope.scale.y = v.length(); rope.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize());
    }
    if (rope) rope.visible = !!roped;
    btn.style.display = target ? "block" : "none";
    if (target && !timer) { const t = target.held ? (target.bird ? "ضع الطائر" : "فكّ الحبل") : target.bird ? "احمل الطائر" : "اربط الحبل (ضغط مطوّل)"; if (btn.textContent !== t) btn.textContent = t; }
  })(last);
})();
