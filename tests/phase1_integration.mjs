// المرحلة 1: خادم حقيقي عبر WebSocket مع «قاعدة بيانات» يمكن إفشالها عند الطلب.
// يُنشأ من server.mjs نسخة مؤقتة (محجوبة عن الويب لأنها .mjs) تزرع حالة اللاعب وتُفشل الحفظ، ثم تُحذف.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import * as DL from "../dealership_system.mjs";
import { loadFuelConfig } from "../fuel_system.mjs";

const root = new URL("..", import.meta.url).pathname, tmp = mkdtempSync(join(tmpdir(), "p1-"));
const FAIL = join(tmp, "fail"), SEED = join(tmp, "seed.json"), copy = join(root, `_p1_server_${process.pid}.mjs`);
const src = readFileSync(join(root, "server.mjs"), "utf8"), mark = "repo = new MemoryRepo();";
assert.equal(src.split(mark).length, 2);
writeFileSync(copy, src.replace(mark, `{ repo = new MemoryRepo();
  const save = repo.savePlayer.bind(repo), load = repo.loadPlayer.bind(repo);
  repo.savePlayer = async (...a) => { if (existsSync(process.env.T_FAIL)) throw new Error("db down (test)"); return save(...a); };
  repo.loadPlayer = async (...a) => {
    if (!existsSync(process.env.T_SEED)) return load(...a);
    const seed = JSON.parse(readFileSync(process.env.T_SEED, "utf8"));
    for (const body of seed.vehPatch ? repo.vehStore?.values() ?? [] : []) for (const [id, patch] of Object.entries(seed.vehPatch)) if (body.v[id]) Object.assign(body.v[id], patch);
    return seed; }; }`));
const port = 19200 + Math.floor(Math.random() * 500), base = `http://127.0.0.1:${port}`;
const env = { ...process.env, PORT: String(port), DATABASE_URL: "", T_FAIL: FAIL, T_SEED: SEED }; delete env.ADMIN_EMAIL; delete env.RENDER;
const srv = spawn("node", [copy], { cwd: root, env });
let log = ""; srv.stdout.on("data", (d) => (log += d)); srv.stderr.on("data", (d) => (log += d));
const done = () => { srv.kill(); for (const f of [copy, FAIL, SEED]) if (existsSync(f)) unlinkSync(f); };
process.on("exit", done);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 100 && !(await fetch(base + "/health").catch(() => null)); i++) await sleep(100);

