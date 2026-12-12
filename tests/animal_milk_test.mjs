// اختبارات المرحلة 6: الحلب (دلو صغير) ← الدلو الكبير ← الحقيبة ← البيع. منطق الخادم الحقيقي بلا شبكة.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createStoreSystem, loadAnimalConfig, worldOf } from "../store_system.mjs";

const def = (id, name, kind, base, stack, icon, desc) => [id, { id, name, kind, base, stack, icon, desc }];
const ITEMS = Object.fromEntries([def("axe", "فأس", "tool", 60, 1, "", "")]);
const stacksOf = (inv) => Object.entries(inv).reduce((s, [id, n]) => s + Math.ceil(n / (ITEMS[id]?.stack ?? 1)), 0);
let SLOTS = 30;
const canAdd = (inv, id, qty) => !!ITEMS[id] && Number.isInteger(qty) && qty >= 1 && stacksOf({ ...inv, [id]: (inv[id] ?? 0) + qty }) <= SLOTS;
const addItem = (inv, id, qty) => { if (!canAdd(inv, id, qty)) return false; inv[id] = (inv[id] ?? 0) + qty; return true; };
const removeItem = (inv, id, qty) => { if (!Number.isInteger(qty) || qty < 1 || (inv[id] ?? 0) < qty) return false; inv[id] -= qty; if (!inv[id]) delete inv[id]; return true; };
const market = { quote: (id, q, side) => (side === "sell" ? Math.floor(ITEMS[id].base * 0.5) * q : ITEMS[id].base * q), record() {}, buyPrice: (id) => ITEMS[id].base, sellPrice: (id) => Math.floor(ITEMS[id].base * 0.5), pressureOf: () => 0 };
const root = new URL("..", import.meta.url).pathname, layout = JSON.parse(readFileSync(root + "store_layout.json", "utf8"));
const T0 = 1_000_000_000_000; let now = T0;
const mkSys = (mut) => { const cfg = loadAnimalConfig(root + "animal_config.json", {}); if (mut) mut(cfg); let s = 7; const rng = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; return { cfg, S: createStoreSystem({ ITEMS, def, canAdd, addItem, removeItem, MAX_MONEY: 1e9, randomUUID, animalCfg: cfg, layout, rng, clock: () => now }) }; };
const P = layout.animalPen, pen = worldOf(layout, (P.x0 + P.x1) / 2, (P.z0 + P.z1) / 2), zone = () => "pickup";
const shop = { id: "farm", sells: ["milk_bucket_small", "milk_bucket_large"], buys: ["product"] };
let rn = 0; const rid = () => "r" + ++rn;
const world = (S, inv = {}) => ({ money: 100000, inv, farm: S.sanitizeFarm(), pos: { ...pen }, zoneOf: zone, blockedAt: () => false });
const buy = (S, w, type) => { const r = S.buyAnimal(w, type, rid()); assert.ok(r.ok, r.message); return r.animal; };
const run = (S, w, days) => { now += days * S.animal.dayMs(); return S.animal.simulate(w.farm, now); };
const H = (S, w, t, msg) => { if (w.autoHold !== false && ["store.milk", "store.pourMilk", "store.fillBucket", "store.pour"].includes(t) && (w.inv.milk_bucket_small ?? 0) > 0 && w.farm.hand !== "milk_bucket_small") S.handle({ t: "store.hold", item: "milk_bucket_small" }, w, shop, market); return S.handle({ t, ...msg }, w, shop, market); };
const supplies = (w) => w.farm.objects.push({ id: "wb", type: "water_bucket", x: 0, z: 0, yaw: 0, where: "pickup", level: 1e6 }, { id: "fd", type: "feed", x: 1, z: 1, yaw: 0, where: "pickup", level: 1e6 });
const T = []; const test = (n, f) => T.push([n, f]);

