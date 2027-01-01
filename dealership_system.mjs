// dealership_system.mjs — معرض السيارات ونظام المركبات (منطق الخادم)
// وحدة مستقلة: تستخدم عملة اللاعب الحالية (p.money) وحفظ اللاعب الحالي (p.extra) ولا تنشئ نظاماً موازياً.
// - الملكية تُحفظ مع اللاعب: p.extra.veh = { owned: { <type>: <vid> }, rids: [...] }  (تُحفظ مع المال في نفس الحفظ)
// - الحالة الفيزيائية للمركبات (الموقف/الموقع/الاتجاه) في سجل العالم room.veh (جدول world_vehicles) فتبقى ظاهرة للجميع حتى لو غادر مالكها.
// - كل عملية تتحقق على الخادم: الرصيد، الملكية، القرب، المواقف المشغولة، السائق الوحيد، منع التكرار (rid).
import { readFileSync } from "node:fs";

const fail = (code, message) => ({ ok: false, code, message });
const fin = (n) => typeof n === "number" && Number.isFinite(n);
const r2 = (n) => Math.round(n * 100) / 100;
const MAX_RIDS = 24;
const MAX_SOLD = 32;

// ---------- الإعدادات ----------
export function loadDealerConfig(cfgPath, layoutPath) {
  const c = JSON.parse(readFileSync(cfgPath, "utf8")), L = JSON.parse(readFileSync(layoutPath, "utf8"));
  const q = Math.round(c.site.root.yaw / (Math.PI / 2));
  if (Math.abs(c.site.root.yaw - q * (Math.PI / 2)) > 1e-6) throw new Error("dealership yaw must be a multiple of 90 degrees");
  c._q = ((q % 4) + 4) % 4; c._layout = L; c._byId = new Map();
  for (const v of c.vehicles) {
    if (c._byId.has(v.id)) throw new Error("duplicate vehicle " + v.id);
    if (!Number.isInteger(v.price) || v.price <= 0) throw new Error("bad price for " + v.id);
    if (!L.vehicles[v.layoutKey]) throw new Error("no layout for " + v.id);
    if (!"ABCD".includes(v.bay)) throw new Error("bad bay for " + v.id);
    c._byId.set(v.id, v);
  }
  c.derived = derive(c);
  return c;
}
const rootOf = (cfg) => cfg.site.root;
export function worldOf(cfg, lx, lz) {
  const th = rootOf(cfg).yaw, c = Math.round(Math.cos(th)), s = Math.round(Math.sin(th));
  return { x: rootOf(cfg).x + lx * c + lz * s, z: rootOf(cfg).z - lx * s + lz * c };
}
export function localOf(cfg, x, z) {
  const th = rootOf(cfg).yaw, c = Math.round(Math.cos(th)), s = Math.round(Math.sin(th)), dx = x - rootOf(cfg).x, dz = z - rootOf(cfg).z;
  return { lx: dx * c - dz * s, lz: dx * s + dz * c };
}
const yawW = (cfg, deg) => rootOf(cfg).yaw + (deg * Math.PI) / 180;   // اتجاه محلي (درجات، مثل rotation.y) -> اتجاه العالم (راديان)
function derive(cfg) {
  const L = cfg._layout, swap = cfg._q % 2 === 1, colliders = [];
  for (const b of L.colliders) {
    const w = worldOf(cfg, b.x, b.z);
    colliders.push({ name: "dl_" + b.layer, x: r2(w.x), z: r2(w.z), hw: swap ? b.hd : b.hw, hd: swap ? b.hw : b.hd });
  }
  const parking = L.parking.map((p, i) => ({ i, ...worldOf(cfg, p.x, p.z), yaw: yawW(cfg, p.yaw) }));
  const bays = {};
  for (const k of "ABCD") {
    for (const v of cfg.vehicles) {
      const lay = L.vehicles[v.layoutKey];
      if (v.bay === k) { const w = worldOf(cfg, lay.pickupVehicle.x, lay.pickupVehicle.z), pw = worldOf(cfg, lay.pickupPlayer.x, lay.pickupPlayer.z); bays[k] = { ...w, yaw: yawW(cfg, lay.pickupVehicle.yaw), player: { ...pw, yaw: yawW(cfg, lay.pickupPlayer.yaw) } }; }
    }
  }
  const clerk = worldOf(cfg, L.clerkTalk.x, L.clerkTalk.z), garage = worldOf(cfg, cfg.site.garage.lx, cfg.site.garage.lz);
  const z = cfg.site.zone, za = worldOf(cfg, z.x0, z.z0), zb = worldOf(cfg, z.x1, z.z1);
  return { colliders, parking, bays, clerk, garage: { ...garage, yaw: yawW(cfg, cfg.site.garage.yaw) }, zone: { x0: Math.min(za.x, zb.x), x1: Math.max(za.x, zb.x), z0: Math.min(za.z, zb.z), z1: Math.max(za.z, zb.z) } };
}

