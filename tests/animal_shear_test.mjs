// اختبارات المرحلة 7: قص الصوف (مقص في اليد) ← كيس صوف ← جمع ← بيع. منطق الخادم الحقيقي بلا شبكة.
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
const shop = { id: "farm", sells: ["shears", "milk_bucket_small"], buys: ["product"] };

let rn = 0; const rid = () => "r" + ++rn;
const world = (S, inv = {}) => ({ money: 100000, inv, farm: S.sanitizeFarm(), pos: { ...pen }, zoneOf: zone, blockedAt: () => false });
const buy = (S, w, type) => { const r = S.buyAnimal(w, type, rid()); assert.ok(r.ok, r.message); return r.animal; };
const run = (S, w, days) => { now += days * S.animal.dayMs(); return S.animal.simulate(w.farm, now); };
const H = (S, w, t, msg) => { if (w.autoHold !== false && t === "store.shear" && (w.inv.shears ?? 0) > 0 && w.farm.hand !== "shears") S.handle({ t: "store.hold", item: "shears" }, w, shop, market); return S.handle({ t, ...msg }, w, shop, market); };
const supplies = (w) => w.farm.objects.push({ id: "wb", type: "water_bucket", x: 0, z: 0, yaw: 0, where: "pickup", level: 1e6 }, { id: "fd", type: "feed", x: 1, z: 1, yaw: 0, where: "pickup", level: 1e6 });
const T = []; const test = (n, f) => T.push([n, f]);
const wool = (w) => w.farm.meat.filter((d) => d.item === "wool").reduce((s, d) => s + d.qty, 0);

