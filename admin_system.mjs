// لوحة الإدارة + حذف العالم من صاحبه. كل الصلاحيات تُفحص هنا على الخادم.
const off = new Set(); // "u:id" | "w:id"
export function installAdmin(repo, game, auth) {
  const tries = new Map();
  const pg = repo.pool, adminEmail = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  if (!adminEmail) console.warn("تنبيه: ADMIN_EMAIL غير مضبوط، لوحة الإدارة معطّلة");
  const isAdmin = (u) => !!adminEmail && String(u.email).toLowerCase() === adminEmail;
  const seen = new Map(); // آخر نشاط لكل حساب
  let loading;
  const ready = () => loading ||= (async () => {
    if (!pg) return;
    await pg.query("CREATE TABLE IF NOT EXISTS admin_suspended (k text PRIMARY KEY)");
    for (const r of (await pg.query("SELECT k FROM admin_suspended")).rows) off.add(r.k);
    await pg.query("CREATE TABLE IF NOT EXISTS admin_seen (id text PRIMARY KEY, t bigint NOT NULL)");
    for (const r of (await pg.query("SELECT id, t FROM admin_seen")).rows) seen.set(r.id, Number(r.t));
  })().catch((e) => { loading = null; throw e; });
  const block = (name, kind) => {
    const f = repo[name].bind(repo);
    repo[name] = async (...a) => { await ready(); const x = await f(...a); return x && off.has(kind + x.id) ? null : x; };
    return f;
  };
  block("sessionUser", "u:");
  const session = repo.sessionUser;
  repo.sessionUser = async (...a) => {
    const u = await session(...a);
    if (u && Date.now() - (seen.get(u.id) ?? 0) > 60000) { // كتابة واحدة في الدقيقة على الأكثر
      seen.set(u.id, Date.now());
      pg?.query("INSERT INTO admin_seen VALUES ($1,$2) ON CONFLICT (id) DO UPDATE SET t=$2", [u.id, Date.now()]).catch((e) => console.error("admin_seen", e.message));
    }
    return u;
  };
  block("userByEmail", "u:"); block("worldByCode", "w:");
  const rawWorld = block("worldById", "w:");

  async function list() {
    if (pg) return {
      users: (await pg.query('SELECT u.id,u.name,u.email,u.created_at AS "createdAt",(SELECT count(*)::int FROM worlds w WHERE w.owner_id=u.id) AS worlds FROM users u ORDER BY u.created_at')).rows,
      worlds: (await pg.query('SELECT w.id,w.name,w.privacy,w.created_at AS "createdAt",u.name AS owner,(SELECT count(*)::int FROM members m WHERE m.world_id=w.id) AS members FROM worlds w JOIN users u ON u.id=w.owner_id ORDER BY w.created_at')).rows,
    };
    const ws = [...repo.worlds.values()];
    return {
      users: [...repo.users.values()].map((u) => ({ id: u.id, name: u.name, email: u.email, createdAt: u.createdAt, worlds: ws.filter((w) => w.ownerId === u.id).length })),
      worlds: ws.map((w) => ({ id: w.id, name: w.name, privacy: w.privacy, createdAt: w.createdAt, owner: repo.users.get(w.ownerId)?.name,
        members: [...repo.mem.keys()].filter((k) => k.startsWith(w.id + ":")).length })),
    };
  }
  async function setOff(key, value) {
    value ? off.add(key) : off.delete(key);
    if (pg) await pg.query(value ? "INSERT INTO admin_suspended VALUES ($1) ON CONFLICT DO NOTHING" : "DELETE FROM admin_suspended WHERE k=$1", [key]);
  }
  async function evict(worldId, userId) {
    for (const [wid, room] of game.rooms) {
      if (worldId && wid !== worldId) continue;
      for (const id of [...room.players.keys()]) if (!userId || id === userId) game.kick(wid, id, "أوقفت الإدارة أو المالك هذا الدخول");
    }
  }
  async function destroy(id) {
    await setOff("w:" + id, true); // يمنع الدخول أثناء الحذف
    await evict(id);
    for (let i = 0; i < 100 && game.rooms.has(id); i++) await new Promise((r) => setTimeout(r, 50));
    if (game.rooms.has(id)) throw new Error("room still busy; retry");
    if (pg) {
      for (const t of ["world_vehicles", "world_trees"])
        if ((await pg.query("SELECT to_regclass($1) AS t", [t])).rows[0].t) await pg.query(`DELETE FROM ${t} WHERE world_id=$1`, [id]);
      await pg.query("DELETE FROM worlds WHERE id=$1", [id]); // الباقي بالتتالي CASCADE
    } else {
      repo.worlds.delete(id);
      for (const m of [repo.mem, repo.bans, repo.saves, repo.plots]) for (const k of [...m.keys()]) if (k.startsWith(id)) m.delete(k);
    }
    await setOff("w:" + id, false);
  }

  async function stripVehicles(userId) {
    const strip = (reg) => { let n = 0; for (const [k, r] of Object.entries(reg?.v ?? {})) if (r.owner === userId) { delete reg.v[k]; n++; } return n; };
    for (const room of game.rooms.values()) strip(room.veh);
    if (pg) {
      if (!(await pg.query("SELECT to_regclass('world_vehicles') AS t")).rows[0].t) return;
      for (const row of (await pg.query("SELECT world_id, data FROM world_vehicles")).rows) {
        const data = typeof row.data === "string" ? JSON.parse(row.data) : row.data;
        if (strip(data)) await pg.query("UPDATE world_vehicles SET data=$2 WHERE world_id=$1", [row.world_id, JSON.stringify(data)]);
      }
    } else for (const data of repo.vehStore?.values() ?? []) strip(data);
  }
  async function destroyUser(id) {
    await setOff("u:" + id, true);
    await evict(null, id);
    const inRoom = () => [...game.rooms.values()].some((r) => r.players.has(id));
    for (let i = 0; i < 100 && inRoom(); i++) await new Promise((r) => setTimeout(r, 50));
    if (inRoom()) throw new Error("user still connected; retry");
    const owned = pg ? (await pg.query("SELECT id FROM worlds WHERE owner_id=$1", [id])).rows.map((r) => r.id) : [...repo.worlds.values()].filter((w) => w.ownerId === id).map((w) => w.id);
    for (const w of owned) await destroy(w);
    await stripVehicles(id);
    if (pg) {
      await pg.query("DELETE FROM plots WHERE owner_id=$1", [id]);
      await pg.query("DELETE FROM users WHERE id=$1", [id]); // الجلسات والعضويات واللاعبون بالتتالي
    } else {
      repo.users.delete(id);
      for (const m of [repo.mem, repo.bans, repo.saves]) for (const k of [...m.keys()]) if (k.endsWith(":" + id)) m.delete(k);
      for (const [k, owner] of [...repo.plots]) if (owner === id) repo.plots.delete(k);
      for (const [k, s] of [...repo.sessions]) if (s.userId === id) repo.sessions.delete(k);
    }
    await setOff("u:" + id, false);
  }

  return async function handle(req, res, path, user, readBody, json) {
    await ready();
    const del = req.method === "DELETE" && path.match(/^\/api\/worlds\/([0-9a-f-]{36})$/);
    if (!del && !path.startsWith("/api/admin/") && path !== "/api/account/delete") return false;
    const no = (s, message) => (json(res, s, { error: "admin", message }), true);
    if (del) {
      const w = await rawWorld(del[1]);
      if (!w) return no(404, "العالم غير موجود");
      if (w.ownerId !== user.id && !isAdmin(user)) return no(403, "الحذف لصاحب العالم فقط");
      if ((await readBody(req))?.confirm !== w.name) return no(400, "اكتب اسم العالم للتأكيد");
      await destroy(w.id);
      return json(res, 200, { ok: true }), true;
    }
    // أي لاعب يحذف حسابه هو، بعد إثبات كلمة مروره
    if (path === "/api/account/delete" && req.method === "POST") {
      const t = (tries.get(user.id) ?? []).filter((x) => Date.now() - x < 60000);
      if (t.length >= 5) return no(429, "محاولات كثيرة، انتظر دقيقة");
      tries.set(user.id, [...t, Date.now()]);
      const password = (await readBody(req))?.password;
      try { await auth.login(user.email, password); } catch { return no(400, "كلمة المرور غير صحيحة"); }
      await destroyUser(user.id);
      return json(res, 200, { ok: true }), true;
    }
    if (!isAdmin(user)) return no(403, "غير مسموح");
    if (path === "/api/admin/list" && req.method === "GET") {
      const d = await list();
      const pairs = pg ? (await pg.query("SELECT world_id AS w, user_id AS u FROM members")).rows : [...repo.mem.keys()].map((k) => ({ w: k.split(":")[0], u: k.split(":")[1] }));
      const names = new Map(d.users.map((u) => [u.id, u.name]));
      for (const w of d.worlds) w.memberNames = pairs.filter((m) => m.w === w.id).map((m) => names.get(m.u)).filter(Boolean);
      for (const u of d.users) u.lastSeen = seen.get(u.id) ?? null;
      for (const u of d.users) { u.off = off.has("u:" + u.id); u.online = [...game.rooms.values()].some((r) => r.players.has(u.id)); }
      for (const w of d.worlds) { w.off = off.has("w:" + w.id); w.online = game.online(w.id); }
      return json(res, 200, d), true;
    }
    if (path === "/api/admin/suspend" && req.method === "POST") {
      const b = await readBody(req);
      if (!["u", "w"].includes(b.kind) || !/^[0-9a-f-]{36}$/.test(b.id)) return no(400, "طلب غير صالح");
      if (b.kind === "u" && b.id === user.id) return no(400, "لا يمكنك إيقاف حسابك");
      await setOff(b.kind + ":" + b.id, !!b.off);
      if (b.off) await evict(b.kind === "w" ? b.id : null, b.kind === "u" ? b.id : null);
      return json(res, 200, { ok: true }), true;
    }
    if (path === "/api/admin/delete-user" && req.method === "POST") {
      const b = await readBody(req);
      const u = (await list()).users.find((x) => x.id === b?.id);
      if (!u) return no(404, "الحساب غير موجود");
      if (u.id === user.id) return no(400, "لا يمكنك حذف حسابك");
      if (b.email !== u.email) return no(400, "اكتب بريد الحساب للتأكيد");
      await destroyUser(u.id);
      return json(res, 200, { ok: true }), true;
    }
    return no(404, "غير موجود");
  };
}
