"use strict";
/* grass_client.js — عشب بنُسخ InstancedMesh على خلايا 16م، مع رياح وانحناء بصري فقط. */
(function () {
  const CELL = 16;
  const Q = [{ r: 24, n: 60, flow: 0 }, { r: 40, n: 200, flow: 0.01 }, { r: 60, n: 480, flow: 0.025 }];
  const ZONE = { village: [0.5, 0.7], farmland: [0.6, 1], forest: [1, 1.35], wild: [0.85, 1.25], mountain: [0.25, 0.6], river: [0.6, 1.2], lake: [0.6, 1.2] };   // [كثافة, ارتفاع]
  let T, root, H, geo, mat, roads = null, paved = [], tier = -1, last = "";
  const cells = new Map(), queue = [];
  const U = { gTime: { value: 0 }, gWind: { value: 1 }, gPush: { value: null } };
  const rnd = (a, b, c) => { const s = Math.sin(a * 127.1 + b * 311.7 + c * 74.7) * 43758.5453; return s - Math.floor(s); };

  function clump() {
    const p = [], idx = [];
    for (let k = 0; k < 5; k++) {
      const a = k * 2.4, ox = Math.cos(a) * 0.1, oz = Math.sin(a) * 0.1, dx = Math.cos(a + 1.3) * 0.025, dz = Math.sin(a + 1.3) * 0.025, h = 0.22 + 0.05 * (k % 3), i = p.length / 3;
      p.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz, ox * 1.9, h, oz * 1.9);
      idx.push(i, i + 1, i + 2, i + 2, i + 1, i);           // وجهان بلا DoubleSide حتى لا يسودّ الظهر
    }
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.BufferAttribute(new Float32Array(p), 3));
    g.setAttribute("normal", new T.BufferAttribute(new Float32Array(p.map((_, i) => (i % 3 === 1 ? 1 : 0))), 3));
    g.setIndex(idx);
    return g;
  }
  function material() {
    const m = new T.MeshLambertMaterial({ color: 0xffffff });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = "uniform float gTime, gWind; uniform vec2 gPush[8];\n" + s.vertexShader.replace("#include <project_vertex>", `
        vec4 wp = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        float k = clamp(position.y * 3.5, 0.0, 1.0);
        wp.x += sin(gTime * 1.7 + wp.x * 0.35 + wp.z * 0.21) * 0.06 * k * gWind;
        wp.z += sin(gTime * 1.3 + wp.z * 0.47) * 0.04 * k * gWind;
        for (int i = 0; i < 8; i++) { vec2 d = wp.xz - gPush[i]; float l = length(d); if (l < 0.9) { float f = (1.0 - l / 0.9) * k; wp.xz += d / max(l, 0.01) * f * 0.35; wp.y -= f * 0.16; } }
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;`);
    };
    return m;
  }
  function roadIndex(d) {
    const map = new Map();
    for (const r of d.roads) for (let i = 0; i + 3 < r.p.length; i += 2) {
      const s = [r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], r.w / 2 + 0.6];
      for (let x = Math.floor((Math.min(s[0], s[2]) - s[4]) / CELL); x <= Math.floor((Math.max(s[0], s[2]) + s[4]) / CELL); x++)
        for (let z = Math.floor((Math.min(s[1], s[3]) - s[4]) / CELL); z <= Math.floor((Math.max(s[1], s[3]) + s[4]) / CELL); z++) {
          const key = x + "," + z; if (!map.has(key)) map.set(key, []); map.get(key).push(s);
        }
    }
    return map;
  }
  function blocked(x, z, segs) {
    for (const [ax, az, bx, bz, w] of segs) { const dx = bx - ax, dz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); if (Math.hypot(x - ax - dx * t, z - az - dz * t) < w) return true; }
    if (paved.some((p) => Math.hypot(x - p.x, z - p.z) < p.r)) return true;
    if (x > 62 && x < 92 && z > -130 && z < -88) return true;                      // ساحة المتجر (store_layout.json)
    const A = window.PG_ALB;
    if (A) { const i = (Math.floor(Math.min(A.height - 1, Math.max(0, (z + 4096) / 4))) * A.width + Math.floor(Math.min(A.width - 1, Math.max(0, (x + 4096) / 4)))) * 4; if (!(A.data[i + 1] >= A.data[i] * 0.95 && A.data[i + 1] > A.data[i + 2] * 1.1)) return true; }
    if (window.PG_PUSH) { const q = { x, z }; window.PG_PUSH(q); if (Math.abs(q.x - x) + Math.abs(q.z - z) > 0.01) return true; }   // مبانٍ وجدران وأشجار
    return false;
  }
  function build(cx, cz) {
    const q = Q[tier], segs = roads.get(cx + "," + cz) || [], list = [];
    const mx = cx * CELL + CELL / 2, mz = cz * CELL + CELL / 2, my = H(mx, mz);
    for (let i = 0; i < q.n; i++) {
      const x = (cx + rnd(cx, cz, i)) * CELL, z = (cz + rnd(cz, cx, i + 9000)) * CELL;
      const zn = ZONE[window.PG_ZONE ? window.PG_ZONE(x, z) : "wild"];
      if (!zn || rnd(x, z, 1) > zn[0]) continue;
      const y = H(x, z);
      if (y < 28.2 || blocked(x, z, segs)) continue;                               // 28 = مستوى الماء
      list.push([x, y, z, zn[1], i]);
    }
    if (!list.length) return null;
    const g = new T.BufferGeometry();
    for (const k of ["position", "normal"]) g.setAttribute(k, geo.attributes[k]);
    g.setIndex(geo.index);
    g.boundingSphere = new T.Sphere(new T.Vector3(), CELL);
    const m = new T.InstancedMesh(g, mat, list.length), d = new T.Object3D(), c = new T.Color();
    m.position.set(mx, my, mz);
    list.forEach(([x, y, z, tall, i], n) => {
      const flower = rnd(x, z, 2) < q.flow, s = 0.7 + rnd(x, z, 3) * 0.8;
      d.position.set(x - mx, y - my - 0.02, z - mz); d.rotation.set(0, rnd(x, z, 4) * 6.28, 0); d.scale.set(s, s * tall * (flower ? 1.2 : 1), s); d.updateMatrix(); m.setMatrixAt(n, d.matrix);
      if (flower) c.setHex(i % 2 ? 0xf2e36b : 0xe9e4f5); else c.setHSL(0.23 + rnd(x, z, 5) * 0.07, 0.45, 0.27 + rnd(x, z, 6) * 0.12);
      m.setColorAt(n, c);
    });
    m.receiveShadow = tier === 2;
    root.add(m);
    return m;
  }
  function drop(k) { const m = cells.get(k); if (m) root.remove(m); cells.delete(k); }
  window.PG_Grass = {
    init(group, THREE, height) {
      T = THREE; H = height; root = new T.Group(); group.add(root); geo = clump(); mat = material();
      U.gPush.value = Array.from({ length: 8 }, () => new T.Vector2(1e9, 1e9));
      fetch("/world_roads_v2.json").then((r) => r.json()).then((d) => { paved = d.plazas || []; roads = roadIndex(d); }).catch((e) => console.warn("[grass] roads", e));
      fetch("/village_v2.json").then((r) => r.json()).then((d) => { for (const p of d.parking || []) paved.push({ x: p.x, z: p.z, r: Math.hypot(p.w, p.d) / 2 }); last = ""; }).catch(() => {});
    },
    update(pos) {
      if (!root || !roads) return;
      U.gTime.value = performance.now() / 1000;
      const t = window.PG_TIER ?? 1;
      if (t !== tier) { tier = t; for (const k of [...cells.keys()]) drop(k); last = ""; }
      const cx = Math.floor(pos.x / CELL), cz = Math.floor(pos.z / CELL), key = cx + "," + cz;
      if (key !== last) {
        last = key; queue.length = 0;
        const n = Math.ceil(Q[tier].r / CELL), want = new Set();
        for (let x = cx - n; x <= cx + n; x++) for (let z = cz - n; z <= cz + n; z++) {
          const d = Math.hypot((x + 0.5) * CELL - pos.x, (z + 0.5) * CELL - pos.z);
          if (d > Q[tier].r) continue;
          want.add(x + "," + z); if (!cells.has(x + "," + z)) queue.push([d, x, z]);
        }
        for (const k of [...cells.keys()]) if (!want.has(k)) drop(k);
        queue.sort((a, b) => a[0] - b[0]);
      }
      if (queue.length) { const [, x, z] = queue.shift(); cells.set(x + "," + z, build(x, z)); }   // خلية واحدة لكل إطار
      const push = U.gPush.value; let n = 0;
      push[n++].set(pos.x, pos.z);
      const S = window.PG_Store, v = new T.Vector3();
      if (tier === 2 && S && S._animals) for (const o of S._animals.values()) { if (n >= 8) break; if (!o.wrap || !o.wrap.visible) continue; o.wrap.getWorldPosition(v); if (Math.hypot(v.x - pos.x, v.z - pos.z) < 40) push[n++].set(v.x, v.z); }
      while (n < 8) push[n++].set(1e9, 1e9);
    },
  };
})();
