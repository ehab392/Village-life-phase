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
const H = new Uint16Array(fs.readFileSync(path.join(root,"world_height_2049.r16")).buffer.slice(0));
const hf = (x,z)=>{const u=Math.min(2047.99,Math.max(0,(x+4096)/4)),v=Math.min(2047.99,Math.max(0,(z+4096)/4));return H[Math.floor(v)*2049+Math.floor(u)]/65535*640};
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
console.log("     house instanced meshes (3 models x LOD0-2 x materials):",draw);
const visCalls=(px,pz)=>{ X.update(px,pz,0.016); let n=0,t=0; for(const im of houses.children){ if(im.visible===false||!im.count) continue; n++; if(im.geometry&&im.geometry.index) t+=im.geometry.index.array.length/3*im.count; } return [n,Math.round(t)]; };
const hh0=X.houses[0]; const nearHouse=visCalls(hh0.x+3,hh0.z+3), plaza=visCalls(118,-70), edge=visCalls(118+300,-66);
console.log("     visible house draw calls / triangles  next to a house:",nearHouse.join(" / "),"| at the plaza:",plaza.join(" / "),"| at the village edge:",edge.join(" / "));
ok(Math.max(nearHouse[0],plaza[0],edge[0])<=60,"visible house draw calls <= 60 at the checked positions");
ok(Math.max(nearHouse[1],plaza[1],edge[1])<=400000,"house triangles per frame <= 400k at the checked positions");
for(const d of houses.children.filter(c=>c.name===undefined&&!c.geometry)) {}
X.update(hh0.x+1,hh0.z+1,0.016); const doors=houses.children.filter(c=>!c.geometry&&c.children&&c.children.length).length;
ok(doors>0,"LOD0 houses get separate door meshes ("+doors+")");
let rt=0,rd=0,down=0,nan=0; const seen=new WeakSet(); let maxLive=0;
const check=(m)=>{ if(seen.has(m)) return; seen.add(m); rd++; const p=m.geometry.attributes.position.array, ix=m.geometry.index.array; rt+=ix.length/3;
  for(const v of p) if(!Number.isFinite(v)) nan++;
  for(let i=0;i<ix.length;i+=3){const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3;
    const ux=p[b]-p[a],uz=p[b+2]-p[a+2],vx=p[c]-p[a],vz=p[c+2]-p[a+2]; if((uz*vx-ux*vz)<-1e-9){ down++; if(down<=6) console.log('     down-facing triangle near x,z =',((p[a]+p[b]+p[c])/3).toFixed(1),((p[a+2]+p[b+2]+p[c+2])/3).toFixed(1)); } } };
// roads are built per cell on demand: sweep the whole world so every cell gets built once
for(let gx=-3800; gx<=3800; gx+=600) for(let gz=-3800; gz<=3800; gz+=600){ for(let k=0;k<60;k++){ const b0=X.roadStats.built; X.update(gx,gz,0.016); if(X.roadStats.built===b0) break; } maxLive=Math.max(maxLive,roads.children.length); for(const m of roads.children) check(m); }
const rs=X.roadStats; X.update(3800,3800,0.016);
ok(rs.built>=rs.total,"every road cell was built when the player came near it ("+rs.built+"/"+rs.total+")");
ok(roads.children.length<rs.total*0.35,"far road cells are disposed ("+roads.children.length+" live of "+rs.total+" at the world corner; peak "+maxLive+")");
ok(nan===0,"road vertices finite"); ok(down===0,"all road triangles face up (down="+down+")");
console.log("     road meshes:",rd,"triangles:",rt);
// colliders (fine colliders from houses/house_models.json)
const models=JSON.parse(fs.readFileSync(path.join(root,"houses/house_models.json"),"utf8")).models;
let inside=0, runs=0;
for(const h of X.houses){ const M=models[h.t]; for(let k=0;k<3000;k++){ const a={x:h.x+(Math.random()-.5)*(h.w+8),z:h.z+(Math.random()-.5)*(h.d+8)}; X.hpush(a,h,0.45); runs++;
  const ex=a.x-h.ox,ez=a.z-h.oz,lx=ex*h.c-ez*h.s,lz=ex*h.s+ez*h.c;
  if(M.blockers.some(b=>lx>b[0]+0.02&&lx<b[2]-0.02&&lz>b[1]+0.02&&lz<b[3]-0.02)) inside++; } }
ok(inside===0,"no random point ends inside any wall/post/rail collider after hpush ("+inside+" of "+runs+")");
// the interior must be reachable: a player 7 m in front of each front door walks in
let entered=0; for(const h of X.houses){ const d=models[h.t].doors[0]; const w=(lx,lz)=>({x:h.ox+lx*h.c+lz*h.s,z:h.oz-lx*h.s+lz*h.c});
  const p=w(d.c[0],d.c[1]+7), t=w(d.c[0],d.c[1]-1.2), L=Math.hypot(t.x-p.x,t.z-p.z), ux=(t.x-p.x)/L, uz=(t.z-p.z)/L; for(let i=0;i<Math.ceil(L/0.15);i++){p.x+=ux*0.15;p.z+=uz*0.15;X.hpush(p,h,0.45);}
  const lz=(p.x-h.ox)*h.s+(p.z-h.oz)*h.c; if(lz<d.c[1]-0.4) entered++; }
ok(entered===X.houses.length,"every house can be entered through its front door ("+entered+"/"+X.houses.length+")");
console.log(fails?("FAILED "+fails):"ALL OK"); process.exit(fails?1:0);
