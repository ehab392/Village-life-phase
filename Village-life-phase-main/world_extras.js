"use strict";
/* ===========================================================================
   world_extras.js  —  village houses (3 GLB models) + road network
   ---------------------------------------------------------------------------
   * HOUSES  : fixed village layout (also embedded in server.mjs — keep in sync;
              regenerate both with:  python3 tools/gen_roads.py && python3 tools/apply_layout.py)
   * Houses : each model is loaded once, merged per material and drawn with
              InstancedMesh (3 models x ~8 materials = a couple of dozen draw calls
              for the whole village, however many times a model is repeated).
   * Roads  : world_roads.json -> ribbon meshes draped on the terrain, split into
              128 m cells so frustum culling and the fog keep them cheap.
   * Colliders : oriented boxes (hpush) — same maths as the server.
   Everything is optional: if a GLB or world_roads.json fails to load the game
   falls back to the old procedural village / no roads instead of breaking.
   =========================================================================== */
(function () {
  const HOUSES = /*HOUSES*/[{"id":0,"t":1,"x":88.24,"z":-78.51,"w":9.0,"d":11.0,"h":9.9,"ang":-3.0945},{"id":1,"t":1,"x":74.74,"z":-79.62,"w":9.0,"d":11.0,"h":9.9,"ang":-3.1326},{"id":2,"t":2,"x":57.79,"z":-79.24,"w":14.0,"d":10.0,"h":16.7,"ang":-3.0593},{"id":3,"t":0,"x":89.9,"z":-55.12,"w":9.0,"d":7.0,"h":6.3,"ang":0.0685},{"id":4,"t":1,"x":72.11,"z":-52.37,"w":9.0,"d":11.0,"h":9.9,"ang":0.0848},{"id":5,"t":0,"x":54.77,"z":-54.97,"w":9.0,"d":7.0,"h":6.3,"ang":-0.0197},{"id":6,"t":2,"x":149.15,"z":-78.48,"w":14.0,"d":10.0,"h":16.7,"ang":-3.18},{"id":7,"t":0,"x":167.85,"z":-76.5,"w":9.0,"d":7.0,"h":6.3,"ang":-3.0856},{"id":8,"t":0,"x":181.27,"z":-78.17,"w":9.0,"d":7.0,"h":6.3,"ang":-3.0637},{"id":9,"t":1,"x":146.78,"z":-52.13,"w":9.0,"d":11.0,"h":9.9,"ang":-0.0043},{"id":10,"t":0,"x":163.96,"z":-54.21,"w":9.0,"d":7.0,"h":6.3,"ang":-0.046},{"id":11,"t":1,"x":178.55,"z":-53.08,"w":9.0,"d":11.0,"h":9.9,"ang":0.0131},{"id":12,"t":0,"x":106.26,"z":-111.31,"w":9.0,"d":7.0,"h":6.3,"ang":-1.603},{"id":13,"t":0,"x":105.71,"z":-125.65,"w":9.0,"d":7.0,"h":6.3,"ang":-1.5041},{"id":14,"t":1,"x":131.19,"z":-93.29,"w":9.0,"d":11.0,"h":9.9,"ang":1.4965},{"id":15,"t":0,"x":128.53,"z":-111.96,"w":9.0,"d":7.0,"h":6.3,"ang":1.5918},{"id":16,"t":1,"x":130.58,"z":-126.83,"w":9.0,"d":11.0,"h":9.9,"ang":1.6091},{"id":17,"t":2,"x":104.47,"z":-34.24,"w":14.0,"d":10.0,"h":16.7,"ang":-1.613},{"id":18,"t":1,"x":103.54,"z":-16.58,"w":9.0,"d":11.0,"h":9.9,"ang":-1.6056},{"id":19,"t":0,"x":106.35,"z":0.16,"w":9.0,"d":7.0,"h":6.3,"ang":-1.6399},{"id":20,"t":1,"x":104.12,"z":15.9,"w":9.0,"d":11.0,"h":9.9,"ang":-1.596},{"id":21,"t":1,"x":131.54,"z":-38.13,"w":9.0,"d":11.0,"h":9.9,"ang":1.579},{"id":22,"t":1,"x":131.64,"z":-20.16,"w":9.0,"d":11.0,"h":9.9,"ang":1.4928},{"id":23,"t":0,"x":128.63,"z":-6.56,"w":9.0,"d":7.0,"h":6.3,"ang":1.613},{"id":24,"t":0,"x":129.43,"z":9.88,"w":9.0,"d":7.0,"h":6.3,"ang":1.565},{"id":25,"t":0,"x":130.23,"z":25.14,"w":9.0,"d":7.0,"h":6.3,"ang":1.6265}]/*END_HOUSES*/;
  const MODEL_FILES = ["Stone_Cottage_Exterior.glb", "City_House_Exterior.glb", "Apartment_Building_Exterior.glb"];
  const PLAYER_R = 0.45;

  for (const h of HOUSES) {            // precomputed broad-phase radius (squared)
    const r = Math.hypot(h.w, h.d) / 2 + PLAYER_R + 1.5;
    h.rr = r * r;
    h.rot = 0;                          // legacy field (old axis-aligned code paths)
  }

  /* ------------------------------------------------------------ collision */
  function hpush(p, h, r) {
    const dx = p.x - h.x, dz = p.z - h.z;
    if (dx * dx + dz * dz > h.rr) return;
    const c = Math.cos(h.ang), s = Math.sin(h.ang);
    const lx = dx * c - dz * s, lz = dx * s + dz * c;          // world -> local (inverse of three.js rotation.y)
    const ox = h.w / 2 + (r === undefined ? PLAYER_R : r) - Math.abs(lx);
    const oz = h.d / 2 + (r === undefined ? PLAYER_R : r) - Math.abs(lz);
    if (ox <= 0 || oz <= 0) return;
    let nx = 0, nz = 0;
    if (ox < oz) nx = (lx < 0 ? -1 : 1) * ox; else nz = (lz < 0 ? -1 : 1) * oz;
    p.x += nx * c + nz * s;
    p.z += -nx * s + nz * c;
  }

  /* ------------------------------------------------------------ GLB reading */
  const CT = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

  function parseGLB(buf) {
    const dv = new DataView(buf);
    if (dv.getUint32(0, true) !== 0x46546c67) throw new Error("not a GLB");
    let off = 12, json = null, bin = null;
    while (off < buf.byteLength) {
      const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
      const chunk = buf.slice(off + 8, off + 8 + len);
      if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
      else if (type === 0x004e4942) bin = chunk;
      off += 8 + len;
    }
    if (!json || !bin) throw new Error("bad GLB");
    return { json, bin };
  }

  function readAccessor(g, idx) {
    const a = g.json.accessors[idx], bv = g.json.bufferViews[a.bufferView];
    const T = CT[a.componentType], n = NC[a.type], bytes = T.BYTES_PER_ELEMENT;
    const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const stride = bv.byteStride || n * bytes;
    const out = new T(a.count * n);
    if (stride === n * bytes) {
      out.set(new T(g.bin.slice(base, base + a.count * n * bytes)));
    } else {
      const dv = new DataView(g.bin);
      for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) {
        const o = base + i * stride + k * bytes;
        out[i * n + k] = T === Float32Array ? dv.getFloat32(o, true) : T === Uint16Array ? dv.getUint16(o, true) : T === Uint32Array ? dv.getUint32(o, true) : T === Int16Array ? dv.getInt16(o, true) : T === Uint8Array ? dv.getUint8(o) : dv.getInt8(o);
      }
    }
    return out;
  }

  const texCache = new Map();      // identical images are decoded once, across models
  async function loadTexture(THREE, g, texIndex) {
    const tex = g.json.textures[texIndex], img = g.json.images[tex.source], bv = g.json.bufferViews[img.bufferView];
    const start = bv.byteOffset || 0, bytes = new Uint8Array(g.bin, start, bv.byteLength);
    let hsh = 2166136261;
    for (let i = 0; i < bytes.length; i += 7) hsh = Math.imul(hsh ^ bytes[i], 16777619);
    const key = bytes.length + ":" + (hsh >>> 0);
    if (texCache.has(key)) return texCache.get(key);
    const p = (async () => {
      const blob = new Blob([g.bin.slice(start, start + bv.byteLength)], { type: img.mimeType || "image/png" });
      const el = new Image();
      el.src = URL.createObjectURL(blob);
      await el.decode();
      const t = new THREE.Texture(el);
      t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true;
      return t;
    })();
    texCache.set(key, p);
    return p;
  }

  /** Loads one house model -> {parts:[{geo,mat,glass}], w, d}. Node translations are baked in,
      the "Ground" slab is dropped (the village terrain is the ground), and the model is
      re-centred on its footprint so instances can be placed by their centre. */
  async function loadModel(THREE, url, W, D) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + " " + r.status);
    const g = parseGLB(await r.arrayBuffer());
    const J = g.json, groups = new Map();
    for (const node of J.nodes) {
      if (node.mesh === undefined) continue;
      if (/^ground/i.test(node.name || "")) continue;
      const tr = node.translation || [0, 0, 0];
      for (const prim of J.meshes[node.mesh].primitives) {
        const gr = groups.get(prim.material) || { pos: [], nor: [], uv: [], idx: [], base: 0 };
        groups.set(prim.material, gr);
        const P = readAccessor(g, prim.attributes.POSITION), Nn = readAccessor(g, prim.attributes.NORMAL);
        const U = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(g, prim.attributes.TEXCOORD_0) : new Float32Array((P.length / 3) * 2);
        for (let i = 0; i < P.length; i += 3) gr.pos.push(P[i] + tr[0] - W / 2, P[i + 1] + tr[1], P[i + 2] + tr[2] - D / 2);
        for (let i = 0; i < Nn.length; i++) gr.nor.push(Nn[i]);
        for (let i = 0; i < U.length; i++) gr.uv.push(U[i]);
        const I = prim.indices !== undefined ? readAccessor(g, prim.indices) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
        for (let i = 0; i < I.length; i++) gr.idx.push(I[i] + gr.base);
        gr.base += P.length / 3;
      }
    }
    const parts = [];
    for (const [mi, gr] of groups) {
      const m = J.materials[mi] || {}, pbr = m.pbrMetallicRoughness || {};
      const f = pbr.baseColorFactor || [1, 1, 1, 1];
      const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(f[0], f[1], f[2]) });
      const glass = /glass/i.test(m.name || "");
      if (pbr.baseColorTexture) mat.map = await loadTexture(THREE, g, pbr.baseColorTexture.index);
      if (glass) mat.emissive = new THREE.Color(0xffc66b), mat.emissiveIntensity = 0;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(gr.pos), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(gr.nor), 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(gr.uv), 2));
      geo.setIndex(new THREE.BufferAttribute(gr.base > 65535 ? new Uint32Array(gr.idx) : new Uint16Array(gr.idx), 1));
      parts.push({ geo, mat, glass });
    }
    return { parts, w: W, d: D };
  }

  /* ------------------------------------------------------------ houses */
  let models = null;
  const glassMats = [];

  function buildHouses(THREE, hf) {
    const grp = new THREE.Group(); grp.name = "village-houses";
    const mats = [], q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
    const skirtMat = new THREE.MeshLambertMaterial({ color: 0x77736a });
    const skirtGeo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const byType = [[], [], []];
    for (const h of HOUSES) byType[h.t].push(h);
    const skirts = [];
    for (let t = 0; t < 3; t++) {
      const list = byType[t]; if (!list.length || !models[t]) continue;
      // terrain fit: floor level follows the terrain under the footprint; a stone plinth hides any gap
      const placed = list.map((h) => {
        const c = Math.cos(h.ang), s = Math.sin(h.ang);
        let lo = 1e9, hi = -1e9, sum = 0, n = 0;
        for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0], [0, -1.15], [0, 1]]) {
          const lx = a * h.w / 2, lz = b * h.d / 2;
          const y = hf(h.x + lx * c + lz * s, h.z - lx * s + lz * c);
          lo = Math.min(lo, y); hi = Math.max(hi, y); sum += y; n++;
        }
        const y0 = Math.max(sum / n, hi - 0.45) + 0.02;
        skirts.push({ h, c, s, yb: lo - 0.7, yt: y0 + 0.32 });
        return { h, y0 };
      });
      for (const part of models[t].parts) {
        const im = new THREE.InstancedMesh(part.geo, part.mat, placed.length);
        placed.forEach(({ h, y0 }, i) => {
          q.setFromAxisAngle(up, h.ang);
          im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(h.x, y0, h.z), q, one));
        });
        im.instanceMatrix.needsUpdate = true;
        im.frustumCulled = false; im.castShadow = true; im.receiveShadow = true;
        grp.add(im);
        if (part.glass && glassMats.indexOf(part.mat) < 0) glassMats.push(part.mat);
      }
    }
    if (skirts.length) {
      const im = new THREE.InstancedMesh(skirtGeo, skirtMat, skirts.length);
      skirts.forEach(({ h, yb, yt }, i) => {
        q.setFromAxisAngle(up, h.ang);
        im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(h.x, yb, h.z), q, new THREE.Vector3(h.w + 0.35, yt - yb, h.d + 0.35)));
      });
      im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; im.castShadow = false; im.receiveShadow = true;
      grp.add(im);
    }
    return grp;
  }

  /* ------------------------------------------------------------ roads */
  const KIND = {
    main:    { c: [0.60, 0.54, 0.43], y: 0.10 },   // perimeter road: packed gravel
    village: { c: [0.64, 0.58, 0.46], y: 0.11 },   // village streets
    dirt2:   { c: [0.52, 0.42, 0.30], y: 0.12 },   // long country tracks
    dirt:    { c: [0.47, 0.37, 0.25], y: 0.13 },   // dirt tracks to plots
    lane:    { c: [0.57, 0.49, 0.37], y: 0.14 },
  };
  const GRASS = [0.30, 0.40, 0.21];
  const CELL = 128;

  function hash(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

  function buildRoads(THREE, data, hf) {
    const grp = new THREE.Group(); grp.name = "roads";
    const cells = new Map();
    const matOf = {};
    for (const k in KIND) matOf[k] = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    let seed = 0;
    for (const road of data.roads) {
      const kd = KIND[road.k] || KIND.dirt, p = road.p, n = p.length / 2;
      if (n < 2) continue;
      const hw = road.w / 2;
      const offs = [-hw * 1.18, -hw * 0.82, hw * 0.82, hw * 1.18];    // outer pair fades into the grass
      const rows = [];
      for (let i = 0; i < n; i++) {
        const x = p[i * 2], z = p[i * 2 + 1];
        const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1);
        let tx = p[b * 2] - p[a * 2], tz = p[b * 2 + 1] - p[a * 2 + 1];
        const L = Math.hypot(tx, tz) || 1; tx /= L; tz /= L;
        const nx = -tz, nz = tx, v = 0.94 + 0.12 * hash(seed + i);
        const row = [];
        for (let k = 0; k < 4; k++) {
          const px = x + nx * offs[k], pz = z + nz * offs[k], edge = k === 0 || k === 3;
          const m = edge ? 0.55 : 0;
          row.push({
            x: px, y: hf(px, pz) + kd.y, z: pz,
            r: (kd.c[0] * (1 - m) + GRASS[0] * m) * v, g: (kd.c[1] * (1 - m) + GRASS[1] * m) * v, b: (kd.c[2] * (1 - m) + GRASS[2] * m) * v,
          });
        }
        rows.push(row);
      }
      seed += n;
      for (let i = 0; i < n - 1; i++) {
        const mx = (p[i * 2] + p[i * 2 + 2]) / 2, mz = (p[i * 2 + 1] + p[i * 2 + 3]) / 2;
        const key = Math.floor(mx / CELL) + "," + Math.floor(mz / CELL) + "," + road.k;
        let c = cells.get(key); if (!c) cells.set(key, c = { kind: road.k, pos: [], col: [], idx: [] });
        for (let k = 0; k < 3; k++) {
          const A = rows[i][k], B = rows[i][k + 1], C = rows[i + 1][k], D = rows[i + 1][k + 1];
          const base = c.pos.length / 3;
          for (const V of [A, B, C, D]) { c.pos.push(V.x, V.y, V.z); c.col.push(V.r, V.g, V.b); }
          // choose the winding so the face points up (normal.y > 0)
          const ax = B.x - A.x, az = B.z - A.z, bx = C.x - A.x, bz = C.z - A.z;
          if (az * bx - ax * bz > 0) c.idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
          else c.idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }
    }
    for (const c of cells.values()) {
      const geo = new THREE.BufferGeometry();
      const nrm = new Float32Array(c.pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(c.pos), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(c.col), 3));
      geo.setIndex(new THREE.BufferAttribute(c.pos.length / 3 > 65535 ? new Uint32Array(c.idx) : new Uint16Array(c.idx), 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, matOf[c.kind] || matOf.dirt);
      mesh.receiveShadow = true;
      grp.add(mesh);
    }
    return grp;
  }

  /* ------------------------------------------------------------ public API */
  let roadData = null;
  const api = {
    houses: HOUSES,
    hpush,
    get roads() { return roadData ? roadData.roads : null; },
    /** Loads the models + road file. Never throws. */
    async load(THREE) {
      try {
        const res = await Promise.all(MODEL_FILES.map((f, i) => {
          const sample = HOUSES.find((h) => h.t === i);
          return sample ? loadModel(THREE, "/" + f, sample.w, sample.d) : Promise.resolve(null);
        }));
        models = res;
      } catch (e) { console.warn("[world_extras] house models unavailable, using the simple village:", e); models = null; }
      try {
        const r = await fetch("/world_roads.json");
        if (r.ok) roadData = await r.json();
      } catch (e) { console.warn("[world_extras] roads unavailable:", e); roadData = null; }
      api.modelsReady = !!models;
      return { houses: !!models, roads: !!roadData };
    },
    modelsReady: false,
    /** Adds houses + roads to the scene. Returns true when the GLB houses are in place. */
    addToScene(THREE, scene, hf) {
      try { if (roadData) scene.add(buildRoads(THREE, roadData, hf)); } catch (e) { console.warn("[world_extras] roads failed:", e); }
      try { if (models) { scene.add(buildHouses(THREE, hf)); return true; } } catch (e) { console.warn("[world_extras] houses failed:", e); }
      return false;
    },
    setNight(v) { for (const m of glassMats) m.emissiveIntensity = v * 0.9; },
    /** world-map drawing helpers (ctx, sx, sz = world->screen, s = pixels per metre) */
    drawMapRoads(ctx, sx, sz, s) {
      if (!roadData) return;
      const step = s < 0.12 ? 5 : s < 0.35 ? 3 : 1;
      const style = { dirt: ["#cdb58a", 1.2], dirt2: ["#dcc79a", 1.6], main: ["#f0e3b8", 2.4], village: ["#f6ecc8", 2.4], lane: ["#cdb58a", 1.4] };
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      for (const k of ["dirt", "lane", "dirt2", "main", "village"]) {
        const st = style[k];
        ctx.strokeStyle = st[0];
        for (const r of roadData.roads) {
          if (r.k !== k) continue;
          ctx.lineWidth = Math.max(st[1], r.w * s * 0.9);
          ctx.beginPath();
          const p = r.p, n = p.length / 2;
          for (let i = 0; i < n; i += step) { const X = sx(p[i * 2]), Z = sz(p[i * 2 + 1]); i ? ctx.lineTo(X, Z) : ctx.moveTo(X, Z); }
          ctx.lineTo(sx(p[(n - 1) * 2]), sz(p[(n - 1) * 2 + 1]));
          ctx.stroke();
        }
      }
    },
    drawMapHouse(ctx, sx, sz, s, h) {
      const c = Math.cos(h.ang), si = Math.sin(h.ang);
      ctx.beginPath();
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], i) => {
        const lx = a * h.w / 2, lz = b * h.d / 2;
        const X = sx(h.x + lx * c + lz * si), Z = sz(h.z - lx * si + lz * c);
        i ? ctx.lineTo(X, Z) : ctx.moveTo(X, Z);
      });
      ctx.closePath(); ctx.fill();
    },
  };
  window.PG_Extras = api;
})();
