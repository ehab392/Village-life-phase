"use strict";
/* ===========================================================================
   world_extras.js  —  village houses (Small_House / Medium_House / Large_Villa GLB, LOD0-2),
   village props (lamps, benches, plazas, entrance pillars) and the road network
   ---------------------------------------------------------------------------
   * HOUSES  : fixed village layout, embedded here AND in server.mjs (keep in sync):
              python3 tools/gen_village_v2.py && python3 tools/apply_village_v2.py
   * Houses : each model is loaded once per LOD (LOD0 <= 32 m, LOD1 <= 85 m, LOD2 beyond) and drawn with
              InstancedMesh per material; only the LOD of each house that is currently needed is drawn.
              LOD0 doors are separate meshes (hinge pivot) that swing open when a player is close.
   * Colliders : exact ground-floor colliders from houses/house_models.json (walls, posts, rails, closed
              doors). Same maths as the server (pushOutOfHouse). A door is passable while the player is
              within DOOR_OPEN_R of it, which is also when it is drawn open.
   * Ground : terrain under each house is levelled (vhHeight, mirrored in server.mjs VH_height).
   * Roads  : world_roads_v2.json -> ribbon meshes draped on the terrain, built per 128 m cell on demand
              (when the cell's height tiles are loaded and the player is within ~950 m) and disposed when far.
   Everything is optional: if a GLB or data file fails to load the game falls back to the simple village.
   =========================================================================== */
