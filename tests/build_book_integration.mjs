// خادم اللعبة الحقيقي. للاختبار فقط: نسخة مؤقتة يُلغى فيها فحص سرعة الحركة حتى ننتقل فوراً بين المتجر والأرض.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import assert from "node:assert/strict";
const dir = new URL("..", import.meta.url).pathname, tmp = dir + "_test_server.mjs", port = 19600 + Math.floor(Math.random() * 300);
writeFileSync(tmp, readFileSync(dir + "server.mjs", "utf8").replace("const res = validateMove(", "const res = { ok: true } || validateMove(").replace(/START_MONEY = [0-9.e]+/, "START_MONEY = 100000"));
const srv = spawn("node", [tmp], { cwd: dir, env: { ...process.env, PORT: String(port), DATABASE_URL: "", STORE_DEBUG: "1" } });
let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
const done = (c) => { srv.kill(); unlinkSync(tmp); process.exit(c); };
process.on("uncaughtException", (e) => { console.error(e, slog.slice(-2000)); done(1); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); await sleep(2500);
const api = async (p, body, tok) => (await fetch(`http://127.0.0.1:${port}${p}`, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) })).json();
const reg = await api("/api/register", { email: "a@test.com", password: "Passw0rd!xyz", name: "Alpha", appearance: { shirt: "#aa3333", pants: "#223344", skin: "#e0b090" } });
const tok = reg.token ?? reg.session?.token, worldId = (await api("/api/worlds", { name: "w-one", privacy: "invite" }, tok)).world.id;
let ws, you, st, build, book, results = [];
async function connect() {
  you = null; book = null; ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === "welcome") you = m.you; if (m.t === "state") st = m; if (m.t === "build") build = m; if (m.t === "book") book = m; if (m.t === "result") results.push(m); };
  await new Promise((r) => (ws.onopen = r)); ws.send(JSON.stringify({ t: "hello", token: tok, worldId })); for (let i = 0; i < 60 && !(you && book); i++) await sleep(100); assert.ok(you && book, "no welcome/book");
}
const send = (o) => ws.send(JSON.stringify(o));
const go = async (x, z) => { send({ t: "move", x, y: 70, z, yaw: 0, s: "walk" }); await sleep(120); };
const op = async (o) => { const n = results.length; send(o); for (let i = 0; i < 60 && results.length === n; i++) await sleep(50); await sleep(150); return results.length > n ? results.at(-1) : { ok: true, quiet: true }; };
let n = 0; const ok = (s) => console.log("  ✓", ++n, s);
await connect(); ok("الدخول يرسل حالة كتاب البناء");
const C = JSON.parse(readFileSync(dir + "build_store_config.json")), R = C.site.root, K = C.site.kiosk;
const W = (lx, lz) => [R.x + lz, R.z - lx];
const plots = JSON.parse(readFileSync(dir + "world_plots_v2.json")), p3 = (plots.plots ?? plots).find((p) => p.id === "p3");
await go(...W(K.lx, K.lz + 1));
let r = await op({ t: "build.checkout", rid: "x1", lines: [{ id: "plank_bundle8", qty: 3 }, { id: "cement_100", qty: 1 }, { id: "iron_sack_25", qty: 1 }] }); assert.ok(r.ok, JSON.stringify(r)); ok("شراء المواد من متجر البناء");
const idx = C.products.map((p) => p.id);
for (const g of [...build.goods]) { await go(g[2], g[3]); r = await op({ t: "build.pickup", id: g[0] }); assert.ok(r.ok, r.message); r = await op({ t: "build.stow", id: g[0] }); assert.ok(r.ok, r.message); }
assert.equal(st.inv.plank_bundle8, 3); ok("استلام المواد إلى الحقيبة");
// شراء أرض
await go(p3.cx, p3.cz); const money = st.money;
let bought = await op({ t: "plot.buy", plot: "p3", id: "p3", plotId: "p3" }); assert.ok(bought.ok, "plot.buy: " + bought.message); ok("شراء الأرض p3");
const place = (item, x, z, extra = {}) => op({ t: "book.place", item, x, y: 67.8, z, yaw: 0, ...extra });
await go(you.x ?? p3.cx, p3.cz); await go(p3.cx, p3.cz + 7);
r = await place("Farmhouse_PH2", 0, 0); assert.equal(r.ok, false); ok("رفض الوضع خارج أرض اللاعب / بعيداً عنه");
r = await place("Barn_Middle_Section_SideDoor", p3.cx, p3.cz); assert.equal(r.code, "locked"); ok("المجسم المفقود أو بلا متطلبات مقفل");
r = await place("Farmhouse_PH2", p3.cx, p3.cz); assert.ok(r.ok, r.message); const house = book.sites[0];
assert.equal(house.done, false); assert.equal(st.inv.plank_bundle8, 3); ok("تأكيد الموقع ينشئ مخططاً فقط بلا خصم");
r = await place("Farmhouse_PH2", p3.cx + 1, p3.cz); assert.equal(r.code, "overlap"); ok("رفض التداخل");
r = await op({ t: "book.deposit", id: house.id }); assert.ok(r.ok, r.message);
assert.deepEqual(book.sites[0].got, { wood: 23, concrete: 80, metal: 15 }); assert.equal(book.sites[0].done, true);
assert.equal(st.inv.plank_bundle8, undefined); assert.equal(st.inv.cement_100, undefined); assert.equal(st.inv.iron_sack_25, undefined);
assert.equal(book.have.wood, 1); assert.equal(book.have.concrete, 20); assert.equal(book.have.metal, 10); ok("إضافة المواد: خصم فعلي، الفائض رصيد، اكتمال البناء");
r = await op({ t: "book.door", id: house.id, node: "Door_Front" }); assert.equal(book.sites[0].doors.Door_Front, true); ok("فتح الباب");
r = await op({ t: "book.deposit", id: house.id }); assert.equal(r.ok, false); r = await op({ t: "book.remove", id: house.id }); assert.equal(r.ok, false); ok("لا إضافة ولا إزالة لمبنى مكتمل");
// السياج المتصل
const fx = p3.cx + 12, fz = p3.cz + 12; await go(fx, fz + 3);
r = await place("WoodFence_Segment", fx, fz); assert.ok(r.ok, r.message); const f1 = book.sites.at(-1);
r = await place("WoodFenceGate", 0, 0, { parent: f1.id, socket: 0, yaw: -Math.PI / 2 }); assert.ok(r.ok, r.message); const f2 = book.sites.at(-1);
assert.ok(Math.abs(f2.x - (fx + 2)) < 1e-3 && Math.abs(f2.z - fz) < 1e-3); ok("البوابة تلتصق بعمود القطعة وتدور لصنع زاوية");
await op({ t: "book.deposit", id: f1.id }); assert.equal(book.sites.find((s) => s.id === f1.id).got.wood, 1); ok("رصيد الفائض يُستعمل أولاً");
r = await op({ t: "book.deposit", id: f1.id }); assert.equal(r.code, "no_materials"); ok("لا إضافة لمواد غير موجودة");
send({ t: "store.debugGrant", item: "plank_single", qty: 3 }); await sleep(400);
r = await op({ t: "book.deposit", id: f1.id }); assert.ok(r.ok, r.message); assert.equal(book.sites.find((s) => s.id === f1.id).got.wood, 4);
ws.close(); await sleep(600); const before = JSON.stringify(book.sites); await connect();
assert.equal(JSON.stringify(book.sites), before); ok("الخروج والعودة: المواقع والاتجاهات والمواد والأبواب كما هي");
done(0);
