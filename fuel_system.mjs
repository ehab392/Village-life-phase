// fuel_system.mjs — محطة الوقود ووقود المركبات (منطق الخادم)
// وحدة مستقلة مرتبطة بسجلات المركبات في dealership_system.mjs: rec.fuel (لتر) تُحفظ مع السجل (جدول world_vehicles).
// المال من p.money الموجود؛ كل شيء يُحسب ويُتحقق منه هنا على الخادم. حالة المحرك (rec.eng) ومؤقتات القفل وقت تشغيل فقط.
import { readFileSync } from "node:fs";
import { worldOf, padHeightFn } from "./dealership_system.mjs";

const fail = (code, message) => ({ ok: false, code, message });
const fin = (n) => typeof n === "number" && Number.isFinite(n);
const r1 = (n) => Math.round(n * 10) / 10;
const MAX_RIDS = 24;

export function loadFuelConfig(cfgPath, layoutPath, dcfg) {
  const c = JSON.parse(readFileSync(cfgPath, "utf8")), L = JSON.parse(readFileSync(layoutPath, "utf8"));
  const q = Math.round(c.station.root.yaw / (Math.PI / 2));
  if (Math.abs(c.station.root.yaw - q * (Math.PI / 2)) > 1e-6) throw new Error("fuel station yaw must be a multiple of 90 degrees");
  c.site = c.station;                  // نفس شكل dealership لاستخدام worldOf/padHeightFn
  c._q = ((q % 4) + 4) % 4; c._layout = L;
  for (const v of dcfg.vehicles) {
    const f = c.vehicles[v.id];
    if (!f || !(f.tank > 0) || !(f.lPerKm > 0) || !(f.idleLPerMin >= 0) || !c.prices[f.fuelType]) throw new Error("bad fuel spec for " + v.id);
  }
  for (const id of Object.keys(c.vehicles)) if (!dcfg._byId.has(id)) throw new Error("fuel spec for unknown vehicle " + id);
  const swap = c._q % 2 === 1;
  c.derived = {
    colliders: L.colliders.map((b) => { const w = worldOf(c, b.x, b.z); return { name: "fs_" + b.name, x: Math.round(w.x * 100) / 100, z: Math.round(w.z * 100) / 100, hw: swap ? b.hd : b.hw, hd: swap ? b.hw : b.hd }; }),
    pumps: L.pumps.map((p) => ({ id: p.id, fuel: p.fuel, ...worldOf(c, p.x, p.z), sides: Object.fromEntries(Object.entries(p.sides).map(([k, s]) => [k, worldOf(c, s.x, s.z)])) })),
    center: worldOf(c, 0, 0)
  };
  c.padHeight = padHeightFn(c);
  return c;
}
export const specOf = (fc, type) => fc.vehicles[type] ?? null;
export const tankOf = (fc, type) => specOf(fc, type)?.tank ?? 0;
export const priceOf = (fc, type) => fc.prices[specOf(fc, type).fuelType];

// ---------- حالة الخزان ----------
export function ensureFuel(fc, rec) {          // مركبة بلا حقل وقود (قبل هذه المرحلة) تأخذ نسبة البداية؛ تُصحَّح القيم الشاذة
  const tank = tankOf(fc, rec.type); if (!tank) return false;
  if (!fin(rec.fuel)) { rec.fuel = r1(tank * fc.rules.startFraction); return true; }
  const f = Math.min(tank, Math.max(0, rec.fuel)); if (f !== rec.fuel) { rec.fuel = f; return true; } return false;
}
export function migrate(fc, reg) { let n = 0; for (const r of Object.values(reg.v)) if (ensureFuel(fc, r)) n++; return n; }
export function levelOf(fc, rec) { const t = tankOf(fc, rec.type); return t ? Math.round((rec.fuel / t) * 100) : 0; }
export function stateOf(fc, rec) { const p = levelOf(fc, rec); return rec.fuel <= 0.001 ? "empty" : p <= fc.rules.criticalPct ? "critical" : p <= fc.rules.lowPct ? "low" : "ok"; }
export const fuelView = (fc, rec) => ({ fuel: r1(rec.fuel), tank: tankOf(fc, rec.type), eng: rec.eng ? 1 : 0 });

