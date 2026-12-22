(() => {
  const PG = window.PG_Store; if (!PG) return;
  const b = document.createElement("button"); let vid, act;
  b.dataset.move = "cargo"; b.textContent = "الحيوانات";
  b.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(20px + env(safe-area-inset-bottom,0px));z-index:61;display:none;font:bold 15px Tahoma;direction:rtl;padding:12px 16px;border-radius:10px";
  b.onclick = () => PG.conn && PG.conn.send({ t: "store.cargo", act, vid });
  document.body.append(b);
  setInterval(() => {
    const V = window.PG_Veh, d = PG.data?.pickup; let show = false;
    if (V?.ents && d && PG.pos && !V.driving) {
      let best = 5.5;
      for (const e of V.ents.values()) {
        const n = Math.hypot(e.root.position.x - PG.pos.x, e.root.position.z - PG.pos.z), count = d.cargo?.[e.id] || 0;
        if (n < best && (d.held || count)) { best = n; vid = e.id; act = d.held ? "load" : "unload"; b.textContent = d.held ? "حمّل الحيوان" : `أنزل حيواناً (${count})`; show = true; }
      }
    }
    b.style.display = show ? "block" : "none";
  }, 300);
})();
