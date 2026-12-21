// يكتب عوائق المنشآت (إحداثيات العالم) إلى tools/obstacles_world.json لتستعملها tools/fix_roads_v3.py
import fs from "node:fs"; import { createRequire } from "node:module";
import * as DL from "../dealership_system.mjs"; import * as FUEL from "../fuel_system.mjs";
const root = new URL("..", import.meta.url).pathname, rq = createRequire(import.meta.url); globalThis.window = globalThis;
const dc = DL.loadDealerConfig(root + "dealership_config.json", root + "dealership_layout.json"), fc = FUEL.loadFuelConfig(root + "fuel_config.json", root + "fuel_layout.json", dc);
const swap = Math.abs(Math.sin(dc.site?.root?.yaw ?? Math.PI / 2)) > 0.5;       // yaw مضاعف 90° → تبديل نصفي العرض/العمق
const dl = JSON.parse(fs.readFileSync(root + "dealership_layout.json"));
const dealer = dl.colliders.map((c) => { const w = DL.worldOf(dc, c.x, c.z); return [w.x, w.z, swap ? c.hd : c.hw, swap ? c.hw : c.hd]; });
const fuel = fc.derived.colliders.map((c) => [c.x, c.z, c.hw, c.hd]);
rq(root + "store_layout.js"); const L = window.PG_STORE_LAYOUT, store = (L.derived.colliders || []).map((c) => [c.x, c.z, c.hw, c.hd]);
rq(root + "build_store_config.js"); const B = window.PG_BUILD_CFG.site.root, c = Math.round(Math.cos(B.yaw)), s = Math.round(Math.sin(B.yaw));
const W = (lx, lz) => [B.x + lx * c + lz * s, B.z - lx * s + lz * c];
const build = []; const w = window.PG_BUILD_CFG.site.building.walls;
for (const [x0, z0, x1, z1] of [[w.x0, w.z0, w.x1, w.z0], [w.x0, w.z1, w.x1, w.z1], [w.x0, w.z0, w.x0, w.z1], [w.x1, w.z0, w.x1, w.z1]]) { const a = W(x0, z0), b = W(x1, z1); build.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, Math.abs(a[0] - b[0]) / 2 + 0.2, Math.abs(a[1] - b[1]) / 2 + 0.2]); }
fs.writeFileSync(root + "tools/obstacles_world.json", JSON.stringify({ dealer, fuel, store, build }));
console.log("obstacles:", dealer.length, fuel.length, store.length, build.length);
