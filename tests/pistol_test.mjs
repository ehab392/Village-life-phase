import assert from "node:assert"; import { shoot } from "../pistol_system.mjs";
const L = { root: { x: 0, z: 0, yaw: 0 }, animalPen: { cols: [0], z_first: 0, z_step: 1 } };
const AN = { describe: () => ({ stage: "adult" }) };
const w = { pos: { x: 0, z: 0 }, inv: { pistol: 1, ammo_box: 1 }, farm: { hand: "pistol", held: null, meat: [], animals: [{ id: "g", type: "goat_doe", pos: { x: 0, z: 5 } }] } };
const go = (rid, now, dz = 1) => shoot({ dx: 0, dz, rid }, w, AN, L, now);
go("a", 1000, -1); assert.equal(w.farm.animals.length, 1); assert.equal(w.inv.ammo, 23); assert(!w.inv.ammo_box);
go("b", 2000); assert.equal(w.farm.wounds.g, 1);
assert(!go("b", 3000).ok); assert.equal(w.inv.ammo, 22);
go("c", 4000); assert.equal(w.farm.animals.length, 0);
assert.deepEqual(w.farm.meat.map((m) => [m.item, m.qty]), [["meat_goat_gun", 4]]);
go("d", 5000); assert.equal(w.farm.meat.length, 1);
delete w.inv.ammo; assert(!go("e", 6000).ok);
w.inv.ammo = 5; w.farm.animals = [{ id: "h", type: "hen", pos: { x: 6, z: 6 } }];
shoot({ dx: 0, dz: -1, rid: "back", target: "h" }, w, AN, L, 8000); assert.equal(w.farm.animals.length, 1); // هدف خلف التصويب لا يُقبل
assert(shoot({ dx: 1, dz: 1, rid: "t", target: "h" }, w, AN, L, 9000).ok); assert.equal(w.farm.animals.length, 0);
assert(shoot({ dx: 0, dz: 1, rid: "m" }, w, AN, L, 10000).silent);
w.inv.ammo = 5; w.farm.animals = [{ id: "k", type: "hen", pos: { x: 0, z: 4 } }];
const hitr = shoot({ dx: 0, dz: 1, rid: "fx" }, w, AN, L, 20000); assert.deepEqual(hitr.fx, { id: "k", type: "hen", dead: true, x: 0, z: 4 });
console.log("pistol: all passed");
