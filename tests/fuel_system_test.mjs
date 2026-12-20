// اختبارات منطق الوقود (صرف، بلا خادم): الخزان، الاستهلاك، الإطفاء، النفاد، المضخات، القفل، الشراء، الحفظ
import assert from "node:assert/strict";
import * as DL from "../dealership_system.mjs";
import * as FUEL from "../fuel_system.mjs";
const root = new URL("..", import.meta.url).pathname;
const dc = DL.loadDealerConfig(root + "dealership_config.json", root + "dealership_layout.json");
const fc = FUEL.loadFuelConfig(root + "fuel_config.json", root + "fuel_layout.json", dc);
let ok = 0; const t = (n, f) => { try { f(); ok++; console.log("PASS", n); } catch (e) { console.log("FAIL", n, e.message); process.exitCode = 1; } };
const P = fc.derived.pumps, TYPES = dc.vehicles.map((v) => v.id);
const rec = (type, over = {}) => ({ id: "v_" + type, type, owner: "u1", ownerName: "u1", st: "out", x: 0, z: 0, yaw: 0, cargo: [], ...over });
const atPump = (type, pump, side = "A", over = {}) => rec(type, { x: pump.sides[side].x, z: pump.sides[side].z, yaw: 0, ...over });
const mkCtx = (reg, p, over = {}) => ({ fc, dcfg: dc, reg, p, now: 1e6, locks: FUEL.newLocks(), driverOf: () => null, currency: "دينار", ...over });
const mkP = (rec2, money = 1000) => ({ userId: "u1", name: "u1", money, x: rec2.x + 2, z: rec2.z, extra: { veh: { owned: { [rec2.type]: rec2.id }, rids: [] } }, driving: null });
const pumpFor = (type) => P.find((p) => p.fuel === fc.vehicles[type].fuelType);