// تسوية الأرض تحت المعرض (نفس الصيغة في العميل): ارتفاع ثابت داخل المستطيل وتدرّج ناعم خارجه
export function padHeightFn(cfg) {
  const p = cfg.site.pad, a = worldOf(cfg, p.x0, p.z0), b = worldOf(cfg, p.x1, p.z1);
  const R = { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), blend: p.blend, H: cfg.site.groundY };
  return (x, z, h) => {
    const dx = Math.max(R.x0 - x, 0, x - R.x1), dz = Math.max(R.z0 - z, 0, z - R.z1), d = Math.hypot(dx, dz);
    if (d >= R.blend) return h;
    const t = d / R.blend, k = t * t * (3 - 2 * t);
    return h + (R.H - h) * (1 - k);
  };
}

// ---------- هندسة المركبة (اتجاه h: الأمام = (sin h, cos h) كما في three.js rotation.y) ----------
export const fwd = (h) => ({ x: Math.sin(h), z: Math.cos(h) });
export const rgt = (h) => ({ x: Math.cos(h), z: -Math.sin(h) });          // محور +X المحلي (جهة السائق في هذه المركبات)
export function offsetWorld(h, ox, oz) { const f = fwd(h), r = rgt(h); return { x: r.x * ox + f.x * oz, z: r.z * ox + f.z * oz }; }
export function seatWorld(spec, rec) { const o = offsetWorld(rec.yaw, spec.seat.x, spec.seat.z); return { x: rec.x + o.x, z: rec.z + o.z }; }
export function centerFromSeat(spec, x, z, yaw) { const o = offsetWorld(yaw, spec.seat.x, spec.seat.z); return { x: x - o.x, z: z - o.z }; }

// ---------- حالة اللاعب ----------
export function vehOf(extra) {
  const v = (extra.veh ??= { owned: {}, rids: [] });
  if (!v.owned || typeof v.owned !== "object") v.owned = {};
  if (!Array.isArray(v.rids)) v.rids = [];
  return v;
}
// ---------- سجل العالم ----------
export const newRegistry = () => ({ v: {} });
export function cleanRegistry(d) {
  const reg = newRegistry();
  for (const [id, r] of Object.entries(d?.v ?? {})) {
    if (!r || typeof r.type !== "string" || typeof r.owner !== "string" || !fin(r.x) || !fin(r.z) || !fin(r.yaw)) continue;
    reg.v[id] = { id, type: r.type, owner: r.owner, ownerName: String(r.ownerName ?? ""), st: r.st === "out" ? "out" : "lot", slot: Number.isInteger(r.slot) ? r.slot : null, bay: typeof r.bay === "string" ? r.bay : null,
      x: r.x, z: r.z, yaw: r.yaw, lights: !!r.lights, locked: !!r.locked, cargo: Array.isArray(r.cargo) ? r.cargo : [], at: Number(r.at) || 0, ...(fin(r.fuel) ? { fuel: Math.max(0, r.fuel) } : {}) };
  }
  return reg;
}
export const persistView = (reg) => ({ v: Object.fromEntries(Object.entries(reg.v).map(([id, r]) => [id, { id, type: r.type, owner: r.owner, ownerName: r.ownerName, st: r.st, slot: r.slot, bay: r.bay, x: r2(r.x), z: r2(r.z), yaw: r2(r.yaw), lights: !!r.lights, locked: !!r.locked, cargo: r.cargo, at: r.at, ...(fin(r.fuel) ? { fuel: Math.round(r.fuel * 100) / 100 } : {}) }])) });
const usedSlots = (reg) => new Set(Object.values(reg.v).filter((r) => r.st === "lot").map((r) => r.slot));

