(() => {
  const PG = window.PG_Store; if (!PG) return;
  const make = (css) => { const e = document.createElement("div"); e.style.cssText = "position:fixed;z-index:62;display:none;" + css; document.body.append(e); return e; };
  const cross = make("left:50%;top:50%;transform:translate(-50%,-50%);color:#fff;font:28px monospace;text-shadow:0 0 3px #000;pointer-events:none");
  cross.textContent = "+";
  const fire = make("right:16px;bottom:calc(315px + env(safe-area-inset-bottom,0px));padding:16px 20px;border-radius:50px;background:#a22;color:#fff;font:bold 16px Tahoma;direction:rtl;user-select:none;touch-action:none");
  let last = 0, audio;
  function bang() {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const b = audio.createBuffer(1, audio.sampleRate * 0.15, audio.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
    const s = audio.createBufferSource(); s.buffer = b; s.connect(audio.destination); s.start();
  }
  const ammo = () => (PG.inv.ammo || 0) + 24 * (PG.inv.ammo_box || 0);
  fire.onpointerdown = (e) => {
    e.preventDefault(); e.stopPropagation();
    if (performance.now() - last < 500 || !PG.camera || !PG.T || !PG.conn) return; last = performance.now();
    const v = new PG.T.Vector3(); PG.camera.getWorldDirection(v);
    if (ammo()) { bang(); cross.style.color = "#fc3"; setTimeout(() => (cross.style.color = "#fff"), 100); }
    PG.conn.send({ t: "store.shoot", dx: v.x, dz: v.z, rid: Date.now().toString(36) + Math.random().toString(36).slice(2, 8) });
  };
  setInterval(() => {
    const on = !!PG.hand && PG.hand() === "pistol";
    cross.style.display = fire.style.display = on ? "block" : "none";
    if (on) fire.textContent = "إطلاق (" + ammo() + ")";
  }, 200);
})();