const api = async (p, body, tok, method = "POST") => {
  const r = await fetch(base + p, { method, headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { s: r.status, j: await r.json().catch(() => null) };
};
const appearance = { shirt: "#aa3333", pants: "#223344", skin: "#e0b090" };
const reg = await api("/api/register", { email: "old-default@example.com", password: "Passw0rd!xyz", name: "Tester", appearance });
const tok = reg.j.token ?? reg.j.session?.token;
const worldId = (await api("/api/worlds", { name: "world-one", privacy: "invite" }, tok)).j.world.id;

let c = null;
const fail = (on) => on ? writeFileSync(FAIL, "1") : existsSync(FAIL) && unlinkSync(FAIL);
async function join_(x, z, data = {}, vehPatch) {          // اتصال جديد بحالة مزروعة
  if (c) { c.ws.close(); await sleep(500); }
  writeFileSync(SEED, JSON.stringify({ vehPatch, x, y: 0, z, yaw: 0, data: { worldVersion: 3, money: 10000, inv: {}, ...data } }));
  c = { msgs: [], results: [] };
  c.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  c.ws.onmessage = (e) => { const m = JSON.parse(e.data); c.msgs.push(m);
    if (m.t === "welcome") { c.you = m.you; c.money = m.you.money; c.inv = m.you.inv; }
    if (m.t === "state") { c.money = m.money; c.inv = m.inv; } if (m.t === "result") c.results.push(m);
    if (m.t === "logs.carry") c.logs = m.logs; if (m.t === "veh") c.veh = m; if (m.t === "vehnet") c.net = m.list; if (m.t === "build") c.build = m;
    if (m.t === "trees") c.trees = m; };
  await new Promise((r) => (c.ws.onopen = r));
  c.ws.send(JSON.stringify({ t: "hello", token: tok, worldId }));
  for (let i = 0; i < 60 && !c.you; i++) await sleep(50);
  assert.ok(c.you, "no welcome"); await sleep(500);
  unlinkSync(SEED);
}
const op = async (o) => { const n = c.results.length; c.ws.send(JSON.stringify(o)); for (let i = 0; i < 60 && c.results.length === n; i++) await sleep(50); await sleep(150); return c.results.length > n ? c.results.at(-1) : null; };
let pass = 0, fails = 0;
const test = async (name, fn) => { try { await fn(); pass++; console.log("  ✓", name); } catch (e) { fails++; console.log("  ✗", name, "\n    ", e.message); } finally { fail(false); } };
const rid = (() => { let i = 0; return () => "test-rid-" + ++i; })();

await test("لا بريد مدير مكتوباً في الكود، وبدون ADMIN_EMAIL لا مدير", async () => {
  assert.ok(!/@gmail\.com/.test(readFileSync(join(root, "admin_system.mjs"), "utf8")));
  const r = await api("/api/admin/list", null, tok, "GET");
  assert.ok(r.s >= 400 && !r.j?.users, "admin list " + r.s);
});
await test("HTTP: النسخ الاحتياطية والأدوات محجوبة، واللعبة تعمل", async () => {
  for (const p of ["/HANDOVER_AR.md", "/backup_v1/index.html", "/tools/obstacles_world.json", "/package.json", "/server.mjs"]) assert.equal((await fetch(base + p)).status, 403, p);
  for (const p of ["/", "/store_client.js", "/world_plots_v2.json", "/icons/icon-192.png"]) assert.equal((await fetch(base + p)).status, 200, p);
});
await test("تسجيل الدخول: حد لكل حساب وحد لكل عنوان رغم تزوير XFF", async () => {
  let limited = false;
  for (let i = 0; i < 16 && !limited; i++) {
    const r = await fetch(base + "/api/login", { method: "POST", headers: { "content-type": "application/json", "x-forwarded-for": `5.5.5.${i}` }, body: JSON.stringify({ email: "a@b.cc", password: "wrong-password" }) });
    limited = r.status === 429;
  }
  assert.ok(limited);
});
await test("رسالة أكبر من 65535 بايت تصل والخادم يبقى حياً", async () => {
  await join_(150, -60, { logs: Array(20000).fill(1.25) });
  assert.equal(c.logs.length, 20000); assert.equal((await fetch(base + "/health")).status, 200);
});
await test("المتجر القديم: rid إلزامي، لا تكرار، وتراجع عند فشل الحفظ (شراء وبيع)", async () => {
  const S = JSON.parse(readFileSync(join(root, "store_layout.json"), "utf8"));
  await join_(S.root.x + 0.2, S.root.z - (S.kiosk.lx - 0.6));
  const req = { t: "buy", shop: "farm", item: "seed_wheat", qty: 5 };
  assert.equal((await op(req)).code, "bad_request"); assert.equal(c.money, 10000);
  const buy = { ...req, rid: rid() };
  fail(true); let r = await op(buy); assert.equal(r.code, "save_failed", JSON.stringify(r)); assert.equal(c.money, 10000); assert.ok(!c.inv.seed_wheat);
  fail(false); r = await op(buy); assert.ok(r.ok, r.message); const paid = c.money; assert.equal(c.inv.seed_wheat, 5);
  assert.equal((await op(buy)).code, "dup"); assert.equal(c.money, paid);
  const sell = { ...req, t: "sell", rid: rid() };
  fail(true); r = await op(sell); assert.equal(r.code, "save_failed"); assert.equal(c.money, paid); assert.equal(c.inv.seed_wheat, 5);
});
await test("متجر المزرعة: فشل الحفظ يعيد المال والحيوانات، ثم ينجح الطلب نفسه مرة واحدة", async () => {
  const L = JSON.parse(readFileSync(join(root, "store_layout.json"), "utf8"));
  await join_(L.root.x + 0.2, L.root.z - (L.kiosk.lx - 0.6));
  const req = { t: "store.checkout", rid: rid(), lines: [{ kind: "animal", type: "cow", qty: 1 }] };
  assert.equal((await op({ ...req, rid: undefined })).code, "bad_request");
  fail(true); let r = await op(req); assert.equal(r.code, "save_failed", JSON.stringify(r)); assert.equal(c.money, 10000);
  fail(false); r = await op(req); assert.ok(r.ok, r.message); assert.equal(c.money, 8800);
  assert.equal((await op(req)).code, "dup"); assert.equal(c.money, 8800);
});
const logsData = { logs: [1, 1], inv: { wood: 3 }, build: { saws: [{ id: "s1", item: "saw_basic", x: 201, z: -60, yaw: 0 }] } };
await test("المنشار: فشل الحفظ لا يضاعف الجذوع، والنجاح يأخذ اليدين أولاً", async () => {
  await join_(200, -60, logsData);
  fail(true); let r = await op({ t: "build.sawFeed", saw: "s1" });
  assert.equal(r.code, "save_failed", JSON.stringify(r)); assert.equal(c.inv.wood, 3); assert.equal(c.logs.length, 2);
  fail(false); r = await op({ t: "build.sawFeed", saw: "s1" }); assert.ok(r.ok, r.message);
  const fed = 5 - (c.inv.wood ?? 0) - c.logs.length; assert.ok(fed > 0);
  assert.equal(c.logs.length, Math.max(0, 2 - fed));
});
await test("إفلات الجذوع: فشل الحفظ لا يترك نسخة على الأرض", async () => {
  await join_(200, -60, { logs: [1, 1] }); const before = c.trees.logs.length;
  fail(true); const r = await op({ t: "store.dropLogs" }); assert.equal(r.code, "save_failed", JSON.stringify(r));
  assert.equal(c.logs.length, 2); assert.equal(c.trees.logs.length, before);
});
await test("متجر البناء: rid إلزامي، وفشل الحفظ يعيد المال، ولا خصم مزدوج", async () => {
  await join_(67.1, -5.6);
  const req = { t: "build.checkout", lines: [{ id: "axe", qty: 1 }] };
  assert.equal((await op(req)).code, "bad_request");
  const full = { ...req, rid: rid() };
  fail(true); let r = await op(full); assert.equal(r.code, "save_failed", JSON.stringify(r)); assert.equal(c.money, 10000);
  fail(false); r = await op(full); assert.ok(r.ok, r.message); const paid = c.money; assert.ok(paid < 10000);
  assert.equal((await op(full)).code, "dup"); assert.equal(c.money, paid);
});
const cfg = DL.loadDealerConfig(join(root, "dealership_config.json"), join(root, "dealership_layout.json")), D = cfg.derived;
let vid;
await test("المركبة: فشل حفظ الشراء ثم البيع يعيد المال والسجل", async () => {
  await join_(D.clerk.x, D.clerk.z, { money: 100000 });
  await op({ t: "veh.talk" }); c.ws.send(JSON.stringify({ t: "veh.talk" })); await sleep(300);
  const req = { t: "veh.buy", type: "farm_buggy", rid: rid() }, mine = () => (c.net ?? []).filter((v) => v.owner === c.you.id);
  fail(true); let r = await op(req); assert.equal(r.code, "save_failed", JSON.stringify(r)); assert.equal(c.money, 100000); assert.equal(mine().length, 0);
  fail(false); r = await op(req); assert.ok(r.ok, r.message); vid = mine()[0].id; const paid = c.money;
  fail(true); r = await op({ t: "veh.sell", vid, rid: rid() }); assert.equal(r.code, "save_failed", JSON.stringify(r));
  assert.equal(c.money, paid); assert.equal(mine()[0]?.id, vid);
});
const owned = () => ({ money: 1000, veh: { owned: { farm_buggy: vid }, rids: [] } });
const cow = { id: "a1", type: "cow", where: "farm", slot: 0, bornAt: 1, health: 100, hunger: 100, thirst: 100 };
await test("لا تُباع مركبة محمّلة بالحيوانات", async () => {
  await join_(D.clerk.x, D.clerk.z, { ...owned(), farm: { cargo: { [vid]: [cow] } } });
  c.ws.send(JSON.stringify({ t: "veh.talk" })); await sleep(400);
  const r = await op({ t: "veh.sell", vid, rid: rid() }); assert.equal(r.code, "has_cargo", JSON.stringify(r)); assert.equal(c.money, 1000);
});
await test("لا قيادة وأنت تمسك حيواناً بالحبل", async () => {
  await join_(D.clerk.x, D.clerk.z, { ...owned(), farm: { animals: [cow], held: "a1" } });
  const r = await op({ t: "veh.enter", vid }); assert.equal(r.code, "holding", JSON.stringify(r));
});
const plot = JSON.parse(readFileSync(join(root, "world_plots_v2.json"), "utf8")); const p1 = (plot.plots ?? plot)[0];
await test("الأرض: لا تُباع وعليها ممتلكات، وتُباع وهي خالية", async () => {
  await join_(p1.cx, p1.cz);
  let r = await op({ t: "plot.buy", id: p1.id }); assert.ok(r.ok, r.message);
  await join_(p1.cx, p1.cz, { money: 100, build: { saws: [{ id: "s2", item: "saw_basic", x: p1.cx + 1, z: p1.cz }] } });
  r = await op({ t: "plot.sell", id: p1.id }); assert.equal(r.code, "occupied", JSON.stringify(r)); assert.equal(c.money, 100);
  await join_(p1.cx, p1.cz, { money: 100 });
  r = await op({ t: "plot.sell", id: p1.id }); assert.ok(r.ok, r.message); assert.equal(c.money, 100 + Math.floor(p1.price * 0.7));
});
await test("ADMIN_EMAIL: صاحب البريد وحده يصل إلى لوحة الإدارة", async () => {
  const p2 = port + 600, url = `http://127.0.0.1:${p2}`;
  const s2 = spawn("node", ["server.mjs"], { cwd: root, env: { ...env, PORT: String(p2), ADMIN_EMAIL: " Boss@Example.com " }, stdio: "ignore" });
  try {
    for (let i = 0; i < 100 && !(await fetch(url + "/health").catch(() => null)); i++) await sleep(100);
    const make = async (email) => (await (await fetch(url + "/api/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, password: "Passw0rd!xyz", name: "N" + email.slice(0, 4), appearance }) })).json());
    const list = async (u) => (await fetch(url + "/api/admin/list", { headers: { authorization: "Bearer " + (u.token ?? u.session?.token) } })).status;
    assert.equal(await list(await make("boss@example.com")), 200);
    assert.equal(await list(await make("other@example.com")), 403);
  } finally { s2.kill(); }
});
await test("رفع الجذع: فشل الحفظ يعيده إلى الأرض", async () => {
  await join_(210, -60, { logs: [1] }); assert.ok((await op({ t: "store.dropLogs" })).ok);
  const log = c.trees.logs.at(-1), count = c.trees.logs.length;
  fail(true); const r = await op({ t: "store.takeLog", log: log.id }); assert.equal(r.code, "save_failed", JSON.stringify(r));
  assert.equal(c.logs.length, 0); assert.equal(c.trees.logs.length, count);
  fail(false); assert.ok((await op({ t: "store.takeLog", log: log.id })).ok); assert.equal(c.logs.length, 1);
});
const fc = loadFuelConfig(join(root, "fuel_config.json"), join(root, "fuel_layout.json"), cfg), pump = fc.derived.pumps.find((x) => x.fuel === "gasoline");
const parked = () => ({ [vid]: { st: "out", x: pump.x + 2.2, z: pump.z, y: 0, yaw: 0, fuel: 5, eng: 0, sp: 0 } });
const fuelNow = () => c.veh?.mine?.find?.((v) => v.id === vid)?.fuel ?? c.net?.find((v) => v.id === vid)?.fuel;
await test("وقود المحطة: فشل الحفظ لا يخصم ولا يعبئ", async () => {
  await join_(pump.x + 2.2, pump.z + 2, owned(), parked());
  let r = await op({ t: "veh.fuel.open", pump: pump.id, vid }); c.ws.send(JSON.stringify({ t: "veh.fuel.open", pump: pump.id, vid })); await sleep(300);
  const req = { t: "veh.fuel.buy", pump: pump.id, liters: 5, rid: rid() };
  fail(true); r = await op(req); assert.equal(r?.code, "save_failed", JSON.stringify(r)); assert.equal(c.money, 1000);
  fail(false); c.ws.send(JSON.stringify({ t: "veh.fuel.open", pump: pump.id, vid })); await sleep(300);
  r = await op(req); assert.ok(r.ok, r.message); assert.ok(c.money < 1000);
});
await test("الجركل: فشل الحفظ لا يضاعف الوقود", async () => {
  const can = { boxes: [{ id: "j1", type: "jerrycan", carried: true, liters: 10, items: [], x: 0, z: 0 }] };
  await join_(pump.x + 2.2, pump.z + 2, { ...owned(), farm: can }, parked());
  const req = { t: "store.box", act: "pour", box: "j1", vid, rid: rid() };
  fail(true); let r = await op(req); assert.equal(r.code, "save_failed", JSON.stringify(r));
  fail(false); r = await op(req); assert.ok(r.ok, r.message);
  assert.match(r.message, /الجركل 5 .*الخزان 10 /);    // 10→5 في الجركل و5→10 في الخزان: لم تُحتسب المحاولة الفاشلة
});
await test("الرصاصة لا تخترق جدار المتجر", async () => {
  const L = JSON.parse(readFileSync(join(root, "store_layout.json"), "utf8")), at = (lx, lz) => [L.root.x + lz, L.root.z - lx];
  const hen = { id: "h1", type: "hen", where: "farm", slot: 0, bornAt: 1, health: 100, hunger: 100, thirst: 100, pos: { x: 8.5, z: -2 } };
  const farm = () => ({ hand: "pistol", animals: [hen], meat: [] }), inv = { pistol: 1, ammo_box: 1 };
  const shot = () => ({ t: "store.shoot", target: "h1", dx: 0, dz: -1, rid: rid() });
  await join_(...at(2, -2), { inv, farm: farm() });
  assert.equal(await op(shot()), null, "من داخل المتجر يحجبها الجدار");
  await join_(...at(5.5, -2), { inv, farm: farm() });
  const r = await op(shot()); assert.ok(r?.ok, "من خارج الحظيرة عبر السياج يجب أن تصيب: " + JSON.stringify(r));
});
let placedItem, placedY;
await test("ارتفاع المبنى يقرّره الخادم", async () => {
  await join_(p1.cx, p1.cz);
  assert.ok((await op({ t: "plot.buy", id: p1.id })).ok);
  const items = JSON.parse(readFileSync(join(root, "build_book_config.json"), "utf8")).items;
  let placed = null;
  for (const it of items) { await op({ t: "book.place", item: it.id, x: p1.cx + 4, y: 900, z: p1.cz + 4, yaw: 0 });
    placed = c.msgs.findLast((m) => m.t === "book")?.sites?.[0]; if (placed) break; }
  assert.ok(placed, "لم يوضع أي مبنى: " + JSON.stringify(c.results.at(-1)));
  assert.ok(placed.y < 200, "y=" + placed.y);
  placedItem = items.find((i) => i.id === placed.item); placedY = placed.y;
});
await test("هدم المبنى المكتمل: يشترط التأكيد، ويتراجع عند فشل الحفظ، ثم تُباع الأرض", async () => {
  const site = { id: "b1", item: placedItem.id, x: p1.cx + 4, y: placedY, z: p1.cz + 4, yaw: 0, got: { ...placedItem.cost }, done: true, doors: {}, group: "b1" };
  const data = { money: 100, book: { sites: [site], credit: {} } }, book = () => c.msgs.findLast((m) => m.t === "book");
  await join_(p1.cx + 4, p1.cz + 4, data);
  assert.equal((await op({ t: "plot.sell", id: p1.id })).code, "occupied");
  assert.equal((await op({ t: "book.remove", id: "b1" })).code, "done");
  fail(true); let r = await op({ t: "book.remove", id: "b1", demolish: true }); assert.equal(r.code, "save_failed", JSON.stringify(r)); assert.equal(book().sites.length, 1);
  fail(false); r = await op({ t: "book.remove", id: "b1", demolish: true }); assert.ok(r.ok, r.message); assert.equal(book().sites.length, 0);
  for (const [m, n] of Object.entries(placedItem.cost)) assert.equal(book().have[m], n, m);
  r = await op({ t: "plot.sell", id: p1.id }); assert.ok(r.ok, r.message);
});
await test("لا يُفلَت الدلو وهو ممتلئ", async () => {
  await join_(150, -60, { inv: { milk_bucket_small: 1 }, farm: { bucketWater: 5 } });
  assert.equal((await op({ t: "store.dropTool", item: "milk_bucket_small" }))?.ok, false); assert.equal(c.inv.milk_bucket_small, 1);
});
await test("إعداد الصوت للعالم يُحفظ", async () => {
  const w = await api("/api/worlds", { name: "quiet-world", privacy: "invite", settings: { voice: false } }, tok);
  assert.equal(w.j.world.settings.voice, false, JSON.stringify(w.j));
});
await test("الخادم يمنع اختراق جدار مبنى مكتمل ويسمح بالمشي بعيداً عنه", async () => {
  const g = JSON.parse(readFileSync(join(root, "book_assets/geometry.json"), "utf8"))[placedItem.id];
  const [cx, cz, hw, hd] = g.boxes.find((b) => !b[4] && b[2] > 3 * b[3]);      // جدار ممتد على محور x
  const sx = p1.cx + 4, sz = p1.cz + 4, z = sz + cz, x = sx + cx;
  const site = { id: "b2", item: placedItem.id, x: sx, y: placedY, z: sz, yaw: 0, got: {}, done: true, doors: {}, group: "b2" };
  await join_(x, z + hd + 0.5, { book: { sites: [site], credit: {} } });
  const start = c.you, corrections = () => c.msgs.filter((m) => m.t === "correct");
  const move = async (mx, mz) => { const n = corrections().length; await sleep(400); c.ws.send(JSON.stringify({ t: "move", x: mx, y: placedY, z: mz, yaw: 0, s: "walk" })); await sleep(250); return corrections().length > n; };
  assert.equal(await move(start.x, start.z + 0.3), false, "المشي مبتعداً مسموح");
  assert.equal(await move(start.x, start.z), false);
  assert.equal(await move(start.x, z - hd - 0.3), true, "عبور الجدار يُصحَّح");
});
await test("الملف الذي لم يتغير لا يُعاد تنزيله (304)", async () => {
  for (const p of ["/store_client.js", "/store_assets/animals/ewe.glb"]) {
    const first = await fetch(base + p), tag = first.headers.get("etag"), size = (await first.arrayBuffer()).byteLength;
    assert.ok(tag && size > 1000, p);
    const again = await fetch(base + p, { headers: { "if-none-match": tag } });
    assert.equal(again.status, 304, p); assert.equal((await again.arrayBuffer()).byteLength, 0);
    assert.equal((await fetch(base + p, { headers: { "if-none-match": 'W/"old"' } })).status, 200);
  }
  assert.equal((await fetch(base + "/server.mjs", { headers: { "if-none-match": "*" } })).status, 403);
});
console.log(`\n${pass} passed, ${fails} failed`);
if (fails) console.log(log.slice(-3000));
c?.ws.close(); done(); process.exit(fails ? 1 : 0);