export function placeInLot(cfg, reg, rec) {      // أول موقف خالٍ؛ null إن امتلأت المواقف
  const used = usedSlots(reg);
  for (const s of cfg.derived.parking) if (!used.has(s.i) || (rec.st === "lot" && rec.slot === s.i)) { rec.st = "lot"; rec.slot = s.i; rec.bay = null; rec.x = s.x; rec.z = s.z; rec.yaw = s.yaw; return s.i; }
  return null;
}
const bayFree = (cfg, reg, k, exceptId) => {
  const b = cfg.derived.bays[k]; if (!b) return false;
  return !Object.values(reg.v).some((r) => r.id !== exceptId && r.st === "out" && Math.hypot(r.x - b.x, r.z - b.z) < cfg.site.bayRadius + 1.2);
};

// self-heal: ملكية موجودة بلا سجل مركبة -> تُنشأ في موقف المعرض؛ ومركبة مسجّلة بلا ملكية لدى مالكها (فشل حفظ قديم) -> تُعاد إليه
export function reconcile(cfg, reg, p) {
  const o = vehOf(p.extra).owned, changed = [];
  // مركبة بيعت وحُفظ المال ولم يُحفظ سجل العالم: تُحذف من السجل ولا تُعاد (وإلا بقي المال والسيارة معاً)
  const sold = new Set(vehOf(p.extra).sold);
  for (const [id, rec] of Object.entries(reg.v)) if (rec.owner === p.userId && sold.has(id)) { delete reg.v[id]; changed.push(id); }
  for (const [type, vid] of Object.entries(o)) {
    if (!cfg._byId.has(type)) { delete o[type]; continue; }
    const rec = reg.v[vid];
    if (rec && rec.owner === p.userId && rec.type === type) continue;
    if (rec && rec.owner !== p.userId) { delete o[type]; continue; }
    const n = { id: vid, type, owner: p.userId, ownerName: p.name, st: "lot", slot: null, bay: null, x: 0, z: 0, yaw: 0, lights: false, cargo: [], at: Date.now() };
    if (placeInLot(cfg, reg, n) === null) continue;
    reg.v[vid] = n; changed.push(vid);
  }
  for (const rec of Object.values(reg.v)) if (rec.owner === p.userId && o[rec.type] !== rec.id) { if (!o[rec.type]) { o[rec.type] = rec.id; changed.push(rec.id); } }
  return changed;
}

// ---------- ما يراه اللاعب ----------
export function publicVehicle(reg, rec, driverId) {
  return { id: rec.id, type: rec.type, owner: rec.owner, ownerName: rec.ownerName, st: rec.st, slot: rec.slot, x: r2(rec.x), z: r2(rec.z), yaw: r2(rec.yaw), lights: rec.lights, driver: driverId || null };
}
export function catalogView(cfg, reg, p) {
  const o = vehOf(p.extra).owned;
  return cfg.vehicles.map((v) => {
    const vid = o[v.id], rec = vid ? reg.v[vid] : null;
    return { id: v.id, name: v.name, kind: v.kind, price: v.price, desc: v.desc, role: v.role, thumb: v.thumb, owned: !!rec, vid: rec?.id ?? null, st: rec?.st ?? null, sell: rec ? Math.floor(v.price * cfg.site.sellRatio) : 0, cargoKg: v.cargo.capacityKg, maxKmh: Math.round(v.drive.maxSpeed * 3.6) };
  });
}
export const clientConfig = (cfg) => ({
  site: cfg.site, currency: cfg.currency, storeName: cfg.storeName, net: cfg.net, _q: cfg._q,
  derived: { garage: cfg.derived.garage, clerk: cfg.derived.clerk, parking: cfg.derived.parking, bays: cfg.derived.bays, zone: cfg.derived.zone, colliders: cfg.derived.colliders },
  layout: { clerk: cfg._layout.clerk, clerkTalk: cfg._layout.clerkTalk, vehicles: cfg._layout.vehicles },
  vehicles: cfg.vehicles
});

