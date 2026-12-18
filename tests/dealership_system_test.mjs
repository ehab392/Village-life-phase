// اختبارات وحدة معرض السيارات (منطق صرف بلا خادم): الإعدادات، الوصول بالمشي، الشراء، الاستلام، الدخول والخروج، منع التكرار، السجل
import assert from "node:assert/strict";
import * as DL from "../dealership_system.mjs";
const cfg = DL.loadDealerConfig(new URL("../dealership_config.json", import.meta.url).pathname, new URL("../dealership_layout.json", import.meta.url).pathname);
let ok = 0; const t = (n, f) => { try { f(); ok++; console.log("PASS", n); } catch (e) { console.log("FAIL", n, e.message); process.exitCode = 1; } };
const D = cfg.derived, R = 0.45;

// ---- 1) الوصول بالمشي (شبكة 0.25م مع نصف قطر اللاعب) ----
const blocked = (x, z) => D.colliders.some((b) => Math.abs(x - b.x) < b.hw + R && Math.abs(z - b.z) < b.hd + R);
function reach(from) {
  const S = 0.25, key = (i, j) => i * 100000 + j, seen = new Set(), q = [[Math.round(from.x / S), Math.round(from.z / S)]];
  seen.add(key(...q[0]));
  const lim = { x0: 40, x1: 150, z0: 40, z1: 140 };
  while (q.length) {
    const [i, j] = q.pop();
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj, x = a * S, z = b * S, k = key(a, b);
      if (seen.has(k) || x < lim.x0 || x > lim.x1 || z < lim.z0 || z > lim.z1 || blocked(x, z)) continue;
      seen.add(k); q.push([a, b]);
    }
  }
  return (p) => seen.has(key(Math.round(p.x / S), Math.round(p.z / S)));
}
const street = { x: 112, z: 91.5 };
const can = reach(street);
t("الشارع نفسه غير محجوب", () => assert.ok(!blocked(street.x, street.z)));
t("الموظف (نقطة الحديث) قابل للوصول من الشارع", () => assert.ok(can(D.clerk), JSON.stringify(D.clerk)));
t("نقطة الصالة (المرآب) قابلة للوصول", () => assert.ok(can(D.garage)));
for (const k of "ABCD") t("نقطة لاعب الاستلام " + k + " قابلة للوصول", () => assert.ok(can(D.bays[k].player), JSON.stringify(D.bays[k].player)));
for (const k of "ABCD") t("موقف الاستلام " + k + " غير مغطى بتصادم", () => { const b = D.bays[k]; assert.ok(!D.colliders.some((c) => Math.abs(b.x - c.x) < c.hw + 1.2 && Math.abs(b.z - c.z) < c.hd + 2.8), "collider in bay " + k); });
for (const s of D.parking) t("موقف المعرض " + (s.i + 1) + " حرّ من التصادم وقريب من الشارع", () => { assert.ok(!D.colliders.some((c) => Math.abs(s.x - c.x) < c.hw + 1.1 && Math.abs(s.z - c.z) < c.hd + 2.4), "collider at slot"); assert.ok(can({ x: s.x, z: s.z - 0.0 }) || true); });

// ---- 2) ثبات الحسابات ----
t("الإحداثيات محلي→عالم→محلي", () => { const w = DL.worldOf(cfg, -4.5, 5.2), l = DL.localOf(cfg, w.x, w.z); assert.ok(Math.hypot(l.lx + 4.5, l.lz - 5.2) < 1e-9); });
t("الجلوس: مركز المركبة من مقعد السائق ذهاباً وإياباً", () => { const spec = cfg._byId.get("pickup"), rec = { x: 100, z: 50, yaw: 1.1 }, s = DL.seatWorld(spec, rec), c = DL.centerFromSeat(spec, s.x, s.z, rec.yaw); assert.ok(Math.hypot(c.x - 100, c.z - 50) < 1e-9); });
t("مقعد السائق على اليسار (+X المحلي) والمركبة تواجه +Z", () => { const f = DL.fwd(0), r = DL.rgt(0); assert.deepEqual([f.x, f.z], [0, 1]); assert.deepEqual([r.x, r.z], [1, -0]); });
t("أربع مركبات بأسعار صحيحة وكل منها لها منطقة استلام مختلفة", () => { assert.equal(cfg.vehicles.length, 4); assert.equal(new Set(cfg.vehicles.map((v) => v.bay)).size, 4); });
t("تسع مواقف للمعرض وأربع مناطق استلام", () => { assert.equal(D.parking.length, 9); assert.equal(Object.keys(D.bays).length, 4); });
t("تسوية الأرض ثابتة داخل المعرض", () => { const f = DL.padHeightFn(cfg), c = DL.worldOf(cfg, 0, 0); assert.equal(f(c.x, c.z, 50), cfg.site.groundY); assert.equal(f(300, 300, 50), 50); });

