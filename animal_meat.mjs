// المرحلة 5: تجهيز الحيوان بالسكين وجمع أكياس اللحم (كل التحقق على الخادم)
const MEAT = { cow: ["beef", 8], bull: ["beef", 10], goat_doe: ["goat", 4], goat_buck: ["goat", 4], ewe: ["sheep", 5], ram: ["sheep", 6], hen: ["chicken", 1], rooster: ["chicken", 1] };
const FACTOR = { newborn: 0.25, early: 0.25, young: 0.5, puberty: 0.75, adult: 1 };
const bad = (message, code = "bad_request") => ({ ok: false, code, message });
const local = (L, p) => { const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw)), dx = p.x - L.root.x, dz = p.z - L.root.z; return { x: dx * c - dz * s, z: dx * s + dz * c }; };
export function butcher(msg, w, AN, L, now) {
  const f = w.farm, a = f.animals.find((x) => x.id === msg.animal);
  if (!a) return bad("هذا الحيوان ليس لك");
  if ((w.inv.butcher_knife ?? 0) < 1) return bad("تحتاج سكين التجهيز", "no_knife");
  if (f.hand !== "butcher_knife") return bad("أمسك السكين في يدك أولاً (من الحقيبة: إمساك)", "no_hand");
  if (f.held) return bad("أفلت الحيوان الذي تمسكه أولاً");
  const me = local(L, w.pos), P = L.animalPen;
  const near = a.pos ? Math.hypot(me.x - a.pos.x, me.z - a.pos.z) <= 4 : me.x >= P.x0 - 2.5 && me.x <= P.x1 + 2.5 && me.z >= P.z0 - 2.5 && me.z <= P.z1 + 2.5;
  if (!near) return bad("اقترب من الحيوان", "far");
  const info = AN.describe(a, now), m = MEAT[a.type];
  if (!m || info.stage === "newborn") return bad("هذا الحيوان صغير جداً");
  if (f.meat.length >= 32) return bad("اجمع أكياس اللحم السابقة أولاً");
  const qty = Math.max(1, Math.round(m[1] * (FACTOR[info.stage] ?? 0.5)));
  f.animals.splice(f.animals.indexOf(a), 1);
  f.meat.push({ id: "m_" + a.id, item: `meat_${m[0]}_knife`, qty, x: +me.x.toFixed(2), z: +me.z.toFixed(2) });
  return { ok: true, message: `حصلت على ${qty} من أكياس اللحم، اجمعها` };
}
export function collectMeat(msg, w, L, canAdd, addItem) {
  const f = w.farm, d = f.meat.find((x) => x.id === msg.meat);
  if (!d) return bad("لا يوجد شيء هنا لتجمعه");
  const me = local(L, w.pos);
  if (Math.hypot(me.x - d.x, me.z - d.z) > 3.5) return bad(d.item === "wool" ? "اقترب من الصوف" : "اقترب من اللحم", "far");
  let n = d.qty; while (n > 0 && !canAdd(w.inv, d.item, n)) n--;
  if (!n) return bad("الحقيبة ممتلئة", "full");
  addItem(w.inv, d.item, n); d.qty -= n;
  if (!d.qty) f.meat.splice(f.meat.indexOf(d), 1);
  return { ok: true, message: d.item === "wool" ? `جمعت ${n} من الصوف` : `جمعت ${n} من أكياس اللحم` };
}
export const sanitizeMeat = (raw) => (Array.isArray(raw) ? raw : []).filter((d) => d && typeof d.id === "string" && /^(meat_[a-z]+_(knife|gun)|wool)$/.test(d.item) && Number.isInteger(d.qty) && d.qty > 0 && d.qty <= 20 && Number.isFinite(d.x) && Number.isFinite(d.z)).slice(0, 32).map(({ id, item, qty, x, z }) => ({ id, item, qty, x, z }));
