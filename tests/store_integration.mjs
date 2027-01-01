// اختبار تكامل حقيقي: يشغّل server.mjs (تخزين الذاكرة)، يسجّل لاعباً، يمشي إلى المتجر، ثم يجرّب الشراء/الحفظ/البيع عبر WebSocket.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { loadLayout, buildColliders } from "../store_system.mjs";
const port = 18100 + Math.floor(Math.random() * 500);
const srv = spawn("node", ["server.mjs"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(port), DATABASE_URL: "" } });
let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
await new Promise((r) => setTimeout(r, 2500));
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
  constructor() { this.msgs = []; this.waiters = []; this.state = null; this.store = null; this.results = []; this.corrections = 0; }
  async connect() {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m);
      if (m.t === "welcome") this.you = m.you; if (m.t === "state") this.state = m; if (m.t === "store") this.store = m;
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
const c = new Client(); await c.connect();
console.log("spawn", c.you.x.toFixed(1), c.you.z.toFixed(1), "money", c.you.money);

await test("بعيداً عن المتجر: الخادم يرفض الشراء ولا يخصم مالاً", async () => {
  const r = await c.op({ t: "store.buy", item: "shears", qty: 1, rid: "far1" });
  assert.equal(r.ok, false); assert.equal(r.code, "far"); assert.equal(c.state, null);
});
await test("الدخول من باب المتجر الحقيقي (فتحة الباب سالكة) والوصول إلى الجهاز", async () => { await c.walkPath([W(DOOR, 9), W(DOOR, 3.4), W(DOOR, 0.6), W(...KN)]); assert.ok(Math.hypot(c.you.x - W(K.lx, K.lz)[0], c.you.z - W(K.lx, K.lz)[1]) < 4, "not near kiosk"); });
await test("ضغط الدخول والخروج من الباب 12 مرة بزوايا وإزاحات مختلفة وبسرعة الركض: صفر تصحيحات وبلا طرد", async () => {
  const before = c.corrections; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 12; i++) {
    const off = (rnd() - 0.5) * 0.9, side = (rnd() - 0.5) * 6;
    await simWalk(c, [W(DOOR + off, 2.0), W(DOOR + off, 6 + rnd() * 3), W(DOOR + side, 8)], i % 2 ? 8.5 : 5.5);       // الخروج ثم الابتعاد
    await simWalk(c, [W(DOOR + side / 3, 4.5), W(DOOR + off, 2.2), W(DOOR, 0.8)], i % 2 ? 8.5 : 5.5);                  // الدخول بزاوية
  }
  assert.equal(c.corrections - before, 0, "server rejected client-like moves: " + (c.corrections - before));
  assert.ok(!c.msgs.some((m) => m.t === "kicked"), "kicked");
});
await test("فتح الجهاز اللوحي يرسل الأقسام الثلاثة", async () => {
  c.send({ t: "store.open" }); await sleep(400);
  assert.ok(c.store, "no store msg"); assert.equal(c.store.name, "FARM & ANIMAL SUPPLY STORE");
  assert.equal(c.store.buy.animals.length, 8); assert.ok(c.store.buy.items.some((i) => i.id === "feed_bag")); assert.deepEqual(c.store.sell, []);
});
let money0;
await test("شراء مقص: يضاف للحقيبة ويُخصم المبلغ", async () => {
  money0 = c.state.money; const r = await c.op({ t: "store.buy", item: "shears", qty: 1, rid: "b1" });
  assert.ok((await c.op({ t: "store.buy", item: "butcher_knife", qty: 1, rid: "k1" })).ok);
  assert.ok(r.ok, r.message); assert.equal(c.state.inv.shears, 1); assert.ok(c.state.money < money0);
});
await test("إعادة إرسال نفس الطلب لا تخصم مرتين", async () => {
  const m = c.state.money; const r = await c.op({ t: "store.buy", item: "shears", qty: 1, rid: "b1" });
  assert.equal(r.code, "dup"); assert.equal(c.state.money, m); assert.equal(c.state.inv.shears, 1);
});
await test("شراء بقرة: تظهر في منطقة الاستلام بعد الدفع فقط", async () => {
  const m = c.state.money; const r = await c.op({ t: "store.buyAnimal", type: "cow", rid: "a1" });
  assert.ok(r.ok, r.message); assert.equal(c.state.money, m - 1200);
  assert.equal(c.store.pickup.animals.length, 1); assert.equal(c.store.pickup.animals[0].type, "cow");
});
await test("رصيد غير كافٍ: لا حيوان ولا خصم", async () => {
  let n = 0; while (c.state.money >= 1500 && n++ < 10) await c.op({ t: "store.buyAnimal", type: "bull", rid: "bb" + n });
  const m = c.state.money, before = c.store.pickup.animals.length;
  const r = await c.op({ t: "store.buyAnimal", type: "bull", rid: "poor" }); assert.equal(r.code, c.state.money >= 1500 ? "pickup_full" : "money"); assert.equal(c.state.money, m); assert.equal(c.store.pickup.animals.length, before);
});
await test("عنصر لا يبيعه المتجر / كمية سيئة تُرفض", async () => {
  assert.equal((await c.op({ t: "store.buy", item: "wood", qty: 1, rid: "w1" })).code, "not_sold");
  assert.equal((await c.op({ t: "store.buy", item: "shears", qty: -5, rid: "w2" })).code, "bad_request");
  assert.equal((await c.op({ t: "store.buy", item: "shears", qty: 1.5, rid: "w3" })).code, "bad_request");
});
await test("منطقة البيع: لا يمكن وضع ما لا يملكه اللاعب", async () => {
  assert.equal((await c.op({ t: "store.sellPut", item: "egg", qty: 1 })).code, "far");
  assert.equal((await c.op({ t: "store.sellConfirm", selection: [{ id: "egg", qty: 1 }], rid: "s0" })).code, "missing");
});