(function () {
  const HOUSES = /*HOUSES*/[{"id":0,"t":1,"x":100.92,"z":197.09,"w":15.55,"d":13.2,"h":9.0,"ang":-1.0777,"ox":101.92,"oz":195.79,"y":64.17,"fp":[-7.1,8.45,-5.1,8.1]},{"id":1,"t":1,"x":49.54,"z":201.26,"w":15.55,"d":13.2,"h":9.0,"ang":2.2395,"ox":48.78,"oz":202.72,"y":64.53,"fp":[-7.1,8.45,-5.1,8.1]},{"id":2,"t":1,"x":310.38,"z":-264.42,"w":15.55,"d":13.2,"h":9.0,"ang":1.3516,"ox":308.77,"oz":-264.09,"y":66.82,"fp":[-7.1,8.45,-5.1,8.1]},{"id":3,"t":1,"x":264.45,"z":-200.33,"w":15.55,"d":13.2,"h":9.0,"ang":0.7173,"ox":262.95,"oz":-201.02,"y":65.6,"fp":[-7.1,8.45,-5.1,8.1]},{"id":4,"t":2,"x":241.53,"z":-189.18,"w":18.2,"d":17.4,"h":9.0,"ang":0.7171,"ox":240.48,"oz":-190.38,"y":65.59,"fp":[-9.1,9.1,-7.1,10.3]},{"id":5,"t":0,"x":227.08,"z":-169.65,"w":9.2,"d":9.6,"h":9.0,"ang":0.5135,"ox":226.49,"oz":-170.69,"y":65.26,"fp":[-4.6,4.6,-3.6,6.0]},{"id":6,"t":0,"x":203.93,"z":-148.27,"w":9.2,"d":9.6,"h":9.0,"ang":0.7007,"ox":203.16,"oz":-149.19,"y":64.78,"fp":[-4.6,4.6,-3.6,6.0]},{"id":7,"t":0,"x":190.41,"z":-131.88,"w":9.2,"d":9.6,"h":9.0,"ang":0.777,"ox":189.57,"oz":-132.74,"y":64.76,"fp":[-4.6,4.6,-3.6,6.0]},{"id":8,"t":0,"x":156.28,"z":-114.01,"w":9.2,"d":9.6,"h":9.0,"ang":0.0791,"ox":156.19,"oz":-115.21,"y":64.95,"fp":[-4.6,4.6,-3.6,6.0]},{"id":9,"t":0,"x":345.28,"z":-231.35,"w":9.2,"d":9.6,"h":9.0,"ang":-2.2105,"ox":346.25,"oz":-230.63,"y":66.78,"fp":[-4.6,4.6,-3.6,6.0]},{"id":10,"t":1,"x":316.09,"z":-190.17,"w":15.55,"d":13.2,"h":9.0,"ang":-2.2321,"ox":317.69,"oz":-189.78,"y":65.8,"fp":[-7.1,8.45,-5.1,8.1]},{"id":11,"t":1,"x":294.92,"z":-175.98,"w":15.55,"d":13.2,"h":9.0,"ang":-2.3346,"ox":296.47,"oz":-175.43,"y":65.83,"fp":[-7.1,8.45,-5.1,8.1]},{"id":12,"t":0,"x":241.72,"z":-120.64,"w":9.2,"d":9.6,"h":9.0,"ang":-2.2608,"ox":242.64,"oz":-119.88,"y":65.22,"fp":[-4.6,4.6,-3.6,6.0]},{"id":13,"t":0,"x":224.12,"z":-106.93,"w":9.2,"d":9.6,"h":9.0,"ang":-2.2902,"ox":225.02,"oz":-106.14,"y":64.87,"fp":[-4.6,4.6,-3.6,6.0]},{"id":14,"t":0,"x":229.19,"z":-246.89,"w":9.2,"d":9.6,"h":9.0,"ang":-0.1917,"ox":229.42,"oz":-248.07,"y":66.08,"fp":[-4.6,4.6,-3.6,6.0]},{"id":15,"t":2,"x":190.65,"z":113.45,"w":18.2,"d":17.4,"h":9.0,"ang":-1.2982,"ox":192.19,"oz":113.02,"y":64.3,"fp":[-9.1,9.1,-7.1,10.3]},{"id":16,"t":2,"x":172.42,"z":73.27,"w":18.2,"d":17.4,"h":9.0,"ang":-1.2599,"ox":173.95,"oz":72.78,"y":64.07,"fp":[-9.1,9.1,-7.1,10.3]},{"id":17,"t":1,"x":119.24,"z":79.27,"w":15.55,"d":13.2,"h":9.0,"ang":1.7008,"ox":117.84,"oz":80.13,"y":63.94,"fp":[-7.1,8.45,-5.1,8.1]},{"id":18,"t":2,"x":-95.8,"z":-78.43,"w":18.2,"d":17.4,"h":9.0,"ang":0.2231,"ox":-96.15,"oz":-79.99,"y":64.99,"fp":[-9.1,9.1,-7.1,10.3]},{"id":19,"t":0,"x":-57.84,"z":-52.83,"w":9.2,"d":9.6,"h":9.0,"ang":-2.5353,"ox":-57.15,"oz":-51.84,"y":64.83,"fp":[-4.6,4.6,-3.6,6.0]},{"id":20,"t":1,"x":-88.8,"z":-38.43,"w":15.55,"d":13.2,"h":9.0,"ang":-2.9445,"ox":-87.85,"oz":-37.09,"y":64.83,"fp":[-7.1,8.45,-5.1,8.1]},{"id":21,"t":0,"x":-120.47,"z":-29.05,"w":9.2,"d":9.6,"h":9.0,"ang":-2.6519,"ox":-119.91,"oz":-27.99,"y":64.82,"fp":[-4.6,4.6,-3.6,6.0]},{"id":22,"t":1,"x":-25.69,"z":-205.6,"w":15.55,"d":13.2,"h":9.0,"ang":0.9419,"ox":-27.3,"oz":-205.94,"y":66.25,"fp":[-7.1,8.45,-5.1,8.1]},{"id":23,"t":2,"x":-48.29,"z":-175.38,"w":18.2,"d":17.4,"h":9.0,"ang":1.4733,"ox":-49.89,"oz":-175.53,"y":66.11,"fp":[-9.1,9.1,-7.1,10.3]},{"id":24,"t":1,"x":-42.26,"z":-149.31,"w":15.55,"d":13.2,"h":9.0,"ang":1.383,"ox":-43.86,"oz":-148.92,"y":66.29,"fp":[-7.1,8.45,-5.1,8.1]},{"id":25,"t":2,"x":-55.01,"z":-111.04,"w":18.2,"d":17.4,"h":9.0,"ang":1.4848,"ox":-56.6,"oz":-111.18,"y":65.86,"fp":[-9.1,9.1,-7.1,10.3]},{"id":26,"t":0,"x":5.29,"z":-180.26,"w":9.2,"d":9.6,"h":9.0,"ang":-2.2143,"ox":6.25,"oz":-179.54,"y":66.34,"fp":[-4.6,4.6,-3.6,6.0]},{"id":27,"t":0,"x":-5.07,"z":-162.17,"w":9.2,"d":9.6,"h":9.0,"ang":-1.7674,"ox":-3.89,"oz":-161.94,"y":66.18,"fp":[-4.6,4.6,-3.6,6.0]},{"id":28,"t":1,"x":-6.86,"z":-121.91,"w":15.55,"d":13.2,"h":9.0,"ang":-1.595,"ox":-5.34,"oz":-122.55,"y":66.15,"fp":[-7.1,8.45,-5.1,8.1]},{"id":29,"t":0,"x":-118.9,"z":-84.29,"w":9.2,"d":9.6,"h":9.0,"ang":-1.8045,"ox":-117.73,"oz":-84.01,"y":64.9,"fp":[-4.6,4.6,-3.6,6.0]},{"id":30,"t":1,"x":-159.83,"z":-57.3,"w":15.55,"d":13.2,"h":9.0,"ang":1.3095,"ox":-161.46,"oz":-57.04,"y":64.87,"fp":[-7.1,8.45,-5.1,8.1]},{"id":31,"t":0,"x":-156.73,"z":-78.6,"w":9.2,"d":9.6,"h":9.0,"ang":-2.3483,"ox":-155.88,"oz":-77.76,"y":65.02,"fp":[-4.6,4.6,-3.6,6.0]},{"id":32,"t":2,"x":-85.66,"z":-123.2,"w":18.2,"d":17.4,"h":9.0,"ang":-1.9749,"ox":-84.19,"oz":-122.57,"y":65.9,"fp":[-9.1,9.1,-7.1,10.3]},{"id":33,"t":0,"x":-49.49,"z":-209.41,"w":9.2,"d":9.6,"h":9.0,"ang":-1.5446,"ox":-48.29,"oz":-209.44,"y":66.01,"fp":[-4.6,4.6,-3.6,6.0]},{"id":34,"t":0,"x":-43.02,"z":-228.33,"w":9.2,"d":9.6,"h":9.0,"ang":-1.8525,"ox":-41.87,"oz":-228.0,"y":66.16,"fp":[-4.6,4.6,-3.6,6.0]},{"id":35,"t":2,"x":-30.58,"z":-263.61,"w":18.2,"d":17.4,"h":9.0,"ang":-1.6265,"ox":-28.98,"oz":-263.52,"y":66.53,"fp":[-9.1,9.1,-7.1,10.3]},{"id":36,"t":0,"x":-40.45,"z":-293.09,"w":9.2,"d":9.6,"h":9.0,"ang":-1.6776,"ox":-39.26,"oz":-292.97,"y":66.27,"fp":[-4.6,4.6,-3.6,6.0]},{"id":37,"t":0,"x":43.64,"z":-265.86,"w":9.2,"d":9.6,"h":9.0,"ang":-2.9731,"ox":43.84,"oz":-264.67,"y":66.38,"fp":[-4.6,4.6,-3.6,6.0]},{"id":38,"t":2,"x":83.39,"z":-266.0,"w":18.2,"d":17.4,"h":9.0,"ang":-3.1253,"ox":83.41,"oz":-264.4,"y":66.26,"fp":[-9.1,9.1,-7.1,10.3]},{"id":39,"t":2,"x":115.35,"z":-274.06,"w":18.2,"d":17.4,"h":9.0,"ang":-2.7125,"ox":116.01,"oz":-272.61,"y":66.22,"fp":[-9.1,9.1,-7.1,10.3]},{"id":40,"t":1,"x":160.86,"z":-290.77,"w":15.55,"d":13.2,"h":9.0,"ang":-2.4537,"ox":162.33,"oz":-290.04,"y":66.62,"fp":[-7.1,8.45,-5.1,8.1]},{"id":41,"t":0,"x":184.52,"z":-292.01,"w":9.2,"d":9.6,"h":9.0,"ang":2.8984,"ox":184.23,"oz":-290.84,"y":67.05,"fp":[-4.6,4.6,-3.6,6.0]},{"id":42,"t":1,"x":231.7,"z":-285.3,"w":15.55,"d":13.2,"h":9.0,"ang":2.9666,"ox":232.11,"oz":-283.71,"y":66.97,"fp":[-7.1,8.45,-5.1,8.1]},{"id":43,"t":2,"x":267.15,"z":-258.98,"w":18.2,"d":17.4,"h":9.0,"ang":-3.1715,"ox":267.1,"oz":-257.38,"y":66.27,"fp":[-9.1,9.1,-7.1,10.3]},{"id":44,"t":0,"x":352.28,"z":-248.76,"w":9.2,"d":9.6,"h":9.0,"ang":2.2789,"ox":351.37,"oz":-247.98,"y":67.23,"fp":[-4.6,4.6,-3.6,6.0]},{"id":45,"t":2,"x":346.38,"z":-204.06,"w":18.2,"d":17.4,"h":9.0,"ang":0.8431,"ox":345.19,"oz":-205.12,"y":66.17,"fp":[-9.1,9.1,-7.1,10.3]},{"id":46,"t":1,"x":336.59,"z":-178.89,"w":15.55,"d":13.2,"h":9.0,"ang":1.0054,"ox":334.96,"oz":-179.13,"y":65.89,"fp":[-7.1,8.45,-5.1,8.1]},{"id":47,"t":1,"x":325.48,"z":-141.54,"w":15.55,"d":13.2,"h":9.0,"ang":1.4914,"ox":323.93,"oz":-140.99,"y":65.88,"fp":[-7.1,8.45,-5.1,8.1]},{"id":48,"t":0,"x":329.22,"z":-117.48,"w":9.2,"d":9.6,"h":9.0,"ang":1.7399,"ox":328.03,"oz":-117.28,"y":65.92,"fp":[-4.6,4.6,-3.6,6.0]},{"id":49,"t":1,"x":401.02,"z":11.05,"w":15.55,"d":13.2,"h":9.0,"ang":0.8759,"ox":399.44,"oz":10.61,"y":65.85,"fp":[-7.1,8.45,-5.1,8.1]},{"id":50,"t":1,"x":373.63,"z":22.49,"w":15.55,"d":13.2,"h":9.0,"ang":0.0435,"ox":372.89,"oz":21.02,"y":66.13,"fp":[-7.1,8.45,-5.1,8.1]},{"id":51,"t":1,"x":310.05,"z":47.01,"w":15.55,"d":13.2,"h":9.0,"ang":0.726,"ox":308.55,"oz":46.33,"y":65.42,"fp":[-7.1,8.45,-5.1,8.1]},{"id":52,"t":2,"x":291.16,"z":66.68,"w":18.2,"d":17.4,"h":9.0,"ang":0.7555,"ox":290.06,"oz":65.52,"y":65.05,"fp":[-9.1,9.1,-7.1,10.3]},{"id":53,"t":0,"x":276.56,"z":82.85,"w":9.2,"d":9.6,"h":9.0,"ang":0.4718,"ox":276.02,"oz":81.78,"y":64.65,"fp":[-4.6,4.6,-3.6,6.0]},{"id":54,"t":1,"x":250.09,"z":94.71,"w":15.55,"d":13.2,"h":9.0,"ang":0.7222,"ox":248.59,"oz":94.03,"y":64.32,"fp":[-7.1,8.45,-5.1,8.1]},{"id":55,"t":0,"x":237.65,"z":110.18,"w":9.2,"d":9.6,"h":9.0,"ang":0.7336,"ox":236.85,"oz":109.28,"y":64.44,"fp":[-4.6,4.6,-3.6,6.0]},{"id":56,"t":1,"x":222.29,"z":124.79,"w":15.55,"d":13.2,"h":9.0,"ang":0.7727,"ox":220.76,"oz":124.18,"y":64.41,"fp":[-7.1,8.45,-5.1,8.1]},{"id":57,"t":2,"x":200.2,"z":141.56,"w":18.2,"d":17.4,"h":9.0,"ang":0.8512,"ox":199.0,"oz":140.51,"y":64.13,"fp":[-9.1,9.1,-7.1,10.3]},{"id":58,"t":2,"x":138.74,"z":137.0,"w":18.2,"d":17.4,"h":9.0,"ang":-0.396,"ox":139.36,"oz":135.52,"y":64.2,"fp":[-9.1,9.1,-7.1,10.3]},{"id":59,"t":1,"x":102.11,"z":123.18,"w":15.55,"d":13.2,"h":9.0,"ang":-0.1879,"ox":101.73,"oz":121.58,"y":64.04,"fp":[-7.1,8.45,-5.1,8.1]},{"id":60,"t":2,"x":61.57,"z":122.11,"w":18.2,"d":17.4,"h":9.0,"ang":0.2304,"ox":61.2,"oz":120.55,"y":64.0,"fp":[-9.1,9.1,-7.1,10.3]},{"id":61,"t":0,"x":34.3,"z":133.07,"w":9.2,"d":9.6,"h":9.0,"ang":-0.3388,"ox":34.7,"oz":131.94,"y":63.99,"fp":[-4.6,4.6,-3.6,6.0]},{"id":62,"t":2,"x":0.22,"z":102.49,"w":18.2,"d":17.4,"h":9.0,"ang":-0.5673,"ox":1.08,"oz":101.14,"y":64.24,"fp":[-9.1,9.1,-7.1,10.3]},{"id":63,"t":2,"x":-22.17,"z":84.41,"w":18.2,"d":17.4,"h":9.0,"ang":-0.7998,"ox":-21.02,"oz":83.3,"y":64.29,"fp":[-9.1,9.1,-7.1,10.3]},{"id":64,"t":1,"x":-40.43,"z":62.23,"w":15.55,"d":13.2,"h":9.0,"ang":-1.0449,"ox":-39.47,"oz":60.89,"y":64.41,"fp":[-7.1,8.45,-5.1,8.1]},{"id":65,"t":1,"x":-58.65,"z":37.39,"w":15.55,"d":13.2,"h":9.0,"ang":-0.8598,"ox":-57.95,"oz":35.9,"y":64.38,"fp":[-7.1,8.45,-5.1,8.1]}]/*END_HOUSES*/;
  const PLAYER_R = 0.45, DOOR_OPEN_R = 2.1;
  const VH_FEET = 0.3, VH_RAMP = 1.6, VH_BLEND = 5;
  const LOD_D = [32, 85], HIDE_D = 560;
  let MODELS = null;                    // house_models.json -> models[]
  let lodScale = 1;

  for (const h of HOUSES) {
    h.rr = (Math.hypot(h.w, h.d) / 2 + PLAYER_R + 1.5) ** 2;   // broad-phase radius (squared)
    h.rot = 0; h.c = Math.cos(h.ang); h.s = Math.sin(h.ang);
  }

  /* ------------------------------------------------------------ collision */
  function boxPush(p, h, r) {           // legacy oriented box (used until the model data is loaded)
    const dx = p.x - h.x, dz = p.z - h.z;
    if (dx * dx + dz * dz > h.rr) return;
    const c = h.c, s = h.s;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    const ox = h.w / 2 + r - Math.abs(lx), oz = h.d / 2 + r - Math.abs(lz);
    if (ox <= 0 || oz <= 0) return;
    let nx = 0, nz = 0;
    if (ox < oz) nx = (lx < 0 ? -1 : 1) * ox; else nz = (lz < 0 ? -1 : 1) * oz;
    p.x += nx * c + nz * s; p.z += -nx * s + nz * c;
  }
  function hpush(p, h, r) {
    r = r === undefined ? PLAYER_R : r;
    const M = MODELS && MODELS[h.t];
    if (!M) return boxPush(p, h, r);
    const dx = p.x - h.x, dz = p.z - h.z;
    if (dx * dx + dz * dz > h.rr) return;
    const c = h.c, s = h.s, ex = p.x - h.ox, ez = p.z - h.oz;
    let lx = ex * c - ez * s, lz = ex * s + ez * c;
    const push = (b) => {
      if (lx <= b[0] - r || lx >= b[2] + r || lz <= b[1] - r || lz >= b[3] + r) return;
      const cx = (b[0] + b[2]) / 2, cz = (b[1] + b[3]) / 2;
      const px = (b[2] - b[0]) / 2 + r - Math.abs(lx - cx), pz = (b[3] - b[1]) / 2 + r - Math.abs(lz - cz);
      if (px < pz) lx += (lx < cx ? -1 : 1) * px; else lz += (lz < cz ? -1 : 1) * pz;
    };
    for (let it = 0; it < 2; it++) {
      for (const b of M.blockers) push(b);
      for (const d of M.doors) if (Math.hypot(lx - d.c[0], lz - d.c[1]) > DOOR_OPEN_R) push(d.box);
    }
    p.x = h.ox + lx * c + lz * s; p.z = h.oz - lx * s + lz * c;
  }
  /** terrain levelling under/around the houses (identical to server.mjs VH_height) */
  function vhHeight(x, z, h) {
    let sw = 0, sT = 0, maxw = 0;
    for (const q of HOUSES) {
      const dx = x - q.x, dz = z - q.z, R = Math.hypot(q.w, q.d) / 2 + VH_RAMP + VH_BLEND;
      if (dx * dx + dz * dz > R * R) continue;
      const ex = x - q.ox, ez = z - q.oz, lx = ex * q.c - ez * q.s, lz = ex * q.s + ez * q.c, fp = q.fp;
      const d = Math.hypot(Math.max(fp[0] - lx, 0, lx - fp[1]), Math.max(fp[2] - lz, 0, lz - fp[3]));
      let k, T;
      if (d <= 0) { k = 1; T = q.y + VH_FEET; }
      else if (d < VH_RAMP) { const t = d / VH_RAMP; k = 1; T = q.y + VH_FEET * (1 - t * t * (3 - 2 * t)); }
      else if (d < VH_RAMP + VH_BLEND) { const t = (d - VH_RAMP) / VH_BLEND; k = 1 - t * t * (3 - 2 * t); T = q.y; }
      else continue;
      sw += k; sT += k * T; if (k > maxw) maxw = k;
    }
    return maxw ? h * (1 - maxw) + sT / sw * maxw : h;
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
      try { await el.decode(); } finally { URL.revokeObjectURL(el.src); }      // لا يبقى الملف محجوزاً في الذاكرة
      const t = new THREE.Texture(el);
      t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true;
      return t;
    })();
    texCache.set(key, p);
    return p;
  }

  /** Loads one GLB -> {statics:[{geo,mat,glass}], doors:[{id,t:[x,y,z],parts:[{geo,mat}]}]}.
      Models keep their own origin (centre of the house on the ground, facade +Z, metres).
      Door nodes (Door_xx) are kept separate: their meshes are pivot-local, the node translation is the hinge. */
  async function loadModel(THREE, url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(url + " " + r.status);
    const g = parseGLB(await r.arrayBuffer());
    const J = g.json, groups = new Map(), doorNodes = [];
    const matCache = new Map();
    const getMat = async (mi) => {
      if (matCache.has(mi)) return matCache.get(mi);
      const m = J.materials[mi] || {}, pbr = m.pbrMetallicRoughness || {}, f = pbr.baseColorFactor || [1, 1, 1, 1];
      const glass = /glass/i.test(m.name || ""), dark = /window_dark/i.test(m.name || "");
      const mat = new THREE.MeshLambertMaterial({ color: new THREE.Color(f[0], f[1], f[2]) });
      if (pbr.baseColorTexture) mat.map = await loadTexture(THREE, g, pbr.baseColorTexture.index);
      if (glass) { mat.transparent = true; mat.opacity = Math.max(0.25, f[3]); mat.depthWrite = false; mat.emissive = new THREE.Color(0xffc66b); mat.emissiveIntensity = 0; }
      else if (dark) { mat.emissive = new THREE.Color(0xffc66b); mat.emissiveIntensity = 0; }
      const out = { mat, glass: glass || dark }; matCache.set(mi, out); return out;
    };
    const geoOf = (gr) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(gr.pos), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(gr.nor), 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(gr.uv), 2));
      geo.setIndex(new THREE.BufferAttribute(gr.base > 65535 ? new Uint32Array(gr.idx) : new Uint16Array(gr.idx), 1));
      return geo;
    };
    const addPrim = (groupsMap, prim, tr) => {
      const gr = groupsMap.get(prim.material) || { pos: [], nor: [], uv: [], idx: [], base: 0 };
      groupsMap.set(prim.material, gr);
      const P = readAccessor(g, prim.attributes.POSITION), Nn = readAccessor(g, prim.attributes.NORMAL);
      const U = prim.attributes.TEXCOORD_0 !== undefined ? readAccessor(g, prim.attributes.TEXCOORD_0) : new Float32Array((P.length / 3) * 2);
      for (let i = 0; i < P.length; i += 3) gr.pos.push(P[i] + tr[0], P[i + 1] + tr[1], P[i + 2] + tr[2]);
      for (let i = 0; i < Nn.length; i++) gr.nor.push(Nn[i]);
      for (let i = 0; i < U.length; i++) gr.uv.push(U[i]);
      const I = prim.indices !== undefined ? readAccessor(g, prim.indices) : Uint32Array.from({ length: P.length / 3 }, (_, i) => i);
      for (let i = 0; i < I.length; i++) gr.idx.push(I[i] + gr.base);
      gr.base += P.length / 3;
    };
    for (const node of J.nodes) {
      if (node.mesh === undefined) continue;
      if (/^ground/i.test(node.name || "")) continue;
      const tr = node.translation || [0, 0, 0];
      if (/^door_/i.test(node.name || "")) {
        const dg = new Map();
        for (const prim of J.meshes[node.mesh].primitives) addPrim(dg, prim, [0, 0, 0]);
        doorNodes.push({ id: node.name, t: tr.slice(), groups: dg });
        continue;
      }
      for (const prim of J.meshes[node.mesh].primitives) addPrim(groups, prim, tr);
    }
    const statics = [];
    for (const [mi, gr] of groups) { const m = await getMat(mi); statics.push({ geo: geoOf(gr), mat: m.mat, glass: m.glass }); }
    const doors = [];
    for (const dn of doorNodes) {
      const parts = [];
      for (const [mi, gr] of dn.groups) { const m = await getMat(mi); parts.push({ geo: geoOf(gr), mat: m.mat }); }
      doors.push({ id: dn.id, t: dn.t, parts });
    }
    return { statics, doors };
  }

  /* ------------------------------------------------------------ houses (LOD instancing + doors) */
  const FILES = ["Small_House", "Medium_House", "Large_Villa"];
  let lods = null;                      // lods[t][l] = model
  let T3 = null, grpHouses = null, inst = null, houseGroup = null, doorSets = new Map();
  const glassMats = [];
  let lastX = 1e9, lastZ = 1e9, lastT = 0, playerX = 0, playerZ = 0;

  function buildHouses(THREE, hf) {
    T3 = THREE;
    const grp = houseGroup || new THREE.Group(); grp.name = "village-houses"; houseGroup = grp;
    const per = [0, 0, 0]; for (const h of HOUSES) per[h.t]++;
    inst = [];
    for (let t = 0; t < 3; t++) {
      inst[t] = [];
      for (let l = 0; l < 3; l++) {
        const arr = [];
        for (const part of lods[t][l] ? lods[t][l].statics : []) {
          const im = new THREE.InstancedMesh(part.geo, part.mat, Math.max(1, per[t]));
          im.count = 0; im.visible = false; im.frustumCulled = false;
          im.castShadow = l < 2; im.receiveShadow = true;
          grp.add(im); arr.push(im);
          if (part.glass && glassMats.indexOf(part.mat) < 0) glassMats.push(part.mat);
        }
        inst[t][l] = arr;
      }
    }
    for (const h of HOUSES) h._lod = -2;
    return grp;
  }

  /* HQ houses: loaded on first use, swapped in one frame; same ids, positions, colliders and doors */
  let stdLods = null, hqLods = null, hqLoading = null, hqWanted = false;
  function useLods(next) {
    if (!next || next === lods || !inst) return;
    for (const h of HOUSES) if (doorSets.has(h.id)) dropDoors(h);
    houseGroup.clear();
    lods = next;
    buildHouses(T3); lastX = 1e9;
    relod(playerX, playerZ);
  }
  async function setHouseHQ(on) {
    hqWanted = !!on;
    if (!lods) return;
    stdLods = stdLods || lods;
    if (!on) return useLods(stdLods);
    hqLoading = hqLoading || Promise.all(FILES.map((f) => Promise.all(["", "_LOD1", "_LOD2"].map((l) => loadModel(T3 || window.THREE, "/houses/" + f + "_HQ" + l + ".glb")))));
    try {
      hqLods = await hqLoading;
      for (const t of hqLods) for (const m of t) for (const p of [...m.statics, ...m.doors.flatMap((d) => d.parts || [])]) if (p.mat && p.mat.map) { p.mat.map.wrapS = p.mat.map.wrapT = 1000; p.mat.map.needsUpdate = true; }
    } catch (e) { console.warn("[world_extras] HQ houses unavailable:", e); hqLoading = null; return; }
    if (hqWanted) useLods(hqLods);
  }

  const _q = { q: null, m: null, up: null, one: null, p: null };
  function relod(px, pz) {
    const THREE = T3; if (!THREE || !inst) return;
    if (!_q.q) { _q.q = new THREE.Quaternion(); _q.m = new THREE.Matrix4(); _q.up = new THREE.Vector3(0, 1, 0); _q.one = new THREE.Vector3(1, 1, 1); _q.p = new THREE.Vector3(); }
    const cnt = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    const s = lodScale;
    for (const h of HOUSES) {
      const d = Math.hypot(h.x - px, h.z - pz);
      const prev = h._lod;       // hysteresis: stay in the current level a little longer
      let l;
      if (d > HIDE_D * s + (prev >= 0 ? 20 : 0)) l = -1;
      else if (d < LOD_D[0] * s + (prev === 0 ? 5 : 0)) l = 0;
      else if (d < LOD_D[1] * s + (prev === 1 ? 8 : 0)) l = 1;
      else l = 2;
      h._lod = l;
      if (l < 0) continue;
      const lodTab = inst[h.t][l];
      _q.q.setFromAxisAngle(_q.up, h.ang); _q.p.set(h.ox, h.y, h.oz); _q.m.compose(_q.p, _q.q, _q.one);
      const i = cnt[h.t][l]++;
      for (const im of lodTab) im.setMatrixAt(i, _q.m);
    }
    for (let t = 0; t < 3; t++) for (let l = 0; l < 3; l++) for (const im of inst[t][l]) {
      im.count = cnt[t][l]; im.visible = cnt[t][l] > 0; im.instanceMatrix.needsUpdate = true;
    }
    // doors only exist as separate meshes for LOD0 houses
    for (const h of HOUSES) {
      if (h._lod === 0 && !doorSets.has(h.id)) makeDoors(h);
      else if (h._lod !== 0 && doorSets.has(h.id)) dropDoors(h);
    }
  }
  function makeDoors(h) {
    const THREE = T3, model = lods[h.t][0]; if (!model || !model.doors.length) return;
    const M = MODELS && MODELS[h.t];
    const set = { doors: [] };
    for (const d of model.doors) {
      const g = new THREE.Group(); g.rotation.order = "YXZ";
      for (const p of d.parts) { const m = new THREE.Mesh(p.geo, p.mat); m.castShadow = true; m.receiveShadow = true; g.add(m); }
      const cx = h.c, sx = h.s;
      g.position.set(h.ox + d.t[0] * cx + d.t[2] * sx, h.y + d.t[1], h.oz - d.t[0] * sx + d.t[2] * cx);
      g.rotation.y = h.ang;
      houseGroup.add(g);
      const def = M && M.doors.find((q) => q.id === d.id);
      set.doors.push({ g, def, open: 0, target: 0, sign: 1 });
    }
    doorSets.set(h.id, set);
  }
  function dropDoors(h) {
    const set = doorSets.get(h.id); if (!set) return;
    for (const d of set.doors) houseGroup.remove(d.g);
    doorSets.delete(h.id);
  }
  function animateDoors(dt) {
    for (const h of HOUSES) {
      const set = doorSets.get(h.id); if (!set) continue;
      const ex = playerX - h.ox, ez = playerZ - h.oz, lx = ex * h.c - ez * h.s, lz = ex * h.s + ez * h.c;
      for (const d of set.doors) {
        if (!d.def) continue;
        const near = Math.hypot(lx - d.def.c[0], lz - d.def.c[1]) <= DOOR_OPEN_R;
        if (near && d.target === 0) {          // choose the swing direction away from the player
          const ux = d.def.c[0] - d.def.hinge[0], uz = d.def.c[1] - d.def.hinge[1], pvx = lx - d.def.hinge[0], pvz = lz - d.def.hinge[1];
          const dot = (th) => (ux * Math.cos(th) + uz * Math.sin(th)) * pvx + (-ux * Math.sin(th) + uz * Math.cos(th)) * pvz;
          d.sign = dot(Math.PI / 2) < dot(-Math.PI / 2) ? 1 : -1;
        }
        d.target = near ? d.sign * Math.PI / 2 : 0;
        if (Math.abs(d.target - d.open) > 1e-3) {
          d.open += (d.target - d.open) * Math.min(1, dt * 7);
          d.g.rotation.y = h.ang + d.open;
        }
      }
    }
  }

  /* ------------------------------------------------------------ village props */
  function buildProps(THREE, V, hf) {
    const grp = new THREE.Group(); grp.name = "village-props";
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), pv = new THREE.Vector3();
    const place = (im, i, x, y, z, yaw) => { q.setFromAxisAngle(up, yaw || 0); pv.set(x, y, z); m4.compose(pv, q, one); im.setMatrixAt(i, m4); };
    // lamp posts
    const L = V.lamps || [];
    if (L.length) {
      const pole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.07, 0.1, 4.6, 6).translate(0, 2.3, 0), new THREE.MeshLambertMaterial({ color: 0x2b2d30 }), L.length);
      const headMat = new THREE.MeshLambertMaterial({ color: 0xf2e6b8, emissive: new THREE.Color(0xffd27a), emissiveIntensity: 0 });
      const head = new THREE.InstancedMesh(new THREE.SphereGeometry(0.3, 8, 6).translate(0, 4.75, 0), headMat, L.length);
      L.forEach(([x, z], i) => { const y = hf(x, z); place(pole, i, x, y, z); place(head, i, x, y, z); });
      for (const im of [pole, head]) { im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; grp.add(im); }
      glassMats.push(headMat);
      headMat._lamp = true;
    }
    // benches
    const B = V.benches || [];
    if (B.length) {
      const wood = new THREE.MeshLambertMaterial({ color: 0x6b4a2b });
      const seat = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.1, 0.5).translate(0, 0.45, 0), wood, B.length);
      const back = new THREE.InstancedMesh(new THREE.BoxGeometry(1.8, 0.45, 0.07).translate(0, 0.8, -0.22), wood, B.length);
      B.forEach(([x, z, a], i) => { const y = hf(x, z); place(seat, i, x, y, z, a); place(back, i, x, y, z, a); });
      for (const im of [seat, back]) { im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; im.castShadow = true; grp.add(im); }
    }
    // village entrance pillars
    const P = V.pillars || [];
    if (P.length) {
      const stone = new THREE.MeshLambertMaterial({ color: 0x8d887c });
      const col = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, 2.6, 0.9).translate(0, 1.3, 0), stone, P.length);
      const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(1.15, 0.22, 1.15).translate(0, 2.7, 0), stone, P.length);
      P.forEach(([x, z, a], i) => { const y = hf(x, z); place(col, i, x, y, z, a); place(cap, i, x, y, z, a); });
      for (const im of [col, cap]) { im.instanceMatrix.needsUpdate = true; im.frustumCulled = false; im.castShadow = true; grp.add(im); }
    }
    // plazas: paved discs draped on the terrain
    const paving = new THREE.MeshLambertMaterial({ color: 0x9c9178 });
    for (const pl of V.plazas || []) {
      const RINGS = 5, SEG = 72, pos = [], idx = [];
      pos.push(pl.x, hf(pl.x, pl.z) + 0.05, pl.z);
      for (let r = 1; r <= RINGS; r++) for (let s = 0; s < SEG; s++) {
        const a = s / SEG * Math.PI * 2, x = pl.x + Math.cos(a) * pl.r * r / RINGS, z = pl.z + Math.sin(a) * pl.r * r / RINGS;
        pos.push(x, hf(x, z) + 0.05, z);
      }
      for (let s = 0; s < SEG; s++) idx.push(0, 1 + (s + 1) % SEG, 1 + s);
      for (let r = 1; r < RINGS; r++) for (let s = 0; s < SEG; s++) {
        const a = 1 + (r - 1) * SEG + s, b = 1 + (r - 1) * SEG + (s + 1) % SEG, c = 1 + r * SEG + s, d = 1 + r * SEG + (s + 1) % SEG;
        idx.push(a, b, c, b, d, c);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
      const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
      geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
      geo.setIndex(idx); geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, paving); mesh.receiveShadow = true; grp.add(mesh);
    }
    return grp;
  }

  /* ------------------------------------------------------------ roads */
  const KIND = {
    main:    { c: [0.36, 0.36, 0.37], y: 0.10 },   // ring road / village spokes: asphalt
    village: { c: [0.33, 0.33, 0.34], y: 0.11 },   // village streets: asphalt
    parking: { c: [0.30, 0.30, 0.32], y: 0.12 },   // parking lots
    walk:    { c: [0.60, 0.59, 0.55], y: 0.090 },   // pavements
    path:    { c: [0.62, 0.55, 0.40], y: 0.082 },   // footpaths to front doors
    stripe:  { c: [0.92, 0.92, 0.90], y: 0.17 },   // parking bay lines
    dirt2:   { c: [0.52, 0.42, 0.30], y: 0.058 },   // long country tracks
    dirt:    { c: [0.47, 0.37, 0.25], y: 0.066 },   // dirt tracks to plots
    lane:    { c: [0.57, 0.49, 0.37], y: 0.074 },
  };
  const GRASS = [0.30, 0.40, 0.21];
  // ---- ارتفاع سطح الطريق للمركبات (عرض فقط؛ لا يمسّ فيزياء المركبات ولا الخادم) ----
  const LIFT_Y = { main: 0.10, village: 0.11, parking: 0.12, dirt2: 0.058, dirt: 0.066, lane: 0.074 };
  let liftIdx = null, liftFor = null;
  function roadLiftAt(x, z, feet) {
    if (!roadData) return 0;
    if (liftFor !== roadData) {
      liftFor = roadData; liftIdx = new Map();
      roadData.roads.forEach((r, ri) => {
        if (!LIFT_Y[r.k] && r.k !== "walk" && r.k !== "path") return; const p = r.p, pad = r.w * 0.59 + 1;
        for (let i = 0; i + 3 < p.length; i += 2) {
          const x0 = Math.floor((Math.min(p[i], p[i + 2]) - pad) / 32), x1 = Math.floor((Math.max(p[i], p[i + 2]) + pad) / 32), z0 = Math.floor((Math.min(p[i + 1], p[i + 3]) - pad) / 32), z1 = Math.floor((Math.max(p[i + 1], p[i + 3]) + pad) / 32);
          for (let a = x0; a <= x1; a++) for (let b = z0; b <= z1; b++) { const k = a * 100003 + b; let l = liftIdx.get(k); if (!l) liftIdx.set(k, l = []); l.push(ri, i); }
        }
      });
    }
    const l = liftIdx.get(Math.floor(x / 32) * 100003 + Math.floor(z / 32)); if (!l) return 0;
    let best = 0;
    for (let n = 0; n < l.length; n += 2) {
      const r = roadData.roads[l[n]], p = r.p, i = l[n + 1], dx = p[i + 2] - p[i], dz = p[i + 3] - p[i + 1], L2 = dx * dx + dz * dz;
      let t = L2 ? ((x - p[i]) * dx + (z - p[i + 1]) * dz) / L2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = Math.hypot(x - p[i] - dx * t, z - p[i + 1] - dz * t), lim = r.w * 0.59;     // نصف عرض الشريط المرسوم = 1.18 × نصف العرض
      if (d < lim + 1.0) { const h = LIFT_Y[r.k] || (feet ? (r.k === "walk" ? 0.09 : 0.082) : 0); const v = h * Math.min(1, (lim + 1.0 - d) / 1.0); if (v > best) best = v; }
    }
    return best;
  }
  const CELL = 128;

  function hash(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

  /** Phase 1 (no heights): split every road into ribbon segments grouped by 128 m cell and kind.
      Phase 2 (per cell, on demand): drape the segments on the terrain and create the mesh once the cell's
      height tiles are loaded and the player is near; far cells are disposed. Returns {group, update(x,z)}. */
  const ROAD_LOAD_R = 950, ROAD_DROP_R = 1350, ROAD_BUILDS_PER_FRAME = 3;
  /** خامة أسفلت صغيرة (128px): حبيبات + بقع + تشققات رفيعة؛ تُنشأ مرة واحدة فقط (null خارج المتصفح) */
  function makeAsphaltTexture(THREE) {
    try {
      if (typeof document === "undefined" || !THREE.CanvasTexture) return null;
      const N = 128, cv = document.createElement("canvas"); cv.width = cv.height = N;
      const c = cv.getContext("2d"), img = c.createImageData(N, N), d = img.data;
      for (let i = 0; i < N * N; i++) { const g = 238 + Math.floor((hash(i * 1.7) - 0.5) * 34) + (hash(Math.floor(i / N / 8) * 31 + (i % N >> 3)) - 0.5) * 12; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = g; d[i * 4 + 3] = 255; }
      c.putImageData(img, 0, 0);
      c.strokeStyle = "rgba(60,60,60,.28)"; c.lineWidth = 0.8;
      for (let k = 0; k < 4; k++) { let x = hash(k * 9.1) * N, y = hash(k * 5.3 + 2) * N; c.beginPath(); c.moveTo(x, y); for (let s = 0; s < 6; s++) { x += (hash(k * 13 + s) - 0.5) * 22; y += (hash(k * 7 + s + 40) - 0.2) * 14; c.lineTo(x, y); } c.stroke(); }
      const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
    } catch (e) { return null; }
  }
  function buildRoads(THREE, data, hf) {
    const grp = new THREE.Group(); grp.name = "roads";
    const cells = new Map();
    const matOf = {};
    for (const k in KIND) matOf[k] = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    // أسفلت واقعي: حبيبات وتشققات خفيفة (خامة 128px صغيرة مشتركة) تُضرب بلون الرؤوس؛ بلا لمعان
    const ASPHALT = { main: 1, village: 1, parking: 1 };
    const grain = makeAsphaltTexture(THREE);
    if (grain) for (const k in ASPHALT) if (matOf[k]) { matOf[k].map = grain; matOf[k].needsUpdate = true; }
    const markMat = new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 });
    const SHOULDER = [0.42, 0.38, 0.31];                      // كتف الطريق: تربة/حصى قبل العشب
    let seed = 0;
    const markCells = new Map(), PLAZAS = data.plazas || [];
    /** علامات الطريق (طبقة مرئية فقط، بلا تصادم): خط وسطي متقطع، خطان جانبيان متصلان، وآثار إطارات خفيفة */
    function addMarkings(road, rows, p, n, sd) {
      const hw = road.w / 2, WHITE = [0.90, 0.90, 0.86], TIRE = [0.27, 0.27, 0.28];
      const offAt = (i, o) => { const a = rows[i][0], b = rows[i][3], cx = (a[0] + b[0]) / 2, cz = (a[1] + b[1]) / 2, nx = (b[0] - a[0]), nz = (b[1] - a[1]), L = Math.hypot(nx, nz) || 1; return [cx + nx / L * o, cz + nz / L * o]; };
      const strip = (i, o, w, col, cell) => {
        const A = offAt(i, o - w / 2), B = offAt(i, o + w / 2), C = offAt(i + 1, o - w / 2), D = offAt(i + 1, o + w / 2);
        cell.quads.push([A, B, C, D, col]);
      };
      // انحناء كل مقطع: في المنعطفات يكون الخط الوسطي متصلاً أصفر (ممنوع التجاوز) وفي المستقيمات متقطعاً
      const curvy = new Uint8Array(n);
      for (let i = 1; i < n - 1; i++) { const ax = p[i * 2] - p[i * 2 - 2], az = p[i * 2 + 1] - p[i * 2 - 1], bx = p[i * 2 + 2] - p[i * 2], bz = p[i * 2 + 3] - p[i * 2 + 1], la = Math.hypot(ax, az), lb = Math.hypot(bx, bz); if (la > 0.01 && lb > 0.01 && (ax * bx + az * bz) / (la * lb) < 0.985) for (let k = i - 2; k <= i + 1; k++) if (k >= 0 && k < n) curvy[k] = 1; }
      const stopBar = (i, cell) => {      // خط توقف عرضي (≈0.5م) على عرض الطريق
        const lerp = (a2, b2, t) => [a2[0] + (b2[0] - a2[0]) * t, a2[1] + (b2[1] - a2[1]) * t];
        const A = offAt(i, -hw * 0.8), B = offAt(i, hw * 0.8), A2 = offAt(i + 1, -hw * 0.8), B2 = offAt(i + 1, hw * 0.8);
        cell.quads.push([A, B, lerp(A, A2, 0.16), lerp(B, B2, 0.16), WHITE]);
      };
      for (let i = 0; i < n - 1; i++) {
        const mx = (p[i * 2] + p[i * 2 + 2]) / 2, mz = (p[i * 2 + 1] + p[i * 2 + 3]) / 2;
        if (PLAZAS.some((q) => Math.hypot(mx - q.x, mz - q.z) < q.r + 4)) continue;      // لا علامات فوق رصيف الساحة
        const key = Math.floor(mx / CELL) + "," + Math.floor(mz / CELL);
        let c = markCells.get(key);
        if (!c) markCells.set(key, c = { quads: [], y: 0.135, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 });
        if (curvy[i] || i % 3 === 0) strip(i, 0, 0.16, curvy[i] ? [0.93, 0.82, 0.25] : WHITE, c);   // متقطع في المستقيم، متصل أصفر في المنعطف
        if (road.stop && ((road.stop[0] && i === 2) || (road.stop[1] && i === n - 4))) stopBar(i, c);   // خط توقف قبل التقاطع
        strip(i, -hw * 0.80, 0.14, WHITE, c); strip(i, hw * 0.80, 0.14, WHITE, c);   // خطان جانبيان
        for (const q of c.quads.slice(-6)) for (const V of q.slice(0, 4)) { c.x0 = Math.min(c.x0, V[0]); c.x1 = Math.max(c.x1, V[0]); c.z0 = Math.min(c.z0, V[1]); c.z1 = Math.max(c.z1, V[1]); }
      }
    }
    for (const road of data.roads) {
      if (road.k === "link") continue;                        // وصلات توجيه غير مرئية (ساحة القرية) — لا تُرسم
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
          const E = edge && ASPHALT[road.k] ? SHOULDER : kd.c;           // حافة ناعمة: أسفلت ← كتف ترابي ← عشب
          const wear = ASPHALT[road.k] && !edge ? 1 - 0.06 * hash(seed * 7 + (i >> 1)) : 1;   // تفاوت طفيف في حالة الإسفلت على امتداد الطريق
          row.push([px, pz, (E[0] * (1 - m) + GRASS[0] * m) * v * wear, (E[1] * (1 - m) + GRASS[1] * m) * v * wear, (E[2] * (1 - m) + GRASS[2] * m) * v * wear, (k === 0 ? 0 : k === 3 ? 1 : (k === 1 ? 0.2 : 0.8)), i]);
        }
        rows.push(row);
      }
      if ((road.k === "main" || road.k === "village") && road.w >= 6) addMarkings(road, rows, p, n, seed);
      seed += n;
      for (let i = 0; i < n - 1; i++) {
        const mx = (p[i * 2] + p[i * 2 + 2]) / 2, mz = (p[i * 2 + 1] + p[i * 2 + 3]) / 2;
        const key = Math.floor(mx / CELL) + "," + Math.floor(mz / CELL) + "," + road.k;
        let c = cells.get(key);
        if (!c) cells.set(key, c = { kind: road.k, y: kd.y, segs: [], x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, mesh: null, cx: (Math.floor(mx / CELL) + 0.5) * CELL, cz: (Math.floor(mz / CELL) + 0.5) * CELL });
        c.segs.push(rows[i], rows[i + 1]);
        for (const r of [rows[i], rows[i + 1]]) for (const q of r) { c.x0 = Math.min(c.x0, q[0]); c.x1 = Math.max(c.x1, q[0]); c.z0 = Math.min(c.z0, q[1]); c.z1 = Math.max(c.z1, q[1]); }
      }
    }
    function meshOf(c) {
      const pos = [], col = [], idx = [], uv = [];
      for (let s = 0; s < c.segs.length; s += 2) {
        const r0 = c.segs[s], r1 = c.segs[s + 1];
        for (let k = 0; k < 3; k++) {
          const base = pos.length / 3, A = r0[k], B = r0[k + 1], C = r1[k], D = r1[k + 1];
          for (const V of [A, B, C, D]) { pos.push(V[0], hf(V[0], V[1]) + c.y, V[1]); col.push(V[2], V[3], V[4]); uv.push(V[5] === undefined ? 0 : V[5], V[6] === undefined ? 0 : V[6] * 0.5); }
          const ax = B[0] - A[0], az = B[1] - A[1], bx = C[0] - A[0], bz = C[1] - A[1];
          if (az * bx - ax * bz > 0) idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
          else idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
        }
      }
      const geo = new THREE.BufferGeometry();
      const nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
      geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(col), 3));
      geo.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(uv), 2));
      geo.setIndex(new THREE.BufferAttribute(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1));
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, matOf[c.kind] || matOf.dirt);
      mesh.receiveShadow = true;
      return mesh;
    }
    function meshOfQ(c) {
      const pos = [], col = [], idx = [];
      for (const q of c.quads) {
        const base = pos.length / 3, col3 = q[4];
        for (const V of q.slice(0, 4)) { pos.push(V[0], hf(V[0], V[1]) + c.y, V[1]); col.push(col3[0], col3[1], col3[2]); }
        const A = q[0], B = q[1], C = q[2], ax = B[0] - A[0], az = B[1] - A[1], bx = C[0] - A[0], bz = C[1] - A[1];
        if (az * bx - ax * bz > 0) idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2); else idx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
      const geo = new THREE.BufferGeometry(), nrm = new Float32Array(pos.length); for (let i = 1; i < nrm.length; i += 3) nrm[i] = 1;
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3)); geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3)); geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(col), 3));
      geo.setIndex(new THREE.BufferAttribute(pos.length / 3 > 65535 ? new Uint32Array(idx) : new Uint16Array(idx), 1)); geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, markMat); mesh.receiveShadow = true; return mesh;
    }
    const list = [...cells.values(), ...markCells.values()];
    const stat = { built: 0, disposed: 0, total: list.length };
    function update(px, pz) {
      let budget = ROAD_BUILDS_PER_FRAME;
      for (const c of list) {
        const d = Math.hypot(Math.max(c.x0 - px, 0, px - c.x1), Math.max(c.z0 - pz, 0, pz - c.z1));
        if (c.mesh) {
          if (d > (c.quads ? 520 : ROAD_DROP_R)) { grp.remove(c.mesh); c.mesh.geometry.dispose(); c.mesh = null; stat.disposed++; }
        } else if (d < (c.quads ? 380 : ROAD_LOAD_R) && budget > 0) {      // علامات الطريق تُحمَّل عن قرب فقط (خفة على الهاتف)
          if (window.PG_HT && !window.PG_HT.ready(c.x0 - 10, c.z0 - 10, c.x1 + 10, c.z1 + 10)) continue;
          c.mesh = c.quads ? meshOfQ(c) : meshOf(c); grp.add(c.mesh); budget--; stat.built++;
        }
      }
    }
    return { group: grp, update, stat };
  }

  /* ------------------------------------------------------------ public API */
  let roadData = null, villageData = null, roadsCtl = null;
  const api = {
    houses: HOUSES,
    hpush,
    vhHeight,
    setModels(j) { MODELS = j && j.models ? j.models : j; },
    /** ارتفاع شريط الأسفلت فوق الأرض عند (x,z) بالمتر (0 خارج الطريق، تدرّج 1م عند الحافة). تستعمله المركبات (عرضاً فقط) لتلامس العجلات سطح الطريق لا الأرض تحته. */
    roadLift(x, z, feet) { return roadLiftAt(x, z, feet); },
    setLodScale(k) { lodScale = k; lastX = 1e9; },
    setHouseHQ(on) { return setHouseHQ(on); },
    get roads() { return roadData ? roadData.roads : null; },
    get roadStats() { return roadsCtl ? roadsCtl.stat : null; },
    get village() { return villageData; },
    /** Loads house_models.json, the 9 GLBs (3 models x LOD0-2), the road file and village props. Never throws. */
    async load(THREE) {
      try {
        const r = await fetch("/houses/house_models.json");
        if (!r.ok) throw new Error("house_models.json " + r.status);
        MODELS = (await r.json()).models;
        lods = await Promise.all([0, 1, 2].map((t) => Promise.all([0, 1, 2].map((l) => loadModel(THREE, "/houses/" + FILES[t] + (l ? "_LOD" + l : "") + ".glb")))));
      } catch (e) { console.warn("[world_extras] house models unavailable, using the simple village:", e); lods = null; MODELS = null; }
      try {
        const r = await fetch("/world_roads_v2.json?v=5");
        if (r.ok) roadData = await r.json();
      } catch (e) { console.warn("[world_extras] roads unavailable:", e); roadData = null; }
      try {
        const r = await fetch("/village_v2.json?v=2");
        if (r.ok) villageData = await r.json();
      } catch (e) { console.warn("[world_extras] village props unavailable:", e); villageData = null; }
      api.modelsReady = !!lods;
      return { houses: !!lods, roads: !!roadData };
    },
    modelsReady: false,
    /** Adds roads + houses + props to the scene. Returns true when the GLB houses are in place. */
    addToScene(THREE, scene, hf) {
      try { if (roadData) { roadsCtl = buildRoads(THREE, roadData, hf); scene.add(roadsCtl.group); } } catch (e) { console.warn("[world_extras] roads failed:", e); }
      try { if (villageData) scene.add(buildProps(THREE, villageData, hf)); } catch (e) { console.warn("[world_extras] props failed:", e); }
      try { if (lods) { scene.add(buildHouses(THREE, hf)); return true; } } catch (e) { console.warn("[world_extras] houses failed:", e); }
      return false;
    },
    /** called every frame with the player position: picks LODs, swings doors */
    update(x, z, dt) {
      playerX = x; playerZ = z;
      if (roadsCtl) roadsCtl.update(x, z);
      if (!lods || !inst) return;
      if (Math.hypot(x - lastX, z - lastZ) > 3) { relod(x, z); lastX = x; lastZ = z; }
      animateDoors(dt || 0.016);
    },
    setNight(v) { for (const m of glassMats) m.emissiveIntensity = m._lamp ? v * 1.6 : v * 0.9; },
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
