// animal_system.mjs — المرحلة 2: الذكور والإناث والتكاثر والمواليد والنمو والبيض والفقس.
// وحدة صافية: الزمن (now) والعشوائية (rng) يُمرَّران إليها، فتُختبر دقيقاً. تعمل على بيانات المزرعة (farm.animals / farm.eggs / farm.lastSim).
// المبدأ: العمر محسوب من bornAt (لا يتراكم)، والأحداث (حمل/ولادة/بيض/فقس) تُحاكى بخطوات زمنية ثابتة مع سقف للخطوات
// عند الغياب الطويل، فلا تتراكم عمليات هائلة (الزمن الزائد يقدّم العمر فقط).

import { createNeedsSystem } from "./animal_needs.mjs";

export const TYPE_INFO = {
  cow: { species: "cow", sex: "f" }, bull: { species: "cow", sex: "m" },
  goat_doe: { species: "goat", sex: "f" }, goat_buck: { species: "goat", sex: "m" },
  ewe: { species: "sheep", sex: "f" }, ram: { species: "sheep", sex: "m" },
  hen: { species: "chicken", sex: "f" }, rooster: { species: "chicken", sex: "m" },
  chick: { species: "chicken", sex: null },
};
// المرحلة 6: الحليب (بقرة وأنثى الماعز فقط)
const MILK_SPECIES = { cow: "cow", goat_doe: "goat" };
// المرحلة 7: الصوف (النعجة والكبش)
const WOOL_TYPES = { ewe: true, ram: true };
export const STAGES = ["newborn", "early", "young", "puberty", "adult"];

