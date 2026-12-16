// World v2 (8192 x 8192): data files, client terrain/zone functions vs independent python values,
// server plot pads (only the build circle is levelled), gates, trees, roads.
import fs from "node:fs"; import vm from "node:vm";
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
const ab = (f) => { const b = fs.readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const FILES = { height: "world_height_2049.r16", coarse: "world_height_coarse_513.r16", zones: "world_zones_1024.bin" };
ok(fs.statSync(FILES.height).size === 2049 * 2049 * 2 && fs.statSync(FILES.coarse).size === 513 * 513 * 2 && fs.statSync(FILES.zones).size === 1024 * 1024, "heightmap 2049x2049 (8192 m), coarse 513x513 and zone map 1024x1024 sizes");
const old = new Uint16Array(ab("world_height_1025.r16")), nw = new Uint16Array(ab(FILES.height));
let same = true; for (let i = 0; i < 1025 && same; i += 7) for (let j = 0; j < 1025; j += 5) if (old[i * 1025 + j] !== nw[(i + 512) * 2049 + j + 512]) { same = false; break; }
ok(same, "original 4096 m terrain preserved bit-for-bit in the centre of the new map");
// ---- client functions extracted from index.html (coarse map + 256 m tiles, exactly what the game runs)
const S = fs.readFileSync("index.html", "utf8");
const seg = S.slice(S.indexOf("function wt(s){"), S.indexOf("function ke(){return window.PG_Extras"));
const trees = [1, 2, 3, 4, 5].map((k) => ab(`trees2_Tree_0${k}.bin`));
const sb = { Math, Uint16Array, Float32Array, Uint8Array, Map, Error, console, window: {}, Ti: new Map(), te: (v, a, b) => Math.min(b, Math.max(a, v)), vo: ["wild", "forest", "mountain", "village", "farmland", "lake", "river"], Se: 32, xt: (s, e) => (s + 200) * 1e3 + (e + 200), nt: [{ radius: .45 }, { radius: .6 }, { radius: .4 }, { radius: .12 }, { radius: .35 }] };
vm.createContext(sb); vm.runInContext(seg + ";this.wt=wt;this.To=To;this.Mt=Mt;this.T=()=>He;this.Ti=Ti;", sb);
sb.wt({ height: ab(FILES.coarse), zones: ab(FILES.zones), trees });
const E = JSON.parse(fs.readFileSync("tests/world_v2_expect.json", "utf8")); const names = ["wild", "forest", "mountain", "village", "farmland", "lake", "river"];
let zb = 0, coarseMax = 0, coarseSum = 0; E.pts.forEach(([x, z], k) => { if (sb.Mt(x, z) !== (E.z[k] < 0 ? "sea" : names[E.z[k]])) zb++; const d = Math.abs(sb.To(x, z) - E.h[k]); coarseMax = Math.max(coarseMax, d); coarseSum += d; });
ok(zb === 0, `zone lookup matches python on ${E.pts.length} points (0 mismatches expected, got ${zb})`);
console.log(`     coarse-only height error vs full map: mean ${(coarseSum / E.pts.length).toFixed(2)} m, max ${coarseMax.toFixed(1)} m`);
// load every tile that contains a test point, exactly like the streaming module does
const full = new Uint16Array(ab(FILES.height)); const need = new Set(E.pts.map(([x, z]) => Math.max(0, Math.min(31, Math.floor((z + 4096) / 256))) * 32 + Math.max(0, Math.min(31, Math.floor((x + 4096) / 256)))));
for (const k of need) { const tx = k % 32, tz = (k / 32) | 0, t = new Float32Array(65 * 65); for (let r = 0; r < 65; r++) for (let c = 0; c < 65; c++) t[r * 65 + c] = full[(tz * 64 + r) * 2049 + tx * 64 + c] * 640 / 65535; sb.Ti.set(k, t); }
let me = 0; E.pts.forEach(([x, z], k) => { me = Math.max(me, Math.abs(sb.To(x, z) - E.h[k])); });
ok(me < 1e-3, `with the 256 m tiles loaded the client height function matches the full 8192 m map on ${E.pts.length} points (max err ${me.toExponential(1)} m)`);
// far terrain chunks (16 m / 32 m vertex spacing, chunk origins multiple of 64 m) land on coarse nodes: identical without tiles
let farMax = 0; sb.Ti.clear(); for (let k = 0; k < 4000; k++) { const x = -4096 + 16 * Math.floor(Math.random() * 512), z = -4096 + 16 * Math.floor(Math.random() * 512); const i = Math.round((z + 4096) / 4), j = Math.round((x + 4096) / 4); farMax = Math.max(farMax, Math.abs(sb.To(x, z) - full[i * 2049 + j] * 640 / 65535)); }
ok(farMax < 1e-3, `far chunks (16 m / 32 m spacing) get exactly the full-resolution heights from the coarse map (max diff ${farMax.toExponential(1)} m)`);
const nt = sb.T().reduce((a, t) => a + t.length / 6, 0); ok(nt > 70000, `${nt} trees loaded by the client (was ~10,000)`);
// ---- server plot pad logic
const srv = fs.readFileSync("server.mjs", "utf8");
const A0 = srv.indexOf("var WORLD_HALF"), A1 = srv.indexOf("var VILLAGE_HOUSES"), C0 = srv.indexOf("var MAX_PLOTS_PER_PLAYER"), C1 = srv.indexOf("function PG_size");
const vh = srv.match(/var VH_FEET[\s\S]*?\nfunction VH_height[\s\S]*?\n}\n/)[0];
const code = srv.slice(A0, A1) + "\nvar houses=[];var POST_SPACING=3.5,FENCE_THICK=.25,fenceCache=new Map(),boxCache=new Map();function storePadHeight(x,z,h){return h}\n" + vh + "\n" + srv.slice(C0, C1) +
  ";this.api={setWorldData,heightAt,baseHeightAt,setPlots,plotList,PG_prep,PG_height,setHeightModifier,half:()=>WORLD_HALF};";
