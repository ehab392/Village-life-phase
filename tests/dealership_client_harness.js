// THREE مبسّط + PG_Store مزيّف لاختبار dealership_client.js في متصفح حقيقي (لا يوجد three.js دون إنترنت)
(function () {
  class V3 { constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; } set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; } copy(v) { return this.set(v.x, v.y, v.z); } }
  class Obj { constructor() { this.children = []; this.position = new V3(); this.rotation = new V3(); this.rotation.order = "XYZ"; this.scale = new V3(1, 1, 1); this.visible = true; this.name = ""; this.parent = null; }
    add(...c) { for (const k of c) { k.parent = this; this.children.push(k); } return this; } remove(c) { this.children = this.children.filter((k) => k !== c); c.parent = null; }
    traverse(f) { f(this); this.children.forEach((c) => c.traverse(f)); }
    clone() { const n = new this.constructor(); n.name = this.name; n.position.copy(this.position); n.rotation.copy(this.rotation); n.visible = this.visible; n.isMesh = this.isMesh; this.children.forEach((c) => n.add(c.clone())); return n; }
    lookAt(x, y, z) { this.look = [x, y, z]; } }
  class Group extends Obj {} class Mesh extends Obj { constructor(g, m) { super(); this.geometry = g; this.material = m; this.isMesh = true; } }
  class Geo { constructor(...a) { this.a = a; } } class Mat { constructor(o = {}) { Object.assign(this, o); } }
  class BufferAttribute { constructor(a, n) { this.array = a; this.itemSize = n; } }
  class BufferGeometry { constructor() { this.attributes = {}; this.index = null; } setAttribute(k, v) { this.attributes[k] = v; } }
  window.THREE = { BufferGeometry, BufferAttribute, Group, Mesh, Vector3: V3, BoxGeometry: Geo, SphereGeometry: Geo, PlaneGeometry: Geo, MeshLambertMaterial: Mat, MeshBasicMaterial: Mat, DoubleSide: 2 };
  const named = (n) => { const g = new Group(); g.name = n; return g; };
  window.loadedModels = [];
  window.PG_Store = { colliders: [], height: null, pos: new V3(), camBlocked: null, onNet() {}, onState() {}, onResult() {}, attach() {}, hook() {}, toast() {},
    _instantiate: async (url) => { window.loadedModels.push(url);
      if (/Car_Dealership/.test(url)) { const sc = new Group(); const mk = (parent, mname, matname, sz) => { const gnode = named(parent); const g = new BufferGeometry(); const p = [-sz, 0, -sz, sz, 0, -sz, sz, 0, sz, -sz, 0, -sz, sz, 0, sz, -sz, 0, sz]; g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3)); g.setAttribute('normal', new BufferAttribute(new Float32Array(18).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setAttribute('uv', new BufferAttribute(new Float32Array(12), 2)); const m = new Mesh(g, { name: matname }); m.name = mname; gnode.add(m); sc.add(gnode); return m; };
        window.siteMeshes = { grass: mk('Site_Ground', 'Site_Ground', 'grass', 70), asphalt: mk('Site_Ground', 'Site_Ground', 'asphalt', 60), floor: mk('Foundation_Floors', 'Foundation_Floors', 'concrete', 11) }; return { scene: sc, clips: [] }; }
      const sc = new Group(); sc.name = "root"; for (const n of ["Wheel_FL", "Wheel_FR", "Wheel_RL", "Wheel_RR", "Wheel_FL_Steer", "Wheel_FR_Steer", "Wheel_RL_Mount", "Wheel_RR_Mount", "Wheel_FL_SteerPivot", "Wheel_FR_SteerPivot", "Steer_FL", "Steer_FR", "Vehicle_Slots", "NPC_Placed", "Collision", "Door_EntranceSliding_L", "Door_EntranceSliding_R"]) sc.add(named(n)); return { scene: sc, clips: [] }; } };
  window.sent = [];
})();