export function createAnimalSystem({ cfg, rng = Math.random, uuid, layout }) {
  const dayMs = () => cfg.dayRealMinutes * 60000, stepMs = () => cfg.stepDays * dayMs();
  const SP = cfg.species, L = cfg.limits;
  const penSlots = L.penSlots;

  // ---- العمر والمرحلة ----
  const speciesOf = (a) => TYPE_INFO[a.type].species;
  const ageDays = (a, now) => Math.max(0, (now - a.bornAt) / dayMs());
  const maturity = (a) => SP[speciesOf(a)].maturityDays;
  function stageOf(a, now) {
    const f = ageDays(a, now) / maturity(a), S = cfg.stageFractions;
    return f < S.newborn ? "newborn" : f < S.early ? "early" : f < S.young ? "young" : f < S.puberty ? "puberty" : "adult";
  }
  const isAdult = (a, now) => stageOf(a, now) === "adult";
  const NEEDS = createNeedsSystem({ cfg, speciesOf, uuid, ageFrac: (a, now) => Math.min(1, ageDays(a, now) / maturity(a)) });
  const MK = cfg.milk, milkSp = (a) => MILK_SPECIES[a.type] ?? null;
  const lactating = (a, t) => !MK.requireBirth || (a.lactatingUntil || 0) > t;
  const canMilk = (a, t) => !!milkSp(a) && isAdult(a, t) && lactating(a, t);                 // الأنثى البالغة في مرحلة إنتاج الحليب
  const milkCap = (a) => (milkSp(a) ? MK[milkSp(a)].capacity : 0);
  const SH = cfg.shear, shearSp = (a) => !!WOOL_TYPES[a.type];
  const woolOf = (a) => (Number.isFinite(a.wool) ? Math.min(1, Math.max(0, a.wool)) : 1);       // سجل قديم بلا صوف = صوف كامل
  const shearable = (a, t) => shearSp(a) && isAdult(a, t) && woolOf(a) >= SH.readyAt;           // خروف بالغ وصوفه نما
  // سرعة نمو الصوف تتأثر بالصحة والجوع والعطش (من minRate عند السوء إلى 1 عند الصحة والتغذية الكاملة)
  const woolFactor = (a) => SH.minRate + (1 - SH.minRate) * Math.min(1, Math.max(0, Math.min(a.hunger, a.thirst, a.health) / SH.needsFullAt));
  const needsOk = (a, extra = {}) => a.health >= cfg.needs.minHealth && a.hunger >= Math.max(cfg.needs.minHunger, extra.minHunger ?? 0) && a.thirst >= Math.max(cfg.needs.minThirst, extra.minThirst ?? 0);

  // ---- سجلات ----
  function newAnimal(type, now, { adult = false, where = "pickup", slot = null } = {}) {
    const info = TYPE_INFO[type]; if (!info) throw new Error("unknown type " + type);
    const mat = SP[info.species].maturityDays, a = {
      id: uuid(), type, sex: info.sex, where, slot, bornAt: adult ? now - mat * dayMs() * 1.02 : now,
      health: 100, hunger: 100, thirst: 100, pregnantUntil: 0, litter: 0, sire: null, nextBreedAt: 0, nextEggAt: 0, hiddenSex: null,
    };
    if (MILK_SPECIES[type]) { a.milk = 0; a.milkRestUntil = 0; a.lactatingUntil = 0; }
    if (WOOL_TYPES[type]) a.wool = 1;                                                // الخروف يولد بصوف كامل (الصغير لا يُقص قبل بلوغه)
    if (type === "hen") a.nextEggAt = now + eggInterval() * rng();      // أول بيضة بعد فترة عشوائية
    return a;
  }
  function eggInterval() { const c = SP.chicken, v = 1 + (rng() * 2 - 1) * c.eggVariance; return c.eggIntervalHours / 24 * dayMs() * v; }

  // ---- مواقع الحظيرة (إحداثيات المتجر المحلية) ----
  function slotPos(slot) {
    const P = layout.animalPen, col = P.cols[slot % P.cols.length], row = Math.floor(slot / P.cols.length);
    return { x: col, z: P.z_first + row * P.z_step };
  }
  function freeSlot(farm, where) {
    if (where !== "pickup") return 0;
    const used = new Set(farm.animals.filter((x) => x.where === "pickup").map((x) => x.slot));
    for (let s = 0; s < penSlots; s++) if (!used.has(s)) return s;
    return -1;
  }
  function eggPos(farm, hen) {
    if (hen.pos) return { x: +(hen.pos.x + rng() - 0.5).toFixed(2), z: +(hen.pos.z + rng() - 0.5).toFixed(2) };
    const P = layout.animalPen, c = slotPos(hen.slot ?? 0), clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    return { x: +clamp(c.x + (rng() * 2 - 1) * 0.9, P.x0 + 0.5, P.x1 - 0.5).toFixed(2), z: +clamp(c.z + (rng() * 2 - 1) * 0.9, P.z0 + 0.5, P.z1 - 0.5).toFixed(2) };
  }

  // ---- المحاكاة ----
  const adultMales = (farm, a, now) => farm.animals.filter((m) => m !== a && m.where === a.where && speciesOf(m) === speciesOf(a) && m.sex === "m" && isAdult(m, now) && needsOk(m));
  function pickLitter(list) { let r = rng(); for (const [n, p] of list) { if ((r -= p) < 0) return n; } return list[0][0]; }
  const blocked = (ev, key, o) => { if (!ev._seen) ev._seen = new Set(); if (!ev._seen.has(key)) { ev._seen.add(key); ev.push(o); } };   // حدث الانتظار يُبلَّغ مرة واحدة لكل محاكاة
  function step(farm, t, ev) {
    // 0) الجوع والعطش والصحة (قبل التكاثر والبيض كي تؤثر حالتهما عليهما فعلاً)
    if (NEEDS.step(farm, t, dayMs(), ev) && !ev._consume) { ev._consume = true; ev.push({ t: "consume" }); }
    // 0.5) امتلاء الضرع: بقرة/ماعز بالغة سليمة ومُغذّاة، ويتوقف بعد الحلب مدة راحة (فترة بين الحلبات)
    for (const a of farm.animals) {
      if (!canMilk(a, t) || !needsOk(a) || (a.milkRestUntil || 0) > t) continue;
      const m = MK[milkSp(a)], f = MK.minRate + (1 - MK.minRate) * Math.min(1, Math.min(a.hunger, a.thirst, a.health) / 70);
      a.milk = Math.min(m.capacity, (a.milk || 0) + m.perDay * cfg.stepDays * f);
    }
    // 0.6) نمو الصوف تدريجياً بعد القص (أبطأ مع الجوع والعطش والمرض)
    for (const a of farm.animals) {
      if (!shearSp(a) || woolOf(a) >= 1) continue;
      a.wool = Math.min(1, woolOf(a) + (cfg.stepDays / SH.regrowDays) * woolFactor(a));
    }
    // 1) الولادات
    for (const a of [...farm.animals]) {
      if (a.pregnantUntil && a.pregnantUntil <= t) {
        const sp = SP[speciesOf(a)], free = freeSlot(farm, a.where);
        const need = a.litter || 1; let made = 0;
        for (let i = 0; i < need; i++) {
          const fs = freeSlot(farm, a.where); if (fs < 0 || farm.animals.length >= L.maxAnimals) break;
          const sex = rng() < 0.5 ? "f" : "m", baby = newAnimal(sex === "f" ? sp.F : sp.M, t, { where: a.where, slot: fs });
          if (a.pos) baby.pos = { ...a.pos };
          farm.animals.push(baby); made++; ev.push({ t: "birth", mother: a.id, baby: baby.id, type: baby.type });
        }
        if (made > 0 && MILK_SPECIES[a.type]) a.lactatingUntil = t + MK.lactationDays * dayMs();     // الولادة تبدأ موسم الحليب
        if (made === need) { a.pregnantUntil = 0; a.litter = 0; a.sire = null; a.nextBreedAt = t + sp.cooldownDays * dayMs(); }
        else if (made > 0) { a.litter = need - made; ev.push({ t: "birth_partial", mother: a.id }); }
        else if (free < 0) blocked(ev, "b" + a.id, { t: "birth_blocked", mother: a.id });          // الحظيرة ممتلئة: يبقى الحمل قائماً حتى يتوفر مكان
      }
    }
    // 2) الفقس (الحظيرة ممتلئة أو بلغ الدجاج سقفه: تنتظر البيضة المخصبة ثم تفسد إن طال الانتظار)
    for (const e of [...farm.eggs]) {
      const spoilMs = SP.chicken.eggSpoilDays * dayMs();
      if (e.fertile && e.hatchAt && e.hatchAt <= t) {
        const fs = freeSlot(farm, e.where), cap = (L.speciesCap && L.speciesCap.chicken) || Infinity;
        const chickens = farm.animals.filter((x) => x.where === e.where && speciesOf(x) === "chicken").length;
        if (fs < 0 || farm.animals.length >= L.maxAnimals || chickens >= cap) {
          if (t - e.hatchAt >= spoilMs) { farm.eggs.splice(farm.eggs.indexOf(e), 1); ev.push({ t: "egg_spoiled", egg: e.id }); }
          else blocked(ev, "h" + e.id, { t: "hatch_blocked", egg: e.id });
          continue;
        }
        const chick = newAnimal("chick", t, { where: e.where, slot: fs }); chick.hiddenSex = rng() < 0.5 ? "f" : "m";
        if (e.where === "farm") chick.pos = { x: e.x, z: e.z };
        farm.animals.push(chick); farm.eggs.splice(farm.eggs.indexOf(e), 1); ev.push({ t: "hatch", egg: e.id, chick: chick.id });
      } else if (t - e.laidAt >= spoilMs && !(e.fertile && e.hatchAt)) {
        farm.eggs.splice(farm.eggs.indexOf(e), 1); ev.push({ t: "egg_spoiled", egg: e.id });
      }
    }
    // 3) نمو الكتاكيت: يتحدد الجنس عند مرحلة "صغير"، ويصبح النوع دجاجة/ديكاً عند البلوغ
    for (const a of farm.animals) {
      if (a.type !== "chick") continue; const st = stageOf(a, t);
      if (!a.sex && (st === "young" || st === "puberty" || st === "adult")) { a.sex = a.hiddenSex ?? (rng() < 0.5 ? "f" : "m"); ev.push({ t: "sex_revealed", id: a.id, sex: a.sex }); }
      if (st === "puberty" || st === "adult") { a.type = a.sex === "f" ? "hen" : "rooster"; if (a.type === "hen") a.nextEggAt = a.bornAt + maturity(a) * dayMs() + eggInterval() * rng(); ev.push({ t: "grown", id: a.id, type: a.type }); }
    }
    // 4) التلقيح (تلقائي: أنثى بالغة سليمة ويوجد ذكر بالغ سليم من نوعها في المكان نفسه)
    for (const a of farm.animals) {
      if (a.sex !== "f" || a.type === "hen" || a.type === "chick" || a.pregnantUntil || a.nextBreedAt > t) continue;
      const sp = SP[speciesOf(a)]; if (!isAdult(a, t) || !needsOk(a)) continue;
      const males = adultMales(farm, a, t); if (!males.length) continue;
      if (rng() < 1 - Math.pow(1 - sp.conceiveChancePerStep, cfg.stepDays / 0.25)) {   // الاحتمال معرَّف لخطوة 0.25 يوم ويُحوَّل لحجم الخطوة الحالي
         a.pregnantUntil = t + sp.gestationDays * dayMs(); a.litter = pickLitter(sp.litter); a.sire = males[0].id; ev.push({ t: "conceive", mother: a.id, sire: a.sire }); }
    }
    // 5) وضع البيض
    for (const h of farm.animals) {
      if (h.type !== "hen" || !isAdult(h, t) || h.nextEggAt > t) continue;
      const c = SP.chicken;
      if (!needsOk(h, { minHunger: c.minHunger, minThirst: c.minThirst }) || farm.eggs.length >= L.maxEggs) { h.nextEggAt = t + eggInterval(); continue; }
      const roosters = adultMales(farm, h, t), fertile = roosters.length > 0 && rng() < c.fertileChance, p = eggPos(farm, h);
      const egg = { id: uuid(), hen: h.id, where: h.where, laidAt: t, fertile, hatchAt: fertile ? t + c.incubationDays * dayMs() : 0, x: p.x, z: p.z };
      farm.eggs.push(egg); h.nextEggAt = t + eggInterval(); ev.push({ t: "egg", egg: egg.id, fertile });
    }
  }
  function simulate(farm, now) {
    const ev = [], S = stepMs(), cap = cfg.maxCatchUpSteps * S;
    if (!farm.objects) farm.objects = [];
    if (!farm.needsSince) farm.needsSince = farm.lastSim || now;   // (الخادم يضبطه عند التحميل؛ هذا احتياط للاستخدام المباشر)
    if (!farm.lastSim || farm.lastSim > now) farm.lastSim = now;
    let t = Math.max(farm.lastSim, now - cap);               // الغياب الأطول من السقف يقدّم العمر فقط
    while (t + S <= now) { t += S; step(farm, t, ev); }            // خطوات كاملة فقط (تصحيح: كانت تُنفَّذ خطوة كاملة عند كل استدعاء ولو مرّت ثوانٍ، فتجوع الحيوانات أسرع بعشرات المرات)
    farm.lastSim = t; return ev;                                   // يبقى الباقي من الزمن للاستدعاء التالي
  }
  function collectEgg(farm, eggId) {
    const i = farm.eggs.findIndex((e) => e.id === eggId); if (i < 0) return null;
    return farm.eggs.splice(i, 1)[0];
  }
  // ---- وصف للعميل ----
  function describe(a, now) {
    const f = ageDays(a, now) / maturity(a);
    return { id: a.id, pos: a.pos, where: a.where, type: a.type, sex: a.sex, slot: a.slot, stage: stageOf(a, now), age: Math.round(ageDays(a, now) * dayMs()), mat: Math.round(maturity(a) * dayMs()), pregnant: !!a.pregnantUntil, ...(shearSp(a) ? { wool: +woolOf(a).toFixed(4), woolReady: SH.readyAt, canShear: shearable(a, now), woolRate: woolOf(a) >= 1 ? 0 : +((cfg.stepDays / SH.regrowDays) * woolFactor(a) / stepMs()).toExponential(4) } : {}), ...(milkSp(a) ? { canMilk: canMilk(a, now), milk: +(a.milk || 0).toFixed(2), milkCap: milkCap(a), milkMin: MK[milkSp(a)].minFill, milkRest: Math.max(0, Math.round((a.milkRestUntil || 0) - now)) } : {}), frac: +Math.min(1, f).toFixed(4), ...NEEDS.describeNeeds(a) };
  }
  // ---- التحقق من البيانات المحفوظة ----
  const num = (v, d = 0) => (Number.isFinite(v) ? v : d);
  function sanitizeAnimal(a, now) {
    if (!a || typeof a.id !== "string" || a.id.length > 64 || !TYPE_INFO[a.type]) return null;
    const info = TYPE_INFO[a.type], mat = SP[info.species].maturityDays;
    return { id: a.id, pos: a.pos && Number.isFinite(a.pos.x) && Number.isFinite(a.pos.z) ? { x: a.pos.x, z: a.pos.z } : undefined, type: a.type, sex: a.type === "chick" ? (a.sex === "f" || a.sex === "m" ? a.sex : null) : info.sex, where: a.where === "farm" ? "farm" : "pickup", slot: Number.isInteger(a.slot) ? a.slot : 0,
      bornAt: num(a.bornAt, now - mat * dayMs()), health: Math.min(100, Math.max(1, num(a.health, 100))), hunger: Math.min(100, Math.max(0, num(a.hunger, 100))), thirst: Math.min(100, Math.max(0, num(a.thirst, 100))),
      pregnantUntil: num(a.pregnantUntil), litter: Math.max(0, Math.min(4, num(a.litter))), sire: typeof a.sire === "string" ? a.sire : null, nextBreedAt: num(a.nextBreedAt), nextEggAt: num(a.nextEggAt),
      hiddenSex: a.hiddenSex === "f" || a.hiddenSex === "m" ? a.hiddenSex : null, boughtAt: num(a.boughtAt) || undefined,
      ...(MILK_SPECIES[a.type] ? { milk: Math.min(MK[MILK_SPECIES[a.type]].capacity, Math.max(0, num(a.milk))), milkRestUntil: num(a.milkRestUntil), lactatingUntil: num(a.lactatingUntil) } : {}),
      ...(WOOL_TYPES[a.type] ? { wool: Math.min(1, Math.max(0, num(a.wool, 1))) } : {}) };
  }
  function sanitizeEgg(e) {
    if (!e || typeof e.id !== "string" || e.id.length > 64) return null;
    return { id: e.id, hen: typeof e.hen === "string" ? e.hen : null, where: e.where === "farm" ? "farm" : "pickup", laidAt: num(e.laidAt), fertile: !!e.fertile, hatchAt: e.fertile ? num(e.hatchAt) : 0, x: num(e.x), z: num(e.z) };
  }
  return { cfg, milkSp, canMilk, shearSp, shearable, woolOf, woolFactor, milkCap, needsOk, needs: NEEDS, dayMs, stageOf, ageDays, isAdult, newAnimal, simulate, collectEgg, describe, freeSlot, slotPos, sanitizeAnimal, sanitizeEgg, speciesOf };
}
