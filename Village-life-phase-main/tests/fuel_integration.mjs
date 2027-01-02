// تكامل حقيقي: خادم فعلي + لاعبان. شراء مركبة، قيادتها إلى محطة الوقود، الاستهلاك، المضخات، الخصم، المنع، التزامن، الحفظ.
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
ck("محاولة التعبئة بعيداً عن المضخة مرفوضة", (await a.op({ t: "veh.fuel.open", pump: 1 })).ok === false);
// قيادة إلى المحطة (٢٦٩م): الوقود ينخفض
const f0 = a.net.find((v) => v.id === va.id).fuel;
const route = [[84.3, 72.5], [166.3, -183.5], [172, -184], [178, -180]];
const stationA = [[178, -190.0]], stationB = [[178, -182.5]];
await Promise.all([a.drive(route), b.drive(route)]);
a.send({ t: "veh.sync" }); await sleep(400);
const f1 = a.snaps.at(-1).l.find((e) => e[0] === va.id)[6];
ck("القيادة تستهلك وقوداً (حسب المسافة)", f0 - f1 > 0.15 && f0 - f1 < 1.2, `${f0} -> ${f1} over ${a.dist.toFixed(0)}m`);
ck("الاستهلاك قريب من لتر/كم × معامل السرعة", Math.abs((f0 - f1) / (a.dist / 1000) - 1.2 * 1.2) < 0.9, ((f0 - f1) / (a.dist / 1000)).toFixed(2));
// وقوف بجانب المضخة: A عند المضخة 1 (جانب A)، B عند المضخة 2
await Promise.all([a.drive([[178, -180], [178, -189.5]], 1.2), b.drive([[178, -180], [178, -186]], 1.2)]); a.send({ t: "veh.sync" }); b.send({ t: "veh.sync" }); await sleep(900);
const pa = a.net.find((v) => v.id === va.id), pb = b.net.find((v) => v.id === vb.id);
ck("المركبتان بجانب مضختين مختلفتين (حسب نظام المسافة)", FUEL.nearestPump(fc, dc, pa)?.pump.id === 1 && FUEL.nearestPump(fc, dc, pb)?.pump.id === 2, JSON.stringify([pa, pb]));
ck("المحرك يعمل: التعبئة مرفوضة (أطفئ المحرك)", (await a.op({ t: "veh.fuel.open", pump: 1 })).code === "engine_on");
const fBefore = a.snaps.at(-1).l.find((e) => e[0] === va.id)[6]; await sleep(1500); // المحرك يعمل واقفاً: خمول فقط
const off = a.send({ t: "veh.engine", on: false }); const eo = await a.waitRes("engine");
ck("إطفاء المحرك", eo && eo.on === false && eo.eng === 0, JSON.stringify(eo));
await sleep(500); const fOff = a.net.find((v) => v.id === va.id)?.fuel; a.send({ t: "veh.sync" }); await sleep(2500); a.send({ t: "veh.sync" }); await sleep(400);
ck("بعد الإطفاء لا استهلاك (المركبة واقفة)", Math.abs(a.net.find((v) => v.id === va.id).fuel - fOff) < 0.001, `${fOff} vs ${a.net.find((v) => v.id === va.id).fuel}`);
// فتح المضخة 1 (A) و 2 (B) معاً
b.send({ t: "veh.engine", on: false }); await b.waitRes("engine");
a.send({ t: "veh.fuel.open", pump: 1, vid: va.id }); const qa = await a.waitRes("fuelopen"); b.send({ t: "veh.fuel.open", pump: 2, vid: vb.id }); const qb = await b.waitRes("fuelopen");
ck("لاعبان يفتحان مضختين مختلفتين في وقت واحد", qa?.ok && qb?.ok && qa.quote.pump === 1 && qb.quote.pump === 2, JSON.stringify([qa, qb]));
ck("عرض السعر: وقود/سعة/مساحة/سعر اللتر", qa.quote.tank === 35 && qa.quote.price === 2 && Math.abs(qa.quote.space - (35 - qa.quote.fuel)) < 0.11 && qa.quote.money === a.money, JSON.stringify(qa.quote));
await sleep(300);
ck("حالة المضخات متزامنة: ١ و٢ مشغولتان، ٣ متاحة (للاعبين)", [1, 2].every((id) => a.pumps.find((p) => p.id === id).busy && b.pumps.find((p) => p.id === id).busy) && !a.pumps.find((p) => p.id === 3).busy, JSON.stringify(a.pumps));
// لاعب ثالث افتراضي: B يحاول فتح مضخة ١ المشغولة
const bTry = await b.op({ t: "veh.fuel.open", pump: 1 }); ck("استخدام مضخة مشغولة مرفوض", bTry.ok === false && bTry.code === "pump_busy", JSON.stringify(bTry));
// الشراء: A يضغط مرتين بنفس rid
const mA = a.money; a.send({ t: "veh.fuel.buy", pump: 1, rid: "fuel-buy-0001", liters: 10 }); a.send({ t: "veh.fuel.buy", pump: 1, rid: "fuel-buy-0001", liters: 10 }); await sleep(900);
ck("تعبئة 10 لترات: خُصم 20 ديناراً مرة واحدة فقط (نقر مزدوج)", a.money === mA - 20, `${mA} -> ${a.money}`);
const fa = a.net.find((v) => v.id === va.id).fuel; ck("الوقود زاد 10 لترات والمؤشر مباشر", Math.abs(fa - (qa.quote.fuel + 10)) < 0.11, `${qa.quote.fuel} -> ${fa}`);
ck("المضخة ١ تحررت بعد انتهاء العملية", a.pumps.find((p) => p.id === 1).busy === false && b.pumps.find((p) => p.id === 1).busy === false);
// رصيد غير كافٍ: B لديه ~٥٠٠؛ نطلب 'full' ثم نستنفد
const mB0 = b.money; a.money; const rBfull = await b.op({ t: "veh.fuel.buy", pump: 2, rid: "fuel-buy-0002", liters: "full" }); await sleep(300);
const spaceB = qb.quote.space, costB = Math.ceil(spaceB * 2 - 1e-9);
ck("تعبئة كاملة: خصم السعر الصحيح وامتلاء الخزان", rBfull.ok === true && b.money === mB0 - costB && Math.abs(b.net.find((v) => v.id === vb.id).fuel - 35) < 0.11, `${mB0} -> ${b.money}, cost ${costB}, fuel ${b.net.find((v) => v.id === vb.id).fuel}`);
const bOpenFull = await b.op({ t: "veh.fuel.open", pump: 2, vid: vb.id }); ck("الخزان ممتلئ: رسالة ورفض", bOpenFull.ok === false && /ممتلئ/.test(bOpenFull.message), JSON.stringify(bOpenFull));
// رصيد غير كافٍ: نخفّض رصيد B؟ نشتري مجدداً لـ A بمبلغ أكبر من رصيده بعد الاستهلاك: A لديه ~480
a.send({ t: "veh.fuel.open", pump: 1, vid: va.id }); const q2 = await a.waitRes("fuelopen");
const poor = a.money; ck("فتح مجدداً بعد التعبئة الجزئية", q2?.ok === true);
const tooMuch = await a.op({ t: "veh.fuel.buy", pump: 1, rid: "fuel-buy-0003", liters: 999 }); ck("أكبر من المساحة المتاحة مرفوض بلا خصم", tooMuch.ok === false && a.money === poor && tooMuch.code === "too_much", JSON.stringify(tooMuch));
ck("بعد الرفض الجلسة ما زالت مفتوحة (لا خصم)", a.pumps.find((p) => p.id === 1).busy === true);
const noSession = await b.op({ t: "veh.fuel.buy", pump: 1, rid: "fuel-buy-0004", liters: 5 }); ck("لا شراء من جلسة لاعب آخر", noSession.ok === false && noSession.code === "no_session", JSON.stringify(noSession));
// خروج A أثناء استخدام المضخة: تُحرَّر فوراً ويستطيع B استخدامها
a.ws.close(); await sleep(1200);
b.send({ t: "veh.fuel.close" }); await sleep(200);
ck("انقطاع اتصال اللاعب يحرّر المضخة", b.pumps.find((p) => p.id === 1).busy === false, JSON.stringify(b.pumps));
// إعادة دخول A: نفس المركبة، نفس الوقود، بلا تعبئة تلقائية
const fuelA = fa; const a2 = new C(tokA); await a2.connect(); await sleep(400);
const ra = a2.net.find((v) => v.owner === a2.me); ck("إعادة الدخول: نفس المركبة ونفس مكانها", ra && ra.id === va.id && Math.hypot(ra.x - pa.x, ra.z - pa.z) < 1, JSON.stringify(ra));
ck("إعادة الدخول: الوقود محفوظ (لا تعبئة ولا إعادة ضبط)", Math.abs(ra.fuel - fuelA) < 0.11, `${fuelA} vs ${ra.fuel}`);
ck("إعادة الدخول: المحرك مطفأ", ra.eng === 0);
ck("إعادة الدخول: المال محفوظ بعد الخصم", a2.money === a.money, `${a2.money} vs ${a.money}`);
ck("كتالوج المعرض يعرض الوقود للمركبة المملوكة", a2.veh.cat.find((c) => c.id === "farm_buggy").fuel === ra.fuel);
ck("لا أخطاء في سجل الخادم", !/Error|failed/i.test(slog.replace(/Failed to load/g, "")), slog.slice(-500));
console.log(pass + " passed"); srv.kill(); process.exit(0);