// ---------- العمليات (تُنفَّذ على اللاعب p والسجل reg؛ لا تُعدّل شيئاً عند الفشل) ----------
// ctx: { cfg, reg, p:{userId,name,x,z,money,extra,garage,driving}, now, maxMoney, blockedAt(x,z), heightAt(x,z) }
const near = (a, b, r) => Math.hypot(a.x - b.x, a.z - b.z) <= r;
const inRect = (R, x, z) => x >= R.x0 && x <= R.x1 && z >= R.z0 && z <= R.z1;
const inGarageZone = (cfg, p) => !!p.garage && inRect(cfg.derived.zone, p.x, p.z);
const specOf = (cfg, type) => cfg._byId.get(type);

export function talkToClerk(ctx) {
  const { cfg, p } = ctx;
  if (p.driving) return fail("driving", "انزل من المركبة أولاً");
  if (!near(p, cfg.derived.clerk, cfg.site.clerkRange + 1.2)) return fail("far", "اقترب من موظف المعرض");
  return { ok: true, teleport: { ...cfg.derived.garage }, message: "مرحباً بك في صالة العرض" };
}
export function buy(ctx, msg) {
  const { cfg, reg, p } = ctx, spec = typeof msg.type === "string" ? specOf(cfg, msg.type) : null;
  if (!spec) return fail("bad_request", "مركبة غير معروفة");
  const v = vehOf(p.extra), rid = typeof msg.rid === "string" && msg.rid.length >= 6 && msg.rid.length <= 64 ? msg.rid : null;
  if (!rid) return fail("bad_request", "طلب غير صالح");
  if (v.rids.includes(rid)) return { ok: true, silent: true, duplicate: true };       // نفس الطلب وصل مرتين: لا يُنفَّذ مرة ثانية
  if (p.driving) return fail("driving", "انزل من المركبة أولاً");
  if (!inGarageZone(cfg, p)) return fail("not_in_showroom", "ادخل صالة العرض عبر الموظف أولاً");
  if (v.owned[spec.id]) return fail("already_owned", "تمتلك هذه المركبة بالفعل");
  if (!Number.isInteger(p.money) || p.money < spec.price) return fail("no_money", `رصيدك لا يكفي (السعر ${spec.price} ${cfg.currency})`);
  const rec = { id: "v_" + ctx.uuid(), type: spec.id, owner: p.userId, ownerName: p.name, st: "lot", slot: null, bay: null, x: 0, z: 0, yaw: 0, lights: false, cargo: [], at: ctx.now };
  if (placeInLot(cfg, reg, rec) === null) return fail("lot_full", "مواقف المعرض ممتلئة حالياً، حاول لاحقاً");
  p.money -= spec.price;
  v.owned[spec.id] = rec.id; v.rids.push(rid); if (v.rids.length > MAX_RIDS) v.rids.splice(0, v.rids.length - MAX_RIDS);
  reg.v[rec.id] = rec;
  return { ok: true, rec, message: `تم شراء ${spec.name} بـ ${spec.price} ${cfg.currency}. وجدتها في موقف المعرض رقم ${rec.slot + 1}` };
}
export const ownRec = (ctx, vid) => {
  const { reg, p } = ctx, rec = typeof vid === "string" ? reg.v[vid] : null;
  if (!rec) return { err: fail("not_found", "المركبة غير موجودة") };
  if (rec.owner !== p.userId || vehOf(p.extra).owned[rec.type] !== rec.id) return { err: fail("not_owner", "هذه المركبة ليست ملكك") };
  return { rec };
};
export function claim(ctx, msg) {
  const { cfg, reg, p } = ctx, { rec, err } = ownRec(ctx, msg.vid); if (err) return err;
  if (rec.st !== "lot") return fail("already_out", "المركبة مستلمة بالفعل");
  if (p.driving) return fail("driving", "انزل من المركبة أولاً");
  if (!inGarageZone(cfg, p) && !near(p, cfg.derived.clerk, 40)) return fail("far", "ادخل المعرض لاستلام مركبتك");
  const spec = specOf(cfg, rec.type), order = [spec.bay, ..."ABCD".split("").filter((k) => k !== spec.bay)];
  const k = order.find((b) => bayFree(cfg, reg, b, rec.id));
  if (!k) return fail("bays_busy", "مناطق الاستلام مشغولة، حرّك المركبات المتوقفة أو أعدها للموقف");
  const b = cfg.derived.bays[k];
  rec.st = "out"; rec.slot = null; rec.bay = k; rec.x = b.x; rec.z = b.z; rec.yaw = b.yaw; rec.at = ctx.now;
  return { ok: true, rec, teleport: { x: b.player.x, z: b.player.z, yaw: b.player.yaw }, message: `استلمت ${spec.name}، وهي في منطقة الاستلام ${k}` };
}
export function park(ctx, msg) {      // إعادة مركبة خرجت إلى موقف المعرض (من داخل صالة العرض فقط)
  const { cfg, reg, p } = ctx, { rec, err } = ownRec(ctx, msg.vid); if (err) return err;
  if (rec.st !== "out") return fail("already_parked", "المركبة في موقف المعرض بالفعل");
  if (ctx.driverOf(rec.id)) return fail("in_use", "المركبة قيد الاستخدام");
  if (!inGarageZone(cfg, p)) return fail("not_in_showroom", "ادخل صالة العرض أولاً");
  const keep = { st: rec.st, slot: rec.slot, bay: rec.bay, x: rec.x, z: rec.z, yaw: rec.yaw };
  if (placeInLot(cfg, reg, rec) === null) { Object.assign(rec, keep); return fail("lot_full", "مواقف المعرض ممتلئة"); }
  return { ok: true, rec, message: `أُعيدت المركبة إلى موقف المعرض رقم ${rec.slot + 1}` };
}
export function sell(ctx, msg) {
  const { cfg, reg, p } = ctx, { rec, err } = ownRec(ctx, msg.vid); if (err) return err;
  const spec = specOf(cfg, rec.type), v = vehOf(p.extra), rid = typeof msg.rid === "string" && msg.rid.length >= 6 && msg.rid.length <= 64 ? msg.rid : null;
  if (!rid) return fail("bad_request", "طلب غير صالح");
  if (v.rids.includes(rid)) return { ok: true, silent: true, duplicate: true };
  if (ctx.driverOf(rec.id)) return fail("in_use", "المركبة قيد الاستخدام");
  if (!inGarageZone(cfg, p)) return fail("not_in_showroom", "ادخل صالة العرض أولاً");
  if (rec.st === "out") { const lw = cfg.derived.garage; if (Math.hypot(rec.x - lw.x, rec.z - lw.z) > cfg.site.dealerRadius) return fail("too_far", "أعد المركبة إلى المعرض لبيعها"); }
  // الحيوانات المحمّلة محفوظة في مزرعة اللاعب (farm.cargo) لا في سجل المركبة
  if (rec.cargo?.length || p.extra.farm?.cargo?.[rec.id]?.length) return fail("has_cargo", "أنزل الحيوانات قبل بيع المركبة");
  const gain = Math.floor(spec.price * cfg.site.sellRatio);
  if (p.money + gain > ctx.maxMoney) return fail("max_money", "تجاوزت الحد الأقصى للرصيد");
  (v.sold ??= []).push(rec.id); if (v.sold.length > MAX_SOLD) v.sold.shift();   // يُحفظ مع المال في السجل نفسه
  p.money += gain; delete v.owned[rec.type]; v.rids.push(rid); if (v.rids.length > MAX_RIDS) v.rids.splice(0, v.rids.length - MAX_RIDS);
  delete reg.v[rec.id];
  return { ok: true, gone: rec.id, message: `بعت ${spec.name} بـ ${gain} ${cfg.currency}` };
}
export function enter(ctx, msg) {
  const { cfg, reg, p } = ctx, { rec, err } = ownRec(ctx, msg.vid); if (err) return err;
  if (p.driving) return fail("driving", "أنت داخل مركبة بالفعل");
  if (rec.st !== "out") return fail("not_claimed", "استلم المركبة من المعرض أولاً");
  if (ctx.driverOf(rec.id)) return fail("in_use", "المركبة قيد الاستخدام");
  const spec = specOf(cfg, rec.type);
  if (!near(p, rec, spec.dims.hl + cfg.site.enterRange)) return fail("far", "اقترب من المركبة");
  const s = seatWorld(spec, rec);
  return { ok: true, rec, seat: { x: s.x, z: s.z, yaw: rec.yaw }, message: "ركبت المركبة" };
}
export function exitSpot(ctx, rec) {         // مكان النزول: جهة السائق، ثم الجهة الأخرى، ثم الخلف والأمام (أول موضع غير محجوب)
  const spec = specOf(ctx.cfg, rec.type), tries = [[spec.exit.x, spec.exit.z], [-spec.exit.x, spec.exit.z], [0, -(spec.dims.hl + 1.2)], [0, spec.dims.hl + 1.2], [spec.exit.x + 1, spec.exit.z], [-spec.exit.x - 1, spec.exit.z]];
  for (const [ox, oz] of tries) { const o = offsetWorld(rec.yaw, ox, oz), x = rec.x + o.x, z = rec.z + o.z; if (!ctx.blockedAt(x, z)) return { x, z }; }
  const s = seatWorld(spec, rec); return { x: s.x, z: s.z };
}
export function leave(ctx, rec) {
  const e = exitSpot(ctx, rec);
  return { ok: true, rec, teleport: { x: e.x, z: e.z, yaw: rec.yaw }, message: "نزلت من المركبة" };
}
// حركة السائق: المركبة تتبع موضع السائق المعتمد (الذي تحقق منه validateMove بحدود سرعة المركبة)
export function driverMoved(cfg, rec, x, z, yaw) {
  const spec = specOf(cfg, rec.type), c = centerFromSeat(spec, x, z, yaw);
  rec.x = c.x; rec.z = c.z; rec.yaw = yaw;
}
export const maxSpeedOf = (cfg, type) => { const s = specOf(cfg, type); return s ? s.drive.maxSpeed * cfg.net.maxSpeedMargin + 1.5 : 0; };
export function setLights(rec, on) { rec.lights = !!on; }

