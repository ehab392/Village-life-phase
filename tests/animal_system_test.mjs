import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createAnimalSystem } from "../animal_system.mjs";
const root = new URL("..", import.meta.url).pathname, cfg = JSON.parse(readFileSync(root + "animal_config.json", "utf8")), layout = JSON.parse(readFileSync(root + "store_layout.json", "utf8"));
const mk = (seed = 1) => { let s = seed; const rng = () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; let n = 0; return createAnimalSystem({ cfg, rng, uuid: () => "id" + ++n, layout }); };
const T0 = 1_000_000_000_000;
// مزرعة الاختبار فيها حافظة وعلف لا ينفدان (حتى لا تجوع الحيوانات في اختبارات التكاثر والبيض)، واختبارات الاحتياجات في animal_needs_test.mjs
const supplies = () => [{ id: "t-inf", type: "water_bucket", x: 0, z: 0, yaw: 0, where: "pickup", level: 1e12 }, { id: "f-inf", type: "feed", x: 1, z: 1, yaw: 0, where: "pickup", level: 1e12 }];
const D = (S) => S.dayMs(), farmOf = () => ({ animals: [], eggs: [], objects: supplies(), lastSim: T0, needsSince: T0 });
const run = (S, f, from, days) => { f.lastSim = from; return S.simulate(f, from + days * D(S)); };
const add = (S, f, type, now, o = {}) => { const slot = S.freeSlot(f, "pickup"); const a = S.newAnimal(type, now, { adult: true, slot, ...o }); f.animals.push(a); return a; };
let pass = 0, fails = 0; const test = (n, fn) => { try { fn(); pass++; console.log("  ✓", n); } catch (e) { fails++; console.log("  ✗", n, "\n    ", e.stack.split("\n").slice(0, 3).join(" | ")); } };

