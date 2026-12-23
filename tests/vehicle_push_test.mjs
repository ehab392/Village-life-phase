import assert from "node:assert"; import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../dealership_client.js", import.meta.url), "utf8");
const body = src.slice(src.indexOf("  V.push = "), src.indexOf("  const mkBox"));
const cfg = JSON.parse(readFileSync(new URL("../dealership_config.json", import.meta.url)));
for (const v of cfg.vehicles) for (const yaw of [0, 0.7, Math.PI / 2, 3]) {
  const V = { driving: null }, ents = new Map([[1, { sp: v, root: { position: { x: 10, y: 0, z: 5 }, rotation: { y: yaw } } }]]);
  new Function("V", "ents", body.slice(0, body.indexOf("  // الباب الخلفي")) + body.slice(body.indexOf("  V.inside = ")))(V, ents);
  const p = { x: 10.1, z: 5.2 }; V.push(p, 0.45);
  assert(!V.inside(p.x, 1, p.z)); assert(V.inside(10, 1, 5));
  const q = { ...p }; V.push(q, 0.45); assert(Math.hypot(q.x - p.x, q.z - p.z) < 1e-6);
  V.driving = 1; const d = { x: 10, z: 5 }; V.push(d, 0.45); assert.deepEqual(d, { x: 10, z: 5 });
}
console.log("vehicle push: all passed");
