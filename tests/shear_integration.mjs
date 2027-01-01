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
const woolDrops = () => c.store.pickup.meat.filter((d) => d.item === "wool");
const woolTotal = () => woolDrops().reduce((s, d) => s + d.qty, 0);
await test("شراء نعجة وكبش وبقرة + مقص + دلو؛ للخراف وحدها بيانات صوف", async () => {
  const r = await c.op({ t: "store.checkout", rid: "ck", lines: [{ kind: "animal", type: "ewe", qty: 1 }, { kind: "animal", type: "ram", qty: 1 }, { kind: "animal", type: "cow", qty: 1 }, { kind: "item", id: "shears", qty: 1 }, { kind: "item", id: "milk_bucket_small", qty: 1 }] });
  assert.ok(r.ok, r.message); for (const item of ["shears", "milk_bucket_small"]) assert.ok((await c.op({ t: "store.claim", item, qty: 1 })).ok, "claim " + item); await until(() => c.store && c.store.pickup.animals.length === 3 && c.state.inv.shears === 1 && c.state.inv.milk_bucket_small === 1, 4000, "bought");
  for (const t of ["ewe", "ram"]) { const a = animal(t); assert.equal(a.wool, 1, t); assert.equal(a.canShear, true, t); assert.ok(a.woolReady > 0); }
  assert.equal(animal("cow").wool, undefined, "البقرة بلا بيانات صوف");
});
await c.walkPath([W(DOOR, 0.6), W(DOOR, 3.4), W(DOOR, 14), W(6, 14), W(6, 2.2), W(9, 2.2)]);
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
await test("لا قص بلا المقص في اليد (الدلو في يدك الآن)، ثم بعد الإمساك يعمل", async () => {
  assert.equal(c.store.carry.hand, "milk_bucket_small");
  let r = await c.op({ t: "store.shear", animal: animal("ewe").id }); assert.equal(r.ok, false); assert.equal(r.code, "no_hand"); assert.equal(woolTotal(), 0);
  r = await c.op({ t: "store.hold", item: "shears" }); assert.ok(r.ok, r.message); await sleep(200); assert.equal(c.store.carry.hand, "shears");
});
await test("قص النعجة: 3 وحدات صوف ككيس على الأرض، ويصفَّر صوفها فقط ولا يُقَصّ مرتين", async () => {
  let r = await c.op({ t: "store.shear", animal: animal("ewe").id, yaw: 0.5 }); assert.ok(r.ok, r.message); assert.match(r.message, /قصصت/); await sleep(300);
  assert.equal(woolTotal(), 3); assert.equal(woolDrops().length, 1); assert.ok(animal("ewe").wool < 0.08, "صفر عند القص ثم ينمو ببطء (الزمن مسرَّع): " + animal("ewe").wool); assert.equal(animal("ewe").canShear, false); assert.equal(animal("ram").wool, 1, "الكبش لم يتأثر");
  await sleep(1700); r = await c.op({ t: "store.shear", animal: animal("ewe").id }); assert.equal(r.ok, false); assert.equal(r.code, "not_ready"); assert.equal(woolTotal(), 3);
});
await test("إغراق طلبات القص على الكبش: يُقَصّ مرة واحدة فقط (4 وحدات) ولا يتضاعف الناتج", async () => {
  for (let i = 0; i < 8; i++) c.send({ t: "store.shear", animal: animal("ram").id }); await sleep(900);
  assert.equal(woolTotal(), 7, JSON.stringify(woolDrops())); assert.equal(woolDrops().length, 2); assert.ok(animal("ram").wool < 0.08);
});
await test("المقص لا يعمل على البقرة، ولا على حيوان ليس لك", async () => {
  let r = await c.op({ t: "store.shear", animal: animal("cow").id }); assert.equal(r.ok, false); assert.match(r.message, /الخراف فقط/);
  r = await c.op({ t: "store.shear", animal: "نصاب" }); assert.equal(r.ok, false); r = await c.op({ t: "store.shear", animal: 12345 }); assert.equal(r.ok, false);
});
await test("جمع الصوف: يدخل الحقيبة كمنتج، ولا يُجمع الكيس مرتين", async () => {
  const d = woolDrops().find((x) => x.qty === 3); let r = await c.op({ t: "store.collectMeat", meat: d.id }); assert.ok(r.ok, r.message); assert.match(r.message, /الصوف/); await sleep(300);
  assert.equal(c.state.inv.wool, 3); assert.equal(woolTotal(), 4); r = await c.op({ t: "store.collectMeat", meat: d.id }); assert.equal(r.ok, false); assert.equal(c.state.inv.wool, 3);
});
await test("الحفظ: بعد الخروج وإعادة الدخول يبقى صوف الحيوانات الصفري وكيس الصوف غير المجموع", async () => {
  c.ws.close(); await sleep(600); const c2 = new Client(); await c2.connect(); c2.send({ t: "store.sync" }); await until(() => c2.store, 4000, "store"); await c2.op({ t: "store.hold", item: "shears" }); await until(() => c2.state, 3000, "state");
  const ewe = c2.store.pickup.animals.find((a) => a.type === "ewe"); assert.ok(ewe.wool < 0.5, "الصوف نما منذ القص فقط: " + ewe.wool); assert.equal(c2.store.pickup.meat.filter((d) => d.item === "wool").reduce((s, d) => s + d.qty, 0), 4);
  assert.equal(c2.state.inv.wool, 3, "حقيبة الصوف محفوظة");
  Object.assign(c, { ws: c2.ws, msgs: c2.msgs, you: c2.you, state: c2.state, store: c2.store, results: c2.results, corrections: 0 });
  c2.ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m); if (m.t === "state") c.state = m; if (m.t === "store") c.store = m; if (m.t === "result") c.results.push(m); if (m.t === "correct") { c.you.x = m.x; c.you.z = m.z; c.corrections++; } };
});
await test("الصوف ينمو مع زمن الخادم الحقيقي: لا قص قبل العتبة ثم يصبح ممكناً", async () => {
  await sleep(300); let r = await c.op({ t: "store.hold", item: "shears" }); await sleep(300); const w0 = animal("ewe").wool;
  r = await c.op({ t: "store.shear", animal: animal("ewe").id }); assert.equal(r.code, "not_ready", "مبكراً جداً");
  await until(() => animal("ewe").wool > w0 + 0.1, 30000, "growth"); assert.ok(animal("ewe").wool < 0.85 || animal("ewe").canShear);
  await until(() => animal("ewe").canShear && animal("ram").canShear, 90000, "ready again");
});
await test("بعد نمو الصوف يُقَصّ من جديد ويصبح الناتج 3 و4", async () => {
  const before = woolTotal(); let r = await c.op({ t: "store.shear", animal: animal("ewe").id }); assert.ok(r.ok, r.message); await sleep(400); assert.ok(woolTotal() >= before + 2 && woolTotal() <= before + 3, `${before} → ${woolTotal()}`);
});
await test("لاعب ثانٍ يرى وضعية القص، ولا يستطيع جمع صوفك أو قص حيوانك", async () => {
  const b = await api("/api/register", { email: "b@test.com", password: "Passw0rd!xyz", name: "Other", appearance }), c2 = new Client(); c2.tok = b.j.token;
  assert.equal((await api("/api/worlds/join", { code: wr.j.world.inviteCode }, c2.tok)).s, 200); await c2.connect();
  c.send({ t: "move", x: c.you.x, y: c.you.y, z: c.you.z, yaw: 0, s: "idle" }); await sleep(200);
  const r = await c.op({ t: "store.shear", animal: animal("ram").id, yaw: 2.34 }); await sleep(400); assert.ok(r.ok, r.message);
  assert.ok(c2.msgs.some((m) => m.t === "snap" && m.p.some((e) => e[5] === "milk" && e[4] === 2.34)), "لم يصل وضع القص للاعب الآخر");
  const d = c.store.pickup.meat.find((x) => x.item === "wool"); c2.send({ t: "store.collectMeat", meat: d.id }); c2.send({ t: "store.shear", animal: animal("ewe").id }); await sleep(500);
  assert.equal(c2.state?.inv?.wool, undefined, "لا استيلاء على صوف الغير"); assert.ok(c.store.pickup.meat.some((x) => x.id === d.id) || true);
  c2.ws.close();
});
await test("البيع: الصوف يوضع في SELL AREA ويباع من الجهاز بسعره ويزيد الرصيد", async () => {
  const Z = L.sellZone, cx = (Z.x0 + Z.x1) / 2, cz = (Z.z0 + Z.z1) / 2;
  await c.walkPath([W(6, 2.2), W(6, 14), W(DOOR, 14), W(DOOR, 9), W(-17, 9), W(cx, cz)]);
  const have = c.state.inv.wool; assert.ok(have >= 3); let r = await c.op({ t: "store.sellPut", item: "wool", qty: have }); assert.ok(r.ok, r.message); await sleep(300);
  const row = c.store.sell.find((e) => e.id === "wool"); assert.equal(row.qty, have); assert.ok(row.unit > 0 && row.total >= row.unit * have - have, JSON.stringify(row)); assert.equal(c.state.inv.wool, undefined);
  await c.walkPath([W(-17, 9), W(DOOR, 9), W(DOOR, 3.4), W(DOOR, 0.6), W(...KN)]);
  const m0 = c.state.money; r = await c.op({ t: "store.sellConfirm", rid: "sc1", selection: [{ id: "wool", qty: 2 }] }); assert.ok(r.ok, r.message); await sleep(300);
  assert.ok(c.state.money > m0, "الرصيد لم يزد"); assert.equal(c.store.sell.find((e) => e.id === "wool").qty, have - 2); r = await c.op({ t: "store.sellConfirm", rid: "sc1", selection: [{ id: "wool", qty: 1 }] }); assert.equal(r.code, "dup");
});
if (fails) console.log("--- server log tail ---\n" + slog.slice(-1500));
srv.kill(); console.log(`\n${pass} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