await test("السلة عبر الخادم: أدوات + حيوان بطلب واحد", async () => {
  const m = c.state.money; const r = await c.op({ t: "store.checkout", rid: "co1", lines: [{ kind: "item", id: "feed_bag", qty: 3 }, { kind: "animal", type: "hen", qty: 1 }] });
  assert.ok(r.ok, r.message); assert.ok(!c.state.inv.feed_bag); const got = await c.op({ t: "store.claim", item: "feed_bag", qty: 3 }); assert.ok(got.ok, got.message); assert.equal(c.state.inv.feed_bag, 3); assert.ok(c.state.money < m);
  const m2 = c.state.money; const r2 = await c.op({ t: "store.checkout", rid: "co1", lines: [{ kind: "item", id: "feed_bag", qty: 3 }] });
  assert.equal(r2.code, "dup"); assert.equal(c.state.money, m2);
});
await test("منطقة البيع: لا يُقبل الوضع من خارجها (بعيد عن المنصة)", async () => {
  const r = await c.op({ t: "store.sellPut", item: "egg", qty: 1 }); assert.equal(r.code, "far");
});
await test("تصادم المبنى: لا يمكن اختراق الجدار الأمامي بجانب الباب", async () => {
  await c.walkPath([W(DOOR - 5.0, 0.0), W(DOOR - 5.0, 1.0)]);   // داخل القاعة، يسار الجندول، أمام الجدار الأمامي
  const before = c.corrections; let { x, y, z } = c.you;
  for (let i = 0; i < 25; i++) { x += 0.9; c.send({ t: "move", x, y, z, yaw: 0, s: "walk" }); await sleep(100); }   // +x في العالم = نحو الواجهة
  assert.ok(c.corrections > before, "no collision correction at the front wall");
  c.corrections = 0;
});
await test("المتجر يرفض الاستخدام إذا ابتعد اللاعب عن الجهاز (4 م)", async () => {
  // نخرج من الباب إلى الساحة ثم نحاول الشراء من بعيد
  await c.walkPath([W(DOOR - 5.0, 0.0), W(DOOR, 0.6), W(DOOR, 3.4), W(DOOR, 14)]);
  const r = await c.op({ t: "store.buy", item: "shears", qty: 1, rid: "far2" }); assert.equal(r.code, "far");
  await c.walkPath([W(DOOR, 9), W(DOOR, 3.4), W(DOOR, 0.6), W(...KN)]);
});
// إعادة الاتصال: الحيوانات والمشتريات تبقى (الحفظ)
const snapshot = { animals: c.store.pickup.animals.map((a) => a.id).sort(), money: c.state.money, shears: c.state.inv.shears };
c.ws.close(); await sleep(800);
const c2 = new Client(); await c2.connect();
await test("بعد الخروج وإعادة الدخول: المال والمقص والحيوانات كما هي بلا تكرار", async () => {
  assert.equal(c2.you.money, snapshot.money); assert.equal(c2.you.inv.shears, snapshot.shears);
  assert.ok(Math.hypot(c2.you.x - W(K.lx, K.lz)[0], c2.you.z - W(K.lx, K.lz)[1]) < 4, 'player did not rejoin where he left (inside the store)'); await c2.walkPath([W(...KN)]); c2.send({ t: "store.open" }); await sleep(400);
  assert.deepEqual(c2.store.pickup.animals.map((a) => a.id).sort(), snapshot.animals);
});
await test("إعادة تحميل طلب شراء قديم (نفس rid) بعد إعادة الدخول لا ينفَّذ", async () => {
  const m = c2.state?.money ?? c2.you.money; const r = await c2.op({ t: "store.buyAnimal", type: "cow", rid: "a1" });
  assert.equal(r.code, "dup"); assert.equal(c2.store.pickup.animals.length, snapshot.animals.length);
});
await test("المتجر القديم (shop.open/buy) ما زال يعمل كما كان", async () => {
  let shop; const n = c2.msgs.length; c2.send({ t: "shop.open", shop: "farm" }); await sleep(400);
  shop = c2.msgs.slice(n).find((m) => m.t === "shop"); assert.ok(shop, "no shop msg");
  assert.ok(shop.sells.some((s) => s.id === "axe")); assert.ok(!shop.sells.some((s) => s.id === "feed_bag"), "legacy listing must not expose new ids");
  const r = await c2.op({ t: "buy", shop: "farm", item: "seed_wheat", qty: 5, rid: "legacy-1" }); assert.ok(r.ok, r.message);
});
await test("بوابة الحظيرة مفتوحة: يدخلها اللاعب بلا تصحيح", async () => {
  await c2.walkPath([W(DOOR, 0.6), W(DOOR, 3.4), W(DOOR, 14), W(6, 14), W(6, 2.2)]); c2.corrections = 0;
  await simWalk(c2, [W(10, 2.2)], 5.5);
  assert.equal(c2.corrections, 0, "gate blocked");
});
await test("سياج الحظيرة: الخادم لا يسمح بعبوره (الجهة اليسرى والجهة الخلفية)", async () => {
  await c2.walkPath([W(10, 2.2), W(6, 2.2), W(6, -4)]); let before = c2.corrections; let { x, y, z } = c2.you;
  for (let i = 0; i < 8; i++) { z -= 0.9; c2.send({ t: "move", x, y, z, yaw: 0, s: "walk" }); await sleep(100); }       // +lx = نحو الحظيرة عبر السياج
  assert.ok(c2.corrections > before, "walked through the left fence"); c2.corrections = 0;
  await c2.walkPath([W(6, -4), W(6, 2.2), W(10, 2.2), W(10, -6.5)]); before = c2.corrections; ({ x, y, z } = c2.you);
  for (let i = 0; i < 6; i++) { x -= 0.9; c2.send({ t: "move", x, y, z, yaw: 0, s: "walk" }); await sleep(100); }           // -lz = نحو السياج الخلفي
  assert.ok(c2.corrections > before, "walked through the back fence");
});
await test("المرحلة 5: تجهيز بقرة بالسكين وجمع اللحم، ولا يتكرر", async () => {
  c2.corrections = 0; await c2.walkPath([W(10, 2.2)]);
  const r0 = await c2.op({ t: "store.butcher", animal: "none" }); assert.ok(!r0.ok);
  const cow = c2.store?.pickup?.animals.find((a) => a.type === "cow")?.id; assert.ok(cow, "no cow: " + JSON.stringify(c2.store).slice(0, 100) + JSON.stringify(c2.store?.pickup?.animals).slice(0, 300));
  assert.equal((await c2.op({ t: "store.butcher", animal: cow })).code, "no_hand", "السكين ليست في اليد");
  assert.ok((await c2.op({ t: "store.hold", item: "butcher_knife" })).ok);
  const r = await c2.op({ t: "store.butcher", animal: cow }); assert.ok(r.ok, r.message);
  assert.ok(!(await c2.op({ t: "store.butcher", animal: cow })).ok);
  const c1 = await c2.op({ t: "store.collectMeat", meat: "m_" + cow }); assert.ok(c1.ok, c1.message);
  assert.ok(c2.state.inv.meat_beef_knife > 0);
  assert.ok(!(await c2.op({ t: "store.collectMeat", meat: "m_" + cow })).ok);
});
c2.ws.close(); srv.kill();
console.log(`\n${pass} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
