import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createStoreSystem, ANIMALS, LIMITS, loadAnimalConfig } from "../store_system.mjs";

// نسخة مطابقة لمنطق server.mjs (def/canAdd/addItem/removeItem/Market) لاختبار الوحدة بمعزل عن الشبكة
const def = (id, name, kind, base, stack, icon, desc) => [id, { id, name, kind, base, stack, icon, desc }];
const ITEMS = Object.fromEntries([def("axe", "فأس", "tool", 60, 1, "", ""), def("bucket", "دلو ماء", "irrigation", 25, 1, "", "")]);
const INV_SLOTS = 30, MAX_MONEY = 1e9;
const stacksOf = (inv) => Object.entries(inv).reduce((s, [id, n]) => s + Math.ceil(n / (ITEMS[id]?.stack ?? 1)), 0);
const canAdd = (inv, id, qty) => !!ITEMS[id] && Number.isInteger(qty) && qty >= 1 && stacksOf({ ...inv, [id]: (inv[id] ?? 0) + qty }) <= INV_SLOTS;
const addItem = (inv, id, qty) => { if (!canAdd(inv, id, qty)) return false; inv[id] = (inv[id] ?? 0) + qty; return true; };
const removeItem = (inv, id, qty) => { if (!Number.isInteger(qty) || qty < 1 || (inv[id] ?? 0) < qty) return false; inv[id] -= qty; if (!inv[id]) delete inv[id]; return true; };
class Market {
  p = new Map();
  pressure(id) { return this.p.get(id) ?? 0; }
  mult(id) { return Math.min(1.6, Math.max(0.6, 1 + this.pressure(id) * 0.01)); }
  record(id, q) { this.p.set(id, this.pressure(id) + q); }
  quote(id, qty, side) { const base = ITEMS[id].base, sign = side === "buy" ? 1 : -1; let v = this.pressure(id), t = 0;
    for (let i = 0; i < qty; i++) { const m = Math.min(1.6, Math.max(0.6, 1 + v * 0.01)); t += side === "buy" ? Math.max(1, Math.round(base * m)) : Math.max(1, Math.floor(base * m * 0.5)); v += sign; } return t; }
  pressureOf(id) { return this.pressure(id); }
  buyPrice(id) { return Math.max(1, Math.round(ITEMS[id].base * this.mult(id))); }
  sellPrice(id) { return Math.max(1, Math.floor(ITEMS[id].base * this.mult(id) * 0.5)); }
}
const SHOPS = [{ id: "farm", name: "x", sells: ["axe", "bucket"], buys: ["tool"] }, { id: "build", name: "y", sells: [], buys: [] }];
const _root = new URL("..", import.meta.url).pathname, animalCfg = loadAnimalConfig(_root + "animal_config.json", {}), layout = JSON.parse((await import("node:fs")).readFileSync(_root + "store_layout.json", "utf8"));
const S = createStoreSystem({ ITEMS, def, canAdd, addItem, removeItem, MAX_MONEY, randomUUID, animalCfg, layout });
const shop = S.applyToShops(SHOPS);
const legacySells = [...SHOPS[0].sells];
const mk = (money = 5000, inv = {}, farm) => ({ money, inv, farm: S.sanitizeFarm(farm) });
let n = 0; const rid = () => "r" + ++n;
const T = [];
const test = (name, fn) => T.push([name, fn]);

