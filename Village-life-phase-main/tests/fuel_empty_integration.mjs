// تكامل حقيقي: خادم فعلي + لاعبان. شراء مركبة، قيادتها إلى محطة الوقود، الاستهلاك، المضخات، الخصم، المنع، التزامن، الحفظ.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import * as DL from "../dealership_system.mjs";
import * as FUEL from "../fuel_system.mjs";
const root = new URL("..", import.meta.url).pathname;
const dc = DL.loadDealerConfig(root + "dealership_config.json", root + "dealership_layout.json"), fc = FUEL.loadFuelConfig(root + "fuel_config.json", root + "fuel_layout.json", dc), D = dc.derived, PU = fc.derived.pumps;
const port = 19500 + Math.floor(Math.random() * 300);
import { writeFileSync } from "node:fs";
const tmpCfg = "/tmp/fuel_config_lowstart.json"; { const c = JSON.parse((await import("node:fs")).readFileSync(root + "fuel_config.json", "utf8")); c.rules.startFraction = 0.004; writeFileSync(tmpCfg, JSON.stringify(c)); }
const srv = spawn("node", ["server.mjs"], { cwd: root, env: { ...process.env, PORT: String(port), DATABASE_URL: "", FUEL_CONFIG: tmpCfg } });
let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
await new Promise((r) => setTimeout(r, 3500));
const base = `http://127.0.0.1:${port}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const api = async (p, body, tok) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: JSON.stringify(body) }); return { s: r.status, j: await r.json().catch(() => null) }; };
const ap = { shirt: "#aa3333", pants: "#223344", skin: "#e0b090" };
let pass = 0; const ck = (n, c, d = "") => { if (!c) { console.log("FAIL", n, d); console.log(slog.slice(-600)); srv.kill(); process.exit(1); } pass++; console.log("PASS", n); };
const reg = await api("/api/register", { email: "ea@test.com", password: "Passw0rd!xyz", name: "EmptyA", appearance: ap }); const tokA = reg.j.token ?? reg.j.session?.token;
const wr = await api("/api/worlds", { name: "world-empty", privacy: "invite" }, tokA); if (!wr.j?.world) { console.log("worlds:", wr.s, JSON.stringify(wr.j), JSON.stringify(reg.j).slice(0, 200)); process.exit(2); } const worldId = wr.j.world.id, code = wr.j.world.inviteCode ?? wr.j.world.code ?? wr.j.code;
const r2 = await api("/api/register", { email: "eb@test.com", password: "Passw0rd!xyz", name: "EmptyB", appearance: ap }); const tokB = r2.j.token ?? r2.j.session?.token; await api("/api/worlds/join", { code }, tokB);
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

const a = new C(tokA); await a.connect();
await toDealerAndBuy(a);
const va = a.mine();
ck("بداية بوقود شبه فارغ (0.1 لتر)", a.net.find((v) => v.id === va.id).fuel <= 0.2, JSON.stringify(a.net.find((v) => v.id === va.id)));
a.send({ t: "veh.enter", vid: va.id }); await sleep(600);
ck("الركوب بوقود قليل: المحرك يعمل", a.vres.eng === 1);
// قيادة حتى النفاد
await a.drive([[84.3, 72.5], [110, -7.5], [130, -70]], 1.2);
const emp = (a.vreses ?? []).find((m) => m.op === "engine" && m.empty);
ck("نفاد الوقود: يتوقف المحرك ويصل المؤشر للصفر", !!emp && emp.on === false && emp.fuel === 0, JSON.stringify(a.vreses.filter((m) => m.op === "engine")));
ck("رسالة واضحة للاعب عند النفاد", a.res.some((r) => r.code === "no_fuel" && /نفد الوقود/.test(r.message)));
a.send({ t: "veh.sync" }); await sleep(400);
const rec0 = a.net.find((v) => v.id === va.id);
ck("المركبة لم تختفِ ولم تتلف وتبقى ملكاً للاعب", rec0 && rec0.owner === a.me && rec0.st === "out" && rec0.fuel === 0 && rec0.eng === 0, JSON.stringify(rec0));
// انزلاق طبيعي (تباطؤ تدريجي) مقبول، والاستمرار بالسرعة نفسها غش يُرفض
const c0 = a.corr; let { x, y, z } = a.you; const yaw = a.yaw ?? 0;
for (let v = 1.2; v > 0.05; v -= 0.2) { x += Math.sin(yaw) * v; z += Math.cos(yaw) * v; await a.step(x, y, z, yaw, "sit"); }
ck("الانزلاق التدريجي بعد النفاد مقبول (بلا تصحيحات)", a.corr === c0, "corrections " + (a.corr - c0));
const c1 = a.corr; for (let i = 0; i < 12; i++) { x += Math.sin(yaw) * 1.6; z += Math.cos(yaw) * 1.6; await a.step(x, y, z, yaw, "sit"); }
ck("متابعة القيادة بسرعة عالية بلا محرك مرفوضة (لا غش)", a.corr > c1, "corrections " + (a.corr - c1));
await sleep(1500); const on = await a.op({ t: "veh.engine", on: true }); ck("لا يمكن تشغيل المحرك بخزان فارغ", on.ok === false && on.code === "no_fuel", JSON.stringify(on));
const ex = await a.op({ t: "veh.exit" }); ck("النزول من المركبة الفارغة يعمل", ex.ok === true, JSON.stringify(ex) + " ws=" + a.ws.readyState + " " + JSON.stringify(a.msgs.filter((m) => m.t === "result" || m.t === "kicked" || m.t === "error").slice(-6).map((m) => m.message || m.t)));
a.ws.close(); await sleep(1000); const a2 = new C(tokA); await a2.connect(); await sleep(400);
const r2b = a2.net.find((v) => v.owner === a2.me); ck("بعد إعادة الدخول: المركبة موجودة بوقود 0 ولم تُعبَّأ تلقائياً", r2b && r2b.fuel === 0 && r2b.id === va.id, JSON.stringify(r2b));
a2.send({ t: "veh.enter", vid: va.id }); await sleep(600); ck("الركوب بخزان فارغ: المحرك مطفأ ولا يمكن القيادة", a2.vres.op === "enter" && a2.vres.eng === 0 && a2.vres.fuel === 0, JSON.stringify(a2.vres));
ck("لا أخطاء في سجل الخادم", !/Error|failed/i.test(slog.replace(/Failed to load/g, "")), slog.slice(-500));
console.log(pass + " passed"); srv.kill(); process.exit(0);
