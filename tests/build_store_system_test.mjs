// اختبارات وحدة منطق متجر مواد البناء (بلا شبكة): الشراء، الحمل، الوضع، المناشير بزمن وهمي، الحفظ، منع السرقة والتكرار.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { loadBuildConfig, createBuildSystem, worldOf, localOf, yardSlotWorld, buildColliders, padHeight, newYard, newStock } from "../build_store_system.mjs";
const cfg = loadBuildConfig(new URL("../build_store_config.json", import.meta.url).pathname);
const ITEMS = { wood: { id: "wood", stack: 50 }, axe: { id: "axe", stack: 1 }, pickaxe: { id: "pickaxe", stack: 1 }, shovel: { id: "shovel", stack: 1 } };
const def = (id, name, kind, base, stack, icon, desc) => [id, { id, name, kind, base, stack, icon, desc }];
const slotsUsed = (inv) => Object.entries(inv).reduce((a, [id, n]) => a + Math.ceil(n / ITEMS[id].stack), 0);
const canAdd = (inv, id, n) => (inv[id] ? Math.ceil((inv[id] + n) / ITEMS[id].stack) - Math.ceil(inv[id] / ITEMS[id].stack) : Math.ceil(n / ITEMS[id].stack)) + slotsUsed(inv) <= 30;
const addItem = (inv, id, n) => { if (!canAdd(inv, id, n)) return false; inv[id] = (inv[id] ?? 0) + n; return true; };
const removeItem = (inv, id, n) => { if ((inv[id] ?? 0) < n) return false; inv[id] -= n; if (!inv[id]) delete inv[id]; return true; };
// نفس معادلة السوق في server.mjs (quoteFromPressure) — يتحقق اختبار التكامل من تطابقها مع الخادم الفعلي
const quoteBuy = (id, price, qty, v0) => { let v = v0, t = 0; for (let i = 0; i < qty; i++) { const m = Math.min(1.6, Math.max(0.6, 1 + v * 0.01)); t += Math.max(1, Math.round(price * m)); v += 1; } return t; };
let T = 1_000_000;
const clock = () => T;
const B = createBuildSystem({ ITEMS, def, canAdd, addItem, removeItem, randomUUID, MAX_MONEY: 1e9, cfg, quoteBuy, clock });
const market = { v: {}, pressureOf(id) { return this.v[id] ?? 0; }, record(id, q) { this.v[id] = (this.v[id] ?? 0) + q; } };
const yard = newYard(), stock = newStock(cfg, clock);
const ks = B.kioskWorld();
const mk = (money = 10000, over = {}) => ({ money, inv: {}, build: B.sanitizeBuild(null), pos: { x: ks.x, z: ks.z }, yard, inOwnPlot: () => false, blockedAt: () => false, ...over });
const run = (msg, w) => { const r = B.handle(msg, w, market, stock, clock()); if (r.ok) yard.sync(cfg, w.id ?? "u1", w.build.goods); return r; };
const ok = (r) => assert.ok(r.ok, JSON.stringify(r));
const bad = (r, code) => { assert.equal(r.ok, false); if (code) assert.equal(r.code, code, JSON.stringify(r)); };
let n = 0; const t = (name, f) => { f(); n++; console.log("  ✓", name); };