test("المتجر المدمج: الاسم والعناصر الجديدة وبقاء متجر البناء كما هو", () => {
  assert.equal(shop.name, "FARM & ANIMAL SUPPLY STORE");
  for (const id of ["shears", "butcher_knife", "milk_bucket_small", "milk_bucket_large", "water_tank", "feed_bag"]) assert.ok(shop.sells.includes(id), id);
  assert.ok(shop.sells.includes("axe") && shop.buys.includes("product"));
  assert.equal(SHOPS[1].sells.length, 0);
  assert.deepEqual(SHOPS[0].sells, ["axe", "bucket"]); // المتجر القديم لم تتغير قائمته (توافق العميل)
  assert.equal(SHOPS[0].name, "FARM & ANIMAL SUPPLY STORE");
});
test("شراء عادي: خصم المبلغ مرة واحدة وإضافة للحقيبة", () => {
  const w = mk(), m = new Market(); const r = S.buyItem(w, shop, "shears", 1, m, rid());
  assert.ok(r.ok); assert.equal(w.inv.shears, 1); assert.equal(w.money, 5000 - r.total); assert.equal(Object.keys(w.farm.items).length, 0);
});
test("الحقيبة ممتلئة: لا يُلغى الشراء بل يذهب الفائض لمساحة الاستلام", () => {
  const inv = {}; for (let i = 0; i < 29; i++) { ITEMS["x" + i] ??= { id: "x" + i, name: "x", kind: "tool", base: 1, stack: 1 }; inv["x" + i] = 1; }
  const w = mk(5000, inv), m = new Market(); const r = S.buyItem(w, shop, "feed_bag", 25, m, rid());
  assert.ok(r.ok); assert.equal(r.toBag, 20); assert.equal(r.toPickup, 5);
  assert.equal(w.inv.feed_bag, 20); assert.equal(w.farm.items.feed_bag.bought, 5); assert.equal(w.money, 5000 - r.total);
});
test("استلام جزئي: يستلم ما يتسع له ويبقى الباقي", () => {
  const w = mk(5000, {}, { items: { shears: { bought: 3, claimed: 0 } } });
  // املأ الحقيبة إلا خانة واحدة
  for (let i = 0; i < 29; i++) { ITEMS["y" + i] ??= { id: "y" + i, name: "y", kind: "tool", base: 1, stack: 1 }; w.inv["y" + i] = 1; }
  const r = S.claimItem(w, "shears", 3); assert.ok(r.ok); assert.equal(r.claimed, 1); assert.equal(w.farm.items.shears.claimed, 1);
  assert.equal(S.claimItem(w, "shears", 1).code, "full"); // لا يتجاوز سعة الحقيبة أبداً
});
test("شراء مكرر بنفس rid لا يخصم مرتين", () => {
  const w = mk(), m = new Market(), id = rid();
  assert.ok(S.buyItem(w, shop, "shears", 1, m, id).ok);
  const before = w.money; assert.equal(S.buyItem(w, shop, "shears", 1, m, id).code, "dup"); assert.equal(w.money, before);
});
test("رصيد غير كافٍ أو عنصر لا يبيعه المتجر لا يغيّر شيئاً", () => {
  const w = mk(10), m = new Market();
  assert.equal(S.buyItem(w, shop, "water_tank", 1, m, rid()).code, "money");
  assert.equal(S.buyItem(w, shop, "wood", 1, m, rid()).code, "bad_request");
  assert.equal(w.money, 10); assert.deepEqual(w.inv, {});
});
test("شراء حيوان: يظهر في منطقة الاستلام بمعرّف فريد وخانة، ولا يظهر عند الفشل", () => {
  const w = mk(); const a = S.buyAnimal(w, "cow", rid()), b = S.buyAnimal(w, "cow", rid());
  assert.ok(a.ok && b.ok); assert.notEqual(a.animal.id, b.animal.id); assert.notEqual(a.animal.slot, b.animal.slot);
  assert.equal(w.money, 5000 - 2400); assert.equal(a.animal.where, "pickup");
  const poor = mk(100); assert.equal(S.buyAnimal(poor, "bull", rid()).code, "money"); assert.equal(poor.farm.animals.length, 0); assert.equal(poor.money, 100);
  assert.equal(S.buyAnimal(mk(), "dragon", rid()).code, "bad_request");
});
test("شراء الحيوان لا يتكرر بإعادة إرسال الطلب (rid) ويُحفظ بعد إعادة التحميل", () => {
  const w = mk(), id = rid(); S.buyAnimal(w, "hen", id); const dup = S.buyAnimal(w, "hen", id); assert.equal(dup.code, "dup");
  const saved = JSON.parse(JSON.stringify(w.farm)); const w2 = mk(w.money, {}, saved);
  assert.equal(w2.farm.animals.length, 1); assert.equal(w2.farm.animals[0].id, w.farm.animals[0].id);
  assert.equal(S.buyAnimal(w2, "hen", id).code, "dup"); // حتى بعد إعادة التحميل
});
test("امتلاء منطقة الاستلام يمنع الدفع", () => {
  const w = mk(1e6); for (let i = 0; i < LIMITS.pickupAnimalSlots; i++) assert.ok(S.buyAnimal(w, "hen", rid()).ok);
  const m = w.money; assert.equal(S.buyAnimal(w, "hen", rid()).code, "pickup_full"); assert.equal(w.money, m);
});
test("منطقة البيع: وضع المنتجات لا يبيعها، والأدوات لا تُقبل", () => {
  const w = mk(5000, { egg: 10, axe: 1 }); assert.ok(S.sellPut(w, "egg", 6).ok);
  assert.equal(w.farm.sellArea.egg, 6); assert.equal(w.inv.egg, 4); assert.equal(w.money, 5000);
  assert.equal(S.sellPut(w, "axe", 1).code, "not_sellable"); assert.equal(S.sellPut(w, "egg", 99).code, "missing");
});
test("تأكيد البيع: يُباع المحدد فقط وتبقى البقية وتُضاف الأموال", () => {
  const w = mk(0, { egg: 10, wool: 5 }), m = new Market(); S.sellPut(w, "egg", 10); S.sellPut(w, "wool", 5);
  const r = S.sellConfirm(w, [{ id: "egg", qty: 4 }], m, rid());
  assert.ok(r.ok); assert.equal(w.farm.sellArea.egg, 6); assert.equal(w.farm.sellArea.wool, 5); assert.equal(w.money, r.total); assert.equal(r.total, new Market().quote("egg", 4, "sell")); assert.ok(r.total > 0);
  assert.equal(S.sellConfirm(w, [{ id: "egg", qty: 7 }], m, rid()).code, "missing"); // أكثر من الموجود
  assert.equal(S.sellConfirm(w, [], m, rid()).code, "bad_request");
});
test("البيع المكرر بنفس rid لا يضيف مالاً مرتين", () => {
  const w = mk(0, { egg: 4 }), m = new Market(), id = rid(); S.sellPut(w, "egg", 4);
  assert.ok(S.sellConfirm(w, [{ id: "egg", qty: 2 }], m, id).ok); const money = w.money;
  assert.equal(S.sellConfirm(w, [{ id: "egg", qty: 2 }], m, id).code, "dup"); assert.equal(w.money, money);
});
test("إزالة منتج من منطقة البيع لا تؤثر على غيره، وتحترم سعة الحقيبة", () => {
  const w = mk(0, { egg: 3, wool: 3 }); S.sellPut(w, "egg", 3); S.sellPut(w, "wool", 3);
  assert.ok(S.sellRemove(w, "egg", 3).ok); assert.equal(w.farm.sellArea.wool, 3); assert.equal(w.inv.egg, 3);
});
test("قائمة الجهاز اللوحي: الأقسام الثلاثة تعكس الحالة الحقيقية", () => {
  const w = mk(5000, { egg: 4 }), m = new Market(); S.buyAnimal(w, "ewe", rid()); S.sellPut(w, "egg", 4); S.buyItem(w, shop, "feed_bag", 1, m, rid());
  const L = S.listing(shop, w, m);
  assert.equal(L.buy.animals.length, 8); assert.ok(L.buy.items.some((x) => x.id === "shears"));
  assert.deepEqual(L.sell.map((x) => [x.id, x.qty, x.unit * x.qty === x.total || x.total > 0]), [["egg", 4, true]]);
  assert.equal(L.pickup.animals.length, 1); assert.equal(L.pickup.animals[0].type, "ewe");
});
test("sanitizeFarm يتجاهل بيانات تالفة ولا ينهار", () => {
  const f = S.sanitizeFarm({ items: { egg: { bought: -3, claimed: 0 }, nope: { bought: 2, claimed: 0 } }, sellArea: { egg: "9", wool: 2.5 }, animals: [{ id: 5, type: "cow" }, { id: "a", type: "ghost" }, { id: "ok", type: "bull", where: "x" }] });
  assert.deepEqual(f.items, {}); assert.deepEqual(f.sellArea, {}); assert.equal(f.animals.length, 1); assert.equal(f.animals[0].where, "pickup");
  assert.doesNotThrow(() => S.sanitizeFarm(null)); assert.doesNotThrow(() => S.sanitizeFarm("x"));
});
test("لاعبان منفصلان: لا تشارك أي حالة (لا استيلاء على منتجات الغير)", () => {
  const a = mk(5000, { egg: 5 }), b = mk(5000); S.sellPut(a, "egg", 5);
  assert.equal(b.farm.sellArea.egg, undefined); assert.equal(S.sellConfirm(b, [{ id: "egg", qty: 1 }], new Market(), rid()).code, "missing");
});
test("بيانات اللاعب القديمة بلا farm تعمل كما هي", () => {
  const extra = { worldVersion: 2 }; const f = S.farmOf(extra); assert.ok(Number.isFinite(f.needsSince) && f.needsSince > 0, "needsSince"); assert.deepEqual(f, { items: {}, animals: [], eggs: [], meat: [], objects: [], hand: null, bucketWater: 0, bucketMilk: 0, bucketMilkType: null, lastMilkAt: 0, lastSim: 0, needsSince: f.needsSince, sellArea: {}, rids: [] }); assert.equal(extra.farm, f);
});

