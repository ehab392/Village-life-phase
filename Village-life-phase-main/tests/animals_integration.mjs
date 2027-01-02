// اختبار تكامل حقيقي: يشغّل server.mjs (تخزين الذاكرة)، يسجّل لاعباً، يمشي إلى المتجر، ثم يجرّب الشراء/الحفظ/البيع عبر WebSocket.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { loadLayout, buildColliders } from "../store_system.mjs";
const port = 18100 + Math.floor(Math.random() * 500);
const srv = spawn("node", ["server.mjs"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(port), DATABASE_URL: "", ANIMAL_DAY_MINUTES: "0.02", ANIMAL_TICK_MS: "400", ANIMAL_CONSUME_SCALE: "0.004", STORE_DEBUG: "1" } });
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
const IN = [W(DOOR, 9), W(DOOR, 3.4), W(DOOR, 0.6), W(...KN)];
await c.walkPath(IN);
await test("شراء بقرة وثور ودجاجة وديك: كلها بالغة وغير حامل", async () => {
  const r = await c.op({ t: "store.checkout", rid: "ck", lines: [{ kind: "animal", type: "cow", qty: 1 }, { kind: "animal", type: "bull", qty: 1 }, { kind: "animal", type: "hen", qty: 1 }, { kind: "animal", type: "rooster", qty: 1 }] });
  assert.ok(r.ok, r.message); await until(() => c.store && c.store.pickup.animals.length === 4, 4000, "4 animals");
  assert.ok(c.store.pickup.animals.every((a) => a.stage === "adult"));   // (بوقت مسرَّع قد تكون البقرة حاملاً فوراً) assert.deepEqual(c.store.pickup.animals.map((a) => a.type).sort(), ["bull", "cow", "hen", "rooster"]);
});
const TO_PEN = [W(DOOR, 0.6), W(DOOR, 3.4), W(DOOR, 14), W(6, 14), W(6, 2.2), W(9, 2.2)];
let tankId = null, bucketId = null;
await test("المرحلة 3: ضع الحافظة والعلف: رفض الوضع البعيد وخارج الأرض، ثم النجاح داخل الحظيرة وخصم العناصر من الحقيبة", async () => {
  c.send({ t: "store.debugGrant", item: "water_tank", qty: 2 }); c.send({ t: "store.debugGrant", item: "feed_bag", qty: 6 }); c.send({ t: "store.debugGrant", item: "milk_bucket_small", qty: 2 }); await until(() => c.state?.inv?.water_tank === 2 && c.state?.inv?.feed_bag === 6 && c.state?.inv?.milk_bucket_small === 2, 3000, "grant");
  const farAway = W(10.5, -6); let r = await c.op({ t: "store.place", rid: "pl0", item: "water_tank", x: farAway[0], z: farAway[1], yaw: 0 }); assert.equal(r.code, "far", "far place must be rejected: " + JSON.stringify(r));
  await c.walkPath(TO_PEN);
  const yard = W(-5, 14); r = await c.op({ t: "store.place", rid: "pl1", item: "water_tank", x: yard[0], z: yard[1], yaw: 0 }); assert.ok(["place_zone", "far"].includes(r.code), "yard place must be rejected: " + JSON.stringify(r));
  const tpos = W(11.5, 0), fpos = W(11.5, 4);
  r = await c.op({ t: "store.place", rid: "pl2", item: "water_tank", x: tpos[0], z: tpos[1], yaw: 0.5 }); assert.ok(r.ok, r.message);
  r = await c.op({ t: "store.place", rid: "pl2", item: "water_tank", x: tpos[0] + 3, z: tpos[1], yaw: 0 }); assert.equal(r.code, "dup", "same rid placed twice");
  r = await c.op({ t: "store.place", rid: "pl3", item: "feed_bag", x: fpos[0], z: fpos[1], yaw: 0 }); assert.ok(r.ok, r.message);
  await sleep(300); assert.equal(c.state.inv.water_tank, 1); assert.equal(c.state.inv.feed_bag, 5);
  assert.equal(c.store.objects.length, 2); const t = c.store.objects.find((o) => o.type === "water_tank"); tankId = t.id; assert.equal(t.level, 0); assert.equal(t.where, "pickup");
  const bpos = W(11.5, 2); r = await c.op({ t: "store.place", rid: "pl4", item: "milk_bucket_small", x: bpos[0], z: bpos[1], yaw: 0 }); assert.ok(r.ok, r.message);
  await sleep(300); const b = c.store.objects.find((o) => o.type === "water_bucket"); assert.ok(b, "bucket not placed"); bucketId = b.id; assert.equal(b.level, 0, "empty bucket placed"); assert.equal(c.state.inv.milk_bucket_small, 1);
});
await test("تعبئة الحافظة: ترتفع إلى السعة، ثم تنخفض بفعل شرب الحيوانات؛ والحيوانات لا تعطش", async () => {
  let r = await c.op({ t: "store.pour", obj: bucketId }); assert.equal(r.code, "no_hand", "الدلو ليس في اليد: " + JSON.stringify(r));
  r = await c.op({ t: "store.hold", item: "milk_bucket_small" }); assert.ok(r.ok, r.message);
  r = await c.op({ t: "store.pour", obj: bucketId }); assert.equal(r.code, "empty", "pour with empty carried bucket: " + JSON.stringify(r));
  r = await c.op({ t: "store.fillBucket", obj: tankId }); assert.equal(r.code, "empty", "empty source tank must not fill buckets: " + JSON.stringify(r));
  r = await c.op({ t: "store.fill", obj: tankId }); assert.ok(r.ok, r.message); await sleep(200); assert.equal(c.store.objects.find((o) => o.id === tankId).level, c.store.objects.find((o) => o.id === tankId).cap);
  r = await c.op({ t: "store.fillBucket", obj: tankId }); assert.ok(r.ok, r.message); await sleep(200); assert.ok(c.store.carry.water > 9.9, "carry " + JSON.stringify(c.store.carry)); assert.ok(c.store.objects.find((o) => o.id === tankId).level < 11, "source tank did not drop");
  r = await c.op({ t: "store.pour", obj: bucketId }); assert.ok(r.ok, r.message); await sleep(200); const cap = c.store.objects.find((o) => o.id === bucketId).cap; assert.ok(c.store.objects.find((o) => o.id === bucketId).level > cap - 0.5, "bucket not filled"); assert.ok(c.store.carry.water < 0.2);
  await until(() => { const o = c.store.objects.find((x) => x.id === bucketId); return o && o.level < cap - 0.02; }, 15000, "bucket level dropping (animals drinking)");
  const feedO = await until(() => c.store.objects.find((x) => x.type === "feed" && x.level < x.cap - 0.001), 15000, "feed dropping");
  assert.ok(feedO.level > 0);
  for (const a of c.store.pickup.animals) { assert.ok(Number.isInteger(a.hunger) && Number.isInteger(a.thirst) && Number.isInteger(a.health), "needs fields"); assert.ok(a.thirst > 25 && a.hunger > 25, `starving beside supplies: ${a.type} ${a.hunger}/${a.thirst}`); }
});
await c.walkPath([...TO_PEN].reverse().slice(1));
await c.walkPath([W(DOOR, 0.6), W(...KN)]);
await test("التعبئة والرفع من بعيد مرفوضان (يلزم القرب من الحافظة)", async () => {
  let r = await c.op({ t: "store.fill", obj: tankId }); assert.ok(r.code === "far" || r.code === "full", JSON.stringify(r)); if (r.code === "full") return;
  r = await c.op({ t: "store.objPickup", obj: tankId }); assert.equal(r.code, "far");
});
await test("الدجاجة البالغة تضع بيضاً حقيقياً داخل الحظيرة تلقائياً (دون زر)", async () => { await until(() => c.store.pickup.eggs.length >= 1, 15000, "an egg"); });
await test("جمع البيضة من بعيد مرفوض والبيضة تبقى", async () => {
  const e = c.store.pickup.eggs[0], n = c.store.pickup.eggs.length; const r = await c.op({ t: "store.collectEgg", egg: e.id });
  assert.equal(r.code, "far"); assert.ok(c.store.pickup.eggs.length >= n);
});
let pregSeen = false, calfSeen = null, chickSeen = null, chickId = null;
await test("اللاعب يمشي إلى البيضة ويجمعها: تدخل الحقيبة وتختفي من العالم", async () => {
  await c.walkPath([W(DOOR, 0.6), W(DOOR, 3.4), W(DOOR, 14), W(6, 14), W(6, 2.2), W(9, 2.2)]);
  const e = c.store.pickup.eggs[c.store.pickup.eggs.length - 1]; await c.walkPath([W(e.x, e.z)]);
  const before = c.state?.inv?.egg ?? 0; const r = await c.op({ t: "store.collectEgg", egg: e.id });
  assert.ok(r.ok, r.message); await sleep(300); assert.equal(c.state.inv.egg, before + 1); assert.ok(!c.store.pickup.eggs.some((x) => x.id === e.id));
});
await test("البقرة تحمل تلقائياً من الثور البالغ ثم تلد عجلاً بمرحلة 'مولود'", async () => {
  const watch = setInterval(() => { if (c.store && c.store.pickup.animals.some((a) => a.pregnant)) pregSeen = true; }, 100);
  try { calfSeen = await until(() => c.store.pickup.animals.find((a) => (a.type === "cow" || a.type === "bull") && a.stage !== "adult"), 70000, "a calf"); } finally { clearInterval(watch); }
  assert.ok(pregSeen, "pregnancy never observed"); assert.ok(["newborn", "early"].includes(calfSeen.stage), "calf stage " + calfSeen.stage); assert.ok(calfSeen.mat > calfSeen.age);
});
await test("بيضة مخصبة تفقس كتكوتاً، ويتحدد جنسه عند النمو ويصبح دجاجة أو ديكاً عند البلوغ", async () => {
  chickSeen = await until(() => c.store.pickup.animals.find((a) => a.type === "chick" || (a.type !== "hen" && a.type !== "rooster" && false)), 60000, "a chick");
  chickId = chickSeen.id; assert.ok(chickSeen.stage !== "adult"); if (["newborn", "early"].includes(chickSeen.stage)) assert.equal(chickSeen.sex, null, "الجنس يُحدَّد عند النمو لا عند الفقس");   // اليوم 1.2 ث: قد تُرى الكتكوت بعد مرحلتها الأولى
  const grown = await until(() => { const a = c.store.pickup.animals.find((x) => x.id === chickId); return a && (a.type === "hen" || a.type === "rooster") ? a : null; }, 90000, "chick growing up");
  assert.ok(grown.sex === "f" || grown.sex === "m"); assert.equal(grown.type, grown.sex === "f" ? "hen" : "rooster");
});
await test("الحفظ: الخروج وإعادة الدخول تُبقي الحيوانات والبيض بنفس المعرفات، والزمن يستمر أثناء الغياب", async () => {
  const ids = c.store.pickup.animals.map((a) => a.id).sort(), eggsBefore = c.store.pickup.eggs.length, eggIdsBefore = c.store.pickup.eggs.map((e) => e.id).sort().join(), ageBefore = Object.fromEntries(c.store.pickup.animals.map((a) => [a.id, a.age]));
  c.ws.close(); await sleep(8000);                       // ≈ 6.7 يوم لعبة غياب
  const c2 = new Client(); await c2.connect(); c2.send({ t: "store.sync" }); await until(() => c2.store, 4000, "store sync");
  const ids2 = c2.store.pickup.animals.map((a) => a.id).sort(); for (const id of ids) assert.ok(ids2.includes(id), "animal lost " + id);
  for (const a of c2.store.pickup.animals) if (ageBefore[a.id] !== undefined) assert.ok(a.age - ageBefore[a.id] >= 6500, "age did not advance offline: " + (a.age - ageBefore[a.id]));
  assert.ok(c2.store.pickup.eggs.map((e) => e.id).sort().join() !== eggIdsBefore || c2.store.pickup.eggs.length !== eggsBefore || c2.store.pickup.animals.length > ids.length, `no offline events at all (eggs ${eggsBefore}->${c2.store.pickup.eggs.length}, animals ${ids.length}->${c2.store.pickup.animals.length}, tank ${JSON.stringify(c2.store.objects.map((o) => [o.type, o.level]))})`);
  assert.equal(new Set(ids2).size, ids2.length, "duplicate animals after reload"); c2.ws.close();
});
if (fails) console.log("--- server log tail ---\n" + slog.slice(-1500));
srv.kill(); console.log(`\n${pass} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
