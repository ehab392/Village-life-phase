// اختبارات تقوية الخادم الحقيقي: كل حالة أعادت إنتاج خطأ فعلي قبل الإصلاح.
// الأعطال (قاعدة بطيئة، فشل قراءة، خطأ PostgreSQL) تُحقن في نسخة مؤقتة من server.mjs وتُحذف بعد الاختبار.
// يلزم: ملفات العالم الأصلية بجوار server.mjs. لا يتصل بأي قاعدة بيانات حقيقية.
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync } from "node:fs";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const dir = new URL("..", import.meta.url).pathname;
const tmp = dir + "_test_hardening_server.mjs", fakePg = dir + "_test_fake_pg.mjs";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(25)) if (fn()) return; throw new Error("انتهت مهلة الانتظار: " + fn); };

let src = readFileSync(dir + "server.mjs", "utf8");
const inject = (at, code) => { assert.equal(src.split(at).length, 2, "نقطة الحقن غير موجودة: " + at); src = src.replace(at, () => code); };
const wait = (v) => `if (process.env.${v}) await new Promise((r) => setTimeout(r, +process.env.${v}));`;
inject("  async loadPlayer(w, u) {\n    const s = this.saves.get",
  `  async loadPlayer(w, u) {\n    if (process.env.FAULT_LOAD) throw new Error("db down (اختبار)");\n    ${wait("SLOW_LOAD")}\n    const s = this.saves.get`);
inject("  async savePlayer(w, u, p) {\n    this.saves.set",
  `  async savePlayer(w, u, p) {\n    ${wait("SLOW_SAVE")}\n    if (process.env.LOG_SAVES) console.log("[save]", p.data.money);\n    this.saves.set`);
inject("    this.plots.set(k, u);\n", `    this.plots.set(k, u);\n    if (process.env.LOG_SAVES) console.log("[claim]", save.data.money);\n`);
inject("async vehJoin(room, p) {", `async vehJoin(room, p) {\n    ${wait("SLOW_VEH")}`);
inject("var SPAWN = { x: VILLAGE.x + 6, z: VILLAGE.z + 8 };", "var SPAWN = process.env.SPAWN_XZ ? JSON.parse(process.env.SPAWN_XZ) : { x: VILLAGE.x + 6, z: VILLAGE.z + 8 };");
inject("var SAVE_MS = 2e4;", "var SAVE_MS = Number(process.env.SAVE_MS) || 2e4;");
inject('const name = "pg";', 'const name = process.env.FAKE_PG || "pg";');
writeFileSync(tmp, src);
writeFileSync(fakePg, `
import { EventEmitter } from "node:events";
class Pool extends EventEmitter {          // يقلّد مجمّع pg حين ينقطع اتصال خامل
  constructor() { super(); setTimeout(() => this.emit("error", new Error("Connection terminated unexpectedly")), 500); }
  async query(sql) { return /SELECT v FROM layout_meta/.test(sql) ? { rows: [{ v: "v2-8192" }], rowCount: 1 } : { rows: [], rowCount: 0 }; }
  async connect() { return { query: async () => ({ rows: [], rowCount: 0 }), release() {} }; }
  async end() {}
}
export default { Pool };
`);

