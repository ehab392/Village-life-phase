// اختبارات المرحلة 3: الجوع والعطش والصحة + حافظة الماء وكومات العلف + وضعها وتعبئتها (منطق الخادم)
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createAnimalSystem } from "../animal_system.mjs";
import { createStoreSystem, loadAnimalConfig } from "../store_system.mjs";

const root = new URL("..", import.meta.url).pathname;
const cfg = loadAnimalConfig(root + "animal_config.json", {}), layout = JSON.parse(readFileSync(root + "store_layout.json", "utf8"));
const mk = (seed = 1) => { let s = seed; const rng = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; let n = 0; return createAnimalSystem({ cfg, rng, uuid: () => "id" + ++n, layout }); };
const T0 = 1_000_000_000_000, D = (S) => S.dayMs();
const farmOf = (objects = []) => ({ animals: [], eggs: [], objects, lastSim: T0, needsSince: T0 });
const add = (S, f, type, now = T0, o = {}) => { const a = S.newAnimal(type, now, { adult: true, slot: S.freeSlot(f, "pickup"), ...o }); f.animals.push(a); return a; };
const tank = (level, where = "pickup", id = "tank1") => ({ id, type: "water_bucket", x: 0, z: 0, yaw: 0, where, level });
const feed = (level, where = "pickup", id = "feed1") => ({ id, type: "feed", x: 1, z: 1, yaw: 0, where, level });
const run = (S, f, days) => S.simulate(f, f.lastSim + days * D(S));
let pass = 0, fails = 0; const T = []; const test = (n, fn) => T.push([n, fn]);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b} (±${tol})`);

test("بلا علف ولا ماء: يهبط الجوع والعطش بالمعدلات المضبوطة، والعطش أسرع", () => {
  const S = mk(), f = farmOf(), cow = add(S, f, "cow");
  run(S, f, 1); near(cow.thirst, 100 - 100 / cfg.needs.thirstEmptyDays, 0.01, "thirst after 1 day"); near(cow.hunger, 100 - 100 / cfg.needs.hungerEmptyDays, 0.01, "hunger after 1 day");
  run(S, f, 5); assert.equal(cow.thirst, 0); assert.equal(cow.hunger, 0);
});
test("الجوع/العطش الكاملان ينقصان الصحة، وبعد الأكل والشرب تعود تدريجياً", () => {
  const S = mk(), f = farmOf(), cow = add(S, f, "cow"); run(S, f, 6);
  assert.ok(cow.health < 40, "health did not drop: " + cow.health); const low = cow.health;
  f.objects.push(tank(1000), feed(1000)); run(S, f, 1); assert.ok(cow.thirst > cfg.needs.minThirst + 30 && cow.hunger > cfg.needs.minHunger + 30, `did not refill: ${cow.thirst}/${cow.hunger}`); const h1 = cow.health;
  run(S, f, 4); assert.ok(cow.health > h1 && h1 >= low - 0.01, `health did not recover ${low} -> ${h1} -> ${cow.health}`);
});
test("يشرب ويأكل تلقائياً من الحافظة والعلف في مكانه فينقص مخزونهما بقدر الاستهلاك اليومي للنوع", () => {
  const S = mk(), f = farmOf([tank(1e6), feed(1e6)]), cow = add(S, f, "cow"); run(S, f, 10);
  const water = 1e6 - f.objects[0].level, food = 1e6 - f.objects[1].level;
  near(water / 10, cfg.species.cow.waterPerDay, 0.1 * cfg.species.cow.waterPerDay + 1, "water/day"); near(food / 10, cfg.species.cow.foodPerDay, 0.1 * cfg.species.cow.foodPerDay + 1, "food/day");
  assert.ok(cow.thirst > cfg.needs.minThirst && cow.hunger > cfg.needs.minHunger, "stayed hungry beside supplies");
});
test("الاستهلاك يختلف بالنوع والحجم والعمر: بقرة > ماعز > دجاجة، وثور > بقرة، وبالغ > عجل صغير", () => {
  const per = (type, opts = {}) => { const S = mk(), f = farmOf([tank(1e6), feed(1e6)]); add(S, f, type, T0, opts); run(S, f, 12); return [(1e6 - f.objects[0].level) / 12, (1e6 - f.objects[1].level) / 12]; };
  const cow = per("cow"), bull = per("bull"), goat = per("goat_doe"), ewe = per("ewe"), hen = per("hen"), calf = per("cow", { adult: false });
  assert.ok(bull[0] > cow[0] && bull[1] > cow[1], "bull <= cow"); assert.ok(cow[0] > goat[0] && cow[1] > goat[1], "cow <= goat"); assert.ok(ewe[1] > goat[1], "ewe food <= goat food");
  assert.ok(goat[0] > hen[0] * 5 && goat[1] > hen[1] * 5, "hen not tiny"); assert.ok(hen[0] > 0 && hen[1] > 0);
  assert.ok(calf[0] < cow[0] * 0.7 && calf[1] < cow[1] * 0.7, `calf ${calf} vs adult ${cow}`);
});
test("الحافظة الفارغة: يُبلَّغ عنها، ثم يعطش الحيوان؛ وبعد التعبئة يشرب من جديد", () => {
  const S = mk(), f = farmOf([tank(3), feed(1e6)]), cow = add(S, f, "cow"); const ev = run(S, f, 3);
  assert.ok(ev.some((e) => e.t === "bucket_empty" && e.obj === "tank1"), "no empty event"); assert.equal(f.objects.find((o) => o.id === "tank1").level, 0); assert.equal(cow.thirst, 0, "should be thirsty with an empty tank");
  f.objects.find((o) => o.id === "tank1").level = 20; run(S, f, 1); assert.ok(cow.thirst > 70, "did not drink after refill: " + cow.thirst);   // يشرب كلما نزل تحت 70 فيبقى بين 70 و98
});
test("كومة العلف تنقص ثم تختفي عند النفاد (لا كيس فارغ في الحقيبة ولا في العالم)", () => {
  const S = mk(), f = farmOf([tank(1e6), feed(5)]); add(S, f, "cow"); const ev = run(S, f, 5);
  assert.ok(ev.some((e) => e.t === "feed_empty"), "no feed_empty"); assert.ok(!f.objects.some((o) => o.type === "feed"), "empty pile remained");
});
test("الحيوان لا يشرب ولا يأكل إلا من كائنات مكانه نفسه (حظيرة الاستلام ≠ المزرعة)", () => {
  const S = mk(), f = farmOf([tank(100, "farm", "tf"), feed(100, "farm", "ff")]), cow = add(S, f, "cow"); run(S, f, 4);
  assert.equal(cow.thirst, 0); assert.equal(f.objects[0].level, 100); const c2 = add(S, f, "cow", f.lastSim, { where: "farm", slot: null }); run(S, f, 2); assert.ok(c2.thirst > 40 && f.objects[0].level < 100, "farm animal did not use the farm tank");
});
test("الجوع والعطش يبطّئان النمو: عجل جائع يتأخر عن عجل مُغذّى", () => {
  const S = mk(), fed = farmOf([tank(1e6), feed(1e6)]), starved = farmOf(); const a = add(S, fed, "cow", T0, { adult: false }), b = add(S, starved, "cow", T0, { adult: false });
  const mat = cfg.species.cow.maturityDays; run(S, fed, mat * 0.5); run(S, starved, mat * 0.5);
  const fa = S.ageDays(a, fed.lastSim), fb = S.ageDays(b, starved.lastSim); assert.ok(fa > mat * 0.49, "fed calf should age normally " + fa); assert.ok(fb < fa * 0.6, `starved calf grew too fast ${fb} vs ${fa}`);
});
test("حيوان بصحة سيئة أو جائع جداً لا يتكاثر ولا تبيض الدجاجة، وبعد الإطعام يعود", () => {
  const S = mk(5), f = farmOf(); const cow = add(S, f, "cow"); const bull = add(S, f, "bull"); const hen = add(S, f, "hen"); const roo = add(S, f, "rooster");
  for (const a of f.animals) { a.hunger = 0; a.thirst = 0; a.health = 20; }     // بدأت جائعة مريضة (الجائعة بعد أن شبعت قد تحمل قبل أن تجوع، وهذا سلوك صحيح)
  assert.ok(!run(S, f, 8).some((e) => e.t === "conceive"), "starving cow conceived"); assert.equal(f.eggs.length, 0, "starving hen laid eggs");
  f.objects.push(tank(1e6), feed(1e6)); const ev = run(S, f, 40); assert.ok(ev.some((e) => e.t === "conceive") || cow.pregnantUntil > 0 || ev.some((e) => e.t === "birth"), "fed cow never bred"); assert.ok(ev.some((e) => e.t === "egg"), "fed hen never laid");
});
test("زمن ما قبل تفعيل النظام لا يُحاسب (ترحيل بيانات اللاعبين القديمة)", () => {
  const S = mk(), f = farmOf(); const cow = add(S, f, "cow"); f.needsSince = T0 + 5 * D(S); S.simulate(f, T0 + 5 * D(S));
  assert.equal(cow.hunger, 100); assert.equal(cow.thirst, 100); S.simulate(f, T0 + 7 * D(S)); assert.ok(cow.thirst < 100, "needs never started");
});
test("غياب طويل: يُحسب الجوع والعطش دون عمليات هائلة (سقف الخطوات)، ولا تصبح القيم خارج 0..100", () => {
  const S = mk(), f = farmOf([tank(60), feed(60)]); for (let i = 0; i < 4; i++) add(S, f, "cow"); for (let i = 0; i < 4; i++) add(S, f, "hen"); add(S, f, "rooster");
  const t0 = performance.now(); run(S, f, 1000); const ms = performance.now() - t0; assert.ok(ms < 400, "too slow " + ms);
  for (const a of f.animals) { assert.ok(a.hunger >= 0 && a.hunger <= 100 && a.thirst >= 0 && a.thirst <= 100 && a.health >= 1 && a.health <= 100, JSON.stringify(a)); }
  assert.ok(f.objects.every((o) => o.level >= 0));
});
test("وصف الحيوان للعميل يحمل الجوع والعطش والصحة كأعداد صحيحة", () => {
  const S = mk(), f = farmOf(), a = add(S, f, "goat_doe"); run(S, f, 1); const d = S.describe(a, f.lastSim);
  for (const k of ["hunger", "thirst", "health"]) assert.ok(Number.isInteger(d[k]) && d[k] >= 0 && d[k] <= 100, k); assert.ok(d.thirst < d.hunger, "thirst must fall faster");
});

// ---------------- وضع/تعبئة/رفع الكائنات (منطق المتجر) ----------------
const def = (id, name, kind, base, stack, icon, desc) => [id, { id, name, kind, base, stack, icon, desc }];
const ITEMS = Object.fromEntries([def("axe", "فأس", "tool", 60, 1, "", ""), def("water_tank", "حافظة", "placeable", 250, 5, "", ""), def("milk_bucket_small", "دلو", "tool", 40, 1, "", ""), def("feed_bag", "علف", "feed", 30, 20, "", "")]);
const INV_SLOTS = 30, MAX_MONEY = 1e9, stacksOf = (inv) => Object.entries(inv).reduce((s, [id, n]) => s + Math.ceil(n / (ITEMS[id]?.stack ?? 1)), 0);
const canAdd = (inv, id, q) => !!ITEMS[id] && Number.isInteger(q) && q >= 1 && stacksOf({ ...inv, [id]: (inv[id] ?? 0) + q }) <= INV_SLOTS;
const addItem = (inv, id, q) => { if (!canAdd(inv, id, q)) return false; inv[id] = (inv[id] ?? 0) + q; return true; };
const removeItem = (inv, id, q) => { if (!Number.isInteger(q) || q < 1 || (inv[id] ?? 0) < q) return false; inv[id] -= q; if (!inv[id]) delete inv[id]; return true; };
const ST = createStoreSystem({ ITEMS, def, canAdd, addItem, removeItem, MAX_MONEY, randomUUID, animalCfg: cfg, layout });
const penW = (x, z) => ({ money: 0, inv: { water_tank: 2, feed_bag: 5, milk_bucket_small: 3 }, farm: ST.sanitizeFarm(), pos: { x, z }, zoneOf: (px, pz) => (Math.abs(px) < 10 && Math.abs(pz) < 10 ? "pickup" : Math.abs(px - 100) < 30 ? "farm" : null), blockedAt: (px, pz) => Math.hypot(px - 5, pz - 5) < 1 });
let r = 0; const rid = () => "p" + ++r;

test("وضع حافظة الماء: يُخصم العنصر من الحقيبة وتظهر في العالم فارغة ثم تُعبّأ فتمتلئ", () => {
  const w = penW(0, 0), res = ST.placeObject(w, "water_tank", 2, 2, 1.2, rid()); assert.ok(res.ok, res.message); assert.equal(w.inv.water_tank, 1);
  assert.equal(w.farm.objects.length, 1); const o = w.farm.objects[0]; assert.equal(o.type, "water_tank"); assert.equal(o.level, 0); assert.equal(o.where, "pickup");
  const fl = ST.fillTank(w, o.id); assert.ok(fl.ok); assert.equal(o.level, cfg.objects.water_tank.capacity); assert.equal(ST.fillTank(w, o.id).code, "full");
});
test("وضع كيس العلف: يظهر ممتلئاً بسعة الكيس، ويُخصم من الحقيبة", () => {
  const w = penW(0, 0), res = ST.placeObject(w, "feed_bag", -2, 1, 0, rid()); assert.ok(res.ok); assert.equal(w.inv.feed_bag, 4); assert.equal(w.farm.objects[0].level, cfg.objects.feed.capacity); assert.equal(w.farm.objects[0].type, "feed");
});
test("رفض الوضع: بعيد، خارج الحظيرة/الأرض، داخل جدار، فوق كائن آخر، بلا عنصر، عنصر غير قابل للوضع", () => {
  const w = penW(0, 0);
  assert.equal(ST.placeObject(w, "water_tank", 9.5, 0, 0, rid()).code, "far"); assert.equal(ST.placeObject({ ...w, pos: { x: 50, z: 0 } }, "water_tank", 50, 0, 0, rid()).code, "place_zone");
  assert.equal(ST.placeObject(w, "water_tank", 5, 5.3, 0, rid()).code, "place_blocked"); assert.ok(ST.placeObject(w, "feed_bag", 1, 1, 0, rid()).ok);
  assert.equal(ST.placeObject(w, "feed_bag", 1.4, 1.2, 0, rid()).code, "place_blocked", "overlap");
  const empty = penW(0, 0); empty.inv = {}; assert.equal(ST.placeObject(empty, "feed_bag", 1, 1, 0, rid()).code, "missing"); assert.equal(ST.placeObject(w, "axe", 1, 1, 0, rid()).code, "bad_request");
  assert.equal(ST.placeObject(w, "feed_bag", NaN, 1, 0, rid()).code, "bad_request");
});
test("تكرار نفس الطلب (rid) لا يضع كائنين ولا يخصم مرتين", () => {
  const w = penW(0, 0), id = rid(); assert.ok(ST.placeObject(w, "feed_bag", 1, 1, 0, id).ok); assert.equal(ST.placeObject(w, "feed_bag", 4, 4, 0, id).code, "dup"); assert.equal(w.farm.objects.length, 1); assert.equal(w.inv.feed_bag, 4);
});
test("الحد الأقصى للحافظات وأكياس العلف الموضوعة لكل لاعب", () => {
  const w = penW(0, 0); w.inv = { water_tank: 99, feed_bag: 99 }; let placed = 0;
  for (let i = 0; i < 20; i++) { const x = -9 + (i % 9) * 2, z = -9 + Math.floor(i / 9) * 2; if (ST.placeObject(w, "water_tank", x, z, 0, rid()).ok) placed++; } assert.equal(placed, cfg.objects.limits.maxTanks);
  const f2 = penW(0, 0); f2.inv = { feed_bag: 99 }; let p2 = 0; for (let i = 0; i < 40; i++) { const x = -9 + (i % 9) * 2, z = -9 + Math.floor(i / 9) * 2; if (ST.placeObject(f2, "feed_bag", x, z, 0, rid()).ok) p2++; } assert.equal(p2, cfg.objects.limits.maxFeed);
});
test("التعبئة والرفع يلزمهما القرب من الحافظة؛ الرفع يعيدها للحقيبة ويفرّغ الماء", () => {
  const w = penW(0, 0); ST.placeObject(w, "water_tank", 1, 1, 0, rid()); const id = w.farm.objects[0].id;
  assert.equal(ST.fillTank({ ...w, pos: { x: 9, z: 9 } }, id).code, "far"); assert.equal(ST.pickupTank({ ...w, pos: { x: 9, z: 9 } }, id).code, "far");
  ST.fillTank(w, id); const before = w.inv.water_tank; assert.ok(ST.pickupTank(w, id).ok); assert.equal(w.inv.water_tank, before + 1); assert.equal(w.farm.objects.length, 0);
  assert.equal(ST.fillTank(w, "nope").code, "bad_request"); const f = penW(0, 0); ST.placeObject(f, "feed_bag", 1, 1, 0, rid()); assert.equal(ST.pickupTank(f, f.farm.objects[0].id).code, "bad_request", "feed must not be pickable as a tank");
});
test("الحفظ والتحميل: الكائنات تعود كما هي، والبيانات التالفة تُهمل، والمزرعة القديمة تحصل على needsSince", () => {
  const w = penW(0, 0); ST.placeObject(w, "water_tank", 1, 1, 0.5, rid()); ST.placeObject(w, "feed_bag", -2, -2, 0, rid()); w.farm.objects[0].level = 7.5;
  const back = ST.sanitizeFarm(JSON.parse(JSON.stringify(w.farm))); assert.deepEqual(back.objects, w.farm.objects); assert.equal(back.needsSince, w.farm.needsSince);
  const bad = ST.sanitizeFarm({ objects: [null, { id: "x", type: "nope", x: 0, z: 0 }, { id: "y", type: "water_tank", x: "a", z: 0 }, { id: "z", type: "water_tank", x: 1, z: 1, level: 9999 }, { id: "e", type: "feed", x: 1, z: 1, level: 0 }] });
  assert.equal(bad.objects.length, 1); assert.equal(bad.objects[0].level, cfg.objects.water_tank.capacity, "level clamped"); assert.ok(bad.needsSince > 0);
});
test("قائمة الجهاز تشمل الكائنات والحيوانات بحالتها (جوع/عطش/صحة) لعرضها في الاستلام", () => {
  const w = penW(0, 0); ST.placeObject(w, "water_tank", 1, 1, 0, rid()); const o = ST.farmOf({ farm: w.farm }); const a = ST.animal.newAnimal("cow", T0, { adult: true, slot: 0 }); w.farm.animals.push(a);
  const l = ST.listing({ sells: [] }, w, { buyPrice: () => 1, pressureOf: () => 0, quote: () => 1, sellPrice: () => 1 });
  assert.equal(l.objects.length, 1); assert.equal(l.objects[0].cap, cfg.objects.water_tank.capacity); assert.ok(["hunger", "thirst", "health"].every((k) => k in l.pickup.animals[0]));
});

test("الدلو: تملؤه من الحافظة (تنقص الحافظة)، تضعه على الأرض بما فيه، تصبّ فيه، ترفعه فيعود ماؤه", () => {
  const w = penW(0, 0), bc = cfg.objects.water_bucket.capacity; ST.placeObject(w, "water_tank", 3, 0, 0, rid()); const tk = w.farm.objects[0]; tk.level = 15;
  assert.equal(ST.fillBucket({ ...w, inv: {} }, tk.id).code, "no_bucket"); assert.equal(ST.fillBucket({ ...w, pos: { x: -9, z: -9 } }, tk.id).code, "far");
  assert.equal(ST.fillBucket(w, tk.id).code, "no_hand"); w.farm.hand = "milk_bucket_small";
  let r = ST.fillBucket(w, tk.id); assert.ok(r.ok, r.message); assert.equal(w.farm.bucketWater, bc); assert.equal(tk.level, 15 - bc); assert.equal(ST.fillBucket(w, tk.id).code, "full");
  r = ST.placeObject(w, "milk_bucket_small", -3, 0, 0, rid()); assert.ok(r.ok, r.message); const bk = w.farm.objects.find((o) => o.type === "water_bucket"); assert.equal(bk.level, bc); assert.equal(w.farm.bucketWater, 0); assert.equal(w.inv.milk_bucket_small, 2); assert.equal(w.farm.hand, null, "وضع الدلو الممسوك يفلته من اليد"); w.farm.hand = "milk_bucket_small";
  assert.equal(ST.pourBucket(w, bk.id).code, "empty"); bk.level = 2; tk.level = 20; ST.fillBucket(w, tk.id); r = ST.pourBucket(w, bk.id); assert.ok(r.ok); assert.equal(bk.level, bc); assert.ok(Math.abs(w.farm.bucketWater - 2) < 1e-6, "poured only what fits: " + w.farm.bucketWater);
  assert.equal(ST.pourBucket(w, bk.id).code, "full"); bk.level = 4; w.farm.bucketWater = 0; assert.ok(ST.pickupTank(w, bk.id).ok); assert.equal(w.farm.bucketWater, 4); assert.equal(w.inv.milk_bucket_small, 3);
  assert.equal(ST.pourBucket(w, "nope").code, "bad_request");
});
test("الحيوان يشرب من الدلو فقط (لا من الحافظة مباشرة)، ويفرغ الدلو فيعطش", () => {
  const S = mk(), f = farmOf([{ id: "src", type: "water_tank", x: 0, z: 0, yaw: 0, where: "pickup", level: 20 }]); const cow = add(S, f, "cow"); run(S, f, 4);
  assert.equal(cow.thirst, 0); assert.equal(f.objects[0].level, 20, "drank straight from the source tank");
  f.objects.push(tank(10)); run(S, f, 1); assert.ok(cow.thirst > 30, "did not drink from the bucket"); assert.ok(f.objects[1].level < 10);
});
test("حفظ ماء الدلو الذي يحمله اللاعب وإبقاؤه ضمن السعة", () => {
  const f = ST.sanitizeFarm({ bucketWater: 7.5 }); assert.equal(f.bucketWater, 7.5); assert.equal(ST.sanitizeFarm({ bucketWater: 999 }).bucketWater, cfg.objects.water_bucket.capacity); assert.equal(ST.sanitizeFarm({ bucketWater: -3 }).bucketWater, 0); assert.equal(ST.sanitizeFarm({ bucketWater: "x" }).bucketWater, 0);
});
for (const [n, fn] of T) { try { fn(); pass++; console.log("  ✓", n); } catch (e) { fails++; console.log("  ✗", n, "\n    ", e.stack.split("\n").slice(0, 3).join(" | ")); } }
console.log(`${pass}/${T.length} passed`); process.exit(fails ? 1 : 0);