test("الذكور والصغار والخراف والدجاج لا تُحلب أبداً (رسالة مناسبة)", () => {
  const { S } = mkSys(), w = world(S, { milk_bucket_small: 1 });
  const bull = buy(S, w, "bull"), ewe = buy(S, w, "ewe"), hen = buy(S, w, "hen"), buck = buy(S, w, "goat_buck");
  for (const a of [bull, ewe, hen, buck]) { a.milk = 5; assert.equal(H(S, w, "store.milk", { animal: a.id }).ok, false, a.type); }
  const calf = S.animal.newAnimal("cow", now, { adult: false, slot: 3 }); w.farm.animals.push(calf); calf.milk = 5;
  const r = H(S, w, "store.milk", { animal: calf.id }); assert.equal(r.ok, false); assert.match(r.message, /صغير/);
  assert.equal(w.bucketMilk, undefined); assert.equal(w.farm.bucketMilk, 0);
});
test("يلزم الدلو الصغير والقرب من الحيوان، ولا يُحلب في دلو فيه ماء", () => {
  const { S } = mkSys(), w = world(S, {}), cow = buy(S, w, "cow"); run(S, w, 1); supplies(w);
  assert.equal(H(S, w, "store.milk", { animal: cow.id }).code, "no_bucket"); w.inv.milk_bucket_small = 1;
  w.pos = { x: pen.x + 80, z: pen.z + 80 }; assert.equal(H(S, w, "store.milk", { animal: cow.id }).code, "far"); w.pos = { ...pen };
  w.farm.bucketWater = 3; assert.equal(H(S, w, "store.milk", { animal: cow.id }).code, "bucket_water"); w.farm.bucketWater = 0;
  assert.equal(H(S, w, "store.milk", { animal: "غريب" }).ok, false);   // حيوان ليس لك
  now += 1000; assert.ok(H(S, w, "store.milk", { animal: cow.id }).ok);
});
test("الضرع يمتلئ مع الزمن، والبقرة أكثر من الماعز، ولا يتجاوز السعة حتى بعد غياب طويل", () => {
  const { S, cfg } = mkSys(), w = world(S, {}), cow = buy(S, w, "cow"), doe = buy(S, w, "goat_doe"); supplies(w);
  assert.equal(cow.milk, 0);
  run(S, w, 0.5); assert.ok(cow.milk > 2.5 && cow.milk <= 4.01, "cow " + cow.milk); assert.ok(doe.milk > 0.4 && doe.milk <= 1.21, "doe " + doe.milk); assert.ok(cow.milk > doe.milk * 2);
  const t0 = performance.now(); run(S, w, 1000); assert.ok(performance.now() - t0 < 1500, "الغياب الطويل بطيء");
  assert.equal(cow.milk, cfg.milk.cow.capacity); assert.equal(doe.milk, cfg.milk.goat.capacity);
});
test("الحلب تدريجي: الدلو يمتلئ دفعات، وهناك حد أدنى بين الطلبات، ثم الدلو الممتلئ يمنع المزيد", () => {
  const { S, cfg } = mkSys(), w = world(S, { milk_bucket_small: 1 }), cow = buy(S, w, "cow"); supplies(w); run(S, w, 3); assert.equal(cow.milk, 8);
  const r1 = H(S, w, "store.milk", { animal: cow.id }); assert.ok(r1.ok); assert.equal(w.farm.bucketMilk, 1); assert.equal(w.farm.bucketMilkType, "cow");
  now += 400; assert.ok(H(S, w, "store.milk", { animal: cow.id }).ok); assert.equal(w.farm.bucketMilk, 2);
  const r2 = H(S, w, "store.milk", { animal: cow.id }); assert.ok(r2.silent && w.farm.bucketMilk === 2, "طلب أسرع من الفاصل يُتجاهل");
  let guard = 0; while (guard++ < 30) { now += 400; const r = H(S, w, "store.milk", { animal: cow.id }); if (!r.ok) { assert.equal(r.code, "no_milk"); break; } }
  assert.ok(Math.abs(w.farm.bucketMilk - 8) < 1e-9 && cow.milk === 0, "حُلبت البقرة كلها (8 لتر) والدلو يحمل 8");
  const cow2 = buy(S, w, "cow"); cow2.milk = 8; guard = 0; while (guard++ < 30) { now += 400; const r = H(S, w, "store.milk", { animal: cow2.id }); if (!r.ok) { assert.equal(r.code, "bucket_full"); break; } }
  assert.equal(Math.round(w.farm.bucketMilk), cfg.milk.bucketCapacity); assert.ok(Math.abs(cow2.milk - 6) < 1e-9, "الدلو امتلأ عند 10 لتر فبقي في الضرع 6");
});
test("فترة بين الحلبات: بعد الحلب يتوقف امتلاء الضرع مدة الراحة ثم يستأنف", () => {
  const { S, cfg } = mkSys(), w = world(S, { milk_bucket_small: 1 }), cow = buy(S, w, "cow"); supplies(w); run(S, w, 3);
  now += 400; H(S, w, "store.milk", { animal: cow.id }); now += 400; assert.ok(H(S, w, "store.milk", { animal: cow.id }).ok); const left = cow.milk;
  run(S, w, cfg.milk.restDays * 0.8); assert.equal(cow.milk, left, "امتلأ الضرع خلال الراحة");
  run(S, w, 0.6); assert.ok(cow.milk > left, "لم يستأنف الامتلاء");
});
test("الحيوان الجائع أو العطشان أو المريض لا يُحلب ولا ينتج", () => {
  const { S } = mkSys(), w = world(S, { milk_bucket_small: 1 }), cow = buy(S, w, "cow"); cow.milk = 5; now += 400;
  cow.hunger = 5; let r = H(S, w, "store.milk", { animal: cow.id }); assert.equal(r.code, "unfit"); cow.hunger = 100; cow.thirst = 5; assert.equal(H(S, w, "store.milk", { animal: cow.id }).code, "unfit");
  cow.thirst = 100; cow.health = 10; assert.equal(H(S, w, "store.milk", { animal: cow.id }).code, "unfit"); cow.health = 100;
  const before = cow.milk; cow.hunger = 10; S.animal.simulate(w.farm, now + 0.1 * S.animal.dayMs()); assert.ok(cow.milk <= before, "الجائع ينتج");
});
test("لا يختلط ماء الدلو بحليبه ولا حليب البقر بالماعز", () => {
  const { S } = mkSys(), w = world(S, { milk_bucket_small: 1 }), cow = buy(S, w, "cow"), doe = buy(S, w, "goat_doe"); cow.milk = 5; doe.milk = 2; now += 400;
  assert.ok(H(S, w, "store.milk", { animal: cow.id }).ok); now += 400;
  assert.equal(H(S, w, "store.milk", { animal: doe.id }).code, "bucket_mixed");
  w.farm.objects.push({ id: "tk", type: "water_tank", x: pen.x, z: pen.z, yaw: 0, where: "pickup", level: 20 });
  assert.equal(H(S, w, "store.fillBucket", { obj: "tk" }).code, "bucket_milk");
});
test("الدلو الكبير: يوضع بالعالم، يستقبل الحليب، لا يخلط نوعين، يتسع لـ49 لتراً", () => {
  const { S } = mkSys(), w = world(S, { milk_bucket_small: 1, milk_bucket_large: 1 }), cow = buy(S, w, "cow"), doe = buy(S, w, "goat_doe");
  let r = H(S, w, "store.place", { item: "milk_bucket_large", x: pen.x + 1, z: pen.z + 1, yaw: 0, rid: rid() }); assert.ok(r.ok, r.message); assert.equal(w.inv.milk_bucket_large, undefined);
  const can = w.farm.objects.find((o) => o.type === "milk_can"); assert.ok(can && can.level === 0 && can.milkType === null);
  assert.equal(H(S, w, "store.pourMilk", { obj: can.id }).code, "empty", "دلوك فارغ");
    cow.milk = 8; doe.milk = 2; w.farm.bucketMilk = 6; w.farm.bucketMilkType = "cow";
  w.pos = { x: pen.x + 40, z: pen.z + 40 }; assert.equal(H(S, w, "store.pourMilk", { obj: can.id }).code, "far"); w.pos = { ...pen };
  r = H(S, w, "store.pourMilk", { obj: can.id }); assert.ok(r.ok, r.message); assert.equal(can.level, 6); assert.equal(can.milkType, "cow"); assert.equal(w.farm.bucketMilk, 0); assert.equal(w.farm.bucketMilkType, null);
  w.farm.bucketMilk = 1; w.farm.bucketMilkType = "goat"; assert.equal(H(S, w, "store.pourMilk", { obj: can.id }).code, "mixed");
  can.level = 48.5; w.farm.bucketMilkType = "cow"; w.farm.bucketMilk = 4; r = H(S, w, "store.pourMilk", { obj: can.id }); assert.ok(r.ok); assert.equal(can.level, 49); assert.ok(Math.abs(w.farm.bucketMilk - 3.5) < 1e-9, "الباقي يبقى في الدلو الصغير");
  assert.equal(H(S, w, "store.pourMilk", { obj: can.id }).code, "full");
});
test("أخذ الحليب من الدلو الكبير إلى الحقيبة ثم وضعه في SELL AREA وبيعه بسعر الوحدة", () => {
  const { S } = mkSys(), w = world(S, { milk_bucket_large: 1 }); H(S, w, "store.place", { item: "milk_bucket_large", x: pen.x + 1, z: pen.z, yaw: 0, rid: rid() });
  const can = w.farm.objects[0]; can.level = 10.4; can.milkType = "cow";
  assert.equal(H(S, w, "store.pickup", {}).ok, false);
  assert.equal(H(S, w, "store.objPickup", { obj: can.id }).code, "not_empty", "لا يُرفع وفيه حليب");
  let r = H(S, w, "store.takeMilk", { obj: can.id, qty: 4 }); assert.ok(r.ok, r.message); assert.equal(w.inv.milk_cow, 4); assert.ok(Math.abs(can.level - 6.4) < 1e-9);
  r = H(S, w, "store.takeMilk", { obj: can.id }); assert.ok(r.ok); assert.equal(w.inv.milk_cow, 10); assert.ok(can.level < 0.5 && can.milkType === "cow" || can.milkType === null);
  r = H(S, w, "store.sellPut", { item: "milk_cow", qty: 10 }); assert.ok(r.ok, r.message); assert.equal(w.farm.sellArea.milk_cow, 10);
  const money = w.money; r = H(S, w, "store.sellConfirm", { selection: [{ id: "milk_cow", qty: 7 }], rid: rid() }); assert.ok(r.ok); assert.equal(w.money, money + 7 * 6); assert.equal(w.farm.sellArea.milk_cow, 3);
  assert.equal(H(S, w, "store.sellConfirm", { selection: [{ id: "milk_cow", qty: 7 }], rid: rid() }).code, "missing", "لا بيع مضاعف");
});
test("الحقيبة الممتلئة: يؤخذ ما يتسع فقط ولا يضيع الباقي من الدلو الكبير", () => {
  const { S } = mkSys(), w = world(S, { milk_bucket_large: 1 }); H(S, w, "store.place", { item: "milk_bucket_large", x: pen.x + 1, z: pen.z, yaw: 0, rid: rid() });
  const can = w.farm.objects[0]; can.level = 49; can.milkType = "goat"; w.inv = {}; for (let i = 0; i < 29; i++) w.inv["x" + i] = 1; for (let i = 0; i < 29; i++) ITEMS["x" + i] = { id: "x" + i, stack: 1 };
  const r = H(S, w, "store.takeMilk", { obj: can.id }); assert.ok(r.ok); assert.equal(w.inv.milk_goat, 49); assert.ok(can.level < 0.5);
  can.level = 49; can.milkType = "goat"; w.inv = {}; for (let i = 0; i < 30; i++) w.inv["x" + (i % 29)] = 1; w.inv.y = 1; ITEMS.y = { id: "y", stack: 1 };
  assert.equal(H(S, w, "store.takeMilk", { obj: can.id }).code, "full");
});
test("الدلو الكبير يرجع للحقيبة فارغاً، وحد الدلاء الكبيرة الموضوعة، وإراقة حليب الدلو الصغير", () => {
  const { S, cfg } = mkSys(), w = world(S, { milk_bucket_large: 6, milk_bucket_small: 1 });
  for (let i = 0; i < cfg.objects.limits.maxCans; i++) assert.ok(H(S, w, "store.place", { item: "milk_bucket_large", x: pen.x + 1 + i * 2, z: pen.z, yaw: 0, rid: rid() }).ok);
  assert.equal(H(S, w, "store.place", { item: "milk_bucket_large", x: pen.x - 3, z: pen.z, yaw: 0, rid: rid() }).code, "limit");
  const c = w.farm.objects[0]; assert.ok(H(S, w, "store.objPickup", { obj: c.id }).ok); assert.equal(w.inv.milk_bucket_large, 3);
  assert.equal(H(S, w, "store.dumpMilk", {}).code, "empty"); w.farm.bucketMilk = 5; w.farm.bucketMilkType = "cow"; assert.ok(H(S, w, "store.dumpMilk", {}).ok); assert.equal(w.farm.bucketMilk, 0);
  w.farm.bucketMilk = 2; w.farm.bucketMilkType = "cow"; assert.equal(H(S, w, "store.place", { item: "milk_bucket_small", x: pen.x - 5, z: pen.z, yaw: 0, rid: rid() }).code, "bucket_milk", "لا يوضع دلو فيه حليب كدلو ماء");
});
test("الحفظ: الحليب في الضرع والدلو والدلو الكبير يعود بعد JSON، والبيانات التالفة تُقيَّد، والقديمة تعمل", () => {
  const { S, cfg } = mkSys(), w = world(S, { milk_bucket_large: 1 }), cow = buy(S, w, "cow"); H(S, w, "store.place", { item: "milk_bucket_large", x: pen.x + 1, z: pen.z, yaw: 0, rid: rid() });
  cow.milk = 3.25; cow.milkRestUntil = now + 5000; w.farm.objects[0].level = 12; w.farm.objects[0].milkType = "goat"; w.farm.bucketMilk = 2.5; w.farm.bucketMilkType = "cow";
  const back = S.sanitizeFarm(JSON.parse(JSON.stringify(w.farm))), c2 = back.animals[0];
  assert.equal(c2.milk, 3.25); assert.equal(c2.milkRestUntil, cow.milkRestUntil); assert.equal(back.objects[0].level, 12); assert.equal(back.objects[0].milkType, "goat"); assert.equal(back.bucketMilk, 2.5); assert.equal(back.bucketMilkType, "cow");
  const bad = JSON.parse(JSON.stringify(w.farm)); bad.animals[0].milk = 999; bad.objects[0].level = 9999; bad.bucketMilk = 77; bad.bucketMilkType = "evil";
  const fx = S.sanitizeFarm(bad); assert.equal(fx.animals[0].milk, cfg.milk.cow.capacity); assert.equal(fx.objects[0].level, 49); assert.equal(fx.bucketMilk, 0);
  const old = S.sanitizeFarm({ animals: [{ id: "old", type: "cow", bornAt: 1, health: 100, hunger: 100, thirst: 100 }] }); assert.equal(old.animals[0].milk, 0); assert.equal(old.bucketMilk, 0);
  const male = S.sanitizeFarm({ animals: [{ id: "m", type: "bull", bornAt: 1, milk: 5 }] }); assert.equal(male.animals[0].milk, undefined);
});
test("describe: يظهر زر الحلب للأنثى البالغة فقط (canMilk)، والعجل والثور بلا حقول حليب", () => {
  const { S } = mkSys(), w = world(S, {}), cow = buy(S, w, "cow"), bull = buy(S, w, "bull"), ewe = buy(S, w, "ewe"); const calf = S.animal.newAnimal("cow", now, { adult: false, slot: 5 });
  assert.equal(S.animal.describe(cow, now).canMilk, true); assert.equal(S.animal.describe(calf, now).canMilk, false); assert.equal(S.animal.describe(bull, now).canMilk, undefined); assert.equal(S.animal.describe(ewe, now).canMilk, undefined);
});
test("إعداد requireBirth: لا حليب قبل الولادة، وبعد الولادة تبدأ فترة الحليب", () => {
  const { S, cfg } = mkSys((c) => { c.milk.requireBirth = true; }), w = world(S, { milk_bucket_small: 1 }), cow = buy(S, w, "cow"), bull = buy(S, w, "bull"); supplies(w);
  assert.equal(S.animal.describe(cow, now).canMilk, false); run(S, w, 0.1);
  for (let i = 0; i < 400 && !cow.lactatingUntil; i++) run(S, w, 1);
  assert.ok(cow.lactatingUntil > now, "لم تبدأ فترة الحليب بعد الولادة"); assert.equal(S.animal.describe(cow, now).canMilk, true);
});