test("السلة: شراء أدوات وحيوانات معاً في عملية واحدة وتُخصم مرة واحدة", () => {
  const w = mk(), m = new Market(); const r = S.checkout(w, shop, [{ kind: "item", id: "shears", qty: 2 }, { kind: "animal", type: "hen", qty: 3 }, { kind: "item", id: "shears", qty: 1 }], m, rid());
  assert.ok(r.ok, r.message); assert.equal(w.inv.shears, 3); assert.equal(w.farm.animals.length, 3); assert.equal(w.money, 5000 - r.total);
  assert.equal(new Set(w.farm.animals.map((a) => a.id)).size, 3);
});
test("السلة: كل شيء أو لا شيء — فشل عنصر واحد لا يغيّر الرصيد ولا السوق", () => {
  const w = mk(300), m = new Market(), before = JSON.stringify(w), pr = m.pressureOf("shears");
  const r = S.checkout(w, shop, [{ kind: "item", id: "shears", qty: 1 }, { kind: "animal", type: "cow", qty: 1 }], m, rid());
  assert.equal(r.code, "money"); assert.equal(JSON.stringify(w), before); assert.equal(m.pressureOf("shears"), pr);
});
test("السلة: لا تتكرر بنفس rid، وترفض سلة فارغة أو عناصر غير معروفة", () => {
  const w = mk(), m = new Market(), id = rid(), lines = [{ kind: "item", id: "feed_bag", qty: 2 }];
  assert.ok(S.checkout(w, shop, lines, m, id).ok); const money = w.money;
  assert.equal(S.checkout(w, shop, lines, m, id).code, "dup"); assert.equal(w.money, money);
  assert.equal(S.checkout(w, shop, [], m, rid()).code, "bad_request"); assert.equal(S.checkout(w, shop, [{ kind: "item", id: "nope", qty: 1 }], m, rid()).code, "bad_request");
  assert.equal(S.checkout(w, shop, [{ kind: "animal", type: "hen", qty: 13 }], m, rid()).code, "pickup_full");
});
test("ترحيل بيانات المرحلة 1: الحيوانات المشتراة سابقاً تبقى بمعرّفها ومكانها وتصبح بالغة", () => {
  const f = S.sanitizeFarm({ animals: [{ id: "old-cow", type: "cow", sex: "f", where: "pickup", slot: 3, boughtAt: 123 }, { id: "old-hen", type: "hen", sex: "f", where: "pickup", slot: 4 }] });
  assert.deepEqual(f.animals.map((a) => [a.id, a.type, a.slot]), [["old-cow", "cow", 3], ["old-hen", "hen", 4]]);
  assert.ok(f.animals.every((a) => S.animal.isAdult(a, Date.now())), "legacy animals must be adult");
});
test("شراء الحيوان ينشئ سجلاً بالغاً بعمر ومرحلة وحالة، وlisting يصف المرحلة والعمر", () => {
  const w = mk(), m = new Market(); S.buyAnimal(w, "hen", rid()); const L2 = S.listing(shop, w, m).pickup.animals[0];
  assert.equal(L2.stage, "adult"); assert.ok(L2.mat > 0 && L2.age >= L2.mat); assert.equal(L2.pregnant, false); assert.ok(w.farm.lastSim > 0);
});
test("جمع البيض: يلزم القرب من البيضة، وتدخل الحقيبة، ولا تُجمع مرتين، ولا تُجمع والحقيبة ممتلئة", () => {
  const P = layout.animalPen, mkw = () => { const w = mk(); w.farm.eggs.push({ id: "e1", hen: "h", where: "pickup", laidAt: 1, fertile: false, hatchAt: 0, x: (P.x0 + P.x1) / 2, z: 0 }); return w; };
  const yaw = layout.root.yaw, c = Math.round(Math.cos(yaw)), s2 = Math.round(Math.sin(yaw)), wp = (lx, lz) => ({ x: layout.root.x + lx * c + lz * s2, z: layout.root.z - lx * s2 + lz * c });
  const w = mkw(); const egg = w.farm.eggs[0], p = wp(egg.x, egg.z);
  w.pos = { x: p.x + 20, z: p.z }; assert.equal(S.handle({ t: "store.collectEgg", egg: "e1" }, w, shop, new Market()).code, "far"); assert.equal(w.farm.eggs.length, 1);
  w.pos = { x: p.x + 1, z: p.z }; const r = S.handle({ t: "store.collectEgg", egg: "e1" }, w, shop, new Market()); assert.ok(r.ok); assert.equal(w.inv.egg, 1); assert.equal(w.farm.eggs.length, 0);
  assert.equal(S.handle({ t: "store.collectEgg", egg: "e1" }, w, shop, new Market()).code, "bad_request");
  const f = mkw(); f.pos = { x: p.x, z: p.z }; for (let i = 0; i < 29; i++) { ITEMS["z" + i] ??= { id: "z" + i, name: "z", kind: "tool", base: 1, stack: 1 }; f.inv["z" + i] = 1; } f.inv.egg = 100;
  assert.equal(S.handle({ t: "store.collectEgg", egg: "e1" }, f, shop, new Market()).code, "full"); assert.equal(f.farm.eggs.length, 1, "egg lost when bag was full");
});

let pass = 0;
for (const [name, fn] of T) { try { fn(); pass++; console.log("  ✓", name); } catch (e) { console.log("  ✗", name, "\n   ", e.message); process.exitCode = 1; } }
console.log(`${pass}/${T.length} passed`);
