// المرحلة 6 — تكامل حقيقي: خادم فعلي (يوم لعبة = 150 ث): شراء بقرة وثور وماعز وخروف، دلو صغير وكبير، حلب، تفريغ، أخذ الحليب، بيعه، والحفظ بعد الخروج.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { loadLayout, buildColliders } from "../store_system.mjs";
const port = 18100 + Math.floor(Math.random() * 500);
const srv = spawn("node", ["server.mjs"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(port), DATABASE_URL: "", ANIMAL_DAY_MINUTES: "1.5", ANIMAL_TICK_MS: "400", ANIMAL_CONSUME_SCALE: "0.05", STORE_DEBUG: "1" } });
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
const IN = [W(DOOR, 9), W(DOOR, 3.4), W(DOOR, 0.6), W(...KN)];
await c.walkPath(IN);
const animal = (t) => c.store.pickup.animals.find((a) => a.type === t);
let canId = null;
await test("شراء بقرة وماعز وثور وخروف + دلو صغير وكبير", async () => {
  const r = await c.op({ t: "store.checkout", rid: "ck", lines: [{ kind: "animal", type: "cow", qty: 1 }, { kind: "animal", type: "goat_doe", qty: 1 }, { kind: "animal", type: "bull", qty: 1 }, { kind: "animal", type: "ewe", qty: 1 }, { kind: "item", id: "milk_bucket_small", qty: 1 }, { kind: "item", id: "milk_bucket_large", qty: 1 }] });
  assert.ok(r.ok, r.message); for (const item of ["milk_bucket_small", "milk_bucket_large"]) assert.ok((await c.op({ t: "store.claim", item, qty: 1 })).ok, "claim " + item); await until(() => c.store && c.store.pickup.animals.length === 4 && c.state.inv.milk_bucket_small === 1 && c.state.inv.milk_bucket_large === 1, 4000, "bought");
  for (const t of ["cow", "goat_doe"]) { const a = animal(t); assert.equal(a.canMilk, true); assert.ok(a.milkCap > 0); }
  for (const t of ["bull", "ewe"]) assert.equal(animal(t).canMilk, undefined, "الذكر/الخروف لا يحمل بيانات حليب");
});
await c.walkPath([W(DOOR, 0.6), W(DOOR, 3.4), W(DOOR, 14), W(6, 14), W(6, 2.2), W(9, 2.2)]);
await test("الدلو الكبير يوضع في الحظيرة ويظهر في القائمة فارغاً ولا يرفع حيواناً آخر", async () => {
  const p = W(9.2, 4.4), r = await c.op({ t: "store.place", rid: "pl1", item: "milk_bucket_large", x: p[0], z: p[1], yaw: 0 }); assert.ok(r.ok, r.message);
  await sleep(300); const o = c.store.objects.find((x) => x.type === "milk_can"); assert.ok(o, "can not in listing"); canId = o.id; assert.equal(o.level, 0); assert.equal(o.cap, 49); assert.equal(c.state.inv.milk_bucket_large, undefined);
});
await test("تجهيز القطيع: حافظة ودلو شرب وعلف (كي لا يجوع الحيوان أثناء الاختبار المسرَّع)", async () => {
  c.send({ t: "store.debugGrant", item: "water_tank", qty: 1 }); c.send({ t: "store.debugGrant", item: "feed_bag", qty: 2 }); c.send({ t: "store.debugGrant", item: "milk_bucket_small", qty: 1 });
  await until(() => c.state?.inv?.water_tank === 1 && c.state?.inv?.feed_bag === 2 && c.state?.inv?.milk_bucket_small === 2, 3000, "grant");
  const t = W(11.5, 0), b = W(11.5, 2), f = W(11.5, 4); let r;
  r = await c.op({ t: "store.place", rid: "t1", item: "water_tank", x: t[0], z: t[1], yaw: 0 }); assert.ok(r.ok, r.message);
  r = await c.op({ t: "store.place", rid: "t2", item: "milk_bucket_small", x: b[0], z: b[1], yaw: 0 }); assert.ok(r.ok, r.message);
  r = await c.op({ t: "store.place", rid: "t3", item: "feed_bag", x: f[0], z: f[1], yaw: 0 }); assert.ok(r.ok, r.message);
  await sleep(300); const tank = c.store.objects.find((o) => o.type === "water_tank"), wb = c.store.objects.find((o) => o.type === "water_bucket");
  r = await c.op({ t: "store.fill", obj: tank.id }); assert.ok(r.ok, r.message); assert.equal((await c.op({ t: "store.fillBucket", obj: tank.id })).code, "no_hand"); r = await c.op({ t: "store.hold", item: "milk_bucket_small" }); assert.ok(r.ok, r.message); r = await c.op({ t: "store.fillBucket", obj: tank.id }); assert.ok(r.ok, r.message); r = await c.op({ t: "store.pour", obj: wb.id }); assert.ok(r.ok, r.message);
  assert.equal(c.state.inv.milk_bucket_small, 1, "بقي دلو واحد للحلب");
});
await test("لا حلب للثور ولا للخروف، وبلا ضرع ممتلئ ينتظر", async () => {
  c.send({ t: "store.hold", item: null }); await sleep(300); assert.equal((await c.op({ t: "store.milk", animal: animal("cow").id })).code, "no_hand", "الدلو ليس في اليد"); assert.ok((await c.op({ t: "store.hold", item: "milk_bucket_small" })).ok);
  let r = await c.op({ t: "store.milk", animal: animal("bull").id }); assert.equal(r.ok, false); r = await c.op({ t: "store.milk", animal: animal("ewe").id }); assert.equal(r.ok, false);
  r = await c.op({ t: "store.milk", animal: "نصاب" }); assert.equal(r.ok, false);
});
await test("الضرع يمتلئ مع الزمن الحقيقي للخادم (البقرة أكثر من الماعز)", async () => {
  await until(() => animal("cow").milk >= 5.5 && animal("goat_doe").milk >= 0.8, 90000, "udder filling");
  assert.ok(animal("cow").milk > animal("goat_doe").milk);
});
await test("حلب البقرة: الدلو يمتلئ تدريجياً، وطلبات الإغراق أسرع من الحد تُهمل", async () => {
  const before = animal("cow").milk; c.send({ t: "store.milk", animal: animal("cow").id }); await sleep(600);
  let carry0 = c.store.carry.milk; assert.ok(carry0 >= 0.9 && carry0 <= 1.01, "first squeeze ~1L: " + carry0);
  for (let i = 0; i < 8; i++) c.send({ t: "store.milk", animal: animal("cow").id });             // إغراق في لحظة واحدة
  await sleep(700); const flood = c.store.carry.milk - carry0; assert.ok(flood <= 1.01, "spam accepted " + flood + " L");
  for (let i = 0; i < 3; i++) { c.send({ t: "store.milk", animal: animal("cow").id }); await sleep(450); }
  assert.ok(c.store.carry.milk >= 3.5 && c.store.carry.milkType === "cow", JSON.stringify(c.store.carry)); assert.ok(animal("cow").milk < before, "udder did not shrink");
  assert.ok(animal("cow").milkRest > 0, "فترة الراحة لم تُفعَّل");
});
await test("لا يختلط الحليب: ماعز في دلو فيه حليب بقر ← رفض، ولا يوضع الدلو كدلو ماء ولا يُملأ ماءً", async () => {
  let r = await c.op({ t: "store.milk", animal: animal("goat_doe").id }); assert.equal(r.code, "bucket_mixed");
  const p = W(9.2, 7); r = await c.op({ t: "store.place", rid: "plw", item: "milk_bucket_small", x: p[0], z: p[1], yaw: 0 }); assert.equal(r.code, "bucket_milk");
});
await test("تفريغ الدلو الصغير في الكبير: يُنقل كل الحليب بلا فقد", async () => {
  const had = c.store.carry.milk; let r = await c.op({ t: "store.pourMilk", obj: canId }); assert.ok(r.ok, r.message); await sleep(300);
  const can = c.store.objects.find((o) => o.id === canId); assert.ok(Math.abs(can.level - had) < 0.02, `can ${can.level} vs carried ${had}`); assert.equal(can.milkType, "cow"); assert.equal(c.store.carry.milk, 0); assert.equal(c.store.carry.milkType, null);
  r = await c.op({ t: "store.pourMilk", obj: canId }); assert.equal(r.code, "empty");
});
await test("الدلو الصغير يعود فارغاً فيُحلب الماعز في الكبير نفسه؟ لا: نوع مختلف مرفوض عند التفريغ", async () => {
  await sleep(500); c.send({ t: "store.milk", animal: animal("goat_doe").id });
  await sleep(700); let r; assert.equal(c.store.carry.milkType, "goat"); r = await c.op({ t: "store.pourMilk", obj: canId }); assert.equal(r.code, "mixed");
  r = await c.op({ t: "store.dumpMilk" }); assert.ok(r.ok, r.message); await sleep(200); assert.equal(c.store.carry.milk, 0);
});
await test("الحفظ: الخروج وإعادة الدخول يُبقيان الدلو الكبير ومحتواه ونوعه", async () => {
  const lvl = c.store.objects.find((o) => o.id === canId).level; c.ws.close(); await sleep(600);
  const c2 = new Client(); await c2.connect(); c2.send({ t: "store.sync" }); await until(() => c2.store, 4000, "store");
  const can = c2.store.objects.find((o) => o.id === canId); assert.ok(can, "can lost"); assert.ok(Math.abs(can.level - lvl) < 0.02 && can.milkType === "cow", JSON.stringify(can));
  Object.assign(c, { ws: c2.ws, msgs: c2.msgs, you: c2.you, state: c2.state, store: c2.store, results: c2.results, corrections: 0 });
  c2.ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === "state") c.state = m; if (m.t === "store") c.store = m; if (m.t === "result") c.results.push(m); if (m.t === "correct") { c.you.x = m.x; c.you.z = m.z; c.corrections++; } };
});
await test("أخذ الحليب إلى الحقيبة: أعداد صحيحة بالتر، ورفض الدلو الكبير وفيه حليب", async () => {
  await sleep(300); const lvl = c.store.objects.find((o) => o.id === canId).level; let r = await c.op({ t: "store.objPickup", obj: canId }); assert.equal(r.code, "not_empty");
  r = await c.op({ t: "store.takeMilk", obj: canId, qty: 2 }); assert.ok(r.ok, r.message); await sleep(300); assert.equal(c.state.inv.milk_cow, 2); assert.ok(Math.abs(c.store.objects.find((o) => o.id === canId).level - (lvl - 2)) < 0.02);
  r = await c.op({ t: "store.takeMilk", obj: canId, qty: 1.5 }); assert.ok(r.ok && c.state.inv.milk_cow >= 3, "fractional qty becomes all/ints: " + JSON.stringify(c.state.inv));
});
await test("لاعب ثانٍ يرى وضعية الحلب", async () => {
  const b = await api("/api/register", { email: "b@test.com", password: "Passw0rd!xyz", name: "Other", appearance }), c2 = new Client(); c2.tok = b.j.token;
  assert.equal((await api("/api/worlds/join", { code: wr.j.world.inviteCode }, c2.tok)).s, 200); await c2.connect();
  await sleep(12000);   // يمتلئ الضرع من جديد
  c.send({ t: "move", x: c.you.x, y: c.you.y, z: c.you.z, yaw: 0, s: "idle" }); await sleep(200);
  await c.op({ t: "store.dumpMilk" }); await c.op({ t: "store.hold", item: "milk_bucket_small" });
  const r = await c.op({ t: "store.milk", animal: c.store.pickup.animals.find((a) => a.type === "cow").id, yaw: 1.23 }); await sleep(300);
  assert.ok(c2.msgs.some((m) => m.t === "snap" && m.p.some((e) => e[5] === "milk" && e[4] === 1.23)), "لم يصل: " + JSON.stringify(r));
  c2.ws.close();
});
if (fails) console.log("--- server log tail ---\n" + slog.slice(-1500));
srv.kill(); console.log(`\n${pass} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
