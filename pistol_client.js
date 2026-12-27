(() => {
  const PG = window.PG_Store; if (!PG) return;
  const make = (css) => { const e = document.createElement("div"); e.style.cssText = "position:fixed;z-index:62;display:none;" + css; document.body.append(e); return e; };
  const cross = make("left:50%;top:50%;transform:translate(-50%,-50%);color:#fff;font:28px monospace;text-shadow:0 0 3px #000;pointer-events:none");
  cross.textContent = "+";
  const fire = make("right:130px;bottom:calc(20px + env(safe-area-inset-bottom,0px));padding:16px 20px;border-radius:50px;background:#a22;color:#fff;font:bold 16px Tahoma;direction:rtl;user-select:none;touch-action:none");
  let last = 0, audio;
  function bang() {
    const sf = window.PG_SFX; if (sf && !sf.on) return;          // يحترم كتم الصوت ومستواه
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const b = audio.createBuffer(1, audio.sampleRate * 0.15, audio.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
    const s = audio.createBufferSource(); s.buffer = b; const g = audio.createGain(); g.gain.value = sf ? sf.vol : 1; s.connect(g).connect(audio.destination); s.start();
  }
  const ammo = () => (PG.inv.ammo || 0) + 24 * (PG.inv.ammo_box || 0);
  // أقرب حيوان مرسوم إلى علامة التصويب
  function aimed() {
    const L = window.PG_STORE_LAYOUT, c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw));
    let id, best = Math.min(innerWidth, innerHeight) * 0.45;
    for (const [key, o] of PG._animals ?? []) {
      const x = L.root.x + o.x * c + o.z * s, z = L.root.z - o.x * s + o.z * c;
      const v = new PG.T.Vector3(x, (PG.heightFn ? PG.heightFn(x, z) : 0) + 0.4, z).project(PG.camera);
      const d = Math.hypot(v.x * innerWidth / 2, v.y * innerHeight / 2);
      if (v.z < 1 && d < best) { best = d; id = key; }
    }
    return id;
  }
  fire.onpointerdown = (e) => {
    e.preventDefault(); e.stopPropagation();
    window.PG_Shoot(aimed());
  };
  // تأثير الإصابة (غبار وريش) وسقوط الحيوان
  const seen = new Map();
  function hitFx(m) {
    const T = PG.T, world = PG.worldGroup; if (!T || !world) return;
    const at = seen.get(m.id) ?? m, y = PG.heightFn ? PG.heightFn(at.x, at.z) : 0;
    const geo = new T.BoxGeometry(0.06, 0.06, 0.06), mat = new T.MeshBasicMaterial({ color: m.type === "hen" || m.type === "rooster" ? 0xf5f0e0 : 0xb08a5a });
    const bits = Array.from({ length: 14 }, () => { const b = new T.Mesh(geo, mat); b.position.set(at.x, y + 0.5, at.z); b.userData.v = [Math.random() * 2 - 1, Math.random() * 2, Math.random() * 2 - 1]; world.add(b); return b; });
    const flash = new T.Mesh(new T.SphereGeometry(0.18, 8, 6), new T.MeshBasicMaterial({ color: 0xffcc33, transparent: true, opacity: 0.9 }));
    flash.position.set(at.x, y + 0.5, at.z); world.add(flash);
    let body, born = performance.now(), last = born, over = false;
    if (m.dead && PG._instantiate) PG._instantiate("store_assets/animals/" + PG.adultFile(m.type) + ".glb", T).then((r) => {
      if (over) return;
      body = new T.Group(); body.add(r.scene); body.position.set(at.x, y, at.z); world.add(body);
    }).catch((e) => console.warn(e));
    const step = () => {
      const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000), age = (now - born) / 1000; last = now;
      for (const b of bits) { const v = b.userData.v; v[1] -= 6 * dt; b.position.x += v[0] * dt; b.position.y = Math.max(y, b.position.y + v[1] * dt); b.position.z += v[2] * dt; }
      flash.visible = age < 0.12;
      if (body) body.rotation.z = Math.min(1, age / 0.6) ** 2 * (Math.PI / 2);
      if (age < (m.dead ? 2.5 : 0.8)) return requestAnimationFrame(step);
      over = true; for (const o of [...bits, flash, body]) if (o) world.remove(o);
      geo.dispose(); mat.dispose(); flash.geometry.dispose(); flash.material.dispose();
    };
    step();
  }
  const prevNet = PG.onNet;
  PG.onNet = (m) => (m.t === "fx" ? hitFx(m) : prevNet?.(m));
  window.PG_Shoot = (target) => {
    const o = PG._animals?.get(target), L = window.PG_STORE_LAYOUT;
    if (o) { const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw)); seen.set(target, { x: L.root.x + o.x * c + o.z * s, z: L.root.z - o.x * s + o.z * c }); }
    if (performance.now() - last < 500 || !PG.camera || !PG.T || !PG.conn) return; last = performance.now();
    const v = new PG.T.Vector3(); PG.camera.getWorldDirection(v);
    if (ammo()) { bang(); window.PG_shotAt = performance.now(); cross.style.color = "#fc3"; setTimeout(() => (cross.style.color = "#fff"), 100); }
    PG.conn.send({ t: "store.shoot", target, dx: v.x, dz: v.z, rid: Date.now().toString(36) + Math.random().toString(36).slice(2, 8) });
  };
  setInterval(() => {
    const on = !!PG.hand && PG.hand() === "pistol";
    cross.style.display = fire.style.display = on ? "block" : "none";
    if (on) fire.textContent = "إطلاق (" + ammo() + ")"; fire.dataset.move = "fire";
  }, 200);
})();
