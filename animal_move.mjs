// المرحلة 4: سحب الحيوانات بالحبل وحمل الطيور (التحقق على الخادم)
const BIRDS = new Set(["hen", "rooster", "chick"]);
export function moveAnimal(msg, w, AN, L) {
  const bad = (message, code = "bad_request") => ({ ok: false, code, message });
  const f = w.farm, yaw = L.root.yaw, c = Math.round(Math.cos(yaw)), s = Math.round(Math.sin(yaw));
  const dx = w.pos.x - L.root.x, dz = w.pos.z - L.root.z, me = { x: dx * c - dz * s, z: dx * s + dz * c };   // موقع اللاعب بإحداثيات المتجر
  if (msg.t === "store.grab") {
    const a = f.animals.find((x) => x.id === msg.animal);
    if (!a) return bad("هذا الحيوان ليس لك");
    if (f.held) return bad("أنت تمسك حيواناً بالفعل");
    const P = L.animalPen, near = a.pos ? Math.hypot(me.x - a.pos.x, me.z - a.pos.z) <= 4
      : me.x >= P.x0 - 2.5 && me.x <= P.x1 + 2.5 && me.z >= P.z0 - 2.5 && me.z <= P.z1 + 2.5;
    if (!near) return bad("اقترب من الحيوان", "far");
    f.held = a.id;
    return { ok: true, message: BIRDS.has(a.type) ? "حملت الطائر" : "ربطت الحبل" };
  }
  const a = f.animals.find((x) => x.id === f.held);
  if (!a) return bad("لا تمسك أي حيوان");
  const zone = w.zoneOf(w.pos.x, w.pos.z);
  if (!zone) return bad("أفلته داخل أرضك أو حظيرة الاستلام");
  if (w.blockedAt(w.pos.x, w.pos.z)) return bad("المكان قريب جداً من جدار أو سياج");
  if (zone === "pickup") {
    if (a.where !== "pickup" || a.pos) { const slot = AN.freeSlot({ animals: f.animals.filter((x) => x !== a) }, "pickup"); if (slot < 0) return bad("الحظيرة ممتلئة"); a.slot = slot; }
    delete a.pos;
  } else a.pos = { x: +me.x.toFixed(2), z: +me.z.toFixed(2) };
  a.where = zone; delete f.held;
  return { ok: true, message: zone === "farm" ? "صار الحيوان في مزرعتك" : "أعدته إلى الحظيرة" };
}