t("الإعدادات: خزان واستهلاك لكل المركبات الأربع من ملف مستقل", () => { for (const id of TYPES) { const f = fc.vehicles[id]; assert.ok(f.tank > 0 && f.lPerKm > 0 && f.idleLPerMin >= 0, id); } });
t("الشاحنة تستهلك وقوداً أكثر من المركبة الزراعية (للكم)", () => assert.ok(fc.vehicles.cargo_truck.lPerKm > fc.vehicles.farm_buggy.lPerKm * 2));
t("ثلاث مضخات: اثنتان بنزين وواحدة ديزل", () => assert.deepEqual(P.map((p) => p.fuel), ["gasoline", "gasoline", "diesel"]));
t("المضخات داخل أرضية المحطة ولا تتداخل", () => { for (const a of P) for (const b of P) if (a !== b) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 3); });
t("تصادمات المحطة: ٤٦ صندوقاً فقط بلا أرضيات/أسقف/أبواب", () => { assert.equal(fc.derived.colliders.length, 46); assert.ok(!fc.derived.colliders.some((c) => /Door|Roof|Ground|Sidewalk/.test(c.name))); });
for (const id of TYPES) t("مركبة جديدة (" + id + ") لها خزان بنسبة البداية", () => { const r = rec(id); assert.ok(FUEL.ensureFuel(fc, r)); assert.equal(r.fuel, Math.round(fc.vehicles[id].tank * fc.rules.startFraction * 10) / 10); });
t("مركبة قديمة بلا وقود تُرحَّل، والقيم الشاذة تُصحَّح", () => { const reg = DL.newRegistry(); reg.v.a = rec("suv"); reg.v.b = rec("pickup", { fuel: 999 }); reg.v.c = rec("pickup", { fuel: -5 }); assert.equal(FUEL.migrate(fc, reg), 3); assert.equal(reg.v.b.fuel, 60); assert.equal(reg.v.c.fuel, 0); assert.equal(FUEL.migrate(fc, reg), 0); });
t("الاستهلاك يتناسب مع المسافة ونوع المركبة", () => {
  const u = (type, d) => { const r = rec(type, { fuel: fc.vehicles[type].tank }); FUEL.engineOn(fc, r, 0); const before = r.fuel; FUEL.consume(fc, dc, r, d, d / 10, 10, 1); return before - r.fuel; };
  assert.ok(u("pickup", 1000) > 1.2 && u("pickup", 1000) < 3.5); assert.ok(Math.abs(u("pickup", 2000) / u("pickup", 1000) - 2) < 0.01); assert.ok(u("cargo_truck", 1000) > u("farm_buggy", 1000) * 2);
});
t("سرعة أعلى = استهلاك أعلى للمسافة نفسها", () => { const r1 = rec("suv", { fuel: 70 }), r2 = rec("suv", { fuel: 70 }); FUEL.engineOn(fc, r1, 0); FUEL.engineOn(fc, r2, 0); FUEL.consume(fc, dc, r1, 100, 20, 5, 1); FUEL.consume(fc, dc, r2, 100, 4, 25, 1); assert.ok(70 - r2.fuel > 70 - r1.fuel); });
t("المحرك مطفأ: لا استهلاك مطلقاً", () => { const r = rec("pickup", { fuel: 30 }); const u = FUEL.consume(fc, dc, r, 500, 10, 50, 1); assert.equal(u.used, 0); assert.equal(r.fuel, 30); });
t("المحرك يعمل والمركبة واقفة: استهلاك خمول صغير فقط", () => { const r = rec("pickup", { fuel: 30 }); FUEL.engineOn(fc, r, 0); for (let i = 0; i < 600; i++) FUEL.consume(fc, dc, r, 0, 0.1, 0, 1); const used = 30 - r.fuel; assert.ok(used > 0.1 && used < 0.5, used); });
t("نفاد الوقود: يصل صفراً ويطفأ المحرك ولا يعود سالباً", () => { const r = rec("farm_buggy", { fuel: 0.01 }); FUEL.engineOn(fc, r, 0); const u = FUEL.consume(fc, dc, r, 500, 5, 12, 5000); assert.ok(u.empty); assert.equal(r.fuel, 0); assert.equal(r.eng, 0); assert.equal(FUEL.stateOf(fc, r), "empty"); });
t("لا تشغيل للمحرك بخزان فارغ", () => { const r = rec("suv", { fuel: 0 }); assert.equal(FUEL.engineOn(fc, r, 0).code, "no_fuel"); assert.ok(!r.eng); });
t("المركبة لا تُتلف ولا تفقد ملكيتها عند النفاد (السجل كما هو)", () => { const reg = DL.newRegistry(), r = rec("pickup", { fuel: 0.001 }); reg.v[r.id] = r; FUEL.engineOn(fc, r, 0); FUEL.consume(fc, dc, r, 50, 1, 14, 1); assert.equal(reg.v[r.id].owner, "u1"); assert.equal(reg.v[r.id].st, "out"); assert.equal(reg.v[r.id].type, "pickup"); });
t("إطفاء المحرك: حدّ سرعة الانزلاق يتناقص حتى الحد الأدنى", () => { const r = rec("pickup", { fuel: 30 }); FUEL.engineOn(fc, r, 0); assert.equal(FUEL.speedCap(fc, r, 0), null); FUEL.engineOff(r, 1000, 20); const a = FUEL.speedCap(fc, r, 1000), b = FUEL.speedCap(fc, r, 7000), c = FUEL.speedCap(fc, r, 30000); assert.ok(a > b && b > c && c <= 1.5 + 1e-9, [a, b, c]); });
t("مستويات التنبيه: عادي/منخفض/حرج/فارغ", () => { const r = rec("pickup"); const lv = (f) => { r.fuel = f; return FUEL.stateOf(fc, r); }; assert.equal(lv(50), "ok"); assert.equal(lv(15), "low"); assert.equal(lv(5), "critical"); assert.equal(lv(0), "empty"); });

