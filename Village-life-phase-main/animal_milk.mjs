// المرحلة 6: الحلب (دلو صغير) ← تفريغ في الدلو الكبير الموضوع ← أخذ الحليب كمنتج قابل للبيع. كل التحقق على الخادم.
// الدلو الصغير = دلو الماء نفسه، فلا يحمل ماءً وحليباً معاً. الحليب لا يختلط (بقر/ماعز) في الدلو نفسه.
const bad = (message, code = "bad_request") => ({ ok: false, code, message });
const NAME = { cow: "البقر", goat: "الماعز" }, ITEM = { cow: "milk_cow", goat: "milk_goat" };
const local = (L, p) => { const c = Math.round(Math.cos(L.root.yaw)), s = Math.round(Math.sin(L.root.yaw)), dx = p.x - L.root.x, dz = p.z - L.root.z; return { x: dx * c - dz * s, z: dx * s + dz * c }; };
const fmt = (n) => (Math.round(n * 10) / 10).toString();
export const MILK_ITEM = ITEM;

export function milkAnimal(msg, w, AN, L, now) {
  const f = w.farm, a = f.animals.find((x) => x.id === msg.animal), MK = AN.cfg.milk;
  if (!a) return bad("هذا الحيوان ليس لك");
  const sp = AN.milkSp(a);
  if (!sp) return bad("لا يمكن حلب هذا الحيوان");                                   // الذكور والخراف والدجاج
  if (!AN.isAdult(a, now)) return bad("هذا الحيوان صغير ولا يُحلب");
  if (!AN.canMilk(a, now)) return bad("ليست في مرحلة إنتاج الحليب");
  if ((w.inv.milk_bucket_small ?? 0) < 1) return bad("تحتاج الدلو الصغير (اشتره من المتجر)", "no_bucket");
  if (f.hand !== "milk_bucket_small") return bad("أمسك الدلو الصغير في يدك أولاً (من الحقيبة: إمساك)", "no_hand");
  const me = local(L, w.pos), P = L.animalPen;
  const near = a.pos ? Math.hypot(me.x - a.pos.x, me.z - a.pos.z) <= 4 : me.x >= P.x0 - 2.5 && me.x <= P.x1 + 2.5 && me.z >= P.z0 - 2.5 && me.z <= P.z1 + 2.5;
  if (!near) return bad("اقترب من الحيوان", "far");
  if ((f.bucketWater ?? 0) > 0.05) return bad("في دلوك ماء: صبّه في دلو الشرب أولاً", "bucket_water");
  if ((f.bucketMilk ?? 0) > 0.05 && f.bucketMilkType !== sp) return bad(`في دلوك حليب ${NAME[f.bucketMilkType]}: أفرغه في الدلو الكبير أولاً`, "bucket_mixed");
  if (!AN.needsOk(a)) return bad("حالتها الصحية أو الغذائية لا تسمح بالحلب (أطعمها واسقها)", "unfit");
  if (now - (f.lastMilkAt || 0) < MK.actionGapMs) return { ok: true, silent: true };   // أسرع من المسموح: يُتجاهل بصمت (لا يُحسب حلباً)
  const m = MK[sp];
  if ((a.milk || 0) < m.minFill - 1e-9) return bad("لا يوجد حليب كافٍ الآن — انتظر حتى يمتلئ الضرع", "no_milk");
  const room = MK.bucketCapacity - (f.bucketMilk || 0);
  if (room < 0.05) return bad("الدلو ممتلئ: أفرغه في الدلو الكبير", "bucket_full");
  const amt = Math.min(m.perAction, a.milk, room);
  a.milk = a.milk - amt < 0.01 ? 0 : a.milk - amt;
  a.milkRestUntil = now + MK.restDays * AN.dayMs();                                    // فترة بين الحلبات: يتوقف امتلاء الضرع
  f.bucketMilk = (f.bucketMilk || 0) + amt; f.bucketMilkType = sp; f.lastMilkAt = now;
  const done = a.milk < 0.05 || MK.bucketCapacity - f.bucketMilk < 0.05;
  return { ok: true, silent: !done, dirty: true, milked: amt, message: a.milk < 0.05 ? `انتهى الحليب — في دلوك ${fmt(f.bucketMilk)} لتر` : `الدلو ممتلئ — ${fmt(f.bucketMilk)} لتر، أفرغه في الدلو الكبير` };
}

