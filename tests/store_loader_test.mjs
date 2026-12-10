// اختبار قارئ GLB في store_client.js بدون متصفح: نموذج THREE مبسّط يسجّل ما يُبنى، ويُجرَّب على كل ملفات المتجر والحيوانات.
import { readFileSync, readdirSync } from "node:fs";
import assert from "node:assert/strict";
const root = new URL("..", import.meta.url).pathname;
class V { constructor() { this.x = 0; this.y = 0; this.z = 0; } fromArray(a) { [this.x, this.y, this.z] = a; return this; } setScalar(s) { this.x = this.y = this.z = s; } set(x, y, z) { this.x = x; this.y = y; this.z = z; } }
class Q { constructor() { this.x = 0; this.y = 0; this.z = 0; this.w = 1; } fromArray(a) { [this.x, this.y, this.z, this.w] = a; return this; } }
class M4 { constructor() { this.e = new Array(16).fill(0); } fromArray(a, o = 0) { for (let i = 0; i < 16; i++) this.e[i] = a[o + i]; return this; } decompose() {} }
class Obj { constructor() { this.children = []; this.position = new V(); this.quaternion = new Q(); this.scale = new V(); this.scale.x = this.scale.y = this.scale.z = 1; this.rotation = new V(); this.matrix = new M4(); this.matrixWorld = new M4(); this.uuid = "u" + Math.random(); this.name = ""; this.userData = {}; }
  add(...c) { for (const x of c) { x.parent = this; this.children.push(x); } return this; } remove(c) { this.children = this.children.filter((x) => x !== c); }
  updateMatrixWorld() {} traverse(f) { f(this); this.children.forEach((c) => c.traverse(f)); } }
class Group extends Obj {} class Bone extends Obj { isBone = true; }
class Mesh extends Obj { constructor(g, m) { super(); this.geometry = g; this.material = m; this.isMesh = true; } }
class SkinnedMesh extends Mesh { bind(sk) { this.skeleton = sk; } }
class Skeleton { constructor(b, i) { this.bones = b; this.boneInverses = i; } }
class BA { constructor(a, n) { this.array = a; this.itemSize = n; this.count = a.length / n; } }
class BG { constructor() { this.attributes = {}; this.index = null; } setAttribute(k, v) { this.attributes[k] = v; } setIndex(v) { this.index = v; } computeVertexNormals() {} }
class Color { constructor(r, g, b) { this.r = r; this.g = g; this.b = b; } }
class Mat { constructor(o) { Object.assign(this, o); } }
class Track { constructor(n, t, v) { this.name = n; this.times = t; this.values = v; } }
const T = { Group, Bone, Mesh, SkinnedMesh, Skeleton, BufferAttribute: BA, BufferGeometry: BG, Color, MeshLambertMaterial: Mat, MeshBasicMaterial: Mat, Texture: class { }, Matrix4: M4, QuaternionKeyframeTrack: Track, VectorKeyframeTrack: Track,
  AnimationClip: class { constructor(n, d, t) { this.name = n; this.tracks = t; this.duration = Math.max(0, ...t.map((x) => x.times[x.times.length - 1] || 0)); } }, RepeatWrapping: 1000, DoubleSide: 2, FrontSide: 0, InterpolateLinear: 2301, InterpolateDiscrete: 2300 };
