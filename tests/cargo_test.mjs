import assert from "node:assert"; import { cargoOp } from "../cargo_system.mjs";
const L = { root: { x: 0, z: 0, yaw: 0 } };
const w = { pos: { x: 0, z: 0 }, farm: { held: null, animals: [1, 2, 3].map((i) => ({ id: "g" + i, type: "goat_doe" })).concat({ id: "c", type: "cow" }) } };
const go = (act, type = "farm_buggy") => cargoOp({ act, _veh: { id: "v", type, st: "out", x: 2, z: 0, yaw: 0 } }, w, L);
assert(!go("load").ok); w.farm.held = "c"; assert(!go("load").ok); assert(!go("load", "suv").ok);
for (const id of ["g1", "g2"]) { w.farm.held = id; assert(go("load").ok); assert.equal(w.farm.held, null); }
w.farm.held = "g3"; assert(!go("load").ok);
assert(go("unload").ok); assert(go("unload").ok); assert(!go("unload").ok); assert.equal(w.farm.animals.length, 4);
assert(!cargoOp({ act: "load", _veh: null }, w, L).ok);
console.log("cargo: all passed");
