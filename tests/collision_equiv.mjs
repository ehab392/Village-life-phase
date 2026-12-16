// Village houses v2: the client (world_extras.js) and the server (server.mjs) must
//  - embed the very same house layout,
//  - resolve collisions identically (fine colliders + doors),
//  - level the terrain identically (vhHeight / VH_height),
// and the colliders must behave: walls solid, front door passable, no tunnelling into any house.
import fs from "node:fs"; import vm from "node:vm";
const srv = fs.readFileSync("server.mjs", "utf8"), cli = fs.readFileSync("world_extras.js", "utf8");
const models = JSON.parse(fs.readFileSync("houses/house_models.json", "utf8")).models;
const lit = (s) => s.match(/\/\*HOUSES\*\/(.*?)\/\*END_HOUSES\*\//s)[1];
const a = JSON.parse(lit(srv)), b = JSON.parse(lit(cli));
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
ok(JSON.stringify(a) === JSON.stringify(b), `server and client embed the same ${a.length} houses`);
ok(a.every((h) => models[h.t] && JSON.stringify(h.fp) === JSON.stringify(models[h.t].fp)), "every house carries its model footprint");
// ---- server functions, extracted verbatim
const grab = (re) => srv.match(re)[0];
const code = [grab(/function pushOutOfOrientedBox[\s\S]*?\n}\n/), "var DOOR_OPEN_R = 2.1;", grab(/function pushOutOfHouse[\s\S]*?\n}\n/),
  "var VH_FEET = 0.3, VH_RAMP = 1.6, VH_BLEND = 5;", grab(/function VH_height[\s\S]*?\n}\n/)].join("\n");
const sbS = { Math, houses: null }; vm.createContext(sbS);
vm.runInContext(code + ";this.push=pushOutOfHouse;this.vh=VH_height;", sbS);
const mk = (h) => ({ ...h, rot: 0, rr: (Math.hypot(h.w, h.d) / 2 + 0.45 + 1.5) ** 2, c: Math.cos(h.ang), s: Math.sin(h.ang), M: models[h.t] });
const hs = a.map(mk); sbS.houses = hs;
// ---- client
const sbC = { window: {}, console, Math }; vm.createContext(sbC); vm.runInContext(cli, sbC);
const X = sbC.window.PG_Extras; X.setModels(JSON.parse(fs.readFileSync("houses/house_models.json", "utf8")));
let diff = 0, n = 0;
for (const h of hs) for (let k = 0; k < 2500; k++) {
  const p1 = { x: h.x + (Math.random() - .5) * 34, z: h.z + (Math.random() - .5) * 34 }, p2 = { ...p1 };
  X.hpush(p1, X.houses.find((q) => q.id === h.id), 0.45); sbS.push(p2, h, 0.45); n++;
  if (Math.abs(p1.x - p2.x) > 1e-9 || Math.abs(p1.z - p2.z) > 1e-9) diff++;
}
ok(diff === 0, `client/server collision results identical over ${n} samples`);
let hd = 0, hn = 0;
for (const h of hs) for (let k = 0; k < 400; k++) {
  const x = h.x + (Math.random() - .5) * 60, z = h.z + (Math.random() - .5) * 60, base = 60 + Math.random() * 5; hn++;
  if (Math.abs(X.vhHeight(x, z, base) - sbS.vh(x, z, base)) > 1e-9) hd++;
}
ok(hd === 0, `client/server terrain levelling identical over ${hn} samples`);
// ---- behaviour (client function; identical to the server's)
const inFp = (h, p, r) => { const ex = p.x - h.ox, ez = p.z - h.oz, lx = ex * h.c - ez * h.s, lz = ex * h.s + ez * h.c; return { lx, lz }; };
const toWorld = (h, lx, lz) => ({ x: h.ox + lx * h.c + lz * h.s, z: h.oz - lx * h.s + lz * h.c });
let entered = 0, total = 0, doorDetail = [];
for (const h of a) {
  const M = models[h.t], d = M.doors[0], hh = X.houses.find((q) => q.id === h.id);
  // walk straight through the front door: start 7 m in front, head to a point 1.2 m behind the door
  let p = toWorld(mk(h), d.c[0], d.c[1] + 7); const tgt = toWorld(mk(h), d.c[0], d.c[1] - 1.2);
  const L = Math.hypot(tgt.x - p.x, tgt.z - p.z), dx = (tgt.x - p.x) / L, dz = (tgt.z - p.z) / L;
  for (let i = 0; i < Math.ceil(L / 0.15); i++) { p.x += dx * 0.15; p.z += dz * 0.15; X.hpush(p, hh, 0.45); }
  const q = inFp(mk(h), p); total++;
  if (q.lz < d.c[1] - 0.4) entered++; else doorDetail.push([h.id, h.t, q.lz.toFixed(2), d.c[1]]);
}
ok(entered === total, `player walks in through the front door of every house (${entered}/${total})` + (entered < total ? " " + JSON.stringify(doorDetail.slice(0, 4)) : ""));
// walls are solid: from every compass direction, walking at the house centre never ends inside a blocker
let bad = 0, runs = 0;
for (const h of a) {
  const hh = X.houses.find((q) => q.id === h.id), M = models[h.t], hm = mk(h);
  for (let ang = 0; ang < 6.28; ang += 0.35) {
    const cxl = (M.fp[0] + M.fp[1]) / 2, czl = (M.fp[2] + M.fp[3]) / 2;
    const c0 = toWorld(hm, cxl, czl); let p = { x: c0.x - Math.cos(ang) * 22, z: c0.z - Math.sin(ang) * 22 };
    // skip the approach lane that goes through the open front door (that is the intended way in)
    for (let i = 0; i < 260; i++) { p.x += Math.cos(ang) * 0.12; p.z += Math.sin(ang) * 0.12; X.hpush(p, hh, 0.45); }
    runs++;
    const q = inFp(hm, p); const inside = M.blockers.some((bx) => q.lx > bx[0] + 0.05 && q.lx < bx[2] - 0.05 && q.lz > bx[1] + 0.05 && q.lz < bx[3] - 0.05);
    if (inside) bad++;
  }
}
ok(bad === 0, `walking at each house from 18 directions never ends inside a wall (${runs} runs)`);
// levelling: floor level inside, natural terrain far away
const h0 = hs[0]; const c0 = toWorld(h0, (models[h0.t].fp[0] + models[h0.t].fp[1]) / 2, (models[h0.t].fp[2] + models[h0.t].fp[3]) / 2);
ok(Math.abs(sbS.vh(c0.x, c0.z, h0.y + 3) - (h0.y + 0.3)) < 1e-9, "terrain inside a house is levelled to floor level + 0.30");
ok(sbS.vh(h0.x + 400, h0.z + 400, 77.7) === 77.7, "terrain far from houses is untouched");
console.log(fails ? "FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);
