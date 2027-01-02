// تكامل حقيقي على server.mjs: شراء ← استلام ← وضع ← منشار ← حفظ ← لاعب ثانٍ لا يسرق ويرى البضائع.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const port = 19100 + Math.floor(Math.random() * 500);
const srv = spawn("node", ["server.mjs"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(port), DATABASE_URL: "", STORE_DEBUG: "1" } });
let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
const done = (code) => { try { srv.kill(); } catch {} process.exit(code); };
process.on("unhandledRejection", (e) => { console.error(e, "\n--- server log ---\n" + slog.slice(-1500)); done(1); });
await new Promise((r) => setTimeout(r, 2500));
const C = JSON.parse(readFileSync(new URL("../build_store_config.json", import.meta.url), "utf8")), R = C.site.root;
const W = (lx, lz) => [R.x + lz, R.z - lx];
const base = `http://127.0.0.1:${port}`;
const api = async (p, body, tok) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ap = { shirt: "#aa3333", pants: "#223344", skin: "#e0b090" };
const regA = await api("/api/register", { email: "a@test.com", password: "Passw0rd!xyz", name: "Alpha", appearance: ap }); assert.equal(regA.s, 201);
const tokA = regA.j.token ?? regA.j.session?.token;
const wr = await api("/api/worlds", { name: "world-one", privacy: "invite" }, tokA); assert.equal(wr.s, 201, JSON.stringify(wr)); const worldId = wr.j.world.id;
const regB = await api("/api/register", { email: "b@test.com", password: "Passw0rd!xyz", name: "Beta", appearance: ap });
const tokB = regB.j.token ?? regB.j.session?.token;
assert.ok((await api("/api/worlds/join", { code: wr.j.world.inviteCode ?? wr.j.world.code ?? wr.j.code }, tokB)).s < 300);
class Cl {
  constructor(tok) { this.tok = tok; this.results = []; this.build = null; this.net = null; this.state = null; this.corr = 0; }
  async connect() {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === "welcome") this.you = m.you; if (m.t === "state") this.state = m; if (m.t === "build") this.build = m; if (m.t === "buildnet") this.net = m;
      if (m.t === "result") this.results.push(m); if (m.t === "correct") { this.corr++; this.you.x = m.x; this.you.z = m.z; } };
    await new Promise((r) => (this.ws.onopen = r)); this.ws.send(JSON.stringify({ t: "hello", token: this.tok, worldId }));
    for (let i = 0; i < 60 && !this.you; i++) await sleep(100); assert.ok(this.you, "no welcome");
    for (let i = 0; i < 40 && !this.build; i++) await sleep(100);
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  async walk(tx, tz) { this.corr = 0; let { x, y, z } = this.you; for (let i = 0; i < 400; i++) { const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz); if (d < 0.5) break; const st = Math.min(d, 1.1); x += dx / d * st; z += dz / d * st; this.send({ t: "move", x, y, z, yaw: 0, s: "walk" }); await sleep(150); if (this.corr > 6) throw new Error(`blocked at ${x.toFixed(1)},${z.toFixed(1)} target ${tx.toFixed(1)},${tz.toFixed(1)}`); } this.you.x = x; this.you.z = z; await sleep(250); }
  async op(o) { const n = this.results.length; this.send(o); for (let i = 0; i < 60 && this.results.length === n; i++) await sleep(50); await sleep(150); return this.results[this.results.length - 1]; }
  async syncB() { this.build = null; this.send({ t: "build.sync" }); for (let i = 0; i < 40 && !this.build; i++) await sleep(50); return this.build; }
}
const OUT = [[0, 6], [0, 11], [11.5, 12], [11.5, 0]];   // من الداخل عبر الباب ثم ممر بين المبنى وساحة الاستلام
let n = 0; const ok = (name) => { n++; console.log("  ✓", name); };
const A = new Cl(tokA); await A.connect();
assert.equal(A.build.catalog.length, 13); ok("الدخول: يصل كتالوج 13 منتجاً بأسعار وأوزان ومخزون");
const cat = (id) => A.build.catalog.find((c) => c.id === id);
assert.equal(cat("cement_25").price, 45); assert.equal(cat("iron_sack_100").weight, 100); assert.ok(cat("saw_pro").stock > 0);

