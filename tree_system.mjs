import { randomUUID } from "node:crypto";
// قطع الأشجار: كل التحقق على الخادم، والحالة مشتركة للعالم وتُحفظ
export const TREE_CFG = { hp: [8, 5, 6, 3, 5], logs: [5, 3, 4, 1, 3], cooldownMs: 900, reach: 1.9, regrowMs: Number(process.env.TREE_REGROW_MS) || 30 * 60000 };
async function load(repo, id) {
  if (!repo.q) return structuredClone((repo.treeStore ??= new Map()).get(id) ?? null);
  await repo.q("CREATE TABLE IF NOT EXISTS world_trees (world_id text PRIMARY KEY, data jsonb NOT NULL)");
  return (await repo.q("SELECT data FROM world_trees WHERE world_id=$1", [id])).rows[0]?.data ?? null;
}
const save = (repo, room) => (room.treeSave = (room.treeSave ?? Promise.resolve()).then(() => repo.q
  ? repo.q("INSERT INTO world_trees VALUES($1,$2) ON CONFLICT (world_id) DO UPDATE SET data=$2", [String(room.world.id), JSON.stringify(room.trees)])
  : repo.treeStore.set(room.world.id, structuredClone(room.trees))).catch((e) => console.error("tree save failed", e)));
export async function ensureTrees(repo, room) {
  room.treeLoad ??= load(repo, room.world.repoId ?? String(room.world.id)).then((d) => (room.trees = d ?? { hp: {}, cut: {}, logs: [] }));
  await room.treeLoad;
}
export const treeMsg = (room, fell) => JSON.stringify({ t: "trees", cut: room.trees.cut, logs: room.trees.logs, fell, now: Date.now() });
export function regrow(repo, room, blocked) {
  let n = 0;
  for (const [k, c] of Object.entries(room.trees?.cut ?? {})) if (Date.now() >= c.until && !blocked(c.x, c.z)) { delete room.trees.cut[k]; n++; }
  if (n) save(repo, room);
  return n;
}
export async function treeOp(msg, p, room, d) {
  const S = room.trees, fail = (m) => ({ ok: false, message: m });
  if (msg.t === "store.takeLog") {
    const i = S.logs.findIndex((l) => l.id === msg.log), l = S.logs[i];
    if (!l) return fail("الجذع لم يعد موجوداً");
    if (Math.hypot(p.x - l.x, p.z - l.z) > 3) return fail("اقترب من الجذع");
    const held = (p.extra.logs ??= []);
    if (held.length >= 2) return fail("يداك مشغولتان: لا تحمل أكثر من جذعين");
    held.push(l.s ?? 1); S.logs.splice(i, 1);
    d.undo?.(() => { S.logs.push(l); save(d.repo, room); });
    await save(d.repo, room);
    return { ok: true, message: "حملت جذعاً" };
  }
  if (msg.t === "store.dropLogs") {
    const held = p.extra.logs;
    if (!held?.length) return fail("لا تحمل جذوعاً");
    const ids = new Set();
    held.splice(0).forEach((s, n) => { const id = "d:" + randomUUID(); ids.add(id); S.logs.push({ id, x: +(p.x + 0.5 * n - 0.25).toFixed(2), z: +(p.z + 0.6).toFixed(2), yaw: p.yaw || 0, s }); });
    d.undo?.(() => { S.logs = S.logs.filter((l) => !ids.has(l.id)); save(d.repo, room); });
    return { ok: true, message: "أفلتّ الجذوع", after: () => save(d.repo, room) };   // اللاعب يُحفظ أولاً: لا تتضاعف الجذوع
  }
  const t = msg.tree, i = msg.index, a = d.trees[t];
  if (!Number.isInteger(t) || !Number.isInteger(i) || !a || i < 0 || i * 6 >= a.length) return fail("لا توجد شجرة");
  if (p.extra.farm?.hand !== "axe" || !(p.inv.axe > 0)) return fail("أمسك الفأس أولاً");
  const x = a[i * 6], z = a[i * 6 + 2], scale = a[i * 6 + 4], k = t + ":" + i, now = Date.now();
  if (S.cut[k]) return fail("هذه الشجرة مقطوعة");
  const dist = Math.hypot(p.x - x, p.z - z);
  if (dist > d.radius(t) * scale + TREE_CFG.reach) return fail("اقترب من جذع الشجرة");
  if (now - (p.lastChop || 0) < TREE_CFG.cooldownMs) return { ok: true, silent: true };
  p.lastChop = now; p.chopUntil = now + 800;
  const hp = (S.hp[k] ?? TREE_CFG.hp[t]) - 1;
  if (hp > 0) { S.hp[k] = hp; await save(d.repo, room); return { ok: true, fell: { k, t, i, hp }, message: `صحة الشجرة ${hp}/${TREE_CFG.hp[t]}` }; }
  delete S.hp[k];
  const dx = (x - p.x) / (dist || 1), dz = (z - p.z) / (dist || 1);
  S.cut[k] = { t, i, x, z, scale, until: now + TREE_CFG.regrowMs };
  for (let n = 0; n < TREE_CFG.logs[t]; n++) {
    const along = 1.4 + n * 1.25, side = (n % 2 ? 0.45 : -0.45);
    S.logs.push({ s: scale, id: k + ":" + now + ":" + n, x: +(x + dx * along - dz * side).toFixed(2), z: +(z + dz * along + dx * side).toFixed(2), yaw: +(Math.atan2(dx, dz) + side * 0.5).toFixed(2) });
  }
  if (S.logs.length > 600) S.logs.splice(0, S.logs.length - 600);
  await save(d.repo, room);
  return { ok: true, fell: { k, t, i, hp: 0, dx, dz }, message: "سقطت الشجرة" };
}
