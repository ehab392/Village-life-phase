(function () {
  const PG = window.PG_Store; if (!PG) return;
  let S = { cut: {}, logs: [] }, busy = 0, ac = null; const hidden = new Map(), shown = new Map(), anims = [];
  const send = (o) => PG.conn && PG.conn.send(o), Y = (x, z) => (PG.heightFn ? PG.heightFn(x, z) : 0);
  function noise(dur, freq, vol) {
    const SF = window.PG_SFX; if (SF) { if (!SF.on) return; vol *= SF.vol; } window.PG_Settings && PG_Settings.vibrate && PG_Settings.vibrate(20);
    try { ac ??= new AudioContext(); const b = ac.createBuffer(1, ac.sampleRate * dur, ac.sampleRate), a = b.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * (1 - i / a.length) ** 3;
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = b; f.type = "lowpass"; f.frequency.value = freq; g.gain.value = vol; s.connect(f).connect(g).connect(ac.destination); s.start(); } catch {}
  }
  const anim = (ms, step, end) => anims.push({ at: performance.now(), ms, step, end });
  const data = (t) => window.PG_TreeData && window.PG_TreeData[t];
  function redraw(t, i) { const R = window.PG_TreeR; R.index[t].forEach((list, key) => { if (list.includes(i)) { const id = t + "|" + key; if (R.cells.has(id)) { R.drop(id); R.pending.push(id); } } }); }
  function instance(t, i) {
    const R = window.PG_TreeR, a = data(t);
    for (const [key, list] of R.index[t]) if (list.includes(i)) { const cell = R.cells.get(t + "|" + key); if (cell) return { cell, n: list.filter((b) => a[b * 6 + 5] <= R.density).indexOf(i) }; }
  }
  function shake(t, i) {
    const it = window.PG_TreeR && instance(t, i); if (!it || it.n < 0) return;
    const T = PG.T, base = it.cell.meshes.map((m) => { const x = new T.Matrix4(); m.getMatrixAt(it.n, x); return x; });
    const set = (ang) => it.cell.meshes.forEach((m, j) => { const x = base[j].clone(), r = new T.Matrix4().makeRotationZ(ang), p = new T.Vector3().setFromMatrixPosition(x); x.setPosition(0, 0, 0).premultiply(r).setPosition(p); m.setMatrixAt(it.n, x); m.instanceMatrix.needsUpdate = true; });
    anim(350, (k) => set(Math.sin(k * 25) * 0.025 * (1 - k)), () => set(0));
  }
  function chips(x, z) {
    const T = PG.T, root = PG.worldGroup, mat = new T.MeshLambertMaterial({ color: 0xd9ae72 }), geo = new T.BoxGeometry(0.07, 0.02, 0.04);
    const l = Array.from({ length: 8 }, () => { const m = new T.Mesh(geo, mat); root.add(m); return { m, vx: Math.random() - 0.5, vz: Math.random() - 0.5, vy: Math.random() * 1.5 }; });
    anim(500, (k) => l.forEach((c) => c.m.position.set(x + c.vx * k, Y(x, z) + 1 + c.vy * k - 2.5 * k * k, z + c.vz * k)), () => l.forEach((c) => root.remove(c.m)));
  }
  let wood;
  function cylinder(r, len) {
    const T = PG.T;
    if (!wood) { const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"); g.fillStyle = "#c99b62"; g.fillRect(0, 0, 64, 64); g.strokeStyle = "#8a5f34"; for (let q = 5; q < 32; q += 6) { g.beginPath(); g.arc(32, 32, q, 0, 7); g.stroke(); }
      const end = new T.MeshLambertMaterial({ map: new T.CanvasTexture(c) }); wood = [new T.MeshLambertMaterial({ color: 0x6b4a2b }), end, end]; }
    const geo = new T.CylinderGeometry(r, r * 1.08, len, 10, 4), v = geo.attributes.position;
    for (let i = 0; i < v.count; i++) { // لحاء غير منتظم وأطراف خشنة
      const x = v.getX(i), y = v.getY(i), z = v.getZ(i), k = 1 + 0.08 * Math.sin(Math.atan2(z, x) * 3 + y * 7);
      v.setXYZ(i, x * k, y + (Math.abs(y) > len * 0.49 && (x || z) ? 0.02 * Math.sin(x * 60 + z * 40) : 0), z * k);
    }
    geo.computeVertexNormals();
    return new T.Mesh(geo, wood);
  }
  function fall(f) {
    const T = PG.T, a = data(f.t), o = f.i * 6, pivot = new T.Group(), tree = new T.Group();
    for (const p of window.PG_TreeR.models[f.t]) tree.add(new T.Mesh(p.geo, p.mat));
    tree.rotation.y = a[o + 3]; tree.scale.setScalar(a[o + 4]); pivot.add(tree); pivot.position.set(a[o], a[o + 1], a[o + 2]); PG.worldGroup.add(pivot);
    const axis = new T.Vector3(f.dz, 0, -f.dx).normalize(); noise(1.6, 500, 0.5);
    anim(2000, (k) => pivot.quaternion.setFromAxisAngle(axis, k * k * 1.5), () => { PG.worldGroup.remove(pivot); noise(0.5, 250, 1); });
  }
  function sync() {
    const R = window.PG_TreeR, root = PG.worldGroup; if (!R || !root || !PG.T) return;
    for (const [k, c] of Object.entries(S.cut)) if (!hidden.has(k)) {
      const a = data(c.t); a.scales ??= {}; a.scales[c.i] = a[c.i * 6 + 4]; a[c.i * 6 + 4] = 0; redraw(c.t, c.i);
      const stump = cylinder(0.32 * c.scale, 0.45); stump.position.set(c.x, Y(c.x, c.z) + 0.2, c.z); root.add(stump); hidden.set(k, { c, stump });
    }
    for (const [k, h] of hidden) if (!S.cut[k]) { data(h.c.t)[h.c.i * 6 + 4] = data(h.c.t).scales[h.c.i]; redraw(h.c.t, h.c.i); root.remove(h.stump); hidden.delete(k); }
    const want = new Set(S.logs.map((l) => l.id));
    for (const [id, m] of shown) if (!want.has(id)) { root.remove(m); shown.delete(id); }
    for (const l of S.logs) if (!shown.has(l.id) && performance.now() > busy) { const m = cylinder(0.2 * Math.min(1.4, l.s || 1), 1.05); m.rotation.set(Math.PI / 2, l.yaw, 0, "YXZ"); m.position.set(l.x, Y(l.x, l.z) + 0.2, l.z); root.add(m); shown.set(l.id, m); }
  }
  const prevNet = PG.onNet;
  window.PG_LogMesh = cylinder;
  const drop = document.createElement("button");
  drop.textContent = "إفلات الجذوع"; drop.dataset.move = "logs";
  drop.style.cssText = "position:fixed;right:130px;bottom:calc(80px + env(safe-area-inset-bottom,0px));z-index:61;display:none;font:bold 15px Tahoma;padding:12px 16px;border-radius:10px";
  drop.onclick = () => send({ t: "store.dropLogs" });
  document.body.append(drop);
  PG.onNet = (m) => {
    if (m.t === "logs.carry") { PG.logs = m.logs; drop.style.display = m.logs.length ? "block" : "none"; return; }
    if (m.t !== "trees") return prevNet && prevNet(m);
    S = m; const f = m.fell;
    if (f && window.PG_TreeR && PG.worldGroup) { const a = data(f.t), x = a[f.i * 6], z = a[f.i * 6 + 2]; if (PG.pos && Math.hypot(PG.pos.x - x, PG.pos.z - z) < 60) { chips(x, z); noise(0.18, 1400, 0.8); if (f.hp) shake(f.t, f.i); else { busy = performance.now() + 2000; fall(f); } } }
    sync();
  };
  const btn = document.createElement("button");
  btn.style.cssText = "position:fixed;right:16px;bottom:calc(190px + env(safe-area-inset-bottom,0px));z-index:61;display:none;font:bold 15px Tahoma;direction:rtl;padding:14px 18px;border:0;border-radius:30px;background:#7a4a1eee;color:#fff;touch-action:manipulation";
  document.body.append(btn);
  let target = null, lock = 0;
  btn.onclick = () => {
    if (!target || performance.now() < lock) return; lock = performance.now() + 1000; const t = target;
    if (t.log) return send({ t: "store.takeLog", log: t.log });
    const av = window.PG_Char && window.PG_Char.self; if (av) av.chop(Math.atan2(t.x - PG.pos.x, t.z - PG.pos.z));
    setTimeout(() => send({ t: "store.chop", tree: t.tree, index: t.index }), 450);   // لحظة الإصابة
  };
  function find() {
    const p = PG.pos; let best = null, bd = 2.6;
    if (!(PG.hand && PG.hand() === "axe")) return best;
    bd = 2.6;
    for (let t = 0; t < 5; t++) { const a = data(t); if (a) for (let i = 0, o = 0; o < a.length; i++, o += 6) { if (Math.abs(a[o] - p.x) > 3 || Math.abs(a[o + 2] - p.z) > 3 || !a[o + 4]) continue; const d = Math.hypot(a[o] - p.x, a[o + 2] - p.z); if (d < bd) { bd = d; best = { tree: t, index: i, x: a[o], z: a[o + 2] }; } } }
    return best;
  }
  // الجذع يُحمل بلمسه مباشرة
  let down;
  addEventListener("pointerdown", (e) => (down = e.target.tagName === "CANVAS" ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null), true);
  addEventListener("pointerup", (e) => {
    if (!down || down.id !== e.pointerId || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12 || !PG.camera || !PG.pos) return;
    const r = e.target.getBoundingClientRect(); let hit, best = 70;
    for (const l of S.logs) {
      if (Math.hypot(l.x - PG.pos.x, l.z - PG.pos.z) > 3) continue;
      const v = new PG.T.Vector3(l.x, Y(l.x, l.z) + 0.2, l.z).project(PG.camera);
      const d = Math.hypot(r.left + (v.x + 1) * r.width / 2 - e.clientX, r.top + (1 - v.y) * r.height / 2 - e.clientY);
      if (v.z < 1 && d < best) { best = d; hit = l; }
    }
    if (hit) send({ t: "store.takeLog", log: hit.id });
  }, true);
  let scan = 0;
  (function loop(now) {
    requestAnimationFrame(loop);
    for (let j = anims.length - 1; j >= 0; j--) { const q = anims[j], k = Math.min(1, (now - q.at) / q.ms); q.step(Math.max(0, k)); if (k === 1) { anims.splice(j, 1); q.end(); } }
    if (!PG.pos || now - scan < 250) return; scan = now; sync();
    target = find(); btn.style.display = target && !(PG.isOpen && PG.isOpen()) ? "block" : "none"; if (target) btn.textContent = target.log ? "🪵 جمع جذع خشبي" : "🪓 اضرب";
  })(0);
})();
