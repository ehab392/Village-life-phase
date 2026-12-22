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
let n = 0; const rid = () => "r" + ++n;
const w = mk(100, { axe: 1 }); w.farm.hand = "axe"; w.pos = { x: 0, z: 0 };
const op = (m) => S.handle(m, w, shop, new Market());
assert.ok(op({ t: "store.dropTool" }).ok); assert.equal(w.inv.axe, undefined); assert.equal(w.farm.hand, null);
assert.equal(op({ t: "store.dropTool" }).ok, false);
const id = w.farm.dropped[0].id; w.farm = S.sanitizeFarm(w.farm);
assert.ok(op({ t: "store.grabTool", id }).ok); assert.equal(w.inv.axe, 1); assert.equal(w.farm.hand, "axe");
assert.equal(op({ t: "store.grabTool", id }).ok, false); assert.equal(w.inv.axe, 1);
console.log("drop: all passed");
