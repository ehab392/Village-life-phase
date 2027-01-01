// (خروج آمن أثناء القيادة) مبني على إعداد fuel_integration —: خادم فعلي + لاعبان. شراء مركبة، قيادتها إلى محطة الوقود، الاستهلاك، المضخات، الخصم، المنع، التزامن، الحفظ.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import * as DL from "../dealership_system.mjs";
import * as FUEL from "../fuel_system.mjs";
const root = new URL("..", import.meta.url).pathname;
const dc = DL.loadDealerConfig(root + "dealership_config.json", root + "dealership_layout.json"), fc = FUEL.loadFuelConfig(root + "fuel_config.json", root + "fuel_layout.json", dc), D = dc.derived, PU = fc.derived.pumps;
const port = 19100 + Math.floor(Math.random() * 300);
const srv = spawn("node", ["server.mjs"], { cwd: root, env: { ...process.env, PORT: String(port), DATABASE_URL: "" } });
let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
await new Promise((r) => setTimeout(r, 3500));
const base = `http://127.0.0.1:${port}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (p, body, tok) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const ap = { shirt: "#aa3333", pants: "#223344", skin: "#e0b090" };
let pass = 0; const ck = (n, c, d = "") => { if (!c) { console.log("FAIL", n, d); console.log(slog.slice(-600)); srv.kill(); process.exit(1); } pass++; console.log("PASS", n); };
const reg = await api("/api/register", { email: "fa@test.com", password: "Passw0rd!xyz", name: "FuelA", appearance: ap }); const tokA = reg.j.token ?? reg.j.session?.token;
const wr = await api("/api/worlds", { name: "world-fuel", privacy: "invite" }, tokA); if (!wr.j?.world) { console.log("worlds:", wr.s, JSON.stringify(wr.j), JSON.stringify(reg.j).slice(0, 200)); process.exit(2); } const worldId = wr.j.world.id, code = wr.j.world.inviteCode ?? wr.j.world.code ?? wr.j.code;
const r2 = await api("/api/register", { email: "fb@test.com", password: "Passw0rd!xyz", name: "FuelB", appearance: ap }); const tokB = r2.j.token ?? r2.j.session?.token; await api("/api/worlds/join", { code }, tokB);
class C {
  constructor(tok) { this.tok = tok; this.res = []; this.corr = 0; this.net = []; this.pumps = []; this.snaps = []; this.msgs = []; }
  async connect() {
    this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m);
      if (m.t === "welcome") { this.you = m.you; this.money = m.you.money; } if (m.t === "state") this.money = m.money; if (m.t === "result") this.res.push(m);
      if (m.t === "correct") { this.corr++; this.you.x = m.x; this.you.y = m.y; this.you.z = m.z; } if (m.t === "veh") { this.veh = m; this.me = m.me; } if (m.t === "vehnet") { this.net = m.list; this.pumps = m.pumps; } if (m.t === "vsnap") this.snaps.push(m); if (m.t === "vehres") { this.vres = m; this.vreses = (this.vreses ??= []).concat(m); } };
    await new Promise((r) => (this.ws.onopen = r)); this.ws.send(JSON.stringify({ t: "hello", token: this.tok, worldId }));
    for (let i = 0; i < 60 && !this.you; i++) await sleep(100); assert.ok(this.you); await sleep(500);
  }
  send(o) { this.ws.send(JSON.stringify(o)); }
  mine() { return this.net.find((v) => v.owner === this.me); }
  async step(x, y, z, yaw, s) { this.send({ t: "move", x, y, z, yaw, s }); await sleep(100); }
  async walk(tx, tz) { let { x, y, z } = this.you; const c0 = this.corr; for (let i = 0; i < 1000; i++) { const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz); if (d < 0.5) break; const st = Math.min(d, 0.8); x += dx / d * st; z += dz / d * st; await this.step(x, y, z, Math.atan2(dx, dz), "walk"); if (this.corr > c0 + 4) throw new Error("blocked walking at " + x.toFixed(1) + "," + z.toFixed(1)); } this.you.x = x; this.you.z = z; await sleep(150); }
  async drive(pts, spd = 1.6) { let { x, y, z } = this.you; const c0 = this.corr; this.dist = 0;
    for (const [tx, tz] of pts) { for (let i = 0; i < 900; i++) { const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz); if (d < 0.4) break; const st = Math.min(d, spd); x += dx / d * st; z += dz / d * st; this.dist += st; this.yaw = Math.atan2(dx, dz); await this.step(x, y, z, this.yaw, "sit"); if (this.corr > c0) throw new Error("drive corrected at " + x.toFixed(1) + "," + z.toFixed(1) + " " + JSON.stringify(this.msgs.filter((m) => m.t === "correct").slice(-1))); } }
    this.you.x = x; this.you.z = z; await sleep(300); }
  async op(o) { const n = this.res.length; this.send(o); for (let i = 0; i < 40 && this.res.length === n; i++) await sleep(50); await sleep(120); return this.res.at(-1); }
  async waitRes(op) { for (let i = 0; i < 40; i++) { const m = (this.vreses ?? []).filter((x) => x.op === op).at(-1); if (m && !m.seen) { m.seen = 1; return m; } await sleep(50); } return null; }
}
const hub = (lx, lz) => { const w = DL.worldOf(dc, lx, lz); return [w.x, w.z]; };
async function toDealerAndBuy(c) {
  for (const [x, z] of [[132, 34], [134, 44], [136, 48], [146, 90], [140, 91.5], [110, 91.5]]) await c.walk(x, z);
  for (const [lx, lz] of [[-2.3, 24], [-2.3, 15.5], [-0.9, 12.5], [-0.9, 1.0], [-6.9, 1.0], [-6.9, -4], [-6, -5.9]]) await c.walk(...hub(lx, lz));
  await c.op({ t: "veh.talk" }); const r = await c.op({ t: "veh.buy", type: "farm_buggy", rid: "buy-" + c.tok.slice(-6) }); assert.ok(r.ok, JSON.stringify(r));
  const v = c.mine(); const cl = await c.op({ t: "veh.claim", vid: v.id }); assert.ok(cl.ok, JSON.stringify(cl)); await sleep(300);
}
const a = new C(tokA), b = new C(tokB); await a.connect(); await b.connect();
await Promise.all([toDealerAndBuy(a), toDealerAndBuy(b)]);
const va = a.mine(), vb = b.mine();
ck("المركبة الجديدة لها خزان وقود (نسبة البداية 25% من 35 لتراً)", a.veh.cat.find((c) => c.id === "farm_buggy").tank === 35 && Math.abs(a.net.find((v) => v.id === va.id).fuel - 8.8) < 0.11, JSON.stringify(a.net.find((v) => v.id === va.id)));
ck("لاعبان بمركبتين وبوقود مستقل", va.id !== vb.id && b.net.find((v) => v.id === vb.id).fuel > 8);
// ركوب: المحرك يعمل ويبدأ الوقود
a.send({ t: "veh.enter", vid: va.id }); b.send({ t: "veh.enter", vid: vb.id }); await sleep(600);
ck("الركوب: المحرك يعمل مع الوقود الموجود", a.vres.op === "enter" && a.vres.eng === 1 && a.vres.fuel > 8, JSON.stringify(a.vres));
// --- الخروج أثناء القيادة ---
const vid = va.id; const moneyBefore = a.money;
a.send({ t: "session.leave" });
let ok = null; for (let i = 0; i < 80 && !ok; i++) { ok = a.msgs.find((m) => m.t === "leave.ok" || m.t === "leave.fail"); await sleep(50); }
ck("الخروج أثناء القيادة يرد leave.ok", ok?.t === "leave.ok", JSON.stringify(ok));
await sleep(300); a.send({ t: "veh.sync" }); await sleep(400);
const after = a.net.find((v) => v.id === vid);
ck("المركبة لم تُترك بحالة سائق/محرك عالقة", after && !after.driver && !after.eng, JSON.stringify(after));
ck("المركبة باقية ومملوكة للاعب بوقودها", after && after.owner === a.me && after.fuel > 0, JSON.stringify(after));
a.ws.close(); await sleep(800);
const a2 = new C(tokA); await a2.connect(); await sleep(600);
const back = a2.net.find((v) => v.id === vid);
ck("بعد العودة: المركبة ما زالت موجودة بوقودها والمال كما هو", back && back.fuel > 0 && a2.money === moneyBefore, JSON.stringify({ back, m: a2.money, moneyBefore }));
ck("بعد العودة: المركبة ما زالت «خارج» ومملوكة لي وبلا سائق (زر الركوب سيظهر)", back && back.st === "out" && back.owner === a2.me && !back.driver, JSON.stringify(back));
ck("لا أخطاء في سجل الخادم", !/Error|TypeError/.test(slog), slog.slice(-300));
a2.ws.close(); b.ws.close(); srv.kill(); console.log(`\n${pass} PASS`); process.exit(0);
