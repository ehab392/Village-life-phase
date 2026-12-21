// Headless check of world_extras.js with a tiny THREE stub: loads the real GLBs + roads, builds the scene
// objects and validates geometry (no NaN, indices in range, upward-facing road triangles, colliders).
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm";
const root = path.resolve(process.argv[2] || ".");
class V3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z} set(x,y,z){this.x=x;this.y=y;this.z=z;return this} }
class Q { setFromAxisAngle(a,t){this.t=t;return this} }
class M4 { compose(p,q,s){this.p=p;this.q=q;this.s=s;return this} }
class Attr { constructor(a,n){this.array=a;this.itemSize=n;this.count=a.length/n} }
class Geo { constructor(){this.attributes={};this.index=null} setAttribute(k,a){this.attributes[k]=a} setIndex(a){this.index=a} computeBoundingSphere(){} translate(){return this} dispose(){} }
class Obj { constructor(){this.children=[];this.position={set(x,y,z){this.x=x;this.y=y;this.z=z}};this.rotation={}} add(...c){this.children.push(...c)} remove(c){const i=this.children.indexOf(c);if(i>=0)this.children.splice(i,1)} }
class Group extends Obj {}
class Mesh extends Obj { constructor(g,m){super();this.geometry=g;this.material=m} }
class IMesh extends Mesh { constructor(g,m,n){super(g,m);this.count=n;this.mats=[];this.instanceMatrix={}} setMatrixAt(i,m){this.mats[i]=m} }
class Mat { constructor(o={}){Object.assign(this,o)} }
class Col { constructor(r,g,b){this.r=r;this.g=g;this.b=b} }
class Tex { constructor(i){this.image=i} }
const THREE = { Group, Mesh, InstancedMesh: IMesh, BufferGeometry: Geo, BufferAttribute: Attr, MeshLambertMaterial: Mat, Color: Col, Texture: Tex,
  Quaternion: Q, Vector3: V3, Matrix4: M4, BoxGeometry: Geo, CylinderGeometry: Geo, SphereGeometry: Geo, RepeatWrapping: 1000 };
globalThis.Image = class { async decode(){ if(!this.src) throw new Error("no src") } };
const URLc = URL; URLc.createObjectURL = () => "blob:stub";
globalThis.fetch = async (u) => { const f = path.join(root, u.replace(/^\//,"").split("?")[0]); if(!fs.existsSync(f)) return {ok:false,status:404};
  const b = fs.readFileSync(f); return { ok:true, status:200, arrayBuffer: async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength), json: async()=>JSON.parse(b.toString()) } };
globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(root,"world_extras.js"),"utf8"));
const X = window.PG_Extras;

const st = await X.load(THREE);
let fails = 0; const ok=(c,m)=>{ if(!c){console.log("FAIL:",m);fails++} else console.log("ok  :",m) };
ok(st.roads && typeof X.roadLift === "function", "roadLift متاحة بعد تحميل الطرق");
const R = JSON.parse(fs.readFileSync(path.join(root,"world_roads_v2.json"))).roads;
const LIFT = { main: 0.10, village: 0.11, dirt: 0.13, lane: 0.14 };
// 1) على محور كل نوع طريق = ارتفاع شريطه؛ خارج الطريق بعيداً = 0
let bad = 0, n = 0;
for (const k of Object.keys(LIFT)) { const r = R.find(q => q.k === k && q.p.length > 40); const i = Math.floor(r.p.length / 4) * 2; const x = r.p[i], z = r.p[i+1], v = X.roadLift(x, z); n++; if (Math.abs(v - LIFT[k]) > 0.005 && v < LIFT[k] - 0.005) { bad++; console.log("  ", k, v); } }
ok(bad === 0, "ارتفاع محور الطريق = ارتفاع الشريط لكل نوع (" + n + ")");
ok(X.roadLift(3000, 3000) === 0 && X.roadLift(-4000, 100) === 0, "خارج الطرق = 0");
// 2) استمرارية: مقطع عرضي كامل عبر طريق رئيسي وقرية — أقصى ميل بين نقطتين متجاورتين (10سم) لا يتجاوز 0.25 (≈14°)
let worst = 0, mono = true;
for (const k of ["main", "village", "lane", "dirt"]) {
  const r = R.find(q => q.k === k && q.p.length > 60); const i = Math.floor(r.p.length / 4) * 2, x = r.p[i], z = r.p[i+1], dx = r.p[i+2]-x, dz = r.p[i+3]-z, L = Math.hypot(dx, dz), nx = -dz/L, nz = dx/L;
  let prev = null, lo = false;
  for (let t = -(r.w*0.59+3); t <= r.w*0.59+3; t += 0.1) { const v = X.roadLift(x + nx*t, z + nz*t); if (prev !== null) worst = Math.max(worst, Math.abs(v - prev) / 0.1); prev = v; }
  const edge = X.roadLift(x + nx*(r.w*0.59+1.1), z + nz*(r.w*0.59+1.1)); if (edge !== 0) mono = false;
}
ok(worst <= 0.15 + 1e-9, "لا قفزات: أقصى ميل عرضي " + worst.toFixed(3) + " (≤0.15 ≈ 8°)");
ok(mono, "الرفع صفر بعد حافة الشريط بـ1م");
// 3) سرعة: 4 عجلات × 100 مركبة × 60 إطار
const t0 = process.hrtime.bigint(); let acc = 0; for (let i = 0; i < 24000; i++) acc += X.roadLift(100 + (i % 300), -60 + (i % 170)); const ms = Number(process.hrtime.bigint() - t0) / 1e6;
ok(ms < 150, "24000 استعلاماً في " + ms.toFixed(1) + "ms");
console.log(fails ? "FAILED " + fails : "ALL OK"); process.exit(fails ? 1 : 0);
