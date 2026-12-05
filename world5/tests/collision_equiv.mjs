// Client (world_extras.js hpush) and server (pushOutOfOrientedBox) must resolve collisions identically,
// and both must embed the very same house layout.
import fs from "node:fs"; import vm from "node:vm";
const srv = fs.readFileSync("server.mjs", "utf8"), cli = fs.readFileSync("world_extras.js", "utf8");
const lit = (s) => s.match(/\/\*HOUSES\*\/(.*?)\/\*END_HOUSES\*\//s)[1];
const a = JSON.parse(lit(srv)), b = JSON.parse(lit(cli));
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
ok(JSON.stringify(a) === JSON.stringify(b), `server and client embed the same ${a.length} houses`);
const fn = srv.match(/function pushOutOfOrientedBox[\s\S]*?\n}\n/)[0];
const server = vm.runInNewContext(fn + "; pushOutOfOrientedBox");
const sandbox = { window: {} }; vm.runInNewContext(cli, sandbox);
const client = sandbox.window.PG_Extras.hpush;
const hs = sandbox.window.PG_Extras.houses.map((h) => ({ ...h, rr: (Math.hypot(h.w, h.d) / 2 + 0.45 + 1.5) ** 2 }));
let diff = 0, n = 0;
for (const h of hs) for (let k = 0; k < 3000; k++) {
  const p1 = { x: h.x + (Math.random() - .5) * 30, z: h.z + (Math.random() - .5) * 30 }, p2 = { ...p1 };
  client(p1, h, 0.45); server(p2, h, 0.45); n++;
  if (Math.abs(p1.x - p2.x) > 1e-9 || Math.abs(p1.z - p2.z) > 1e-9) diff++;
}
ok(diff === 0, `client/server collision results identical over ${n} samples`);
// movement test: walk straight at every house from 15 m away, the player must never get inside
let breached = 0;
for (const h of hs) for (const dir of [0, 1.1, 2.2, 3.3, 4.4, 5.5]) {
  const dx = Math.cos(dir), dz = Math.sin(dir); let p = { x: h.x - dx * 15, z: h.z - dz * 15 };
  for (let i = 0; i < 400; i++) { p.x += dx * 0.12; p.z += dz * 0.12; client(p, h, 0.45);
    const ddx = p.x - h.x, ddz = p.z - h.z, c = Math.cos(h.ang), s = Math.sin(h.ang), l1 = ddx * c - ddz * s, l2 = ddx * s + ddz * c;
    if (Math.abs(l1) < h.w / 2 && Math.abs(l2) < h.d / 2) { breached++; break; } }
}
ok(breached === 0, "walking into any house from 6 directions never enters the walls");
console.log(fails ? "FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);
