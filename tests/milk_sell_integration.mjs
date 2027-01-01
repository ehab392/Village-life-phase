// المرحلة 6 — تكامل حقيقي: خادم فعلي (يوم لعبة = 150 ث): شراء بقرة وثور وماعز وخروف، دلو صغير وكبير، حلب، تفريغ، أخذ الحليب، بيعه، والحفظ بعد الخروج.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { loadLayout, buildColliders } from "../store_system.mjs";
const port = 18100 + Math.floor(Math.random() * 500);
const srv = spawn("node", ["server.mjs"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(port), DATABASE_URL: "", ANIMAL_DAY_MINUTES: "60", ANIMAL_TICK_MS: "400", ANIMAL_CONSUME_SCALE: "0.05", STORE_DEBUG: "1" } });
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
    this.ws.send(JSON.stringify({ t: "hello", token: tok, worldId }));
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

// محاكاة لاعب حقيقي: خطوات 60Hz مع نفس خوارزمية دفع التصادم في العميل، وإرسال الموضع كل 100ms (حركة سريعة 8.5 م/ث)
const LAY = loadLayout(new URL("../store_layout.json", import.meta.url).pathname);
const BOXES = buildColliders(LAY);
const push = (p, b, r = 0.45) => { const dx = p.x - b.x, dz = p.z - b.z, ox = b.hw + r - Math.abs(dx), oz = b.hd + r - Math.abs(dz); if (ox <= 0 || oz <= 0) return; if (ox < oz) p.x += (dx < 0 ? -1 : 1) * ox; else p.z += (dz < 0 ? -1 : 1) * oz; };
async function simWalk(cl, pts, speed) {
  const p = { x: cl.you.x, z: cl.you.z }, y = cl.you.y;
  for (const [tx, tz] of pts) {
    for (let guard = 0; guard < 400; guard++) {
      if (Math.hypot(tx - p.x, tz - p.z) < 0.35) break;
      for (let k = 0; k < 6; k++) { // 6 خطوات × 1/60 ث = 100ms
        const d = Math.hypot(tx - p.x, tz - p.z); if (d < 0.05) break;
        const st = Math.min(d, speed / 60); p.x += (tx - p.x) / d * st; p.z += (tz - p.z) / d * st;
        for (let it = 0; it < 2; it++) for (const b of BOXES) push(p, b);
      }
      cl.send({ t: "move", x: p.x, y, z: p.z, yaw: 0, s: "run" }); await sleep(100);
    }
  }
  cl.you.x = p.x; cl.you.z = p.z;
}

let pass = 0, fails = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("  ✓", name); } catch (e) { fails++; console.log("  ✗", name, "\n    ", e.message); } };
const until = async (fn, ms, what) => { const t0 = Date.now(); for (;;) { const v = fn(); if (v) return v; if (Date.now() - t0 > ms) throw new Error("timeout waiting for " + what); await sleep(200); } };
const c = new Client(); await c.connect();
await c.walkPath([W(DOOR, 9), W(DOOR, 3.4), W(DOOR, 0.6), W(...KN)]);
c.send({ t: "store.debugGrant", item: "milk_cow", qty: 6 }); await until(() => c.state?.inv?.milk_cow === 6, 3000, "grant");
await test("البيع: منطقة البيع (بعيد ← مرفوض، من داخلها ← يُسجَّل) ثم البيع من الجهاز يضيف المال ويُزيل الكمية المباعة فقط", async () => {
  assert.equal((await c.op({ t: "store.sellPut", item: "milk_cow", qty: 1 })).code, "far");
  const Z = L.sellZone, cx = (Z.x0 + Z.x1) / 2, cz = (Z.z0 + Z.z1) / 2;
  await c.walkPath([W(DOOR, 0.6), W(DOOR, 3.4), W(DOOR, 9), W(-17, 9), W(cx, cz)]);
  const have = c.state.inv.milk_cow; let r = await c.op({ t: "store.sellPut", item: "milk_cow", qty: have }); assert.ok(r.ok, r.message); await sleep(300);
  assert.equal(c.store.sell.find((e) => e.id === "milk_cow").qty, have); assert.equal(c.state.inv.milk_cow, undefined);
  await c.walkPath([W(-17, 9), W(DOOR, 9), W(DOOR, 3.4), W(DOOR, 0.6), W(...KN)]);
  const m0 = c.state.money; r = await c.op({ t: "store.sellConfirm", rid: "sc1", selection: [{ id: "milk_cow", qty: 1 }] }); assert.ok(r.ok, r.message); await sleep(300);
  assert.ok(c.state.money > m0, "money did not rise"); assert.equal(c.store.sell.find((e) => e.id === "milk_cow").qty, have - 1);
  r = await c.op({ t: "store.sellConfirm", rid: "sc1", selection: [{ id: "milk_cow", qty: 1 }] }); assert.equal(r.code, "dup");
});
if (fails) console.log("--- server log tail ---\n" + slog.slice(-1500));
srv.kill(); console.log(`\n${pass} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
