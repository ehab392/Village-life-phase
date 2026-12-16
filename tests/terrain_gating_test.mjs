// The real terrain chunk class (from index.html): chunks of the two finest levels wait for their height tiles,
// far chunks (coarse data) build immediately, deferred chunks are retried without spinning, preload() finishes.
import fs from "node:fs"; import vm from "node:vm";
let fails = 0; const ok = (c, m) => { console.log(c ? "ok  :" : "FAIL:", m); if (!c) fails++ };
const S = fs.readFileSync("index.html", "utf8");
const a = S.indexOf("var So=[16,8,4,2]"), b = S.indexOf("};var Z=ee(q(),1)", a);
const src = S.slice(a, b + 2).replace(/^var /, "var ");
class Geo { constructor() { this.attributes = {} } setAttribute(k, v) { this.attributes[k] = v } setIndex() {} computeBoundingBox() {} computeBoundingSphere() {} dispose() { disposed++ } }
let disposed = 0;
class Obj { constructor() { this.children = []; this.position = { set() {} } } add(c) { this.children.push(c) } remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1) } }
const X = { Group: Obj, MeshLambertMaterial: class {}, BufferGeometry: Geo, BufferAttribute: class { constructor(a) { this.array = a } }, Mesh: class { constructor(g) { this.geometry = g; this.position = { set() {} } } } };
let tilesReady = false, readyCalls = 0;
const sb = { X, Math, Map, Set, Float32Array, Uint16Array, Promise, setTimeout, performance, Error, console, d: (o, k, v) => { o[k] = v }, rt: (v) => Math.floor(v / 64), ye: () => 0.5, _: () => 10,
  window: { PG_HT: { ready: (x0, z0, x1, z1) => { readyCalls++; return tilesReady } } } };
vm.createContext(sb); vm.runInContext(src + ";this.Ce=Ce;this.setAlbedo=_t;", sb);
sb.setAlbedo({ width: 4, data: new Uint8Array(4 * 4 * 4) });
const T = new sb.Ce(new Obj());
T.plan(0, 0, 9);                                   // 19x19 chunks around the origin, radius 9 (LOD0..2)
const total = T.queue.length; let near = T.queue.filter((q) => q.lod <= 1).length, far = total - near;
for (let i = 0; i < 40; i++) T.process(12);
const built = [...T.chunks.values()].filter((c) => c.mesh);
ok(built.length === far && built.every((c) => c.lod >= 2), `without tiles only the ${far} far chunks (coarse data) are built; the ${near} fine/medium chunks wait`);
ok(T.queue.length === near, `deferred chunks are back in the queue for the next frame (${T.queue.length})`);
const rc0 = readyCalls; T.process(12); ok(readyCalls - rc0 <= near, "one process() pass asks each waiting chunk once — no busy loop");
tilesReady = true; for (let i = 0; i < 40; i++) T.process(12);
ok([...T.chunks.values()].filter((c) => c.mesh).length === total && T.queue.length === 0, `after the tiles arrive all ${total} chunks are built`);
const lods = [0, 0, 0, 0]; for (const c of T.chunks.values()) lods[c.lod]++; ok(lods[0] > 0 && lods[1] > 0 && lods[2] > 0, `chunk LOD levels in use: ${lods.join("/")}`);
// preload resolves even when tiles arrive late
const T2 = new sb.Ce(new Obj()); tilesReady = false; setTimeout(() => { tilesReady = true }, 120);
let prog = 0; await T2.preload(0, 0, 7, (p) => { prog = p }); ok(prog === 1 && T2.chunks.size === 15 * 15, `preload() waits for the tiles and then completes (${T2.chunks.size} chunks)`);
console.log(fails ? "FAILED" : "ALL OK"); process.exit(fails ? 1 : 0);
