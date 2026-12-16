"use strict";
/* world_streaming.js — client side of the terrain streaming system.
   The client starts with a coarse 513x513 heightmap (16 m grid, ~0.5 MB). Detail comes in 256 m tiles
   (65x65 samples at 4 m, 8.4 KB) fetched from /api/world/h/<tx>/<tz> around the player:
     * a bounded request queue (MAX_ACTIVE fetches), nearest tile first, never the same tile twice
     * prefetch ahead of the player: tiles around position + velocity * LOOKAHEAD_S
     * tiles farther than KEEP_R are evicted (RAM stays flat while walking across the 8 km world)
     * a tile that cannot be fetched is marked failed and the coarse map is used instead (never blocks the game)
   index.html's height function reads PG_HT.tiles; terrain chunks of the two finest levels and road cells wait for
   PG_HT.ready() so geometry is never baked from coarse data where detail is about to arrive. */
(function () {
  const HALF = 4096, TILE = 256, NT = 32, S = 65, SCALE = 640 / 65535;
  const NEED_R = 600, KEEP_R = 1100, LOOKAHEAD_S = 3, MAX_ACTIVE = 4, MAX_TRIES = 3;
  const tiles = new Map();                 // key -> Float32Array(65*65)
  const failed = new Set(), pending = new Map(), tries = new Map();
  let queue = [], active = 0, px = 0, pz = 0, vx = 0, vz = 0, lastX = null, lastZ = null, lastKey = "";
  const stats = { fetched: 0, bytes: 0, evicted: 0, failed: 0, dupSkipped: 0 };
  const key = (tx, tz) => tz * NT + tx;
  const clampT = (v) => Math.max(0, Math.min(NT - 1, v));

  function pump() {
    while (active < MAX_ACTIVE && queue.length) {
      const k = queue.shift();
      if (tiles.has(k) || failed.has(k) || pending.has(k)) { stats.dupSkipped++; continue; }
      active++;
      const tx = k % NT, tz = (k / NT) | 0;
      const p = fetch(`/api/world/h/${tx}/${tz}`).then((r) => { if (!r.ok) throw new Error("tile " + r.status); return r.arrayBuffer(); }).then((buf) => {
        const u = new Uint16Array(buf);
        if (u.length !== S * S) throw new Error("tile size");
        const f = new Float32Array(S * S); for (let i = 0; i < f.length; i++) f[i] = u[i] * SCALE;
        tiles.set(k, f); stats.fetched++; stats.bytes += buf.byteLength;
      }).catch(() => {
        const n = (tries.get(k) || 0) + 1; tries.set(k, n);
        if (n >= MAX_TRIES) { failed.add(k); stats.failed++; } else queue.push(k);     // retry later, then give up
      }).finally(() => { active--; pending.delete(k); pump(); });
      pending.set(k, p);
    }
  }
  /** tiles touched by the disc (x,z,r) */
  function tilesIn(x, z, r) {
    const out = [], x0 = clampT(Math.floor((x - r + HALF) / TILE)), x1 = clampT(Math.floor((x + r + HALF) / TILE));
    const z0 = clampT(Math.floor((z - r + HALF) / TILE)), z1 = clampT(Math.floor((z + r + HALF) / TILE));
    for (let tz = z0; tz <= z1; tz++) for (let tx = x0; tx <= x1; tx++) {
      const cx = -HALF + (tx + 0.5) * TILE, cz = -HALF + (tz + 0.5) * TILE;
      if (Math.hypot(Math.max(Math.abs(cx - x) - TILE / 2, 0), Math.max(Math.abs(cz - z) - TILE / 2, 0)) <= r) out.push(key(tx, tz));
    }
    return out;
  }
  function want(list) {
    for (const k of list) if (!tiles.has(k) && !failed.has(k) && !pending.has(k) && !queue.includes(k)) queue.push(k);
    queue.sort((a, b) => dist2(a) - dist2(b));
  }
  const dist2 = (k) => { const cx = -HALF + (k % NT + 0.5) * TILE, cz = -HALF + (((k / NT) | 0) + 0.5) * TILE; return Math.min((cx - px) ** 2 + (cz - pz) ** 2, (cx - px - vx * LOOKAHEAD_S) ** 2 + (cz - pz - vz * LOOKAHEAD_S) ** 2 + 1e5); };

  const api = {
    tiles, stats,
    TILE, NT, S,
    /** call every frame (cheap): updates velocity, requests tiles ahead, evicts far ones */
    update(x, z, dt) {
      if (lastX !== null && dt > 0) { const a = Math.min(1, dt * 2); vx += ((x - lastX) / dt - vx) * a; vz += ((z - lastZ) / dt - vz) * a; }
      lastX = x; lastZ = z; px = x; pz = z;
      const kk = `${Math.floor(x / 32)},${Math.floor(z / 32)},${Math.round(vx / 3)},${Math.round(vz / 3)}`;
      if (kk !== lastKey) {
        lastKey = kk;
        const ahead = Math.hypot(vx, vz) > 1.5 ? tilesIn(x + vx * LOOKAHEAD_S, z + vz * LOOKAHEAD_S, NEED_R * 0.8) : [];
        want([...tilesIn(x, z, NEED_R), ...ahead]);
        for (const k of [...tiles.keys()]) {          // evict what is far from both the player and the predicted position
          const cx = -HALF + (k % NT + 0.5) * TILE, cz = -HALF + (((k / NT) | 0) + 0.5) * TILE;
          if (Math.hypot(cx - x, cz - z) > KEEP_R && Math.hypot(cx - x - vx * LOOKAHEAD_S, cz - z - vz * LOOKAHEAD_S) > KEEP_R) { tiles.delete(k); stats.evicted++; }
        }
      }
      pump();
    },
    /** true when every tile under the rectangle is loaded (or permanently failed -> coarse fallback) */
    ready(x0, z0, x1, z1) {
      const a = clampT(Math.floor((x0 + HALF) / TILE)), b = clampT(Math.floor((x1 + HALF) / TILE)), c = clampT(Math.floor((z0 + HALF) / TILE)), d = clampT(Math.floor((z1 + HALF) / TILE));
      for (let tz = c; tz <= d; tz++) for (let tx = a; tx <= b; tx++) { const k = key(tx, tz); if (!tiles.has(k) && !failed.has(k)) { want([k]); pump(); return false; } }
      return true;
    },
    /** loads every tile within r of (x,z) and resolves when done (or after timeoutMs) */
    async prime(x, z, r = 520, timeoutMs = 20000) {
      px = x; pz = z; want(tilesIn(x, z, r)); pump();
      const t0 = Date.now();
      while (Date.now() - t0 < timeoutMs) {
        if (tilesIn(x, z, r).every((k) => tiles.has(k) || failed.has(k))) break;
        await new Promise((res) => setTimeout(res, 25)); pump();
      }
      return tilesIn(x, z, r).filter((k) => tiles.has(k)).length;
    },
    get pending() { return queue.length + pending.size; },
    get loaded() { return tiles.size; },
  };
  window.PG_HT = api;
})();
