"use strict";
/* map_nav.js — تطوير خريطة العالم (المرحلتان 1 و2) دون استبدال الخريطة الحالية.
   يُربَط بها عبر نقاط ربط صغيرة في index.html داخل PG_createMap:
     PG_MapX.bindMap({...})  تسليم دوال الخريطة (إغلاق/لاعب/اسم المنطقة)
     PG_MapX.tintBase(canvas, zones)   تلوين المناطق على خلفية الخريطة
     PG_MapX.drawRoads(ctx,sx,sz,s)    طرق بغلاف وأولويات (بديل رسم الطرق القديم)
     PG_MapX.zoneLabels(...)           أسماء المناطق بلا تداخل وحسب التكبير
     PG_MapX.draw(ctx,sx,sz,s,W,H)     أيقونات المنشآت + الوجهة + المسار
     PG_MapX.click(px,py,wx,wz)        نقر على الخريطة: منشأة أو نقطة حرة
     PG_MapX.tick(player)              كل إطار: المسافة والإرشاد وإعادة التوجيه
   المنشآت تُقرأ من بيانات اللعبة الفعلية (PG_STORE_LAYOUT / PG_DEAL_CFG / PG_FUEL_CFG / قائمة المتاجر ue)،
   والمسار من world_roads_v2.json نفسه (شبكة الطرق الحقيقية) لا خط مستقيم. */