t("الإعدادات: كل منتج له معرّف/اسم/سعر/وزن/مجسم/كمية/وصف/فئة", () => {
  assert.equal(cfg.products.length, 13);
  for (const p of cfg.products) for (const k of ["id", "name", "price", "weight", "model", "stock", "desc", "category"]) assert.ok(p[k] !== undefined && p[k] !== "", p.id + "." + k);
  assert.equal(cfg.storeName, "FARM & BUILDING SUPPLY");
  assert.ok(B.cfg.products.find((p) => p.id === "iron_sack_100").model.endsWith("IronIngotSack_100KG.glb"));
});
t("التحويل المحلي↔العالمي ذهاباً وإياباً، ونقطة الواجهة (+z) تتجه نحو +x في العالم", () => {
  const w = worldOf(cfg, 3, 7), l = localOf(cfg, w.x, w.z); assert.ok(Math.abs(l.lx - 3) < 1e-9 && Math.abs(l.lz - 7) < 1e-9);
  assert.ok(worldOf(cfg, 0, 10).x > worldOf(cfg, 0, 0).x);
});
t("تسجيل العناصر في ITEMS (الأدوات القديمة لم تُلمس)", () => {
  assert.equal(ITEMS.cement_25.kind, "material"); assert.equal(ITEMS.saw_pro.kind, "tool"); assert.equal(ITEMS.cement_100.stack, 1); assert.equal(ITEMS.axe.stack, 1);
});
t("شراء ناجح: يخصم، ينشئ بضائع حقيقية في منطقة الاستلام، يحدّث المخزون والسوق", () => {
  const w = mk(), st0 = stock.available("cement_25");
  const r = run({ t: "build.checkout", lines: [{ id: "cement_25", qty: 2 }, { id: "plank_single", qty: 3 }], rid: "r1" }, w); ok(r);
  const expect = quoteBuy("cement_25", 45, 2, 0) + quoteBuy("plank_single", 14, 3, 0);
  assert.equal(w.money, 10000 - expect); assert.equal(w.build.goods.length, 5);
  assert.ok(w.build.goods.every((g) => g.loc === "yard" && g.slot >= 0));
  assert.deepEqual([...new Set(w.build.goods.map((g) => g.zone))].sort(), ["planks", "sacks"]);
  assert.equal(stock.available("cement_25"), st0 - 2); assert.equal(market.v.cement_25, 2);
  assert.equal(new Set(w.build.goods.map((g) => g.zone + g.slot)).size, 5, "خانات مختلفة");
  assert.equal(w.inv.cement_25, undefined, "لا شيء يدخل الحقيبة مباشرة");
});
t("منع التكرار: نفس rid لا يخصم ولا ينشئ مرتين", () => {
  const w = mk(), m = { t: "build.checkout", lines: [{ id: "axe", qty: 1 }], rid: "same" };
  ok(run(m, w)); const money = w.money, g = w.build.goods.length;
  bad(run(m, w), "dup"); assert.equal(w.money, money); assert.equal(w.build.goods.length, g);
});
t("رفض: مال غير كافٍ، كمية سالبة/كسرية/ضخمة، منتج مجهول، سلة فارغة — بلا أي أثر", () => {
  const w = mk(100), snap = JSON.stringify(w);
  bad(run({ t: "build.checkout", lines: [{ id: "saw_pro", qty: 1 }], rid: "a" }, w), "money");
  for (const q of [0, -1, 1.5, 1000, "5", null]) bad(run({ t: "build.checkout", lines: [{ id: "axe", qty: q }], rid: "b" + q }, w), "bad_request");
  bad(run({ t: "build.checkout", lines: [{ id: "hack", qty: 1 }], rid: "c" }, w), "bad_request");
  bad(run({ t: "build.checkout", lines: [], rid: "d" }, w), "bad_request");
  assert.equal(JSON.stringify(w), snap);
});
t("رفض بسبب نفاد الكمية المتاحة، ثم تجدد المخزون مع الزمن", () => {
  const w = mk(1e7), avail = stock.available("saw_pro");
  bad(run({ t: "build.checkout", lines: [{ id: "saw_pro", qty: avail + 1 }], rid: "s1" }, w), "stock");
  const w2 = mk(1e7, { build: B.sanitizeBuild(null) });
  T += 3600_000 * 5; assert.equal(stock.available("saw_pro"), cfg.products.find((p) => p.id === "saw_pro").stock);
});
t("كل شراء يرفع السعر (ضغط السوق) والإجمالي يطابق الحساب", () => {
  const w = mk(1e7), v = market.v.cement_50 ?? 0; ok(run({ t: "build.checkout", lines: [{ id: "cement_50", qty: 5 }], rid: "p1" }, w));
  assert.equal(1e7 - w.money, quoteBuy("cement_50", 85, 5, v));
});
t("حد منطقة الاستلام الشخصي وحد البضائع", () => {
  const w = mk(1e8); let r;
  for (let i = 0; i < 2; i++) r = run({ t: "build.checkout", lines: [{ id: "plank_single", qty: 20 }], rid: "L" + i }, w);
  ok(r); assert.equal(w.build.goods.length, 40);
  bad(run({ t: "build.checkout", lines: [{ id: "plank_single", qty: 1 }], rid: "L9" }, w), "pickup_full");
});
t("ازدحام الاستلام بين لاعبين: لا يتشارك لاعبان خانة واحدة", () => {
  const a = mk(1e6, { id: "A" }), b = mk(1e6, { id: "B" });
  ok(run({ t: "build.checkout", lines: [{ id: "cement_25", qty: 4 }], rid: "x1" }, a)); ok(run({ t: "build.checkout", lines: [{ id: "cement_25", qty: 4 }], rid: "x2" }, b));
  const keys = [...a.build.goods, ...b.build.goods].filter((g) => g.zone === "sacks").map((g) => g.slot);
  assert.equal(keys.length, 8); assert.equal(new Set(keys).size, 8, "8 خانات مختلفة بين اللاعبين");
});
t("الالتقاط: يجب القرب، الأوزان (25 باليد، 50 وحده تقريباً، 100 سحب)، لا يضيع المالك", () => {
  const w = mk(1e6); ok(run({ t: "build.checkout", lines: [{ id: "cement_25", qty: 3 }, { id: "cement_50", qty: 1 }, { id: "cement_100", qty: 1 }], rid: "c1" }, w));
  const by = (it) => w.build.goods.filter((g) => g.item === it);
  const far = { ...w, pos: { x: 0, z: 0 } }; bad(B.pickup(far, by("cement_25")[0].id), "far");
  const at = (g) => { const p = yardSlotWorld(cfg, g.zone, g.slot); w.pos = { x: p.x, z: p.z }; };
  at(by("cement_25")[0]); ok(B.pickup(w, by("cement_25")[0].id)); at(by("cement_25")[1]); ok(B.pickup(w, by("cement_25")[1].id));   // 50 كجم
  at(by("cement_25")[2]); bad(B.pickup(w, by("cement_25")[2].id), "heavy");                                                         // الثالث يتجاوز 50
  at(by("cement_100")[0]); bad(B.pickup(w, by("cement_100")[0].id), "heavy");                                                       // 100 يحتاج يداً فارغة
  const ci = B.carryInfo(w.build); assert.equal(ci.kg, 50); assert.equal(ci.mode, "hand"); assert.ok(ci.mul < 0.6 && ci.mul >= cfg.carry.handMinSpeed);
});
t("100 كجم يُسحب وحده بسرعة 0.5 ولا يُضاف إليه شيء", () => {
  const w = mk(1e6); ok(run({ t: "build.checkout", lines: [{ id: "iron_sack_100", qty: 1 }, { id: "iron_sack_25", qty: 1 }], rid: "i1" }, w));
  const g = w.build.goods.find((x) => x.item === "iron_sack_100"), h = w.build.goods.find((x) => x.item === "iron_sack_25");
  let p = yardSlotWorld(cfg, g.zone, g.slot); w.pos = { x: p.x, z: p.z }; ok(B.pickup(w, g.id));
  p = yardSlotWorld(cfg, h.zone, h.slot); w.pos = { x: p.x, z: p.z }; bad(B.pickup(w, h.id), "heavy");
  const ci = B.carryInfo(w.build); assert.equal(ci.mode, "drag"); assert.equal(ci.mul, 0.5);
});
t("أدوات المخزون (فأس) تذهب إلى الحقيبة عند الالتقاط ولا تبقى بضاعة", () => {
  const w = mk(); ok(run({ t: "build.checkout", lines: [{ id: "axe", qty: 1 }], rid: "ax" }, w));
  const g = w.build.goods[0]; assert.equal(g.zone, "tools"); const p = yardSlotWorld(cfg, g.zone, g.slot); w.pos = { x: p.x, z: p.z };
  ok(B.pickup(w, g.id)); assert.equal(w.inv.axe, 1); assert.equal(w.build.goods.length, 0);
});
t("الوضع على الأرض: ساحة المتجر مسموحة، الأرض البعيدة والمبنى والخانات مرفوضة، والموضع يُحفظ", () => {
  const w = mk(1e6); ok(run({ t: "build.checkout", lines: [{ id: "cement_25", qty: 1 }], rid: "d1" }, w));
  const g = w.build.goods[0]; let p = yardSlotWorld(cfg, g.zone, g.slot); w.pos = { x: p.x, z: p.z }; ok(B.pickup(w, g.id));
  const plaza = worldOf(cfg, 0, 16);
  w.pos = { x: plaza.x, z: plaza.z };
  bad(B.drop(w, g.id, plaza.x + 500, plaza.z, 0), "far");
  const inside = worldOf(cfg, 0, 0); w.pos = { x: inside.x, z: inside.z }; bad(B.drop(w, g.id, inside.x, inside.z, 0), "place_zone");
  const yd = worldOf(cfg, 14.2, -9); w.pos = { x: yd.x, z: yd.z }; bad(B.drop(w, g.id, yd.x, yd.z, 0), "place_zone");
  const wild = { x: 2000, z: 2000 }; w.pos = wild; bad(B.drop(w, g.id, wild.x, wild.z, 0), "place_zone");
  w.pos = { x: plaza.x, z: plaza.z }; ok(B.drop(w, g.id, plaza.x, plaza.z, 1.2));
  const d = w.build.goods[0]; assert.equal(d.loc, "ground"); assert.equal(d.x, Math.round(plaza.x * 100) / 100);
  w.inOwnPlot = () => true; const w2 = mk(1e6, { inOwnPlot: () => true }); // أرض اللاعب: يُسمح خارج الساحة
  w2.build.goods.push({ id: "g9", item: "cement_25", loc: "carried", yaw: 0, lv: 0 }); w2.pos = wild; ok(B.drop(w2, "g9", wild.x, wild.z, 0));
});
t("البضاعة الموضوعة تتصادم مع جدار/عنصر ولا تُوضع فوق بعضها", () => {
  const w = mk(1e6); w.build.goods.push({ id: "a", item: "cement_25", loc: "carried", yaw: 0, lv: 0 }, { id: "b", item: "cement_25", loc: "carried", yaw: 0, lv: 0 });
  const plaza = worldOf(cfg, 0, 16); w.pos = { x: plaza.x, z: plaza.z };
  ok(B.drop(w, "a", plaza.x, plaza.z, 0)); bad(B.drop(w, "b", plaza.x + 0.1, plaza.z, 0), "place_blocked");
  w.blockedAt = () => true; bad(B.drop(w, "b", plaza.x + 3, plaza.z, 0), "place_blocked");
});
t("التخزين في الحقيبة والإخراج منها يحفظان العدد", () => {
  const w = mk(1e6); w.build.goods.push({ id: "a", item: "cement_25", loc: "carried", yaw: 0, lv: 0 });
  ok(B.stow(w, "a")); assert.equal(w.inv.cement_25, 1); assert.equal(w.build.goods.length, 0);
  ok(B.takeOut(w, "cement_25", 1)); assert.equal(w.inv.cement_25, undefined); assert.equal(w.build.goods[0].loc, "carried");
  bad(B.takeOut(w, "cement_25", 1), "missing"); bad(B.takeOut(w, "axe", 1), "bad_request");
});
t("المنشار: شراء → سحب → وضع → تغذية بالجذوع → نشر بسرعتين مختلفتين → ألواح حقيقية", () => {
  const w = mk(1e7); ok(run({ t: "build.checkout", lines: [{ id: "saw_basic", qty: 1 }, { id: "saw_pro", qty: 1 }], rid: "sw" }, w));
  const place = (item, lx) => {
    const g = w.build.goods.find((x) => x.item === item && x.loc === "yard"); let p = yardSlotWorld(cfg, g.zone, g.slot); w.pos = { x: p.x, z: p.z };
    ok(B.pickup(w, g.id)); const q = worldOf(cfg, lx, 17); w.pos = { x: q.x, z: q.z }; const r = B.drop(w, g.id, q.x, q.z, 0); ok(r); return r.saw;
  };
  const sb = place("saw_basic", -10), sp = place("saw_pro", -4);
  assert.equal(w.build.saws.length, 2); assert.equal(w.build.goods.length, 0);
  const extra = { build: w.build }; B.tick(extra, T); const cur = () => extra.build;      // tick ينقّح الكائن ويستبدله: نقرأ دائماً من extra.build
  const sawAt = (id) => cur().saws.find((s) => s.id === id);
  w.build = cur(); w.pos = { x: sawAt(sb).x, z: sawAt(sb).z }; bad(B.sawFeed(w, sb, T), "no_logs");
  w.inv.wood = 10;
  ok(B.sawFeed(w, sb, T)); assert.equal(w.build.saws.find((s) => s.id === sb).queue, 2); assert.equal(w.inv.wood, 8); bad(B.sawFeed(w, sb, T), "saw_full");
  w.pos = { x: sawAt(sp).x, z: sawAt(sp).z }; ok(B.sawFeed(w, sp, T)); assert.equal(w.build.saws.find((s) => s.id === sp).queue, 6); assert.equal(w.inv.wood, 2);
  extra.build = w.build;
  T += 8_100; B.tick(extra, T);
  const planks = () => cur().goods.filter((g) => g.item === "plank_single" && g.loc === "ground");
  assert.equal(sawAt(sp).made, 1, "المتطور أنهى جذعاً"); assert.equal(sawAt(sb).made, 0, "الأساسي لم ينهِ شيئاً بعد"); assert.equal(planks().length, 3);
  T += 22_000; B.tick(extra, T); assert.equal(sawAt(sb).made, 1); assert.equal(sawAt(sp).made, 3);      // t=30.1: أساسي 1، متطور 3
  assert.equal(planks().length, 2 + 9);
  T += 600_000; B.tick(extra, T);                                                                          // غياب طويل: كل شيء ينتهي بزمن الخادم
  assert.equal(sawAt(sb).queue, 0); assert.equal(sawAt(sp).queue, 0); assert.equal(planks().length, 4 + 18);
  assert.ok(planks().every((g) => g.x !== undefined)); const ys = planks().map((g) => g.lv); assert.ok(Math.max(...ys) >= 1, "ألواح مكدّسة");
  // معدل الإنتاج: المتطور > الأساسي بوضوح
  const rate = (s) => cfg.saws[s].planksPerLog / cfg.saws[s].secPerLog; assert.ok(rate("saw_pro") > 3 * rate("saw_basic"));
});
t("المنشار لا يعمل لمن لا يملكه: معرّف منشار غيرك مرفوض، والبعيد مرفوض", () => {
  const a = mk(1e7), b = mk(1e7);
  a.build.saws.push({ id: "S-A", item: "saw_pro", x: ks.x, z: ks.z, yaw: 0, queue: 0, startedAt: 0, out: 0, made: 0 });
  b.inv.wood = 5; bad(B.sawFeed(b, "S-A", T), "bad_request"); assert.equal(b.inv.wood, 5);
  a.inv.wood = 5; a.pos = { x: ks.x + 50, z: ks.z }; bad(B.sawFeed(a, "S-A", T), "far");
  a.pos = { x: ks.x, z: ks.z }; ok(B.sawFeed(a, "S-A", T)); bad(B.sawPick(a, "S-A"), "busy");
});
t("الألواح الناتجة تنتظر داخل المنشار عند امتلاء حد البضائع ثم تظهر عند توفر مكان", () => {
  const w = mk(); w.build.saws.push({ id: "S1", item: "saw_pro", x: ks.x, z: ks.z, yaw: 0, queue: 1, startedAt: T, out: 0, made: 0 });
  for (let i = 0; i < cfg.limits.maxGoods - 1; i++) w.build.goods.push({ id: "f" + i, item: "plank_single", loc: "ground", x: 5000 - i * 0.001, z: 4000, yaw: 0, lv: 0 });
  const extra = { build: w.build }; T += 9000; B.tick(extra, T);
  assert.equal(extra.build.saws[0].out > 0, true, "بقيت ألواح معلّقة"); const pend = extra.build.saws[0].out;
  extra.build.goods.splice(0, 10); T += 1000; B.tick(extra, T); assert.equal(extra.build.saws[0].out, 0); assert.ok(pend >= 1);
});
t("الحفظ: sanitize يحافظ على البضائع والمناشير ويطرد البيانات الفاسدة", () => {
  const w = mk(1e6); ok(run({ t: "build.checkout", lines: [{ id: "iron_sack_50", qty: 3 }], rid: "sv" }, w));
  w.build.saws.push({ id: "S2", item: "saw_basic", x: 10, z: 20, yaw: 1, queue: 2, startedAt: T, out: 1, made: 4 });
  const reloaded = B.sanitizeBuild(JSON.parse(JSON.stringify(w.build)));
  assert.deepEqual(reloaded.goods, w.build.goods); assert.deepEqual(reloaded.saws, w.build.saws);
  const dirty = B.sanitizeBuild({ goods: [{ id: "z", item: "nope", loc: "yard" }, { id: "y", item: "cement_25", loc: "ground", x: NaN, z: 1 }, { id: "x", item: "cement_25", loc: "weird" }, null, 5], saws: [{ id: "q", item: "cement_25", x: 1, z: 1 }], rids: [1, "ok"] });
  assert.equal(dirty.goods.length, 0); assert.equal(dirty.saws.length, 0); assert.deepEqual(dirty.rids, ["ok"]);
  assert.deepEqual(B.sanitizeBuild("junk"), { goods: [], saws: [], rids: [], bought: 0 });
});
t("إعادة التوزيع عند تعارض خانات الاستلام بعد غياب اللاعب", () => {
  const y = newYard(); const A = [{ id: "a1", loc: "yard", zone: "sacks", slot: 0 }, { id: "a2", loc: "yard", zone: "sacks", slot: 1 }];
  y.sync(cfg, "A", A); const Bg = [{ id: "b1", loc: "yard", zone: "sacks", slot: 0 }]; const moved = y.sync(cfg, "B", Bg);
  assert.equal(moved, 1); assert.notEqual(Bg[0].slot, 0); assert.ok(Bg[0].slot >= 0);
});
t("الأرضية: ارتفاع ثابت داخل المجمّع وتدرّج ناعم خارجه، والتصادمات تحوي الجدران بفتحة الباب", () => {
  const pad = padHeight(cfg), c = worldOf(cfg, 0, 0); assert.equal(pad(c.x, c.z, 70), cfg.site.groundY); assert.equal(pad(c.x - 500, c.z, 70), 70);
  const cols = buildColliders(cfg), door = worldOf(cfg, 0, 6.5);
  assert.ok(!cols.some((b) => Math.abs(door.x - b.x) < b.hw && Math.abs(door.z - b.z) < b.hd), "الباب مفتوح");
  const wall = worldOf(cfg, 5, 6.5); assert.ok(cols.some((b) => Math.abs(wall.x - b.x) < b.hw && Math.abs(wall.z - b.z) < b.hd), "الجدار الأمامي صلب");
});
t("عرض الحالة: قوائم الآخرين لا تتضمن المحمول، ولا تعرّض إلا الأعمدة اللازمة", () => {
  const w = mk(1e6); ok(run({ t: "build.checkout", lines: [{ id: "cement_25", qty: 2 }], rid: "pv" }, w));
  const g = w.build.goods[0]; const p = yardSlotWorld(cfg, g.zone, g.slot); w.pos = { x: p.x, z: p.z }; ok(B.pickup(w, g.id));
  const pub = B.publicView({ build: w.build }); assert.equal(pub.goods.length, 1);
  const L = B.listing({ inv: w.inv, build: w.build }, market, stock, T); assert.equal(L.carried.length, 1); assert.equal(L.catalog.length, 13);
});
console.log(`\n${n} اختباراً نجحت`);
