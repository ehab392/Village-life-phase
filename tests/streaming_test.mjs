// world_streaming.js against the real server: bounded queue, no duplicate fetches, look-ahead along the walking
// direction, eviction (flat memory over a long walk), exact data, and graceful fallback when a tile cannot be fetched.
import fs from "node:fs"; import vm from "node:vm"; import { spawn } from "node:child_process";
const PORT = 8190 + Math.floor(Math.random() * 50); let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
const srv = spawn("node", ["server.mjs"], { env: { ...process.env, PORT: String(PORT) }, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 2500));
const hits = new Map(); let inflight = 0, maxInflight = 0; const FAIL = new Set();
const fetchSpy = async (u) => {
  const m = u.match(/\/api\/world\/h\/(\d+)\/(\d+)/); if (m) { const k = +m[2] * 32 + +m[1]; hits.set(k, (hits.get(k) || 0) + 1); if (FAIL.has(k)) return { ok: false, status: 500 }; }
  inflight++; maxInflight = Math.max(maxInflight, inflight); try { return await fetch(`http://127.0.0.1:${PORT}${u}`, { headers: { "Accept-Encoding": "gzip" } }); } finally { inflight--; }
};
const sb = { window: {}, fetch: fetchSpy, Math, Map, Set, Float32Array, Uint16Array, Promise, Date, setTimeout, console, Error, Array };
vm.createContext(sb); vm.runInContext(fs.readFileSync("world_streaming.js", "utf8"), sb); const HT = sb.window.PG_HT;
const full = new Uint16Array(fs.readFileSync("world_height_2049.r16").buffer.slice(fs.readFileSync("world_height_2049.r16").byteOffset)); // aligned copy below
const raw = fs.readFileSync("world_height_2049.r16"); const H = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
try {
  const n = await HT.prime(118, -66, 520);
  ok(n >= 9 && HT.loaded === n, `prime(village, 520 m) loaded ${n} tiles (${(HT.stats.bytes / 1024).toFixed(0)} KB) — a few tiles, not the 8 MB world`);
  const [tx, tz] = [Math.floor((118 + 4096) / 256), Math.floor((-66 + 4096) / 256)], t = HT.tiles.get(tz * 32 + tx);
  let exact = true; for (let r = 0; r < 65 && exact; r += 8) for (let c = 0; c < 65; c += 8) if (Math.abs(t[r * 65 + c] - H[(tz * 64 + r) * 2049 + tx * 64 + c] * 640 / 65535) > 1e-3) exact = false;
  ok(exact, "tile data equals the authoritative heightmap");
  ok(HT.ready(118 - 50, -66 - 50, 118 + 50, -66 + 50) && !HT.ready(3000, 3000, 3100, 3100), "ready() is true under loaded tiles and false (and requests them) elsewhere");
  await HT.prime(3050, 3050, 100, 8000); ok(HT.ready(3000, 3000, 3100, 3100), "the requested far tile arrives");
  // walk 3 km east at 8 m/s: tiles must stream ahead, memory must stay bounded
  let x = 118, z = -66, maxTiles = 0, missingAhead = 0, frames = 0, ahead = 0;
  for (let step = 0; step < 3000 / 8 / 0.1; step++) {
    x += 0.8; HT.update(x, z, 0.1); frames++; await new Promise((r) => setTimeout(r, 1));
    maxTiles = Math.max(maxTiles, HT.loaded);
    if (step > 100 && step % 25 === 0) { ahead++; if (!HT.tiles.has(Math.floor((z + 4096) / 256) * 32 + Math.floor((x + 3 * 8 + 4096) / 256))) missingAhead++; }
  }
  await new Promise((r) => setTimeout(r, 300)); HT.update(x, z, 0.1);
  ok(maxTiles <= 60, `memory stays bounded while walking 3 km: at most ${maxTiles} tiles resident (${HT.stats.evicted} evicted)`);
  ok(missingAhead <= Math.ceil(ahead * 0.1), `the tile 3 s ahead of the player was already loaded in ${ahead - missingAhead}/${ahead} checks (look-ahead prefetch)`);
  ok(maxInflight <= 4, `request concurrency is bounded (max ${maxInflight} in flight)`);
  const dup = [...hits.entries()].filter(([k, v]) => v > 1 && ![3 * 32 + 16].includes(k)).length;
  ok([...hits.values()].every((v) => v <= 2), `no tile is fetched repeatedly while it stays in range (max ${Math.max(...hits.values())} fetches per tile over the walk; ${dup} tiles re-fetched after eviction)`);
  // walk back: evicted tiles reload, data stays exact
  await HT.prime(118, -66, 300); ok(HT.ready(118 - 50, -66 - 50, 118 + 50, -66 + 50), "walking back reloads the evicted village tiles");
  // failure handling: a tile that always errors is retried 3 times then marked failed -> ready() lets the coarse map take over
  const bad = Math.floor((-2500 + 4096) / 256) * 32 + Math.floor((-2500 + 4096) / 256); FAIL.add(bad); hits.delete(bad);
  await HT.prime(-2500, -2500, 40, 6000);
  ok(hits.get(bad) === 3 && HT.stats.failed >= 1 && HT.ready(-2520, -2520, -2480, -2480), "a tile that cannot be fetched is retried 3 times, then the coarse map is used (the game never blocks)");
} finally { srv.kill(); }
console.log(fails ? "FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);