function canNear(w, id, OB) {
  const o = w.farm.objects.find((x) => x.id === id && x.type === "milk_can"); if (!o) return [null, bad("الدلو الكبير غير موجود")];
  if (!w.pos || Math.hypot(w.pos.x - o.x, w.pos.z - o.z) > OB.interactRange + 1) return [null, bad("اقترب من الدلو الكبير", "far")];
  return [o, null];
}
// تفريغ دلوك الصغير في الدلو الكبير الموضوع
export function pourMilk(msg, w, AN, OB) {
  const [o, err] = canNear(w, msg.obj, OB); if (err) return err;
  const f = w.farm, MK = AN.cfg.milk;
  if ((w.inv.milk_bucket_small ?? 0) < 1) return bad("تحتاج الدلو الصغير في حقيبتك", "no_bucket");
  if (f.hand !== "milk_bucket_small") return bad("أمسك الدلو الصغير في يدك أولاً (من الحقيبة: إمساك)", "no_hand");
  if ((f.bucketMilk ?? 0) < 0.05) return bad("دلوك لا يحوي حليباً", "empty");
  if (o.level > 0.05 && o.milkType && o.milkType !== f.bucketMilkType) return bad(`الدلو الكبير فيه حليب ${NAME[o.milkType]} — لا يُخلط`, "mixed");
  const cap = AN.needs.capacityOf("milk_can"), room = cap - o.level; if (room < 0.05) return bad("الدلو الكبير ممتلئ", "full");
  const put = Math.min(room, f.bucketMilk);
  o.level += put; o.milkType = f.bucketMilkType; f.bucketMilk -= put;
  if (f.bucketMilk < 0.05) { f.bucketMilk = 0; f.bucketMilkType = null; }
  return { ok: true, added: put, message: `أفرغت ${fmt(put)} لتر في الدلو الكبير (${fmt(o.level)}/${cap})` };
}
// أخذ الحليب من الدلو الكبير إلى الحقيبة كمنتج (لتر لكل وحدة) ليوضع في SELL AREA
export function takeMilk(msg, w, AN, OB, canAdd, addItem) {
  const [o, err] = canNear(w, msg.obj, OB); if (err) return err;
  if (!o.milkType || o.level < 0.5) return bad("لا يوجد حليب كافٍ في الدلو الكبير", "empty");
  const item = ITEM[o.milkType], units = Math.floor(o.level + 0.01);
  let n = Number.isInteger(msg.qty) && msg.qty > 0 ? Math.min(msg.qty, units) : units;
  if (n < 1) return bad("الكمية أقل من لتر واحد", "empty");
  while (n > 0 && !canAdd(w.inv, item, n)) n--;
  if (!n) return bad("الحقيبة ممتلئة", "full");
  addItem(w.inv, item, n); o.level -= n;
  if (o.level < 0.05) { o.level = 0; o.milkType = null; }
  return { ok: true, taken: n, message: `أخذت ${n} لتر حليب ${NAME[o.milkType ?? (item === ITEM.cow ? "cow" : "goat")]} إلى حقيبتك` };
}
// إراقة حليب الدلو الصغير (للتخلص منه إن لم يتوفر دلو كبير)
export function dumpMilk(w) {
  if ((w.farm.bucketMilk ?? 0) < 0.05) return bad("دلوك لا يحوي حليباً", "empty");
  w.farm.bucketMilk = 0; w.farm.bucketMilkType = null;
  return { ok: true, message: "أرقت الحليب من دلوك" };
}
