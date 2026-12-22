(() => {
  const PG = window.PG_Store; if (!PG) return;
  let timer, open = false, center, items = [], sel = -1, pass = false, pid, key = false, vx = 0, vy = 0;
  const ui = document.createElement("div");
  ui.style.cssText = "position:fixed;z-index:2147483000;display:none;width:240px;height:240px;border-radius:50%;background:#111e;pointer-events:none;font:13px Tahoma;color:#fff;direction:rtl;text-align:center";
  document.body.append(ui);
  const list = () => {
    const inv = PG.inv || {}, h = window.PG_HOLD || {};
    return [{ id: null, name: "يد فارغة", icon: "✋", own: true },
      ...Object.entries(h).map(([id, d]) => ({ id, name: d.name, icon: d.icon, own: inv[id] > 0 })),
      { name: "المعول", icon: "⛏️" }, { name: "المجرفة", icon: "🥄" }, { name: "الجركل", icon: "⛽" }];
  };
  function draw() {
    const it = items[sel], inv = PG.inv || {};
    ui.replaceChildren(...items.map((x, i) => {
      const e = document.createElement("div"), a = (i / items.length) * 2 * Math.PI;
      e.textContent = x.icon; e.dataset.i = i;
      e.style.cssText = `position:absolute;left:${102 + 90 * Math.sin(a)}px;top:${102 - 90 * Math.cos(a)}px;width:36px;height:36px;line-height:36px;font-size:22px;border-radius:50%;opacity:${x.own ? 1 : 0.25};background:${i === sel ? "#e8a020" : "#333"}`;
      return e;
    }));
    const c = document.createElement("div"); c.style.cssText = "position:absolute;inset:95px 45px";
    c.textContent = it ? it.name + (it.id === "pistol" ? ` — ${(inv.ammo || 0) + 24 * (inv.ammo_box || 0)} طلقة` : "") + (it.own ? "" : " (غير متوفرة)") : "اسحب للاختيار";
    ui.append(c);
  }
  function show(x, y) {
    open = true; items = list(); sel = -1; vx = vy = 0;
    center = { x: Math.min(innerWidth - 124, Math.max(124, x)), y: Math.min(innerHeight - 124, Math.max(124, y)) };
    ui.style.left = center.x - 120 + "px"; ui.style.top = center.y - 120 + "px"; ui.style.display = "block"; draw();
  }
  function aim(dx, dy) {
    const n = items.length, i = Math.hypot(dx, dy) < 35 ? -1 : (Math.round(Math.atan2(dx, -dy) / (2 * Math.PI / n)) + n) % n;
    if (i !== sel) { sel = i; draw(); }
  }
  function close(choose) {
    const it = items[sel]; open = false; ui.style.display = "none";
    if (choose && it?.own && PG.conn) PG.conn.send({ t: "store.hold", item: it.id });
  }
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  addEventListener("pointerdown", (e) => {
    const b = e.target.closest?.("#btn-inv"); if (!b || pass) return;
    stop(e); pid = e.pointerId;
    const r = b.getBoundingClientRect();
    timer = setTimeout(() => { timer = 0; show(r.left + r.width / 2, r.top + r.height / 2); }, 300);
  }, true);
  addEventListener("pointermove", (e) => {
    if (key && open) { if (document.pointerLockElement) { vx += e.movementX; vy += e.movementY; aim(vx, vy); } else aim(e.clientX - center.x, e.clientY - center.y); }
    else if (open && e.pointerId === pid) { stop(e); aim(e.clientX - center.x, e.clientY - center.y); }
  }, true);
  const release = (e) => {
    if (e.pointerId !== pid) return; pid = null;
    if (timer) { // ضغطة قصيرة: تفتح الحقيبة كما كانت
      clearTimeout(timer); timer = 0;
      const b = document.getElementById("btn-inv");
      if (e.type === "pointerup") { pass = true; for (const t of ["pointerdown", "pointerup"]) b.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: e.pointerId })); pass = false; }
    } else if (open) { stop(e); close(e.type === "pointerup"); }
  };
  addEventListener("pointerup", release, true); addEventListener("pointercancel", release, true);
  addEventListener("keydown", (e) => {
    const b = document.getElementById("btn-inv");
    if (e.code === "Escape" && open) return close(false);
    if (e.code !== "KeyQ" || e.repeat || open || /INPUT|TEXTAREA/.test(e.target.tagName) || !b?.offsetParent) return;
    key = true; show(innerWidth / 2, innerHeight / 2);
  });
  addEventListener("keyup", (e) => { if (e.code === "KeyQ" && key) { key = false; if (open) close(true); } });
  addEventListener("blur", () => { key = false; if (open) close(false); });
})();
