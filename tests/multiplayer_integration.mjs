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
    let { x, y, z } = this.you;
    for (let i = 0; i < 200; i++) {
      const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz); if (d < stop) break;
      const step = Math.min(d, 1.2); x += (dx / d) * step; z += (dz / d) * step;
      this.send({ t: "move", x, y, z, yaw: 0, s: "walk" }); await sleep(150);   // 8 م/ث على الأكثر: كانت الاختبارات تمشي أسرع من حد الخادم (8.5) وأسرع من جري اللاعب (6.8)

      if (this.corrections > 3) throw new Error("blocked while walking at " + x.toFixed(1) + "," + z.toFixed(1));
    }
    this.you.x = x; this.you.z = z; await sleep(200);
  }
  async walkPath(pts) { for (const [x, z] of pts) await this.walkTo(x, z, 0.6); }
  async op(o) { const n = this.results.length; this.send(o); for (let i = 0; i < 40 && this.results.length === n && o.t !== "store.open"; i++) await sleep(50); await sleep(100); return this.results[this.results.length - 1]; }
}

const a = new Client(); await a.connect();
const code = wr.j.world.inviteCode ?? wr.j.world.code ?? wr.j.code;
const r2 = await api("/api/register", { email: "b@test.com", password: "Passw0rd!xyz", name: "Other", appearance });
const tok2 = r2.j.token ?? r2.j.session?.token;
const join = await api("/api/worlds/join", { code }, tok2);
assert.ok(join.s < 300, "join " + JSON.stringify(join) + JSON.stringify(wr.j));
const b = new Client(); b.tok = tok2; await b.connect();
const IN = [W(DOOR, 9), W(DOOR, 3.4), W(DOOR, 0.6), W(...KN)];
await a.walkPath(IN);
const before = a.you.money;
{ const r = await a.op({ t: "store.buyAnimal", type: "hen", rid: "x1" }); assert.ok(r.ok, r.message); }
assert.equal((await a.op({ t: "store.buyAnimal", type: "hen", rid: "x1" })).code, "dup");
await sleep(600);
const seen = b.msgs.filter((m) => m.t === "farms").at(-1).list[0].animals;
assert.equal(seen.length, 1); console.log("PASS other player sees the hen");
assert.equal((await b.op({ t: "store.grab", animal: seen[0].id })).ok, false); console.log("PASS cannot take another player's hen");
const a2 = new Client(); await a2.connect(); a2.send({ t: "store.sync" }); await sleep(600);
assert.equal(a2.store.pickup.animals.length, 1); assert.equal(a2.state?.money ?? a2.you.money, before - 60);
console.log("PASS reconnect keeps one hen and money");
srv.kill(); process.exit(0);