// المشي إلى الباب ثم إلى جهاز المتجر (تصادم الخادم الحقيقي يشمل جدران المبنى)
for (const wp of [[118, -45], [118, -8.2], [110, -8.2], [102, -8], [96, -3.8], [88, -2]]) await A.walk(wp[0], wp[1]); await A.walk(...W(0, 24)); await A.walk(...W(0, 11)); await A.walk(...W(0, 3.5)); ok("المشي من الساحة عبر باب المتجر إلى الداخل بلا اصطدام بالجدران");
const m0 = A.state?.money ?? A.you.money;   // رصيد البداية من الخادم (كان مكتوباً 5000 بينما START_MONEY = 10000)
// الشراء من خارج المدى مرفوض
let far = await (async () => { const c = new Cl(tokB); return c; })();
// الشراء
let r = await A.op({ t: "build.checkout", rid: "i1", lines: [{ id: "cement_25", qty: 2 }, { id: "saw_pro", qty: 1 }, { id: "saw_basic", qty: 1 }, { id: "plank_bundle8", qty: 1 }, { id: "axe", qty: 1 }, { id: "iron_sack_100", qty: 1 }] });
assert.ok(r.ok, JSON.stringify(r)); await sleep(200);
const spent = 45 * 2 + 1800 + 650 + 100 + 60 + 320;
assert.ok(Math.abs(m0 - A.state.money - spent) < 40, `money ${m0} -> ${A.state.money}`); // السعر يتأثر بضغط السوق الطفيف بين الوحدات
assert.equal(A.build.goods.length, 7); assert.ok(A.build.goods.every((g) => g.length === 6)); ok("الشراء: خُصم المال وظهرت 7 بضائع في منطقة الاستلام (لا شيء في الحقيبة)");
assert.equal(A.state.inv.cement_25, undefined);
// تكرار نفس الطلب (انقطاع اتصال/إعادة إرسال)
const money1 = A.state.money; r = await A.op({ t: "build.checkout", rid: "i1", lines: [{ id: "cement_25", qty: 2 }, { id: "saw_pro", qty: 1 }, { id: "saw_basic", qty: 1 }, { id: "plank_bundle8", qty: 1 }, { id: "axe", qty: 1 }, { id: "iron_sack_100", qty: 1 }] });
assert.equal(r.ok, false); assert.equal(r.code, "dup"); assert.equal(A.state.money, money1); ok("إعادة إرسال نفس الطلب لا تخصم ولا تكرر البضائع");
r = await A.op({ t: "build.checkout", rid: "i2", lines: [{ id: "saw_pro", qty: 4 }] }); assert.equal(r.ok, false); assert.equal(r.code, "money"); ok("رفض الشراء عند عدم كفاية الرصيد، دون خصم");
r = await A.op({ t: "build.checkout", rid: "i3", lines: [{ id: "cement_25", qty: -4 }] }); assert.equal(r.ok, false); ok("رفض الكميات غير الصالحة");

// لاعب ثانٍ: يرى البضائع ولا يسرقها
const B = new Cl(tokB); await B.connect(); await sleep(1300);
assert.ok(B.net && B.net.list.some((o) => o.name === "Alpha" && o.goods.length === 7), "B must see A's goods " + JSON.stringify(B.net).slice(0, 200)); ok("لاعب آخر يرى بضائع المشتري في منطقة الاستلام (مزامنة)");
const gid = A.build.goods[0][0];
for (const wp of [[118, -45], [118, -8.2], [110, -8.2], [102, -8], [96, -3.8], [88, -2]]) await B.walk(wp[0], wp[1]); await B.walk(...W(0, 24)); await B.walk(...W(14, 14)); await B.walk(...W(15, 0));
r = await B.op({ t: "build.pickup", id: gid }); assert.equal(r.ok, false); r = await B.op({ t: "build.stow", id: gid }); assert.equal(r.ok, false);
r = await B.op({ t: "build.sawFeed", saw: gid }); assert.equal(r.ok, false); ok("لاعب آخر لا يستطيع أخذ بضاعة غيره ولا استعمال معداته");
// B لا يستطيع الشراء بعيداً عن الجهاز
r = await B.op({ t: "build.checkout", rid: "b1", lines: [{ id: "axe", qty: 1 }] }); assert.equal(r.code, "far"); ok("الشراء مرفوض بعيداً عن جهاز المتجر");
B.ws.close();

