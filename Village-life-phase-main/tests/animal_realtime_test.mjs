// الزمن الحقيقي (يوم = 12 دقيقة): المحاكاة بخطوات صغيرة فيشرب الحيوان العطشان من الدلو خلال ثوانٍ، ولا يتسارع الجوع بسبب كثرة الاستدعاءات.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createStoreSystem, loadAnimalConfig } from "../store_system.mjs";
const def = (id, name, kind, base, stack, icon, desc) => [id, { id, name, kind, base, stack, icon, desc }];
const root = new URL("..", import.meta.url).pathname, layout = JSON.parse(readFileSync(root + "store_layout.json", "utf8"));
const cfg = loadAnimalConfig(root + "animal_config.json", {}); let now = 1e12;
const S = createStoreSystem({ ITEMS: {}, def, canAdd: () => true, addItem() {}, removeItem() {}, MAX_MONEY: 1e9, randomUUID, animalCfg: cfg, layout, rng: Math.random, clock: () => now });
let pass = 0; const t = (n, f) => { try { f(); pass++; console.log("  ✓", n); } catch (e) { console.log("  ✗", n, "\n   ", e.message); process.exitCode = 1; } };
const farm = (...objs) => { const f = S.sanitizeFarm(); f.objects.push(...objs); f.lastSim = now; return f; };
const bucket = (level) => ({ id: "b", type: "water_bucket", x: 0, z: 0, yaw: 0, where: "pickup", level });
t("الحيوان العطشان يشرب من الدلو خلال ثوانٍ حقيقية وينقص الدلو", () => {
  const f = farm(bucket(10)), cow = S.animal.newAnimal("cow", now, { adult: true, slot: 0 }); f.animals.push(cow); cow.thirst = 20;
  for (let s = 5; s <= 30; s += 5) { now += 5000; S.animal.simulate(f, now); }
  assert.ok(cow.thirst > 70, "thirst " + cow.thirst); assert.ok(f.objects[0].level < 10 - 1, "bucket " + f.objects[0].level);
});
t("كثرة الاستدعاءات لا تُسرّع الجوع والعطش (دقيقة حقيقية ≈ 2.8 جوع)", () => {
  const f = farm(), cow = S.animal.newAnimal("cow", now, { adult: true, slot: 0 }); f.animals.push(cow);
  for (let i = 0; i < 60; i++) { now += 1000; S.animal.simulate(f, now); }
  assert.ok(cow.hunger > 96 && cow.hunger < 99.5, "hunger " + cow.hunger); assert.ok(cow.thirst > 93 && cow.thirst < 99, "thirst " + cow.thirst);
});
t("الخطوة صغيرة (≤ 20 ثانية حقيقية) والغياب الطويل محدود الكلفة", () => {
  assert.ok(cfg.stepDays * cfg.dayRealMinutes * 60 <= 20, "step " + cfg.stepDays * cfg.dayRealMinutes * 60 + "s");
  const f = farm(bucket(1e6)), a = S.animal.newAnimal("cow", now, { adult: true, slot: 0 }); f.animals.push(a, S.animal.newAnimal("hen", now, { adult: true, slot: 1 }));
  const t0 = performance.now(); now += 400 * 24 * 3600 * 1000; S.animal.simulate(f, now); assert.ok(performance.now() - t0 < 1500, "slow catch-up");
});
console.log(`${pass}/3 passed`);
