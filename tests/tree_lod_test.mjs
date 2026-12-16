// The real tree renderer class (extracted from index.html) driven with the real tree data and tree_lods.*:
// cells stream in/out by distance, near cells use LOD0, mid LOD1, far LOD2, LOD switches use hysteresis,
// tier changes (treeLod / density) rebuild, and the triangle count drops against an all-LOD0 baseline.
import fs from "node:fs"; import vm from "node:vm";
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
const S = fs.readFileSync("index.html", "utf8");
const a = S.indexOf("var re=128,dt=(s,e)=>s*1e5+e,Ne=class{"), b = S.indexOf(";var z=ee(q(),1)", a);
const src = S.slice(a, b + 1);
class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this } }
class Sphere { constructor(c, r) { this.center = c || new V3(); this.radius = r || 0 } }
class Obj3 { constructor() { this.position = new V3(); this.rotation = { set() {} }; this.scale = { setScalar() {} }; this.matrix = { clone() { return {} } } } updateMatrix() {} }
class Geo { constructor() { this.attributes = {}; this.index = null } setAttribute(k, v) { this.attributes[k] = v } setIndex(i) { this.index = i } }
class Attr { constructor(arr, n) { this.array = arr; this.itemSize = n; this.count = arr.length / n } }
class IM { constructor(g, m, n) { this.geometry = g; this.material = m; this.count = n; this.userData = {}; this.instanceMatrix = {} } setMatrixAt() {} dispose() { disposed++ } }
let disposed = 0;
const Z = { Frustum: class { setFromProjectionMatrix() {} intersectsSphere() { return true } }, Matrix4: class { multiplyMatrices() {} }, Object3D: Obj3, Sphere, Vector3: V3, InstancedMesh: IM, BufferGeometry: Geo, BufferAttribute: Attr };
const sc = { added: new Set(), add(m) { this.added.add(m) }, remove(m) { this.added.delete(m) } };
const trees = [1, 2, 3, 4, 5].map((k) => { const x = fs.readFileSync(`trees2_Tree_0${k}.bin`); return new Float32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.length)); });
const bin = fs.readFileSync("tree_lods.bin"), man = JSON.parse(fs.readFileSync("tree_lods.json", "utf8"));
globalThis.fetch = async (u) => u.endsWith(".json") ? { ok: true, json: async () => man } : { ok: true, arrayBuffer: async () => bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length) };
// LOD0 stand-in models with the real triangle counts (1064, 752, 1028, 452, 412) and two materials
const T0 = [1064, 752, 1028, 452, 412];
const mkModel = (t) => [0, 1].map((p) => { const g = new Geo(); g.index = { count: Math.round(T0[t] * (p ? 0.6 : 0.4)) * 3 }; return { geo: g, mat: { id: `m${t}${p}` }, name: p ? "leaves" : "bark" }; });
const nt = [{ radius: .45, height: 8, draw: 420 }, { radius: .6, height: 2.5, draw: 350 }, { radius: .4, height: 4, draw: 350 }, { radius: .12, height: 2, draw: 200 }, { radius: .35, height: 5, draw: 420 }];
const sb = { Math, Map, Set, Float32Array, Uint16Array, Promise, Array, Object, Error, console, fetch: globalThis.fetch, Z, nt, st: () => trees, d: (o, k, v) => { o[k] = v }, Dt: async (m) => m, window: {} };
vm.createContext(sb); vm.runInContext(src + ";this.Ne=Ne;", sb);
const R = new sb.Ne(sc); R.models = [0, 1, 2, 3, 4].map(mkModel);
// index like init() does, then load LODs
trees.forEach((t, o) => { const n = new Map(); for (let i = 0; i < t.length / 6; i++) { const k = Math.floor(t[i * 6] / 128) * 1e5 + Math.floor(t[i * 6 + 2] / 128); (n.get(k) || n.set(k, []).get(k)).push(i); } R.index.push(n); });
await R.loadLods();
ok(!!R.lodData && R.lodData.length === 5 && R.lodData[0][1].length === 2 && R.lodData[0][2].length === 2, "tree_lods.json/bin parsed into LOD1/LOD2 geometry for 5 tree types x 2 materials");
const g = R.lodData[2][2][1].geo; ok(g.attributes.position.count > 20 && g.index.count % 3 === 0 && Math.max(...g.index.array) < g.attributes.position.count, "LOD geometry is valid (indices in range)");
const cam = { projectionMatrix: {}, matrixWorldInverse: {} };
const tri = () => { let t = 0, byLod = [0, 0, 0]; for (const c of R.cells.values()) { for (const m of c.meshes) { const k = (m.geometry.index.count / 3) * m.count; t += k; byLod[c.lod] += m.count; } } return [t, byLod]; };
// forest position (dense woods) — pick the position with the most trees within 300 m
let best = [0, 0, 0]; for (let x = -3500; x <= 3500; x += 500) for (let z = -3500; z <= 3500; z += 500) { let n = 0; const t = trees[0]; for (let i = 0; i < t.length / 6; i += 3) if (Math.hypot(t[i * 6] - x, t[i * 6 + 2] - z) < 300) n++; if (n > best[0]) best = [n, x, z]; }
const [, px, pz] = best; console.log("     test position in dense forest:", px, pz);
R.warm(px, pz, cam);
let [triLod, byLod] = tri();
ok(R.cells.size > 10, `${R.cells.size} tree cells streamed in around the player`);
ok(byLod[0] > 0 && byLod[1] > 0 && byLod[2] > 0, `all three LODs in use at once (instances LOD0/1/2 = ${byLod.join("/")})`);
// baseline: same cells with LOD0 only
R.lodData = null; for (const k of [...R.cells.keys()]) R.drop(k); R.lastKey = ""; R.warm(px, pz, cam); const triBase = tri()[0];
R.loadLods && await R.loadLods(); for (const k of [...R.cells.keys()]) R.drop(k); R.lastKey = ""; R.warm(px, pz, cam);
const triL = tri()[0]; ok(triL < triBase * 0.8, `triangles per frame with LOD: ${Math.round(triL / 1000)}k vs ${Math.round(triBase / 1000)}k without (${Math.round(100 * (1 - triL / triBase))}% fewer)`);
// far cells must be dropped when the player moves away (streaming) and no duplicates are created
const keys0 = new Set(R.cells.keys()); R.update(px + 900, pz, cam, 1e6); R.update(px + 900, pz, cam, 1e6);
const keys1 = new Set(R.cells.keys()); let gone = 0; for (const k of keys0) if (!keys1.has(k)) gone++;
ok(gone > 0 && keys1.size === new Set([...R.cells.keys()]).size, `moving 900 m away unloads ${gone} cells`);
ok(sc.added.size === [...R.cells.values()].reduce((s, c) => s + c.meshes.length, 0), "scene contains exactly the meshes of the loaded cells (no leaks)");
// hysteresis: a cell at the LOD1 boundary does not flip back and forth
let flips = 0; const k0 = [...R.cells.entries()].find(([, c]) => c.lod === 1); 
for (let step = 0; step < 40 && k0; step++) { const c = R.cells.get(k0[0]); if (!c) break; const d0 = Math.hypot(Math.max(c.bb[0] - (px + 900 + step), 0), 0); const before = c.lod; R.lodPass(px + 900 + (step % 2 ? 6 : -6), pz); const c2 = R.cells.get(k0[0]); if (c2 && c2.lod !== before) flips++; }
ok(flips <= 2, `LOD switches use hysteresis (${flips} switches while jittering +-6 m)`);
// tier change: low tier (lodK .65) pushes LODs closer; density thin-out rebuilds
const before = tri()[1]; R.lodK = 0.65; for (let i = 0; i < 40; i++) R.lodPass(px + 900, pz); const after = tri()[1];
ok(after[2] >= before[2] && after[0] <= before[0], `earlier LOD on the low tier (LOD0 ${before[0]}->${after[0]}, LOD2 ${before[2]}->${after[2]} instances)`);
// informational: triangles in all loaded tree cells (before frustum culling) per tier, dense forest position
const tiers = [["low", .35, .6, .65], ["medium", .6, .8, .85], ["high", 1, 1, 1]];
for (const [name, dens, ds, lk] of tiers) { const out = []; for (const withLod of [false, true]) { R.density = dens; R.distScale = ds; R.lodK = lk; if (withLod) await R.loadLods(); else R.lodData = null;
  for (const k of [...R.cells.keys()]) R.drop(k); R.lastKey = ""; R.warm(px, pz, cam); out.push(Math.round(tri()[0] / 1000)); }
  console.log(`     tier ${name.padEnd(6)}: ${out[0]}k tris without LOD -> ${out[1]}k with LOD`); }
console.log(fails ? "FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);
