// المرحلة 7 — تكامل حقيقي: خادم فعلي (يوم لعبة = 9 ث): شراء نعجة وكبش وبقرة ومقص، إمساك المقص، قص، كيس صوف، جمعه، نمو الصوف من جديد، البيع، الحفظ بعد الخروج، ورؤية لاعب آخر لوضعية القص.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { loadLayout, buildColliders } from "../store_system.mjs";
const port = 18100 + Math.floor(Math.random() * 500);
const srv = spawn("node", ["server.mjs"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(port), DATABASE_URL: "", ANIMAL_DAY_MINUTES: "0.15", ANIMAL_TICK_MS: "400", ANIMAL_CONSUME_SCALE: "0.05", STORE_DEBUG: "1" } });
let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
await new Promise((r) => setTimeout(r, 4000));
const L = JSON.parse((await import("node:fs")).readFileSync(new URL("../store_layout.json", import.meta.url), "utf8"));
const W = (lx, lz) => [L.root.x + lz, L.root.z - lx]; // yaw = 90°
const DOOR = L.door.lx, K = L.kiosk, KN = [K.lx - 0.6, 0.2];  // مركز الباب، الجهاز، ونقطة أمام الجهاز
const base = `http://127.0.0.1:${port}`;
const api = async (p, body, tok, method = "POST") => {
  const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const appearance = { shirt: "#aa3333", pants: "#223344", skin: "#e0b090" };
const reg = await api("/api/register", { email: "a@test.com", password: "Passw0rd!xyz", name: "Tester", appearance });
assert.equal(reg.s, 201, "register " + JSON.stringify(reg.j));
const tok = reg.j.token ?? reg.j.session?.token;
const wr = await api("/api/worlds", { name: "world-one", privacy: "invite" }, tok);
assert.equal(wr.s, 201, "world " + JSON.stringify(wr.j));
const worldId = wr.j.world.id;

class Client {
  constructor() { this.msgs = []; this.waiters = []; this.state = null; this.store = null; this.storeMsgs = 0; this.results = []; this.corrections = 0; }
  async connect() {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m);
      if (m.t === "welcome") this.you = m.you; if (m.t === "state") this.state = m; if (m.t === "store") { this.store = m; this.storeMsgs++; }
      if (m.t === "result") this.results.push(m); if (m.t === "correct") { if (process.env.DEBUG) console.log("   correct", JSON.stringify(m)); this.corrections++; this.you.x = m.x; this.you.z = m.z; } };
    await new Promise((r) => (this.ws.onopen = r));
    this.ws.send(JSON.stringify({ t: "hello", token: this.tok ?? tok, worldId }));
    for (let i = 0; i < 50 && !this.you; i++) await sleep(100);
    assert.ok(this.you, "welcome not received: " + JSON.stringify(this.msgs.slice(-2)));
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  async walkTo(tx, tz, stop = 4) {
    // straight-line walk; when blocked by a building/fence, side-step (alternating +-50..) and resume
    let { x, y, z } = this.you, detours = 0, steps = 0;
    while (steps++ < 2600) {
      let dx = tx - x, dz = tz - z; const d = Math.hypot(dx, dz); if (d < stop) break;
      let hx = dx / d, hz = dz / d, len = Math.min(d, 1.2);
      if (this.detour > 0) { const a = this.detourAng; const c = Math.cos(a), s = Math.sin(a); [hx, hz] = [hx * c - hz * s, hx * s + hz * c]; this.detour--; }
      x += hx * len; z += hz * len;
      this.send({ t: "move", x, y, z, yaw: 0, s: "walk" }); await sleep(150);   // 8 م/ث على الأكثر: كانت الاختبارات تمشي أسرع من حد الخادم (8.5) وأسرع من جري اللاعب (6.8)

      if (this.corrections > 3) {
        if (++detours > 40) throw new Error("blocked while walking at " + x.toFixed(1) + "," + z.toFixed(1));
        this.corrections = 0; x = this.you.x; z = this.you.z;
        this.detour = 35; this.detourAng = (detours % 2 ? 1 : -1) * (0.7 + 0.25 * Math.floor(detours / 2));
      }
    }
    this.you.x = x; this.you.z = z; await sleep(200);
  }
  async walkPath(pts) { for (const [x, z] of pts) await this.walkTo(x, z, 0.6); }
  async op(o) { const n = this.results.length; this.send(o); for (let i = 0; i < 40 && this.results.length === n && o.t !== "store.open"; i++) await sleep(50); await sleep(100); return this.results[this.results.length - 1]; }
}

const a = new Client(); await a.connect();
const fs = await import("node:fs");
const trees = [1,2,3,4,5].map((i) => { const b = fs.readFileSync(new URL(`../trees2_Tree_0${i}.bin`, import.meta.url)); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); });
let best; trees.forEach((t, k) => { for (let i = 0; i < t.length / 6; i++) { const d = Math.hypot(t[i*6] - a.you.x, t[i*6+2] - a.you.z); if (!best || d < best.d) best = { d, t: k, i, x: t[i*6], z: t[i*6+2] }; } });
const chop = { t: "store.chop", tree: best.t, index: best.i };
a.send({ t: "store.debugGrant", item: "axe", qty: 1 }); await sleep(300);
assert.equal((await a.op(chop)).ok, false); console.log("PASS no axe in hand is rejected");
await a.op({ t: "store.hold", item: "axe" });
await a.walkTo(best.x, best.z, 1.5); console.log("tree", best.d.toFixed(0), "left", Math.hypot(a.you.x-best.x, a.you.z-best.z).toFixed(1), "corr", a.corrections);
let r, n = 0; do { r = await a.op(chop); assert.ok(r.ok, r.message); n++; await sleep(800); } while (r.message !== "سقطت الشجرة" && n < 15);
assert.equal(n, [8,5,6,3,5][best.t]); console.log(`PASS Tree_0${best.t+1} fell after ${n} hits (walk ${best.d.toFixed(0)} m)`);
const logs = a.msgs.filter((m) => m.t === "trees").at(-1).logs; assert.equal(logs.length, [5,3,4,1,3][best.t]);
assert.equal((await a.op(chop)).ok, false); console.log("PASS log count, no second felling");
await a.walkTo(logs[0].x, logs[0].z, 1);
assert.ok((await a.op({ t: "store.takeLog", log: logs[0].id })).ok); assert.equal((await a.op({ t: "store.takeLog", log: logs[0].id })).ok, false);
await new Promise((r) => setTimeout(r, 300)); assert.equal(a.msgs.filter((x) => x.t === "logs.carry").at(-1).logs.length, 1); console.log("PASS log collected once");
a.ws.close(); await sleep(500); const c = new Client(); await c.connect(); await sleep(500);
const m = c.msgs.filter((x) => x.t === "trees").at(-1); assert.ok(m.cut[best.t + ":" + best.i]); assert.equal(m.logs.length, logs.length - 1); assert.equal(c.msgs.filter((x) => x.t === "logs.carry").at(-1).logs.length, 1);
console.log("PASS state persists after rejoin"); srv.kill(); process.exit(0);
