import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createStoreSystem, ANIMALS, LIMITS, loadAnimalConfig } from "../store_system.mjs";

// نسخة مطابقة لمنطق server.mjs (def/canAdd/addItem/removeItem/Market) لاختبار الوحدة بمعزل عن الشبكة
const def = (id, name, kind, base, stack, icon, desc) => [id, { id, name, kind, base, stack, icon, desc }];
const ITEMS = Object.fromEntries([def("axe", "فأس", "tool", 60, 1, "", ""), def("bucket", "دلو ماء", "irrigation", 25, 1, "", "")]);
const INV_SLOTS = 30, MAX_MONEY = 1e9;
const stacksOf = (inv) => Object.entries(inv).reduce((s, [id, n]) => s + Math.ceil(n / (ITEMS[id]?.stack ?? 1)), 0);
const canAdd = (inv, id, qty) => !!ITEMS[id] && Number.isInteger(qty) && qty >= 1 && stacksOf({ ...inv, [id]: (inv[id] ?? 0) + qty }) <= INV_SLOTS;
const addItem = (inv, id, qty) => { if (!canAdd(inv, id, qty)) return false; inv[id] = (inv[id] ?? 0) + qty; return true; };
const removeItem = (inv, id, qty) => { if (!Number.isInteger(qty) || qty < 1 || (inv[id] ?? 0) < qty) return false; inv[id] -= qty; if (!inv[id]) delete inv[id]; return true; };
class Market {
  p = new Map();
  pressure(id) { return this.p.get(id) ?? 0; }
  mult(id) { return Math.min(1.6, Math.max(0.6, 1 + this.pressure(id) * 0.01)); }
  record(id, q) { this.p.set(id, this.pressure(id) + q); }
  quote(id, qty, side) { const base = ITEMS[id].base, sign = side === "buy" ? 1 : -1; let v = this.pressure(id), t = 0;
    for (let i = 0; i < qty; i++) { const m = Math.min(1.6, Math.max(0.6, 1 + v * 0.01)); t += side === "buy" ? Math.max(1, Math.round(base * m)) : Math.max(1, Math.floor(base * m * 0.5)); v += sign; } return t; }
  pressureOf(id) { return this.pressure(id); }
  buyPrice(id) { return Math.max(1, Math.round(ITEMS[id].base * this.mult(id))); }
  sellPrice(id) { return Math.max(1, Math.floor(ITEMS[id].base * this.mult(id) * 0.5)); }
}
const SHOPS = [{ id: "farm", name: "x", sells: ["axe", "bucket"], buys: ["tool"] }, { id: "build", name: "y", sells: [], buys: [] }];
const _root = new URL("..", import.meta.url).pathname, animalCfg = loadAnimalConfig(_root + "animal_config.json", {}), layout = JSON.parse((await import("node:fs")).readFileSync(_root + "store_layout.json", "utf8"));
const S = createStoreSystem({ ITEMS, def, canAdd, addItem, removeItem, MAX_MONEY, randomUUID, animalCfg, layout });
const shop = S.applyToShops(SHOPS);
const legacySells = [...SHOPS[0].sells];
const mk = (money = 5000, inv = {}, farm) => ({ money, inv, farm: S.sanitizeFarm(farm) });

import * as DL from "../dealership_system.mjs";

// 1) مفاتيح النموذج الأولي القادمة من العميل: كل العمليات ترفضها، ولا يتغير المال ولا كائنات الخادم
const KEYS = ["constructor", "__proto__", "toString", "valueOf", "hasOwnProperty"];
const ops = (k) => [
  { t: "store.buy", item: k, qty: 1, rid: "a" + k }, { t: "store.buyAnimal", type: k, rid: "b" + k },
  { t: "store.checkout", lines: [{ kind: "animal", type: k, qty: 1 }], rid: "c" + k }, { t: "store.checkout", lines: [{ kind: "item", id: k, qty: 1 }], rid: "d" + k },
  { t: "store.claim", item: k, qty: 1 }, { t: "store.sellPut", item: k, qty: 1 }, { t: "store.sellRemove", item: k, qty: 1 },
  { t: "store.sellConfirm", selection: [{ id: k, qty: 1 }], rid: "e" + k }, { t: "store.place", item: k, x: 0, z: 0, yaw: 0, rid: "f" + k }, { t: "store.hold", item: k }];
const accepted = [];
for (const k of KEYS) for (const m of ops(k)) {
  const w = mk(5000, {}); w.pos = { x: 0, z: 0 }; w.zoneOf = () => "farm"; w.blockedAt = () => false;
  let ok = false;
  try { const r = S.handle(m, w, shop, new Market()); ok = r.ok && !r.silent; } catch { /* رفض بخطأ: يتراجع الخادم عن العملية */ }
  if (ok) accepted.push(m.t + " " + k);
  assert.ok(Number.isInteger(w.money) && w.money === 5000, `المال تغيّر: ${m.t} ${k} ${w.money}`);
}
assert.deepEqual(Object.getOwnPropertyNames({}.__proto__).filter((n) => ["claimed", "bought"].includes(n)), [], "تلوّث Object.prototype");
assert.equal(({}).claimed, undefined, "تلوّث Object.prototype");
assert.deepEqual(accepted, [], "قُبلت عمليات بمفاتيح غير صالحة");
console.log("  ✓ مفاتيح __proto__ و constructor مرفوضة في عمليات المتجر بلا أثر");

// 2) بيع سيارة ثم فشل حفظ سجل المركبات وإعادة التشغيل: لا تعود السيارة ما دام المال قد حُفظ
const root = new URL("..", import.meta.url).pathname;
const cfg = DL.loadDealerConfig(root + "dealership_config.json", root + "dealership_layout.json");
const type = cfg.vehicles[0].id, zone = cfg.derived.zone;
const reg = { v: { v1: { id: "v1", type, owner: "u1", ownerName: "n", st: "lot", slot: 0, bay: null, x: 0, z: 0, yaw: 0, lights: false, cargo: [], at: Date.now() } } };
const p = { userId: "u1", name: "n", money: 0, extra: {}, garage: true, x: (zone.x0 + zone.x1) / 2, z: (zone.z0 + zone.z1) / 2 };
DL.vehOf(p.extra).owned[type] = "v1";
const staleRegistry = structuredClone(reg);                      // ما يبقى في القاعدة إن فشل حفظ السجل بعد البيع
const sale = DL.sell({ cfg, reg, p, driverOf: () => null, maxMoney: 1e9 }, { vid: "v1", rid: "sale-rid-0001" });
assert.ok(sale.ok, sale.message); assert.ok(p.money > 0);
const reloaded = { ...p, extra: JSON.parse(JSON.stringify(p.extra)) };
DL.reconcile(cfg, staleRegistry, reloaded);
assert.equal(DL.vehOf(reloaded.extra).owned[type], undefined, "عادت السيارة المبيعة مع بقاء المال");
assert.equal(staleRegistry.v.v1, undefined);
console.log("  ✓ السيارة المبيعة لا تعود بعد فشل حفظ السجل");