test("الأداة في اليد: بلا إمساك لا حلب ولا تعبئة ولا تفريغ؛ الإمساك للأدوات القابلة فقط ويُحفظ ويسقط إن نفدت الأداة", () => {
  const { S } = mkSys(), w = world(S, { milk_bucket_small: 1, milk_bucket_large: 1, axe: 1 }); w.autoHold = false; const cow = buy(S, w, "cow"); cow.milk = 5; now += 1000;
  assert.equal(H(S, w, "store.milk", { animal: cow.id }).code, "no_hand");
  assert.equal(H(S, w, "store.hold", { item: "pickaxe" }).ok, false, "المعول غير قابل للإمساك هنا"); assert.equal(H(S, w, "store.hold", { item: "shears" }).code, "missing", "ليس في الحقيبة");
  let r = H(S, w, "store.hold", { item: "milk_bucket_small" }); assert.ok(r.ok); assert.equal(w.farm.hand, "milk_bucket_small"); assert.equal(S.listing ? 1 : 1, 1);
  assert.ok(H(S, w, "store.milk", { animal: cow.id }).ok); assert.ok(w.farm.bucketMilk > 0);
  assert.equal(S.sanitizeFarm(JSON.parse(JSON.stringify(w.farm))).hand, "milk_bucket_small", "الحفظ");
  assert.equal(S.sanitizeFarm({ hand: "hacker_tool" }).hand, null, "قيمة تالفة");
  w.farm.hand = "milk_bucket_small"; assert.equal(H(S, w, "store.place", { item: "milk_bucket_large", x: pen.x + 1, z: pen.z + 1, yaw: 0, rid: rid() }).code, "hand_busy", "يد واحدة: لا وضع لشيء آخر والدلو في اليد");
  H(S, w, "store.hold", { item: null }); assert.ok(H(S, w, "store.place", { item: "milk_bucket_large", x: pen.x + 1, z: pen.z + 1, yaw: 0, rid: rid() }).ok); const can = w.farm.objects[0];
  w.farm.hand = null; assert.equal(H(S, w, "store.pourMilk", { obj: can.id }).code, "no_hand"); w.farm.hand = "milk_bucket_small"; assert.ok(H(S, w, "store.pourMilk", { obj: can.id }).ok);
  w.farm.objects.push({ id: "tk", type: "water_tank", x: pen.x, z: pen.z, yaw: 0, where: "pickup", level: 20 }); w.farm.hand = null;
  assert.equal(H(S, w, "store.fillBucket", { obj: "tk" }).code, "no_hand");
  r = H(S, w, "store.hold", { item: null }); assert.ok(r.ok); assert.equal(w.farm.hand, null);
  H(S, w, "store.hold", { item: "milk_bucket_small" }); w.inv.milk_bucket_small = 0; delete w.inv.milk_bucket_small; H(S, w, "store.open", {}); assert.equal(w.farm.hand, null, "الأداة نفدت فسقطت من اليد");
});

let ok = 0; for (const [n, f] of T) { try { f(); console.log("  ✓", n); ok++; } catch (e) { console.log("  ✗", n, "\n   ", e.message.split("\n").slice(0, 6).join("\n    ")); } }
console.log(`${ok}/${T.length} passed`); process.exit(ok === T.length ? 0 : 1);
