import { moveAnimal } from "./animal_move.mjs";
import { butcher, collectMeat, sanitizeMeat } from "./animal_meat.mjs";
import { cargoOp } from "./cargo_system.mjs";
import { boxOp, spot, BIG } from "./box_system.mjs";
import { shoot } from "./pistol_system.mjs";
import { shearAnimal } from "./animal_shear.mjs";
// store_system.mjs — FARM & ANIMAL SUPPLY STORE (المرحلة 1: منطق الخادم)
// وحدة مستقلة: تأخذ تبعيات الاقتصاد الحالي (ITEMS/المخزون/السوق) بدل إنشاء نظام موازٍ.
// كل الحالة تُحفظ في p.extra.farm فتُحفظ مع بيانات اللاعب الحالية دون تغيير قاعدة البيانات.


import { readFileSync } from "node:fs";
import { createAnimalSystem, TYPE_INFO } from "./animal_system.mjs";
import { ITEM_TO_OBJECT } from "./animal_needs.mjs";
import { milkAnimal, pourMilk, takeMilk, dumpMilk } from "./animal_milk.mjs";

// ---------- تخطيط المتجر في العالم (ملف مشترك بين الخادم والعميل: store_layout.json) ----------
export function loadAnimalConfig(path, env = process.env) {
  const c = JSON.parse(readFileSync(path, "utf8"));
  if (env.ANIMAL_DAY_MINUTES) c.dayRealMinutes = Number(env.ANIMAL_DAY_MINUTES);   // للاختبار: يوم لعبة أقصر
  if (env.ANIMAL_CONSUME_SCALE) for (const sp of Object.values(c.species)) { sp.foodPerDay *= Number(env.ANIMAL_CONSUME_SCALE); sp.waterPerDay *= Number(env.ANIMAL_CONSUME_SCALE); }   // للاختبار فقط: استهلاك أقل كي لا ينفد المخزون بسرعة مع الأيام المسرَّعة
  return c;
}
export function loadLayout(path) {
  const L = JSON.parse(readFileSync(path, "utf8"));
  const q = Math.round(L.root.yaw / (Math.PI / 2));
  if (Math.abs(L.root.yaw - q * (Math.PI / 2)) > 1e-6) throw new Error("store yaw must be a multiple of 90 degrees");
  L._q = ((q % 4) + 4) % 4;
  return L;
}
// تحويل إحداثيات محلية إلى العالم (نفس رياضيات three.js لـ rotation.y)
export function worldOf(L, lx, lz) {
  const th = L.root.yaw, c = Math.round(Math.cos(th)), s = Math.round(Math.sin(th));
  return { x: L.root.x + lx * c + lz * s, z: L.root.z - lx * s + lz * c };
}
// مربعات تصادم محاذية للمحاور (الدوران مضاعفات 90°) بصيغة {x,z,hw,hd}
export function buildColliders(L, skip = []) {
  const swap = L._q % 2 === 1;
  return L.colliders.filter((c) => !skip.includes(c.name)).map((c) => {
    const p = worldOf(L, c.lx, c.lz);
    return { name: c.name, x: p.x, z: p.z, hw: (swap ? c.d : c.w) / 2, hd: (swap ? c.w : c.d) / 2 };
  });
}
export function sellZoneRect(L) {
  const a = worldOf(L, L.sellZone.x0, L.sellZone.z0), b = worldOf(L, L.sellZone.x1, L.sellZone.z1), pad = L.sellZone.pad ?? 0;
  return { x0: Math.min(a.x, b.x) - pad, x1: Math.max(a.x, b.x) + pad, z0: Math.min(a.z, b.z) - pad, z1: Math.max(a.z, b.z) + pad };
}
export const inRect = (r, x, z) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

const MONEY_OPS = new Set(["store.buy", "store.buyAnimal", "store.checkout", "store.sellConfirm", "store.place"]);
export const STORE_SHOP_ID = "farm"; // نبقي المعرّف القديم لتوافق العميل والحفظ
export const STORE_NAME = "FARM & ANIMAL SUPPLY STORE";

export const ANIMALS = {
  cow:     { name: "بقرة",         sex: "f", price: 1200, species: "cow",   info: "تُحلب وتنتج الحليب، وتحتاج ثوراً للتكاثر." },
  bull:    { name: "ثور",          sex: "m", price: 1500, species: "cow",   info: "للتكاثر مع الأبقار ولإنتاج اللحم، ولا يُحلب." },
  goat_doe:{ name: "أنثى الماعز",  sex: "f", price: 400,  species: "goat",  info: "تُحلب وتنتج كمية حليب أقل من البقرة." },
  goat_buck:{name: "ذكر الماعز",   sex: "m", price: 550,  species: "goat",  info: "للتكاثر مع إناث الماعز." },
  ewe:     { name: "نعجة",         sex: "f", price: 450,  species: "sheep", info: "تُقصّ وتنتج الصوف." },
  ram:     { name: "كبش",          sex: "m", price: 600,  species: "sheep", info: "للتكاثر مع النعاج." },
  hen:     { name: "دجاجة",        sex: "f", price: 60,   species: "chicken", info: "تضع البيض بصورة دورية." },
  rooster: { name: "ديك",          sex: "m", price: 80,   species: "chicken", info: "يزيد احتمال البيض المخصب." },
};

