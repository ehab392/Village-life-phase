// إطلاق النار: الإصابة والضرر والذخيرة واللحم تُحسب على الخادم فقط.
export const GUN = { range: 20, cooldownMs: 500, box: 24, hp: { cow: 4, bull: 5, goat_doe: 2, goat_buck: 2, ewe: 2, ram: 2, hen: 1, rooster: 1 } };
const MEAT = { cow: ["beef", 8], bull: ["beef", 10], goat_doe: ["goat", 4], goat_buck: ["goat", 4], ewe: ["sheep", 5], ram: ["sheep", 6], hen: ["chicken", 1], rooster: ["chicken", 1] };
const FACTOR = { early: 0.25, young: 0.5, puberty: 0.75, adult: 1 };
const AIM_COS = Math.cos(40 * Math.PI / 180);
const bad = (message) => ({ ok: false, code: "gun", message });
export function shoot(msg, w, AN, L, now) {
  const f = w.farm, inv = w.inv;
  if (f.hand !== "pistol" || !(inv.pistol > 0)) return bad("أمسك المسدس أولاً");
  const len = Math.hypot(msg.dx, msg.dz);
  if (!Number.isFinite(len) || len < 0.5) return bad("اتجاه غير صالح");
  if (typeof msg.rid !== "string" || msg.rid.length > 64) return bad("طلب غير صحيح");
  f.shots ??= [];
  if (f.shots.includes(msg.rid)) return bad("طلب مكرر");
  if (now - (f.shotAt ?? 0) < GUN.cooldownMs) return { ok: true, silent: true };
  if (!(inv.ammo > 0)) {
    if (!(inv.ammo_box > 0)) return bad("نفدت الذخيرة");
    if (--inv.ammo_box === 0) delete inv.ammo_box;
    inv.ammo = GUN.box;
  }
  if (--inv.ammo === 0) delete inv.ammo;
  f.shotAt = now; f.shots = [...f.shots.slice(-31), msg.rid];
  // تحويل العالم إلى إحداثيات المتجر المحلية
  const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw));
  const rot = (x, z) => ({ x: x * c - z * s, z: x * s + z * c });
  const me = rot(w.pos.x - L.root.x, w.pos.z - L.root.z), dir = rot(msg.dx / len, msg.dz / len), P = L.animalPen;
  let hit = null, best = GUN.range;
  const blocked = (at) => !!w.lineBlocked?.(w.pos, { x: L.root.x + at.x * c + at.z * s, z: L.root.z - at.x * s + at.z * c });
  // الهدف الذي اختاره اللاعب على شاشته (من حيواناته فقط)، لأنها تتحرك في العرض
  const aimedAt = f.animals.find((a) => a.id === msg.target && GUN.hp[a.type]);
  if (aimedAt) {
    const at = aimedAt.pos ?? { x: P.cols[aimedAt.slot % P.cols.length], z: P.z_first + Math.floor(aimedAt.slot / P.cols.length) * P.z_step };
    // لا نثق بهدف العميل: يجب أن يكون ضمن المدى وفي اتجاه التصويب (الكاميرا خلف اللاعب لذا نسمح بمخروط)
    const x = at.x - me.x, z = at.z - me.z, dist = Math.hypot(x, z), along = x * dir.x + z * dir.z, side = Math.abs(x * dir.z - z * dir.x);
    if (dist <= GUN.range && (dist < 1 || (along > 0 && (along / dist >= AIM_COS || side <= 1.5))) && !blocked(at)) hit = { a: aimedAt, at };
  }
  for (const a of hit ? [] : f.animals) {
    if (!GUN.hp[a.type]) continue;
    const at = a.pos ?? { x: P.cols[a.slot % P.cols.length], z: P.z_first + Math.floor(a.slot / P.cols.length) * P.z_step };
    const x = at.x - me.x, z = at.z - me.z, along = x * dir.x + z * dir.z, side = Math.abs(x * dir.z - z * dir.x);
    const radius = (a.type === "cow" || a.type === "bull" ? 0.9 : GUN.hp[a.type] === 2 ? 0.6 : 0.35) + (a.pos ? 0 : 0.8); // الحيوان يتجول حول موضعه
    if (along > 0 && along < best && side <= radius && !blocked(at)) { best = along; hit = { a, at }; }
  }
  const left = `الذخيرة: ${(inv.ammo ?? 0) + GUN.box * (inv.ammo_box ?? 0)}`;
  if (!hit) return { ok: true, silent: true, dirty: true };
  const { a, at } = hit, stage = AN.describe(a, now).stage;
  const fx = (dead) => ({ id: a.id, type: a.type, dead, x: +(L.root.x + at.x * c + at.z * s).toFixed(2), z: +(L.root.z - at.x * s + at.z * c).toFixed(2) });
  if (stage === "newborn") return { ok: true, message: `لا يمكن صيد المولود — ${left}` };
  f.wounds ??= {};
  const dmg = (f.wounds[a.id] ?? 0) + 1;
  if (dmg < GUN.hp[a.type]) { f.wounds[a.id] = dmg; return { ok: true, fx: fx(false), message: `أصبت الحيوان (${GUN.hp[a.type] - dmg} صحة متبقية) — ${left}` }; }
  delete f.wounds[a.id];
  f.animals.splice(f.animals.indexOf(a), 1);
  if (f.held === a.id) delete f.held;
  const [kind, base] = MEAT[a.type];
  // أكياس اللحم القديمة لا تُمنع بالحد: عند الامتلاء يموت الحيوان دون لحم
  if (f.meat.length < 32) f.meat.push({ id: "m_" + a.id, item: `meat_${kind}_gun`, qty: Math.max(1, Math.round(base * (FACTOR[stage] ?? 0.5))), x: +at.x.toFixed(2), z: +at.z.toFixed(2) });
  return { ok: true, fx: fx(true), message: `سقط الحيوان، اجمع اللحم — ${left}` };
}