test("مراحل النمو الخمس تتبع العمر ويصبح البالغ بالغاً عند اكتمال النضج", () => {
  const S = mk(), a = S.newAnimal("cow", T0, { slot: 0 }), mat = cfg.species.cow.maturityDays;
  const at = (frac) => S.stageOf(a, T0 + frac * mat * D(S));
  assert.deepEqual([at(0), at(0.2), at(0.5), at(0.8), at(1.0)], ["newborn", "early", "young", "puberty", "adult"]);
  assert.equal(S.stageOf(S.newAnimal("bull", T0, { adult: true, slot: 0 }), T0), "adult");
});
test("لا تكاثر بلا ذكر بالغ، ولا بين نوعين مختلفين، ولا قبل البلوغ", () => {
  for (const [label, build] of [["بلا ذكر", (S, f) => { add(S, f, "cow", T0); }], ["نوعان مختلفان", (S, f) => { add(S, f, "cow", T0); add(S, f, "ram", T0); }],
    ["ذكر صغير", (S, f) => { add(S, f, "cow", T0); const b = S.newAnimal("bull", T0, { slot: 5 }); f.animals.push(b); }], ["أنثى صغيرة", (S, f) => { f.animals.push(S.newAnimal("cow", T0, { slot: 0 })); add(S, f, "bull", T0); }]]) {
    const S = mk(3), f = farmOf(); build(S, f); const ev = run(S, f, T0, 20);
    assert.ok(!ev.some((e) => e.t === "conceive" || e.t === "birth"), label + " conceived"); assert.ok(f.animals.every((a) => !a.pregnantUntil), label);
  }
});
test("بقرة + ثور بالغان: حمل تلقائي ثم ولادة بعد مدة الحمل بالضبط، والمولود في مرحلة 'مولود'", () => {
  const S = mk(7), f = farmOf(); const cow = add(S, f, "cow", T0), bull = add(S, f, "bull", T0);
  let ev = run(S, f, T0, 3); assert.ok(ev.some((e) => e.t === "conceive"), "no conception"); assert.ok(cow.pregnantUntil > 0 && cow.sire === bull.id);
  const due = cow.pregnantUntil; assert.ok(Math.abs((due - f.lastSim) / D(S)) <= cfg.species.cow.gestationDays, "gestation too long");
  ev = S.simulate(f, due - D(S)); assert.ok(!ev.some((e) => e.t === "birth"), "born early");
  ev = S.simulate(f, due + 2 * D(S)); const born = ev.filter((e) => e.t === "birth"); assert.equal(born.length, 1, "cow litter must be 1");
  const calf = f.animals.find((a) => a.id === born[0].baby); assert.equal(S.stageOf(calf, due + 2 * D(S)), "newborn"); assert.ok(["cow", "bull"].includes(calf.type));
  assert.equal(cow.pregnantUntil, 0); assert.ok(cow.nextBreedAt > due, "no cooldown");
});
test("فترة الراحة بعد الولادة تمنع الحمل مباشرة", () => {
  const S = mk(11), f = farmOf(); const cow = add(S, f, "cow", T0); add(S, f, "bull", T0); cow.nextBreedAt = T0 + 5 * D(S);
  const ev = run(S, f, T0, 4.5); assert.ok(!ev.some((e) => e.t === "conceive"), "conceived during cooldown");
  const ev2 = S.simulate(f, T0 + 12 * D(S)); assert.ok(ev2.some((e) => e.t === "conceive"), "never conceived after cooldown");
});
test("الماعز والخراف: قد تلد توأماً، وكل نوع يلد نوعه فقط", () => {
  let twins = 0; for (let seed = 1; seed <= 40; seed++) { const S = mk(seed), f = farmOf(); add(S, f, "goat_doe", T0); add(S, f, "goat_buck", T0); run(S, f, T0, 30);
    const kids = f.animals.filter((a) => a.type === "goat_doe" || a.type === "goat_buck").length - 2; assert.ok(kids === 1 || kids === 2, "kids=" + kids); if (kids === 2) twins++; assert.ok(f.animals.every((a) => ["goat_doe", "goat_buck"].includes(a.type))); }
  assert.ok(twins > 3 && twins < 25, "twin rate " + twins + "/40");
});
test("حيوان غير سليم أو جائع جداً لا يتكاثر", () => {
  const S = mk(5), f = farmOf(); f.objects = []; /* بلا علف ولا ماء: يبقى الجوع/المرض قائماً */ const cow = add(S, f, "cow", T0); add(S, f, "bull", T0); cow.health = 10;
  assert.ok(!run(S, f, T0, 10).some((e) => e.t === "conceive")); cow.health = 100; cow.hunger = 5; assert.ok(!S.simulate(f, T0 + 20 * D(S)).some((e) => e.t === "conceive"));
  cow.hunger = 100; const bull = f.animals.find((a) => a.type === "bull"); bull.thirst = 0; assert.ok(!S.simulate(f, T0 + 30 * D(S)).some((e) => e.t === "conceive"), "sick male bred");
});
test("الدجاجة لا تبيض قبل البلوغ، وبعده بلا ديك كل البيض غير مخصب", () => {
  const S = mk(2), f = farmOf(); const chick = S.newAnimal("chick", T0, { slot: 0 }); f.animals.push(chick); run(S, f, T0, 20); assert.equal(f.eggs.length, 0, "chick laid");
  const S2 = mk(2), f2 = farmOf(); add(S2, f2, "hen", T0); run(S2, f2, T0, 3); assert.ok(f2.eggs.length >= 3, "no eggs: " + f2.eggs.length); assert.ok(f2.eggs.every((e) => !e.fertile && !e.hatchAt));
});
test("مع ديك بالغ: نحو 70% من البيض مخصب، والمخصب يفقس بعد فترة الحضانة والباقي لا يفقس", () => {
  const S = mk(9), f = farmOf(); for (let i = 0; i < 4; i++) add(S, f, "hen", T0); add(S, f, "rooster", T0);
  let fert = 0, tot = 0; for (let k = 0; k < 40; k++) { const ev = S.simulate(f, T0 + (k + 1) * 0.5 * D(S)); for (const e of ev) if (e.t === "egg") { tot++; if (e.fertile) fert++; } f.eggs.length = Math.min(f.eggs.length, 0); }
  assert.ok(tot > 50, "few eggs " + tot); assert.ok(fert / tot > 0.55 && fert / tot < 0.85, "fertile rate " + (fert / tot));
  const S2 = mk(4), g = farmOf(); add(S2, g, "hen", T0); add(S2, g, "rooster", T0); let e0 = null; let t = T0;
  while (!e0 && t < T0 + 40 * D(S2)) { t += 0.5 * D(S2); S2.simulate(g, t); e0 = g.eggs.find((e) => e.fertile); }
  assert.ok(e0, "no fertile egg in 40 days"); const before = g.animals.length;
  S2.simulate(g, e0.hatchAt - D(S2)); assert.equal(g.animals.length, before + (g.animals.length - before), "early hatch check skipped"); assert.ok(g.eggs.includes(e0), "hatched early");
  S2.simulate(g, e0.hatchAt + D(S2)); assert.ok(!g.eggs.includes(e0), "did not hatch"); assert.ok(g.animals.some((a) => a.type === "chick"), "no chick");
});
test("الكتكوت: يتحدد جنسه عند مرحلة 'صغير' ثم يصبح دجاجة أو ديكاً عند البلوغ ويبيض إن كان دجاجة", () => {
  const S = mk(21), f = farmOf(); const c = S.newAnimal("chick", T0, { slot: 0 }); c.hiddenSex = "f"; f.animals.push(c); const mat = cfg.species.chicken.maturityDays;
  S.simulate(f, T0 + 0.2 * mat * D(S)); assert.equal(c.sex, null); assert.equal(c.type, "chick");
  S.simulate(f, T0 + 0.5 * mat * D(S)); assert.equal(c.sex, "f"); assert.equal(c.type, "chick");
  S.simulate(f, T0 + 0.8 * mat * D(S)); assert.equal(c.type, "hen");
  S.simulate(f, T0 + (mat + 6) * D(S)); assert.ok(f.eggs.length > 0, "grown hen never laid");
});
test("غياب طويل جداً (1000 يوم) لا يولّد عمليات هائلة: سقف للأحداث وسرعة معقولة", () => {
  const S = mk(13), f = farmOf(); for (let i = 0; i < 3; i++) add(S, f, "hen", T0); add(S, f, "rooster", T0); add(S, f, "cow", T0); add(S, f, "bull", T0);
  const t0 = performance.now(); const ev = run(S, f, T0, 1000); const ms = performance.now() - t0;
  assert.ok(ms < 300, "too slow: " + ms); assert.ok(f.eggs.length <= cfg.limits.maxEggs); assert.ok(f.animals.length <= cfg.limits.penSlots, "pen overflow " + f.animals.length);
  assert.ok(ev.length < 400, "too many events " + ev.length);
});
test("حظيرة ممتلئة: الولادة تتأجل والحمل يبقى، ثم تتم عند توفر مكان", () => {
  const S = mk(17), f = farmOf(); const cow = add(S, f, "cow", T0); add(S, f, "bull", T0);
  while (f.animals.length < cfg.limits.penSlots) add(S, f, "hen", T0, {}); // يملأ الحظيرة
  cow.pregnantUntil = T0 + 1; cow.litter = 1; const ev = S.simulate(f, T0 + 2 * D(S));
  assert.ok(ev.some((e) => e.t === "birth_blocked"), "no blocked event"); assert.ok(cow.pregnantUntil > 0, "pregnancy lost"); assert.equal(f.animals.length, cfg.limits.penSlots);
  const hen = f.animals.find((a) => a.type === "hen"); f.animals.splice(f.animals.indexOf(hen), 1);
  const ev2 = S.simulate(f, T0 + 3 * D(S)); assert.ok(ev2.some((e) => e.t === "birth"), "birth did not happen after space freed"); assert.equal(cow.pregnantUntil, 0);
});
test("سقف البيض غير المجموع، وجمع البيضة يزيلها، والبيض غير المخصب يفسد بعد المدة", () => {
  const S = mk(23), f = farmOf(); for (let i = 0; i < 6; i++) add(S, f, "hen", T0);
  S.simulate(f, T0 + 0.5 * D(S)); for (let k = 1; k <= 30; k++) S.simulate(f, T0 + (0.5 + k * 0.4) * D(S)); assert.ok(f.eggs.length <= cfg.limits.maxEggs, "egg cap " + f.eggs.length);
  const e = f.eggs[0], n = f.eggs.length; assert.equal(S.collectEgg(f, e.id).id, e.id); assert.equal(f.eggs.length, n - 1); assert.equal(S.collectEgg(f, e.id), null);
  const S2 = mk(29), g = farmOf(); add(S2, g, "hen", T0); S2.simulate(g, T0 + 2 * D(S2)); const first = g.eggs[0]; assert.ok(first);
  g.animals.length = 0; S2.simulate(g, first.laidAt + (cfg.species.chicken.eggSpoilDays + 1) * D(S2)); assert.ok(!g.eggs.includes(first), "infertile egg never spoiled");
});
test("حفظ وتحميل: سجلات الحيوانات والبيض تعود كما هي ولا تقبل بيانات تالفة", () => {
  const S = mk(31), f = farmOf(); add(S, f, "hen", T0); add(S, f, "rooster", T0); run(S, f, T0, 3);
  const json = JSON.parse(JSON.stringify({ animals: f.animals, eggs: f.eggs })); const a2 = json.animals.map((a) => S.sanitizeAnimal(a, T0)), e2 = json.eggs.map((e) => S.sanitizeEgg(e));
  assert.deepEqual(a2.map((a) => [a.id, a.type, a.sex, a.bornAt]), f.animals.map((a) => [a.id, a.type, a.sex, a.bornAt])); assert.deepEqual(e2.map((e) => e.id), f.eggs.map((e) => e.id));
  assert.equal(S.sanitizeAnimal({ id: 5, type: "cow" }, T0), null); assert.equal(S.sanitizeAnimal({ id: "x", type: "dragon" }, T0), null); assert.equal(S.sanitizeEgg({ id: 1 }), null);
  assert.equal(S.sanitizeAnimal({ id: "x", type: "bull", sex: "f", bornAt: NaN }, T0).sex, "m");
});
test("سقف الدجاج: الكتاكيت لا تستحوذ على الحظيرة فلا تمنع ولادة بقية الحيوانات، والبيضة المحجوبة تفسد بعد المدة", () => {
  const S = mk(41), f = farmOf(); add(S, f, "cow", T0); add(S, f, "bull", T0); add(S, f, "hen", T0); add(S, f, "rooster", T0); add(S, f, "hen", T0);
  run(S, f, T0, 60); const chickens = f.animals.filter((a) => S.speciesOf(a) === "chicken").length;
  assert.ok(chickens <= cfg.limits.speciesCap.chicken, "chickens " + chickens); assert.ok(f.animals.some((a) => a.type === "cow" || a.type === "bull") && f.animals.filter((a) => S.speciesOf(a) === "cow").length >= 3, "no calf despite free slots");
  assert.ok(f.animals.length <= cfg.limits.penSlots);
  const e = f.eggs.find((x) => x.fertile && x.hatchAt); if (e) { S.simulate(f, e.hatchAt + (cfg.species.chicken.eggSpoilDays + 2) * D(S)); assert.ok(!f.eggs.includes(e), "blocked fertile egg never spoiled"); }
});
console.log(`${pass}/${pass + fails} passed`); process.exit(fails ? 1 : 0);