// ---------- حفظ سجل العالم (نفس أسلوب world_trees: جدول واحد لكل عالم، وذاكرة عند عدم وجود PostgreSQL) ----------
async function loadRaw(repo, id) {
  if (!repo.q) return structuredClone((repo.vehStore ??= new Map()).get(id) ?? null);
  await repo.q("CREATE TABLE IF NOT EXISTS world_vehicles (world_id text PRIMARY KEY, data jsonb NOT NULL)");
  return (await repo.q("SELECT data FROM world_vehicles WHERE world_id=$1", [id])).rows[0]?.data ?? null;
}
export async function ensureRegistry(repo, room) {
  room.vehLoad ??= loadRaw(repo, room.world.repoId ?? String(room.world.id)).then((d) => (room.veh = cleanRegistry(d)));
  await room.vehLoad;
  return room.veh;
}
export function saveRegistry(repo, room) {
  room.vehDirty = false;
  const body = persistView(room.veh), id = room.world.repoId ?? String(room.world.id);
  return (room.vehSave = (room.vehSave ?? Promise.resolve()).then(() => repo.q
    ? repo.q("INSERT INTO world_vehicles VALUES($1,$2) ON CONFLICT (world_id) DO UPDATE SET data=$2", [id, JSON.stringify(body)])
    : (repo.vehStore ??= new Map()).set(id, structuredClone(body))).catch((e) => { room.vehDirty = true; console.error("vehicle save failed", e); }));
}