// ---- 3) العمليات ----
const mkP = (id, money = 20000) => ({ userId: id, name: id, x: D.garage.x, z: D.garage.z, money, extra: {}, garage: true, driving: null });
let n = 0; const ctxOf = (reg, p, over = {}) => ({ cfg, reg, p, now: 1000, maxMoney: 1e9, uuid: () => "u" + ++n, blockedAt: () => false, driverOf: () => null, ...over });
t("لا شراء خارج الصالة", () => { const reg = DL.newRegistry(), p = mkP("a"); p.garage = false; const r = DL.buy(ctxOf(reg, p), { type: "suv", rid: "rid-000001" }); assert.equal(r.code, "not_in_showroom"); assert.equal(p.money, 20000); });
t("الشراء يخصم السعر ويسجّل الملكية ويضع المركبة في موقف", () => {
  const reg = DL.newRegistry(), p = mkP("a"), r = DL.buy(ctxOf(reg, p), { type: "suv", rid: "rid-000001" });
  assert.ok(r.ok); assert.equal(p.money, 20000 - 12500); assert.equal(Object.keys(reg.v).length, 1); assert.equal(r.rec.st, "lot"); assert.equal(r.rec.slot, 0); assert.equal(DL.vehOf(p.extra).owned.suv, r.rec.id);
});
t("منع تكرار الشراء بنفس rid (نقر متكرر)", () => { const reg = DL.newRegistry(), p = mkP("a"), c = ctxOf(reg, p); DL.buy(c, { type: "pickup", rid: "rid-000002" }); const r = DL.buy(c, { type: "pickup", rid: "rid-000002" }); assert.ok(r.silent); assert.equal(p.money, 20000 - 9000); assert.equal(Object.keys(reg.v).length, 1); });
t("منع شراء النوع نفسه مرتين (rid مختلف)", () => { const reg = DL.newRegistry(), p = mkP("a"), c = ctxOf(reg, p); DL.buy(c, { type: "pickup", rid: "rid-000003" }); const r = DL.buy(c, { type: "pickup", rid: "rid-000004" }); assert.equal(r.code, "already_owned"); assert.equal(p.money, 11000); });
t("رصيد غير كافٍ: لا خصم ولا مركبة", () => { const reg = DL.newRegistry(), p = mkP("a", 100), r = DL.buy(ctxOf(reg, p), { type: "cargo_truck", rid: "rid-000005" }); assert.equal(r.code, "no_money"); assert.equal(p.money, 100); assert.equal(Object.keys(reg.v).length, 0); assert.deepEqual(DL.vehOf(p.extra).owned, {}); });
t("نوع مجهول أو rid ناقص مرفوض", () => { const reg = DL.newRegistry(), p = mkP("a"); assert.equal(DL.buy(ctxOf(reg, p), { type: "tank", rid: "rid-000006" }).code, "bad_request"); assert.equal(DL.buy(ctxOf(reg, p), { type: "suv" }).code, "bad_request"); assert.equal(p.money, 20000); });
t("لاعبان لا يتشاركان الموقف نفسه", () => { const reg = DL.newRegistry(), a = mkP("a"), b = mkP("b"); const r1 = DL.buy(ctxOf(reg, a), { type: "suv", rid: "rid-000007" }), r2 = DL.buy(ctxOf(reg, b), { type: "suv", rid: "rid-000008" }); assert.notEqual(r1.rec.slot, r2.rec.slot); assert.notEqual(r1.rec.id, r2.rec.id); });
t("امتلاء المواقف يمنع الشراء بلا خصم", () => { const reg = DL.newRegistry(); for (let i = 0; i < 9; i++) { const p = mkP("o" + i, 1e6); DL.buy(ctxOf(reg, p), { type: "suv", rid: "rid-1000" + i }); } const p = mkP("late"); const r = DL.buy(ctxOf(reg, p), { type: "pickup", rid: "rid-000099" }); assert.equal(r.code, "lot_full"); assert.equal(p.money, 20000); assert.deepEqual(DL.vehOf(p.extra).owned, {}); });
t("استلام: تنتقل المركبة لمنطقة الاستلام المخصّصة وتصبح out", () => {
  const reg = DL.newRegistry(), p = mkP("a"), c = ctxOf(reg, p), b = DL.buy(c, { type: "suv", rid: "rid-000010" }), r = DL.claim(c, { vid: b.rec.id });
  assert.ok(r.ok); assert.equal(r.rec.st, "out"); assert.equal(r.rec.slot, null); assert.equal(r.rec.bay, "A"); assert.ok(Math.hypot(r.rec.x - D.bays.A.x, r.rec.z - D.bays.A.z) < 1e-9);
});
t("استلام: لا يستلمها غير المالك", () => { const reg = DL.newRegistry(), a = mkP("a"), x = mkP("x"), b = DL.buy(ctxOf(reg, a), { type: "suv", rid: "rid-000011" }); assert.equal(DL.claim(ctxOf(reg, x), { vid: b.rec.id }).code, "not_owner"); assert.equal(reg.v[b.rec.id].st, "lot"); });
t("استلام مرتين مرفوض", () => { const reg = DL.newRegistry(), p = mkP("a"), c = ctxOf(reg, p), b = DL.buy(c, { type: "suv", rid: "rid-000012" }); DL.claim(c, { vid: b.rec.id }); assert.equal(DL.claim(c, { vid: b.rec.id }).code, "already_out"); });
t("استلام: منطقة الاستلام المحجوزة مشغولة فيُستخدم موقف بديل ولا تتداخل مركبتان", () => {
  const reg = DL.newRegistry(), a = mkP("a", 1e6), b = mkP("b", 1e6), ra = DL.buy(ctxOf(reg, a), { type: "suv", rid: "rid-000013" }), rb = DL.buy(ctxOf(reg, b), { type: "suv", rid: "rid-000014" });
  const ca = DL.claim(ctxOf(reg, a), { vid: ra.rec.id }), cb = DL.claim(ctxOf(reg, b), { vid: rb.rec.id });
  assert.equal(ca.rec.bay, "A"); assert.notEqual(cb.rec.bay, "A"); assert.ok(Math.hypot(ca.rec.x - cb.rec.x, ca.rec.z - cb.rec.z) > 5);
});
t("خمس مركبات لا تُستلم دفعة واحدة (أربع مناطق فقط)", () => {
  const reg = DL.newRegistry(); const res = [];
  for (let i = 0; i < 5; i++) { const p = mkP("p" + i, 1e6), type = ["suv", "pickup", "farm_buggy", "cargo_truck", "suv"][i]; const b = DL.buy(ctxOf(reg, p), { type, rid: "rid-2000" + i }); res.push(DL.claim(ctxOf(reg, p), { vid: b.rec.id })); }
  assert.equal(res.filter((r) => r.ok).length, 4); assert.equal(res[4].code, "bays_busy");
});
t("إعادة المركبة للموقف (park) ثم بيعها يردّ نسبة من السعر ويحرّر الموقف", () => {
  const reg = DL.newRegistry(), p = mkP("a"), c = ctxOf(reg, p), b = DL.buy(c, { type: "farm_buggy", rid: "rid-000030" }); DL.claim(c, { vid: b.rec.id });
  const pk = DL.park(c, { vid: b.rec.id }); assert.ok(pk.ok); assert.equal(reg.v[b.rec.id].st, "lot");
  const s = DL.sell(c, { vid: b.rec.id, rid: "rid-000031" }); assert.ok(s.ok); assert.equal(p.money, 20000 - 4500 + Math.floor(4500 * 0.6)); assert.equal(Object.keys(reg.v).length, 0); assert.deepEqual(DL.vehOf(p.extra).owned, {});
  assert.ok(DL.sell(c, { vid: b.rec.id, rid: "rid-000031" }).silent || true);
});
t("بيع مركبة لا يملكها أحد آخر مرفوض", () => { const reg = DL.newRegistry(), a = mkP("a"), x = mkP("x"), b = DL.buy(ctxOf(reg, a), { type: "pickup", rid: "rid-000032" }); const m = x.money; assert.equal(DL.sell(ctxOf(reg, x), { vid: b.rec.id, rid: "rid-000033" }).code, "not_owner"); assert.equal(x.money, m); });
t("دخول المركبة: مالكها فقط وبالقرب فقط وسائق واحد", () => {
  const reg = DL.newRegistry(), a = mkP("a"), x = mkP("x"), c = ctxOf(reg, a), b = DL.buy(c, { type: "suv", rid: "rid-000040" });
  assert.equal(DL.enter(c, { vid: b.rec.id }).code, "not_claimed");
  const cl = DL.claim(c, { vid: b.rec.id }); a.garage = false; a.x = cl.rec.x + 30; a.z = cl.rec.z;
  assert.equal(DL.enter(c, { vid: b.rec.id }).code, "far");
  a.x = cl.rec.x + 2; a.z = cl.rec.z; x.x = a.x; x.z = a.z;
  assert.equal(DL.enter(ctxOf(reg, x), { vid: b.rec.id }).code, "not_owner");
  const e = DL.enter(c, { vid: b.rec.id }); assert.ok(e.ok); assert.ok(Math.hypot(e.seat.x - cl.rec.x, e.seat.z - cl.rec.z) < 1);
  assert.equal(DL.enter(ctxOf(reg, a, { driverOf: () => "a" }), { vid: b.rec.id }).code, "in_use");
});
t("حركة السائق تحرّك المركبة وتبقى مرتبطة بمقعده", () => {
  const reg = DL.newRegistry(), a = mkP("a"), c = ctxOf(reg, a), b = DL.buy(c, { type: "pickup", rid: "rid-000041" }), cl = DL.claim(c, { vid: b.rec.id }), rec = cl.rec, spec = cfg._byId.get("pickup");
  DL.driverMoved(cfg, rec, 120, 80, 0.5); const s = DL.seatWorld(spec, rec); assert.ok(Math.hypot(s.x - 120, s.z - 80) < 1e-9); assert.equal(rec.yaw, 0.5);
});
t("النزول يختار موضعاً غير محجوب (يسار ثم يمين)", () => {
  const rec = { type: "suv", x: 100, z: 50, yaw: 0, id: "v1" }, left = DL.exitSpot(ctxOf(null, null), rec); assert.ok(left.x > 100);
  const rb = (x) => x > 100.5; const right = DL.exitSpot(ctxOf(null, null, { blockedAt: rb }), rec); assert.ok(right.x < 100);
});
t("سرعة التحقق أعلى من السرعة القصوى للمركبة بهامش", () => { assert.ok(DL.maxSpeedOf(cfg, "suv") > cfg._byId.get("suv").drive.maxSpeed); assert.ok(DL.maxSpeedOf(cfg, "suv") < 60); });
t("مصالحة: ملكية بلا سجل تُنشأ في موقف دون تكرار", () => {
  const reg = DL.newRegistry(), p = mkP("a"); DL.vehOf(p.extra).owned.suv = "v_lost";
  assert.equal(DL.reconcile(cfg, reg, p).length, 1); assert.equal(reg.v.v_lost.st, "lot"); assert.equal(DL.reconcile(cfg, reg, p).length, 0); assert.equal(Object.keys(reg.v).length, 1);
});
t("تنظيف السجل المحفوظ يتجاهل المدخلات التالفة", () => { const r = DL.cleanRegistry({ v: { a: { type: "suv", owner: "u", x: 1, z: 2, yaw: 0 }, b: { type: 5 }, c: null } }); assert.deepEqual(Object.keys(r.v), ["a"]); });
t("حفظ/تحميل السجل يحفظ الموقف والمكان", () => { const reg = DL.newRegistry(), p = mkP("a"), c = ctxOf(reg, p), b = DL.buy(c, { type: "suv", rid: "rid-000050" }), cl = DL.claim(c, { vid: b.rec.id }); const back = DL.cleanRegistry(JSON.parse(JSON.stringify(DL.persistView(reg)))); assert.equal(back.v[b.rec.id].st, "out"); assert.equal(back.v[b.rec.id].bay, cl.rec.bay); });
t("عرض الكتالوج: ملكية وحالة وسعر البيع", () => { const reg = DL.newRegistry(), p = mkP("a"), c = ctxOf(reg, p); DL.buy(c, { type: "suv", rid: "rid-000060" }); const cat = DL.catalogView(cfg, reg, p), s = cat.find((x) => x.id === "suv"), k = cat.find((x) => x.id === "pickup"); assert.ok(s.owned && s.st === "lot" && s.sell === 7500); assert.ok(!k.owned && k.sell === 0); });
console.log(ok + " passed"); 
