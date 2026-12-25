(() => {
  const PG = window.PG_Store; if (!PG) return;
  let on = false, dist = 1.2, yaw = 0, h = 0, tilt = 0, ghost, off = { x: 0, z: 0 }, valid = true;
  const btn = (text, fn, css = "") => { const b = document.createElement("button"); b.textContent = text; b.style.cssText = "min-width:48px;min-height:44px;margin:3px;border-radius:10px;font:bold 16px Tahoma;" + css; b.onclick = fn; return b; };
  const open = btn("وضع", () => { if (window.PG_BuildHands) return window.PG_BuildHands.place(); on = true; h = tilt = 0; }, "position:fixed;right:130px;bottom:calc(200px + env(safe-area-inset-bottom,0px));z-index:61;display:none;padding:8px 18px");
  open.dataset.move = "place";
  const bar = document.createElement("div");
  bar.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:70;display:none;direction:ltr;width:max-content;max-width:min(96vw,420px);text-align:center";
  const carried = () => PG.data?.pickup?.boxes?.find((b) => b.carried);
  function confirm() {
    if (!valid || !PG.conn) return;
    const box = carried(), at = { off, yaw, h, tilt };
    PG.conn.send(box ? { t: "store.box", act: "drop", box: box.id, rid: Date.now().toString(36) + "p", ...at } : { t: "store.dropTool", ...at });
    on = false;
  }
  bar.append(btn("▲", () => (dist = Math.min(3.2, dist + 0.25))), btn("▼", () => (dist = Math.max(0.6, dist - 0.25))), btn("⟲", () => (yaw += Math.PI / 8)), btn("⟳", () => (yaw -= Math.PI / 8)), btn("رفع", () => (h = Math.min(2, h + 0.1))), btn("خفض", () => (h = Math.max(0, h - 0.1))), btn("إمالة", () => (tilt += Math.PI / 12)), btn("قلب", () => (tilt += Math.PI)), btn("استواء", () => (h = tilt = 0)), btn("✓", confirm, "background:#2a7;color:#fff"), btn("✕", () => (on = false), "background:#a22;color:#fff"));
  document.body.append(open, bar);
  setInterval(() => {
    const holding = !!(carried() || PG.hand?.());
    if (!holding) on = false;
    open.style.display = (holding || window.PG_BuildHands) && !on ? "block" : "none"; bar.style.display = on ? "block" : "none";
    if (ghost) ghost.visible = on;
    if (!on || !PG.T || !PG.camera || !PG.worldGroup || !PG.pos) return;
    const T = PG.T;
    if (!ghost) { ghost = new T.Mesh(new T.BoxGeometry(0.6, 0.4, 0.35), new T.MeshBasicMaterial({ transparent: true, opacity: 0.45, depthWrite: false })); PG.worldGroup.add(ghost); }
    const v = new T.Vector3(); PG.camera.getWorldDirection(v); const l = Math.hypot(v.x, v.z) || 1;
    off = { x: (v.x / l) * dist, z: (v.z / l) * dist };
    const x = PG.pos.x + off.x, z = PG.pos.z + off.z;
    valid = !(PG.colliders || []).some((c) => Math.abs(x - c.x) < c.hw + 0.2 && Math.abs(z - c.z) < c.hd + 0.2);
    ghost.visible = true; ghost.material.color.set(valid ? 0x33dd66 : 0xdd3333);
    ghost.position.set(x, (PG.heightFn ? PG.heightFn(x, z) : 0) + 0.22 + h, z); ghost.rotation.set(tilt, yaw, 0, "YXZ");
  }, 80);
})();
