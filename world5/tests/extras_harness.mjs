// Headless check of world_extras.js with a tiny THREE stub: loads the real GLBs + roads, builds the scene
// objects and validates geometry (no NaN, indices in range, upward-facing road triangles, colliders).
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm";
const root = path.resolve(process.argv[2] || ".");
class V3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z} }
class Q { setFromAxisAngle(a,t){this.t=t;return this} }
class M4 { compose(p,q,s){this.p=p;this.q=q;this.s=s;return this} }
class Attr { constructor(a,n){this.array=a;this.itemSize=n;this.count=a.length/n} }
class Geo { constructor(){this.attributes={};this.index=null} setAttribute(k,a){this.attributes[k]=a} setIndex(a){this.index=a} computeBoundingSphere(){} translate(){return this} }
class Obj { constructor(){this.children=[]} add(...c){this.children.push(...c)} }
class Group extends Obj {}
class Mesh extends Obj { constructor(g,m){super();this.geometry=g;this.material=m} }
class IMesh extends Mesh { constructor(g,m,n){super(g,m);this.count=n;this.mats=[];this.instanceMatrix={}} setMatrixAt(i,m){this.mats[i]=m} }
class Mat { constructor(o={}){Object.assign(this,o)} }
class Col { constructor(r,g,b){this.r=r;this.g=g;this.b=b} }
class Tex { constructor(i){this.image=i} }
const THREE = { Group, Mesh, InstancedMesh: IMesh, BufferGeometry: Geo, BufferAttribute: Attr, MeshLambertMaterial: Mat, Color: Col, Texture: Tex,
  Quaternion: Q, Vector3: V3, Matrix4: M4, BoxGeometry: Geo, RepeatWrapping: 1000 };
globalThis.Image = class { async decode(){ if(!this.src) throw new Error("no src") } };
const URLc = URL; URLc.createObjectURL = () => "blob:stub";
globalThis.fetch = async (u) => { const f = path.join(root, u.replace(/^\//,"")); if(!fs.existsSync(f)) return {ok:false,status:404};
  const b = fs.readFileSync(f); return { ok:true, status:200, arrayBuffer: async()=>b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength), json: async()=>JSON.parse(b.toString()) } };
globalThis.window = globalThis;
vm.runInThisContext(fs.readFileSync(path.join(root,"world_extras.js"),"utf8"));
const X = window.PG_Extras;
const H = new Uint16Array(fs.readFileSync(path.join(root,"world_height_1025.r16")).buffer.slice(0));
const hf = (x,z)=>{const u=Math.min(1023.99,Math.max(0,(x+2048)/4)),v=Math.min(1023.99,Math.max(0,(z+2048)/4));return H[Math.floor(v)*1025+Math.floor(u)]/65535*640};
let fails = 0; const ok=(c,m)=>{ if(!c){console.log("FAIL:",m);fails++} else console.log("ok  :",m) };
const st = await X.load(THREE);
ok(st.houses && st.roads, "load(): houses+roads available "+JSON.stringify(st));
const scene = new Group();
const placed = X.addToScene(THREE, scene, hf);
ok(placed, "addToScene placed GLB houses");
const houses = scene.children.find(c=>c.name==="village-houses"), roads = scene.children.find(c=>c.name==="roads");
ok(!!houses && !!roads, "scene has houses + roads groups");
let tris=0, draw=0;
for (const im of houses.children) { draw++; const g=im.geometry; if(!g.attributes.position) continue; const pos=g.attributes.position.array, idx=g.index.array;
  let bad=false; for(const v of pos) if(!Number.isFinite(v)) bad=true; for(const i of idx) if(i>=pos.length/3) bad=true;
  if(bad) ok(false,"bad geometry in house part"); tris += idx.length/3*im.count; }
console.log("     house draw calls:",draw,"triangles per frame (all instances):",Math.round(tris));
ok(draw<=40,"house draw calls <= 40");
let rt=0,rd=0,down=0,nan=0;
for (const m of roads.children){ rd++; const p=m.geometry.attributes.position.array, ix=m.geometry.index.array; rt+=ix.length/3;
  for(const v of p) if(!Number.isFinite(v)) nan++;
  for(let i=0;i<ix.length;i+=3){const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3;
    const ux=p[b]-p[a],uz=p[b+2]-p[a+2],vx=p[c]-p[a],vz=p[c+2]-p[a+2]; if((uz*vx-ux*vz)<-1e-9) down++; } }
ok(nan===0,"road vertices finite"); ok(down===0,"all road triangles face up (down="+down+")");
console.log("     road meshes:",rd,"triangles:",rt);
// colliders
const h0 = X.houses[0]; const p={x:h0.x,z:h0.z}; X.hpush(p,h0,0.45);
const c=Math.cos(h0.ang),s=Math.sin(h0.ang),lx=(p.x-h0.x)*c-(p.z-h0.z)*s,lz=(p.x-h0.x)*s+(p.z-h0.z)*c;
ok(Math.abs(Math.abs(lx)-(h0.w/2+0.45))<1e-6||Math.abs(Math.abs(lz)-(h0.d/2+0.45))<1e-6,"hpush ejects a player standing in the centre to the box edge");
let inside=0; for(const h of X.houses){ for(let k=0;k<4000;k++){ const a={x:h.x+(Math.random()-.5)*(h.w+6),z:h.z+(Math.random()-.5)*(h.d+6)}; X.hpush(a,h,0.45);
  const dx=a.x-h.x,dz=a.z-h.z,c2=Math.cos(h.ang),s2=Math.sin(h.ang),l1=dx*c2-dz*s2,l2=dx*s2+dz*c2; if(Math.abs(l1)<h.w/2-1e-6&&Math.abs(l2)<h.d/2-1e-6) inside++; } }
ok(inside===0,"no random point ends inside any house after hpush ("+inside+")");
console.log(fails?("FAILED "+fails):"ALL OK"); process.exit(fails?1:0);