// ---- المضخات ----
t("قرب المضخة: مركبة بجوارها تُحسب، وأخرى بعيدة لا", () => { const p = P[1]; assert.ok(FUEL.nearestPump(fc, dc, atPump("pickup", p))); assert.equal(FUEL.nearestPump(fc, dc, rec("pickup", { x: p.x + 40, z: p.z })), null); });
t("المسافة تُقاس من جسم المركبة لا مركزها (الشاحنة الطويلة قرب المضخة)", () => { const p = P[2], r = atPump("cargo_truck", p, "A", { z: p.sides.A.z + 2.4 }); assert.ok(FUEL.nearestPump(fc, dc, r)); });
t("فتح المضخة بعيداً عنها مرفوض", () => { const r = rec("pickup", { fuel: 10, x: P[0].x + 30, z: P[0].z }), p = mkP(r); assert.equal(FUEL.openPump(mkCtx({ v: { [r.id]: r } }, p), { pump: 1 }).code, "no_vehicle"); });
t("فتح المضخة: المحرك يعمل = مرفوض", () => { const r = atPump("pickup", P[0], "A", { fuel: 10, eng: 1 }), p = mkP(r); assert.equal(FUEL.openPump(mkCtx({ v: { [r.id]: r } }, p), { pump: 1 }).code, "engine_on"); });
t("فتح المضخة: المركبة تتحرك = مرفوض", () => { const r = atPump("pickup", P[0], "A", { fuel: 10, sp: 8, spAt: 999500 }), p = mkP(r); assert.equal(FUEL.openPump(mkCtx({ v: { [r.id]: r } }, p), { pump: 1 }).code, "moving"); });
t("فتح المضخة: لاعب آخر يقود المركبة = مرفوض", () => { const r = atPump("pickup", P[0], "A", { fuel: 10 }), p = mkP(r); assert.equal(FUEL.openPump(mkCtx({ v: { [r.id]: r } }, p, { driverOf: () => "other" }), { pump: 1 }).code, "in_use"); });
t("فتح المضخة: ليست مركبتك = لا مركبة", () => { const r = atPump("pickup", P[0], "A", { fuel: 10, owner: "zz" }), p = mkP(r); p.extra.veh.owned = {}; assert.equal(FUEL.openPump(mkCtx({ v: { [r.id]: r } }, p), { pump: 1 }).code, "no_vehicle"); });
t("نوع الوقود: الشاحنة لا تُعبَّأ من مضخة بنزين، وتُعبَّأ من الديزل", () => { const r = atPump("cargo_truck", P[0], "A", { fuel: 10 }), p = mkP(r); assert.equal(FUEL.openPump(mkCtx({ v: { [r.id]: r } }, p), { pump: 1 }).code, "wrong_fuel"); const r2 = atPump("cargo_truck", P[2], "A", { fuel: 10 }), p2 = mkP(r2); assert.ok(FUEL.openPump(mkCtx({ v: { [r2.id]: r2 } }, p2), { pump: 3 }).ok); });
t("الخزان ممتلئ: رسالة وبلا قفل", () => { const r = atPump("pickup", P[0], "A", { fuel: 60 }), p = mkP(r), c = mkCtx({ v: { [r.id]: r } }, p); const x = FUEL.openPump(c, { pump: 1 }); assert.equal(x.code, "tank_full"); assert.equal(c.locks.size, 0); });
t("المضخة المشغولة: لاعب ثانٍ مرفوض، والأول يستطيع التجديد", () => {
  const r = atPump("pickup", P[0], "A", { fuel: 10 }), reg = { v: { [r.id]: r } }, p1 = mkP(r), locks = FUEL.newLocks();
  assert.ok(FUEL.openPump(mkCtx(reg, p1, { locks }), { pump: 1 }).ok);
  const r2 = atPump("pickup", P[0], "B", { id: "v2", owner: "u2", fuel: 10 }), p2 = { ...mkP(r2), userId: "u2", name: "u2" }; p2.extra.veh.owned = { pickup: "v2" }; reg.v.v2 = r2;
  assert.equal(FUEL.openPump(mkCtx(reg, p2, { locks }), { pump: 1 }).code, "pump_busy");
  assert.ok(FUEL.openPump(mkCtx(reg, p1, { locks }), { pump: 1 }).ok);
  assert.ok(FUEL.openPump(mkCtx(reg, p2, { locks }), { pump: 2 }).code !== "pump_busy");
});
t("مضختان مختلفتان في وقت واحد لمركبتين مختلفتين", () => {
  const a = atPump("pickup", P[0], "A", { fuel: 10 }), b = atPump("suv", P[1], "A", { id: "v_b", owner: "u2", fuel: 10 }), reg = { v: { [a.id]: a, [b.id]: b } }, locks = FUEL.newLocks();
  const pa = mkP(a), pb = { ...mkP(b), userId: "u2", name: "u2" }; pb.extra.veh.owned = { suv: "v_b" };
  assert.ok(FUEL.openPump(mkCtx(reg, pa, { locks }), { pump: 1 }).ok); assert.ok(FUEL.openPump(mkCtx(reg, pb, { locks }), { pump: 2 }).ok);
  assert.deepEqual(FUEL.pumpsView(fc, locks).map((x) => x.busy), [true, true, false]);
});
t("انتهاء القفل بعد المهلة، وتحرير مضخات لاعب عند خروجه", () => { const locks = FUEL.newLocks(); locks.set(1, { uid: "u1", name: "u1", vid: "a", at: 0 }); locks.set(2, { uid: "u2", name: "u2", vid: "b", at: 59000 }); assert.ok(!FUEL.expireLocks(fc, locks, 59000)); assert.ok(FUEL.expireLocks(fc, locks, 61000)); assert.deepEqual([...locks.keys()], [2]); assert.ok(FUEL.releaseFor(locks, "u2")); assert.equal(locks.size, 0); });

