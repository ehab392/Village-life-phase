// المرحلة 1: خادم حقيقي عبر WebSocket مع «قاعدة بيانات» يمكن إفشالها عند الطلب.
// يُنشأ من server.mjs نسخة مؤقتة (محجوبة عن الويب لأنها .mjs) تزرع حالة اللاعب وتُفشل الحفظ، ثم تُحذف.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync, existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import * as DL from "../dealership_system.mjs";

const root = new URL("..", import.meta.url).pathname, tmp = mkdtempSync(join(tmpdir(), "p1-"));
const FAIL = join(tmp, "fail"), SEED = join(tmp, "seed.json"), copy = join(root, `_p1_server_${process.pid}.mjs`);
const src = readFileSync(join(root, "server.mjs"), "utf8"), mark = "repo = new MemoryRepo();";
assert.equal(src.split(mark).length, 2);
writeFileSync(copy, src.replace(mark, `{ repo = new MemoryRepo();
  const save = repo.savePlayer.bind(repo), load = repo.loadPlayer.bind(repo);
  repo.savePlayer = async (...a) => { if (existsSync(process.env.T_FAIL)) throw new Error("db down (test)"); return save(...a); };
  repo.loadPlayer = async (...a) => existsSync(process.env.T_SEED) ? JSON.parse(readFileSync(process.env.T_SEED, "utf8")) : load(...a); }`));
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
const reg = await api("/api/register", { email: "asm915386@gmail.com", password: "Passw0rd!xyz", name: "Tester", appearance });
const tok = reg.j.token ?? reg.j.session?.token;
const worldId = (await api("/api/worlds", { name: "world-one", privacy: "invite" }, tok)).j.world.id;

let c = null;
const fail = (on) => on ? writeFileSync(FAIL, "1") : existsSync(FAIL) && unlinkSync(FAIL);
async function join_(x, z, data = {}) {          // اتصال جديد بحالة مزروعة
  if (c) { c.ws.close(); await sleep(500); }
  writeFileSync(SEED, JSON.stringify({ x, y: 0, z, yaw: 0, data: { worldVersion: 3, money: 10000, inv: {}, ...data } }));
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

await test("البريد الذي كان مكتوباً في الكود لم يعد مديراً", async () => {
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
console.log(`\n${pass} passed, ${fails} failed`);
if (fails) console.log(log.slice(-3000));
c?.ws.close(); done(); process.exit(fails ? 1 : 0);
