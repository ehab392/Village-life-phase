// المرحلة 7: قص صوف الخراف (مقص في اليد) ← كيس صوف على الأرض يُجمَع ← منتج "wool" قابل للتخزين والبيع. كل التحقق على الخادم.
// الصوف مستوى wool من 0 إلى 1 على الحيوان نفسه (يُحفظ مع المزرعة)؛ ينمو مع الزمن في animal_system.mjs ولا يُقص إلا إذا بلغ readyAt.
const bad = (message, code = "bad_request") => ({ ok: false, code, message });
const local = (L, p) => { const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw)), dx = p.x - L.root.x, dz = p.z - L.root.z; return { x: dx * c - dz * s, z: dx * s + dz * c }; };
const NAME = { ewe: "النعجة", ram: "الكبش" };
export const WOOL_ITEM = "wool";

export function shearAnimal(msg, w, AN, L, now) {
  const f = w.farm, a = f.animals.find((x) => x.id === msg.animal), SH = AN.cfg.shear;
  if (!a) return bad("هذا الحيوان ليس لك");
  if (!AN.shearSp(a)) return bad("لا يُقَصّ هذا الحيوان (الخراف فقط)");
  if (!AN.isAdult(a, now)) return bad("هذا الخروف صغير ولا يُقَصّ");
  if ((w.inv.shears ?? 0) < 1) return bad("تحتاج مقص الصوف (اشتره من المتجر)", "no_shears");
  if (f.hand !== "shears") return bad("أمسك مقص الصوف في يدك أولاً (من الحقيبة: إمساك)", "no_hand");
  if (f.held) return bad("أفلت الحيوان الذي تمسكه أولاً");
  const me = local(L, w.pos), P = L.animalPen;
  const near = a.pos ? Math.hypot(me.x - a.pos.x, me.z - a.pos.z) <= 4 : me.x >= P.x0 - 2.5 && me.x <= P.x1 + 2.5 && me.z >= P.z0 - 2.5 && me.z <= P.z1 + 2.5;
  if (!near) return bad("اقترب من الخروف", "far");
  if (now - (f.lastShearAt || 0) < SH.actionGapMs) return { ok: true, silent: true };      // طلب مكرر أسرع من المسموح: يُتجاهل بصمت (لا يُحسب قصاً)
  const level = AN.woolOf(a);
  if (level < SH.readyAt - 1e-9) return bad(`صوف ${NAME[a.type]} لم ينمُ بعد (${Math.round(level * 100)}٪) — انتظر حتى ينمو`, "not_ready");
  if (!Array.isArray(f.meat)) f.meat = [];
  if (f.meat.length >= 32) return bad("اجمع الأشياء الملقاة على الأرض (لحم/صوف) أولاً", "drops_full");
  const qty = Math.max(1, Math.round((SH.yield[a.type] ?? 3) * level));
  a.wool = 0; a.shearedAt = now; f.lastShearAt = now;                                       // بعد القص: صوف صفر، فيستحيل القص ثانية قبل أن ينمو
  const x = a.pos ? (me.x + a.pos.x) / 2 : me.x, z = a.pos ? (me.z + a.pos.z) / 2 : me.z;
  f.meat.push({ id: "w_" + a.id + "_" + Math.floor(now).toString(36), item: WOOL_ITEM, qty, x: +x.toFixed(2), z: +z.toFixed(2) });
  return { ok: true, sheared: qty, animal: a.id, message: `قصصت ${NAME[a.type]}: حصلت على ${qty} من الصوف — اجمعه` };
}
