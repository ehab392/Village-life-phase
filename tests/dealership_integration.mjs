// تكامل حقيقي: خادم فعلي + لاعبان. مشي إلى المعرض، الموظف، الشراء (والتكرار والرصيد)، الاستلام، القيادة، النزول، رؤية الآخر، إعادة الدخول.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import * as DL from "../dealership_system.mjs";
const cfg = DL.loadDealerConfig(new URL("../dealership_config.json", import.meta.url).pathname, new URL("../dealership_layout.json", import.meta.url).pathname), D = cfg.derived;
const port = 18700 + Math.floor(Math.random() * 300);
const srv = spawn("node", ["server.mjs"], { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, PORT: String(port), DATABASE_URL: "" } });
let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
await new Promise((r) => setTimeout(r, 3500));
const base = `http://127.0.0.1:${port}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (p, body, tok) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const ap = { shirt: "#aa3333", pants: "#223344", skin: "#e0b090" };
let pass = 0; const ck = (n, c, d = "") => { if (!c) { console.log("FAIL", n, d); console.log(slog.slice(-800)); srv.kill(); process.exit(1); } pass++; console.log("PASS", n); };
const reg = await api("/api/register", { email: "a@test.com", password: "Passw0rd!xyz", name: "Tester", appearance: ap }); const tokA = reg.j.token ?? reg.j.session?.token;
const wr = await api("/api/worlds", { name: "world-one", privacy: "invite" }, tokA); const worldId = wr.j.world.id;
const r2 = await api("/api/register", { email: "b@test.com", password: "Passw0rd!xyz", name: "Other", appearance: ap }); const tokB = r2.j.token ?? r2.j.session?.token;
const code = wr.j.world.inviteCode ?? wr.j.world.code ?? wr.j.code; await api("/api/worlds/join", { code }, tokB);
class C {
  constructor(tok) { this.tok = tok; this.msgs = []; this.res = []; this.corr = 0; this.veh = null; this.net = []; this.snaps = []; }
  async connect() {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m);
      if (m.t === "welcome") { this.you = m.you; this.money = m.you.money; } if (m.t === "state") this.money = m.money; if (m.t === "result") this.res.push(m);
      if (m.t === "correct") { this.corr++; this.you.x = m.x; this.you.y = m.y; this.you.z = m.z; this.last = m; }
      if (m.t === "veh") this.veh = m; if (m.t === "vehnet") this.net = m.list; if (m.t === "vsnap") this.snaps.push(m); if (m.t === "vehres") this.vres = m; };
    await new Promise((r) => (this.ws.onopen = r)); this.ws.send(JSON.stringify({ t: "hello", token: this.tok, worldId }));
    for (let i = 0; i < 60 && !this.you; i++) await sleep(100); assert.ok(this.you, "no welcome"); await sleep(500);
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  async walk(tx, tz) { let { x, y, z } = this.you; const c0 = this.corr;
    for (let i = 0; i < 600; i++) { const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz); if (d < 0.5) break; const st = Math.min(d, 1.1); x += dx / d * st; z += dz / d * st; this.send({ t: "move", x, y, z, yaw: Math.atan2(dx, dz), s: "walk" }); await sleep(110); if (this.corr > c0 + 4) throw new Error("blocked at " + x.toFixed(1) + "," + z.toFixed(1) + " y=" + y + " " + JSON.stringify(this.msgs.filter((m) => m.t === "correct").slice(0, 2))); }
    this.you.x = x; this.you.z = z; await sleep(150); }
  async op(o) { const n = this.res.length; this.send(o); for (let i = 0; i < 40 && this.res.length === n; i++) await sleep(50); await sleep(120); return this.res.at(-1); }
}
const a = new C(tokA); await a.connect(); const b = new C(tokB); await b.connect();
ck("الكتالوج وصل مع الدخول (أربع مركبات)", a.veh?.cat?.length === 4);
const money0 = a.money;
// قبل الوصول: لا حديث
ck("الحديث مع الموظف مرفوض من بعيد", (await a.op({ t: "veh.talk" })).ok === false);
ck("الشراء مرفوض قبل دخول الصالة", (await a.op({ t: "veh.buy", type: "suv", rid: "early-0001" })).code === "not_in_showroom");
// المشي: أولاً إلى الشارع الرئيسي ثم غرباً إلى الموقف ثم الباب ثم الموظف
const hub = (lx, lz) => { const w = DL.worldOf(cfg, lx, lz); return [w.x, w.z]; };
const goDealer = async (c) => { for (const [x, z] of [[132, 34], [134, 44], [136, 48], [146, 90], [140, 91.5], [110, 91.5]]) await c.walk(x, z); for (const [lx, lz] of [[-2.3, 24], [-2.3, 15.5], [-0.9, 12.5], [-0.9, 1.0], [-6.9, 1.0], [-6.9, -4], [-6, -5.9]]) await c.walk(...hub(lx, lz)); };
await goDealer(a);
ck("وصل إلى الموظف دون طرد", Math.hypot(a.you.x - D.clerk.x, a.you.z - D.clerk.z) < 1.5, JSON.stringify(a.you));
const t1 = await a.op({ t: "veh.talk" }); await sleep(200);
ck("الضغط على الموظف ينقل اللاعب إلى صالة العرض", a.last?.reason === "teleport" && Math.hypot(a.you.x - D.garage.x, a.you.z - D.garage.z) < 0.1 && a.veh.garage === true);
ck("الشراء بمعرّف غير صالح مرفوض", (await a.op({ t: "veh.buy", type: "tank", rid: "bad-000001" })).ok === false);
const price = cfg._byId.get("farm_buggy").price;
const rb = await a.op({ t: "veh.buy", type: "farm_buggy", rid: "buy-pickup-1" });
ck("الشراء ينجح", rb.ok === true, JSON.stringify(rb)); await sleep(150);
ck("المال خُصم من الخادم", a.money === money0 - price, a.money + " vs " + (money0 - price));
const mine = a.net.find((v) => v.owner === a.you.id); ck("المركبة ظهرت في موقف المعرض", mine && mine.st === "lot" && mine.slot === 0);
const n0 = a.res.length; a.send({ t: "veh.buy", type: "farm_buggy", rid: "buy-pickup-1" }); a.send({ t: "veh.buy", type: "farm_buggy", rid: "buy-pickup-1" }); await sleep(600);
ck("نقر متكرر لا يشتري ولا يخصم مرة ثانية", a.money === money0 - price && a.net.filter((v) => v.owner === a.you.id).length === 1);
ck("شراء النوع نفسه برقم مختلف مرفوض", (await a.op({ t: "veh.buy", type: "farm_buggy", rid: "buy-pickup-2" })).code === "already_owned");
ck("اللاعب الآخر يرى المركبة في الموقف", b.net.some((v) => v.id === mine.id && v.st === "lot"));
ck("اللاعب الآخر لا يستلمها", (await b.op({ t: "veh.claim", vid: mine.id })).code === "not_owner");
const bal = a.money; const big = await a.op({ t: "veh.buy", type: "cargo_truck", rid: "buy-truck-1" });
ck("رصيد غير كافٍ: رسالة ولا خصم", bal < 15500 ? (big.code === "no_money" && a.money === bal) : true);
const cl = await a.op({ t: "veh.claim", vid: mine.id }); await sleep(200);
ck("الاستلام ينقل المركبة إلى منطقة الاستلام وصاحبها بجانبها", cl.ok && a.net.find((v) => v.id === mine.id).st === "out" && Math.hypot(a.you.x - D.bays.C.player.x, a.you.z - D.bays.C.player.z) < 0.1);
const rec = a.net.find((v) => v.id === mine.id); ck("لم تظهر فوق اللاعب ولا داخل المبنى", Math.hypot(rec.x - a.you.x, rec.z - a.you.z) > 1.5 && !D.colliders.some((c) => Math.abs(rec.x - c.x) < c.hw && Math.abs(rec.z - c.z) < c.hd));
ck("اللاعب الآخر يرى المركبة في منطقة الاستلام", b.net.find((v) => v.id === mine.id)?.st === "out");
ck("الآخر لا يركبها", (await b.op({ t: "veh.enter", vid: mine.id })).ok === false);
const en = await a.op({ t: "veh.enter", vid: mine.id }); await sleep(200);
ck("الدخول إلى المركبة", en.ok && a.vres.op === "enter" && a.veh.driving === mine.id);
// قيادة: نتحرك بسرعة مركبة (أعلى من المشي) في خط مستقيم خالٍ ونتحقق من تتبّع المركبة وسرعة مقبولة
const spec = cfg._byId.get("farm_buggy"); let yaw = rec.yaw; let { x, y, z } = a.you; const c0 = a.corr;
for (let i = 0; i < 14; i++) { const v = i < 5 ? 18 : 0; x += Math.sin(yaw) * v * 0.1; z += Math.cos(yaw) * v * 0.1; a.send({ t: "move", x, y, z, yaw, s: "sit" }); await sleep(100); }
await sleep(250); a.you.x = x; a.you.z = z;
ck("القيادة بسرعة 18 م/ث (أعلى من المشي) مقبولة (بلا تصحيحات)", a.corr === c0, "corrections " + (a.corr - c0) + JSON.stringify(a.msgs.filter((m) => m.t === "correct").slice(-3)));
const nowRec = (await (async () => { a.send({ t: "veh.sync" }); await sleep(300); return a.net.find((v) => v.id === mine.id); })());
const exp = DL.centerFromSeat(spec, x, z, yaw);
ck("المركبة تتبع السائق على الخادم", Math.hypot(nowRec.x - exp.x, nowRec.z - exp.z) < 0.1, JSON.stringify([nowRec.x, nowRec.z, exp]));
ck("اللاعب الآخر يستقبل لقطات المركبة المتحركة", b.snaps.length > 5 && b.snaps.at(-1).l[0][0] === mine.id);
const c1 = a.corr; for (let i = 0; i < 6; i++) { x += Math.sin(yaw) * 9; z += Math.cos(yaw) * 9; a.send({ t: "move", x, y, z, yaw, s: "sit" }); await sleep(100); }
ck("قفزة مفرطة (غش) تُرفض أثناء القيادة", a.corr > c1);
x = a.you.x; z = a.you.z;
a.send({ t: "veh.lights", on: true }); await sleep(300); ck("الإضاءة تتزامن للآخر", b.net.find((v) => v.id === mine.id).lights === true);
const ex = await a.op({ t: "veh.exit" }); await sleep(200);
ck("النزول ينقل اللاعب بجانب المركبة ويبقى سائقاً واحداً فقط", ex.ok && a.veh.driving === null && Math.hypot(a.you.x - a.net.find((v) => v.id === mine.id).x, a.you.z - a.net.find((v) => v.id === mine.id).z) < 3);
const posOut = a.net.find((v) => v.id === mine.id);
// إعادة الدخول للعالم: نفس المركبة، بلا تكرار، ونفس المال
a.ws.close(); await sleep(800); const a2 = new C(tokA); await a2.connect(); await sleep(400);
const again = a2.net.filter((v) => v.owner === a2.you.id);
ck("بعد إعادة الدخول: مركبة واحدة بنفس المكان", again.length === 1 && again[0].id === mine.id && Math.hypot(again[0].x - posOut.x, again[0].z - posOut.z) < 0.05, JSON.stringify(again));
ck("بعد إعادة الدخول: المال محفوظ", a2.money === money0 - price, a2.money + "");
ck("المالك يرى حالتها out في الكتالوج", a2.veh.cat.find((c) => c.id === "farm_buggy").st === "out");
// لاعب ب يشتري ويرى مواقف مختلفة
await goDealer(b);
await b.op({ t: "veh.talk" }); const bm = b.money; const rb2 = await b.op({ t: "veh.buy", type: "farm_buggy", rid: "b-buy-1" }); ck("لاعب ثانٍ يشتري مركبته", rb2.ok && b.money === bm - 4500);
const bv = b.net.find((v) => v.owner === b.you.id); ck("موقف مختلف عن موقف الأول (لا تداخل)", bv && !(bv.slot === 0 && bv.st === "lot" && b.net.some((v) => v.slot === 0 && v.st === "lot" && v.id !== bv.id)));
ck("لا أخطاء في سجل الخادم", !/Error|failed/i.test(slog.replace(/Failed to load/g, "")), slog.slice(-500));
console.log(pass + " passed"); srv.kill(); process.exit(0);