globalThis.window = {};
(0, eval)(readFileSync(root + "store_layout.js", "utf8"));   // نفس ملف العميل الحقيقي المولَّد
window.addEventListener = () => {};
globalThis.document = { createElement: () => ({ getContext: () => ({}) }), head: { append() {} }, body: { append() {} } };
globalThis.requestAnimationFrame = () => {}; globalThis.createImageBitmap = async () => ({}); globalThis.Blob = class { };
globalThis.fetch = async (url) => { try { const b = readFileSync(root + url.split("?")[0]); return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) }; } catch { return { ok: false, status: 404 }; } };
await import("../store_client.js");
const inst = window.PG_Store._instantiate;
let pass = 0, fails = 0;
const files = ["GeneralStore_VillageLife_v3.glb", "store_props.glb", "Village_Store_Kiosk.glb", "Villager_Male_Shopkeeper.glb", ...readdirSync(root + "store_assets/animals").map((f) => "animals/" + f), ...readdirSync(root + "store_assets/farm").map((f) => "farm/" + f), ...readdirSync(root + "store_assets/tools").map((f) => "tools/" + f)];
for (const f of files) {
  try {
    const r = await inst("store_assets/" + f, T);
    let meshes = 0, tris = 0, skinned = 0, bones = 0; r.scene.traverse((o) => { if (o.isMesh) { meshes++; tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; if (o instanceof SkinnedMesh) { skinned++; assert.ok(o.skeleton.bones.length > 0 && o.skeleton.boneInverses.length === o.skeleton.bones.length); assert.ok(o.geometry.attributes.skinIndex && o.geometry.attributes.skinWeight); } } if (o.isBone) bones++; });
    assert.ok(meshes > 0, "no meshes"); assert.ok(Number.isFinite(tris) && tris > 0);
    if (f.startsWith("animals/") && f !== "animals/egg.glb") { assert.ok(skinned > 0, "animal not skinned"); const idle = r.clips.find((c) => /^idle/i.test(c.name)); assert.ok(idle && idle.tracks.length >= 8, "no idle clip tracks"); }
    console.log(`  ✓ ${f}: ${meshes} meshes, ${Math.round(tris)} tris, ${skinned} skinned, ${bones} bones, ${r.clips.length} clips`); pass++;
  } catch (e) { console.log(`  ✗ ${f}: ${e.message}`); fails++; }
}
for (const [key, amb] of Object.entries(window.PG_Store._AMB)) {
  try { const r = await inst("store_assets/animals/" + key + ".glb", T); const names = r.clips.map((c) => c.name);
    const idle = amb.idle.filter((re) => names.some((n) => re.test(n))).length; assert.ok(idle >= 2, key + ": only " + idle + " idle variants"); assert.ok(names.some((n) => amb.walk.test(n)), key + ": no walk clip");
    console.log(`  ✓ سلوك ${key}: ${idle} حركات هادئة + مشي`); pass++; files.push(key); } catch (e) { console.log(`  ✗ سلوك ${key}: ${e.message}`); fails++; files.push(key); }
}
{ // اختيار المجسم والحجم حسب مرحلة النمو
  const V = window.PG_Store._visualOf, m = (type, frac) => V({ type, mat: 1000 }, frac * 1000), ok = (c, msg) => { if (c) pass++; else { fails++; console.log("  ✗ نمو:", msg); } files.push(msg);
    if (c) console.log("  ✓ نمو:", msg); };
  ok(m("cow", 0.02).file === "calf" && m("cow", 0.02).scale < 0.7, "بقرة مولودة = عجل صغير"); ok(m("bull", 0.6).file === "calf" && m("bull", 0.6).scale > 0.9, "ثور صغير نهاية الطفولة = عجل كبير");
  ok(m("cow", 0.8).file === "cow" && m("cow", 0.8).scale < 1 && m("cow", 0.8).scale > 0.72, "بلوغ = مجسم البقرة بحجم متوسط"); ok(m("cow", 1.2).file === "cow" && m("cow", 1.2).scale === 1, "بالغة بالحجم الكامل");
  ok(m("goat_doe", 0.2).file === "kid" && m("ewe", 0.2).file === "lamb", "جدي وحمل في الطفولة"); ok(m("ram", 1.5).scale === 1.1 && m("ram", 1.5).file === "ewe", "الكبش مجسم الخروف بحجم أكبر 10%");
  ok(m("chick", 0.05).file === "chick1" && m("chick", 0.5).file === "chick2" && m("chick", 0.9).file === "chick3", "الكتكوت يمر بمجسماته الثلاثة");
  ok(m("hen", 0.7).file === "chick3" && m("hen", 1.2).file === "hen" && m("rooster", 1.2).file === "rooster", "بعد البلوغ تصبح دجاجة أو ديكاً بالمجسم البالغ");
  ok(m("cow", 0.5).scale > m("cow", 0.1).scale, "الحجم يزداد مع العمر");
}
console.log(`${pass}/${files.length} loaded`); process.exit(fails ? 1 : 0);