const ss = { Math, Uint16Array, Float32Array, Uint8Array, Float64Array, Map, Set, Error, console, Number, Object, Array }; vm.createContext(ss); vm.runInContext(code, ss);
const A = ss.api; A.setWorldData({ height: ab(FILES.height), zones: ab(FILES.zones), trees });
const plots = JSON.parse(fs.readFileSync("world_plots_v2.json", "utf8")); A.setPlots(plots); A.setHeightModifier((x, z, h) => A.PG_height(A.plotList(), x, z, h));
ok(A.half() === 4096 && plots.length >= 80, `server world half-size ${A.half()} m, ${plots.length} plots`);
let bc = 0, bo = 0, bn = 0, bg = 0, nat = 0, area = [1e9, 0];
for (const p of plots) {
  const pd = p.pad, g = A.PG_prep(p); area[0] = Math.min(area[0], p.area); area[1] = Math.max(area[1], p.area);
  if (Math.abs(A.heightAt(pd.x, pd.z) - p.padH) > 0.01) bc++;
  for (let k = 0; k < 16; k++) { const t = k / 16 * Math.PI * 2, o = pd.r + pd.m + .5; if (Math.abs(A.heightAt(pd.x + Math.cos(t) * o, pd.z + Math.sin(t) * o) - A.baseHeightAt(pd.x + Math.cos(t) * o, pd.z + Math.sin(t) * o)) > 1e-6) bo++; }
  for (const [x, z] of p.poly) if (Math.hypot(x - pd.x, z - pd.z) > pd.r + pd.m + 1) { nat++; if (Math.abs(A.heightAt(x, z) - A.baseHeightAt(x, z)) > 1e-6) bn++; }
  if (Math.hypot(g.gate.x - p.gateXZ[0], g.gate.z - p.gateXZ[1]) > .6) bg++;
}
ok(bc === 0 && bo === 0, "build pad levelled to padH, ground just outside the pad untouched");
ok(bn === 0, `natural terrain preserved elsewhere inside the plots (${nat} polygon vertices checked)`);
ok(bg === 0, "every plot gate sits on its access road");
ok(area[0] >= 24000 && area[1] >= 160000 - 1, `plot sizes ${area[0]}..${area[1]} m2 (small/medium/large/xl)`);
// ---- roads / trees consistency
const R = JSON.parse(fs.readFileSync("world_roads_v2.json", "utf8")).roads;
ok(R.length > 200 && R.some((r) => r.closed && r.k === "main"), `${R.length} road polylines incl. the closed outer ring`);
const ids = new Set(plots.map((p) => p.id)); const reach = new Set(R.filter((r) => ids.has(r.to)).map((r) => r.to));
ok(reach.size === plots.length, "every plot has its own access road");
console.log(fails ? "FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);