test("المقص عنصر قابل للشراء والإمساك، والصوف منتج قابل للبيع (مسجَّلان)", () => {
  const { S } = mkSys(); assert.ok(ITEMS.shears && ITEMS.shears.kind === "tool"); assert.ok(ITEMS.wool && ITEMS.wool.kind === "product");
  const w = world(S, { shears: 1 }); const r = S.handle({ t: "store.hold", item: "shears" }, w, shop, market); assert.ok(r.ok); assert.equal(w.farm.hand, "shears");
});
test("الخراف البالغة فقط تُقَصّ: لا بقر ولا ماعز ولا دجاج ولا ثور، ولا الخروف الصغير", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 });
  for (const t of ["cow", "bull", "goat_doe", "goat_buck", "hen", "rooster"]) { const a = buy(S, w, t); now += 2000; const r = H(S, w, "store.shear", { animal: a.id }); assert.equal(r.ok, false, t); assert.match(r.message, /الخراف فقط/); }
  const lamb = S.animal.newAnimal("ewe", now, { adult: false, slot: 5 }); w.farm.animals.push(lamb);
  now += 2000; const r = H(S, w, "store.shear", { animal: lamb.id }); assert.equal(r.ok, false); assert.match(r.message, /صغير/); assert.equal(lamb.wool, 1); assert.equal(wool(w), 0);
  assert.equal(S.animal.describe(lamb, now).canShear, false); assert.equal(S.animal.describe(buy(S, w, "cow"), now).wool, undefined);
});
test("يلزم المقص في الحقيبة وفي اليد والقرب من الخروف، وحيوان غير مملوك مرفوض", () => {
  const { S } = mkSys(), w = world(S, {}), ewe = buy(S, w, "ewe"); now += 2000;
  assert.equal(H(S, w, "store.shear", { animal: ewe.id }).code, "no_shears"); w.inv.shears = 1; w.autoHold = false;
  assert.equal(H(S, w, "store.shear", { animal: ewe.id }).code, "no_hand"); w.autoHold = true;
  w.pos = { x: pen.x + 90, z: pen.z + 90 }; assert.equal(H(S, w, "store.shear", { animal: ewe.id }).code, "far"); w.pos = { ...pen };
  assert.equal(H(S, w, "store.shear", { animal: "غريب" }).ok, false);
  assert.equal(ewe.wool, 1, "لم يُقَصّ شيء بسبب الرفض"); assert.equal(wool(w), 0);
  assert.ok(H(S, w, "store.shear", { animal: ewe.id }).ok);
});
test("القص: النعجة 3 والكبش 4 وحدات صوف تظهر ككيس على الأرض، ويصفَّر صوف الحيوان فقط", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 }), ewe = buy(S, w, "ewe"), ram = buy(S, w, "ram"), other = buy(S, w, "ewe"); now += 2000;
  const r = H(S, w, "store.shear", { animal: ewe.id }); assert.ok(r.ok); assert.equal(r.sheared, 3); assert.match(r.message, /قصصت/);
  assert.equal(ewe.wool, 0); assert.equal(other.wool, 1, "خروف آخر لم يتأثر"); assert.equal(S.animal.describe(ewe, now).canShear, false);
  now += 2000; assert.ok(H(S, w, "store.shear", { animal: ram.id }).ok); assert.equal(wool(w), 7);
  const bag = w.farm.meat[0]; assert.equal(bag.item, "wool"); assert.ok(Number.isFinite(bag.x) && Number.isFinite(bag.z));
});
test("لا قص متتالٍ: الطلب المكرر السريع يُتجاهل، وبعده يُرفض حتى ينمو الصوف، ولا يتضاعف الناتج", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 }), ewe = buy(S, w, "ewe"); now += 2000;
  assert.ok(H(S, w, "store.shear", { animal: ewe.id }).ok); const dup = H(S, w, "store.shear", { animal: ewe.id }); assert.ok(dup.ok && dup.silent, "طلب مكرر في الفاصل: صامت"); assert.equal(wool(w), 3);
  now += 2000; const r = H(S, w, "store.shear", { animal: ewe.id }); assert.equal(r.ok, false); assert.equal(r.code, "not_ready"); assert.match(r.message, /لم ينمُ/); assert.equal(wool(w), 3);
  for (let i = 0; i < 20; i++) { now += 2000; assert.equal(H(S, w, "store.shear", { animal: ewe.id }).ok, false); } assert.equal(wool(w), 3);
});
test("الصوف ينمو تدريجياً مع الزمن، ولا يُقصّ قبل readyAt ثم يُقصّ بعده", () => {
  const { S, cfg } = mkSys(), w = world(S, { shears: 1 }), ewe = buy(S, w, "ewe"); supplies(w); now += 2000;
  assert.ok(H(S, w, "store.shear", { animal: ewe.id }).ok); w.farm.meat.length = 0;
  run(S, w, 1); const g1 = ewe.wool; assert.ok(g1 > 0.1 && g1 < 0.2, "يوم واحد من " + cfg.shear.regrowDays + " ≈ 0.167: " + g1);
  run(S, w, 1); assert.ok(ewe.wool > g1); assert.equal(S.animal.describe(ewe, now).canShear, false); now += 2000; assert.equal(H(S, w, "store.shear", { animal: ewe.id }).code, "not_ready");
  run(S, w, 3.0); assert.ok(ewe.wool < cfg.shear.readyAt, "5.0 يوم: " + ewe.wool); now += 2000; assert.equal(H(S, w, "store.shear", { animal: ewe.id }).code, "not_ready");
  run(S, w, 0.3); assert.ok(ewe.wool >= cfg.shear.readyAt, "5.3 يوم: " + ewe.wool); assert.ok(S.animal.describe(ewe, now).canShear);
  now += 2000; const r = H(S, w, "store.shear", { animal: ewe.id }); assert.ok(r.ok); assert.ok(r.sheared >= 2 && r.sheared <= 3);
});
test("نمو الصوف يتأثر بالصحة والتغذية: الجائع العطشان المريض أبطأ بوضوح", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 }), good = buy(S, w, "ewe"), bad = buy(S, w, "ewe"); supplies(w); now += 2000;
  good.wool = 0; bad.wool = 0; w.farm.objects.length = 0;     // بلا طعام ولا ماء: يجوعان معاً، فنقارن بتثبيت الحالتين يدوياً كل خطوة
  const SY = S.animal; for (let i = 0; i < 60; i++) { good.hunger = good.thirst = good.health = 100; bad.hunger = 5; bad.thirst = 5; bad.health = 20; run(S, w, 0.05); }
  assert.ok(good.wool > 0.4, "جيد " + good.wool); assert.ok(bad.wool > 0 && bad.wool < good.wool * 0.5, `سيئ ${bad.wool} مقابل جيد ${good.wool}`);
  assert.ok(SY.describe(good, now).woolRate > SY.describe(bad, now).woolRate * 2, "المعدل المعروض للعميل يعكس الحالة");
});
test("الغياب الطويل: الصوف لا يتجاوز 1 والمحاكاة سريعة، ولا يزيد الصوف في الحيوان الذي لا ينمو", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 }), ewe = buy(S, w, "ewe"); supplies(w); now += 2000; assert.ok(H(S, w, "store.shear", { animal: ewe.id }).ok);
  const t0 = performance.now(); run(S, w, 5000); assert.ok(performance.now() - t0 < 1500); assert.equal(ewe.wool, 1);
});
test("جمع الصوف يضيفه للحقيبة كمنتج، وجزئياً عند امتلاء الحقيبة، وبعيداً مرفوض", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 }), ewe = buy(S, w, "ewe"), ram = buy(S, w, "ram"); now += 2000; H(S, w, "store.shear", { animal: ewe.id }); now += 2000; H(S, w, "store.shear", { animal: ram.id });
  const a = w.farm.meat[0]; w.pos = { x: pen.x + 70, z: pen.z + 70 }; assert.equal(S.handle({ t: "store.collectMeat", meat: a.id }, w, shop, market).code, "far"); w.pos = { ...pen };
  const r = S.handle({ t: "store.collectMeat", meat: a.id }, w, shop, market); assert.ok(r.ok); assert.match(r.message, /الصوف/); assert.equal(w.inv.wool, 3); assert.equal(wool(w), 4);
  SLOTS = 1; const b = w.farm.meat[0]; const r2 = S.handle({ t: "store.collectMeat", meat: b.id }, w, shop, market); SLOTS = 30;
  assert.equal(r2.ok, false); assert.equal(r2.code, "full"); assert.equal(wool(w), 4, "لم يضِع شيء");
  assert.ok(S.handle({ t: "store.collectMeat", meat: b.id }, w, shop, market).ok); assert.equal(w.inv.wool, 7); assert.equal(wool(w), 0);
});
test("الصوف يُباع عبر SELL AREA بسعره، ويُخصم من الكمية المباعة فقط", () => {
  const { S } = mkSys(), w = world(S, { shears: 1, wool: 5 });
  assert.ok(S.handle({ t: "store.sellPut", item: "wool", qty: 5 }, w, shop, market).ok); assert.equal(w.farm.sellArea.wool, 5);
  const lst = S.listing(shop, w, market); const row = lst.sell.find((x) => x.id === "wool"); assert.equal(row.qty, 5); assert.equal(row.unit, 12); assert.equal(row.total, 60);
  const m0 = w.money, r = S.handle({ t: "store.sellConfirm", selection: [{ id: "wool", qty: 2 }], rid: rid() }, w, shop, market); assert.ok(r.ok); assert.equal(w.money - m0, 24); assert.equal(w.farm.sellArea.wool, 3);
});
test("الحفظ: مستوى الصوف وأكياس الصوف تبقى بعد إعادة التحميل، والسجل القديم يُعتبر صوفاً كاملاً", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 }), ewe = buy(S, w, "ewe"), ram = buy(S, w, "ram"); supplies(w); now += 2000; H(S, w, "store.shear", { animal: ewe.id }); run(S, w, 2);
  const saved = JSON.parse(JSON.stringify(w.farm)), f2 = S.sanitizeFarm(saved), e2 = f2.animals.find((a) => a.id === ewe.id), r2 = f2.animals.find((a) => a.id === ram.id);
  assert.ok(Math.abs(e2.wool - ewe.wool) < 1e-9 && e2.wool > 0 && e2.wool < 0.5); assert.equal(r2.wool, 1); assert.equal(f2.meat.filter((d) => d.item === "wool").reduce((s, d) => s + d.qty, 0), 3);
  const old = JSON.parse(JSON.stringify(w.farm)); for (const a of old.animals) delete a.wool; const f3 = S.sanitizeFarm(old); assert.ok(f3.animals.filter((a) => a.type === "ewe" || a.type === "ram").every((a) => a.wool === 1), "قديم بلا صوف = كامل");
  assert.equal(f3.animals.find((a) => a.type === "ewe").hunger === undefined, false);
  const evil = JSON.parse(JSON.stringify(w.farm)); evil.animals[0].wool = 99; evil.animals[1].wool = -4; evil.meat.push({ id: "x", item: "wool", qty: 999, x: 0, z: 0 }, { id: "y", item: "gold", qty: 1, x: 0, z: 0 });
  const f4 = S.sanitizeFarm(evil); assert.ok(f4.animals.every((a) => a.wool === undefined || (a.wool >= 0 && a.wool <= 1))); assert.ok(f4.meat.every((d) => d.item === "wool" || /^meat_/.test(d.item)) && !f4.meat.some((d) => d.id === "x" || d.id === "y"), "كيس مزوَّر مرفوض");
});
test("الحيوان لا يُقصّ والوصف للعميل: wool/canShear/woolRate للخراف فقط، والمرحلة السابقة لم تتأثر (حلب ولحم)", () => {
  const { S } = mkSys(), w = world(S, { shears: 1, milk_bucket_small: 1, butcher_knife: 1 }), cow = buy(S, w, "cow"), ewe = buy(S, w, "ewe"); supplies(w); run(S, w, 1);
  const d = S.animal.describe(ewe, now); assert.equal(d.wool, 1); assert.equal(d.canShear, true); assert.equal(d.woolReady, 0.85); assert.equal(d.woolRate, 0, "كامل: لا نمو");
  assert.ok(S.animal.describe(cow, now).canMilk !== undefined && S.animal.describe(cow, now).wool === undefined);
  S.handle({ t: "store.hold", item: "milk_bucket_small" }, w, shop, market); now += 1000; assert.ok(S.handle({ t: "store.milk", animal: cow.id }, w, shop, market).ok);
  S.handle({ t: "store.hold", item: "butcher_knife" }, w, shop, market); assert.ok(S.handle({ t: "store.butcher", animal: ewe.id }, w, shop, market).ok); assert.ok(w.farm.meat.some((m) => /^meat_sheep_knife$/.test(m.item)));
});
test("سقف الأشياء الملقاة (32): لا قص إذا امتلأت القائمة ولا يفقد الصوف", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 }), ewe = buy(S, w, "ewe"); now += 2000;
  for (let i = 0; i < 32; i++) w.farm.meat.push({ id: "m" + i, item: "meat_beef_knife", qty: 1, x: 0, z: 0 });
  const r = H(S, w, "store.shear", { animal: ewe.id }); assert.equal(r.code, "drops_full"); assert.equal(ewe.wool, 1, "الصوف باقٍ على الخروف");
});
test("إفلات المقص من اليد أو نفاده يمنع القص (الخادم هو المرجع)", () => {
  const { S } = mkSys(), w = world(S, { shears: 1 }), ewe = buy(S, w, "ewe"); now += 2000; S.handle({ t: "store.hold", item: "shears" }, w, shop, market); S.handle({ t: "store.hold", item: null }, w, shop, market); w.autoHold = false;
  assert.equal(H(S, w, "store.shear", { animal: ewe.id }).code, "no_hand"); w.autoHold = true; S.handle({ t: "store.hold", item: "shears" }, w, shop, market); delete w.inv.shears; S.handle({ t: "store.open" }, w, shop, market); assert.equal(w.farm.hand, null);
  w.autoHold = false; assert.equal(H(S, w, "store.shear", { animal: ewe.id }).ok, false);
});

let ok = 0; for (const [n, f] of T) { try { f(); console.log("  ✓", n); ok++; } catch (e) { console.log("  ✗", n, "\n   ", e.message.split("\n").slice(0, 6).join("\n    ")); } }
console.log(`${ok}/${T.length} passed`); process.exit(ok === T.length ? 0 : 1);
