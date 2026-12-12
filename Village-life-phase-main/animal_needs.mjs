// animal_needs.mjs — المرحلة 3: الجوع والعطش والصحة + حافظات الماء وكومات العلف.
// وحدة صافية (بلا شبكة ولا ساعة): تُستدعى من animal_system.mjs داخل كل خطوة محاكاة، وتعمل على farm.animals و farm.objects.
// المبدأ: لكل حيوان احتياج يومي (ماء/علف) يتناسب مع نوعه وحجمه (عمره). يهبط الجوع والعطش مع الزمن، فإذا نزل تحت العتبة
// يأكل/يشرب تلقائياً من العلف/الحافظة الموجودين في مكانه نفسه (where) حتى يمتلئ، وينقص مخزون الحافظة/الكومة بمقدار ما استهلك.

// water_tank = مصدر الماء (تُملأ منها الدلاء)، water_bucket = الدلو الموضوع: منه تشرب الحيوانات، feed = كومة علف
export const OBJECT_TYPES = { water_tank: { item: "water_tank", resource: "source" }, water_bucket: { item: "milk_bucket_small", resource: "water" }, feed: { item: "feed_bag", resource: "food" }, milk_can: { item: "milk_bucket_large", resource: "milk" } };
export const ITEM_TO_OBJECT = { water_tank: "water_tank", milk_bucket_small: "water_bucket", feed_bag: "feed", milk_bucket_large: "milk_can" };

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const num = (v, d = 0) => (Number.isFinite(v) ? v : d);