// ---------- المحرك والاستهلاك ----------
export function engineOn(fc, rec, now) {
  ensureFuel(fc, rec);
  if (rec.fuel <= 0.001) return fail("no_fuel", "الخزان فارغ، لا يمكن تشغيل المحرك");
  rec.eng = 1; rec.engV = 0; rec.engOffAt = 0; return { ok: true };
}
export function engineOff(rec, now, speed = 0) { if (rec.eng) { rec.eng = 0; rec.engOffAt = now; rec.engV = Math.max(0, speed); } }
// حدّ السرعة المسموح عند إطفاء المحرك: تنزلق المركبة ثم تتوقف (لا تستمر بسرعتها بلا محرك)
export function speedCap(fc, rec, now) {
  if (rec.eng) return null;
  const t = (now - (rec.engOffAt || 0)) / 1000, T = fc.rules.coastSeconds;
  return Math.max(1.5, (rec.engV || 0) * Math.max(0, 1 - t / T) + 1.2);
}
// يُستدعى مع كل حركة سائق مقبولة: dist بالمتر، dt بالثانية، speed م/ث. يعيد { used, empty }
export function consume(fc, dcfg, rec, dist, dt, speed, now) {
  if (!rec.eng) return { used: 0, empty: false };
  const f = specOf(fc, rec.type), vmax = dcfg._byId.get(rec.type).drive.maxSpeed;
  const k = 0.7 + 0.6 * Math.min(1.2, (speed / vmax) ** 2);
  let used = (dist / 1000) * f.lPerKm * k;
  if (speed < 1.0) used += (f.idleLPerMin / 60) * Math.min(dt, 1);
  used = Math.min(used, rec.fuel); rec.fuel = Math.max(0, rec.fuel - used);
  if (rec.fuel <= 0.001) { rec.fuel = 0; engineOff(rec, now, speed); return { used, empty: true }; }
  return { used, empty: false };
}

// ---------- المضخات ----------
// أقصر مسافة بين نقطة ومستطيل المركبة (الجسم الفعلي) — لا بين المركز والمضخة
export function gapToVehicle(dcfg, rec, x, z) {
  const sp = dcfg._byId.get(rec.type), s = Math.sin(rec.yaw), c = Math.cos(rec.yaw), dx = x - rec.x, dz = z - rec.z;
  const lx = dx * c - dz * s, lz = dx * s + dz * c;       // الإحداثي المحلي للنقطة (+X المحلي = (cos, -sin))
  const ox = Math.max(Math.abs(lx) - sp.dims.hw, 0), oz = Math.max(Math.abs(lz) - sp.dims.hl, 0);
  return Math.hypot(ox, oz);
}
export function nearestPump(fc, dcfg, rec) {
  let best = null;
  for (const p of fc.derived.pumps) { const g = gapToVehicle(dcfg, rec, p.x, p.z); if (g <= fc.rules.pumpGap && (!best || g < best.gap)) best = { pump: p, gap: g }; }
  return best;
}
export const newLocks = () => new Map();           // pumpId -> { uid, name, vid, at }
export function pumpsView(fc, locks) { return fc.derived.pumps.map((p) => { const l = locks.get(p.id); return { id: p.id, fuel: p.fuel, busy: !!l, by: l?.name ?? null }; }); }
export function expireLocks(fc, locks, now) { let ch = false; for (const [id, l] of locks) if (now - l.at > fc.rules.lockMs) { locks.delete(id); ch = true; } return ch; }
export function releaseFor(locks, uid) { let ch = false; for (const [id, l] of locks) if (l.uid === uid) { locks.delete(id); ch = true; } return ch; }
export function releaseVehicle(locks, vid) { let ch = false; for (const [id, l] of locks) if (l.vid === vid) { locks.delete(id); ch = true; } return ch; }

