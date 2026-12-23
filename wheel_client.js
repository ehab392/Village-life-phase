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
      ...[["egg_basket", "سلة البيض", "🧺"], ["meat_cooler", "حافظة اللحوم", "🧊"], ["jerrycan", "الجركل", "⛽"]].map(([box, name, icon]) => ({ box, name, icon, own: inv[box] > 0 })), { edit: true, name: "تخصيص الأزرار", icon: "⚙️", own: true }, { name: "المعول", icon: "⛏️" }, { name: "المجرفة", icon: "🥄" }];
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
    if (choose && it?.edit) return setEdit(true);
    if (it?.box) { if (choose && it.own) PG.conn?.send({ t: "store.box", act: "take", item: it.box, rid: Date.now().toString(36) + "w" }); return; }
    if (choose && it?.own && PG.conn) PG.conn.send({ t: "store.hold", item: it.id });
  }
  const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
  // تخصيص مواضع الأزرار الإضافية (تُحفظ على هذا الجهاز)
  let saved = {}, edit = false, drag;
  try { saved = JSON.parse(localStorage.getItem("vls_buttons")) || {}; } catch {}
  const style = document.createElement("style");
  style.textContent = "body.pg-edit [data-move]{display:block!important;outline:3px dashed #fc3;touch-action:none}";
  const done = document.createElement("button");
  done.textContent = "تم"; done.style.cssText = "position:fixed;left:50%;top:40%;z-index:9999;display:none;padding:12px 28px;font:bold 16px Tahoma;border-radius:10px";
  done.onclick = () => setEdit(false);
  document.head.append(style); document.body.append(done);
  function setEdit(on) { edit = on; document.body.classList.toggle("pg-edit", on); done.style.display = on ? "block" : "none"; }
  const place = (el, p) => { for (const [k, v] of [["left", p.x * 100 + "%"], ["top", p.y * 100 + "%"], ["right", "auto"], ["bottom", "auto"], ["transform", "none"]]) el.style.setProperty(k, v); };
  setInterval(() => { for (const el of document.querySelectorAll("[data-move]")) if (saved[el.dataset.move]) place(el, saved[el.dataset.move]); }, 500);
  addEventListener("pointerdown", (e) => {
    const el = edit && e.target.closest?.("[data-move]"); if (!el) return;
    stop(e); const r = el.getBoundingClientRect(); drag = { el, id: e.pointerId, dx: e.clientX - r.left, dy: e.clientY - r.top };
  }, true);
  addEventListener("pointermove", (e) => {
    if (!drag || e.pointerId !== drag.id) return; stop(e);
    const { el } = drag, x = Math.min(innerWidth - el.offsetWidth, Math.max(0, e.clientX - drag.dx)), y = Math.min(innerHeight - el.offsetHeight, Math.max(0, e.clientY - drag.dy));
    saved[el.dataset.move] = { x: x / innerWidth, y: y / innerHeight }; place(el, saved[el.dataset.move]);
  }, true);
  for (const type of ["pointerup", "pointercancel"]) addEventListener(type, () => {
    if (!drag) return; drag = null;
    try { localStorage.setItem("vls_buttons", JSON.stringify(saved)); } catch {}
  }, true);
  addEventListener("click", (e) => { if (edit && e.target.closest?.("[data-move]")) stop(e); }, true);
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
    if (timer) { // الضغطة القصيرة لا تفعل شيئاً
      clearTimeout(timer); timer = 0; stop(e);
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