export function createNeedsSystem({ cfg, speciesOf, ageFrac, uuid }) {
  const N = cfg.needs, O = cfg.objects, SP = cfg.species;
  const capacityOf = (type) => O[type === "feed" ? "feed" : type].capacity;

  // ---------- احتياج الحيوان اليومي (يتناسب مع الحجم فيكبر مع العمر ويختلف بين النوع والآخر) ----------
  function sizeFactor(frac) { return N.sizeMin + (1 - N.sizeMin) * clamp(frac, 0, 1); }
  function profile(a, now) {
    const sp = SP[speciesOf(a)], k = sizeFactor(ageFrac(a, now)) * (N.typeMul[a.type] ?? 1);
    return { food: sp.foodPerDay * k, water: sp.waterPerDay * k };
  }
  const hungerDecayPerDay = () => 100 / N.hungerEmptyDays, thirstDecayPerDay = () => 100 / N.thirstEmptyDays;

  // ---------- كائنات المزرعة ----------
  function newObject(type, { x, z, yaw = 0, where, level, milkType }) {
    if (!OBJECT_TYPES[type]) throw new Error("unknown object type " + type);
    const o = { id: uuid(), type, x, z, yaw, where, level: clamp(level ?? (type === "feed" ? capacityOf("feed") : 0), 0, capacityOf(type)) };
    if (type === "milk_can") o.milkType = null;                                  // نوع الحليب داخل الدلو الكبير (cow | goat) ولا يُخلط نوعان
    return o;
  }
  function sanitizeObject(o) {
    if (!o || typeof o.id !== "string" || o.id.length > 64 || !OBJECT_TYPES[o.type]) return null;
    if (!Number.isFinite(o.x) || !Number.isFinite(o.z) || Math.abs(o.x) > 5000 || Math.abs(o.z) > 5000) return null;
    const cap = capacityOf(o.type), level = clamp(num(o.level), 0, cap);
    if (o.type === "feed" && level <= 0) return null;                          // كومة فارغة لا تبقى
    const out = { id: o.id, type: o.type, x: +o.x, z: +o.z, yaw: num(o.yaw), where: o.where === "farm" ? "farm" : "pickup", level };
    if (o.type === "milk_can") { out.milkType = level > 0.001 && (o.milkType === "cow" || o.milkType === "goat") ? o.milkType : null; if (!out.milkType) out.level = 0; }
    return out;
  }
  const describeObject = (o) => ({ id: o.id, type: o.type, x: o.x, z: o.z, yaw: o.yaw, where: o.where, level: +o.level.toFixed(2), cap: capacityOf(o.type), ...(o.type === "milk_can" ? { milkType: o.milkType || null } : {}) });

  // ---------- النمو: العطش والجوع الشديدان والمرض يبطّئان النمو ----------
  function growthRate(a) {
    const g = N.growth, m = Math.min(a.hunger, a.thirst);
    const needF = g.minRate + (1 - g.minRate) * clamp(m / g.fullAt, 0, 1);
    const healthF = a.health >= g.healthFullAt ? 1 : 0.5 + 0.5 * clamp(a.health / g.healthFullAt, 0, 1);
    return needF * healthF;
  }

  // ---------- خطوة واحدة (dt بالأيام) ----------
  // returns true إن حدث استهلاك فعلي (ليُحفظ ويُرسل للعميل)
  function step(farm, t, dayMs, ev) {
    const dt = cfg.stepDays, stepMs = dt * dayMs;
    if (!farm.needsSince || t <= farm.needsSince) return false;               // لا نحاسب على زمن سبق تفعيل النظام (بيانات اللاعبين القديمة)
    let consumed = false;
    for (const a of farm.animals) {
      a.hunger = Math.max(0, a.hunger - dt * hungerDecayPerDay());
      a.thirst = Math.max(0, a.thirst - dt * thirstDecayPerDay());
    }
    // الأعطش أولاً (ثم المعرّف) لتوزيع عادل ومحدَّد عند شحّ المخزون
    const byNeed = (key) => [...farm.animals].sort((x, y) => x[key] - y[key] || (x.id < y.id ? -1 : 1));
    const pools = (type, where) => farm.objects.filter((o) => o.type === type && o.where === where && o.level > 1e-9).sort((x, y) => (x.id < y.id ? -1 : 1));
    for (const a of byNeed("thirst")) {
      if (a.thirst > N.drinkBelow) continue;
      const perPoint = profile(a, t).water / thirstDecayPerDay();               // لتر لكل نقطة عطش
      let want = (N.fillTo - a.thirst) * perPoint;
      for (const o of pools("water_bucket", a.where)) { if (want <= 1e-9) break; const take = Math.min(want, o.level); o.level -= take; want -= take; a.thirst += take / perPoint; consumed = true; if (o.level <= 1e-9) { o.level = 0; ev.push({ t: "bucket_empty", obj: o.id }); } }
    }
    for (const a of byNeed("hunger")) {
      if (a.hunger > N.eatBelow) continue;
      const perPoint = profile(a, t).food / hungerDecayPerDay();
      let want = (N.fillTo - a.hunger) * perPoint;
      for (const o of pools("feed", a.where)) { if (want <= 1e-9) break; const take = Math.min(want, o.level); o.level -= take; want -= take; a.hunger += take / perPoint; consumed = true; if (o.level <= 1e-9) { o.level = 0; ev.push({ t: "feed_empty", obj: o.id }); } }
    }
    farm.objects = farm.objects.filter((o) => !(o.type === "feed" && o.level <= 1e-9));   // الكيس الفارغ يختفي
    for (const a of farm.animals) {
      a.hunger = Math.min(100, a.hunger); a.thirst = Math.min(100, a.thirst);
      // الصحة: الجوع/العطش الكاملان يُنقصانها، والشبع يعيدها تدريجياً
      if (a.thirst <= 0) a.health -= dt * N.dehydrateHealthPerDay;
      if (a.hunger <= 0) a.health -= dt * N.starveHealthPerDay;
      if (a.thirst > 0 && a.hunger > 0 && a.hunger >= N.regenMinNeed && a.thirst >= N.regenMinNeed) a.health += dt * N.regenHealthPerDay;
      a.health = clamp(a.health, 1, 100);
      // النمو: الحيوان غير البالغ يتأخر نموه إن جاع أو عطش أو مرض (نؤخّر تاريخ ميلاده فيبدو أصغر)
      if (ageFrac(a, t) < 1) { const lag = (1 - growthRate(a)) * stepMs; if (lag > 0) a.bornAt += lag; }
    }
    return consumed;
  }

  // وصف للعميل: نسب مرقّمة صحيحة
  const describeNeeds = (a) => ({ hunger: Math.round(a.hunger), thirst: Math.round(a.thirst), health: Math.round(a.health) });

  return { profile, sizeFactor, newObject, sanitizeObject, describeObject, capacityOf, growthRate, step, describeNeeds };
}