// عناصر المتجر الجديدة + منتجات سيحتاجها نظام البيع (تُسجَّل الآن كي لا تحتاج ترحيل بيانات لاحقاً)
const NEW_ITEMS = [
  // [id, الاسم, kind, السعر الأساسي, حجم الكومة, أيقونة, الوصف]
  ["egg_basket",      "سلة بيض (40)",    "tool",   40, 1,   "🧺", "تحمل 40 بيضة."],
  ["jerrycan",        "جركل وقود",       "tool",   35, 1,   "⛽", "يُملأ من محطة الوقود."],
  ["meat_cooler",     "حافظة لحوم (12)","tool",  120, 1,   "🧊", "تحمل 12 قطعة لحم."],
  ["pistol",          "مسدس",           "tool",   600, 1,   "🔫", "للصيد. اللحم الناتج عنه أقل جودة من السكين."],
  ["pistol_case",     "صندوق حفظ المسدس","tool",   90, 1,   "🧰", "صندوق لحفظ المسدس."],
  ["ammo_box",        "صندوق ذخيرة (24)","tool",   48, 20,  "📦", "يحتوي 24 طلقة."],
  ["ammo",            "طلقة إضافية",    "tool",     3, 240, "•", "طلقة مسدس واحدة."],
  ["shears",          "مقص صوف",        "tool",    90, 1,   "✂️", "لقص صوف الخراف البالغة."],
  ["butcher_knife",   "سكين تجهيز",     "tool",    70, 1,   "🔪", "لتجهيز الحيوانات والحصول على لحم بجودة أعلى."],
  ["milk_bucket_small","دلو",            "tool",    40, 1,   "🪣", "دلو للماء والحلب: املأه من الحافظة وضعه على الأرض لتشرب منه الحيوانات، وهو نفسه دلو حلب الأبقار والماعز."],
  ["milk_bucket_large","دلو حليب كبير", "tool",   120, 1,   "🪣", "لتجميع الحليب وتخزينه ونقله."],
  ["water_tank",      "حافظة ماء كبيرة","placeable",250, 1,  "🛢️", "توضع في المزرعة وتُعبّأ بالماء لتشرب منها الحيوانات."],
  ["feed_bag",        "كيس علف",        "feed",    35, 20,  "🌾", "علف للحيوانات: يُوضع على الأرض فتأكل منه."],
  // منتجات (ستُنتجها المراحل 5-7)
  ["milk_cow",        "حليب بقر",       "product", 12, 100, "🥛", "حليب بقر طازج."],
  ["milk_goat",       "حليب ماعز",      "product", 14, 100, "🥛", "حليب ماعز طازج."],
  ["wool",            "صوف",            "product", 25, 100, "🧶", "صوف خروف."],
  ["egg",             "بيضة",           "product", 4,  100, "🥚", "بيضة دجاج."],
  ["meat_beef_knife", "لحم بقر (سكين)", "product", 60, 50,  "🥩", "لحم بقر بجودة عالية."],
  ["meat_beef_gun",   "لحم بقر (سلاح)", "product", 35, 50,  "🥩", "لحم بقر بجودة أقل."],
  ["meat_goat_knife", "لحم ماعز (سكين)","product", 45, 50,  "🥩", "لحم ماعز بجودة عالية."],
  ["meat_goat_gun",   "لحم ماعز (سلاح)","product", 26, 50,  "🥩", "لحم ماعز بجودة أقل."],
  ["meat_sheep_knife","لحم خروف (سكين)","product", 50, 50,  "🥩", "لحم خروف بجودة عالية."],
  ["meat_sheep_gun",  "لحم خروف (سلاح)","product", 29, 50,  "🥩", "لحم خروف بجودة أقل."],
  ["meat_chicken_knife","لحم دجاج (سكين)","product",18, 50, "🍗", "لحم دجاج بجودة عالية."],
  ["meat_chicken_gun","لحم دجاج (سلاح)","product", 10, 50,  "🍗", "لحم دجاج بجودة أقل."],
];

export const STORE_ITEMS = NEW_ITEMS;
const STORE_SELLS_EXTRA = ["egg_basket", "jerrycan", "meat_cooler", "pistol", "pistol_case", "ammo_box", "ammo", "shears", "butcher_knife", "milk_bucket_small", "milk_bucket_large", "water_tank", "feed_bag"];
const STORE_BUYS_EXTRA = ["product"];
const SELLABLE_KINDS = new Set(["product"]); // ما يوضع في SELL AREA

export const LIMITS = {
  pickupAnimalSlots: 12,   // سعة ANIMAL PICKUP AREA
  maxAnimals: 200,
  maxPickupUnits: 5000,
  maxSellAreaUnits: 5000,
  ridMemory: 64,
};

const fail = (code, message) => ({ ok: false, code, message });
// الأدوات التي تُمسَك في اليد (تُشترط في الحلب وتعبئة الماء والتجهيز). الحالة محفوظة في farm.hand ويتحقق منها الخادم دائماً.
export const HOLDABLE = { axe: "الفأس", milk_bucket_small: "الدلو الصغير", butcher_knife: "سكين التجهيز", shears: "مقص الصوف", pistol: "المسدس" };
export const needHand = (w, item) => (w.farm.hand === item && (w.inv[item] ?? 0) > 0 ? null : fail("no_hand", `أمسك ${HOLDABLE[item]} في يدك أولاً (من الحقيبة: إمساك)`));
const isInt = (n) => Number.isInteger(n) && n > 0;
// مفتاح يأتي من العميل: نقبل الخصائص الفعلية فقط (منع __proto__ و constructor وأمثالها)
const own = (o, k) => typeof k === "string" && !!o && Object.hasOwn(o, k);

