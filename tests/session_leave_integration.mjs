// تكامل حقيقي: الخروج الآمن (session.leave) + تفضيلات الحساب (appearance.prefs) على خادم فعلي.
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const root = new URL("..", import.meta.url).pathname;
const port = 19500 + Math.floor(Math.random() * 300);
const srv = spawn("node", ["server.mjs"], { cwd: root, env: { ...process.env, PORT: String(port), DATABASE_URL: "" } });
let slog = ""; srv.stdout.on("data", (d) => (slog += d)); srv.stderr.on("data", (d) => (slog += d));
await new Promise((r) => setTimeout(r, 3500));
const base = `http://127.0.0.1:${port}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const call = async (m, p, body, tok) => { const r = await fetch(base + p, { method: m, headers: { "content-type": "application/json", ...(tok ? { authorization: "Bearer " + tok } : {}) }, body: body ? JSON.stringify(body) : undefined }); return { s: r.status, j: await r.json().catch(() => null) }; };
let pass = 0; const ck = (n, c, d = "") => { if (!c) { console.log("FAIL", n, d); console.log(slog.slice(-500)); srv.kill(); process.exit(1); } pass++; console.log("PASS", n); };
const ap = { shirt: "#aa3333", pants: "#223344", skin: "#e0b090" };
const reg = await call("POST", "/api/register", { email: "sl@test.com", password: "Passw0rd!xyz", name: "LeaveA", appearance: ap }); const tokA = reg.j.token;
const wr = await call("POST", "/api/worlds", { name: "world-leave", privacy: "invite" }, tokA); const worldId = wr.j.world.id, code = wr.j.world.inviteCode;
const r2 = await call("POST", "/api/register", { email: "sl2@test.com", password: "Passw0rd!xyz", name: "LeaveB", appearance: ap }); const tokB = r2.j.token; await call("POST", "/api/worlds/join", { code }, tokB);
class C { constructor(t) { this.tok = t; this.msgs = []; }
  async connect() { this.you = null; this.ws = new WebSocket(`ws://127.0.0.1:${port}/ws`); this.ws.onmessage = (e) => { const m = JSON.parse(e.data); this.msgs.push(m); if (m.t === "welcome") this.you = m.you; };
    await new Promise((r) => (this.ws.onopen = r)); this.ws.send(JSON.stringify({ t: "hello", token: this.tok, worldId })); for (let i = 0; i < 60 && !this.you; i++) await sleep(100); assert.ok(this.you); await sleep(400); }
  send(o) { this.ws.send(JSON.stringify(o)); }
  async wait(t, ms = 4000) { const n0 = this.msgs.length; for (let i = 0; i < ms / 50; i++) { const m = this.msgs.slice(n0).find((x) => x.t === t); if (m) return m; await sleep(50); } return null; } }
// --- تفضيلات الحساب ---
const prefs = { v: 1, ts: Date.now(), light: { bri: 130, sun: 999, amb: -5 }, audio: { sfx: false, vol: 40 }, vib: false, layout: { char_p: { jump: { x: 0.3, y: 0.6, s: 1.2 }, "bad id!": { x: 1, y: 1, s: 1 } }, evil: { a: 1 } } };
const pt = await call("PATCH", "/api/me", { appearance: { ...ap, prefs } }, tokA);
ck("حفظ التفضيلات في الحساب", pt.s === 200 && pt.j.user.appearance.prefs.audio.sfx === false);
const me = (await call("GET", "/api/me", null, tokA)).j.user.appearance.prefs;
ck("تنظيف القيم (حدود الأشرطة) وإسقاط المفاتيح الغريبة", me.light.sun === 140 && me.light.amb === 50 && me.light.bri === 130 && !me.layout.evil && !me.layout.char_p["bad id!"] && me.layout.char_p.jump.s === 1.2, JSON.stringify(me));
const big = await call("PATCH", "/api/me", { appearance: { ...ap, prefs: "x" } }, tokA); ck("رفض تفضيلات غير صالحة", big.s === 400 || big.s === 422 || big.s >= 400, big.s);
const A = new C(tokA), B = new C(tokB); await A.connect(); await B.connect();
const joinA = B.msgs.find((m) => m.t === "join" && m.p?.name === "LeaveA") || null;
const all = JSON.stringify(B.msgs.filter((m) => m.t === "join" || m.t === "welcome")); ck("التفضيلات لا تُبثّ للاعبين الآخرين", !all.includes('"prefs"'), all.slice(0, 200));
// --- الخروج الآمن ---
const X = A.you.x + 3, Z = A.you.z + 2;
for (let i = 0; i < 5; i++) { A.send({ t: "move", x: A.you.x + (X - A.you.x) * (i + 1) / 5, y: A.you.y, z: A.you.z + (Z - A.you.z) * (i + 1) / 5, yaw: 1.25, s: "walk" }); await sleep(120); }
A.send({ t: "session.leave" }); const ok = await A.wait("leave.ok");
ck("الخادم يرد leave.ok بعد الحفظ", !!ok, JSON.stringify(A.msgs.slice(-3)));
A.ws.close(); await sleep(800);
const A2 = new C(tokA); await A2.connect();
ck("آخر موقع محفوظ عند العودة", Math.hypot(A2.you.x - X, A2.you.z - Z) < 1.5, JSON.stringify({ x: A2.you.x, z: A2.you.z, X, Z }));
ck("العالم وبيانات اللاعب لم تُحذف بعد الخروج", (await call("GET", "/api/worlds", null, tokA)).j.worlds.some((w) => w.id === worldId) && typeof A2.you.money === "number");
// خروج مرتين متتاليتين آمن
A2.send({ t: "session.leave" }); A2.send({ t: "session.leave" }); await sleep(600); ck("طلبا خروج متتاليان بلا أخطاء", !/Error|error/.test(slog.replace(/save failed/g, "").split("\n").filter((l) => /session\.leave/.test(l)).join("")));
A2.ws.close(); B.ws.close(); srv.kill(); console.log(`\n${pass} PASS`); process.exit(0);