const near = (a, b, r) => Math.hypot(a.x - b.x, a.z - b.z) <= r;
// ctx: { fc, dcfg, reg, p:{userId,name,x,z,money,extra,driving}, now, locks, driverOf(vid), maxMoney }
function findVehicle(ctx, pump, vid) {
  const { dcfg, reg, p } = ctx, owned = Object.values(p.extra?.veh?.owned ?? {});
  const cands = (vid ? [vid] : p.driving ? [p.driving] : owned).map((id) => reg.v[id]).filter((r) => r && r.owner === p.userId && r.st === "out");
  let best = null;
  for (const r of cands) { const g = gapToVehicle(dcfg, r, pump.x, pump.z); if (g <= ctx.fc.rules.pumpGap && (!best || g < best.g)) best = { r, g }; }
  return best?.r ?? null;
}
function checkVehicle(ctx, rec, pump) {          // شروط مشتركة بين الفتح والشراء
  const { fc, p, now } = ctx, rules = fc.rules, f = specOf(fc, rec.type);
  if (rec.owner !== p.userId) return fail("not_owner", "هذه المركبة ليست ملكك");
  if (rec.st !== "out") return fail("not_out", "المركبة ليست في العالم");
  const d = ctx.driverOf(rec.id); if (d && d !== p.userId) return fail("in_use", "المركبة يقودها لاعب آخر");
  if (!near(p, rec, rules.playerRange)) return fail("far", "اقترب من مركبتك");
  if (gapToVehicle(ctx.dcfg, rec, pump.x, pump.z) > rules.pumpGap) return fail("far_pump", "قرّب المركبة من المضخة");
  if (rec.eng) return fail("engine_on", "أطفئ المحرك أولاً");
  if ((rec.sp || 0) > rules.stopSpeed && now - (rec.spAt || 0) < 1500) return fail("moving", "أوقف المركبة تماماً أولاً");
  if (rules.enforceFuelType && f.fuelType !== pump.fuel) return fail("wrong_fuel", `هذه المضخة ${fc.fuelNames[pump.fuel]}، ومركبتك تعمل بـ${fc.fuelNames[f.fuelType]}`);
  return null;
}
const quoteOf = (ctx, rec, pump) => {
  const { fc, dcfg, p } = ctx, tank = tankOf(fc, rec.type), price = priceOf(fc, rec.type);
  return { pump: pump.id, vid: rec.id, name: dcfg._byId.get(rec.type).name, fuel: r1(rec.fuel), tank, space: r1(Math.max(0, tank - rec.fuel)), price, fuelType: specOf(fc, rec.type).fuelType, money: p.money };
};
export function openPump(ctx, msg) {
  const { fc, p, now, locks } = ctx, pump = fc.derived.pumps.find((x) => x.id === msg.pump);
  if (!pump) return fail("bad_request", "مضخة غير معروفة");
  ensureAll(ctx);
  const cur = locks.get(pump.id); if (cur && cur.uid !== p.userId) return fail("pump_busy", "المضخة مشغولة بلاعب آخر");
  const rec = findVehicle(ctx, pump, typeof msg.vid === "string" ? msg.vid : null);
  if (!rec) return fail("no_vehicle", "لا توجد مركبة لك بجانب المضخة");
  for (const [id, l] of locks) if (l.vid === rec.id && l.uid !== p.userId) return fail("vehicle_busy", "المركبة قيد التعبئة من مضخة أخرى");
  const bad = checkVehicle(ctx, rec, pump); if (bad) return bad;
  const q = quoteOf(ctx, rec, pump);
  if (q.space < fc.rules.minLiters) return fail("tank_full", "الخزان ممتلئ");
  releaseFor(locks, p.userId);                                  // مضخة واحدة لكل لاعب
  locks.set(pump.id, { uid: p.userId, name: p.name, vid: rec.id, at: now });
  return { ok: true, quote: q };
}
export function buyFuel(ctx, msg) {
  const { fc, p, now, locks } = ctx, v = (p.extra.veh ??= { owned: {}, rids: [] });
  const rid = typeof msg.rid === "string" && msg.rid.length >= 6 && msg.rid.length <= 64 ? msg.rid : null;
  if (!rid) return fail("bad_request", "طلب غير صالح");
  if (v.rids.includes(rid)) return { ok: true, silent: true, duplicate: true };       // نفس الطلب مرتين: لا خصم ثان
  const pump = fc.derived.pumps.find((x) => x.id === msg.pump), lock = pump ? locks.get(pump.id) : null;
  if (!pump || !lock || lock.uid !== p.userId) return fail("no_session", "افتح المضخة أولاً");
  const rec = ctx.reg.v[lock.vid]; if (!rec) return fail("not_found", "المركبة غير موجودة");
  const bad = checkVehicle(ctx, rec, pump); if (bad) return bad;
  const tank = tankOf(fc, rec.type), space = Math.max(0, tank - rec.fuel);
  if (space < fc.rules.minLiters) return fail("tank_full", "الخزان ممتلئ");
  let liters = msg.liters === "full" ? space : Number(msg.liters);
  if (!fin(liters) || liters < fc.rules.minLiters) return fail("bad_request", "كمية غير صالحة");
  if (liters > space + 0.05) return fail("too_much", `لا يتسع الخزان لأكثر من ${r1(space)} لتر`);
  liters = Math.min(r1(liters), space);
  const cost = Math.max(1, Math.ceil(liters * priceOf(fc, rec.type) - 1e-9));
  if (!Number.isInteger(p.money) || p.money < cost) return fail("no_money", `رصيدك لا يكفي (المطلوب ${cost} ${ctx.currency ?? "دينار"})`);
  const prevFuel = rec.fuel;
  p.money -= cost; rec.fuel = Math.min(tank, r1(rec.fuel + liters));
  v.rids.push(rid); if (v.rids.length > MAX_RIDS) v.rids.splice(0, v.rids.length - MAX_RIDS);
  locks.delete(pump.id);
  return { ok: true, rec, liters, cost, message: `تمت تعبئة ${liters} لتر بـ ${cost} دينار`, undo: { prevFuel } };
}
export function closePump(ctx) { return releaseFor(ctx.locks, ctx.p.userId); }
function ensureAll(ctx) { for (const r of Object.values(ctx.reg.v)) ensureFuel(ctx.fc, r); }
