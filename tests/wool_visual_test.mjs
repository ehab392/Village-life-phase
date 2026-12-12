// المرحلة 7: صوف الخروف على مجسمك الحقيقي (ewe.glb): هدف WoolShrink يُحمَّل ويتقلص به الصوف فعلاً (هندسة حقيقية لا محاكاة).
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

const PG = window.PG_Store, inst = PG._instantiate;
let pass = 0, fails = 0; const t = (n, f) => Promise.resolve().then(f).then(() => { console.log("  ✓", n); pass++; }).catch((e) => { console.log("  ✗", n, "\n    ", e.message); fails++; });
const bbox = (a) => { const mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9]; for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { mn[k] = Math.min(mn[k], a[i + k]); mx[k] = Math.max(mx[k], a[i + k]); } return { mn, mx, w: mx[0] - mn[0], h: mx[1] - mn[1], l: mx[2] - mn[2] }; };
const find = (scene, name) => { let f = null; scene.traverse((o) => { if (o.isMesh && o.name === name) f = o; }); return f; };
const ewe = await inst("store_assets/animals/ewe.glb", T), lamb = await inst("store_assets/animals/lamb.glb", T), cow = await inst("store_assets/animals/cow.glb", T);
await t("ewe.glb: شبكة Wool_Full تحمل هدف التشكيل WoolShrink وشبكة Body_Sheared موجودة", () => {
  const wool = find(ewe.scene, "Wool_Full"), body = find(ewe.scene, "Body_Sheared");
  assert.ok(wool && wool.userData.morph, "لا هدف تشكيل"); assert.equal(wool.userData.morph.delta.length, wool.userData.morph.base.length); assert.ok(body && !body.userData.morph);
  assert.equal(wool.userData.morph.w, 0); assert.ok(wool.userData.morph.base.length / 3 > 5000);
});
await t("الحيوانات الأخرى لا تتأثر (لا هدف تشكيل في البقرة)", () => { let n = 0; cow.scene.traverse((o) => { if (o.userData && o.userData.morph) n++; }); assert.equal(n, 0); });
await t("setShrink(1) يُنقص حجم معطف الصوف فعلاً نحو الجسم المقصوص، و setShrink(0) يعيده كما كان تماماً", () => {
  const wool = find(ewe.scene, "Wool_Full"), body = find(ewe.scene, "Body_Sheared"), a = wool.geometry.attributes.position.array, b0 = bbox(a), bb = bbox(body.geometry.attributes.position.array);
  assert.ok(b0.w > bb.w + 0.07, `المعطف الكامل أعرض من الجسم المقصوص: ${b0.w.toFixed(3)} / ${bb.w.toFixed(3)}`);
  assert.equal(PG.setShrink(wool, 1), true); const b1 = bbox(a); assert.equal(wool.geometry.attributes.position.needsUpdate, true);
  assert.ok(b1.w < b0.w - 0.07 && b1.h < b0.h - 0.05 && b1.l < b0.l - 0.05, `تقلّص: ${b0.w.toFixed(3)}→${b1.w.toFixed(3)} عرضاً، ${b0.l.toFixed(3)}→${b1.l.toFixed(3)} طولاً`);
  assert.ok(b1.w - bb.w < 0.03, `بعد القص المعطف قريب جداً من الجسم (فرق ${(b1.w - bb.w).toFixed(3)} م)`);
  PG.setShrink(wool, 0.5); const bm = bbox(a); assert.ok(bm.w < b0.w && bm.w > b1.w, "المنتصف بين الحالتين");
  assert.equal(PG.setShrink(wool, 0.5), false, "نفس القيمة لا تعيد الحساب");
  PG.setShrink(wool, 0); const b2 = bbox(a); assert.ok(Math.abs(b2.w - b0.w) < 1e-6 && Math.abs(b2.l - b0.l) < 1e-6, "رجوع الصوف الكامل");
  PG.setShrink(wool, 9); assert.ok(Math.abs(bbox(a).w - b1.w) < 1e-6, "قيمة خارج المدى تُقصّ إلى 1"); PG.setShrink(wool, -3); assert.ok(Math.abs(bbox(a).w - b0.w) < 1e-6);
});
await t("نسختان من الخروف مستقلتان: قص إحداهما لا يغيّر الأخرى", () => {
  const e2 = ewe.scene; return inst("store_assets/animals/ewe.glb", T).then((o2) => { const w1 = find(e2, "Wool_Full"), w2 = find(o2.scene, "Wool_Full"); const before = bbox(w2.geometry.attributes.position.array).w; PG.setShrink(w1, 1); assert.equal(bbox(w2.geometry.attributes.position.array).w, before); PG.setShrink(w1, 0); });
});
await t("الحمل (lamb) يُحمَّل بصوفه الكامل ولا ينهار", () => { const w = find(lamb.scene, "Wool_Full"); assert.ok(w); });
await t("حركة Shear_Reaction موجودة في ewe وفي lamb (الأولى تُشغَّل عند القص)", () => { assert.ok(ewe.clips.some((c) => /^shear_reaction/i.test(c.name)) && lamb.clips.some((c) => /^shear/i.test(c.name))); });
await t("مناطق Wool_Zone مخفية افتراضياً (لا تظهر فوق المعطف)", () => { let vis = 0, n = 0; ewe.scene.traverse((o) => { if (/^Wool_Zone/.test(o.name)) { n++; let p = o, v = true; while (p) { if (p.visible === false) v = false; p = p.parent; } if (v) vis++; } }); assert.ok(n >= 6 && vis === 0, `${n} مناطق، ظاهر ${vis}`); });
console.log(`${pass}/${pass + fails} passed`); process.exit(fails ? 1 : 0);