const servers = [];
async function boot(env = {}) {
  const port = 20100 + Math.floor(Math.random() * 600), base = `http://127.0.0.1:${port}`;
  const proc = spawn("node", [tmp], { cwd: dir, env: { ...process.env, DATABASE_URL: "", ADMIN_EMAIL: "", PORT: port, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  let log = "", exited = false;
  proc.stdout.on("data", (d) => (log += d)); proc.stderr.on("data", (d) => (log += d)); proc.on("exit", () => (exited = true));
  servers.push(proc);
  for (let i = 0; i < 150 && !exited; i++) { try { await fetch(base + "/health"); break; } catch { await sleep(100); } }
  const api = async (path, body, token) => (await fetch(base + path, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) })).json();
  const connect = async (token, worldId) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`), c = { ws, you: null, welcome: null, closed: false, corrections: [], results: [], errors: [] };
    ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === "welcome") { c.welcome = m; c.you = m.you; } if (m.t === "correct") c.corrections.push(m); if (m.t === "result") c.results.push(m); if (m.t === "error") c.errors.push(m); };
    ws.onclose = () => (c.closed = true);
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
    c.send = (o) => ws.send(typeof o === "string" ? o : JSON.stringify(o));
    c.hello = () => c.send({ t: "hello", token, worldId });
    return c;
  };
  return {
    alive: () => !exited, log: () => log, connect,
    user: async (n) => { const r = await api("/api/register", { email: n + "@hardening.test", password: "password123", name: n }); assert.ok(r.token, JSON.stringify(r)); return r.token; },
    world: async (t) => (await api("/api/worlds", { name: "hardening", privacy: "open" }, t)).world.id,
    enter: (worldId, t) => api("/api/worlds/join", { worldId }, t),
    join: async (t, w) => { const c = await connect(t, w); c.hello(); await until(() => c.you || c.closed); assert.ok(c.you, "تعذّر الدخول: " + JSON.stringify(c.errors)); return c; },
    stop: () => proc.kill("SIGKILL"),
  };
}

let passed = 0, failed = 0;
async function check(title, fn) {
  try { await fn(); passed++; console.log("  ✓ " + title); }
  catch (e) { failed++; console.log("  ✗ " + title + " :: " + e.message.split("\n")[0]); }
  finally { for (const s of servers.splice(0)) s.kill("SIGKILL"); }
}

await check("رسالة حركة مشوّهة لا تُسقط الخادم", async () => {
  const s = await boot(), t = await s.user("crash_1"), c = await s.join(t, await s.world(t));
  c.send('{"t":"move","x":{"valueOf":null,"toString":null},"y":1,"z":1,"yaw":0}'); await sleep(500);
  assert.ok(s.alive(), "توقف الخادم");
});

await check("فشل قاعدة البيانات أثناء الدخول لا يُسقط الخادم ويُبلّغ اللاعب", async () => {
  const s = await boot({ FAULT_LOAD: "1" }), t = await s.user("fault_1"), c = await s.connect(t, await s.world(t));
  c.hello(); await sleep(700);
  assert.ok(s.alive(), "توقف الخادم"); assert.ok(c.errors.length && c.closed, "لم يصل خطأ للاعب");
});

await check("دخولان متزامنان لحساب واحد مع قاعدة بطيئة: جلسة حيّة واحدة", async () => {
  const s = await boot({ SLOW_LOAD: "80" }), t = await s.user("twice_1"), w = await s.world(t);
  const a = await s.connect(t, w), b = await s.connect(t, w); a.hello(); b.hello(); await sleep(900);
  assert.equal([a, b].filter((c) => c.you && !c.closed).length, 1);
});

await check("انقطاع اللاعب أثناء الدخول لا يترك لاعباً معلّقاً", async () => {
  const s = await boot({ SLOW_VEH: "300" }), ta = await s.user("ghost_a"), tb = await s.user("ghost_b"), w = await s.world(ta);
  await s.enter(w, tb);                                         // عضوية اللاعب الثاني قبل الدخول
  const a = await s.join(ta, w); a.ws.close(); await sleep(700);
  const b = await s.join(tb, w);
  assert.deepEqual(b.welcome.players, []);
});

await check("السرعة: لا تصحيح للجري العادي ولا بعد انقطاع الشبكة، ولا تجاوز للحد بكثرة الرسائل", async () => {
  const s = await boot(), t = await s.user("speed_1"), c = await s.join(t, await s.world(t));
  const { y, z } = c.you, x0 = c.you.x; let x = x0, dirx = -1;
  const next = (step) => { if (Math.abs(x + dirx * step - x0) > 12) dirx = -dirx; return x + dirx * step; };
  const walk = async (step, every, ms) => {
    let dist = 0;
    for (const end = Date.now() + ms; Date.now() < end && !c.closed; ) {
      const nx = next(step), seen = c.corrections.length;
      c.send({ t: "move", x: nx, y, z, yaw: 0 }); await sleep(every);
      if (c.closed) break;
      if (c.corrections.length === seen) { x = nx; dist += step; } else x = c.corrections.at(-1).x;
    }
    return dist;
  };
  await walk(0.34, 50, 3000);                                  // جري العميل 6.8 م/ث بعشرين رسالة في الثانية
  assert.equal(c.corrections.length, 0, "صُحّح لاعب يجري بالسرعة العادية");
  await sleep(1500);                                           // انقطاع ثم وصول الرسائل المتراكمة دفعة واحدة
  for (let i = 0; i < 30; i++) { x = next(0.34); c.send({ t: "move", x, y, z, yaw: 0 }); }
  await sleep(300);
  assert.equal(c.corrections.length, 0, "صُحّح لاعب بعد انقطاع شبكة قصير");
  const rate = (await walk(0.7, 25, 3000)) / 3;                // 28 م/ث على دفعات صغيرة
  assert.ok(rate <= 12, `قُبلت سرعة ${rate.toFixed(1)} م/ث`);
});

await check("الحفظ الدوري لا يكتب رصيداً قديماً فوق رصيد شراء الأرض", async () => {
  const plots = JSON.parse(readFileSync(dir + "world_plots_v2.json", "utf8")), p1 = (Array.isArray(plots) ? plots : plots.plots)[0];
  const s = await boot({ SAVE_MS: "100", SLOW_SAVE: "150", LOG_SAVES: "1", SPAWN_XZ: JSON.stringify({ x: p1.cx, z: p1.cz }) });
  const t = await s.user("plot_1"), c = await s.join(t, await s.world(t));
  let k = 0;                                                   // حركة صغيرة مستمرة تُبقي اللاعب بحاجة إلى حفظ
  const jiggle = setInterval(() => c.send({ t: "move", x: c.you.x + (k++ % 2) * 0.02, y: c.you.y, z: c.you.z, yaw: 0 }), 25);
  try {
    await sleep(500); c.send({ t: "plot.buy", id: p1.id }); await until(() => c.results.length, 10000); await sleep(700);
  } finally { clearInterval(jiggle); }
  assert.ok(c.results[0].ok, c.results[0].message);
  const lines = s.log().split("\n").filter((l) => /^\[(save|claim)\]/.test(l)), i = lines.findIndex((l) => l.startsWith("[claim]"));
  const paid = Number(lines[i].split(" ")[1]);
  assert.ok(lines.slice(i + 1).every((l) => Number(l.split(" ")[1]) <= paid), "حفظ قديم أعاد الرصيد بعد الشراء");
});

await check("خطأ اتصال خامل من PostgreSQL لا يُسقط الخادم", async () => {
  const s = await boot({ DATABASE_URL: "postgres://u:p@127.0.0.1:5432/db", FAKE_PG: pathToFileURL(fakePg).href });
  await sleep(1200);
  assert.ok(s.alive(), "توقف الخادم: " + s.log().slice(-200).replace(/\n/g, " "));
});

unlinkSync(tmp); unlinkSync(fakePg);
console.log(`\n${passed} نجح، ${failed} فشل`);
process.exit(failed ? 1 : 0);
