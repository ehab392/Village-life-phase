// مجسّم THREE مبسّط لاختبار build_store_client.js في متصفح حقيقي (لا يوجد three.js دون إنترنت)
(function () {
  class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } copy(v) { return this.set(v.x, v.y, v.z); } clone() { return new V3(this.x, this.y, this.z); } applyAxisAngle() { return this; } }
  class Obj { constructor() { this.children = []; this.position = new V3(); this.rotation = new V3(); this.scale = new V3(1, 1, 1); this.visible = true; this.name = ""; this.userData = {}; this.parent = null; }
    add(...c) { for (const k of c) { k.parent = this; this.children.push(k); } } remove(c) { this.children = this.children.filter((k) => k !== c); }
    traverse(f) { f(this); this.children.forEach((c) => c.traverse(f)); } updateMatrixWorld() {} attach(o) { this.add(o); } worldToLocal(v) { return v; } rotateOnAxis(a, t) { this.spun = (this.spun || 0) + t; }
    get matrixWorld() { return new M4(); } getWorldDirection(v) { return v.set(0, 0, 1); } }
  class Group extends Obj {}
  class Mesh extends Obj { constructor(g, m) { super(); this.geometry = g; this.material = m; this.isMesh = true; } }
  class IMesh extends Mesh { constructor(g, m, n) { super(g, m); this.count = n; this.mats = []; this.instanceMatrix = {}; } setMatrixAt(i, m) { this.mats[i] = m; } }
  class M4 { constructor() { this.e = [1]; } clone() { return new M4(); } compose(p, q, s) { this.p = p; return this; } multiplyMatrices(a, b) { this.p = a.p; return this; } }
  class Q { setFromAxisAngle() { return this; } }
  class Box3 { setFromObject(o) { this.o = o; return this; } getSize(v) { return v.set(1, 0.5, 1); } getCenter(v) { return v.set(0, 0.25, 0); } get min() { return { x: -.5, y: 0, z: -.5 }; } }
  class Geo { constructor() {} }
  class Mat { constructor(o = {}) { Object.assign(this, o); } }
  class Ray { setFromCamera() {} intersectObject() { return []; } intersectObjects() { return []; } }
  window.THREE = { Group, Mesh, InstancedMesh: IMesh, Vector3: V3, Matrix4: M4, Quaternion: Q, Box3, Raycaster: Ray, BoxGeometry: Geo, PlaneGeometry: Geo, MeshLambertMaterial: Mat, MeshBasicMaterial: Mat, Color: class { constructor(c) { this.c = c; } }, CanvasTexture: class { constructor(c) { this.image = c; } }, PointLight: class extends Obj {}, DoubleSide: 2 };
})();
