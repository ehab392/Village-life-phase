(() => {
  const PG = window.PG_Store; if (!PG) return;
  const make = (css) => { const e = document.createElement("div"); e.style.cssText = "position:fixed;z-index:62;display:none;" + css; document.body.append(e); return e; };
  const cross = make("left:50%;top:50%;transform:translate(-50%,-50%);color:#fff;font:28px monospace;text-shadow:0 0 3px #000;pointer-events:none");
  cross.textContent = "+";
  const fire = make("right:130px;bottom:calc(20px + env(safe-area-inset-bottom,0px));padding:16px 20px;border-radius:50px;background:#a22;color:#fff;font:bold 16px Tahoma;direction:rtl;user-select:none;touch-action:none");
  let last = 0, audio;
  function bang() {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const b = audio.createBuffer(1, audio.sampleRate * 0.15, audio.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
    const s = audio.createBufferSource(); s.buffer = b; s.connect(audio.destination); s.start();
  }
  const ammo = () => (PG.inv.ammo || 0) + 24 * (PG.inv.ammo_box || 0);
  // أقرب حيوان مرسوم إلى علامة التصويب
  function aimed() {
    const L = window.PG_STORE_LAYOUT, c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw));
    let id, best = 130;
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
  window.PG_Shoot = (target) => {
    if (performance.now() - last < 500 || !PG.camera || !PG.T || !PG.conn) return; last = performance.now();
    const v = new PG.T.Vector3(); PG.camera.getWorldDirection(v);
    if (ammo()) { bang(); cross.style.color = "#fc3"; setTimeout(() => (cross.style.color = "#fff"), 100); }
    PG.conn.send({ t: "store.shoot", target, dx: v.x, dz: v.z, rid: Date.now().toString(36) + Math.random().toString(36).slice(2, 8) });
  };
  setInterval(() => {
    const on = !!PG.hand && PG.hand() === "pistol";
    cross.style.display = fire.style.display = on ? "block" : "none";
    if (on) fire.textContent = "إطلاق (" + ammo() + ")"; fire.dataset.move = "fire";
  }, 200);
})();
