/* كتاب البناء — العميل: الكتاب، المعاينة، المخطط الشفاف، المراحل، الأبواب، نقاط الاتصال. يلتف على PG_Store فقط. */
(function () {
  "use strict";
  const S = window.PG_Store; if (!S) return;
  const B = (window.PG_Book = { sites: [], net: [], have: {}, conn: null, cfg: null, geo: null, ghost: null });
  let T = null, root = null;
  const $ = (tag, css, text, on) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (text != null) e.textContent = text; if (on) e.onclick = on; return e; };
  const BTN = "border:0;border-radius:10px;padding:10px 14px;min-height:44px;font:700 15px Tahoma;color:#fff;background:#2e7d46;cursor:pointer";
  const item = (id) => B.cfg.items.find((i) => i.id === id);
  const toWorld = (s, x, z) => ({ x: s.x + x * Math.cos(s.yaw) + z * Math.sin(s.yaw), z: s.z - x * Math.sin(s.yaw) + z * Math.cos(s.yaw) });
  const ground = (x, z) => (S.heightFn ? S.heightFn(x, z) : 0);
  const send = (m) => B.conn && B.conn.send(m);
  const ready = Promise.all(["build_book_config.json", "book_assets/geometry.json"].map((u) => fetch(u).then((r) => r.json()))).then(([c, g]) => { B.cfg = c; B.geo = g; });

  /* ---------- الواجهة ---------- */
  const UI = $("div", "position:fixed;inset:0;z-index:60;display:none;background:#000a;direction:rtl;font-family:Tahoma");
  const win = $("div", "position:absolute;inset:3vh 3vw;background:#f3e9d2;color:#2b1d0e;border-radius:14px;display:flex;flex-direction:column;overflow:hidden;border:5px solid #6b4a2b");
  const tabs = $("div", "display:flex;gap:6px;overflow-x:auto;padding:8px;background:#6b4a2b;flex:none"), grid = $("div", "flex:1;overflow:auto;padding:10px;display:grid;gap:10px;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));align-content:start");
  UI.append(win); win.append(tabs, grid);
  const openBtn = $("button", BTN + ";position:fixed;z-index:55;left:10px;top:38%", "📘 البناء", () => toggle());
  const bar = $("div", "position:fixed;z-index:56;left:50%;transform:translateX(-50%);bottom:110px;display:none;gap:6px;direction:rtl;flex-wrap:wrap;justify-content:center;width:max-content;max-width:96vw");
  const note = $("div", "width:100%;text-align:center;color:#fff;text-shadow:0 1px 3px #000;font:700 14px Tahoma");
  const panel = $("div", "position:fixed;z-index:54;right:10px;top:22%;display:none;direction:rtl;background:#1d1a14e6;color:#fff;border-radius:12px;padding:10px;font:14px/1.8 Tahoma;width:210px;max-height:55vh;overflow:auto");
  let cat = null;
  function toggle(open = UI.style.display === "none") {
    if (!B.cfg || (open && document.getElementById("hud")?.hidden)) return;
    UI.style.display = open ? "block" : "none"; if (!open) return;
    if (B.ghost) cancel(); cat = cat || B.cfg.categories[0][0]; render(); send({ t: "book.sync" });
  }
  function render() {
    tabs.replaceChildren($("button", BTN + ";background:#b33;position:sticky;right:0", "✕", () => toggle(false)), ...B.cfg.categories.map(([id, name, icon]) => $("button", BTN + ";white-space:nowrap;background:" + (id === cat ? "#d18b1f" : "#8a6a45"), icon + " " + name, () => { cat = id; render(); })));
    grid.replaceChildren(...B.cfg.items.filter((i) => i.category === cat).map((i) => {
      const c = $("div", "background:#fff8;border:2px solid #b8955f;border-radius:10px;padding:8px;display:flex;flex-direction:column;gap:5px");
      const img = $("img", "width:100%;aspect-ratio:4/3;object-fit:contain;background:#ddd3bb;border-radius:8px"); img.src = "book_assets/thumbs/" + i.id + ".webp"; img.alt = i.name; img.onerror = () => (img.style.visibility = "hidden");
      const ok = !!(i.cost && B.geo[i.id]);
      const need = !B.geo[i.id] ? "المجسم غير متوفر" : !i.cost ? "المتطلبات غير محددة بعد" : Object.entries(i.cost).map(([m, n]) => `${B.cfg.materials[m].name}: ${n}`).join("\n");
      const pick = $("button", BTN + ";margin-top:auto" + (ok ? "" : ";background:#999"), ok ? "اختيار" : "مقفل", () => select(i.id)); pick.disabled = !ok; pick.dataset.item = i.id;
      c.append(img, $("b", "", i.name), $("small", "", i.desc), $("small", "white-space:pre-line;color:#7a4b00", need), pick);
      return c;
    }));
  }

  /* ---------- المجسمات ---------- */
  const load = (url) => S._instantiate(url, T);
  const RANK = [/found|footing|floor|leg|frame|base|step/i, /wall|column|post|structure|timber/i, /upper|\buf/i, /beam|balcony|rail|porch/i, /roof|lid|gable/i, /chimney/i, /door|window|shutter|gate/i];
  const ghostMat = (hex) => new T.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.28, depthWrite: false, side: T.DoubleSide });
  async function makeModel(id, ghost) {
    const url = "book_assets/" + id + (ghost && item(id).blueprint ? "_Blueprint" : "") + ".glb";
    const { scene } = await load(url); scene.updateMatrixWorld(true);
    const meshes = []; scene.traverse((o) => { if (!o.isMesh) return; let names = "", p = o; while (p) { names += " " + p.name; p = p.parent; } const k = RANK.findIndex((r) => r.test(names)); meshes.push({ o, k: k < 0 ? RANK.length : k, y: new T.Box3().setFromObject(o).min.y, mat: o.material }); });
    meshes.sort((a, b) => a.k - b.k || a.y - b.y);
    return { scene, meshes };
  }
  function pivots(model, id) {
    const out = {};
    const add = (name, spec, spinCentre) => {
      let n = null; model.scene.traverse((o) => { if (!n && o.name === name) n = o; }); if (!n) return;
      model.scene.updateMatrixWorld(true);
      const piv = new T.Group(), at = spec.pivot ? new T.Vector3(...spec.pivot) : spinCentre ? new T.Box3().setFromObject(n).getCenter(new T.Vector3()) : n.getWorldPosition(new T.Vector3());
      piv.position.copy(n.parent.worldToLocal(at)); n.parent.add(piv); piv.updateMatrixWorld(true); piv.attach(n); out[name] = { piv, spec };
    };
    for (const d of B.geo[id].doors) add(d.node, d);
    const sp = item(id).spin; if (sp) add(sp.node, sp, true);
    return out;
  }

  /* ---------- المباني في العالم ---------- */
  const objs = new Map();
  function label() {
    const c = document.createElement("canvas"); c.width = 512; c.height = 256;
    const tex = new T.CanvasTexture(c), sp = new T.Sprite(new T.SpriteMaterial({ map: tex, depthWrite: false })); sp.scale.set(2.6, 1.3, 1); return { sp, c, tex, text: "" };
  }
  function setLabel(l, lines) {
    const text = lines.map((x) => x[0]).join("|"); if (text === l.text) return; l.text = text;
    const x = l.c.getContext("2d"); x.clearRect(0, 0, 512, 256); x.fillStyle = "#000b"; x.fillRect(0, 0, 512, lines.length * 52 + 16);
    x.textAlign = "center"; x.direction = "rtl"; x.font = "bold 34px Tahoma"; lines.forEach(([t, col], i) => { x.fillStyle = col; x.fillText(t, 256, 48 + i * 52); }); l.tex.needsUpdate = true;
  }
  const allSites = () => [...B.sites.map((s) => ({ ...s, key: s.id, own: true })), ...B.net.flatMap((n) => n.sites.map((s) => ({ ...s, key: n.owner + ":" + s.id, own: false })))];
  async function create(key, s) {
    const rec = { grp: new T.Group(), site: s, ready: false }; objs.set(key, rec); root.add(rec.grp);
    try {
      const solid = await makeModel(s.item, false), ghost = await makeModel(s.item, true);
      const gm = ghostMat(0x4db8ff); for (const m of ghost.meshes) m.o.material = gm;
      Object.assign(rec, { solid, ghost, piv: pivots(solid, s.item), label: label(), ready: true });
      rec.label.sp.position.set(0, B.geo[s.item].max[1] + 1, 0); rec.grp.add(solid.scene, ghost.scene, rec.label.sp);
      if (item(s.item).endPost) { const e = await load("book_assets/" + s.item + "_EndPost.glb"); e.scene.position.x = 2; rec.end = e.scene; rec.grp.add(e.scene); }
      update(rec);
    } catch (e) { console.warn("[book] model failed", s.item, e); }
  }
  function update(rec) {
    if (!rec.ready) return;
    const s = rec.site, it = item(s.item), cost = it.cost || {};
    rec.grp.position.set(s.x, s.y, s.z); rec.grp.rotation.y = s.yaw;
    const need = Object.values(cost).reduce((a, b) => a + b, 0), got = Object.keys(cost).reduce((a, m) => a + (s.got[m] || 0), 0);
    const n = s.done ? rec.solid.meshes.length : Math.min(rec.solid.meshes.length - 1, Math.floor((got / (need || 1)) * rec.solid.meshes.length));
    rec.built = n; rec.solid.meshes.forEach((m, i) => (m.o.visible = i < n));
    rec.ghost.scene.visible = !s.done; rec.label.sp.visible = !s.done;
    if (!s.done) setLabel(rec.label, [[it.name, "#ffd76a"], ...Object.entries(cost).map(([m, c]) => [`${B.cfg.materials[m].name}: ${s.got[m] || 0} / ${c}`, (s.got[m] || 0) >= c ? "#8be28b" : (B.have[m] || 0) > 0 ? "#fff" : "#ff8a8a"])]);
    if (rec.end) { const e = toWorld(s, 2, 0); rec.end.visible = !allSites().some((o) => o.key !== s.key && o.item.startsWith("WoodFence") && Math.hypot(o.x - e.x, o.z - e.z) < 0.1); }
  }
  function colliders() {
    for (let i = S.colliders.length - 1; i >= 0; i--) if (S.colliders[i].book) S.colliders.splice(i, 1);
    for (const s of allSites()) {
      if (!s.done || !B.geo[s.item]) continue;
      for (const [cx, cz, hw, hd, door] of B.geo[s.item].boxes) {
        if (door && s.doors[door]) continue;
        // تقسيم الجدار الطويل لقطع صغيرة حتى يبقى التصادم دقيقاً مع أي دوران
        const nx = Math.max(1, Math.ceil(hw / 0.25)), nz = Math.max(1, Math.ceil(hd / 0.25)), a = hw / nx, b = hd / nz, c = Math.abs(Math.cos(s.yaw)), q = Math.abs(Math.sin(s.yaw));
        for (let i = 0; i < nx; i++) for (let k = 0; k < nz; k++) {
          if (i > 0 && i < nx - 1 && k > 0 && k < nz - 1) continue;
          const p = toWorld(s, cx - hw + a * (2 * i + 1), cz - hd + b * (2 * k + 1));
          S.colliders.push({ x: p.x, z: p.z, hw: a * c + b * q, hd: a * q + b * c, book: true });
        }
      }
    }
  }
  function sync() {
    if (!T || !B.cfg) return;
    const list = allSites(), keys = new Set(list.map((s) => s.key));
    for (const [k, r] of objs) if (!keys.has(k)) { root.remove(r.grp); objs.delete(k); }
    for (const s of list) { const r = objs.get(s.key); if (r) { r.site = s; update(r); } else create(s.key, s); }
    colliders();
  }

  /* ---------- وضع المعاينة ---------- */
  async function select(id) {
    toggle(false);
    if (!T || !S.pos || !S.camera) return;
    const g = (B.ghost = { item: id, yaw: 0, dist: 0, grp: new T.Group(), snap: null, turned: false });
    const v = new T.Vector3(); S.camera.getWorldDirection(v);
    g.yaw = Math.round(Math.atan2(-v.x, -v.z) / (Math.PI / 12)) * (Math.PI / 12);   // واجهة المبنى نحو اللاعب
    const d = B.geo[id]; g.dist = Math.max(2.5, Math.max(d.max[0], d.max[2]) + 2);
    showBar();
    const m = await makeModel(id, true); if (B.ghost !== g) return;
    g.mat = ghostMat(0x46e07a); for (const x of m.meshes) x.o.material = g.mat;
    g.grp.add(m.scene); root.add(g.grp); g.ready = true;
  }
  function pose(g) {
    const v = new T.Vector3(); S.camera.getWorldDirection(v); const l = Math.hypot(v.x, v.z) || 1;
    const ax = S.pos.x + (v.x / l) * g.dist, az = S.pos.z + (v.z / l) * g.dist, it = item(g.item), fence = !!it.tags?.includes("fence");
    let best = null;
    for (const p of B.sites) (item(p.item)?.sockets || []).forEach((sk, i) => {
      if (!sk.accepts.some((t) => it.tags?.includes(t)) || B.sites.some((o) => o.parent === p.id && o.socket === i)) return;
      const w = toWorld(p, sk.x, sk.z), back = sk.back || 0, base = p.yaw + sk.yaw;
      const at = (yaw) => ({ x: w.x - back * Math.cos(yaw), z: w.z + back * Math.sin(yaw), yaw });
      // السياج: نقارن منتصف القطعة بموضع التصويب بنطاق ضيق حتى يمكن وضع سياج موازٍ قريب
      const ref = fence ? toWorld(at(base), 1, 0) : w, dd = Math.hypot(ref.x - ax, ref.z - az);
      if (dd >= (fence ? 1.2 : 3.5) || (best && dd >= best.dd)) return;
      const q = at(sk.freeYaw && g.turned ? g.yaw : base);
      if (fence) { const c = toWorld(q, 1, 0); if (B.sites.some((o) => { if (!item(o.item)?.tags?.includes("fence")) return false; const e = toWorld(o, 1, 0); return Math.hypot(c.x - e.x, c.z - e.z) < 0.5; })) return; }
      best = { dd, ...q, y: p.y, parent: p.id, socket: i };
    });
    if (best) return best;
    const x = fence ? ax - Math.cos(g.yaw) : ax, z = fence ? az + Math.sin(g.yaw) : az;
    const d = B.geo[g.item], ys = [ground(x, z)];
    for (const fx of [d.min[0], d.max[0]]) for (const fz of [d.min[2], d.max[2]]) { const w = toWorld({ x, z, yaw: g.yaw }, fx, fz); ys.push(ground(w.x, w.z)); }
    return { x, z, yaw: g.yaw, y: Math.max(...ys), slope: Math.max(...ys) - Math.min(...ys) };
  }
  function showBar() {
    const step = Math.PI / 12, turn = (k) => () => { const g = B.ghost; if (!g) return; if (g.p) g.yaw = g.p.yaw; g.yaw += k * step; g.turned = true; };
    bar.replaceChildren(note, $("button", BTN, "⟲ تدوير", turn(1)), $("button", BTN, "تدوير ⟳", turn(-1)), $("button", BTN, "▲ أبعد", () => B.ghost && (B.ghost.dist += 0.5)), $("button", BTN, "▼ أقرب", () => B.ghost && (B.ghost.dist = Math.max(1.5, B.ghost.dist - 0.5))), $("button", BTN + ";background:#d18b1f", "✔ تأكيد", confirm), $("button", BTN + ";background:#b33", "✕ إلغاء", cancel));
    note.textContent = "وجّه الكاميرا أو امشِ لتحريك المجسم"; bar.style.display = "flex";
  }
  function cancel() { if (B.ghost) root.remove(B.ghost.grp); B.ghost = null; bar.style.display = "none"; }
  function confirm() {
    const g = B.ghost; if (!g || !g.ready || !g.p) return;
    if (g.p.parent == null && g.p.slope > 1.2) return (note.textContent = "الأرض مائلة كثيراً هنا، اختر مكاناً أكثر استواءً");
    g.sent = true; send({ t: "book.place", item: g.item, x: +g.p.x.toFixed(3), y: +g.p.y.toFixed(3), z: +g.p.z.toFixed(3), yaw: +g.p.yaw.toFixed(3), parent: g.p.parent ?? null, socket: g.p.socket ?? null });
  }

  /* ---------- لوحة المبنى القريب ---------- */
  let panelKey = "";
  function updatePanel() {
    let best = null, bd = 4;
    if (S.pos && !B.ghost && UI.style.display === "none") for (const s of B.sites) {
      const d = B.geo[s.item]; if (!d) continue;
      const dx = S.pos.x - s.x, dz = S.pos.z - s.z, c = Math.cos(s.yaw), q = Math.sin(s.yaw), lx = dx * c - dz * q, lz = dx * q + dz * c;
      const dist = Math.hypot(Math.max(d.min[0] - lx, 0, lx - d.max[0]), Math.max(d.min[2] - lz, 0, lz - d.max[2]));
      if (dist < bd) { bd = dist; best = s; }
    }
    const key = best ? JSON.stringify([best, B.have]) : ""; if (key === panelKey) return; panelKey = key;
    panel.style.display = best ? "block" : "none"; if (!best) return;
    const it = item(best.item), kids = [$("b", "color:#ffd76a", it.name)];
    if (!best.done) {
      for (const [m, c] of Object.entries(it.cost)) { const g = best.got[m] || 0; kids.push($("div", "color:" + (g >= c ? "#8be28b" : "#fff"), `${B.cfg.materials[m].name}: ${g} / ${c}`), $("small", "display:block;color:#bbb", g >= c ? "مكتملة" : `الناقص ${c - g} • الموجود معك ${B.have[m] || 0}`)); }
      kids.push($("button", BTN + ";width:100%", "➕ إضافة المواد (H)", () => send({ t: "book.deposit", id: best.id })), $("button", BTN + ";width:100%;margin-top:6px;background:#855", "إزالة المخطط", () => send({ t: "book.remove", id: best.id })));
    } else for (const d of B.geo[best.item].doors) kids.push($("button", BTN + ";width:100%;margin-top:6px", (best.doors[d.node] ? "إغلاق " : "فتح ") + d.node.replace(/_/g, " "), () => send({ t: "book.door", id: best.id, node: d.node })));
    if (best.done) {                                             // الهدم بلمستين حتى لا يحدث خطأً
      let armed = 0;
      const del = $("button", BTN + ";width:100%;margin-top:6px;background:#855", "هدم المبنى", () => {
        if (Date.now() - armed < 3000) return send({ t: "book.remove", id: best.id, demolish: true });
        armed = Date.now(); del.textContent = "المس مرة أخرى للتأكيد"; setTimeout(() => (del.textContent = "هدم المبنى"), 3000);
      });
      kids.push(del);
    }
    panel.replaceChildren(...kids);
  }
  window.addEventListener("keydown", (e) => {
    if (e.repeat || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || "")) return;
    if (e.code === "KeyB") toggle();
    else if (e.code === "Escape") { if (B.ghost) cancel(); else if (B.cfg) toggle(false); }
    else if (e.code === "Enter" && B.ghost) confirm();
    else if (e.code === "KeyR" && B.ghost) { if (B.ghost.p) B.ghost.yaw = B.ghost.p.yaw; B.ghost.yaw += (e.shiftKey ? -1 : 1) * Math.PI / 12; B.ghost.turned = true; }
    else if (e.code === "KeyH" && panel.style.display !== "none") panel.querySelector("button")?.click();
  });

  /* ---------- الربط ---------- */
  function frame() {
    requestAnimationFrame(frame);
    if (!T || !B.cfg) return;
    const g = B.ghost;
    if (g && g.ready && S.pos && S.camera) { g.p = pose(g); g.grp.position.set(g.p.x, g.p.y, g.p.z); g.grp.rotation.y = g.p.yaw; const bad = !g.p.parent && g.p.slope > 1.2; g.mat.color.setHex(bad ? 0xff4d4d : g.p.parent ? 0xffd23f : 0x46e07a); }
    for (const r of objs.values()) {
      if (!r.ready || !r.piv) continue;
      for (const [name, { piv, spec }] of Object.entries(r.piv)) {
        if (spec.deg === undefined) { if (r.site.done) piv.rotation[spec.axis] += 0.02; continue; }
        const want = r.site.doors[name] ? (spec.deg * Math.PI) / 180 : 0; piv.rotation[spec.axis] += (want - piv.rotation[spec.axis]) * 0.15;
      }
    }
  }
  const prevAttach = S.attach;
  S.attach = function (group, three) { if (prevAttach) prevAttach.apply(S, arguments); T = three; root = new T.Group(); group.add(root); ready.then(sync); };
  const prevNet = S.onNet;
  S.onNet = function (l) {
    if (l && (l.t === "book" || l.t === "booknet")) return ready.then(() => { if (l.t === "book") { B.sites = l.sites; B.have = l.have; } else B.net = l.list; sync(); });
    return prevNet && prevNet.apply(S, arguments);
  };
  const prevHook = S.hook;
  S.hook = function (conn) { const fresh = B.conn !== conn; if (prevHook) prevHook.apply(S, arguments); if (fresh) { B.conn = conn; try { conn.send({ t: "book.sync" }); } catch { B.conn = null; } } };
  const prevRes = S.onResult;
  S.onResult = function (l) {
    if (prevRes) prevRes.apply(S, arguments);
    if (B.ghost && B.ghost.sent) { B.ghost.sent = false; if (l.ok) cancel(); else note.textContent = l.message; }
  };
  document.body.append(UI, openBtn, bar, panel);
  const hud = document.getElementById("hud"), inWorld = () => !hud || !hud.hidden;
  const showButton = () => { const on = inWorld(); openBtn.style.display = on ? "" : "none"; if (!on) { UI.style.display = "none"; panel.style.display = "none"; panelKey = ""; if (B.ghost) cancel(); } };
  if (hud) new MutationObserver(showButton).observe(hud, { attributes: true, attributeFilter: ["hidden"] });
  showButton();
  setInterval(() => B.cfg && T && updatePanel(), 250);
  frame();
  B.open = toggle; B.select = select; B.confirm = confirm; B.objects = objs;
})();