(function () {
  const root = typeof window !== "undefined" ? window : globalThis;
  const HALF = 4096;

  /* ---------- أدوات أساسية ---------- */
  const NAV_KINDS = { main: 1, village: 1, lane: 1.05, dirt: 1.1, dirt2: 1.1, path: 3, walk: 2.5, parking: 1.6, link: 1.0 };
  const hyp = Math.hypot;

  /* ---------- شبكة الطرق + A* ---------- */
  function buildGraph(roads, opt) {
    opt = opt || {};
    const spacing = opt.spacing || 3.5, link = opt.link || 4.5, endLink = opt.endLink || 9, cell = 6;
    const X = [], Z = [], R = [], adj = [], grid = new Map();
    const key = (ix, iz) => ix * 20011 + iz;
    const addNode = (x, z, r) => {
      const id = X.length; X.push(x); Z.push(z); R.push(r); adj.push([]);
      const k = key(Math.floor(x / cell), Math.floor(z / cell));
      const a = grid.get(k); if (a) a.push(id); else grid.set(k, [id]);
      return id;
    };
    const edge = (a, b, c) => { if (a === b) return; adj[a].push(b, c); adj[b].push(a, c); };
    const ends = [];
    roads.forEach((rd, ri) => {
      const f = NAV_KINDS[rd.k]; if (!f) return;
      const p = rd.p, n = p.length / 2; if (n < 2) return;
      let prev = -1, first = -1;
      for (let i = 0; i < n; i++) {
        const x = p[i * 2], z = p[i * 2 + 1];
        if (prev >= 0) {
          const px = X[prev], pz = Z[prev], d = hyp(x - px, z - pz), m = Math.ceil(d / spacing);
          for (let j = 1; j < m; j++) { const t = j / m, id = addNode(px + (x - px) * t, pz + (z - pz) * t, ri); edge(prev, id, d / m * f); prev = id; }
          const id = addNode(x, z, ri); edge(prev, id, hyp(x - X[prev], z - Z[prev]) * f); prev = id;
        } else { prev = addNode(x, z, ri); first = prev; }
        if (i === 0 || i === n - 1) ends.push(prev);
      }
      if (rd.closed && first >= 0 && prev !== first) edge(prev, first, hyp(X[prev] - X[first], Z[prev] - Z[first]) * f);
    });
    const near = (x, z, rad, fn) => {
      const c0 = Math.floor((x - rad) / cell), c1 = Math.floor((x + rad) / cell), d0 = Math.floor((z - rad) / cell), d1 = Math.floor((z + rad) / cell);
      for (let a = c0; a <= c1; a++) for (let b = d0; b <= d1; b++) { const g = grid.get(key(a, b)); if (g) for (const id of g) fn(id); }
    };
    // وصل الطرق المتجاورة (التقاطعات): نقاط من طريقين مختلفين على بعد ≤ link
    for (let i = 0; i < X.length; i++) {
      near(X[i], Z[i], link, (j) => { if (j > i && R[j] !== R[i]) { const d = hyp(X[i] - X[j], Z[i] - Z[j]); if (d <= link) edge(i, j, d + 0.5); } });
    }
    // أطراف الطرق التي لا تلامس طريقاً آخر: أقرب نقطة في طريق آخر ضمن endLink
    for (const e of ends) {
      let has = false; for (let k = 0; k < adj[e].length; k += 2) if (R[adj[e][k]] !== R[e]) { has = true; break; }
      if (has) continue;
      let best = -1, bd = endLink;
      near(X[e], Z[e], endLink, (j) => { if (R[j] !== R[e]) { const d = hyp(X[e] - X[j], Z[e] - Z[j]); if (d < bd) { bd = d; best = j; } } });
      if (best >= 0) edge(e, best, bd + 0.5);
    }
    const comp = new Int32Array(X.length).fill(-1); let nc = 0;
    for (let s = 0; s < X.length; s++) {
      if (comp[s] >= 0) continue;
      const st = [s]; comp[s] = nc;
      while (st.length) { const u = st.pop(); const a = adj[u]; for (let k = 0; k < a.length; k += 2) { const v = a[k]; if (comp[v] < 0) { comp[v] = nc; st.push(v); } } }
      nc++;
    }
    const nearest = (x, z, maxR) => {
      let best = -1, bd = 1e18;
      for (let rad = cell; rad <= (maxR || 1200); rad *= 2) {
        near(x, z, rad, (j) => { const d = (X[j] - x) ** 2 + (Z[j] - z) ** 2; if (d < bd) { bd = d; best = j; } });
        if (best >= 0 && Math.sqrt(bd) <= rad) break;
      }
      return best < 0 ? null : { id: best, d: Math.sqrt(bd) };
    };
    return { X, Z, R, adj, comp, nComp: nc, nearest };
  }

  function astar(g, s, t) {
    if (s === t) return [s];
    if (g.comp[s] !== g.comp[t]) return null;
    const n = g.X.length, gs = new Float64Array(n).fill(Infinity), from = new Int32Array(n).fill(-1), done = new Uint8Array(n);
    const h = (i) => hyp(g.X[i] - g.X[t], g.Z[i] - g.Z[t]);
    const heap = [[h(s), s]]; gs[s] = 0;
    const push = (it) => { heap.push(it); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { let l = i * 2 + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
    while (heap.length) {
      const [, u] = pop(); if (done[u]) continue; done[u] = 1;
      if (u === t) { const path = []; for (let c = t; c !== -1; c = from[c]) path.push(c); return path.reverse(); }
      const a = g.adj[u];
      for (let k = 0; k < a.length; k += 2) { const v = a[k], nd = gs[u] + a[k + 1]; if (nd < gs[v]) { gs[v] = nd; from[v] = u; push([nd + h(v), v]); } }
    }
    return null;
  }

  /** مسار من نقطة إلى نقطة: مقطع حر إلى الطريق ← الطريق نفسه ← مقطع حر إلى الوجهة */
  function route(g, ax, az, bx, bz) {
    if (!g || !g.X.length) return { pts: [ax, az, bx, bz], road: false, len: hyp(bx - ax, bz - az), why: "no-graph" };
    const sN = g.nearest(ax, az, 2400), tN = g.nearest(bx, bz, 2400);
    if (!sN || !tN) return { pts: [ax, az, bx, bz], road: false, len: hyp(bx - ax, bz - az), why: "no-node" };
    // جرّب أقرب عدة عقد للبداية/النهاية واختر الأقصر إجمالاً
    const cands = (x, z) => {
      const out = []; const seen = new Set();
      for (const r of [8, 20, 45, 100]) {
        for (let k = 0; k < g.X.length && false; k++) { /* غير مستعمل */ }
        const c = g.nearest(x, z, r); if (c && !seen.has(c.id)) { seen.add(c.id); out.push(c); }
      }
      return out;
    };
    const ss = cands(ax, az), ts = cands(bx, bz); if (!ss.length) ss.push(sN); if (!ts.length) ts.push(tN);
    let best = null;
    for (const s of ss) for (const t of ts) {
      const p = astar(g, s.id, t.id); if (!p) continue;
      let len = 0; for (let i = 1; i < p.length; i++) len += hyp(g.X[p[i]] - g.X[p[i - 1]], g.Z[p[i]] - g.Z[p[i - 1]]);
      const tot = len + s.d * 1.6 + t.d * 1.6;     // المشي خارج الطريق أثقل
      if (!best || tot < best.tot) best = { tot, p, s, t, len };
    }
    if (!best) return { pts: [ax, az, bx, bz], road: false, len: hyp(bx - ax, bz - az), why: "disconnected" };
    const pts = [ax, az];
    for (const id of best.p) pts.push(g.X[id], g.Z[id]);
    pts.push(bx, bz);
    const dedup = [pts[0], pts[1]];
    for (let i = 2; i < pts.length; i += 2) if (hyp(pts[i] - dedup[dedup.length - 2], pts[i + 1] - dedup[dedup.length - 1]) > 0.05) dedup.push(pts[i], pts[i + 1]);
    return { pts: dedup, road: true, len: polyLen(dedup), offStart: best.s.d, offEnd: best.t.d, roadLen: best.len };
  }
  function polyLen(p) { let l = 0; for (let i = 2; i < p.length; i += 2) l += hyp(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return l; }
  /** أقرب نقطة على الخط المكسور: يعيد المسافة العرضية والمتبقي من طول المسار */
  function project(p, x, z) {
    let bd = 1e18, bi = 0, bt = 0;
    for (let i = 0; i + 3 < p.length; i += 2) {
      const ax = p[i], az = p[i + 1], bx = p[i + 2], bz = p[i + 3], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      let t = L2 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = hyp(x - (ax + dx * t), z - (az + dz * t));
      if (d < bd) { bd = d; bi = i; bt = t; }
    }
    let rem = hyp(p[bi + 2] - p[bi], p[bi + 3] - p[bi + 1]) * (1 - bt);
    for (let i = bi + 2; i + 3 < p.length; i += 2) rem += hyp(p[i + 2] - p[i], p[i + 3] - p[i + 1]);
    return { off: bd, rem, seg: bi };
  }

  /* ---------- وضع الأسماء بلا تداخل ---------- */
  /** items: [{id,x,y(مركز الشاشة),w,h,pri,offs:[[dx,dy],...]}]  occupied: [{x,y,w,h}] يعيد المقبول فقط */
  function declutter(items, occupied, W, H) {
    const placed = occupied.slice(), out = [];
    const hit = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w + 2 && Math.abs(a.y - b.y) * 2 < a.h + b.h + 2;
    items.sort((a, b) => b.pri - a.pri);
    for (const it of items) {
      for (const [dx, dy] of it.offs || [[0, 0]]) {
        const box = { x: it.x + dx, y: it.y + dy, w: it.w, h: it.h };
        if (box.x - box.w / 2 < 2 || box.x + box.w / 2 > W - 2 || box.y - box.h / 2 < 2 || box.y + box.h / 2 > H - 2) continue;
        if (placed.some((p) => hit(p, box))) continue;
        placed.push(box); out.push({ it, x: box.x, y: box.y }); break;
      }
    }
    return out;
  }

  const core = { buildGraph, astar, route, project, polyLen, declutter, NAV_KINDS };

  /* ======================= واجهة المتصفح ======================= */
  const X = { _core: core, ctx: null, facs: null, roads: null, graph: null, T: null, dest: null, routeData: null, pin: null, hovered: null, opts: { autoClear: true } };
  root.PG_MapX = X;
  if (typeof document === "undefined") return;

  const LS = "pg_nav_v1";
  try { const v = JSON.parse(localStorage.getItem(LS) || "null"); if (v) { if (v.opts) Object.assign(X.opts, v.opts); if (v.dest && isFinite(v.dest.x) && isFinite(v.dest.z)) X.dest = v.dest; } } catch (e) {}
  const persist = () => { try { localStorage.setItem(LS, JSON.stringify({ dest: X.dest, opts: X.opts })); } catch (e) {} };
  const nf = new Intl.NumberFormat("ar-EG");
  const FONT = '"Noto Sans Arabic","IBM Plex Sans Arabic","Segoe UI",Tahoma,sans-serif';
  const fmtDist = (m) => (m >= 1000 ? nf.format(Math.round(m / 100) / 10) + " كم" : nf.format(Math.round(m / 5) * 5) + " م");

  /* ---------- المنشآت: من بيانات اللعبة الحقيقية ---------- */
  const KINDS = {
    farm: { type: "متجر معدات زراعية وحيوانية", color: "#c8892b", desc: "المتجر العام للقرية: أدوات ومعدات المزرعة والبذور والأسمدة وشراء الحيوانات وبيع المنتجات." },
    build: { type: "متجر مواد البناء", color: "#8a6a4a", desc: "خشب وحجر ومسامير ومواد بناء وأدوات للمنشآت." },
    car: { type: "معرض سيارات", color: "#c0392b", desc: "شراء وبيع المركبات وتخزينها في الكراج." },
    fuel: { type: "محطة وقود", color: "#d35400", desc: "تعبئة بنزين وديزل للمركبات." },
    shop: { type: "متجر", color: "#2e86ab", desc: "متجر في القرية." },
  };
  function collectFacilities(shops) {
    const out = [], seen = new Set();
    const add = (id, kind, name, x, z, extra) => { if (!isFinite(x) || !isFinite(z) || seen.has(id)) return; seen.add(id); out.push(Object.assign({ id, kind, name, x, z, pri: 3 }, KINDS[kind] ? { type: KINDS[kind].type, desc: KINDS[kind].desc } : {}, extra || {})); };
    const SL = root.PG_STORE_LAYOUT;
    if (SL && SL.root) add("farm", "farm", "FARM & ANIMAL SUPPLY STORE", SL.root.x, SL.root.z, { pri: 5 });
    for (const s of shops || []) {
      if (!s || s.id === "farm") continue;
      add("shop_" + s.id, s.id === "build" ? "build" : "shop", s.name || "متجر", s.x, s.z, { pri: 4 });
    }
    const B = root.PG_BUILD_CFG;       // متجر المعدات ومواد البناء (FARM & BUILDING SUPPLY): مبناه الحقيقي عند site.root
    if (B && B.site && B.site.root) add("buildstore", "build", B.storeNameAr || B.storeName || "متجر المعدات ومواد البناء", B.site.root.x, B.site.root.z, { pri: 5, desc: "FARM & BUILDING SUPPLY: معدات ومواد البناء والمناشير وأدوات المنشآت." });
    const D = root.PG_DEAL_CFG; if (D && D.site && D.site.root) add("dealer", "car", D.storeName || "معرض السيارات", D.site.root.x, D.site.root.z, { pri: 5 });
    const F = root.PG_FUEL_CFG; if (F && F.station && F.station.root) add("fuel", "fuel", F.storeName || "محطة الوقود", F.station.root.x, F.station.root.z, { pri: 5 });
    return out;
  }
  X.facilities = () => X.facs || (X.facs = collectFacilities(X.shops));

  /* ---------- الطرق ---------- */
  function ensureRoads() {
    if (X.roads || X._loading) return;
    X._loading = true;
    fetch("world_roads_v2.json?v=5").then((r) => r.json()).then((j) => {
      X.roads = j.roads || []; X.graph = buildGraph(X.roads); X._loading = false; X.routeData = null; X._dirty = true;
    }).catch(() => { X._loading = false; });
  }
  X.ensureRoads = ensureRoads;

  /* ---------- ربط الخريطة ---------- */
  X.bindMap = (api) => { X.map = api; ensureRoads(); mountDom(); };

  /* تلوين المناطق على خلفية الخريطة (مرة واحدة عند أول فتح) */
  const TINT = { village: [226, 196, 140, 0.28], farmland: [214, 190, 70, 0.22], forest: [26, 90, 38, 0.30], mountain: [138, 126, 116, 0.30] };
  X.tintBase = (canvas, zones, names) => {
    try {
      const n = canvas.width, c = canvas.getContext("2d"), img = c.getImageData(0, 0, n, n), d = img.data, N = 1024, k = N / n;
      const tint = names.map((nm) => TINT[nm] || null);
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
        const t = tint[zones[((i * k) | 0) * N + ((j * k) | 0)]]; if (!t) continue;
        const o = (i * n + j) * 4, a = t[3];
        d[o] = d[o] * (1 - a) + t[0] * a; d[o + 1] = d[o + 1] * (1 - a) + t[1] * a; d[o + 2] = d[o + 2] * (1 - a) + t[2] * a;
      }
      c.putImageData(img, 0, 0);
    } catch (e) { /* التلوين تحسين بصري فقط */ }
    return canvas;
  };

  /* ---------- خلفية الخريطة: بحر/أفق متدرج بنقش خفيف (بلاط 128px يُنشأ مرة واحدة) + ظل وإطار للعالم ---------- */
  let bgTile = null;
  X.background = (ctx, W, H, x0, y0, size) => {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.15, W / 2, H / 2, Math.max(W, H) * 0.8);
    g.addColorStop(0, "#1b3a4a"); g.addColorStop(1, "#0c1a24"); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    if (!bgTile) {
      bgTile = document.createElement("canvas"); bgTile.width = bgTile.height = 128; const c = bgTile.getContext("2d");
      c.strokeStyle = "rgba(255,255,255,.045)"; c.lineWidth = 1;
      for (let i = -128; i < 256; i += 16) { c.beginPath(); c.moveTo(i, 0); c.lineTo(i + 128, 128); c.stroke(); }
    }
    ctx.fillStyle = ctx.createPattern(bgTile, "repeat"); ctx.save(); ctx.translate((x0 * 0.3) % 128, (y0 * 0.3) % 128); ctx.fillRect(-128, -128, W + 256, H + 256); ctx.restore();
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.55)"; ctx.shadowBlur = 24; ctx.fillStyle = "#13222d"; ctx.fillRect(x0, y0, size, size); ctx.restore();   // ظل العالم
  };

  /* ---------- رسم الطرق: غلاف + أولويات حسب التكبير ---------- */
  X.drawRoads = (ctx, sx, sz, s) => {
    if (!X.roads) return false;
    const step = s < 0.12 ? 5 : s < 0.35 ? 3 : 1;
    const ST = { dirt: ["#b9a171", "#d8c394", 1.2, 0], dirt2: ["#b9a171", "#dfcc9f", 1.5, 1], lane: ["#a89368", "#cdb58a", 1.4, 1], village: ["#8f7b4f", "#f1e6bd", 2.2, 2], main: ["#6d5a33", "#f7edc6", 2.8, 3], parking: ["#8f7b4f", "#e9dcb0", 1, 1], path: ["#c9b58a", "#e8dbb5", 0.8, 0], walk: ["#c9b58a", "#efe5c4", 0.8, 0] };
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    const order = ["path", "walk", "dirt", "lane", "dirt2", "parking", "village", "main"];
    for (const pass of [0, 1]) for (const k of order) {
      const st = ST[k]; if (!st) continue;
      if ((k === "path" || k === "walk") && s < 0.3) continue;         // الدروب الصغيرة تظهر عند التكبير فقط
      if (k === "parking" && s < 0.4) continue;
      ctx.strokeStyle = pass ? st[1] : st[0];
      for (const r of X.roads) {
        if (r.k !== k) continue;
        const w = Math.max(st[2], r.w * s * 0.9);
        ctx.lineWidth = pass ? w : w + Math.min(2.2, 0.8 + w * 0.25);
        ctx.beginPath(); const p = r.p, n = p.length / 2;
        for (let i = 0; i < n; i += step) { const x = sx(p[i * 2]), z = sz(p[i * 2 + 1]); i ? ctx.lineTo(x, z) : ctx.moveTo(x, z); }
        ctx.lineTo(sx(p[(n - 1) * 2]), sz(p[(n - 1) * 2 + 1]));
        ctx.stroke();
      }
    }
    return true;
  };

  /* ---------- أسماء المناطق: أولوية + عدم تداخل + حسب التكبير ---------- */
  function measure(ctx, t, size, weight) { ctx.font = `${weight || 600} ${size}px ${FONT}`; return ctx.measureText(t).width; }
  function drawText(ctx, t, x, y, size, col, weight) {
    ctx.font = `${weight || 600} ${size}px ${FONT}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.lineJoin = "round"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(10,18,10,.8)"; ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y);
  }
  const ZONE_PRI = { lake: 9, village: 10, farmland: 8, mountain: 7, forest: 6, river: 5 };
  X.zoneLabels = (ctx, labels, sx, sz, s, W, H) => {
    const items = [];
    for (const L of labels) {
      const big = L.n > 9000 || L.zone === "lake" || L.zone === "village" || L.zone === "farmland";
      if (L.zone === "river" && s < 0.1) continue;
      if (!big && s < 0.2) continue;
      if (s > 0.55 && (L.zone === "village" || L.zone === "farmland")) continue;   // عند التكبير الكبير تتولى المنشآت والأراضي
      const x = sx(L.x), y = sz(L.z); if (x < -80 || y < -20 || x > W + 80 || y > H + 20) continue;
      const size = big ? 13 : 11, w = measure(ctx, L.name, size) + 6;
      items.push({ L, x, y, w, h: size + 4, pri: (ZONE_PRI[L.zone] || 1) + Math.min(5, L.n / 8000), offs: [[0, 0]], size, big });
    }
    const occ = [];
    for (const f of X.facilities()) { const x = sx(f.x), y = sz(f.z); if (x > -30 && y > -30 && x < W + 30 && y < H + 30 && !(s < 0.06 && f.pri < 5)) occ.push({ x, y, w: ICON_R * 2 + 4, h: ICON_R * 2 + 4 }); }
    const placed = declutter(items, occ, W, H);
    ctx.save(); ctx.globalAlpha = 0.92;
    for (const p of placed) drawText(ctx, p.it.L.name, p.x, p.y, p.it.size, "rgba(255,255,255,.9)", 600);
    ctx.restore();
    X._zonePlaced = placed.map((p) => ({ x: p.x, y: p.y, w: p.it.w, h: p.it.h }));
  };

  /* ---------- أيقونات المنشآت ---------- */
  const GL = {
    farm(c) { c.beginPath(); c.moveTo(-6, 6); c.lineTo(4, -4); c.stroke(); c.beginPath(); c.moveTo(1, -7); c.quadraticCurveTo(8, -7, 7, 0); c.lineTo(3, -2); c.closePath(); c.stroke(); },
    build(c) { c.beginPath(); c.moveTo(-6, 7); c.lineTo(3, -2); c.stroke(); c.strokeRect(-1, -8, 9, 5); },
    car(c) { c.beginPath(); c.moveTo(-8, 3); c.lineTo(-7, -2); c.lineTo(-3, -5); c.lineTo(3, -5); c.lineTo(7, -2); c.lineTo(8, 3); c.closePath(); c.stroke(); c.beginPath(); c.arc(-4.5, 4, 1.8, 0, 6.3); c.arc(4.5, 4, 1.8, 0, 6.3); c.stroke(); },
    fuel(c) { c.strokeRect(-6, -7, 8, 14); c.beginPath(); c.moveTo(-4, -4); c.lineTo(0, -4); c.moveTo(2, -3); c.lineTo(6, -3); c.lineTo(6, 4); c.stroke(); },
    shop(c) { c.beginPath(); c.moveTo(-6, -3); c.lineTo(6, -3); c.lineTo(5, 7); c.lineTo(-5, 7); c.closePath(); c.stroke(); c.beginPath(); c.arc(0, -3, 3.5, Math.PI, 0); c.stroke(); },
  };
  const ICON_R = 11;
  function drawBadge(ctx, f, x, y, hot) {
    const r = hot ? ICON_R + 2 : ICON_R, col = (KINDS[f.kind] || KINDS.shop).color;
    ctx.save(); ctx.translate(x, y);
    ctx.beginPath(); ctx.arc(0, 1.5, r, 0, 6.3); ctx.fillStyle = "rgba(0,0,0,.3)"; ctx.fill();
    ctx.beginPath(); ctx.arc(0, 0, r, 0, 6.3); ctx.fillStyle = col; ctx.fill();
    ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
    ctx.scale(r / 12, r / 12); ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.8; ctx.lineCap = "round"; ctx.lineJoin = "round";
    (GL[f.kind] || GL.shop)(ctx);
    ctx.restore();
  }
  function drawPin(ctx, x, y, col, pulse) {
    ctx.save(); ctx.translate(x, y);
    if (pulse !== undefined) { ctx.beginPath(); ctx.arc(0, 0, 8 + pulse * 14, 0, 6.3); ctx.fillStyle = `rgba(255,120,60,${0.3 - pulse * 0.25})`; ctx.fill(); }
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-13, -14, -11, -30, 0, -30); ctx.bezierCurveTo(11, -30, 13, -14, 0, 0); ctx.closePath();
    ctx.fillStyle = col; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = "#fff"; ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -19, 4, 0, 6.3); ctx.fillStyle = "#fff"; ctx.fill(); ctx.restore();
  }

  X.draw = (ctx, sx, sz, s, W, H, player) => {
    X.T = { sx, sz, s, W, H };
    const facs = X.facilities();
    const occupied = []; const label = [];
    // المسار
    const rd = X.routeData;
    if (X.dest && rd && rd.pts.length >= 4) {
      const t = performance.now();
      ctx.save(); ctx.lineCap = "round"; ctx.lineJoin = "round";
      const path = () => { ctx.beginPath(); for (let i = 0; i < rd.pts.length; i += 2) { const x = sx(rd.pts[i]), z = sz(rd.pts[i + 1]); i ? ctx.lineTo(x, z) : ctx.moveTo(x, z); } };
      path(); ctx.lineWidth = 7; ctx.strokeStyle = "rgba(255,255,255,.9)"; ctx.setLineDash([]); ctx.stroke();
      path(); ctx.lineWidth = 4; ctx.strokeStyle = rd.road ? "#1f8fff" : "#ff9f1c"; ctx.setLineDash([10, 8]); ctx.lineDashOffset = -(t / 40) % 18; ctx.stroke();
      ctx.restore();
    }
    // أيقونات المنشآت
    for (const f of facs) {
      const x = sx(f.x), y = sz(f.z); if (x < -20 || y < -20 || x > W + 20 || y > H + 20) continue;
      if (s < 0.06 && f.pri < 5) continue;
      drawBadge(ctx, f, x, y, X.pin && X.pin.fac === f);
      occupied.push({ x, y, w: ICON_R * 2 + 4, h: ICON_R * 2 + 4 });
      const show = s >= (f.pri >= 5 ? 0.16 : 0.3) || (X.pin && X.pin.fac === f) || (X.dest && X.dest.fac === f.id);
      if (show) { const size = 11.5, w = measure(ctx, f.name, size, 700) + 6; label.push({ f, x, y, w, h: size + 4, pri: 100 + f.pri, offs: [[0, ICON_R + 9], [0, -ICON_R - 9], [-(w / 2 + ICON_R + 4), 0], [w / 2 + ICON_R + 4, 0]], size }); }
    }
    // الأسماء: تتجنب الأيقونات وأسماء المناطق
    const placed = declutter(label, occupied.concat(X._zonePlaced || []), W, H);
    for (const p of placed) drawText(ctx, p.it.f.name, p.x, p.y, p.it.size, "#ffe9a8", 700);
    X._boxes = { icons: occupied.slice(), facLabels: placed.map((p) => ({ x: p.x, y: p.y, w: p.it.w, h: p.it.h, name: p.it.f.name })), zoneLabels: (X._zonePlaced || []).slice() };
    // الوجهة والعلامة
    const pulse = (Math.sin(performance.now() / 350) + 1) / 2;
    if (X.pin && !X.pin.fac) drawPin(ctx, sx(X.pin.x), sz(X.pin.z), "#7f8c8d");
    if (X.dest) drawPin(ctx, sx(X.dest.x), sz(X.dest.z), "#ff5a36", pulse);
  };

  /* ---------- حالة الوجهة والمسار ---------- */
  let lastPlan = 0, lastPlanPos = null, announcedNear = false, arrived = false, clearT = 0;
  function plan(player, force) {
    if (!X.dest || !X.graph) return;
    const now = performance.now();
    if (!force && now - lastPlan < 1500) return;
    lastPlan = now; lastPlanPos = { x: player.pos.x, z: player.pos.z };
    X.routeData = route(X.graph, player.pos.x, player.pos.z, X.dest.x, X.dest.z);
    X.routeData.at = now;
  }
  X.setDestination = (d) => {
    X.dest = { x: d.x, z: d.z, name: d.name, fac: d.fac || null, zone: d.zone || "" };
    X.pin = null; announcedNear = false; arrived = false; X.routeData = null; persist();
    if (X.player) plan(X.player, true);
    refreshHud(); redraw();
  };
  X.clearDestination = (why) => { clearTimeout(clearT); X.dest = null; X.routeData = null; X.pin = null; announcedNear = false; arrived = false; persist(); refreshHud(); redraw(); if (why) toast(why); };
  const redraw = () => { try { X.map && X.map.redraw && X.map.redraw(); } catch (e) {} };

  X.tick = (player) => {
    X.player = player;
    if (!X.dest) { if (hud && !hud.hidden) hud.hidden = true; return; }
    if (!X.graph) { ensureRoads(); return; }
    const dist = hyp(X.dest.x - player.pos.x, X.dest.z - player.pos.z);
    if (!X.routeData || X._dirty) { X._dirty = false; plan(player, true); }
    else {
      const pr = project(X.routeData.pts, player.pos.x, player.pos.z);
      if (pr.off > 35 && (!lastPlanPos || hyp(lastPlanPos.x - player.pos.x, lastPlanPos.z - player.pos.z) > 8)) plan(player, true);
    }
    const rdv = X.routeData;
    const remain = rdv ? Math.min(rdv.len * 1.02 + 5, project(rdv.pts, player.pos.x, player.pos.z).rem + project(rdv.pts, player.pos.x, player.pos.z).off) : dist;
    X.state = { dist, remain: Math.max(remain, dist * 0.98), road: !!(rdv && rdv.road) };
    if (dist > 40 && arrived) { arrived = false; clearTimeout(clearT); }
    if (dist > 110) announcedNear = false;
    if (!arrived && dist <= 14) {
      arrived = true; announcedNear = true; root.PG_Settings && root.PG_Settings.vibrate && root.PG_Settings.vibrate(120); toast("وصلت إلى وجهتك: " + (X.dest.name || ""));
      if (X.opts.autoClear) { clearTimeout(clearT); clearT = setTimeout(() => { if (arrived && X.dest) X.clearDestination(); }, 3500); }
    } else if (!announcedNear && dist <= 70 && dist > 14) { announcedNear = true; toast("اقتربت من وجهتك"); }
    updateHud(player);
  };

  /* ---------- نقر الخريطة ---------- */
  X.click = (px, py, wx, wz) => {
    const T = X.T; if (!T) return false;
    let hit = null, hd = 1e9;
    for (const f of X.facilities()) { const d = hyp(T.sx(f.x) - px, T.sz(f.z) - py); if (d < 20 && d < hd) { hd = d; hit = f; } }
    if (X.dest && hyp(T.sx(X.dest.x) - px, T.sz(X.dest.z) - 14 - py) < 18) { showPopup({ dest: true }); return true; }
    if (hit) { X.pin = { x: hit.x, z: hit.z, fac: hit }; showPopup({ fac: hit }); redraw(); return true; }
    if (Math.abs(wx) > HALF || Math.abs(wz) > HALF) return false;
    const zone = X.map && X.map.zoneName ? X.map.zoneName(wx, wz) : "";
    X.pin = { x: wx, z: wz, fac: null, zone }; showPopup({ free: X.pin }); redraw(); return true;
  };

  /* ---------- واجهة DOM ---------- */
  let pop = null, hud = null, toastEl = null, hudArrow = null, styleMounted = false;
  const CSS = `
  #pg-mx-pop{position:absolute;z-index:5;left:50%;bottom:44px;transform:translateX(-50%);width:min(340px,calc(100% - 20px));background:rgba(20,32,22,.97);border:1.5px solid rgba(224,176,74,.85);border-radius:14px;padding:11px 12px;color:#fff;direction:rtl;font:14px/1.45 ${FONT};box-shadow:0 6px 24px rgba(0,0,0,.55)}
  #pg-mx-pop[hidden]{display:none}
  #pg-mx-pop h4{margin:0 0 2px;font-size:15.5px;color:#ffe9a8;word-break:break-word}
  #pg-mx-pop .ty{font-size:12px;opacity:.8;margin-bottom:4px}
  #pg-mx-pop p{margin:2px 0 6px;font-size:13px;opacity:.92}
  #pg-mx-pop .ds{font-size:13px;margin-bottom:8px;color:#9fe0ff}
  #pg-mx-pop .row{display:flex;gap:8px}
  #pg-mx-pop button{flex:1;min-height:42px;border-radius:11px;border:1.5px solid rgba(224,176,74,.6);background:rgba(255,255,255,.08);color:#fff;font:inherit;font-weight:700;cursor:pointer;touch-action:manipulation}
  #pg-mx-pop button.go{background:#e0b04a;border-color:#f4d98a;color:#1b1405}
  #pg-mx-pop label{display:flex;gap:6px;align-items:center;font-size:12.5px;opacity:.85;margin:0 0 8px}
  #pg-nav{position:fixed;z-index:7;top:calc(env(safe-area-inset-top,0px) + 44px);left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:9px;padding:6px 8px 6px 12px;border-radius:26px;background:rgba(15,32,22,.88);border:1.5px solid rgba(224,176,74,.8);color:#fff;direction:rtl;font:13px/1.2 ${FONT};max-width:calc(100vw - 150px);box-shadow:0 3px 12px rgba(0,0,0,.45);pointer-events:auto}
  #pg-nav[hidden]{display:none}
  #pg-nav .ar{width:34px;height:34px;flex:none;transition:transform .15s linear}
  #pg-nav .tx{min-width:0}
  #pg-nav b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:13px}
  #pg-nav span.d{color:#9fe0ff;font-size:12.5px}
  #pg-nav button{flex:none;width:30px;height:30px;border-radius:50%;border:1.5px solid rgba(255,255,255,.4);background:rgba(255,255,255,.1);color:#fff;font-size:16px;line-height:1;cursor:pointer}
  #pg-nav-toast{position:fixed;z-index:9;top:calc(env(safe-area-inset-top,0px) + 92px);left:50%;transform:translateX(-50%);background:rgba(224,176,74,.96);color:#1b1405;border-radius:20px;padding:8px 16px;font:700 14px ${FONT};direction:rtl;pointer-events:none;box-shadow:0 3px 12px rgba(0,0,0,.4)}
  #pg-nav-toast[hidden]{display:none}`;
  function mountDom() {
    if (styleMounted) return; styleMounted = true;
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    const box = document.querySelector("#map-ui .map-box"); if (box) { box.style.position = "relative"; pop = document.createElement("div"); pop.id = "pg-mx-pop"; pop.hidden = true; box.appendChild(pop); }
    hud = document.createElement("div"); hud.id = "pg-nav"; hud.hidden = true;
    hud.innerHTML = '<svg class="ar" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="18" fill="rgba(255,255,255,.08)" stroke="rgba(224,176,74,.7)"/><path d="M20 6 29 28 20 23 11 28Z" fill="#ffd23f" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg><div class="tx"><b id="pg-nav-n"></b><span class="d" id="pg-nav-d"></span></div><button type="button" id="pg-nav-x" aria-label="إلغاء الوجهة" title="إلغاء الوجهة">✕</button>';
    document.body.appendChild(hud); hudArrow = hud.querySelector(".ar");
    hud.querySelector("#pg-nav-x").addEventListener("click", () => X.clearDestination("أُلغيت الوجهة"));
    toastEl = document.createElement("div"); toastEl.id = "pg-nav-toast"; toastEl.hidden = true; document.body.appendChild(toastEl);
    refreshHud();
  }
  let toastT = 0;
  function toast(t) { if (!toastEl) return; toastEl.textContent = t; toastEl.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { toastEl.hidden = true; }, 3200); }
  function refreshHud() { if (!hud) return; hud.hidden = !X.dest; if (X.dest) hud.querySelector("#pg-nav-n").textContent = X.dest.name || "الوجهة"; }
  function updateHud(player) {
    if (!hud || !X.dest) return;
    const hd = document.getElementById("hud"); if (hd && hd.hidden) { hud.hidden = true; return; }
    hud.hidden = false;
    // السهم يشير إلى النقطة التالية على المسار (أو الوجهة مباشرة إن قصر المسار)
    const rd = X.routeData; let tx = X.dest.x, tz = X.dest.z;
    if (rd && rd.pts.length >= 4) {
      const pr = project(rd.pts, player.pos.x, player.pos.z);
      let acc = 0, i = pr.seg + 2; tx = rd.pts[Math.min(i, rd.pts.length - 2)]; tz = rd.pts[Math.min(i + 1, rd.pts.length - 1)];
      while (i + 1 < rd.pts.length && hyp(tx - player.pos.x, tz - player.pos.z) < 18) { i += 2; if (i >= rd.pts.length) break; tx = rd.pts[i]; tz = rd.pts[i + 1]; acc++; if (acc > 12) break; }
    }
    const fx = -Math.sin(player.yaw), fz = -Math.cos(player.yaw), dx = tx - player.pos.x, dz = tz - player.pos.z;
    const ang = Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz);     // 0 = أمامك
    hudArrow.style.transform = `rotate(${ang}rad)`;
    const S = X.state; if (S) hud.querySelector("#pg-nav-d").textContent = `${fmtDist(S.remain)}${S.road ? "" : " · مسار مباشر"}${S.road && S.remain > S.dist * 1.3 + 60 ? " · مباشر " + fmtDist(S.dist) : ""}`;
  }

  function showPopup(o) {
    if (!pop) return;
    const me = X.player ? X.player.pos : null;
    let title, type, desc, dist = "", target, btnTxt = "تحديد الوجهة";
    if (o.fac) { title = o.fac.name; type = o.fac.type; desc = o.fac.desc; target = { x: o.fac.x, z: o.fac.z, name: o.fac.name, fac: o.fac.id }; }
    else if (o.free) { title = "موقع محدد على الخريطة"; type = o.free.zone || "منطقة"; desc = `شرق ${Math.round(o.free.x)} / جنوب ${Math.round(o.free.z)}`; target = { x: o.free.x, z: o.free.z, name: "الموقع المحدد · " + (o.free.zone || ""), zone: o.free.zone }; btnTxt = "تأكيد الوجهة"; }
    else { title = X.dest.name || "الوجهة الحالية"; type = "الوجهة الحالية"; desc = ""; target = null; }
    if (me) dist = fmtDist(hyp((target || X.dest).x - me.x, (target || X.dest).z - me.z));
    const isDest = !!X.dest;
    pop.innerHTML = `<h4></h4><div class="ty"></div><p></p><div class="ds">المسافة عنك: ${dist}</div>
      <label><input type="checkbox" id="pg-mx-auto" ${X.opts.autoClear ? "checked" : ""}> إزالة العلامة عند الوصول</label>
      <div class="row">${target ? `<button class="go" id="pg-mx-go">${btnTxt}</button>` : ""}${isDest && !target ? '<button class="go" id="pg-mx-cancel">إلغاء الوجهة</button>' : `<button id="pg-mx-no">${o.free ? "إلغاء الاختيار" : "إغلاق"}</button>`}</div>`;
    pop.querySelector("h4").textContent = title; pop.querySelector(".ty").textContent = type || ""; pop.querySelector("p").textContent = desc || "";
    if (!desc) pop.querySelector("p").remove();
    pop.hidden = false;
    pop.querySelector("#pg-mx-auto").addEventListener("change", (e) => { X.opts.autoClear = e.target.checked; persist(); });
    const go = pop.querySelector("#pg-mx-go"), no = pop.querySelector("#pg-mx-no"), cn = pop.querySelector("#pg-mx-cancel");
    if (go) go.addEventListener("click", () => { X.setDestination(target); hidePopup(); X.map && X.map.hide && X.map.hide(); toast("تم تحديد الوجهة"); });
    if (no) no.addEventListener("click", () => { X.pin = null; hidePopup(); redraw(); });
    if (cn) cn.addEventListener("click", () => { X.clearDestination("أُلغيت الوجهة"); hidePopup(); });
  }
  function hidePopup() { if (pop) pop.hidden = true; }
  X.hidePopup = hidePopup;
  X.onOpen = () => { ensureRoads(); hidePopup(); X.pin = null; };
  X.onClose = () => { hidePopup(); X.pin = null; };
  if (document.readyState !== "loading") setTimeout(() => { if (X.dest) { mountDom(); } }, 0);
  else document.addEventListener("DOMContentLoaded", () => { if (X.dest) mountDom(); });
})();
