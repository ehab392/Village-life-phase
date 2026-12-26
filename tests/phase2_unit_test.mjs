import assert from "node:assert/strict";
import { boxOp } from "../box_system.mjs";
import { inFootprint } from "../book_collision.mjs";

const L = { root: { x: 0, z: 0, yaw: 0 } };
const st = (await import("../box_system.mjs")).FUEL.station.root;
const can = { id: "j", type: "jerrycan", carried: true, liters: 0, items: [] };
const w = { pos: { x: st.x, z: st.z }, money: 1000, farm: { boxes: [can] } };
let n = 0; const op = (act, extra = {}) => boxOp({ act, box: "j", rid: "r" + ++n, ...extra }, w, L);
const rec = (type) => ({ id: "v", type, st: "out", x: st.x, z: st.z, fuel: 0, eng: 0 });
let r = op("fill", { fuel: "diesel" }); assert.ok(r.ok, r.message); assert.equal(can.fuel, "diesel");
assert.ok(!op("fill", { fuel: "gasoline" }).ok, "لا خلط");
assert.ok(!op("pour", { _veh: rec("pickup") }).ok, "ديزل لا يُصب في سيارة بنزين");
const truck = rec("cargo_truck"); r = op("pour", { _veh: truck }); assert.ok(r.ok, r.message); assert.ok(truck.fuel > 0);
assert.ok(!op("fill", { fuel: "__proto__" }).ok);
can.liters = 5; delete can.fuel;                                   // جركل محفوظ قبل التحديث = بنزين
assert.ok(op("pour", { _veh: rec("pickup") }).ok); assert.ok(!op("pour", { _veh: rec("cargo_truck") }).ok);
console.log("  ✓ الجركل: ديزل وبنزين دون خلط، والقديم يبقى بنزيناً");

const players = [{ extra: { book: { sites: [{ item: "h", x: 10, z: 10, yaw: 0.5, done: true }] } } }], geo = { h: { min: [-3, 0, -2], max: [3, 3, 2] } };
assert.ok(inFootprint(players, geo, 10, 10)); assert.ok(!inFootprint(players, geo, 20, 10));
console.log("  ✓ لا تنمو شجرة داخل مبنى");