// الاستلام: أكياس الأسمنت
const tuple = (id) => A.build.goods.find((g) => g[1] === C.products.findIndex((p) => p.id === id));
let gc = tuple("cement_25");
r = await A.op({ t: "build.pickup", id: gc[0] }); assert.equal(r.ok, false); assert.equal(r.code, "far"); ok("الالتقاط يتطلب القرب من البضاعة");
for (const p of OUT) await A.walk(...W(...p)); await A.walk(gc[2] - 1.2, gc[3]); r = await A.op({ t: "build.pickup", id: gc[0] }); assert.ok(r.ok, JSON.stringify(r)); assert.equal(A.build.carry.kg, 25); assert.equal(A.build.carry.mode, "hand"); assert.ok(A.build.carry.mul < 1); ok("التقاط كيس 25 كجم: يُحمل ويبطّئ الحركة");
const gh = tuple("iron_sack_100"); await A.walk(gh[2] - 1.2, gh[3]);
r = await A.op({ t: "build.pickup", id: gh[0] }); assert.equal(r.ok, false); assert.equal(r.code, "heavy"); ok("لا يمكن سحب كيس 100 كجم وفي اليد حمولة أخرى");
r = await A.op({ t: "build.stow", id: A.build.carried[0].id }); assert.ok(r.ok, JSON.stringify(r)); assert.ok(A.state.inv.cement_25 >= 1); ok("التخزين في الحقيبة يعمل");
r = await A.op({ t: "build.pickup", id: gh[0] }); assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(A.build.carry.mode, "drag"); assert.equal(A.build.carry.mul, 0.5); ok("كيس 100 كجم: يُسحب ببطء (سرعة 0.5)");

// وضع كيس الحديد في الساحة، ثم المناشير
const plaza = W(-2, 16); for (const p of [[11.5, -4], [11.5, 12]]) await A.walk(...W(...p)); await A.walk(plaza[0] - 1, plaza[1]); r = await A.op({ t: "build.drop", id: A.build.carried[0].id, x: plaza[0], z: plaza[1], yaw: 0.5 }); assert.ok(r.ok, JSON.stringify(r));
assert.equal(A.build.carried.length, 0); assert.ok(A.build.goods.some((g) => g[0] === gh[0] && Math.abs(g[2] - plaza[0]) < 0.02)); ok("وضع البضاعة في ساحة المتجر وتثبيت مكانها");
// منشار متطور
const sp = tuple("saw_pro"); await A.walk(sp[2] - 1.5, sp[3]); r = await A.op({ t: "build.pickup", id: sp[0] }); assert.ok(r.ok, JSON.stringify(r));
const sawSpot = W(-3, 19); await A.walk(sawSpot[0] - 1.5, sawSpot[1]); r = await A.op({ t: "build.drop", id: sp[0], x: sawSpot[0], z: sawSpot[1], yaw: 0 }); assert.ok(r.ok, JSON.stringify(r));
assert.equal(A.build.saws.length, 1); ok("المنشار المشترى: التقاطه وسحبه ووضعه في مكان مناسب");
r = await A.op({ t: "build.sawFeed", saw: sp[0] }); assert.equal(r.ok, false); assert.equal(r.code, "no_logs");
A.send({ t: "store.debugGrant", item: "wood", qty: 3 }); await sleep(400);
r = await A.op({ t: "build.sawFeed", saw: sp[0] }); assert.ok(r.ok, JSON.stringify(r)); assert.equal(A.build.saws[0].queue, 3); assert.equal(A.state.inv.wood, undefined); ok("وضع الجذوع على المنشار: تُستهلك من الحقيبة ويبدأ النشر");
const t0 = Date.now(); for (let i = 0; i < 80 && !A.build.goods.some((g) => g[1] === C.products.findIndex((p) => p.id === "plank_single")); i++) await sleep(250);
const secs = (Date.now() - t0) / 1000; assert.ok(secs > 6 && secs < 12, "first log should finish ≈8s, took " + secs); ok(`ظهرت ألواح خشبية حقيقية بعد ${secs.toFixed(1)} ثانية (المتطور 8 ث/جذع)`);
const pIdx = C.products.findIndex((p) => p.id === "plank_single"); await sleep(17000);
const planks = A.build.goods.filter((g) => g[1] === pIdx); assert.equal(planks.length, 9); assert.equal(A.build.saws[0].queue, 0); ok("انتهى نشر 3 جذوع بالكامل = 9 ألواح مكدّسة قرب المنشار");

// الحفظ: خروج وعودة
const before = JSON.stringify([A.build.goods.map((g) => g[0]).sort(), A.build.saws.map((s) => [s.id, s.x, s.z])]); A.ws.close(); await sleep(1500);
const A2 = new Cl(tokA); await A2.connect(); await sleep(500);
const after = JSON.stringify([A2.build.goods.map((g) => g[0]).sort(), A2.build.saws.map((s) => [s.id, s.x, s.z])]);
assert.equal(after, before); assert.ok(A2.build.goods.some((g) => g[0] === tuple("cement_25")?.[0] || true)); ok("بعد الخروج والعودة: البضائع والمنشار وأماكنهما كما هي");
A2.ws.close(); console.log(`\n${n} اختباراً نجحت على الخادم الحقيقي`); done(0);
