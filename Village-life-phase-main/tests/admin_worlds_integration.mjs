// حساب المدير يرى كل العوالم ويدخلها، وغيره لا يرى العوالم الخاصة ولا يدخلها
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
const dir = new URL("..", import.meta.url).pathname, port = 21000 + Math.floor(Math.random() * 500), base = `http://127.0.0.1:${port}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn("node", ["server.mjs"], { cwd: dir, env: { ...process.env, PORT: port, DATABASE_URL: "", ADMIN_EMAIL: "boss@worlds.test" }, stdio: "ignore" });
const api = async (method, path, body, token) => (await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: body ? JSON.stringify(body) : undefined })).json();
const register = async (email, name) => (await api("POST", "/api/register", { email, password: "password123", name })).token;
const enter = async (token, worldId) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  const first = new Promise((r) => (ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.t === "welcome" || m.t === "error") r(m); }));
  ws.send(JSON.stringify({ t: "hello", token, worldId }));
  const m = await Promise.race([first, sleep(4000).then(() => ({ t: "timeout" }))]); ws.close(); return m;
};
let code = 0;
try {
  for (let i = 0; i < 150; i++) { try { await fetch(base + "/health"); break; } catch { await sleep(100); } }
  const owner = await register("owner@worlds.test", "owner_1"), other = await register("other@worlds.test", "other_1"), boss = await register("boss@worlds.test", "boss_1");
  const id = (await api("POST", "/api/worlds", { name: "private world", privacy: "invite" }, owner)).world.id;
  const list = async (t) => (await api("GET", "/api/worlds", null, t)).worlds;
  const seen = (await list(boss)).find((w) => w.id === id);
  assert.ok(seen, "المدير لا يرى العالم الخاص"); assert.ok(!seen.inviteCode, "ظهر رمز الدعوة للمدير");
  assert.ok(!(await list(other)).some((w) => w.id === id), "لاعب عادي يرى عالماً خاصاً");
  assert.equal((await enter(boss, id)).t, "welcome", "المدير لا يستطيع الدخول");
  assert.equal((await enter(other, id)).code, "not_member");
  assert.ok(!JSON.stringify(await api("GET", `/api/worlds/${id}/members`, null, owner)).includes("boss_1"), "أُضيف المدير عضواً");
  console.log("  ✓ المدير يرى كل العوالم ويدخلها دون أن يُضاف عضواً، وغيره لا يرى العوالم الخاصة");
} catch (e) { code = 1; console.log("  ✗ " + e.message.split("\n")[0]); }
srv.kill("SIGKILL"); process.exit(code);