export function createStoreSystem(d) {
  const { ITEMS, def, canAdd, addItem, removeItem, MAX_MONEY, randomUUID, clock = Date.now } = d;
  const AN = createAnimalSystem({ cfg: d.animalCfg, rng: d.rng ?? Math.random, uuid: randomUUID, layout: d.layout });

  // ---------- تسجيل العناصر وتعديل المتجر ----------
  function registerItems() {
    for (const row of NEW_ITEMS) {
      const [id, o] = def(...row);
      if (!ITEMS[id]) ITEMS[id] = o;
    }
  }
  // لا نغيّر قائمة بيع المتجر القديم (العميل الحالي يملك نسخة من ITEMS ولا يعرف العناصر الجديدة)،
  // بل ننشئ عرضاً للمتجر المدمج يستخدمه الجهاز اللوحي فقط، ونغيّر اسم المتجر القديم.
  function applyToShops(SHOPS) {
    const shop = SHOPS.find((s) => s.id === STORE_SHOP_ID);
    if (!shop) throw new Error("store shop not found");
    shop.name = STORE_NAME;
    return {
      ...shop,
      sells: [...shop.sells, ...STORE_SELLS_EXTRA.filter((id) => !shop.sells.includes(id))],
      buys: [...shop.buys, ...STORE_BUYS_EXTRA.filter((k) => !shop.buys.includes(k))],
    };
  }

  // ---------- حالة اللاعب ----------
  function sanitizeFarm(raw) {
    const out = { items: {}, animals: [], eggs: [], objects: [], hand: null, bucketWater: 0, bucketMilk: 0, bucketMilkType: null, lastMilkAt: 0, lastSim: 0, needsSince: 0, sellArea: {}, rids: [] };
    out.needsSince = clock();                                                  // مزرعة جديدة أو قديمة بلا needsSince: يبدأ حساب الجوع والعطش من الآن فقط
    out.meat = sanitizeMeat(raw?.meat);
    if (raw?.wounds) out.wounds = { ...raw.wounds };
    if (raw?.shots) out.shots = [...raw.shots];
    if (raw?.shotAt) out.shotAt = raw.shotAt;
    if (Array.isArray(raw?.boxes)) out.boxes = structuredClone(raw.boxes);
    if (Array.isArray(raw?.dropped)) out.dropped = structuredClone(raw.dropped.slice(0, 32));
    if (raw?.cargo) out.cargo = structuredClone(raw.cargo);
    if (raw?.boxRids) out.boxRids = [...raw.boxRids];
    if (!raw || typeof raw !== "object") return out;
    if (Number.isFinite(raw.needsSince) && raw.needsSince > 0) out.needsSince = raw.needsSince;
    if (Number.isFinite(raw.bucketWater)) out.bucketWater = Math.min(d.animalCfg.objects.water_bucket.capacity, Math.max(0, raw.bucketWater));   // ماء الدلو الذي يحمله اللاعب
    if (Number.isFinite(raw.bucketMilk) && raw.bucketMilk > 0.01 && out.bucketWater < 0.05 && (raw.bucketMilkType === "cow" || raw.bucketMilkType === "goat")) { out.bucketMilk = Math.min(d.animalCfg.milk.bucketCapacity, raw.bucketMilk); out.bucketMilkType = raw.bucketMilkType; }   // حليب الدلو الصغير (لا يجتمع مع الماء)
    if (Number.isFinite(raw.lastMilkAt)) out.lastMilkAt = raw.lastMilkAt;
    if (own(HOLDABLE, raw.hand)) out.hand = raw.hand;
    if (Number.isFinite(raw.lastShearAt)) out.lastShearAt = raw.lastShearAt;   // مهلة القص كانت تُمحى عند كل قراءة
    if (raw.items && typeof raw.items === "object") {
      for (const [id, v] of Object.entries(raw.items)) {
        if (!ITEMS[id] || !v || !isInt(v.bought) || !Number.isInteger(v.claimed)) continue;
        if (v.claimed < 0 || v.claimed >= v.bought) continue;
        out.items[id] = { bought: v.bought, claimed: v.claimed };
      }
    }
    if (raw.sellArea && typeof raw.sellArea === "object") {
      for (const [id, n] of Object.entries(raw.sellArea)) if (ITEMS[id] && isInt(n)) out.sellArea[id] = n;
    }
    const now = clock();
    if (Array.isArray(raw.animals)) {
      const seen = new Set();
      for (const a of raw.animals.slice(0, LIMITS.maxAnimals)) {
        const c = AN.sanitizeAnimal(a, now); if (!c || seen.has(c.id)) continue;
        seen.add(c.id); out.animals.push(c);
      }
    }
    if (Array.isArray(raw.eggs)) for (const e of raw.eggs.slice(0, 64)) { const c = AN.sanitizeEgg(e); if (c) out.eggs.push(c); }
    if (Array.isArray(raw.objects)) { const seenO = new Set(); for (const o of raw.objects.slice(0, 64)) { const c = AN.needs.sanitizeObject(o); if (c && !seenO.has(c.id)) { seenO.add(c.id); out.objects.push(c); } } }
    if (out.animals.some((a) => a.id === raw.held)) out.held = raw.held;
    out.lastSim = Number.isFinite(raw.lastSim) ? raw.lastSim : 0;
    if (Array.isArray(raw.rids)) out.rids = raw.rids.filter((r) => typeof r === "string").slice(-LIMITS.ridMemory);
    return out;
  }
  const farmOf = (extra) => (extra.farm = sanitizeFarm(extra.farm));
  const remaining = (e) => e.bought - e.claimed;
  const pickupUnits = (f) => Object.values(f.items).reduce((s, e) => s + remaining(e), 0);
  const sellAreaUnits = (f) => Object.values(f.sellArea).reduce((s, n) => s + n, 0);

  function maxFit(inv, id, qty) {
    let lo = 0, hi = qty;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (canAdd(inv, id, mid)) lo = mid; else hi = mid - 1;
    }
    return lo;
  }
  function seenRid(f, rid) {
    if (typeof rid !== "string" || !rid || rid.length > 64) return false;
    if (f.rids.includes(rid)) return true;
    f.rids.push(rid);
    if (f.rids.length > LIMITS.ridMemory) f.rids.shift();
    return false;
  }

  // ---------- الشراء ----------
  // w = { money, inv, farm }  (نسخة عمل؛ الخادم يطبّقها فقط عند النجاح)
  function buyItem(w, shop, itemId, qty, market, rid, toPickup) {
    if (!own(ITEMS, itemId) || !isInt(qty) || qty > 999) return fail("bad_request", "طلب غير صحيح");
    if (!shop.sells.includes(itemId)) return fail("not_sold", "هذا المتجر لا يبيع هذا العنصر");
    if (seenRid(w.farm, rid)) return fail("dup", "تمت معالجة هذا الطلب مسبقاً");
    const total = market.quote(itemId, qty, "buy");
    if (w.money < total) return fail("money", "رصيدك غير كافٍ");
    const fit = toPickup ? 0 : maxFit(w.inv, itemId, qty), over = qty - fit;
    if (over > 0 && pickupUnits(w.farm) + over > LIMITS.maxPickupUnits) return fail("pickup_full", "مساحة الاستلام ممتلئة");
    if (fit > 0) addItem(w.inv, itemId, fit);
    if (over > 0) {
      const e = w.farm.items[itemId] ?? (w.farm.items[itemId] = { bought: 0, claimed: 0 });
      e.bought += over;
    }
    w.money -= total;
    market.record(itemId, qty);
    const name = ITEMS[itemId].name;
    const msg = over > 0
      ? `اشتريت ${qty} × ${name} بـ ${total} دينار — ${fit} في الحقيبة و${over} في مساحة الاستلام`
      : `اشتريت ${qty} × ${name} بـ ${total} دينار`;
    return { ok: true, total, toBag: fit, toPickup: over, message: msg };
  }

  function buyAnimal(w, type, rid) {
    const a = own(ANIMALS, type) ? ANIMALS[type] : null;
    if (!a) return fail("bad_request", "نوع الحيوان غير معروف");
    if (seenRid(w.farm, rid)) return fail("dup", "تمت معالجة هذا الطلب مسبقاً");
    if (w.money < a.price) return fail("money", "رصيدك غير كافٍ");
    const slot = AN.freeSlot(w.farm, "pickup");
    if (slot < 0) return fail("pickup_full", "منطقة استلام الحيوانات ممتلئة");
    if (w.farm.animals.length >= LIMITS.maxAnimals) return fail("animals_full", "وصلت للحد الأقصى من الحيوانات");
    const now = clock(); if (!w.farm.lastSim) w.farm.lastSim = now;
    const rec = AN.newAnimal(type, now, { adult: true, where: "pickup", slot }); rec.boughtAt = now;
    w.farm.animals.push(rec);
    w.money -= a.price;
    return { ok: true, total: a.price, animal: rec, message: `اشتريت ${a.name} بـ ${a.price} دينار — ستجدها في منطقة استلام الحيوانات` };
  }


  // ---------- السلة: شراء عدة عناصر وحيوانات في طلب واحد (كل شيء أو لا شيء) ----------
  function checkout(w, shop, lines, market, rid, toPickup) {
    if (!Array.isArray(lines) || lines.length < 1 || lines.length > 30) return fail("bad_request", "السلة فارغة أو غير صحيحة");
    const items = {}, animals = {};
    for (const l of lines) {
      if (!l || !isInt(l.qty)) return fail("bad_request", "طلب غير صحيح");
      if (l.kind === "animal") { if (!own(ANIMALS, l.type)) return fail("bad_request", "نوع الحيوان غير معروف"); animals[l.type] = (animals[l.type] ?? 0) + l.qty; }
      else if (l.kind === "item") { if (!own(ITEMS, l.id)) return fail("bad_request", "عنصر غير معروف"); items[l.id] = (items[l.id] ?? 0) + l.qty; }
      else return fail("bad_request", "طلب غير صحيح");
    }
    if (Object.values(animals).reduce((a, n) => a + n, 0) > LIMITS.pickupAnimalSlots) return fail("pickup_full", "عدد الحيوانات أكبر من سعة منطقة الاستلام");
    const work = { money: w.money, inv: { ...w.inv }, farm: structuredClone(w.farm) };
    if (seenRid(work.farm, rid)) return fail("dup", "تمت معالجة هذا الطلب مسبقاً");
    const recorded = [], deferred = { quote: (a, b, c) => market.quote(a, b, c), record: (id, q) => recorded.push([id, q]) };
    let total = 0;
    for (const [id, qty] of Object.entries(items)) {
      const r = buyItem(work, shop, id, qty, deferred, null, toPickup);
      if (!r.ok) return fail(r.code, `${ITEMS[id].name}: ${r.message}`);
      total += r.total;
    }
    for (const [type, qty] of Object.entries(animals)) {
      for (let i = 0; i < qty; i++) { const r = buyAnimal(work, type, null); if (!r.ok) return fail(r.code, `${ANIMALS[type].name}: ${r.message}`); total += r.total; }
    }
    w.money = work.money; w.inv = work.inv; w.farm = work.farm;
    for (const [id, q] of recorded) market.record(id, q);
    return { ok: true, total, message: `تمت عملية الشراء بمبلغ ${total} دينار` };
  }

  // ---------- استلام المنتجات المشتراة ----------
  function claimItem(w, itemId, qty) {
    const e = own(w.farm.items, itemId) ? w.farm.items[itemId] : null;
    if (!e || !isInt(qty)) return fail("bad_request", "طلب غير صحيح");
    const n = Math.min(qty, remaining(e), maxFit(w.inv, itemId, Math.min(qty, remaining(e))));
    if (n < 1) return fail("full", "الحقيبة ممتلئة");
    addItem(w.inv, itemId, n);
    e.claimed += n;
    if (remaining(e) === 0) delete w.farm.items[itemId];
    return { ok: true, claimed: n, message: n < qty ? `استلمت ${n} فقط (الحقيبة لا تتسع للباقي)` : `استلمت ${n} × ${ITEMS[itemId].name}` };
  }

  // ---------- SELL AREA ----------
  function sellPut(w, itemId, qty) {
    if (!own(ITEMS, itemId) || !isInt(qty)) return fail("bad_request", "طلب غير صحيح");
    if (!SELLABLE_KINDS.has(ITEMS[itemId].kind)) return fail("not_sellable", "لا يمكن وضع هذا العنصر في منطقة البيع");
    if ((w.inv[itemId] ?? 0) < qty) return fail("missing", "لا تملك هذه الكمية");
    if (sellAreaUnits(w.farm) + qty > LIMITS.maxSellAreaUnits) return fail("area_full", "منطقة البيع ممتلئة");
    removeItem(w.inv, itemId, qty);
    w.farm.sellArea[itemId] = (w.farm.sellArea[itemId] ?? 0) + qty;
    return { ok: true, message: `وضعت ${qty} × ${ITEMS[itemId].name} في منطقة البيع` };
  }
  function sellRemove(w, itemId, qty) {
    const have = own(w.farm.sellArea, itemId) ? w.farm.sellArea[itemId] : 0;
    if (!isInt(qty) || have < 1) return fail("bad_request", "طلب غير صحيح");
    const n = Math.min(qty, have, maxFit(w.inv, itemId, Math.min(qty, have)));
    if (n < 1) return fail("full", "الحقيبة ممتلئة");
    addItem(w.inv, itemId, n);
    w.farm.sellArea[itemId] = have - n;
    if (w.farm.sellArea[itemId] === 0) delete w.farm.sellArea[itemId];
    return { ok: true, message: `أعدت ${n} × ${ITEMS[itemId].name} إلى الحقيبة` };
  }
  // selection: [{id, qty}] — لا يُباع إلا ما حدّده اللاعب
  function sellConfirm(w, selection, market, rid) {
    if (!Array.isArray(selection) || selection.length < 1 || selection.length > 50) return fail("bad_request", "لم تحدد منتجات للبيع");
    const want = {};
    for (const s of selection) {
      if (!s || !own(ITEMS, s.id) || !isInt(s.qty)) return fail("bad_request", "طلب غير صحيح");
      want[s.id] = (want[s.id] ?? 0) + s.qty;
    }
    for (const [id, n] of Object.entries(want)) {
      if (!own(w.farm.sellArea, id) || w.farm.sellArea[id] < n) return fail("missing", "كمية غير موجودة في منطقة البيع");
    }
    if (seenRid(w.farm, rid)) return fail("dup", "تمت معالجة هذا الطلب مسبقاً");
    let total = 0;
    for (const [id, n] of Object.entries(want)) total += market.quote(id, n, "sell");
    if (w.money + total > MAX_MONEY) return fail("max_money", "تجاوزت الحد الأقصى للرصيد");
    for (const [id, n] of Object.entries(want)) {
      w.farm.sellArea[id] -= n;
      if (w.farm.sellArea[id] === 0) delete w.farm.sellArea[id];
      market.record(id, -n);
    }
    w.money += total;
    return { ok: true, total, message: `بعت المنتجات المحددة وحصلت على ${total} دينار` };
  }

  // ---------- الجهاز اللوحي: قوائم الأقسام الثلاثة ----------
  function listing(shop, w, market) {
    const f = w.farm, meta = {};
    const m = (id) => { const it = ITEMS[id]; if (it && !meta[id]) meta[id] = { name: it.name, icon: it.icon, kind: it.kind, desc: it.desc, base: it.base }; return id; };
    return {
      meta,
      buy: {
        items: shop.sells.map((id) => ({ id: m(id), price: market.buyPrice(id), v: market.pressureOf(id) })),
        animals: Object.entries(ANIMALS).map(([type, a]) => ({ type, name: a.name, price: a.price, info: a.info, sex: a.sex })),
      },
      sell: Object.entries(f.sellArea).map(([id, qty]) => ({
        id: m(id), qty, unit: market.sellPrice(id), total: market.quote(id, qty, "sell"), v: market.pressureOf(id),
      })),
      pickup: {
        items: Object.entries(f.items).map(([id, e]) => ({ id: m(id), available: e.bought, claimed: e.claimed, remaining: remaining(e) })),
        held: f.held || null, animals: f.animals.map((a) => AN.describe(a, clock())),
        eggs: f.eggs.map((e) => ({ id: e.id, x: e.x, z: e.z })),
        meat: f.meat,
        boxes: f.boxes ?? [],
        tools: f.dropped ?? [],
        cargo: Object.fromEntries(Object.entries(f.cargo ?? {}).map(([id, l]) => [id, l.map((a) => a.type)])),
      },
      objects: f.objects.map((o) => AN.needs.describeObject(o)),
      carry: { water: +f.bucketWater.toFixed(2), cap: d.animalCfg.objects.water_bucket.capacity, milk: +f.bucketMilk.toFixed(2), milkType: f.bucketMilkType, hand: f.hand },
    };
  }

  // ---------- جمع البيض (يجب أن يكون اللاعب قرب البيضة) ----------
  function collectEgg(w, eggId) {
    const e = w.farm.eggs.find((x) => x.id === eggId); if (!e) return fail("bad_request", "لا توجد بيضة بهذا المعرف");
    const p = worldOf(d.layout, e.x, e.z);
    if (!w.pos || Math.hypot(w.pos.x - p.x, w.pos.z - p.z) > 3.5) return fail("far", "اقترب من البيضة");
    if (!canAdd(w.inv, "egg", 1)) return fail("full", "الحقيبة ممتلئة");
    addItem(w.inv, "egg", 1); AN.collectEgg(w.farm, eggId);
    return { ok: true, message: "جمعت بيضة" };
  }
  // ---------- المرحلة 3: وضع حافظة الماء وكيس العلف في العالم + تعبئة/رفع الحافظة ----------
  // w.zoneOf(x,z) => "pickup" | "farm" | null (يقرّره الخادم: داخل حظيرة الاستلام أو داخل أرض يملكها اللاعب)، w.blockedAt(x,z) => هل المكان داخل مبنى/جدار
  const OB = d.animalCfg.objects, dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
  function placeObject(w, itemId, x, z, yaw, rid) {
    const type = own(ITEM_TO_OBJECT, itemId) ? ITEM_TO_OBJECT[itemId] : null;
    if (!type || !Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 5000 || Math.abs(z) > 5000) return fail("bad_request", "طلب غير صحيح");
    if (!w.pos || dist2(w.pos.x, w.pos.z, x, z) > OB.placeRange) return fail("far", "المكان بعيد عنك، اقترب أكثر");
    if ((w.inv[itemId] ?? 0) < 1) return fail("missing", "لا تملك هذا العنصر في حقيبتك");
    if (w.farm.hand && w.farm.hand !== itemId) return fail("hand_busy", `في يدك ${HOLDABLE[w.farm.hand]}: أفلتها أولاً (يد واحدة)`);
    if (seenRid(w.farm, rid)) return fail("dup", "تمت معالجة هذا الطلب مسبقاً");
    const where = w.zoneOf ? w.zoneOf(x, z) : null;
    if (!where) return fail("place_zone", "ضعه داخل حظيرة الاستلام أو داخل أرضك فقط");
    if (w.blockedAt && w.blockedAt(x, z)) return fail("place_blocked", "المكان مشغول بمبنى أو جدار، اختر مكاناً آخر");
    if (w.farm.objects.some((o) => dist2(o.x, o.z, x, z) < OB.minGap)) return fail("place_blocked", "يوجد شيء آخر في هذا المكان، ابتعد قليلاً");
    if (type === "water_bucket" && w.farm.bucketMilk > 0.05) return fail("bucket_milk", "في دلوك حليب: أفرغه في الدلو الكبير أولاً");
    const LIM = { water_tank: [OB.limits.maxTanks, "الحافظات"], water_bucket: [OB.limits.maxBuckets, "الدلاء"], milk_can: [OB.limits.maxCans, "الدلاء الكبيرة"], feed: [OB.limits.maxFeed, "أكياس العلف"] }[type];
    if (w.farm.objects.filter((o) => o.type === type).length >= LIM[0]) return fail("limit", `وصلت للحد الأقصى من ${LIM[1]} الموضوعة`);
    removeItem(w.inv, itemId, 1);
    const level = type === "water_bucket" ? w.farm.bucketWater : undefined;                 // الدلو الموضوع يحمل ما كان فيه من ماء
    if (type === "water_bucket") w.farm.bucketWater = 0;
    const o = AN.needs.newObject(type, { x: +x.toFixed(2), z: +z.toFixed(2), yaw: Number.isFinite(yaw) ? +yaw.toFixed(3) : 0, where, level });
    w.farm.objects.push(o);
    if (w.farm.hand === itemId) w.farm.hand = null;                                   // وضعتَ ما في يدك على الأرض
    return { ok: true, object: o, message: type === "water_tank" ? "وضعت حافظة الماء — اقترب منها لتعبئتها" : type === "water_bucket" ? "وضعت الدلو — اصبّ فيه الماء لتشرب منه الحيوانات" : type === "milk_can" ? "وضعت الدلو الكبير — أفرغ فيه حليب دلوك الصغير" : "وضعت العلف على الأرض — ستأكل منه الحيوانات تلقائياً" };
  }
  function objectNear(w, id, type) {
    const o = w.farm.objects.find((x) => x.id === id && x.type === type); if (!o) return [null, fail("bad_request", "العنصر غير موجود")];
    if (!w.pos || dist2(w.pos.x, w.pos.z, o.x, o.z) > OB.interactRange + 1) return [null, fail("far", "اقترب من الحافظة أولاً")];
    return [o, null];
  }
  function fillTank(w, id) {
    const [o, err] = objectNear(w, id, "water_tank"); if (err) return err;
    const cap = AN.needs.capacityOf("water_tank"), add = cap - o.level;
    if (add < 0.05) return fail("full", "الحافظة ممتلئة");
    o.level = cap;
    return { ok: true, added: add, message: `عبّأت الحافظة بالماء (+${Math.round(add)} لتر)` };
  }
  function pickupTank(w, id) {
    const o = w.farm.objects.find((x) => x.id === id && (x.type === "water_tank" || x.type === "water_bucket" || x.type === "milk_can")); if (!o) return fail("bad_request", "العنصر غير موجود");
    const [, err] = objectNear(w, id, o.type); if (err) return err;
    const item = o.type === "water_tank" ? "water_tank" : o.type === "milk_can" ? "milk_bucket_large" : "milk_bucket_small";
    if (o.type === "milk_can" && o.level > 0.05) return fail("not_empty", "خذ الحليب من الدلو الكبير أولاً (إلى الحقيبة) ثم ارفعه");
    if (o.type === "water_bucket" && o.level > 0.05 && w.farm.bucketMilk > 0.05) return fail("bucket_milk", "في دلوك حليب: أفرغه أولاً ثم ارفع دلو الماء");
    if (!canAdd(w.inv, item, 1)) return fail("full", "الحقيبة ممتلئة");
    addItem(w.inv, item, 1); w.farm.objects.splice(w.farm.objects.indexOf(o), 1);
    if (o.type === "water_bucket") w.farm.bucketWater = Math.min(OB.water_bucket.capacity, w.farm.bucketWater + o.level);   // يعود ماؤه إلى دلوك
    return { ok: true, message: o.type === "water_tank" ? "رفعت الحافظة إلى الحقيبة (يُفرَّغ ما فيها من ماء)" : o.type === "milk_can" ? "رفعت الدلو الكبير إلى الحقيبة" : "رفعت الدلو إلى الحقيبة" };
  }
  // ملء الدلو الذي تحمله من الحافظة (تنقص الحافظة بقدر ما أخذ الدلو)
  function fillBucket(w, id) {
    const [o, err] = objectNear(w, id, "water_tank"); if (err) return err;
    if ((w.inv.milk_bucket_small ?? 0) < 1) return fail("no_bucket", "تحتاج دلواً في حقيبتك (اشتره من المتجر)");
    { const nh = needHand(w, "milk_bucket_small"); if (nh) return nh; }
    if (w.farm.bucketMilk > 0.05) return fail("bucket_milk", "في دلوك حليب: أفرغه في الدلو الكبير أولاً");
    const cap = OB.water_bucket.capacity, room = cap - w.farm.bucketWater;
    if (room < 0.05) return fail("full", "دلوك ممتلئ");
    if (o.level < 0.05) return fail("empty", "الحافظة فارغة، عبّئها أولاً");
    const take = Math.min(room, o.level); o.level -= take; w.farm.bucketWater += take;
    return { ok: true, taken: take, message: `ملأت الدلو بالماء (${Math.round(w.farm.bucketWater)}/${cap} لتر)` };
  }
  // صب ماء الدلو الذي تحمله في دلو موضوع على الأرض
  function pourBucket(w, id) {
    const [o, err] = objectNear(w, id, "water_bucket"); if (err) return err;
    if ((w.inv.milk_bucket_small ?? 0) < 1) return fail("no_bucket", "تحتاج دلواً تحمله في حقيبتك");
    { const nh = needHand(w, "milk_bucket_small"); if (nh) return nh; }
    if (w.farm.bucketWater < 0.05) return fail("empty", "دلوك فارغ، املأه من الحافظة أولاً");
    const cap = OB.water_bucket.capacity, room = cap - o.level; if (room < 0.05) return fail("full", "الدلو الموضوع ممتلئ");
    const put = Math.min(room, w.farm.bucketWater); o.level += put; w.farm.bucketWater -= put;
    return { ok: true, added: put, message: `صببت الماء في الدلو (+${Math.round(put)} لتر)` };
  }
  // محاكاة الزمن للمزرعة (تُستدعى عند أي رسالة متجر وعند الدخول وكل فترة)؛ تُعيد الأحداث
  function tick(extra, now = clock()) { const f = farmOf(extra); return f.animals.length || f.eggs.length ? AN.simulate(f, now) : (f.lastSim = now, []); }

  // ---------- موزّع الرسائل ----------
  function handle(msg, w, shop, market) {
    const rid = msg.rid;
    if (w.farm.hand && (w.inv[w.farm.hand] ?? 0) < 1) w.farm.hand = null;            // الأداة لم تعد معه (وُضعت أو بيعت)
    if (msg.t === "store.hold" && msg.item != null && w.farm.boxes?.some((b) => b.carried)) return fail("hands", "ضع ما تحمله أولاً");
    if (MONEY_OPS.has(msg.t) && (typeof rid !== "string" || !rid || rid.length > 64)) return fail("bad_request", "طلب غير صالح، حدّث الصفحة");
    switch (msg.t) {
      case "store.hold": {                                                              // إمساك أداة من الحقيبة أو إفلاتها (item: null)
        if (msg.item == null) { const had = w.farm.hand; w.farm.hand = null; return { ok: true, silent: !had, message: had ? `أفلتَّ ${HOLDABLE[had]}` : "" }; }
        if (!own(HOLDABLE, msg.item)) return fail("bad_request", "لا يمكن إمساك هذا العنصر");
        if ((w.inv[msg.item] ?? 0) < 1) return fail("missing", "هذه الأداة ليست في حقيبتك");
        w.farm.hand = msg.item; return { ok: true, message: `أمسكتَ ${HOLDABLE[msg.item]}` };
      }
      case "store.open": return { ok: true, silent: true };
      case "store.grab": case "store.release": return moveAnimal(msg, w, AN, d.layout);
      case "store.milk": return milkAnimal(msg, w, AN, d.layout, clock());
      case "store.pourMilk": return pourMilk(msg, w, AN, OB);
      case "store.takeMilk": return takeMilk(msg, w, AN, OB, canAdd, addItem);
      case "store.dumpMilk": return dumpMilk(w);
      case "store.shear": return shearAnimal(msg, w, AN, d.layout, clock());
      case "store.dropTool": {
        const item = msg.item ?? w.farm.hand, list = (w.farm.dropped ??= []);
        if (!own(w.inv, item) || !(w.inv[item] > 0)) return fail("hands", "يدك فارغة");
        if (list.length >= 32) return fail("full", "على الأرض أدوات كثيرة");
        if (item === "milk_bucket_small" && w.inv[item] === 1 && (w.farm.bucketWater > 0.05 || w.farm.bucketMilk > 0.05)) return fail("bucket_full", "أفرغ الدلو قبل إفلاته");
        if (--w.inv[item] === 0) delete w.inv[item];
        list.push({ id: randomUUID(), item, ...spot(d.layout, w.pos, msg, { x: 0.8, z: 0 }) });
        if (w.farm.hand === item) w.farm.hand = null;
        return { ok: true, message: "أفلتّها، المسها لالتقاطها" };
      }
      case "store.grabTool": {
        const list = w.farm.dropped ?? [], i = list.findIndex((t) => t.id === msg.id), t = list[i];
        if (!t) return fail("bad_request", "غير موجودة");
        const p = worldOf(d.layout, t.x, t.z);
        if (Math.hypot(w.pos.x - p.x, w.pos.z - p.z) > 3.5) return fail("far", "اقترب منها");
        if (w.farm.boxes?.some((b) => b.carried)) return fail("hands", "ضع ما تحمله أولاً");
        if (!canAdd(w.inv, t.item, 1)) return fail("full", "الحقيبة ممتلئة");
        addItem(w.inv, t.item, 1); list.splice(i, 1); if (!BIG.includes(t.item)) w.farm.hand = t.item;
        return { ok: true, message: "التقطتها" };
      }
      case "store.cargo": return cargoOp(msg, w, d.layout);
      case "store.box": return boxOp(msg, w, d.layout, clock(), randomUUID);
      case "store.shoot": return shoot(msg, w, AN, d.layout, clock());
      case "store.butcher": return butcher(msg, w, AN, d.layout, clock());
      case "store.collectMeat": return collectMeat(msg, w, d.layout, canAdd, addItem);
      case "store.collectEgg": return collectEgg(w, msg.egg);
      case "store.place": return placeObject(w, msg.item, Number(msg.x), Number(msg.z), Number(msg.yaw), rid);
      case "store.fill": return fillTank(w, msg.obj);
      case "store.objPickup": return pickupTank(w, msg.obj);
      case "store.fillBucket": return fillBucket(w, msg.obj);
      case "store.pour": return pourBucket(w, msg.obj);
      case "store.buy": return buyItem(w, shop, msg.item, msg.qty, market, rid);
      case "store.checkout": return checkout(w, shop, msg.lines, market, rid, msg.toPickup === true);
      case "store.buyAnimal": return buyAnimal(w, msg.type, rid);
      case "store.claim": return claimItem(w, msg.item, msg.qty);
      case "store.sellPut": return sellPut(w, msg.item, msg.qty);
      case "store.sellRemove": return sellRemove(w, msg.item, msg.qty);
      case "store.sellConfirm": return sellConfirm(w, msg.selection, market, rid);
      default: return fail("bad_request", "طلب غير معروف");
    }
  }

  registerItems();
  return { tick, animal: AN, placeObject, fillTank, pickupTank, fillBucket, pourBucket, checkout, registerItems, applyToShops, sanitizeFarm, farmOf, listing, handle, buyItem, buyAnimal, claimItem, sellPut, sellRemove, sellConfirm };
}