// ---- الشراء ----
function session(type, fuel, money = 1000) {
  const pump = pumpFor(type), r = atPump(type, pump, "A", { fuel }), reg = { v: { [r.id]: r } }, p = mkP(r, money), c = mkCtx(reg, p);
  const o = FUEL.openPump(c, { pump: pump.id }); assert.ok(o.ok, JSON.stringify(o)); return { c, r, p, pump };
}
t("تعبئة 10 لترات: الخصم الصحيح وإضافة الوقود (pickup 15 → 25)", () => { const s = session("pickup", 15), x = FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0001", liters: 10 }); assert.ok(x.ok); assert.equal(s.p.money, 1000 - 20); assert.equal(s.r.fuel, 25); assert.equal(x.cost, 20); });
t("مثال المواصفات: 15 من 60 → المطلوب 45 لتراً = 90 دينار", () => { const s = session("pickup", 15, 500), x = FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0002", liters: "full" }); assert.ok(x.ok); assert.equal(x.liters, 45); assert.equal(x.cost, 90); assert.equal(s.p.money, 410); assert.equal(s.r.fuel, 60); });
t("بعد الشراء تتحرر المضخة وتنتهي الجلسة", () => { const s = session("pickup", 15); FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0003", liters: 10 }); assert.equal(s.c.locks.size, 0); assert.equal(FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0004", liters: 10 }).code, "no_session"); });
t("رصيد غير كافٍ: لا خصم ولا وقود", () => { const s = session("pickup", 15, 5), x = FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0005", liters: 20 }); assert.equal(x.code, "no_money"); assert.equal(s.p.money, 5); assert.equal(s.r.fuel, 15); assert.equal(s.c.locks.size, 1); });
t("لا شراء أكبر من المساحة المتاحة", () => { const s = session("pickup", 55), x = FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0006", liters: 20 }); assert.equal(x.code, "too_much"); assert.equal(s.p.money, 1000); assert.equal(s.r.fuel, 55); });
t("كميات غير صالحة مرفوضة (سالب/صفر/نص/NaN)", () => { const s = session("pickup", 15); for (const l of [-5, 0, "abc", NaN, null, Infinity]) assert.equal(FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-" + String(l), liters: l }).ok, false); assert.equal(s.p.money, 1000); });
t("منع تكرار الخصم: نفس rid مرتين", () => { const s = session("pickup", 15); const a = FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0007", liters: 10 }); FUEL.openPump(s.c, { pump: s.pump.id }); const b = FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0007", liters: 10 }); assert.ok(a.ok && b.silent); assert.equal(s.p.money, 980); assert.equal(s.r.fuel, 25); });
t("لا شراء بلا فتح المضخة، ولا من جلسة لاعب آخر", () => { const s = session("pickup", 15); const other = { ...s.p, userId: "u9", name: "u9", extra: { veh: { owned: {}, rids: [] } } }; assert.equal(FUEL.buyFuel({ ...s.c, p: other }, { pump: s.pump.id, rid: "fuel-rid-0008", liters: 10 }).code, "no_session"); });
t("الشراء يُرفض إن ابتعدت المركبة أو شُغّل المحرك بعد الفتح", () => { const s = session("pickup", 15); s.r.x += 30; assert.ok(["far_pump", "far"].includes(FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0009", liters: 10 }).code)); s.r.x -= 30; s.r.eng = 1; assert.equal(FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0010", liters: 10 }).code, "engine_on"); assert.equal(s.p.money, 1000); });
t("السعر يُقرَّب لأعلى لدينار صحيح (كسور اللترات)", () => { const s = session("pickup", 15), x = FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0011", liters: 0.3 }); assert.ok(x.ok); assert.equal(x.cost, 1); assert.ok(Number.isInteger(s.p.money)); });
for (const id of TYPES) t("تعبئة كاملة تعمل مع " + id + " عند المضخة المناسبة", () => { const s = session(id, 5), x = FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-full-" + id, liters: "full" }); assert.ok(x.ok); assert.equal(s.r.fuel, fc.vehicles[id].tank); assert.equal(s.p.money, 1000 - x.cost); });
t("تعبئة الخزان الممتلئ: مرفوضة", () => { const s = session("suv", 10); FUEL.buyFuel(s.c, { pump: s.pump.id, rid: "fuel-rid-0012", liters: "full" }); const o = FUEL.openPump(s.c, { pump: s.pump.id }); assert.equal(o.code, "tank_full"); });
t("السائق نفسه يستطيع التعبئة وهو جالس (محرك مطفأ)", () => { const pump = P[0], r = atPump("pickup", pump, "A", { fuel: 10 }), reg = { v: { [r.id]: r } }, p = mkP(r); p.driving = r.id; const c = mkCtx(reg, p, { driverOf: () => "u1" }); assert.ok(FUEL.openPump(c, { pump: 1 }).ok); assert.ok(FUEL.buyFuel(c, { pump: 1, rid: "fuel-rid-0013", liters: 10 }).ok); });

// ---- الحفظ ----
t("الوقود يُحفظ ويُستعاد مع سجل المركبة (إعادة تشغيل الخادم)", () => { const reg = DL.newRegistry(), r = rec("pickup", { fuel: 37.46 }); reg.v[r.id] = r; const back = DL.cleanRegistry(JSON.parse(JSON.stringify(DL.persistView(reg)))); assert.equal(back.v[r.id].fuel, 37.46); FUEL.migrate(fc, back); assert.equal(back.v[r.id].fuel, 37.46); });
t("إعادة التحميل لا تعيد الخزان للقيمة الأصلية ولا تعبّئه", () => { const reg = DL.newRegistry(), r = rec("suv", { fuel: 3 }); reg.v[r.id] = r; const back = DL.cleanRegistry(DL.persistView(reg)); FUEL.migrate(fc, back); assert.equal(back.v[r.id].fuel, 3); });
t("حالة المحرك لا تُحفظ (تعود مطفأة)", () => { const reg = DL.newRegistry(), r = rec("suv", { fuel: 30, eng: 1 }); reg.v[r.id] = r; const back = DL.cleanRegistry(DL.persistView(reg)); assert.ok(!back.v[r.id].eng); });
console.log(ok + " passed");
